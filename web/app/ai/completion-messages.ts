import type { AiCompletionRequest } from "./types.js";

/** Materialize from current strings: owners may append a bounded grant or a
 * permitted state-query result after context compilation. */
export function completionMessages(request: Pick<AiCompletionRequest, "system" | "user" | "contextMessages">) {
  return [
    { role: "system" as const, content: request.system },
    ...(request.contextMessages ?? []).map(message => ({ ...message })),
    { role: "user" as const, content: request.user },
  ];
}

export function formatCompletionPrompt(request: Pick<AiCompletionRequest, "system" | "user" | "contextMessages">): string {
  const prompt = !request.contextMessages?.length ? `${request.system}\n\n${request.user}`
    : completionMessages(request).map(message => `[${message.role}]\n${message.content}`).join("\n\n");
  // Diagnostic display only. The speaker's actual provider input stays intact.
  return prompt.replace(/("privateNote"\s*:\s*)"(?:[^"\\]|\\.)*"/gu, '$1"（角色私有）"')
    .replace(/仅自己知道的来由，无需主动透露：[^\n]*/gu, "（角色私有）");
}
