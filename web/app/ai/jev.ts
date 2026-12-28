import { providerResponse } from "./provider.js";

export const JEV_DIALOGUE_MODEL = "typesafe/jev-1.13";
export const JEV_DECISIONS_URL = "https://openrouter.ai/api/v1/decisions";

// A provider message can echo the prompt or credentials. Only surface fixed labels.
async function forbiddenReason(response: Response) {
  const body = await response.json().catch(() => null);
  const error = body?.error;
  const metadata = error?.metadata;
  const message = [error?.message, error?.type, metadata?.reason, metadata?.raw]
    .filter(value => typeof value === "string").join(" ").toLowerCase();
  if (metadata?.failed_routing_step === "Gate Endpoints with Geo Restrictions") return "地区访问受限";
  if (metadata?.reasons?.length || /moderation|flagged|content.?filter|content policy|safety policy/.test(message))
    return "内容审核拒绝";
  if (/region|country|territor|geograph/.test(message)) return "地区访问受限";
  if (/guardrail|allowlist|workspace|organization policy/.test(message)) return "访问策略限制";
  if (/api.?key|permission|unauthorized|not authorized/.test(message)) return "请检查 JEV 密钥权限";
  if (response.headers.get("content-type")?.includes("text/html")) return "网关拒绝访问";
  return "服务拒绝访问，未能确定原因";
}

export class JevHttpError extends Error {
  constructor(readonly status: number, reason?: string) {
    super(`JEV HTTP ${status}${reason ? " · " + reason : ""}`);
  }
}

/** One request only. Never relay a refused decision to a different model. */
export async function requestJev(key: string, body: object, signal: AbortSignal) {
  const response = await providerResponse({ baseUrl: JEV_DECISIONS_URL, apiKey: key }, JEV_DECISIONS_URL, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  }, signal);
  if (!response.ok) throw new JevHttpError(response.status,
    response.status === 403 ? await forbiddenReason(response) : undefined);
  return response.json();
}
