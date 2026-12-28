/**
 * COMF483 and COMF497 use the same deterministic roster, round orders and
 * battle renderer. 483 owns participant selection and daily settlement.
 * 497 owns the three virtual trainers and never creates a character slot.
 * The original-effects switch covers character modifiers, personal cages,
 * field selection and battle skills. Dialogue never consumes combat RNG.
 */

import type { ObservationEvent } from "../../../schemas/types.js";
import type { CommandContext, HandlerEntry } from "../types.js";
import { cloneGameState } from "../../state/game-state.js";
import { applySourceCheck, settleSourcePalam } from "../source-check.js";
import { payBaseCosts } from "../source-downbase.js";
import { isHMode } from "../h-mode.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
  SOURCE_ID,
  TALENT_ID,
  TCVAR_ID,
  advanceTimeTicks,
  getCharaAbl,
  getCharaBase,
  getMasterAbl,
  getMasterBase,
  getMasterTalent,
} from "../../state/settlement.js";
import { setTflag, TFLAG_ID } from "../../state/tflag.js";
import { hasItem, ITEM_ID } from "../../state/items.js";
import { allowOriginalEffects } from "../../state/original-effects.js";
import { charaDataOf } from "../../state/chara-data.js";
import { tasteCount } from "../../state/dish.js";
import { applyKojoEffectsInPlace } from "../../kojo/effects.js";
import { createRng, type Rng } from "../rng.js";
import { pickOne, type PromptAnswer } from "../prompt.js";
import { type CaughtBug, bugDefFor, cageOf, isBugSeason, mushitoriSpot, MUSHI_MAX_CAGE } from "../../state/bug-catching.js";
import {
  buildNpcCage,
  mushiBattlePower,
  mushiBattlePowerRank,
  MUSHI_MAX_SELECT,
  runBugBattle,
  selectBugBattleField,
  toBattleBug,
  type BattleBattler,
  type BattleBug,
  type CageDrawRequest,
} from "../../state/bug-battle.js";
import { battleFrameSequence, renderBattleFrame } from "../../state/mushi-battle-frame.js";
import type { GameState } from "../../state/game-state.js";

// ---------------------------------------------------------------------------
// Constants — COMF483
// ---------------------------------------------------------------------------

/** COMF483:26 — participants need 気力 AND 体力 ≥ 500. */
const PARTICIPANT_MIN_BASE = 500;
/** COMF483:86-87 — the battle itself costs 気力 400 / 体力 200. */
export const DUEL_COST = { will: 400, stamina: 200, minutes: 60 } as const;
/** COMF483:41-42 — rank band 0..8, printed as ★. */
const RANK_STARS = ["", "★", "★★", "★★★", "★★★★", "★★★★★", "★★★★★★", "★★★★★★★", "★★★★★★★★"];

// ---------------------------------------------------------------------------
// State readers — kept local so a missing field degrades to a neutral value
// ---------------------------------------------------------------------------

function charSlot(state: GameState, charaNum: number) {
  return charaNum === 0 ? state.master : state.charas?.[charaNum];
}

function readAbl(state: GameState, charaNum: number, id: number): number {
  if (charaNum === 0) return getMasterAbl(state, id) ?? 0;
  try {
    return getCharaAbl(state, charaNum, id) ?? 0;
  } catch {
    return 0;
  }
}

function readTalent(state: GameState, charaNum: number, id: number): number {
  if (charaNum === 0) return getMasterTalent(state, id) ?? 0;
  return charSlot(state, charaNum)?.state.TALENT?.[id] ?? 0;
}

function readBase(state: GameState, charaNum: number, id: number): number {
  if (charaNum === 0) return getMasterBase(state, id) ?? 0;
  return getCharaBase(state, charaNum, id) ?? 0;
}

function charaName(state: GameState, charaNum: number): string {
  const slot = charSlot(state, charaNum);
  return slot?.callName || slot?.name || (charaNum === 0 ? "你" : `角色${charaNum}`);
}

// PRINT_TALENTNAME.ERB:394-444, 512-518, 567-573. Tribe values come
// from the live talent slots, including changes since character creation.
const HUMAN = ["", "人类", "仙人", "天人", "月人", "外界人"];
const YOUKAI = ["", "妖怪", "鬼", "吸血鬼", "河童", "天狗", "妖兽", "妖鸟", "妖虫", "恶魔", "小人", "座敷童子", "山童"];

