/** M_KOJO_K63_独自関数.ERB:1925–1972. Invitation state is dialogue
 * progression. TCVAR:354 is also used by modern jobs, so the one-day guard
 * is a named day stamp and never writes into the worker's counter. */
import type { GameState } from "./game-state.js";
import { ABL_ID, CFLAG_ID, MARK_ID, SAVEDATA_KEY as KEY, TALENT_ID, TCVAR_ID } from "./settlement.js";
import { allowOriginalEffects } from "./original-effects.js";
import { huntingCritter, huntingRewardQuantity, huntingSpot, HUNTING_MEAT_NAMES, recoverHuntingTrap, type HuntingTrap } from "./hunting.js";
import { addItem, itemCount } from "./items.js";
import { progressKey, readKojoProgress, writeKojoProgress } from "./kojo-progress.js";
import type { Rng } from "../command/types.js";

export const KAGEROU = 63;
export const SEKIBANKI = 73;
export const WAKASAGIHIME = 93;

export function canInviteToWorkplace(state: Readonly<GameState>): boolean {
  const wolf = state.charas[KAGEROU]?.state;
  const saved = state.dlcSavedata;
  return !!wolf && !wolf.CFLAG[CFLAG_ID.影狼事件停止]
    && !saved?.[KEY.K63_KENGAKU] && saved?.[KEY.K63_INVITED_DAY] !== state.time.dayIndex
    && state.time.date !== 15 && !!((state.dailyEventFlags?.[28] ?? 0) & 1)
    && state.time.dayIndex - (saved?.[KEY.FLAG_DAILY_EV29_LASTTIME] ?? 0) >= 10
    && !wolf.MARK?.[MARK_ID.反発刻印]
    && [WAKASAGIHIME, SEKIBANKI].every(id => (state.charas[id]?.state.ABL[ABL_ID.親密] ?? 0) >= 2);
}

export function answerWorkplaceInvitation(state: GameState, accepted: boolean): void {
  if (!canInviteToWorkplace(state)) return;
  const saved = state.dlcSavedata ??= {};
  saved[KEY.K63_INVITED_DAY] = state.time.dayIndex;
  if (!accepted) return;
  saved[KEY.K63_KENGAKU] = 1;
  // KIGEN_CHANGE(TARGET,100,1) has a guaranteed +1 tendency, capped at +1.
  if (allowOriginalEffects(state)) {
    const traits = state.charas[KAGEROU]!.state.TALENT;
    traits[TALENT_ID.心情] = Math.min(1, Math.max(-1, (traits[TALENT_ID.心情] ?? 0) + 1));
  }
}

const chickenNames = ["鸡胗", "鸡心", "鸡腿", "鸡脖", "翅根", "鸡屁股", "软骨", "鸡脖", "鸡胸"];
const trapAreas = ["", "神社森林", "竹林", "森林入口", "山中", "山顶"];

/** M_KOJO_K63_独自関数.ERB:2071–2174. Use the existing COM448 traps in
 * placement order. A catch or a broken trap outranks a low-durability hint. */
function nextTrap(state: Readonly<GameState>): HuntingTrap | undefined {
  const traps = state.huntingTraps?.filter(t => !!trapAreas[huntingSpot(t.location)]);
  return traps?.find(t => !t.durability || !!t.caughtId) ?? traps?.find(t => t.durability <= 20);
}

export interface KagerouRetrieval {
  day: number;
  register: string;
  trap?: HuntingTrap;
  chickenName?: string;
}

function canRetrieve(state: Readonly<GameState>): boolean {
  const wolf = state.charas[KAGEROU]?.state;
  return !!wolf && !wolf.TCVAR[TCVAR_ID.K63_回收陷阱] && !wolf.MARK?.[MARK_ID.反発刻印]
    && !!(wolf.TALENT[TALENT_ID.恋慕] || wolf.TALENT[TALENT_ID.思慕]);
}

function lostTrap(trap: HuntingTrap): boolean {
  return !trap.durability || trap.caughtId === 11 || trap.caughtId === 29;
}

function keepRooster(state: Readonly<GameState>, trap: HuntingTrap): boolean {
  return trap.caughtId === 50 && !readKojoProgress(state, KAGEROU, "K63_CHICKENNAME");
}

