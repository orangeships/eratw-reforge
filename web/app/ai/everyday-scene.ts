import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import { rollScene, scenePalette, settleScene, type SceneLane, type ScenePressure } from "../../../modernization/runtime/story/scene-rolls.js";
import { selectNarrativeTopic } from "../../../modernization/runtime/story/topic.js";
import { sharedLifeMemory } from "../../../modernization/runtime/world/life-history.js";
import { observeSceneTrace } from "../../../modernization/runtime/world/scene-traces.js";
import { describePlan } from "../../../modernization/runtime/world/personal-plans.js";
import { checkHehai } from "../../../modernization/runtime/world/detection.js";
import { privateRoomOwner } from "../../../modernization/runtime/world/private-room.js";
import { memoryContentId } from "../../../modernization/runtime/agent/memory-archive.js";
import { familyIdOf } from "../game/command-families.js";
import { isTimeStopped } from "../../../modernization/runtime/command/h-mode.js";
import { l1SceneMode } from "../../../modernization/runtime/ai-state/h-scene-context.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { currentAiCharacterProfile, currentAiSettings, useAiStore } from "./store.js";
import { recentSharedChoice, sharedTableDialogue } from "./memory-archive.js";
import { buildAiRelationshipLens } from "./relationship-lens.js";
import type { AiGeneratedLine, AiCommandHistoryEntry, PreparedAiKojoRequest, ArrivalTrigger } from "./types.js";

/** Same reader as the ordinary command. No menu or state change on a missed opportunity. */
export function sceneAvailable(state: GameState) {
  const settings = currentAiSettings();
  return !!(settings.enabled && settings.narrativeEnabled && state.agentRuntime?.settings.masterEnabled
    && settings.baseUrl.trim() && settings.model.trim()
    && !state.walkSession && !state.sleepSession && !state.training && !isTimeStopped(state)
    && !state.narrativeSituationSession && (!state.storyProgram || ["completed", "aborted"].includes(state.storyProgram.status)));
}

export function everydayAvailable(state: GameState, actor: number) {
  const who = state.charas[actor];
  return !!(sceneAvailable(state) && actor > 0 && currentAiCharacterProfile(actor).enabled
    && who && who.location === state.master.location && !who.state.CFLAG[CFLAG_ID.睡眠]);
}

/** A player-initiated L1 turn needs the current AI partner, not the
 * background director, its private memories, or a campaign API key. */
export function canPlayScene(state: Readonly<GameState>, actor: number, kind?: "scene" | "chat") {
  if (kind === "scene") return everydayAvailable(state, actor);
  const who = state.charas[actor];
  const settings = currentAiSettings();
  return !!(settings.enabled && settings.model.trim() && settings.baseUrl.trim()
    && actor > 0 && currentAiCharacterProfile(actor).enabled && who && who.location === state.master.location
    && !who.state.CFLAG[CFLAG_ID.睡眠] && !state.training && !state.walkSession && !state.sleepSession && !isTimeStopped(state)
    && !state.narrativeSituationSession && (!state.storyProgram || ["completed", "aborted"].includes(state.storyProgram.status)));
}

export interface EverydayEvidence {
  decided?: boolean;
  keptOriginal?: boolean;
  events?: readonly ObservationEvent[];
  arrival?: { trigger: ArrivalTrigger; sceneEpoch: number };
}
export interface EverydayPlan {
  historyId: string;
  lane: SceneLane;
  source: string;
  background: boolean;
  next: ScenePressure;
}

function sceneFamily(command: number) {
  return ["comm", "daily", "kaji"].includes(familyIdOf(command));
}
/** Use only completed, local, ordinary actions as opportunities. Never copy
 * the player's whole transcript to a witness or to another location. */
export function witnessedOpportunity(state: GameState, command: number) {
  return sceneFamily(command) && !state.training && !state.sleepSession && !state.walkSession
    && !isTimeStopped(state) && privateRoomOwner(state, state.master.location) === null;
}