/** COMF483:900-1023 and COMF449:421-430 share the 月人 exceptions. */
function battleProfile(state: GameState, charaNum: number, original: boolean) {
  const humanTribe = original ? HUMAN[readTalent(state, charaNum, TALENT_ID.人类)] ?? "" : "";
  const youkaiTribe = original ? YOUKAI[readTalent(state, charaNum, TALENT_ID.妖怪)] ?? "" : "";
  const isLunarException = charaNum === 62 || charaNum === 72; // 輝夜, 永琳
  const tastes = original ? charaDataOf(charaNum) : undefined;
  const power = mushiBattlePower({
    gatheringLevel: readTalent(state, charaNum, TALENT_ID.採集Lv),
    refinement: readAbl(state, charaNum, ABL_ID.教養),
    combatAbility: readAbl(state, charaNum, ABL_ID.戦闘能力),
    stenchResistance: readTalent(state, charaNum, TALENT_ID.汚臭耐性),
    hasMixingKnowledge: readTalent(state, charaNum, TALENT_ID.調合知識) !== 0,
    hasForbiddenKnowledge: readTalent(state, charaNum, TALENT_ID.禁断的知識) !== 0,
    isChildish: readTalent(state, charaNum, TALENT_ID.幼稚) !== 0,
    humanTribe, youkaiTribe, isLunarException,
    isMakai: original && readTalent(state, charaNum, TALENT_ID.魔界人) === 1,
    isVampire: youkaiTribe === "吸血鬼",
    isFairy: original && readTalent(state, charaNum, TALENT_ID.妖精) === 1,
    likedBizarreCount: tasteCount(tastes?.foodLike ?? "", "怪诞"),
    dislikedBizarreCount: tasteCount(tastes?.foodDislike ?? "", "怪诞"),
  });
  return { power, humanTribe, youkaiTribe, isLunarException };
}

/**
 * Auto selection uses actual individual stats, including rank and mutations.
 * This is a visible comparison aid, never a multiplier in combat.
 */
function statTotal(bug: BattleBug) {
  return bug.maxHp + bug.atk + bug.spd;
}

function pickStrongest<T extends CaughtBug>(cage: readonly T[], limit: number) {
  const scored = cage
    .map((caught) => {
      const bug = toBattleBug(caught, 0);
      return { caught, score: bug ? statTotal(bug) : -1 };
    })
    .filter(entry => entry.score >= 0)
    .sort((a, b) => b.score - a.score || b.caught.rank - a.caught.rank);
  return scored.slice(0, limit).map((entry) => entry.caught);
}

function buildBattler(
  state: GameState,
  charaNum: number,
  player: number,
  power: number,
  caught: readonly { id: string; bugNum: number; rank: number; gType: boolean; xType: boolean; caughtDay: number; location: string }[],
): BattleBattler | undefined {
  const bugs: (BattleBug | undefined)[] = [];
  caught.forEach((entry, index) => {
    const bug = toBattleBug(entry, 0, index + 1);
    if (bug) bugs.push(bug);
  });
  if (bugs.length === 0) return undefined;
  return {
    player,
    charaNum,
    name: charaName(state, charaNum),
    team: player % 2,
    // `MUSHI_MENTAL` starts at the battler's 斗虫 power (COMF483:410,512).
    mental: Math.max(1, power),
    bugs: [...bugs, ...Array.from({ length: Math.max(0, 3 - bugs.length) }, () => undefined)],
    standIndex: 0,
    forfeited: false,
    placement: 0,
    status: [],
  };
}

// ---------------------------------------------------------------------------
// execCheck — `@COM_ABLE483`
// ---------------------------------------------------------------------------

