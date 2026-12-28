import { providerResponse } from "../ai/provider.js";
import { studioAiRequest } from "./ai-request.js";
import { arrangeDocument, CONDITION_INFO, inspectDocument, NODE_KINDS, parseDocument, type StoryDocument } from "./model.js";

export interface StudioConnection { baseUrl: string; model: string; apiKey: string }
export type DraftTransport = (connection: StudioConnection, system: string, user: string, signal: AbortSignal) => Promise<string>;
const system = `你是 eraTW 口上创作助手。将作者的小故事变为可编辑的有限故事图。只返回 JSON，结构为 {"title":"作品名","nodes":[],"edges":[]}，不要写代码或游戏变量表达式。
节点必填 id,kind,title,text,position:{x,y},color(六位十六进制),continuation(line/wait/join),conditions,match(all/any),options,collapsed(false),resource,imageHeight(600),alignment(left/center/right)。
kind 仅限 ${NODE_KINDS.join(",")}；不需要的字符串填空，数组填空。条件字段仅限 ${JSON.stringify(CONDITION_INFO)}。每个条件为 {field,operator(eq/ne/gte/lte),value:字符串}。非数值条件只允许 eq/ne。
condition 有 yes/no 出口；choice/random 的 options 为 [{id,label}]，出口为选项 id；entry/dialogue/narration/image 只有 next 出口；end/note 没有出口。edges 为 [{id,source,target,port}]。
只生成一个 entry，2至30个节点，每个出口必须接入目标，所有非便签节点从入口可达，无循环。用 end 结束，可汇合。对白称呼只用 {玩家}/{角色}。不使用代码符号%、分号、反斜杠或其他大括号表达式。不要编造状态效果；用旁白描述的动作不代表游戏状态修改。
条件是不确定的创作建议，用直观标题解释，信赖>=100可用于熟悉。不要生成图片资源名，除非作者明确提供。所有创作内容以作者输入为准。`;

const transport: DraftTransport = async (connection, systemText, user, signal) => {
  const base = connection.baseUrl.trim().replace(/\/+$/, "");
  const response = await providerResponse(connection, base.endsWith("/chat/completions") ? base : `${base}/chat/completions`, {
    method: "POST", headers: { "Content-Type": "application/json", ...(connection.apiKey ? { Authorization: `Bearer ${connection.apiKey}` } : {}) },
    body: JSON.stringify({ model: connection.model, messages: [{ role: "system", content: systemText }, { role: "user", content: user }], temperature: 0.7, max_tokens: 6500, response_format: { type: "json_object" }, stream: false }),
  }, signal);
  if (!response.ok) throw new Error(`模型请求未成功（${response.status}）。请检查连接设置。`);
  const result = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> };
  const content = result.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error("模型没有返回可读取的故事草稿。");
  return content;
};

export async function generateDraft(prompt: string, document: StoryDocument, connection: StudioConnection, signal: AbortSignal, complete: DraftTransport = transport): Promise<StoryDocument> {
  if (!prompt.trim() || prompt.length > 6000) throw new Error("请写下不超过六千字的故事想法。");
  let url: URL;
  try { url = new URL(connection.baseUrl); } catch { throw new Error("请先填写有效的模型服务地址。"); }
  if (!["https:", "http:"].includes(url.protocol) || !connection.model.trim()) throw new Error("请先填写有效的模型服务地址和模型名称。");
  const response = await studioAiRequest(signal, requestSignal => complete(connection, system, `创作角色：${document.character}\n故事想法：\n${prompt}`, requestSignal));
  if (signal.aborted) throw new DOMException("已取消生成", "AbortError");
  if (response.length > 200000) throw new Error("模型返回的草稿过大。");
  let candidate: unknown;
  try { candidate = JSON.parse(response.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")); } catch { throw new Error("模型返回的故事图格式不正确，请重新生成。"); }
  if (!candidate || typeof candidate !== "object") throw new Error("模型返回的草稿格式不正确。");
  const graph = candidate as Record<string, unknown>;
  const draft = parseDocument({ ...document, title: graph.title, nodes: graph.nodes, edges: graph.edges });
  const errors = inspectDocument(draft).filter(issue => issue.severity === "error");
  if (errors.length) throw new Error(`这份草稿还不能使用：${errors[0].message}`);
  return arrangeDocument(draft);
}