export function everydayCue(state: GameState, actor: number, command: number, historyId: string,
  chat?: string, evidence: EverydayEvidence = {}) {
  const arrival = evidence.arrival;
  const empty = actor === 0 && arrival?.trigger === "player-arrived";
  if ((!arrival && !chat && !sceneFamily(command)) || !(empty ? sceneAvailable(state) : everydayAvailable(state, actor))
    || l1SceneMode(state, actor, command, state.lastHSettlement) !== "ordinary"
    || state.activeEventContext?.participantIds.includes(actor) && state.activeEventContext.expiresAtTick >= state.time.tickValue) return;
  const tick = state.time.tickValue, location = state.master.location;
  const log = useAiStore.getState().interactionHistory;
  const current = log.find(e => e.id === historyId && e.source === "command");
  const history = log.filter((e): e is AiCommandHistoryEntry =>
    e.source === "command" && e.id !== historyId && e.outcome === "ok" && e.gameTick <= tick);
  const quiet = { invite: false } as const;
  const epoch = arrival?.sceneEpoch ?? current?.sceneEpoch;
  const nearby = history.filter(e => e.location === location && tick - e.gameTick < 180
    && (epoch === undefined || epoch === e.sceneEpoch));
  const previous = useAiStore.getState().scenePressure;
  // Authored variants can print different numbers of lines for the same turn.
  // The speaker's opportunity must not depend on how much text got printed.
  const seed = JSON.stringify([location, tick, actor, command, history.length, ...(arrival ? [arrival.trigger, arrival.sceneEpoch] : [])]);
  const draw = rollScene(seed, previous);
  const settings = currentAiSettings();
  const missed = settleScene(previous, draw, []);
  if (!settings.ambientEnabled) missed.surprise = previous?.surprise ?? 95;
  // Reserve misses now. A rejected, cancelled or stale reply never spends a hit.
  useAiStore.setState({ scenePressure: missed });
  const observing = current?.source === "command" && current.target <= 0 && witnessedOpportunity(state, command);
  if (observing) useAiStore.getState().patchCommandHistory(historyId, { everydayObserver: actor });
  const company = empty || Object.values(state.charas).some(c => c.charaNum > 0 && c.charaNum !== actor && c.location === location);
  const played = log.filter(e => e.id !== historyId && e.gameTick <= tick && (e.source === "ambient" || e.outcome === "ok"));
  const last = played.filter(e => e.everydayBeat).at(-1);
  if (last && last.gameTick === tick) return quiet;
  const recent = nearby.slice(-5);
  const own = recent.filter(e => e.target === actor);
  const used = (key: string) => played.slice(-5).some(e => e.everydaySource === key);
  const earlier = company ? undefined : chat ? sharedTableDialogue(state, actor, chat) : recentSharedChoice(state, actor);
  const circumstances = evidence.events?.find(e => e.kind === "NARRATION" && e.commandResult?.commandNo === command);
  const result = circumstances?.kind === "NARRATION" ? circumstances.commandResult : undefined;
  const plan = !company && state.personalPlans?.pending[actor];
  const topic = selectNarrativeTopic(state, actor);
  if (topic?.source === "ready-event") return quiet; // The invitation has its own reader.
  const known = !company && topic;
  const trace = settings.sceneTracesEnabled ? observeSceneTrace(state)?.description : undefined;
  const shared = !company && sharedLifeMemory(state, actor);
  const cognition = !company && state.agentRuntime?.cognitions[actor];
  const goals = cognition ? (cognition.mind ? [
    ...cognition.mind.threads.filter(g => g.status === "open"),
    ...cognition.mind.goals.filter(g => g.status !== "resolved"),
  ].map(g => ({ id: g.id, text: g.text, tick: g.updatedTick }))
    : cognition.goals.filter(g => g.status === "active").map(g => ({ id: g.id, text: g.text, tick: g.createdTick }))) : [];
  const mentioned = (subject: string) => {
    const phrases = subject.match(/[\p{Script=Han}]{2,}|[a-zA-Z]{4,}/gu) ?? [];
    return own.some(e => phrases.some(p => e.visibleLines.some(l => l.includes(p))));
  };
  const goal = goals.filter(g => g.tick <= tick && !used("goal:" + g.id) && !mentioned(g.text))
    .sort((a,b) => a.tick - b.tick)[0];
  const neverInitiated = !log.filter(e => e.id !== historyId).slice(-5).some(e => e.gameTick <= tick && e.location === location &&
    (e.source === "ambient" ? e.participantIds.includes(actor) : e.everydayBeat === actor));
  const following = !!state.charas[actor]?.state.CFLAG[CFLAG_ID.同行];
  const relationship = (own.length || arrival) && !empty && neverInitiated ? buildAiRelationshipLens(state, actor) : null;
  const engaged = relationship?.tension === "none" && (following || relationship.warmth !== "uninvested");
  const activity = arrival && !empty ? checkHehai(state.charas[actor]!, state) : undefined;
  const occupied = activity === 2 || activity === 4;
  // Include the just-completed action in the three-turn window. The existing
  // witness route budgets three comments per day, so a fourth is not required.
  const silent = observing && recent.length >= 2 && recent.slice(-2).every(e =>
    e.target !== actor && (e.everydayObserver === actor || e.witnessIds.includes(actor)));
  const joint = !chat && command !== 300 && following
    && current?.source === "command" && (current.target === actor || observing || current.witnessIds.includes(actor));
  // Don't immediately spin the answer to one interruption into the next.
  const justAnswered = played.slice(-3).some(e => e.everydayBeat === actor && tick - e.gameTick < 60);
  const callback = earlier && !justAnswered && !used("choice:" + memoryContentId(earlier.text)) ? earlier : undefined;
  const publicChange = trace && !used("trace:" + memoryContentId(trace)) ? trace : undefined;
  // NE director priority: unfinished business, one-sided exchanges, silent cast.
  // Use the character's own evidence. An objective is not a fact or a mandate.
  const reason = plan && plan.disclosed && plan.end > tick && plan.status !== "met" && !used("plan:" + plan.id)
    ? { key: "plan:" + plan.id, basis: "她已当面提过的安排", detail: describePlan(state, plan) }
    : goal ? { key: "goal:" + goal.id, basis: "她尚未做完或没再提的事。只影响她的动机，不把心事念出来", detail: goal.text }
    : callback ? { key: "choice:" + memoryContentId(callback.text), basis: "上次玩家亲自选过的做法，今天有什么不同" }
    : known && !used("known:" + known.sourceId) ? { key: "known:" + known.sourceId, basis: "她自己经历过的事情留下的影响", detail: known.topic }
    : shared && !used("shared:" + memoryContentId(shared)) ? { key: "shared:" + memoryContentId(shared), basis: "两人共同经历过的事", detail: shared }
    : publicChange ? { key: "trace:" + memoryContentId(publicChange), basis: "当下看得见的变化，来由不明", detail: publicChange }
    : evidence.decided ? { key: "decision:" + actor + "/" + command, basis: "原作中刚才的决定，承接已知结果，不重开选择" }
    : result ? { key: "outcome:" + actor + "/" + command, basis: "在场者怎样接住刚发生的结果", detail: result }
    : arrival?.trigger === "npc-entered" && (engaged || occupied) ? { key: "entered:" + actor,
      basis: "她刚走进玩家所在的地方。她在忙什么，玩家此刻能否介入？不虚构来意或约定" }
    : arrival?.trigger === "player-arrived" && (engaged || occupied) && !following ? { key: "arrival:" + location + "/" + actor,
      basis: "玩家刚到，留意在场者手头的事。只有她确实需要回应时才开口，不重演见面寒暄" }
    : !arrival && engaged ? { key: "initiative:" + actor, basis: "一直是玩家找她。这一次让她根据自己的打算先有所行动" }
    : silent && neverInitiated ? { key: "silent:" + actor, basis: "她一直在场，找一个她真有理由插手的时机" }
    : joint && neverInitiated ? { key: "joint:" + actor + "/" + command, basis: "同行人有自己的兴趣和打算，主动提出下一步，不围着道具打转" }
    : undefined;

  // A character's personal knowledge cannot become news by winning a roll.
  const news = topic && !used("known:" + topic.sourceId) &&
    state.acceptedExperiences?.some(e => e.id === topic.sourceId && e.visibility.public) ? topic : undefined;
  const world = publicChange || news?.topic;
  const motive = reason && !used(reason.key) ? reason : undefined;
  let lane: SceneLane | undefined;
  if (!empty && draw.hits.includes("encounter")) lane = "encounter";
  else if (draw.hits.includes("world") && world && (!arrival || settings.ambientEnabled)) lane = "world";
  else if (!empty && motive && (!justAnswered || result || evidence.decided)
    && (draw.hits.includes("agency") || evidence.decided || result || callback)) lane = "agency";
  else if (settings.ambientEnabled && draw.hits.includes("surprise")) lane = "surprise";
  if (!lane) return quiet;
  const background = lane === "world" || lane === "surprise";
  const palette = scenePalette(seed);
  const source = lane === "world" ? publicChange ? "trace:" + memoryContentId(publicChange) : "known:" + news?.sourceId
    : lane === "surprise" ? lane + ":" + tick : motive?.key ?? lane + ":" + tick;
  const direction = lane === "world" ? { basis: "已有事实在眼下的余波，不推断幕后原因", detail: world }
    : lane === "surprise" ? palette.surprise
    : { basis: motive?.basis, detail: motive?.detail, ...(lane === "encounter" ? palette.encounter : {}) };
  return { invite: true, name: state.charas[actor]?.callName, earlier: !background && motive?.key.startsWith("choice:") ? callback : undefined,
    plan: { lane, source, background, historyId, next: { ...missed, [lane]: draw.next[lane] } } as EverydayPlan, direction } as const;
}