function checkMushiBattle(ctx: CommandContext, trainer = false): { ok: true } | { ok: false; message: string } {
  // COM_ABLE483: 時間停止中は不可.
  if ((ctx.state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0) {
    return { ok: false, message: "时间停止中无法斗虫。" };
  }
  // GLOBAL_COMABLE(483): daily commands are unavailable in stealth/H mode.
  if ((ctx.state.flagStore[FLAG_ID.潜伏] ?? 0) !== 0 || isHMode(ctx.state, ctx.target)) {
    return { ok: false, message: "当前状态下无法斗虫。" };
  }

  // CSV/Item.csv:25. Owning insects does not replace the required kit.
  if (!hasItem(ctx.state, ITEM_ID.昆虫採集套装)) return { ok: false, message: "需要昆虫採集套装才能斗虫。" };
  if (!mushitoriSpot(ctx.state.master.location)) return { ok: false, message: "这里无法斗虫。" };
  if (!trainer && !isBugSeason(ctx.state.time.season ?? 1)) return { ok: false, message: "冬天无法斗虫。" };
  if (!cageOf(ctx.state).some((bug) => bugDefFor(bug.bugNum))) return { ok: false, message: "虫笼里没有可以出战的虫子。" };

  const masterFlags = ctx.state.master.state.CFLAG;
  if ((masterFlags[CFLAG_ID.陪睡中] ?? 0) !== 0 || (masterFlags[CFLAG_ID.诶嘿嘿] ?? 0) !== 0) {
    return { ok: false, message: "当前状态下无法斗虫。" };
  }
  if (readBase(ctx.state, 0, BASE_ID.気力) < PARTICIPANT_MIN_BASE ||
      readBase(ctx.state, 0, BASE_ID.体力) < PARTICIPANT_MIN_BASE) {
    return { ok: false, message: `${charaName(ctx.state, 0)}的体力或气力不足。` };
  }

  return trainer ? { ok: true } : checkParticipant(ctx.state, ctx.target);
}

function checkParticipant(state: GameState, target: number): { ok: true } | { ok: false; message: string } {
  const opponent = state.charas[target];
  if (target <= 0 || target === 999 || !opponent || opponent.location !== state.master.location) {
    return { ok: false, message: "没有同处一地的对战对象。" };
  }
  // SHIRAHU(TARGET), COMMON.ERB:827-841.
  if ((opponent.state.CFLAG[CFLAG_ID.睡眠] ?? 0) !== 0 ||
      (opponent.state.CFLAG[CFLAG_ID.陪睡中] ?? 0) !== 0 ||
      (opponent.state.CFLAG[CFLAG_ID.衰弱] ?? 0) !== 0 ||
      (opponent.state.TCVAR[TCVAR_ID.烂醉] ?? 0) !== 0) {
    return { ok: false, message: `${charaName(state, target)}现在无法参加斗虫。` };
  }
  if ((opponent.state.CFLAG[CFLAG_ID.行动] ?? 0) === 5) {
    return { ok: false, message: "对方正在工作，无法参加斗虫。" };
  }
  // COMF483:11-14 — an exhausted target refuses outright.
  const exhausted = state.charas?.[target]?.state.TCVAR?.[TCVAR_ID.斗虫参加可否];
  if (exhausted === -1) return { ok: false, message: `${charaName(state, target)}的虫子们都很疲惫了。` };

  // COMF483:26 — the opponent needs 気力 and 体力.
  if (readBase(state, target, BASE_ID.気力) < PARTICIPANT_MIN_BASE ||
      readBase(state, target, BASE_ID.体力) < PARTICIPANT_MIN_BASE) {
    return { ok: false, message: `${charaName(state, target)}体力不足，无法参加斗虫。` };
  }

  return { ok: true };
}

// ---------------------------------------------------------------------------
// handler
// ---------------------------------------------------------------------------

export function duelRoster(state: GameState) {
  // Match enterField: mental power belongs to the trainer, not base insect stats.
  return pickStrongest(cageOf(state).filter(b => bugDefFor(b.bugNum)), Infinity)
    .map(b => {
      const bug = toBattleBug(b, 0, 1)!;
      return { id: b.id, bug, score: statTotal(bug) };
    });
}

export const MUSHI_TRAINERS = [
  { name: "训练师1号", level: 1, base: 1600, range: 1600 },
  { name: "训练师2号", level: 3, base: 6200, range: 6000 },
  { name: "天野川流星", level: 6, base: 150000, range: 350000 },
] as const;
export const TRAINER_MINUTES = 30;

export type BugMatch =
  | { mode: "duel" }
  | { mode: "trainer"; trainer: number }
  | { mode: "team" | "royale"; guests: readonly number[] };

/** COM483:75-79 keeps the active interlocutor in P2 or, for teams, P3.
 * Candidates are rechecked at submission, never trusted from a preview. */
export function duelGuests(state: GameState, target: number) {
  return Object.values(state.charas).filter(slot =>
    slot.charaNum > 0 && slot.charaNum !== target && slot.charaNum !== 999 &&
    slot.location === state.master.location && checkParticipant(state, slot.charaNum).ok
  ).map(slot => ({ id: slot.charaNum, name: charaName(state, slot.charaNum) }));
}

function contestants(state: GameState, target: number, match: BugMatch): number[] | null {
  if (match.mode === "trainer") return MUSHI_TRAINERS[match.trainer] ? [999] : null;
  if (match.mode === "duel") return [target];
  const { guests } = match;
  if (guests.length < (match.mode === "team" ? 2 : 1) || guests.length > 2 ||
      new Set(guests).size !== guests.length) return null;
  const eligible = new Set(duelGuests(state, target).map(g => g.id));
  if (!guests.every(id => eligible.has(id))) return null;
  return match.mode === "team" ? [guests[0]!, target, guests[1]!] : [target, ...guests];
}

function signatureBug(bugNum: number, rank: number, gType: boolean, xType: boolean): CaughtBug {
  return { id: "npc-ace", bugNum, rank, gType, xType, caughtDay: 0, location: "" };
}

/** Chara_data_*: MUSHI_KIRIHUDA and MUSHI_CHARACAGE. The ace is
 * guaranteed independently of the criteria applied to the other seven. */
function personalCage(id: number, request: CageDrawRequest, rng: Rng): CaughtBug | undefined {
  switch (id) {
    case 27:
      request.rankMin = 50;
      request.rankMax = 100;
      request.mutationRate = 30;
      return signatureBug(94, 99, true, true);
    case 30:
      // MUSHI_CHARACAGE_30 writes RESULT:3/5 and RESULTS:2 but never
      // sets RESULT:0. COM483:824 therefore ignores those draw filters.
      return rng.int(2) ? signatureBug(64, 99, true, true) : signatureBug(318, 0, false, false);
    case 84:
      request.tribe = "多脚";
      return signatureBug(317, 50, true, false);
    case 118:
      request.rareMin = 7;
      request.rareMax = 9;
      request.tribe = "蝶";
      return signatureBug(12, 99, true, true);
    case 142:
      return signatureBug(206, 99, true, true);
  }
}

/** COM483:763-895. Build all cages before selecting the field or teams.
 * No cage entry (including the two battle-only aces) enters the save. */
function opponentCage(state: GameState, id: number, trainer: typeof MUSHI_TRAINERS[number] | undefined,
  original: boolean, rng: Rng) {
  const request: CageDrawRequest = { legacyDraw: !original, npc: !!trainer || !original };
  let power: number;
  let ace: CaughtBug | undefined;
  let slot: number | undefined;
  if (trainer) {
    power = trainer.base + rng.int(trainer.range);
    request.rareMin = trainer.level;
    if (trainer.level === 6) {
      // COM497:31-35 sets G and X but never a rank. COM483:795-797
      // reads non-saved MUSHI_RANK. Use its fresh zero, never the last
      // capture/opponent's rank or the trainer's ordinary 75..99 floor.
      ace = signatureBug(322, 0, true, true);
      if (!original) slot = rng.int(MUSHI_MAX_SELECT);
    }
    if (!original) request.rareMax = power < 3200 ? 4 : power < 12000 ? 6 : 9;
  } else {
    const profile = battleProfile(state, id, original);
    power = profile.power;
    if (original) {
      request.humanTribe = profile.humanTribe;
      request.youkaiTribe = profile.youkaiTribe;
      request.isLunarException = profile.isLunarException;
      ace = personalCage(id, request, rng);
    }
  }
  const pool = buildNpcCage(power, MUSHI_MAX_CAGE - (ace ? 1 : 0), request, rng.next);
  return { id, power, pool, ace, slot };
}

/** COM483:518-547 / COM497:201-228. Upstream prepends an identity nonce
 * to each insect. Sampling by position keeps identical rolls distinct. */
function opponentTeam(cage: ReturnType<typeof opponentCage>, original: boolean, rng: Rng) {
  if (!original && cage.id !== 999) return pickStrongest(cage.pool, MUSHI_MAX_SELECT);
  const { ace, pool } = cage;
  const aceSlot = ace ? cage.slot ?? rng.int(MUSHI_MAX_SELECT) : -1;
  const team: CaughtBug[] = [];
  for (let i = 0; i < MUSHI_MAX_SELECT; i++) {
    if (ace && i === aceSlot) {
      team.push(ace);
      continue;
    }
    if (!pool.length) return [];
    const [draw] = pool.splice(rng.int(pool.length), 1);
    team.push(draw!);
    if (!original) {
      for (let j = pool.length - 1; j >= 0; j--) if (pool[j]!.id === draw!.id) pool.splice(j, 1);
    }
  }
  return team;
}

function insectLine(router: CommandContext["dialogueRouter"], state: GameState, speaker: number,
  stage: string, argument: number, name: string, rng: Rng) {
  return router?.resolveMinigameKojoDetailed?.(speaker, "MUSHI_BATTLE", stage, state, rng, argument, name);
}

/** Preview and commit replay the same recorded orders against the same draw.
 * Dialogue uses its own stream and cannot spend battle RNG or change the save. */
export function previewBugDuel(state: GameState, target: number, ids: readonly string[],
  moves: readonly string[], finish = false, match: BugMatch = { mode: "duel" },
  router?: CommandContext["dialogueRouter"]) {
  if (!ids.length || ids.length > 3 || new Set(ids).size !== ids.length || moves.length > 499) return null;
  const cage = cageOf(state);
  const selected = ids.flatMap(id => cage.filter(b => b.id === id && bugDefFor(b.bugNum)));
  if (selected.length !== ids.length || selected.some((b, i) => b.id !== ids[i])) return null;
  const players = contestants(state, target, match);
  if (!players) return null;
  const trainer = match.mode === "trainer" ? MUSHI_TRAINERS[match.trainer] : undefined;
  const seed = (trainer ? 497 : 483) * 100003 + state.time.tickValue;
  const rng = createRng(seed);
  const lines = createRng(seed + 97);
  const original = allowOriginalEffects(state);
  const player = buildBattler(state, 0, 1, battleProfile(state, 0, original).power, selected);
  if (!player) return null;
  const battlers = [player];
  const power: number[] = [];
  const opening: { id: number; text: string }[] = [];
  const cages = players.map(id => opponentCage(state, id, trainer, original, rng));
  const spot = mushitoriSpot(state.master.location);
  const field = original ? selectBugBattleField(spot, rng.next) : spot;
  for (const cage of cages) {
    const { id, power: mbp } = cage;
    const caught = opponentTeam(cage, original, rng);
    const side = buildBattler(state, id, battlers.length + 1, mbp, caught);
    if (!side) return null;
    if (trainer) side.name = trainer.name;
    else {
      const line = insectLine(router, state, id, "試合前", 0, "", lines);
      if (line?.status === "resolved") opening.push(...line.lines.map(l => ({ id, text: l.text })));
    }
    battlers.push(side);
    power.push(mbp);
  }
  const team = match.mode === "team";
  const result = runBugBattle({ battlers, field, team, originalRules: original, month: monthOf(state.time.season),
    orders: { moves, finish },
    speech: router?.resolveMinigameKojoDetailed ? (speaker, stage, rest, name) => {
      const line = insectLine(router, state, speaker, stage, rest, name, lines);
      return line?.status === "resolved" ? line.lines.map(l => l.text) : [];
    } : undefined,
  }, rng.next);
  if (!result.duel?.valid) return null;
  // A teammate who was eliminated early still shares the team result.
  const ranking = [result.winner, ...result.eliminated.slice().reverse().filter(id => id !== result.winner)];
  for (const b of battlers) if (!ranking.includes(b.player)) ranking.push(b.player);
  const ranks = battlers.map(b => team ? (b.player % 2 === result.winner % 2 ? 1 : 2) : ranking.indexOf(b.player) + 1);
  return { player, opponent: battlers[1]!, battlers, power, opening, result, control: result.duel, ranks,
    won: result.winner !== 0 && ranks[0] === 1 };
}

/** Only actor input crosses the UI boundary. The trainer's power, result,
 * rank, selected NPC insects and prices are always computed here. */
export function bugMatchInput(match: BugMatch, ids?: readonly string[], moves: readonly string[] = []): PromptAnswer {
  if (match.mode === "duel" && !ids) return { kind: "pick_one", value: "quick" };
  if (match.mode === "trainer" && !ids) return { kind: "pick_one", value: match.trainer };
  const prefix = match.mode === "duel" ? [] : match.mode === "trainer" ? ["trainer", match.trainer]
    : [match.mode, match.guests.length, ...match.guests];
  return { kind: "pick_sequence", values: [...prefix, ...(ids ? [ids.length, ...ids, ...moves] : ["quick"])] };
}

function replayMatch(ctx: CommandContext, trainerOnly: boolean) {
  const answer = ctx.promptAnswer;
  const plan = answer?.kind === "pick_sequence" ? [...answer.values] : [];
  let match: BugMatch = { mode: "duel" };
  let quick = !answer || (answer.kind === "pick_one" && answer.value === "quick");
  if (trainerOnly) {
    if (answer?.kind === "pick_one") quick = true;
    else if (plan.shift() !== "trainer") return null;
    const trainer = answer?.kind === "pick_one" ? answer.value : plan.shift();
    if (typeof trainer !== "number" || !Number.isInteger(trainer) || !MUSHI_TRAINERS[trainer]) return null;
    match = { mode: "trainer", trainer };
  } else if (plan[0] === "team" || plan[0] === "royale") {
    const mode = plan[0];
    const size = plan[1];
    if (size !== 1 && size !== 2) return null;
    const guests = plan.slice(2, 2 + size);
    if (guests.length !== size || !guests.every((id): id is number => typeof id === "number")) return null;
    match = { mode, guests };
    plan.splice(0, 2 + size);
    quick = plan.length === 1 && plan.at(0) === "quick";
  }
  let ids: string[], moves: string[];
  if (quick) {
    ids = pickStrongest(cageOf(ctx.state), 3).map(b => b.id);
    moves = [];
  } else {
    const count = plan.shift();
    if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 3 ||
        plan.length < count || !plan.every((v): v is string => typeof v === "string")) return null;
    ids = plan.slice(0, count);
    moves = plan.slice(count);
  }
  const duel = previewBugDuel(ctx.state, ctx.target, ids, moves, true, match, ctx.dialogueRouter);
  return duel && duel.result.winner ? { match, quick, duel } : null;
}

