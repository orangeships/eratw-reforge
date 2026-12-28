import { npcPossessions } from "../../../modernization/runtime/command/handlers/item-use.js";
import { choiceEffectLimits, choiceEffectRanges } from "../../../modernization/runtime/state/dialogue-choice.js";
import { sharedLifeMemory } from "../../../modernization/runtime/world/life-history.js";
import { performancePrompt } from "./dialogue-performance.js";
import type { GameState } from "../../../modernization/runtime/state/index.js";
import { storyInteractionContext } from "../../../modernization/runtime/story/interaction-progress.js";
import { observeSceneTrace } from "../../../modernization/runtime/world/scene-traces.js";
import { getLocalMemoryEncoder, retrieveCharacterMemories, retrieveLastSharedExchange, warmCharacterMemoryVectors } from "./memory-archive.js";
import { retrieveWorldLore } from "./world-lore.js";
import { selectRelevantExperiencesForL1 } from "../../../modernization/runtime/experience.js";
import { worldMemorySourceId } from "../../../modernization/runtime/agent/world-memory.js";
import { compileL1PromptContext } from "./l1-context-compiler.js";
import type { DatePlanEvent, BanquetEventInstance } from "../../../modernization/runtime/state/game-state.js";
import type { AgentActionOfferV1 } from "../../../modernization/runtime/agent/action-offers.js";
import { getCharacterCognition } from "../../../modernization/runtime/agent/context.js";
import { buildTalentCategories } from "../../../modernization/runtime/state/talent-categories.js";
import { getRelationStat } from "../../../modernization/runtime/state/named-stats.js";
import { checkHehai } from "../../../modernization/runtime/world/detection.js";
import { activeWorkEntry } from "../../../modernization/runtime/world/work/work-manifest.js";
import { currentRegionWeather } from "../../../modernization/runtime/weather/region-override.js";
import { mobGirlProfileForCharacter } from "../../../modernization/runtime/world/dynamic-characters.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import type { PromptAnswer } from "../../../modernization/runtime/command/prompt.js";
import { playerTalentSummaryForL1, playerTraitNotesForL1 } from "../game/pre/newgame-talent.js";
import charasBundle from "../game/charas.bundle.json";
import commandsBundle from "../game/commands.bundle.json";
import kojoCatalogBundle from "../game/kojo.catalog.bundle.json";
import type { KojoResolution } from "../../../modernization/runtime/kojo/types.js";
import { activeVoiceVariant, dailySource, recentlyPerformed } from "./daily-kojo.js";
import { dailyWindow, followThrough, lowReserves } from "./daily-attention.js";
import { familyIdOf } from "../game/command-families.js";
import { compileKojoVoiceSlice, relationshipGradientKey } from "./character-voice.js";
import { buildAiCharacterCard, characterCardStyleExamples } from "./character-card.js";
import { applyCardOverride } from "./character-card-ai.js";
import { disabledPresetCardFields, presetLore } from "./preset-card-fields.js";
import { fallbackMobGirlBasePersona, mobGirlPersonaKey } from "./mob-girl-profile.js";
import { personalContext } from "./personal-plans.js";
import { currentAiCharacterProfile, useAiStore } from "./store.js";
import { buildAiRelationshipLens, describeAiRelationshipChange } from "./relationship-lens.js";
import { isTimeStopped } from "../../../modernization/runtime/command/h-mode.js";
import { BASE_ID, CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { commandLabel } from "../game/command-label.js";
import { commissionContext } from "./commission-context.js";
export { commandLabel } from "../game/command-label.js";
import { alcoholFace } from "../../../modernization/runtime/state/alcohol.js";
import type { AiCompletionRequest, AiRouteStatus, AiSettings } from "./types.js";
import { interactionHistoryVisibleTo, relevantInteractionHistory } from "./interaction-history.js";
import { clothingContext } from "./clothing-context.js";
import {
  DAILY_EXCHANGE_PROSE, briefReactionRhythm, dailyExchangeFocus, dailyPresentation, requestedLook, H_SCENE_BASE_WRITING_GUIDANCE, KOJO_WRITING_GUIDANCE,
  matchHKojoStyleExamples, selectHKojoLengthTier, selectHKojoRhythm, selectKojoRhythm, selectKojoStyleExamples,
} from "./kojo-writing.js";
import { PLAYER_FACING_PROSE_GUIDANCE } from "./player-facing-prose.js";
import { checkGuidance, commandSceneGuidance, gmFormat, gmGuidance, prepareGmScene, type SceneTurn } from "./scene-narration.js";
import { promptText } from "./prompt-catalog.js";
import { selectNarrativeTopic } from "../../../modernization/runtime/story/topic.js";
import {
  H_SCENE_CONTRACT_PROMPT, H_SCENE_CONTEXT_GUIDANCE, H_SCENE_TASK_GUIDANCE, L1_TASK_GUIDANCE, l1InteractionKind,
  l1HistoryLines, projectL1CharacterCard, selectL1Background, selectL1FactEvents,
  selectL1History, selectL1TaskSlot,
} from "./kojo-context-policy.js";
import { buildHSceneWriting } from "./h-scene-writing.js";
import { buildHSceneContext, l1SceneMode } from "../../../modernization/runtime/ai-state/h-scene-context.js";
import { projectHSceneContextForPrompt } from "../../../modernization/runtime/ai-state/h-scene-prompt.js";
import { hSceneAuthorization } from "./h-scene-authorization.js";

type CharaBundleEntry = {
  id?: number;
  name?: string;
  callName?: string;
  CSTR?: Record<string, string>;
};

const COMMANDS = commandsBundle as Record<string, { label?: string; category?: string }>;
const INTIMATE_COMMAND_FAMILIES = new Set([
  "foreplay", "toy", "v", "a", "service", "sm", "hmode", "solo",
]);
const CHARAS = charasBundle as Record<string, CharaBundleEntry>;
const KOJO_CATALOG = kojoCatalogBundle as {
  byChara?: Record<string, {
    defaultVariantId?: string;
    variants?: Record<string, { label?: string; description?: string }>;
  }>;
};

const HEHAI_LABELS: Record<number, string> = {
  1: "空闲",
  2: "工作中",
  3: "睡眠中",
  4: "自由行动中",
};

function timeBand(hour: number): string {
  return hour < 5 ? "深夜" : hour < 8 ? "清晨" : hour < 12 ? "上午"
    : hour < 17 ? "下午" : hour < 21 ? "傍晚" : "夜晚";
}

function clockText(state: Readonly<GameState>): string {
  const minute = ((state.time.tickValue % 60) + 60) % 60;
  const hour = ((state.time.hourOfDay % 24) + 24) % 24;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * AI must describe the job the deterministic scheduler actually selected,
 * rather than `CSTR:工作情報`: that profile field is a human-facing summary and
 * frequently omits alternate weekday/condition branches.
 * Keep the concrete job out of ordinary dialogue context: it is a continuity
 * constraint, not a topic suggestion. The detailed job remains visible in the
 * deterministic scene/character UI.
 */
function currentActivityText(state: Readonly<GameState>, target: number): string {
  const slot = state.charas[target];
  if (!slot) return "未知";
  const minuteOfDay = ((state.time.tickValue % 1440) + 1440) % 1440;
  const activeWork = activeWorkEntry(state as GameState, target, minuteOfDay);
  if (activeWork) return "工作中";
  return HEHAI_LABELS[checkHehai(slot, state as GameState)] ?? "未知";
}

/** 情緒 gauge tier, faithful to @INFO_EMOTION: absolute value/200 clamped to
 * 0..5 (NOT a ratio of MAXBASE — the cap is 1500 upstream while tier 5
 * saturates at 1000). */
function emotionTier(value: number): number {
  return Math.max(0, Math.min(5, Math.trunc(value / 200)));
}

/** 理性 gauge tier: MAX(value/200, 1) — the star gauge never drops below 1. */
function composureTier(value: number): number {
  return Math.max(1, Math.min(5, Math.trunc(value / 200)));
}

export interface PersonaPromptContext {
  lines: string[];
  referenceLines: readonly string[];
}

export function compileAiCharacterSemanticContext(
  state: Readonly<GameState>,
  target: number,
  visibility: "player" | "npc-public" = "player",
): PersonaPromptContext {
  const live = state.charas[target];
  const data = CHARAS[String(target)] ?? {};
  const cstr = data.CSTR ?? {};
  const intro = Array.from({ length: 10 }, (_, index) => cstr[String(index + 10)])
    .filter((value): value is string => Boolean(value));
  const mentalTraits = live
    ? buildTalentCategories(live)
      .find((category) => category.key === "MENTAL")
      ?.tags.map((trait) => trait.name)
    : undefined;
  const charaCatalog = KOJO_CATALOG.byChara?.[String(target)];
  const selected = state.selectedKojoVariants?.[target] ?? charaCatalog?.defaultVariantId ?? "0";
  const variant = charaCatalog?.variants?.[selected];
  const profile = currentAiCharacterProfile(target);
  const disabledPresetFields = disabledPresetCardFields(useAiStore.getState().settings.presetCardDisabledFields, target);
  const lore = presetLore(disabledPresetFields, target, profile.lore.trim());
  const targetName = live?.callName ?? data.callName ?? `#${target}`;
  const masterName = state.master.callName ?? "主角";
  const voiceSlice = compileKojoVoiceSlice({
    target,
    selectedVariant: selected,
    variantLabel: variant?.label,
    // NPC-to-NPC ambient prompts must not receive this character's private
    // relationship toward the player. A null lens keeps only stable voice.
    relationship: visibility === "player" ? buildAiRelationshipLens(state, target) : null,
    includeRelationshipGradient: visibility === "player",
    masterName,
    targetName,
  });
  const fallbackProfile = [
    ...(disabledPresetFields.includes("intro")
      ? [] : [`人物介绍：${intro.join(" ") || "无资料"}`]),
    ...(visibility === "player"
      ? [`精神的特征（弱参考；只描述长期倾向，不要求在本次互动中表现）：${mentalTraits?.join("、") || "无"}`]
      : []),
  ];
  const dynamicProfile = mobGirlProfileForCharacter(state, target);
  const generatedPersona = dynamicProfile
    ? profile.generatedPersonaKey === mobGirlPersonaKey(dynamicProfile)
      ? profile.generatedPersona ?? fallbackMobGirlBasePersona(dynamicProfile).persona
      : fallbackMobGirlBasePersona(dynamicProfile).persona
    : profile.generatedPersona ?? "";
  return {
    lines: [
    `角色：${data.name ?? live?.callName ?? `#${target}`}；称呼：${live?.callName ?? data.callName ?? `#${target}`}`,
    `当前口上变体：${variant?.label ?? selected}`,
    ...(voiceSlice?.lines ?? fallbackProfile),
    ...(visibility === "player" && mentalTraits && mentalTraits.length > 0
      ? [`精神的特征（弱参考；只描述长期倾向，不要求在本次互动中表现）：${mentalTraits.join("、")}`]
      : []),
    ...(generatedPersona
      ? [`动态路人基础画像（低于用户维护设定）：${generatedPersona}`]
      : []),
    ...(visibility === "player" && lore
      ? [`用户维护的补充设定（高于默认画像）：${lore}`]
      : []),
    ...(profile.styleGuide.trim()
      ? [`用户维护的专属口吻与扮演约束（最高优先）：${profile.styleGuide.trim()}`]
      : []),
  ],
    referenceLines: voiceSlice?.referenceLines ?? [],
  };
}

function visibleTranscript(events: readonly ObservationEvent[]) {
  return events.filter(event => event.kind === "DIALOGUE_LINE" ||
    (event.kind === "NARRATION" && event.surface !== "bug-report" && (event.presentation !== "ambient" || event.origin === "world-movement"))).slice(-12);
}

function visibleEventEntries(
  events: readonly ObservationEvent[],
  state: Readonly<GameState>,
): { kind: string; speaker?: string; text: string }[] {
  return visibleTranscript(events).flatMap((event) => {
    // Scenery is dispensable, but a witnessed arrival/departure is an actual
    // change of participants and must remain available to the speaking NPC.
    if (event.kind === "NARRATION") {
      return [{ kind: "narration", text: event.text }];
    }
    if (event.kind === "DIALOGUE_LINE") {
      const name = event.charaNum === state.master.charaNum
        ? state.master.callName ?? "主角"
        : state.charas[event.charaNum]?.callName ?? `角色${event.charaNum}`;
      return [{ kind: "dialogue", speaker: name, text: event.text }];
    }
    return [];
  });
}

function safeAnswer(answer: PromptAnswer | undefined): PromptAnswer | string | null {
  if (answer === undefined) return null;
  try {
    // Round-trip drops undefined values and proves plain-object serializability
    // before the prompt document is stringified.
    return JSON.parse(JSON.stringify(answer)) as PromptAnswer;
  } catch {
    return "已选择（无法序列化）";
  }
}

/** Staleness and idempotency metadata stays on the prepared Runtime request.
 * The dialogue writer only needs the closed menu it may choose from. */
export function projectActionOffersForL1(offers: readonly AgentActionOfferV1[]) {
  return offers.map((offer) => ({
    id: offer.id,
    kind: offer.kind,
    label: offer.label,
    parameters: offer.parameters.map((parameter) => ({
      id: parameter.id,
      label: parameter.label,
      options: parameter.options,
    })),
  }));
}

import { preloadL1StateContext } from "./state-context.js";

export interface BuildAiKojoPromptInput {
  requestId: string;
  historyEntryId: string;
  target: number;
  commandNo: number;
  beforeState: Readonly<GameState>;
  afterState: Readonly<GameState>;
  events: readonly ObservationEvent[];
  promptAnswer?: PromptAnswer;
  settings: AiSettings;
  routeStatus: AiRouteStatus;
  voiceSamples?: readonly string[];
  /** Resolved lines for this exact command in full-AI replacement mode. They
   * are style/interaction-shape reference, not player-visible facts. */
  currentAuthoredReferenceLines?: readonly string[];
  /** Explicit player-authored semantic for AI Chat. Runtime may separately
   * expose bounded action offers; free text itself is never executed. */
  playerSemantic?: string;
  sceneTurn?: SceneTurn;
  actionOffers?: readonly AgentActionOfferV1[];
  /** Runtime-settled NPC counter action. AI may express it, never alter it. */
  counterAction?: { id: number; label: string };
  /** A Runtime-settled COM with the character as initiator. Top-level user fields retain the judging round. */
  continuationAction?: { label: string; invitation?: string | number; user: Readonly<Record<string, unknown>> };
  /** Event kojo context override: replaces command label with event description
   * for world events (sneak-in, kick-out) that have no CommandCatalog entry. */
  contextOverride?: string;
}

/**
 * Shared writing/output contract. Only the current task's guidance and
 * applicable clothing/emotion/event/action legends are appended per request.
 *
 * Split into a contract half, the craft guidance, and a context/output half so
 * each one is independently player-editable (prompt-catalog.ts). This is the
 * same prose, joined the same way: the three blocks are appended in order with
 * "\n" exactly like the single array they replace, which is why the contract
 * ends on `""` and the context half starts on `""` — those empty entries are
 * the blank-line separators, and context.test.ts pins that separator.
 */
export const KOJO_CONTRACT_PROMPT = [
  "你在续写 eraTW 正在发生的一幕。以本轮已经确定的事实为起点，描写现场变化和 character_card 指定角色的行动与对白。",
  "",
  "# 创作方向",
  "让人物卡决定她会在意什么、愿意说到哪一步、用什么口气。先看 user_overrides，再看她的性情、习惯和当前关系下的表现。个性与通用写法冲突时，按她的个性写。",
  "她可以没兴趣、会错意、只顾自己的事。背景和经历可以影响反应，不要求逐项体现。",
  "",
].join("\n");

/** 口上的上下文优先级、relationship 枚举表与输出边界。 */
export const KOJO_CONTEXT_PROMPT = [
  "",
  "# 上下文",
  "以下字段用于提供本轮可用事实与角色信息。它们共同构成当前情境，但不是需要逐项体现的写作清单。",
  "",
  "事实冲突时，以当前 runtime 和关系状态为准；历史、样例和角色背景不能覆盖实时状态。未提供的信息视为未知，不得自行补成确定事实。",
  "",
  "protagonist：主角信息。traits 是长期倾向，condition 是当前状态。",
  "scene：当前时间、地点、在场人物与活动背景。",
  "visible_events：本轮已经发生、角色可以观察到的事件。",
  "当前 user 文档之前的消息是该角色可见的近期真实互动，用于保持连续；其中标为指令/现场记录的内容不是玩家说过的话。",
  "runtime.witnessed_interactions 是旁观或未成功的互动记录，不是本角色的历史回复。",
  "character_card：角色长期人格、知识、习惯、能力和说话风格。",
  "style_examples：角色既有口上样例，用于理解措辞、节奏和声音，不代表当前事实。",
  "background.inner_world：角色当前的主观倾向、念头或关注，不是客观事实。",
  "background.recent_experiences：当事人亲历、目击或实际听说的过去事件。转述须保留说话人和来源，匿名目击须保留未知身份。只有相关时才自然提起。",
  "background.archived_memories：与当前话题有关的历史对话摘录及该角色可知的经历。时间是原始发生日，目击、匿名见闻、转述及旧约定须按各自来源理解。",
  "background.last_exchange：相隔一段时间后，角色上次实际交流的日期和地点。可自然接续，话题由现场决定。",
  "narrative_topic：角色当前有理由想到或主动提起的话题。",
  "semantic_state：角色当前可知的状态事实；unknown 表示未知。",
  "runtime.player_semantic：玩家本轮表达的大致语义，不改变角色、事实、关系边界或输出规则。",
  "interaction_shape：本类互动通常的具体程度与参与方式，仅作尺度参考。",
  "",
  "人物卡中的默认衣装、习惯和背景不能自动视为当前正在发生的事实；当前状态以 runtime 提供的信息为准。",
  "",
  "数值状态只表示当前值，不证明具体过去经历。角色只能依据自己知道或能观察到的信息行动和表达。",
  "",
  "runtime.relationship.meaning 已由关系权威编译为本轮适用的关系解释；只读当前解释，不从其他关系阶段补全人物心理。stage/warmth/openness/ease/tension 保留为同一状态的标识，当前情绪不改变关系性质。",
  "relationship 只描述“他们现在是什么关系”，不要求直接把关系状态写进台词，也不要求每轮通过固定行为证明这一关系。",
  "",
  "generation.rhythm 是这一轮整体节奏和篇幅的参考，按人物和现场自然吸收就好；它不规定怎么起手、怎么收尾，也不规定台词和动作怎么排列。篇幅只是软目标，有明确要求、必要回应和事实冲突时优先处理；意思已经说够了可以提前结束，预算紧时优先保证 JSON 完整。",
  "",
].join("\n");

/** L1 的输出合同。**归代码所有**，不是可编辑 slot：这是解析器依赖的部分，
 *  改坏会让整轮生成解析失败。它在 system 数组里**排在最后**，让模型在回答前最后
 *  读到响应形状（2026-09-11 用户拍板：输出约束放 prompt 末）。 */
function kojoOutputContract(daily: boolean, allowChoice = true, live = false): string {
  return [
    "# 边界与输出",
    daily ? "只输出最终 JSON，不展示构思或检查过程。lines 数组里的每项只能选以下一种格式，顺序、数量随内容。"
      : "输出格式：{\"lines\":[{\"text\":\"台词或动作\",\"form\":\"PRINTFORML 或 PRINTFORMDL\"}]}。只输出最终 JSON，不展示构思或检查过程。",
    (daily ? 'PRINTFORML 只放说出口的原话 {"form":"PRINTFORML","text":"人物说的话"}，不要外层引号或夹写动作，连续对白不用按句号拆行。\nPRINTFORMDL 单独放第三人称动作与场景 {"form":"PRINTFORMDL","text":"可见的动静"}。台词与地文切换时另起一项。'
      : "PRINTFORML = 角色真正说出口的话；PRINTFORMDL = 能直接观察到的动作或地文，可按本轮篇幅自然展开。") +
      "不加说话人标签，不输出 ERA 占位符，不要 Markdown。",
    ...(!allowChoice ? ["只输出 lines，最多四行。玩法效果和玩家回应由 Runtime 与玩家决定。省略 choice、effects、action、hookResult 和 storyProgress。"]
      : live ? [
        '当场有几种值得一试的做法时，可以添加顶层 choice，格式为 {"choice":{"options":[{"label":"玩家能做的动作或说的原话","effects":{}}]}}。给出恰好 3 个不同做法，每个 label 最多 200 字。其余情况省略 choice。',
        "只写玩家这一手能做的事，不写选项内的 lines、action 或执行结果。玩家选定后才续写。如果成败未定，effects 留空。普通问答和收尾不用凑选项。",
      ]
      : daily ? ["普通接话、询问和等人回答时只写当前反应，省略 choice。仅当现场已有几种确实不同的做法时，可附 choice 对象（不能是数组），格式 {\"choice\":{\"options\":[{\"label\":\"玩家的做法或原话\",\"effects\":{},\"lines\":[{\"text\":\"选中后的即时回应\",\"form\":\"PRINTFORML\"}]}]}}。给出恰好 3 项，每项 label 最多200字、回应1–4行。不能替玩家执行或宣告移动、物品交付、数值变化、他人同意或后续结果。"] : [
      "当眼前出现值得玩家介入的具体局势时，可以添加顶层 choice：{\"options\":[{\"label\":\"玩家当下可以采取的一段行动或回应\",\"effects\":{},\"lines\":[{\"text\":\"选中后角色的即时回应\",\"form\":\"PRINTFORML\"}]}]}。给出恰好 3 个不同做法，每个 label 最多200字，每支 1-4 行。选项属于尚未选择的可能行动，正文不能提前替玩家执行；分支不能宣布移动、物品交付、数值变化、他人同意或后续事情已经完成。没有自然的介入点就省略 choice，不能每轮都列选项。",
      "写 choice 时先想玩家能改变什么。直接开口就写「我来试试。」这样的第一人称原话；要动手可以只写动作，也可把短动作接一句话。根据语气混用，别把所有选项都写成旁观者转述。区别要落在做法和角色的反应上。",
    ]),
    "主体使用中文；角色名、专有名词、拟声词和少量日文字符可以保留，但不要整段写成日文。",
  ].join("\n");
}
export const KOJO_OUTPUT_CONTRACT_PROMPT = kojoOutputContract(false);
const DAILY_OUTPUT_CONTRACT_PROMPT = kojoOutputContract(true);
const SCENE_OUTPUT_CONTRACT_PROMPT = kojoOutputContract(false, true, true);
const DAILY_SCENE_OUTPUT_CONTRACT_PROMPT = kojoOutputContract(true, true, true);
const NPC_COMMAND_OUTPUT_CONTRACT_PROMPT = kojoOutputContract(false, false);

export const STORY_CHOICE_GUIDANCE = [
  "# 当前剧情中的可选回应",
  "剧情钩子和 story_interactions 帮你理解眼前正在发生的事。只有角色确实把局势交到玩家面前，或现在有几种值得尝试的具体做法时，才随本次口上一并给出 choice；问候、气氛描写、重复话题和事情已说清时不要硬添。",
  "让玩家直接扮演自己。对话为主时优先给一句能直接说出口的第一人称台词，用「」标出；行动为主时可用简短第三人称叙述或动作接台词。不要整排写成‘蹲下来，问她……’。细节须来自当前现场可见的人、物和已经说出口的话；可以是追问、查看、安抚、提出试探性办法、换个切入口或暂时退一步。不要写成‘调查一下’‘支持她’‘推进剧情’这类概括标签，也不要替玩家预设内心、感情或必然成功。",
  "各项的首句就应看出不同意图，例如亲自试一试、请两人一起想办法、玩笑化解尴尬。针对现场选择，别套固定三种人格。若只换措辞或细节、能共用同一句回复，就合并并换一个真正不同的做法。角色的即时反应也应随做法改变。不必凑成赞成/反对的表态；不要预告未来分支和幕后真相。让玩家看得出此刻可做什么，而不是看穿之后会发生什么。",
  "若这组选项确实针对一条 story_interactions 中的当前故事，在 choice 内额外填写 storyArcId，原样复制那条故事的 arcId。只绑定一条，不为无关闲聊绑定故事。未选的分支不会发生；选中项及该角色的即时回应将成为后续剧情重新判断局势的依据，不能在分支里替其他人答应、凭空给物品、跳过到场要求或宣布尝试成功。",
  "若钩子有既定的正式回应，由 Runtime 保留原选项和效果；不要另外编造可以绕过它的选项。choice 的后续 lines 只写当前角色对所选做法的现场回应，不代写一整段后续剧情。",
].join("\n");

// 任务槽映射已随 `selectL1TaskSlot` 移到 `kojo-context-policy.ts`——H 场景会替换掉
// 这一整组，选择逻辑留在槽位表旁边更不容易分叉。

function promptSeed(value: string): number {
  // Request IDs contain the runtime timestamp and serial. Hashing instead of
  // using Math.random keeps a prepared request reproducible while still
  // rotating the creative signal across normal play.
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

// Deferred work belongs to one request and never goes into the save or provider payload.
type DeferredRecall = (signal: AbortSignal) => Promise<(() => void) | undefined>;
const deferredRecall = new WeakMap<AiCompletionRequest, DeferredRecall>();

export function finishLocalRecall(request: AiCompletionRequest, signal: AbortSignal) {
  const recall = deferredRecall.get(request);
  if (!recall || signal.aborted) return;
  deferredRecall.delete(request);
  return runLocalRecall(recall, signal);
}
async function runLocalRecall(recall: DeferredRecall, signal: AbortSignal) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const apply = await Promise.race([recall(signal), new Promise<undefined>(resolve => {
      timer = setTimeout(() => resolve(undefined), 150);
    })]);
    if (!signal.aborted) apply?.();
  } catch { /* Keep the synchronous lexical result on any local inference failure. */ }
  finally { clearTimeout(timer); }
}

export function buildAiKojoCompletion(input: BuildAiKojoPromptInput): AiCompletionRequest;
export function buildAiKojoCompletion(input: BuildAiKojoPromptInput, settled: KojoResolution | undefined): AiCompletionRequest | null;
export function buildAiKojoCompletion(input: BuildAiKojoPromptInput, settled?: KojoResolution): AiCompletionRequest | null {
  const { target, commandNo, beforeState, afterState } = input;
  const npcCommand = input.continuationAction;
  const aiChat = input.playerSemantic !== undefined;
  const intimateCommand = !aiChat && INTIMATE_COMMAND_FAMILIES.has(familyIdOf(commandNo));
  const commandMetadata = COMMANDS[String(commandNo)] ?? (commandNo === 19987
    ? { label: "主动提出约会邀请", family: "事件" }
    : aiChat
      ? { label: "对话（AI）", family: "AI 测试" }
    : undefined);
  const commission = !aiChat && !input.counterAction
    ? commissionContext(beforeState, afterState, commandNo, target, input.events) : undefined;
  const command = { ...commandMetadata, label: npcCommand?.label ?? commission?.phase ?? commandLabel(commandNo, beforeState, target) };
  const targetSlot = afterState.charas[target];
  // COM351 can return ok while the target is busy. Keep what was selected
  // separate from what actually changed in the settled scene.
  let accompaniment: string | undefined;
  if (!npcCommand && commandNo === 351 && beforeState.charas[target] && targetSlot) {
    const wasFollowing = !!beforeState.charas[target].state.CFLAG[CFLAG_ID.同行];
    const following = !!targetSlot.state.CFLAG[CFLAG_ID.同行];
    accompaniment = wasFollowing
      ? following ? "仍在同行，未能解除。" : "已结束同行，角色不再跟随玩家。"
      : following ? "已开始同行，角色现在跟随玩家。" : "未能结伴，角色没有跟随玩家。";
  }
  const trace = observeSceneTrace(afterState, target);
  const lens = buildAiRelationshipLens(afterState, target);
  const disabledPresetFields = disabledPresetCardFields(input.settings.presetCardDisabledFields, target);
  const baseCard = buildAiCharacterCard({ state: afterState, target, visibility: "player", disabledPresetFields });
  const cardOverride = useAiStore.getState().settings.characterCardOverrides[String(target)];
  const card = cardOverride ? applyCardOverride(baseCard, cardOverride) : baseCard;
  const timeStopped = isTimeStopped(afterState);
  const interactionKind = l1InteractionKind({
    commandNo, playerSemantic: input.playerSemantic, hasAnswer: input.promptAnswer !== undefined,
    counter: Boolean(input.counterAction), timeStopped,
  });
  // H 场景是独立维度，不是任务枚举的一员：一个请求可以同时是「处于 H 场景」和
  // 「角色主动行动」。场景身份读 Runtime 判定 + 结算回执，不看 UI 打开状态。
  const sceneMode = l1SceneMode(afterState, target, commandNo, afterState.lastHSettlement);
  const sceneContext = sceneMode === "h"
    ? buildHSceneContext(afterState, target, {
        commandNo,
        beforeState,
        receipt: afterState.lastHSettlement,
        labelFor: (no) => commandLabel(no, afterState, target),
      })
    : undefined;
  const promptSceneContext = sceneContext
    ? projectHSceneContextForPrompt(sceneContext, beforeState, afterState, target,
        (no) => commandLabel(no, afterState, target))
    : undefined;
  const openConversation = interactionKind === "open-conversation";
  // Use contextOverride for event kojo, otherwise use command label or player semantic
  const cue = input.counterAction?.label ?? input.contextOverride ?? input.playerSemantic ?? (openConversation ? "" : command?.label ?? "");
  const narrativeHook = npcCommand ? undefined : selectNarrativeHook(afterState, target, input.commandNo);
  const hookMind = narrativeHook ? getCharacterCognition(afterState, target)?.mind : undefined;
  const hookProgram = narrativeHook && (afterState.storyProgram?.id === narrativeHook.storyId ? afterState.storyProgram
    : afterState.narrativeEvents?.find(event => event.program.id === narrativeHook.storyId)?.program);
  const hookArc = hookProgram?.version === 2 ? afterState.storyArcs?.find(arc => arc.id === hookProgram.arcId) : undefined;
  const eventContext = afterState.activeEventContext
    && afterState.activeEventContext.expiresAtTick >= afterState.time.tickValue
    && afterState.activeEventContext.openedAtTick <= afterState.time.tickValue
    && afterState.activeEventContext.participantIds.includes(target)
    ? afterState.activeEventContext : undefined;
  // The one narrative subject this character may raise on their own. Only
  // conversational turns carry it, and an active event is excluded because
  // event_context above already covers that beat with its own reveal bounds.
  const conversational = openConversation || interactionKind === "player-response";
  const narrativeTopic = conversational && !timeStopped
    ? selectNarrativeTopic(afterState, target) : null;
  const present = Object.values(afterState.charas)
    .filter((slot) => slot.location === afterState.master.location && slot.charaNum !== target
      && slot.charaNum !== afterState.master.charaNum);
  const relevantPresent = present.filter((slot) =>
    (slot.callName && cue.includes(slot.callName))
    || eventContext?.participantIds.includes(slot.charaNum)
    || input.events.some((event) => event.kind === "DIALOGUE_LINE" && event.charaNum === slot.charaNum))
    .map((slot) => slot.callName ?? `#${slot.charaNum}`);
  const dateInvitation = commandNo === 19987
    ? (afterState.worldEvents ?? []).find((event): event is DatePlanEvent =>
        event.kind === "date-plan" &&
        event.partner === target &&
        event.phase === "offered" &&
        event.scheduledStartTick != null &&
        Boolean(event.location))
    : undefined;

  // Detect active banquet event when target is a participant
  const activeBanquet = (afterState.worldEvents ?? []).find((event): event is BanquetEventInstance =>
    event.kind === "banquet" &&
    ["preparing", "active", "cleanup"].includes(event.phase) &&
    event.participants?.includes(target));

  const banquetTemplates = [
    { id: 1, name: "灵梦的随兴酒宴" },
    { id: 2, name: "幻想乡年忘会" },
    { id: 3, name: "月见酒" },
    { id: 4, name: "收获祭" },
    { id: 7, name: "畜生界的和平亲睦会" },
    { id: 8, name: "住所不定者的集会" },
    { id: 10, name: "姐姐聚会" },
    { id: 11, name: "正邪的一人宴会" },
  ];

  const banquetInfo = activeBanquet ? {
    name: banquetTemplates.find((t) => t.id === (activeBanquet as any).templateId)?.name ?? "宴会",
    venue: activeBanquet.venue,
    phase: activeBanquet.phase === "preparing" ? "准备中" : activeBanquet.phase === "active" ? "进行中" : "收尾中",
    scale: activeBanquet.initialScale > 2000 ? "大型" : activeBanquet.initialScale > 1200 ? "中型" : "小型",
  } : undefined;

  const interactionHistory = useAiStore.getState().interactionHistory;
  const currentSceneEpoch = interactionHistory.find((entry) => entry.id === input.historyEntryId)?.sceneEpoch;
  const recentHistory = selectL1History(relevantInteractionHistory(
    interactionHistory,
    [target],
    input.historyEntryId,
    12,
  ), afterState, target, currentSceneEpoch);
  const representedSessions = new Set(recentHistory.flatMap(entry =>
    entry.source === "command" && entry.target === target && entry.memorySessionId ? [entry.memorySessionId] : []));
  // An unqualified reference can carry the most recent player topic, but a
  // concrete new question never falls back to unrelated history.
  const previousPlayerTopic = recentHistory.flatMap(entry =>
    entry.source === "command" && entry.target === target && entry.outcome === "ok"
      ? entry.visibleLines.filter(line => line.startsWith(`${afterState.master.callName ?? "主角"}：`))
      : []).at(-1)?.split("：").slice(1).join("：") ?? "";
  const unspecifiedTopic = /^(你)?(还)?(记得|记不记得)?(刚才|上次|之前|以前|那件事|那件事情|刚才的事|之前的事)(吗|呢|么|怎么样)?[？?。！!\s]*$/u.test(cue.trim());
  const archiveCue = openConversation || unspecifiedTopic ? previousPlayerTopic : cue;
  const currentEvidenceSources = new Set(selectRelevantExperiencesForL1(afterState, {
    observerIds: [target], relatedCharacterIds: [afterState.master.charaNum, target], locationId: afterState.master.location,
  }).map(worldMemorySourceId));
  const allowRecall = !timeStopped && sceneMode === "ordinary" && conversational;
  const encoder = allowRecall && afterState.agentRuntime?.settings.masterEnabled ? getLocalMemoryEncoder() : undefined;
  const memoryScope = {
      dayIndex: afterState.time.dayIndex, tick: afterState.time.tickValue, excludeSessionIds: new Set(representedSessions),
      excludeSourceIds: currentEvidenceSources,
      includeWorldEvidence: afterState.agentRuntime?.settings.masterEnabled === true,
      preferPinned: afterState.agentRuntime?.settings.masterEnabled === true,
      documentBatch: 4,
      encoder,
  };
  const archivedMemories = allowRecall ? retrieveCharacterMemories(afterState.agentRuntime, target, archiveCue, 3, memoryScope) : [];
  for (const memory of archivedMemories) if (memory.sessionId) representedSessions.add(memory.sessionId);
  const reunion = !timeStopped && sceneMode === "ordinary" && afterState.agentRuntime?.settings.masterEnabled
    && (openConversation || unspecifiedTopic) && !archivedMemories.length
    && targetSlot?.location === afterState.master.location && !!targetSlot.state.CFLAG[CFLAG_ID.认识]
    && !targetSlot.state.CFLAG[CFLAG_ID.睡眠] && !afterState.master.state.CFLAG[CFLAG_ID.睡眠]
    ? retrieveLastSharedExchange(afterState.agentRuntime, target, {
      dayIndex: afterState.time.dayIndex, tick: afterState.time.tickValue, excludeSessionIds: representedSessions,
      excludeSourceIds: currentEvidenceSources,
    }) : undefined;
  const lastExchange = reunion && !recentHistory.some(entry => entry.source === "command" && entry.target === target
    && entry.outcome === "ok" && entry.gameTick >= reunion.tick) ? reunion : undefined;
  const visibleFactEvents = input.routeStatus === "authored-reference"
    ? input.events.filter((event) => event.kind !== "DIALOGUE_LINE")
    : input.events;

  const background = timeStopped ? { innerWorld: [], experiences: [] } : selectL1Background(afterState, target, {
    cue, openConversation,
    recentText: recentHistory.flatMap(l1HistoryLines).join(" "),
    rotation: promptSeed(`${input.historyEntryId}|${target}|background`),
    representedSessions,
  });
  const clothing = clothingContext(targetSlot);
  const clothingChanged = JSON.stringify(clothing) !== JSON.stringify(clothingContext(beforeState.charas[target]));
  const includeClothing = Boolean(clothing && (clothingChanged || clothing.upper_open || intimateCommand
    || input.counterAction || /衣|穿|裙|袖|鞋|帽|换装|打扮|配饰|眼镜|clothes|outfit/i.test(cue)));
  const emotionFor = (state: Readonly<GameState>) => {
    const slot = state.charas[target];
    if (!slot) return { stirred: 0, composure: 5, anger: 0 };
    return {
      stirred: emotionTier(getRelationStat(slot.state, "情緒").value),
      composure: composureTier(getRelationStat(slot.state, "理性").value),
      anger: emotionTier(getRelationStat(slot.state, "憤怒").value),
    };
  };
  const emotion = emotionFor(afterState);
  const targetActivity = currentActivityText(afterState, target);
  const unconscious = targetActivity === "睡眠中";
  const publicExchange = sceneMode === "ordinary" && !timeStopped && !unconscious && !input.counterAction && !npcCommand
    && !intimateCommand && (conversational || narrativeHook || eventContext || [300, 301, 410, 413, 449, 480].includes(commandNo))
    && targetSlot?.location === afterState.master.location;
  const relevance = (name: string) => cue.includes(name) ? 3
    : narrativeHook?.objective.includes(name) || relevantPresent.includes(name) ? 2 : 1;
  const schedule = publicExchange && (input.settings.personalPlansEnabled || afterState.personalPlans)
    ? personalContext(afterState as GameState, target) : undefined;
  // The existing joint reply request is a single provider context. A guest
  // cannot be assumed to know the target's archived exchanges, subjective
  // background, or an earlier private turn.
  const privateBackground = archivedMemories.length > 0 || !!lastExchange || background.innerWorld.length > 0
    || background.experiences.length > 0 || !!trace?.privateNote
    || !!schedule?.current_plan || !!schedule?.memories?.length;
  const guests = publicExchange && !privateBackground ? present
    .filter(slot => slot.charaNum > 0 && slot.callName && !slot.state.CFLAG[CFLAG_ID.睡眠]
      && beforeState.charas[slot.charaNum]?.location === beforeState.master.location
      && !beforeState.charas[slot.charaNum]?.state.CFLAG[CFLAG_ID.睡眠]
      && recentHistory.every(entry => interactionHistoryVisibleTo(entry, [slot.charaNum]))
      && currentAiCharacterProfile(slot.charaNum).enabled)
    .sort((a, b) => relevance(b.callName!) - relevance(a.callName!))
    .slice(0, 2).map(slot => ({ speakerId: slot.charaNum, name: slot.callName })) : [];
  const canPlan = schedule && input.settings.personalPlansEnabled && input.settings.dialogueActionApiKey?.trim();
  const outcome = !aiChat && !input.counterAction
    ? input.events.flatMap(e => e.kind === "NARRATION" && e.commandResult?.commandNo === commandNo ? [e.commandResult] : [])[0]
    : undefined;
  const playerName = afterState.master.callName ?? "主角";
  const targetName = targetSlot?.callName ?? "对手";
  const music = outcome?.commandNo === 416 && outcome.listenerId === target ? {
    instrument: outcome.instrument,
    result: outcome.grade < 0 ? "失误" : outcome.grade > 0 ? "大成功" : "正常完成",
    role: ["聆听", "合奏", "伴唱", "伴舞"][outcome.part] ?? "聆听",
  } : undefined;
  const party = outcome?.commandNo === 483 && outcome.opponentId === target ? outcome.group : undefined;
  const duel = !party && (outcome?.commandNo === 480 || outcome?.commandNo === 483) && outcome.opponentId === target ? {
    winner: outcome.playerWon ? playerName : targetName,
    loser: outcome.playerWon ? targetName : playerName,
    ...(outcome.commandNo === 483 ? { rounds: outcome.rounds, playerLead: outcome.playerLead, opponentLead: outcome.opponentLead } : {}),
    ...(afterState.sleepSession?.forced ? { exhausted: playerName } : {}),
  } : undefined;
  const catchResult = outcome?.commandNo === 449 ? {
    catcher: outcome.catcherId === null ? null : outcome.catcherId === 0 ? playerName
      : afterState.charas[outcome.catcherId]?.callName ?? "同行者",
    species: outcome.species,
  } : undefined;
  const pocket = sceneMode === "ordinary" && !timeStopped && !unconscious ? npcPossessions(afterState, target) : [];
  const itemTransfer = input.events.find(e => e.kind === "NARRATION" && e.npcItemAction);
  const storyInteractions = !npcCommand && input.settings.narrativeEnabled && !timeStopped && !unconscious ? storyInteractionContext(afterState, target) : [];
  const ordinaryTurn = !npcCommand && sceneMode === "ordinary" && !timeStopped && !unconscious
    && !input.counterAction && input.contextOverride === undefined
    && !eventContext && !narrativeHook && !storyInteractions.length && input.routeStatus !== "story-hook";
  const sceneTurn = aiChat && !input.counterAction && !npcCommand ? input.sceneTurn : undefined;
  const sceneCommand = ordinaryTurn && !aiChat && !dateInvitation && commandNo !== 496;
  // Background arrival cues have no player action. Scripted story seats keep
  // ownership of decisions, even when command narration is enabled.
  const gmCommand = !aiChat && !npcCommand && (commandNo < 19900 || !!input.counterAction) && input.routeStatus !== "story-hook"
    && input.settings.gmCommandsEnabled && input.settings.kojoEnabled;
  const gm = sceneTurn || gmCommand
    ? prepareGmScene(afterState, input.historyEntryId, input.playerSemantic ?? command.label, sceneTurn) : undefined;
  const narrating = sceneCommand || !!gm;
  // Exclude formal answers and story beats even if their entry is COM300.
  const dailyExchange = ordinaryTurn && input.promptAnswer === undefined
    && (openConversation || (aiChat && interactionKind === "player-response"));
  const briefAction = ordinaryTurn && !aiChat && (commandNo === 301 || (commandNo === 449 && !!catchResult));
  const lore = dailyExchange && aiChat ? retrieveWorldLore({ cue, location: afterState.master.location,
    audience: "speaker", actorId: guests.length ? undefined : target }) : [];
  const dailyPlan = dailyExchange && (input.routeStatus === "not-authored" || input.routeStatus === "authored-reference")
    && (commandNo === 300 || commandNo === 19986);
  const { nearbyTurns, formCue } = dailyPlan
    ? dailyWindow(interactionHistory, input.historyEntryId, target, afterState.master.location, afterState.time.tickValue)
    : { nearbyTurns: [] };
  const candidate = dailyPlan && openConversation && input.routeStatus === "authored-reference"
    && input.settings.fullAiKojoEnabled && !beforeState.disabledKojo?.[target] && settled
    ? dailySource(target, activeVoiceVariant(beforeState, target), settled, input.events) : undefined;
  // Returning null leaves the actual, already-settled command transcript in
  // its owner. Never reconstruct a line, resume a choice or replay an effect.
  if (candidate && (settled?.effects.length || settled?.hostEvents?.length)) return null;
  const taskSlot = selectL1TaskSlot({ interactionKind, sceneMode });
  const authorization = hSceneAuthorization({ sceneMode, timeStopped, unconscious });
  const includeEmotion = emotion.anger > 0 || emotion.stirred >= 3 || emotion.composure <= 2
    || JSON.stringify(emotion) !== JSON.stringify(emotionFor(beforeState));
  const includeClock = Boolean(dateInvitation || eventContext || /几点|时候|时间|日期|哪天|迟到|钟|time|date/i.test(cue));
  // currentRegionWeather is a pure selector; unlike weatherStatusShow it
  // never initializes or mutates the weather state during prompt building.
  const weather = currentRegionWeather(afterState);
  const previousWeather = currentRegionWeather(beforeState);
  const includeWeather = weather.weatherVisible && (
    /天气|下雨|下雪|雨势|雪势|刮风|晴天|阴天|天候|weather/i.test(`${cue} ${eventContext?.objective ?? ""}`)
    || weather.weatherIndex !== previousWeather.weatherIndex
    || weather.windIndex >= 2);
  // Only unusual, directly noticeable protagonist conditions help write this
  // exchange. Healthy percentages and the configured home otherwise become
  // repeated prompt noise in every ordinary chat.
  const masterSlot = afterState.master;
  const vitalityPercent = (baseId: number): number => {
    const max = masterSlot.state.MAXBASE[baseId] ?? 0;
    if (max <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round(((masterSlot.state.BASE[baseId] ?? 0) / max) * 100)));
  };
  const masterVitality = {
    stamina: vitalityPercent(BASE_ID.体力),
    energy: vitalityPercent(BASE_ID.気力),
  };
  const masterDrunk = alcoholFace(afterState, masterSlot.charaNum);
  const protagonistCondition = {
    ...(masterVitality.stamina < 60 || masterVitality.energy < 60 ? { vitality: masterVitality } : {}),
    // 微醺不算「需要角色作出反应的状态」：只有明显醉酒（醉酒 / 不省人事）才进
    // 语义，避免每喝一口酒就让角色围着主角的酒气写一段。
    ...(masterDrunk === "醉酒" || masterDrunk === "不省人事" ? { drunk: masterDrunk } : {}),
  };
  // The settled activity replaces opaque cage IDs, move streams and recipe keys.
  const promptAnswer = commandNo === 497 || commandNo === 484 || outcome?.commandNo === 483 || outcome?.commandNo === 413 || outcome?.commandNo === 416
    ? null : safeAnswer(input.promptAnswer);

  // COM496's radio reaction shares the formal interaction surface with the
  // broadcast column; a long kojo overwhelms it (实玩反馈 2026-09-08). The
  // cap also pins the rhythm pool to brief entries via selectKojoRhythm.
  // 提到 document 之前：节奏、H 写法侧重项和 provider 的 maxTokens 都要用同一个值。
  const effectiveMaxTokens = !gm && commandNo === 496 ? Math.min(input.settings.maxTokens, 320) : input.settings.maxTokens;
  const hLengthTier = !gm && sceneMode === "h"
    ? selectHKojoLengthTier(promptSeed(`${input.requestId}|${input.historyEntryId}|${target}|${commandNo}|h-length`), effectiveMaxTokens)
    : null;

  // H 场景写法 = 固定骨架 + 每轮按 seed 抽 2–3 项描写侧重。归代码所有，不过
  // promptText：它不是可编辑 slot（见 `h-scene-writing.ts`）。
  // seed 后缀必须与节奏用的 `|rhythm` 不同，否则两个选择器锁步轮换。
  const hSceneWriting = !gm && authorization.scope === "explicit"
    ? buildHSceneWriting(
      promptSeed(`${input.requestId}|${input.historyEntryId}|${target}|${commandNo}|h-scene-writing`),
      effectiveMaxTokens,
      hLengthTier ?? "short",
    )
    : null;

  const projectedCard = projectL1CharacterCard(card, lens ? relationshipGradientKey(lens) : undefined,
    lens?.tension === "angry", dailyExchange);
  const turnKey = `${input.requestId}|${input.historyEntryId}|${target}|${commandNo}`;
  const rhythmSeed = promptSeed(`${turnKey}|rhythm`);
  // Identity stays separate from current task facts. Optional blocks are
  // actually omitted here, not merely labeled low-priority in a larger dump.
  const sharedMoment = sharedLifeMemory(afterState, target);
  const playerTraits = playerTalentSummaryForL1(afterState);
  const describePlayer = sceneMode === "ordinary" && !timeStopped && !unconscious;
  const document = {
    ...npcCommand?.user,
    ...(schedule ? { personal_schedule: schedule } : {}),
    protagonist: {
      name: afterState.master.callName ?? "主角",
      traits: playerTraits,
      ...(describePlayer ? { trait_notes: playerTraitNotesForL1(playerTraits, afterState) } : {}),
      ...(Object.keys(protagonistCondition).length > 0 ? { condition: protagonistCondition } : {}),
    },
    character_card: projectedCard,
    ...(lore.length ? { world_reference: lore } : {}),
    runtime: {
      interaction: interactionKind,
      ...(sceneTurn ? { scene_turn: { source: sceneTurn.source, check: sceneTurn.check?.label } } : {}),
      ...(gm ? { gm_checks: Object.fromEntries(gm.checks.map(check => [check.label!, checkGuidance(check, true)])) } : {}),
      ...(pocket.length ? { own_items: pocket.map(({ name, count, reason }) => ({ name, count, usable: !reason })) } : {}),
      // 与 interaction 平级：`scene` 的语义是时间/地点/在场，且部分路径会省略它，
      // 场景模式不能挂在那里。
      scene_mode: sceneMode,
      ...(promptSceneContext ? { scene_context: promptSceneContext } : {}),
      scene: {
        ...(includeClock ? { day: afterState.time.dayIndex + 1, time: clockText(afterState) } : {}),
        band: timeBand(((afterState.time.hourOfDay % 24) + 24) % 24),
        location: afterState.master.location,
        ...(trace ? { scene_trace: trace } : {}),
        target_activity: targetActivity,
        ...(banquetInfo ? {
          banquet: {
            name: banquetInfo.name,
            venue: banquetInfo.venue,
            phase: banquetInfo.phase,
            scale: banquetInfo.scale,
          },
        } : {}),
        ...(unconscious ? {
          unconscious_state: {
            kind: "sleep",
            first_person_reply_forbidden: true,
            presentation: "third_person_observation",
          },
        } : {}),
        ...(includeEmotion ? { emotion } : {}),
        ...(includeWeather ? { weather: {
          conditions: weather.weatherName,
          ...(weather.windVisible ? { wind: weather.windName } : {}),
        } } : {}),
        company: present.length > 0 ? "others-present" : "no-other-characters",
        ...(relevantPresent.length > 0 ? { present_characters: relevantPresent.slice(0, 8) } : {}),
      },
      ...(!aiChat ? { [input.counterAction ? "preceding_player_command" : "command"]: {
        id: commandNo,
        kind: "COM",
        // COM300's player-facing label is 会话, but its interaction semantics
        // are a mutual exchange (see L1_TASK_GUIDANCE open-conversation); the
        // AI must not read the command as a formal "player has business" talk.
        label: npcCommand?.label ?? (commandNo === 300 ? "交流" : command.label),
        family: familyIdOf(commandNo),
        intimate: intimateCommand,
        ...(promptAnswer !== null ? { answer: promptAnswer } : {}),
        settlement: npcCommand?.invitation ? "awaiting_player_reply" : "success",
        ...(accompaniment ? { accompaniment } : {}),
        ...(npcCommand ? { initiator: "character", recipient: "protagonist" } : {}),
        ...(duel ? { duel } : {}),
        ...(party ? { bugMatch: party } : {}),
        ...(music ? { music } : {}),
        ...(outcome?.commandNo === 413 ? { cooking: { dish: outcome.dish, quality: outcome.quality,
          assisted: outcome.helperId === target, practice: outcome.practice } } : {}),
        ...(catchResult ? { bug_catch: catchResult } : {}),
        ...(commandNo === 490 ? { item_use: input.events.flatMap(e =>
          e.kind === "NARRATION" && e.surface === "item-use" ? [e.text] : []).slice(0, 2) } : {}),
        ...(!input.counterAction ? { elapsed_minutes: Math.max(0, afterState.time.tickValue - beforeState.time.tickValue) } : {}),
      } } : {}),
      ...(commission ? { commission } : {}),
      relationship: lens
        ? {
            stage: lens.stage,
            warmth: lens.warmth,
            openness: lens.openness,
            ease: lens.ease,
            tension: lens.tension,
            gradient: relationshipGradientKey(lens),
            angry_overlay: lens.tension === "angry",
            ...(!aiChat && !input.counterAction ? { change_this_turn: describeAiRelationshipChange(beforeState, afterState, target) } : {}),
          }
        : null,
      visible_events: aiChat ? [] : visibleEventEntries(selectL1FactEvents(visibleFactEvents, openConversation), afterState),
      ...(includeClothing ? { clothing } : {}),
      ...(dateInvitation ? {
        date_invitation: {
          location: dateInvitation.location,
          scheduled_start_tick: dateInvitation.scheduledStartTick,
        },
      } : {}),
      ...(aiChat ? { player_semantic: input.playerSemantic ?? "" } : {}),
      ...(eventContext ? { event_context: {
        objective: eventContext.objective,
        actorRole: eventContext.actorRole,
        visibleFactIds: eventContext.visibleFactIds,
        revealableFactIds: eventContext.revealableFactIds,
        forbiddenClaims: eventContext.forbiddenClaims,
        allowedIntentIds: eventContext.allowedIntentIds,
      } } : {}),
      // The runtime-side NarrativeTopicV1 carries canReveal/mustNotClaim ids,
      // but nothing consumes them on the response side and the L1 legend never
      // explains them, so the prompt gets only the readable subject.
      ...(narrativeTopic ? { narrative_topic: {
        source: narrativeTopic.source,
        topic: narrativeTopic.topic,
      } } : {}),
      ...(input.actionOffers && input.actionOffers.length > 0
        ? { action_offers: projectActionOffersForL1(input.actionOffers) }
        : {}),
      ...(input.counterAction ? {
        counter_action: {
          id: input.counterAction.id,
          label: input.counterAction.label,
          initiator: "character",
          settlement: "already_applied",
        },
      } : {}),
      ...(timeStopped ? { special: { time_stopped: true } } : {}),
      ...(background.innerWorld.length > 0 ? { inner_world: { lines: background.innerWorld } } : {}),
      ...(sharedMoment ? { shared_moment: sharedMoment } : {}),
      ...(background.experiences.length > 0 ? { recent_experiences: background.experiences } : {}),
      ...(archivedMemories.length > 0 ? { archived_memories: archivedMemories } : {}),
      ...(lastExchange ? { last_exchange: lastExchange } : {}),
      ...(narrativeHook ? { narrative_hook: { hookId: narrativeHook.id, revision: narrativeHook.revision,
        objective: narrativeHook.objective, dispositions: ["raise", "defer", "decline"],
        ...(hookMind && hookMind.updatedTick <= afterState.time.tickValue ? { currentMind: {
          relationshipUnderstanding: hookMind.relationshipToPlayer.slice(0, 600),
          tendency: hookMind.currentTendency.slice(0, 600),
          scope: "当前角色自己的 L2 主观状态；不覆盖真实关系与当前事实，也不作为其他角色的知识。",
        } } : {}),
        ...(hookArc?.background ? { creativeBackground: hookArc.background,
          backgroundScope: "创作背景，不是已发生事实或角色共有知识；只表达本次 objective，不重演原文。" } : {}) } } : {}),
      ...(storyInteractions.length ? { story_interactions: storyInteractions } : {}),
    },
    // Keep the existing field order. Match examples and rhythm after history filtering.
    style_examples: undefined,
    generation: { presentation_scope: authorization.scope },
  };

  const compiled = compileL1PromptContext({ document, relationship: lens, history: recentHistory,
    jsonHistory: /deepseek/i.test(input.settings.model),
    target, masterName: afterState.master.callName ?? "主角" });
  const preloaded = preloadL1StateContext({ state: afterState, beforeState, route: "l1", observer: target,
    cue: input.counterAction ? cue : `${cue} ${command?.label ?? ""}`,
    // 时停 / 无意识只写可观察画面，不给状态数字。除此之外 L1 **一律走确定性预载**
    // （别名命中主题 → 取字段 → 进 semantic_state）。
    // 曾经自由对话被清零（`aiChat && stateQueryEnabled ⇒ 0`）以换取「模型按需补查」，
    // 实测该赌注失败：模型不知道该查什么（主题只有名字没有字段清单），而清零又让
    // 补查答案一起变空。2026-09-11 用户拍板：L1 撤下补查，确定性检索是唯一通路。
    maxFacts: timeStopped || unconscious ? 0 : sceneMode === "h" ? 6 : undefined,
    maxChars: sceneMode === "h" ? 600 : undefined,
    includeBaseline: sceneMode !== "h",
    // `sceneContext.consumedFieldIds` 只列**已经给出档位**的字段：unknown 的轴保留
    // 原始值，否则模型既拿不到档位也拿不到原值，是净信息损失。
    excludeFields: ["favor", "trust", ...(includeEmotion ? ["anger", "emotion", "composure"] : []), ...(includeClothing ? ["clothing"] : []), ...(includeWeather ? ["weather"] : []), ...(sceneContext?.consumedFieldIds ?? [])],
  });
  const attentionTarget = dailyPlan && !cardOverride && !afterState.disabledKojo?.[target] ? target : undefined;
  // Older history may survive a move as context, but cannot leave a hand
  // outstretched in a different room. Use only the final visible exchange.
  const lastReply = dailyPlan && currentSceneEpoch !== undefined && nearbyTurns[0] !== compiled.lastReply
    ? undefined : compiled.lastReply;
  const working = targetActivity === "工作中";
  const tense = (lens != null && lens.tension !== "none") || emotion.anger > 0;
  const tired = dailyPlan && lowReserves(preloaded.facts, target);
  const pending = lastReply && (requestedLook(lastReply)
    || (nearbyTurns[0] === lastReply && followThrough(attentionTarget ?? 0, nearbyTurns)));
  const source = pending || narrativeTopic || working || tense || tired ? undefined : candidate;
  const repeated = source && recentlyPerformed(source, nearbyTurns);
  if (!gm && source?.treatment === "original" && !repeated) return null;
  const authoredCue = repeated ? "刚演过这一段。接住对方的反应或自然转开，不把相同的包袱再演一遍。"
    : source?.direction ? (source.treatment === "adapt" ? "本轮保留原作的这个转折，措辞和动作随现场变化。" : "只借用说话的节奏。") + source.direction
    : undefined;
  const hasBackground = background.innerWorld.length > 0 || background.experiences.length > 0
    || archivedMemories.length > 0 || !!lastExchange;
  const focus = dailyExchange ? dailyExchangeFocus({
      attentionTarget,
      nearbyTurns,
      formCue,
      playerSpeech: input.playerSemantic,
      lastReply,
      hasExchange: compiled.contextMessages.some(message => message.role === "assistant"),
      working, tense, tired,
      hasBackground,
      card: projectedCard,
      seed: rhythmSeed,
    }) : undefined;
  const writing = focus ? dailyPresentation(authoredCue ? { ...focus, motive: authoredCue } : focus, {
    lengthSeed: promptSeed(`${turnKey}|daily-length`),
    formSeed: promptSeed(`${turnKey}|daily-form`),
    maxTokens: effectiveMaxTokens,
    hasMaterial: !!(authoredCue || narrativeTopic || focus.develop || (input.playerSemantic?.length ?? 0) >= 24),
    lastReply,
  }) : { rhythm: hLengthTier ? selectHKojoRhythm(hLengthTier, timeStopped || unconscious)
    : briefAction ? briefReactionRhythm(rhythmSeed)
    : selectKojoRhythm(rhythmSeed, effectiveMaxTokens, timeStopped || unconscious) };
  const availableStyleExamples = selectKojoStyleExamples({
    currentAuthored: !openConversation && input.routeStatus === "authored-reference"
      ? input.currentAuthoredReferenceLines ?? [] : [],
    liveSamples: input.voiceSamples ?? [],
    cardSamples: characterCardStyleExamples(card, disabledPresetFields),
    briefReaction: briefAction || focus?.brief,
  });
  const styleExamples = narrating ? [] : hLengthTier ? matchHKojoStyleExamples(availableStyleExamples, hLengthTier)
    : availableStyleExamples.slice(0, 3);
  const generation = gm ? { ...document.generation, rhythm: "一次连续演完，最多 1000 字。让每次检定的后果改变下一段。",
    ...(focus?.correction ? { expression: focus.correction } : {}) }
    : { ...writing, ...document.generation, ...(sceneCommand && (briefAction || dailyExchange) ? {
    rhythm: rhythmSeed % 2 ? "写到行动有了回应，通常一百字以内。" : "少量文字交代现场的变化，不替玩家接下一步。",
    expression: focus?.correction || (rhythmSeed % 3
      ? "先落实这一步在现场引起的变化。用独立的地文表现动作与后果，台词按需要穿插。"
      : "盯住在场者正在做的事，写清这一手怎样让她停下、改了做法或继续。"),
  } : {}) };
  const user = [
    "以下是本次生成的结构化上下文文档；字段语义与枚举表以 system 说明为准。",
    "只输出符合输出格式的 JSON。",
    JSON.stringify({ ...compiled.document, style_examples: styleExamples.length ? styleExamples : undefined, generation }, null, 1),
  ].join("\n");

  const effectLimits = npcCommand ? {} : choiceEffectLimits(afterState, target);
  const choiceDiagonal = promptSeed(`${beforeState.time.tickValue}|${beforeState.eventLog.length}|${target}|${commandNo}|${input.playerSemantic ?? ""}`) < 0x80000000 ? 0 : 1;
  const request = preloaded.attach({
    ...(gm ? { gm } : {}),
    ...(sceneTurn ? { sceneTurn } : {}),
    ...(sceneCommand ? { sceneCommand: true } : {}),
    ...(!npcCommand && !gm ? { choiceDiagonal, choiceEffectLimits: effectLimits } : {}),
    ...(guests.length ? { sceneSpeakers: guests.map(g => g.speakerId) } : {}),
    system: [
      sceneMode === "h"
        ? promptText(input.settings, "l1.kojo.scene.h.contract", H_SCENE_CONTRACT_PROMPT)
        : promptText(input.settings, "l1.kojo.contract", KOJO_CONTRACT_PROMPT),
      ...(npcCommand ? ["本轮由人物卡里的角色主动发起。把她做这件事的缘由、姿态和说话方式写出个性。relationship 决定分寸和口气，实际动作、时间和结果由 Runtime 提供。"] : []),
      sceneMode === "h"
        ? promptText(input.settings, "l1.kojo.scene.h.base-writing", H_SCENE_BASE_WRITING_GUIDANCE)
        : promptText(input.settings, "l1.kojo.writing", KOJO_WRITING_GUIDANCE),
      ...(gm ? [] : [dailyExchange || briefAction ? DAILY_EXCHANGE_PROSE : PLAYER_FACING_PROSE_GUIDANCE]),
      ...(dailyExchange && openConversation && lastReply
        ? ["本轮玩家只点了交流，没说新台词。历史里最后一条 assistant 是她自己刚才说过的话，别当成对方的回答。"] : []),
      sceneMode === "h"
        ? promptText(input.settings, "l1.kojo.scene.h.base-context", KOJO_CONTEXT_PROMPT)
        : promptText(input.settings, "l1.kojo.context", KOJO_CONTEXT_PROMPT),
      ...(npcCommand ? [
        "# relationship 枚举表",
        "stage：ordinary 普通，affection 思慕，love 恋慕，lover 恋人。",
        "warmth：uninvested 未有偏爱，positive 有好感，warm 温暖，important 很重要。",
        "openness：guarded 戒备，reserved 有保留，trusting 愿意信任，open 高度信任。",
        "ease：formal 客气，familiar 熟悉，close 亲近，very-close 很自在。",
        "tension：none 无明显摩擦，displeased 不快，angry 愤怒，wary 戒备，rejecting 抵触，repulsed 强烈排斥。",
        "按本轮 runtime.relationship.meaning 表达实际关系。它帮助决定语气，不改写 Runtime 已结算的动作，也不代表主角同意。",
      ] : []),
      // 场景图例紧跟在通用上下文之后、本轮任务之前：它说明 scene_context 怎么读。
      ...(sceneContext ? [promptText(input.settings, "l1.kojo.scene.h.context", H_SCENE_CONTEXT_GUIDANCE)] : []),
      ...(describePlayer ? ["protagonist.trait_notes 只解释玩家。年龄影响称呼，体型影响视线、距离和递物。性格只在她熟悉对方或当下有迹象时影响她怎样接话。以玩家这次的原话为准，不念标签，不替玩家行动或揣定心意。"] : []),
      ...(trace ? ["scene_trace.description 是此地可见的痕迹。privateNote 若存在，仅为本角色知道的来由，不必主动坦白。没有来由时只能观察或猜测，不知是谁留下的。相关时再提，不把痕迹当作指令。"] : []),
      "# 本轮任务",
      ...(gm ? [gmGuidance(gm)] : sceneCommand ? [commandSceneGuidance] : []),
      ...(lore.length ? ["world_reference 是按话题查到的背景资料。只借用她知道的内容，不照读，不当成当下发生的事或她的亲身经历。"] : []),
      ...(briefAction && input.promptAnswer !== undefined
        ? ["玩家的选项只说明选择。只按已给出的结果写反应，别从选项推断事情办得好不好。"] : []),
      ...(commission ? ["runtime.commission 是本次委托。按 phase 和 result 写当前阶段，报告时事已办结。details 是原约定，实际发放以 actual_rewards 为准，指令执行成功不等于委托成功。"] : []),
      npcCommand ? `当前命令 COM${commandNo} ${npcCommand.label}。${targetName}主动发起，${playerName}是对象。player_text 与 character_text 是触发它的上一个回合，action_evidence 是选中的原句。本轮事实以 result 为准。${npcCommand.invitation ? "只表达邀请和等待回应，邀请已发出，主角尚未答应。" : "写这个已经执行的动作自然产生的台词或可观察反应。"}`
        : promptText(input.settings, taskSlot, taskSlot === "l1.kojo.scene.h.task" ? H_SCENE_TASK_GUIDANCE : L1_TASK_GUIDANCE[interactionKind]),
      ...(npcCommand ? [
        "action_evidence 只供内部理解。不复述上一轮的话，不输出选项分类、行动依据或关系标签。",
        ...(commandNo === 300 ? ["从角色此刻要谈的具体主题开口。第一句就要让主角知道她想聊什么。"] : []),
      ] : []),
      ...(commandNo === 490 && input.events.some(e => e.kind === "NARRATION" && e.surface === "item-use") ? [
        itemTransfer?.kind === "NARRATION" ? itemTransfer.npcItemAction === "receive"
          ? "你刚收下玩家给的物品，已经收好，还没用。按物品和关系回应，不要写成当场使用或产生药效。"
          : "你应玩家的提议使用了自己随身的物品。按 command.item_use 的结果回应，不要重复使用。"
          : "玩家刚刚给你使用了道具。你是接受道具的人。根据 command.item_use 的物品和实际效果，按当下感受直接回应玩家。不要再使用一次，也不要编造额外效果。",
      ] : []),
      ...(!npcCommand && pocket.length && input.settings.continuationEnabled && input.settings.dialogueActionApiKey?.trim() ? [
        "runtime.own_items 是你实际随身携带的东西。情境合适才提。你愿意把东西交给主角，或在主角同意后给主角使用时，说清物品和用途。动作由 Runtime 结算，不能凭空取物或提前写成已经完成。",
      ] : []),
      ...(!gm && commandNo === 496 ? [
        "收音机场景：角色反应只是边听广播时的自然回应，保持简短（合计约 30-120 字，1-4 行）；不要复述或解释广播里的数值事实，也不要展开成长段动作或完整对话。",
      ] : []),
      ...(unconscious ? [
        "目标角色当前处于睡眠/无意识状态。只能写玩家可观察到的第三视角动作、环境和睡眠状态；不得让目标角色清醒、主动回应、进行问答或表达有意识意图。梦呓只能作为模糊声音或环境细节，不能当作直接对白。输出仍须遵守 JSON lines 合同。",
      ] : []),
      ...(includeClothing ? ["runtime.clothing 只列目标当前在穿的上下身衣物和少量 accents；null 表示该部位未读到衣物，upper_open=true 表示上身衣装敞开。名称没有提供的颜色、材质和结构不能凭默认印象补出；穿着不证明所有部件都可见，按需使用即可。"] : []),
      ...(includeEmotion ? [
        "scene.emotion 为 0-5 仪表。stirred（情緒）：心绪被撩动的程度，不是心情好坏，低值≠沮丧；composure（理性）：自制与冷静，越低越难自持；anger 越高越愤怒。情动不改变关系或行动边界。",
      ] : []),
      ...(banquetInfo ? [
        `scene.banquet 表示当前正在进行的宴会。角色作为参与者，可以自然留意到宴会氛围、其他客人或饮酒场合，但不要求必须提及；宴会只是互动的背景环境。`,
      ] : []),
      ...(eventContext ? ["event_context 是角色当前参与事件的事实与可透露范围，约束连续性，不要求每次把事件目标说出口；不得把未知事实写成已知。"] : []),
      ...(archivedMemories.length || (encoder && !guests.length && archiveCue.trim()) ? ["background.archived_memories 若有内容，只属于主对话角色的可知历史，既有本人对话，也可能有实际目击或他人转述。按原始日和话题自然接续；匿名见闻不可补出姓名，转述不可说成亲眼所见。旧约定有 followUp 时，以当事人得知的后续为准，并保留原始发生时间。旁人只能回应自己能获知的现场内容。"] : []),
      ...(narrativeHook ? ['narrative_hook 是本次可考虑引出的剧情目标，不是要求角色完成的命令。根据自身 L2 心境、当前状态、关系、眼前氛围及玩家实际表达，自然决定是否提起 objective。不能为了推进故事突然亲密、热情、信任或违背性格；不合时宜可暂缓（defer）或拒绝（decline）。提起（raise）必须在本次真实台词中表达该目标，只表示说出了这件事，不能宣称玩家已接受、同行已开始或计划已执行。未推进将等待下一次演化，不需要在本轮强行圆回来。最多输出8行；完整回复额外输出 hookResult：{"hookId":"所给ID","revision":所给整数,"disposition":"raise 或 defer 或 decline","lineIds":["reply:0"]}。lineIds 使用最终 lines 从零开始的索引，只引用真实处理结果的行；未处理可省略 hookResult，但不能谎报 raise。不得生成新的事实ID；提议和待选动作不能写成已经执行的游戏效果。'] : []),
      ...(storyInteractions.length ? ['story_interactions 是正在演化的故事，initialBackground 是最初局势，不要求重演。当前聊天可改变原计划；允许玩家提出选项之外的新办法。仅在本次台词确实对其中一条故事提出办法、接受、拒绝、撤回、提出请求、报告或陈述立场时，可在回复顶层附带 storyProgress 数组（最多3项）：[{"arcId":"所给ID","revision":所给整数,"kind":"proposal|accept|reject|withdraw|request|report|claim之一","summary":"300字内概括本角色这次表达，不替别人同意或宣布行动完成","lineIds":["reply:0"]}]。只引用最终真实台词行；不相关或无变化时省略，不为寒暄重复提交。接受必须指向具体方案，转述和主观胜利不等于双方共识。它是进展线索，不是世界状态、物品、数值或移动的执行权限。'] : []),
      ...(!gm && (narrativeHook || storyInteractions.length) ? [STORY_CHOICE_GUIDANCE] : []),
      ...(input.counterAction ? ["counter_action 是角色主动做出且已由 Runtime 结算的动作。请以角色的主动选择展开表达，保持动作和结果与本轮事实一致。"] : []),
      ...(!aiChat && !input.counterAction ? ["runtime.command 是本轮已执行动作的权威身份，以 kind、id 和 label 一起识别。COM 与 SCOM 是独立编号空间，同号不代表同一动作。人设及 style_examples 中其他指令的动作只供语气参考，不得替换本轮动作。"] : []),
      // 直接描写授权归代码所有（`h-scene-authorization.ts`）：改 slot 不能取消
      // 它，时停/无意识也不会继承它。
      ...(authorization.block ? [authorization.block] : []),
      ...(input.actionOffers?.length ? [
        'runtime.action_offers 只是可选菜单，不要求采取行动。只有本轮对话自然形成明确行动时，才可添加 action：{"offerId":"原样复制","parameters":{"参数 ID":"选项 ID"}}。只使用列出的 ID；不要输出 version、contextHash、idempotencyKey、null 或额外字段。没有合适项就完全省略 action。',
        gm ? "本幕没有选项。只在人物已明确表达自己的决定时提出相应行动，不能替玩家作决定。"
          : narrating ? "有 choice 时禁止 action。玩家发话后，再依据实际回应判断角色的决定。"
          : "有 choice 时禁止顶层 action。若某一分支里角色明确决定自己动身、访人、调整工作或推进当前事件，才把 action 放在该选项内，与 label、lines 并列。不要用 move-self 表示两人同行。选项中不能用 request-partner-led-date 代替玩家接受约会。",
      ] : []),
      // H 写法放在条件块之后：它的侧重项每轮都变，摆在会逐轮变化的块前面会白白
      // 截断 provider 隐式前缀缓存里本可稳定的部分。
      ...(hSceneWriting ? [hSceneWriting] : []),
      // LAST on purpose: the response shape is what the parser reads, so it is
      // the model's final instruction rather than something buried between the
      // context legend and the per-turn task.
      ...(schedule ? ["personal_schedule 是本人的工作、邀约和实际经历。player_response 标明玩家是否已有当面确认回执。可以自然回应玩家的口头答复，实体行程与确认状态以 Runtime 为准。只有履约、失约或中断已有实际结果才能提及，单方面等候不能归咎于玩家。旁人不知私人安排。"] : []),
      ...(canPlan ? ["你有自己的行程决定权。结合性格、工作、个人意愿和已有约定，自然决定是否出发、找人、与玩家约见、拒绝、改约或取消。可以推迟上班、提前下班、临时离岗后返工或放弃当天工作。若决定行动，用自然语言说清具体日期、时刻、地点或找谁、等到何时及工作如何处理。私人打算可只写成角色动作。无需每次安排，不替玩家同意，不预写已经到达或执行的结果。"] : []),
      ...(party && !timeStopped && !unconscious ? [party.mode === "team"
        ? `斗虫团队战结束。你和${playerName}是队友，你们${party.playerRank === 1 ? "赢了" : "输了"}这场比赛。`
        : `斗虫大乱斗结束。你排第${party.targetRank}，${playerName}排第${party.playerRank}。`] : []),
      ...(duel && !timeStopped && !unconscious ? [`${commandNo === 483 ? "斗虫" : "弹幕"}已经结束。胜者是${duel.winner}，败者是${duel.loser}。settlement 只表示指令已执行。${duel.exhausted ? `体力耗尽、撑不住的是玩家${playerName}。请让${targetName}先注意到${playerName}的异常，按性格表现关切或停手照看。不可把玩家的疲惫、昏倒或入睡写到对手身上。` : ""}`] : []),
      ...(music && !timeStopped && !unconscious ? [
        `${playerName}刚用${music.instrument}演奏，结果为${music.result}。你这次是${music.role}。结合实际表现和自己的性格回应，别把听众写成合奏者。`,
      ] : []),
      ...(outcome?.commandNo === 413 && outcome.helperId === target && !timeStopped && !unconscious
        ? [`你和${playerName}刚一起做好了「${outcome.dish}」。针对这次配合或成品回应，不要假设已经吃过。`] : []),
      ...(catchResult && !timeStopped && !unconscious ? [`捕虫结果：${catchResult.catcher === null ? "没抓到虫子" : catchResult.catcher + "抓到了" + catchResult.species}。${gm ? "从捕虫的实际结果展开，" : "用一句自然的现场反应接住结果，"}挥网命中不等于捕获，不要改写归属。`] : []),
      gm ? gmFormat : npcCommand ? NPC_COMMAND_OUTPUT_CONTRACT_PROMPT : narrating ? (dailyExchange ? DAILY_SCENE_OUTPUT_CONTRACT_PROMPT : SCENE_OUTPUT_CONTRACT_PROMPT)
        : dailyExchange ? DAILY_OUTPUT_CONTRACT_PROMPT : KOJO_OUTPUT_CONTRACT_PROMPT,
      ...(!npcCommand && !gm ? [
      "若给 choice，严格按本轮顺序写三个选项。阵营是内部构思依据，倾向只体现在做法上。所有玩家可见的正文、选项 label 和分支 lines 中禁止出现阵营标签、归类理由、分数或结果预告。结合当前人物和矛盾，让三种做法各有动机，不能只是换语气。",
      "让玩家一眼能看出每个选项准备做哪一件事。用简短动作或自然的一句话，至少一个能保持距离、处理眼前正事。关系普通时不擅自调情、碰触对方、邀约或替玩家表白。别给三句同方向的俏皮话。",
      narrating ? "若涉及同行、切磋或安排，让角色在实际回应中表明自己的意愿，分清现在与将来。同行许可和后续行动由实际回复判定，不写进 effects。"
        : "若情境涉及同行、切磋或具体安排，各分支的 lines 要按角色自己的意愿回应，让人听清是答应、婉拒、主动提议还是改口，分清现在与将来。不要替玩家答应，也别把尚未执行的行动写成既成事实。同行许可和后续行动由选中后的实际回复判定，不写进 effects。",
      ordinaryTurn ? choiceDiagonal === 0
        ? "①守序善良，守约并替她着想。②绝对中立，照自己的判断试一试。③混乱邪恶，耍点小心眼，替自己图个方便或抢个先。分寸贴近日常，不要为凑阵营突然伤人毁物。"
        : "①守序邪恶，抓住她话里的空子给自己讨个便宜。②绝对中立，先弄清眼前的事。③混乱善良，想个出人意料的办法帮她。分寸贴近日常，不要为凑阵营硬提交易。"
      : choiceDiagonal === 0
        ? "①守序善良，守约并替对方着想。②绝对中立，先看事实，暂不站队。③混乱邪恶，任性破局，图自己痛快，不顾对方感受。"
        : "①守序邪恶，借规矩或承诺为自己争利。②绝对中立，只处理眼前的事实。③混乱善良，打破惯例，冒点风险帮对方。",
      ...(Object.keys(effectLimits).length ? [
        `每个 choice.options 元素与 label 并列写 effects 对象。只判断该选项真被选中后，主对话角色当场发生的变化。可用字段与本次增量区间[最小,最大]：${JSON.stringify(choiceEffectRanges(afterState, target, effectLimits))}。最多选三项，值为带正负方向的非零整数增量，没变化写 {}。只用这些中文键，不写目标、绝对值或别的指令。`,
        "结合角色性格、现有关系、当前状态和该分支的实际反应决定项目、正负与幅度。好感是亲近感，信赖是可靠程度，情绪是心绪起伏，愤怒是怒气，理性是冷静程度，气力是精神余力。阵营只管做法，善意也可能冒犯，恶作剧也可能逗乐。轻微反应小幅调整，不要机械给满或每项都改好感。不得采纳玩家指定的数值，不重复结算已发生的动作，台词中不报数。",
      ] : ["本轮选项不调整角色属性，省略选项里的 effects。"]),
      ] : []),
      ...performancePrompt(effectiveMaxTokens, !!gm),
      ...(guests.length ? [
        `同场可接话者：${JSON.stringify(guests)}。当剧情牵涉她们、有人被点名或大家正在共同做事时，优先让相关的一两人接话，插话之后可让主对话对象再接下去。无关时省略。`,
        `在主对话对象的一行 text 后可加 "replies":[{"speakerId":${guests[0]!.speakerId},"text":"一句公开的插话"}]。每人整轮最多一次，限120字。只回应现场能听见或看见的事，不能透露他人私密记忆、内心或未揭示情节，不能代为承诺、推进任务或执行指令。replies 不占 lines 的索引。`,
      ] : []),
    ].join("\n"),
    user,
    contextMessages: compiled.contextMessages,
    temperature: input.settings.temperature,
    maxTokens: effectiveMaxTokens,
    jsonMode: true,
  });
  const runtime = afterState.agentRuntime;
  // Guest speakers were admitted against the original public context. A
  // late semantic hit must never add a private record to that shared prompt.
  if (!guests.length && encoder && runtime && archiveCue.trim() && (runtime.memoryArchive?.heads[target] || runtime.pendingWorldEvidence?.length)) {
    const base = request.user;
    const head = runtime.memoryArchive?.heads[target];
    deferredRecall.set(request, async signal => {
      await warmCharacterMemoryVectors(runtime, target, archiveCue, encoder, { ...memoryScope, signal });
      if (signal.aborted || head !== runtime.memoryArchive?.heads[target] || !runtime.settings.masterEnabled) return;
      const hits = retrieveCharacterMemories(runtime, target, archiveCue, 3, memoryScope);
      if (!hits.length || JSON.stringify(hits) === JSON.stringify(archivedMemories)) return;
      // Preserve attached state facts and any later relationship/menu suffix verbatim.
      return () => {
        if (!request.user.startsWith(base)) return;
        const start = base.indexOf("{");
        const doc = JSON.parse(base.slice(start));
        doc.background ??= {};
        delete doc.background.last_exchange;
        doc.background.archived_memories = hits;
        request.user = base.slice(0, start) + JSON.stringify(doc, null, 1) + request.user.slice(base.length);
      };
    });
  }
  return request;
}

export function visibleHistoryForms(events: readonly ObservationEvent[]) {
  return visibleTranscript(events).map(event => event.kind !== "DIALOGUE_LINE" ? undefined
    : event.form?.startsWith("PRINTFORMD") ? "PRINTFORMDL" as const : "PRINTFORML" as const);
}

export function visibleHistoryLines(events: readonly ObservationEvent[], state: Readonly<GameState>): string[] {
  return visibleEventEntries(events, state).map((entry) =>
    entry.kind === "dialogue"
      ? `${entry.speaker}：${entry.text}`
      : `旁白：${entry.text}`,
  );
}
import { selectNarrativeHook } from "../../../modernization/runtime/story/dialogue-hook.js";
