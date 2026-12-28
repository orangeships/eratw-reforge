import { createPlayGenerationContext, type GeneratedPlayRule } from "../../../modernization/runtime/play/generation.js";
import { liveCommandCatalog } from "../../../modernization/runtime/play/live-command.js";
import type { LivePlayOffer } from "../../../modernization/runtime/play/live-play.js";
import { completeNarrativeWithDeadline } from "./narrative-completion.js";
import { createOpenAiCompatibleProvider, estimateAiTokenUsage } from "./provider.js";
import { jsonBody } from "./response-validator.js";
import { formatCompletionPrompt } from "./completion-messages.js";
import { useAiStore } from "./store.js";
import type { AiCompletionRequest, AiProvider, AiSettings, AiTokenUsage } from "./types.js";

let requestSerial = 0;

export function canGenerateLocalPlay(settings: AiSettings): boolean {
  return settings.enabled && settings.narrativeEnabled && !!settings.baseUrl.trim() && !!settings.model.trim();
}

const RULE_GUIDANCE = [
  "你是日常游戏的主持人，负责为眼前真实可用的行动组合设计一套新的小玩法。",
  "请利用给出的行动、角色槽、时间预算和结果事实，改变玩家的决策方式。可组合先决条件、可选路线、取舍、累计进展和时间限制。",
  "开场必须有两到三个结果有实际差异的可选行动，每个后续时刻最多三个行动。必须有可达的完整路线。新设计需要有原方案不能完成的新成功路线，原方案也有一条不能完成新方案的成功路线。仅改名字、数值、顺序、描述没有意义。",
  "所有行动、成本、结果都由运行时执行；你只定义局部规则，不得生成新指令、替角色承诺、改变世界属性、生成证据、发放奖励或假定外部行动会发生。",
  "返回一个 JSON 对象，所有顶层字段必须来自 schema。conditionGrammar 仅供条件表达式参考，不能作为顶层字段。不要输出剧情文本，也不要重复原方案和 avoidRepeating 中的方案。不能设计出合理路线时返回空对象 {}。",
].join("\n");

const RULE_SCHEMA = {
  version: 1, cause: "opportunity", window: "window", roles: "使用的角色槽 ID 数组，包括行动的所有 participantRoles",
  locals: "对象，1~6 个本地变量；{type:'flag'} 或 {type:'counter'|'roots'|'round',cap:1~6}，roots最多4，round最多3",
  actions: "2~6 个 {ref:行动ID, when?:条件}；仅列有意义且可达的行动",
  watch: "需要监听的事实信号 ID 数组",
  on: "{signal:已监听信号 ID, when?:条件, changes:[{set:flag变量}|{add:counter变量}|{insertRoot:roots变量}|{advanceRound:round变量}]}[]；fact 可 set，points 可 add，root 可 insertRoot",
  complete: "条件；必须从实际结果取得进展",
  onDeadline: "{else:'expired', partialIf?:条件}",
  maxDecisions: "1~5 次",
};

const CONDITION_GRAMMAR = "{has:变量}|{atLeast:[变量,阈值]}|{all:[条件,...]}|{any:[条件,...]}|{compare:[变量,'lt'|'lte'|'eq'|'gte'|'gt',变量]}|{before:从开始计的分钟}|{after:从开始计的分钟}；最多4层";

/** One independently abortable L3 request. The input contains only an
 * anonymous capability projection, never state, conversation, or memories. */
export async function generateLocalPlayRule(offer: LivePlayOffer, settings: AiSettings, signal: AbortSignal, providerOverride?: AiProvider, previous?: GeneratedPlayRule): Promise<GeneratedPlayRule | undefined> {
  if (!canGenerateLocalPlay(settings) || signal.aborted) return;
  const alternatives = [offer.knownRule, previous?.rule].filter(rule => rule !== undefined);
  const context = createPlayGenerationContext(liveCommandCatalog(offer.binding), offer.rule, alternatives);
  if (!context) return;
  const provider = providerOverride ?? createOpenAiCompatibleProvider(settings);
  const completion: AiCompletionRequest = {
    system: RULE_GUIDANCE,
    user: JSON.stringify({ schema: RULE_SCHEMA, conditionGrammar: CONDITION_GRAMMAR, catalog: context.publicCatalog, originalRule: context.publicBaseline, avoidRepeating: context.publicAlternatives }),
    temperature: Math.min(settings.temperature, 0.8), maxTokens: Math.min(settings.maxTokens, 1800), jsonMode: true,
  };
  const startedAt = Date.now();
  const requestId = `local-play:${startedAt}:${++requestSerial}`;
  const ai = useAiStore.getState();
  ai.addDebugEntry({ requestId, createdAt: startedAt, feature: "local-play", status: "pending", providerStarted: true,
    prompt: formatCompletionPrompt(completion) });
  let usage: AiTokenUsage | undefined;
  try {
    const raw = await completeNarrativeWithDeadline(provider, completion, signal, { onUsage: value => { usage = value; } }, Math.min(settings.timeoutMs, 180_000));
    let proposal: GeneratedPlayRule | undefined;
    if (!signal.aborted && raw.length <= 24_000) {
      try { proposal = context.accept(JSON.parse(jsonBody(raw))); } catch { /* Reject malformed model output. */ }
    }
    ai.patchDebugEntry(requestId, {
      status: signal.aborted ? "cancelled" : proposal ? "success" : "skipped", durationMs: Date.now() - startedAt,
      tokenUsage: usage ?? estimateAiTokenUsage(completion, raw), response: raw.slice(0, 24_000),
      acceptedCount: proposal ? 1 : 0, ...(!proposal && !signal.aborted ? { skipReason: "没有通过可达性及玩法差异校验的新方案。" } : {}),
    });
    return proposal;
  } catch (error) {
    ai.patchDebugEntry(requestId, { status: signal.aborted ? "cancelled" : "error", durationMs: Date.now() - startedAt,
      ...(usage ? { tokenUsage: usage } : {}), error: signal.aborted ? "当前场景已变化或请求已取消。" : String(error) });
    throw error;
  }
}