/** COMF483:112–140. A team partner receives double the three channels.
 * Only that partner enters the trust branch. */
function groupSources(state: GameState, id: number, rank: number, team: boolean, partner: boolean) {
  const intimacy = readAbl(state, id, ABL_ID.親密);
  const times = partner ? 2 : 1;
  const [joy, scale, extra, factor] = (team
    ? rank === 1 ? [1600, 50, 200, 80] : [1200, 80, 200, 80]
    : rank === 1 ? [2500, 60, 600, 150] : rank === 2 ? [1500, 80, 200, 80]
    : rank === 3 ? [1200, 90, 300, 100] : [900, 100, 400, 120]) as [number, number, number, number];
  return {
    [SOURCE_ID.歓楽]: (joy + scale * intimacy) * times,
    [rank === 1 ? SOURCE_ID.征服 : SOURCE_ID.受動]:
      (extra + factor * readAbl(state, id, rank === 1 ? ABL_ID.施虐属性 : ABL_ID.従順)) * times,
  };
}

function blocked(ctx: CommandContext, message: string) {
  return { state: cloneGameState(ctx.state),
    events: [{ kind: "NARRATION" as const, timestamp: ctx.now(), text: message }],
    outcome: "blocked" as const, failReason: { kind: "precondition" as const, message } };
}