export function previewKagerouRetrieval(state: Readonly<GameState>, rng: Rng) {
  const register = progressKey(state, KAGEROU, "K63_KNACKER");
  if (!register || !canRetrieve(state)) return;
  const receipt: KagerouRetrieval = { day: state.time.dayIndex, register };
  const lines: string[] = [];
  const trap = nextTrap(state);
  if (!trap) return { receipt, lines };
  receipt.trap = { ...trap };
  lines.push("「啊" + (state.master.callName ?? "你") + "、之前在" + trapAreas[huntingSpot(trap.location)] + "设了陷阱吧？」");
  if (lostTrap(trap)) {
    lines.push("「那个坏掉了诶」");
  } else if (keepRooster(state, trap)) {
    receipt.chickenName = rng.pick(chickenNames);
    lines.push("「如果是雄鸟的话就别杀？你是要用它做什么？让他打鸣？」",
      "「……哦，原来如此，其他的雄鸟会为了守护地盘被吸引过来！」",
      "「那这个，能给我吗？没关系没关系！我不会吃的！」",
      "「这样啊，名字就叫…" + receipt.chickenName + "怎么样？」");
  } else if (!trap.caughtId) {
    lines.push(trap.durability < 11 ? "「已经坏得很严重了」" : "「已经有点坏掉了」", "「想着帮你回收了会不会比较好来着」");
  } else {
    const prey = huntingCritter(trap.caughtId);
    if (!prey) return;
    lines.push(prey.quantity >= 10 ? "「抓到很厉害的猎物了，你看、有这么多肉呢！」"
      : prey.quantity >= 5 ? "「抓到大家伙了哟」" : "「抓到猎物了哦」");
    if (allowOriginalEffects(state)) {
      const quantity = Math.max(0, Math.min(999 - itemCount(state, prey.meat), huntingRewardQuantity(state, prey)));
      lines.push("【捕获的猎物】" + prey.name + "　" + HUNTING_MEAT_NAMES[prey.meat] + " ×" + quantity);
    }
  }
  return { receipt, lines };
}

/** A delayed or twice-delivered dialogue cannot consume a replacement trap.
 * Re-derive the reward from the live COM448 data, never from the text. */
export function commitKagerouRetrieval(state: GameState, receipt: KagerouRetrieval): void {
  if (!allowOriginalEffects(state) || !canRetrieve(state) || receipt.day !== state.time.dayIndex ||
      receipt.register !== progressKey(state, KAGEROU, "K63_KNACKER")) return;
  const trap = nextTrap(state);
  const prior = receipt.trap;
  if (prior?.location !== trap?.location || prior?.type !== trap?.type || prior?.placedDay !== trap?.placedDay ||
      prior?.caughtDay !== trap?.caughtDay || prior?.caughtId !== trap?.caughtId || prior?.durability !== trap?.durability) return;
  const wolf = state.charas[KAGEROU]!.state;
  if (trap && lostTrap(trap)) {
    recoverHuntingTrap(state, trap, false);
  } else if (trap && keepRooster(state, trap)) {
    const nameKey = progressKey(state, KAGEROU, "K63_CHICKENNAME");
    if (!nameKey || !receipt.chickenName || !chickenNames.includes(receipt.chickenName)) return;
    // K63 keeps her own decoy. This is not an animal in the player's COM499 coop.
    writeKojoProgress(state, KAGEROU, nameKey, receipt.chickenName);
    recoverHuntingTrap(state, trap, false);
  } else if (trap?.caughtId) {
    const prey = huntingCritter(trap.caughtId);
    if (!prey || receipt.chickenName) return;
    (state.huntingCaptures ??= {})[prey.id] = (state.huntingCaptures[prey.id] ?? 0) + 1;
    if (prey.quantity >= 5) {
      const count = Number(readKojoProgress(state, KAGEROU, "K63_KNACKER"));
      const points = (prey.quantity >= 10 ? 3 : 1) + Number((wolf.ABL[ABL_ID.料理技能] ?? 0) >= 2);
      writeKojoProgress(state, KAGEROU, receipt.register, count + points);
    }
    addItem(state, prey.meat, huntingRewardQuantity(state, prey));
    recoverHuntingTrap(state, trap, true);
  }
  wolf.TCVAR[TCVAR_ID.K63_回收陷阱] = 1;
}