export function publishEverydayScene(prepared: PreparedAiKojoRequest, lines: readonly AiGeneratedLine[]) {
  const plan = prepared.everydayPlan;
  if (!plan || !lines.length || (!plan.background && !lines.at(-1)?.aiChoice)) return;
  useAiStore.setState({ scenePressure: plan.next });
  if (prepared.recordHistory !== false || prepared.feature === "witness-kojo") useAiStore.getState().patchCommandHistory(plan.historyId, {
    everydaySource: plan.source, ...(!plan.background && { everydayBeat: prepared.target }),
  });
}

export function directEverydayScene(prepared: PreparedAiKojoRequest,
  cue: NonNullable<ReturnType<typeof everydayCue>>, settled?: string[], historyId = prepared.historyEntryId) {
  if (prepared.completion.gm) return;
  prepared.everyday = settled ? "after" : cue.invite ? "woven" : "conversation";
  if (!cue.invite) return;
  prepared.everydaySpeaker = cue.name;
  prepared.everydayPlan = { ...cue.plan, historyId };
  const { lane, background } = cue.plan;
  prepared.completion.system += [
    "",
    "【日常插曲】先接住玩家的真实行动。此刻的指令只是事情发生的时机，角色可以有自己的打算。不要把每个动作都变成道具故障或寻物谜题。",
    settled ? settled.length ? "already_seen 是刚读完的原作，紧接着演，不重复、不改写，接不上就返回 {}。"
      : "这是刚刚发生的场景变化。不要假设玩家已经说过话。" :
      "保留本次本来该有的回答。对方在告别、等答案，或情境不合时，不强插事件。",
    "director 只给创作依据，不是命令或台词。以在场人物能知道的事为限。不要揭露私事、捏造往事、强行制造麻烦或宣布尚未结算的事实。shared_words 是两人说过的话，不能证明承诺兑现。",
    lane === "surprise" ? "只用一个短动作或一句话带过现场细节，不要求回应，不给 choice。"
      : lane === "world" ? "把确有根据的余波穿插进眼前。只用一句见闻，不派任务，不打断，不给 choice。"
      : lane === "encounter" ? "让眼前出现会影响下一步的遭遇。类型和语气只作参考，现有人物和现场事实优先。在玩家能干涉、绕过或拒绝的地方停。"
      : "从她真正想做的事出发，先让她做出一个合乎性情的小动作或开口，把决定留给玩家。没有可介入之处就平常作答，不必出事。",
    ...(!background ? [
      "确有分歧才给 choice，正文两三行。三条短 label 都得有现场依据，至少一句是玩家能说的原话，至少一项能动手。分歧在做法和后果，别列答应、拒绝、再问问。不要标类型、难度、阵营。",
      prepared.completion.sceneCommand || prepared.completion.sceneTurn
        ? "选项止于玩家眼下的做法。分工时不要让角色抢走玩家的动作。有风险的尝试只写动作，effects 留空，等玩家选择后再演。"
        : "每支 lines 当场兑现该做法独有的结果。问到点上给具体答案，动手就能看出差别，至少一支能把事了结。分工时玩家的动作不要被她抢走。有风险的尝试只写动作，effects 留空，不提前裁定成败。",
    ] : []),
    "PRINTFORML 只放人物亲口说的原话，PRINTFORMDL 单列旁白，别混写。每行都要有 text 和 form。",
  ].join("\n");
  prepared.completion.user += "\neveryday_scene: " + JSON.stringify({
    already_seen: settled, director: cue.direction, shared_words: cue.earlier && { day: cue.earlier.day, text: cue.earlier.text.slice(0, 320) },
  });
}