function settleMatch(ctx: CommandContext, trainerOnly: boolean) {
  const gate = checkMushiBattle(ctx, trainerOnly);
  if (!gate.ok) return blocked(ctx, gate.message);
  const played = replayMatch(ctx, trainerOnly);
  if (!played) return blocked(ctx, "参赛者、阵容或指令已失效，请重新选择。");
  const { match, quick, duel } = played;
  const { won, result, ranks, battlers, opponent, power, opening, control } = duel;
  const next = cloneGameState(ctx.state);
  const team = match.mode === "team";
  const group = team || match.mode === "royale";
  const original = allowOriginalEffects(next);
  const charge = !trainerOnly && (!group || original);
  const minutes = trainerOnly ? TRAINER_MINUTES : DUEL_COST.minutes;
  const events: ObservationEvent[] = [];
  const push = (text: string) => events.push({ kind: "NARRATION", timestamp: ctx.now(), text });
  const rounds = result.rounds.length - 2;
  const modeLabel = team ? "团队战" : group ? "大乱斗" : trainerOnly ? opponent.name : "";
  const summary = (modeLabel ? modeLabel + " · " : "") + "斗虫结束 · " + (won ? "获胜" : "落败")
    + " · " + rounds + " 回合 · 经过 " + minutes + " 分钟。";
  const cost = charge ? (group ? "全员" : "双方") + "体力 −200、气力 −400，" +
    (group ? "参赛角色" : opponent.name) + "的虫子今天要休息了。" : "";
  const playerLead = result.snapshots[0]![0]!.bugName!;
  const opponentLead = result.snapshots[0]![1]!.bugName!;
  events.push({ kind: "NARRATION", timestamp: ctx.now(), text: summary + cost,
    ...(!trainerOnly ? { commandResult: { commandNo: 483 as const, playerWon: won, opponentId: ctx.target,
      rounds, playerLead, opponentLead, ...(group ? { group: { mode: team ? "team" as const : "royale" as const,
        playerRank: ranks[0]!, targetRank: ranks[team ? 2 : 1]! } } : {}) } } : {}),
  });
  if (group) push(battlers.map((b, i) => b.name + (team ? (ranks[i] === 1 ? " 胜" : " 负") : " 第" + ranks[i] + "名")).join("　"));
  if (quick) {
    for (const line of opening) push(charaName(next, line.id) + " " + line.text);
    for (const [i, p] of power.entries()) {
      const level = match.mode === "trainer" ? MUSHI_TRAINERS[match.trainer]!.level + 1 : mushiBattlePowerRank(p);
      push((team && i === 1 ? "◆同伴 " : "◆对战 ") + battlers[i + 1]!.name +
        "　斗虫力：" + (RANK_STARS[level] || "入门") + "(" + p + ")");
    }
    const frames = battleFrameSequence({ battlers, snapshots: result.snapshots, field: control.field,
      rounds: result.rounds, finish: result.finish, winner: result.winner, team });
    for (const frame of frames) events.push({ kind: "NARRATION", timestamp: ctx.now(),
      surface: "bug-report", text: renderBattleFrame(frame).join("\n") });
  }

  setTflag(next, TFLAG_ID.SELECTCOM的分岐, team ? 3 : group ? 2 : 1);
  if (trainerOnly) {
    // COM497 has no NPC slot, BASE charge, first-win award or relationship.
    advanceTimeTicks(next, minutes);
    return { state: next, events, outcome: "ok" as const, kojoHandled: true };
  }
  setTflag(next, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐, ranks[0]!);
  const lines = createRng(next.time.tickValue + 4830007);
  const baseCost = { [BASE_ID.体力]: DUEL_COST.stamina, [BASE_ID.気力]: DUEL_COST.will };
  for (const [i, side] of battlers.entries()) {
    const id = side.charaNum;
    if (id > 0) {
      const rank = ranks[i]!;
      const stage = match.mode === "royale" ? (rank === 1 ? "バトルロイヤル：優勝" : "バトルロイヤル：２位以下")
        : (team ? "チーム戦：" : "タイマン：") + (rank === 1 ? "勝ち" : "負け");
      const reply = insectLine(ctx.dialogueRouter, next, id, stage, rank,
        side.bugs[side.standIndex]?.name ?? "", lines);
      if (reply?.status === "resolved") {
        applyKojoEffectsInPlace(next, reply.effects);
        for (const line of reply.lines) events.push({ kind: "DIALOGUE_LINE", origin: "minigame", charaNum: id, timestamp: ctx.now(), ...line });
      }
    }
    if (!charge) continue;
    const slot = charSlot(next, id)!;
    payBaseCosts(slot, baseCost);
    if (id === 0) continue;
    slot.state.TCVAR[TCVAR_ID.斗虫参加可否] = -1;
    if (group) {
      const partner = team && id === ctx.target;
      const source = groupSources(next, id, ranks[i]!, team, partner);
      // COM483:74-79 restores TARGET to battler 3 in teams, 2 in a royale.
      if (id !== ctx.target) {
        settleSourcePalam(next, slot, next.master, source, { secondary: true, prepaid: { target: baseCost } });
        continue;
      }
      const settled = applySourceCheck(next, id, source, 0, partner ? 1 : 0, {
        master: baseCost, target: baseCost,
      });
      events.push(...settled.events.map(event => ({ ...event, timestamp: ctx.now() })));
    }
  }
  if (match.mode === "duel") {
    // COMF483:97-110 branches on the *opponent's* placement.
    const flags = next.charas[ctx.target]!.state.CFLAG;
    const firstWin = won && !flags[CFLAG_ID.斗虫直接勝利];
    if (firstWin) {
      flags[CFLAG_ID.斗虫直接勝利] = 1;
      setTflag(next, TFLAG_ID.好感度BONUS, 100);
      push(`☆初次在与${opponent.name}的直接对决中获胜！`);
    }
    const intimacy = readAbl(next, ctx.target, ABL_ID.親密);
    const sourceResult = applySourceCheck(next, ctx.target, won ? {
      [SOURCE_ID.歓楽]: 1000 + intimacy * 100,
      [SOURCE_ID.受動]: 400 + readAbl(next, ctx.target, ABL_ID.従順) * 120,
    } : {
      [SOURCE_ID.歓楽]: 2000 + intimacy * 50,
      [SOURCE_ID.征服]: 400 + readAbl(next, ctx.target, ABL_ID.施虐属性) * 120,
    }, 0, firstWin ? 2 : won ? 1 : 0, { master: baseCost, target: baseCost });
    events.push(...sourceResult.events.map(event => ({ ...event, timestamp: ctx.now() })));
  }
  advanceTimeTicks(next, minutes);
  return { state: next, events, outcome: "ok" as const };
}

