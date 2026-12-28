export const STUDIO_AI_REQUEST_TIMEOUT_MS = 180_000;

/** Own one model attempt, including response-body reads and non-abortable native I/O. */
export async function studioAiRequest<T>(signal: AbortSignal, run: (signal: AbortSignal) => Promise<T>,
  timeoutMs = STUDIO_AI_REQUEST_TIMEOUT_MS): Promise<T> {
  if (signal.aborted) throw new DOMException("已取消生成，作品没有改变。", "AbortError");
  const controller = new AbortController();
  let reason: Error | DOMException | null = null;
  let reject!: (error: Error | DOMException) => void;
  const interrupted = new Promise<never>((_, fail) => { reject = fail; });
  const stop = (error: Error | DOMException) => {
    reason = error;
    controller.abort(error);
    reject(error);
  };
  const cancel = () => stop(new DOMException("已取消生成，作品没有改变。", "AbortError"));
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => {
    const error = new Error(`模型单次请求已等待 ${timeoutMs / 1000} 秒，已停止等待。请检查模型服务，或缩小转写范围后重试；作品没有改变。`);
    error.name = "StudioRequestTimeoutError";
    stop(error);
  }, timeoutMs);
  try {
    const result = await Promise.race([run(controller.signal), interrupted]);
    if (reason) throw reason;
    return result;
  } catch (error) {
    if (reason) throw reason;
    if (error && typeof error === "object" && "name" in error && error.name === "AbortError") {
      throw new Error("模型连接被中断，但本次尚未到工作台超时上限。请检查模型服务或网络后重试；作品没有改变。");
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}