const stock = /趁空闲坐一会|一起喝杯茶[，,、]?聊两句|还有别的安排吗|好[，,]坐会儿吧|张罗一顿饭|连喝三杯|(?:任务目标|触发事件|选项[一二三123]|奖励|成功率)[：:]/u;
const assent = /^(?:好[啊吧的]?|答应(?:她|他)?|接受|同意|拒绝(?:她|他)?|不同意|算了|不了|再问问|再想想|离开|看看|聊聊|喝茶|继续|还有别的事)$/u;
const normalized = (text: string) => text.normalize("NFKC").replace(/[\p{P}\s]/gu, "");

// Some providers still emit an action and a quoted line as one sentence.
// Separate only an unambiguous speaker prefix. Do not promote a quote in
// somebody else's narration or a player's line into this speaker's memory.
export function separateVoice(line: AiGeneratedLine, name?: string): AiGeneratedLine[] {
  const subject = name && line.text.startsWith(name) ? name : /^[她他]/u.exec(line.text)?.[0];
  if (!subject || line.replies?.length || line.performance) return [line];
  const body = line.text.slice(subject.length);
  if (!/^(?:把|将|伸手|侧身|转身|抬眼|抬起|看了|接过|压住|按住|低头|屈指|笑着|摇了摇|点了点|蹲下|拿过|拿起|推开|递过|放下)/u.test(body)) return [line];
  const mixed = /^([^「“‘」”’]+)[，：:。]\s*[「“‘]([^「“‘」”’]+)[」”’]$/u.exec(line.text);
  if (mixed) return [
    { text: mixed[1] + "。", form: "PRINTFORMDL", ...(line.gmCheck && { gmCheck: line.gmCheck }) },
    { ...line, gmCheck: undefined, text: mixed[2]!, form: "PRINTFORML" },
  ];
  return !/[「“‘」”’？?]/u.test(body) && !/[我你]/u.test(body)
    ? [{ ...line, form: "PRINTFORMDL" }] : [line];
}