export const mushiBattle483HandlerEntry: HandlerEntry = {
  commandNo: 483,
  gateStatus: "complete",
  prompt: ctx => checkMushiBattle(ctx).ok
    ? pickOne("斗虫擂台", [{ id: "quick", label: "快速斗虫" }]) : null,
  gateDiagnostics: [
    "owns 昆虫採集套装 (ITEM:25) and a battle-ready insect",
    "field spot resolves via @MUSHITORI_SPOT",
    "not winter; a present, conscious, non-working target; not co-sleeping, in stealth or H mode",
    "master and target BASE 気力/体力 >= 500 (COM_ABLE483)",
    "TCVAR:斗虫参加可否 != -1 (opponent not spent)",
    "not time-stopped",
    "duel, battle royale and team modes with a shared line-up and order replay",
  ],
  execCheck: (ctx) => {
    const result = checkMushiBattle(ctx);
    return result.ok ? { ok: true } : { ok: false, reason: { kind: "precondition", message: result.message } };
  },
  handler: ctx => settleMatch(ctx, false),
};

export const mushiTrainer497HandlerEntry: HandlerEntry = {
  commandNo: 497,
  gateStatus: "complete",
  gateDiagnostics: ["training match against a selected trainer, same kit, field and BASE gates, no seasonal restriction"],
  prompt: ctx => checkMushiBattle(ctx, true).ok
    ? pickOne("请选择对战对手", MUSHI_TRAINERS.map((t, id) => ({ id, label: t.name }))) : null,
  execCheck(ctx) {
    const gate = checkMushiBattle(ctx, true);
    return gate.ok ? { ok: true } : { ok: false, reason: { kind: "precondition", message: gate.message } };
  },
  handler: ctx => settleMatch(ctx, true),
};

/** Season label used by `得意季節` (`春の虫` / `夏の虫` / `秋の虫`). */
function monthOf(season: number | undefined): "春之月" | "夏之月" | "秋之月" | "冬之月" {
  if (season === 2) return "夏之月";
  if (season === 3) return "秋之月";
  if (season === 4) return "冬之月";
  return "春之月";
}

/** Shared by battle fixtures. */
export { buildBattler as buildMushiBattler, pickStrongest as pickStrongestMushi };
