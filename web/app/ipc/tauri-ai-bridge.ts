import { Channel, invoke } from "@tauri-apps/api/core";

/** Response envelope returned by the native AI HTTP adapter. */
export interface TauriAiHttpResponse {
  status: number;
  contentType: string | null;
  body: string;
}

export interface TauriAiHttpRequest {
  url: string;
  method: string;
  apiKey: string;
  body?: string;
}

/** Send a user-selected OpenAI-compatible request outside the WebView CORS path. */
export async function requestAiHttp(
  request: TauriAiHttpRequest,
): Promise<TauriAiHttpResponse> {
  return await invoke<TauriAiHttpResponse>("ai_http_request", {
    request: {
      url: request.url,
      method: request.method,
      apiKey: request.apiKey,
      body: request.body ?? null,
    },
  });
}

type AiHttpEvent =
  | { kind: "headers"; status: number; contentType: string | null }
  | { kind: "chunk"; bytes: number[] }
  | { kind: "end" };

/** Resolve at headers, just like fetch. Each invocation owns its channel, so a
 * cancelled scene's late chunks cannot be delivered to the next speaker. */
export function requestAiHttpStream(request: TauriAiHttpRequest, signal?: AbortSignal): Promise<Response> {
  return new Promise((resolve, reject) => {
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    let closed = false;
    const close = () => {
      closed = true;
      signal?.removeEventListener("abort", abort);
    };
    const fail = (error: unknown) => {
      if (closed) return;
      close();
      controller?.error(error);
      reject(error);
    };
    const abort = () => fail(new Error("AI request cancelled"));
    if (signal?.aborted) return abort();
    signal?.addEventListener("abort", abort, { once: true });
    const onEvent = new Channel<AiHttpEvent>(event => {
      if (closed) return;
      try {
        if (event.kind === "headers") {
          const body = [204, 205, 304].includes(event.status) ? null : new ReadableStream<Uint8Array>({
            start(stream) { controller = stream; },
            cancel: close,
          });
          resolve(new Response(body, {
            status: event.status,
            headers: event.contentType ? { "Content-Type": event.contentType } : undefined,
          }));
        } else if (event.kind === "chunk") {
          controller?.enqueue(Uint8Array.from(event.bytes));
        } else {
          controller?.close();
          close();
        }
      } catch (error) { fail(error); }
    });
    // Native IPC completion and channel messages travel separately. Only the
    // ordered end event may close the stream on success.
    void invoke<void>("ai_http_stream", { request, onEvent }).catch(fail);
  });
}