export function filterEverydayScene(lines: AiGeneratedLine[], mode: PreparedAiKojoRequest["everyday"], name?: string, background = false): AiGeneratedLine[] {
  if (mode !== "after" && mode !== "woven") return lines;
  lines = lines.flatMap(line => separateVoice(line, name));
  const last = lines.at(-1);
  const choice = last?.aiChoice;
  if (choice) {
    for (const option of choice.options) option.lines = option.lines.flatMap(line => separateVoice(line, name));
  }
  const flat = lines.map(l => l.text).join("");
  if (background) {
    if (stock.test(flat) || mode === "after" && (flat.length > 140 || lines.length > 2))
      throw Error("场景变化不符合短句要求");
    return lines.map(({ aiChoice: _, ...line }) => line);
  }
  const stale = !choice || choice.options.length !== 3 || choice.options.some(opt =>
    stock.test(opt.label) || assent.test(normalized(opt.label)) || /^(?:追问|问)[她他](?:为何|为什么)/u.test(opt.label)
    || opt.lines.length > 4 || opt.lines.some(l => stock.test(l.text)))
    || choice.options.some(o => o.lines.length) && new Set(choice.options.map(o => normalized(o.lines.map(l => l.text).join("")))).size < 3;
  if (mode === "after" && (stale || flat.length > 260 || choice?.storyArcId))
    throw Error("日常插曲没有形成可参与的分歧");
  if (stock.test(flat)) throw Error("日常插曲重复模板");
  return stale ? lines.map(({ aiChoice: _, ...line }) => line) : lines;
}
