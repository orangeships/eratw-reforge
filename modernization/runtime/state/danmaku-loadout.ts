import type { GameState } from "./game-state.js";
import { ITEM_ID, hasItem, itemCount } from "./items.js";

/** Non-DLC DANMAKU_ITEM_USE and DANMAKU_GipsEquip. One consumable per duel. */
export const DANMAKU_ASSISTS = [
  { id: 850, name: "弹力药", detail: "略微提高攻击能力。", shotBonus: 1, shotInterval: 5 },
  { id: 851, name: "冰柱爆弹", detail: "略微增加攻击频率。", shotBonus: 0, shotInterval: 4 },
  { id: 852, name: "太乙の火種", detail: "明显提高攻击能力。", shotBonus: 2, shotInterval: 5 },
  { id: 853, name: "魅惑的饵种", detail: "明显提高攻击频率。", shotBonus: 0, shotInterval: 3 },
  { id: 854, name: "賢者の石", detail: "提高攻击能力与攻击频率。", shotBonus: 3, shotInterval: 3 },
  { id: 855, name: "弹丸魔像", detail: "减少受到的伤害。", shotBonus: 0, shotInterval: 5 },
  { id: 856, name: "命の卡片", detail: "初始残机增加 1。", shotBonus: 0, shotInterval: 5 },
  { id: 857, name: "スペルの卡片", detail: "初始 B（自动灵击）增加 1。", shotBonus: 0, shotInterval: 5 },
  { id: 858, name: "魔人经卷（仿）", detail: "提高攻击能力与攻击频率。", shotBonus: 2, shotInterval: 4 },
  { id: 870, name: "墓志铭", detail: "预见中弹时自动花费 TSP 500 进行回避，减少伤害。", shotBonus: 0, shotInterval: 5 },
  { id: 871, name: "绯红之王", detail: "预见中弹时花费 TSP 500；还能支付 1500 时自动尝试反击，否则回避。", shotBonus: 0, shotInterval: 5 },
] as const;

export const DANMAKU_EVASION_TSP = 500;
export const DANMAKU_COUNTER_TSP = 1500;

export function isDanmakuTimeAssist(item: number | undefined): boolean {
  return item === 870 || item === 871;
}

export interface DanmakuLoadout {
  gipsLevel: number;
  assistItem?: number;
}

export const BASIC_GIPS_LEVELS = [0, 1, 3, 5] as const;
/** Presets printed under the prototype's manual-mode INPUT in DANMAKU.ERB. */
export const PROTOTYPE_GIPS_LEVELS = [0, 1, 3, 5, 10, 15, 30, 50, 100] as const;
export const MAX_GIPS_LEVEL = 1000;

export function isGipsLevel(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_GIPS_LEVEL;
}

export function gipsLevels(state: Readonly<GameState>): readonly number[] {
  if (hasItem(state, ITEM_ID.大角虫养成外骨骼)) return PROTOTYPE_GIPS_LEVELS;
  return hasItem(state, ITEM_ID.角虫养成外骨骼) ? BASIC_GIPS_LEVELS : [0];
}

export function danmakuAssist(itemId: number | undefined) {
  return DANMAKU_ASSISTS.find(item => item.id === itemId);
}

export function availableDanmakuAssists(state: Readonly<GameState>) {
  return DANMAKU_ASSISTS.filter(item => itemCount(state, item.id) > 0);
}

export function needsDanmakuLoadout(state: Readonly<GameState>): boolean {
  return gipsLevels(state).length > 1 || availableDanmakuAssists(state).length > 0;
}

export function validDanmakuLoadout(state: Readonly<GameState>, loadout: DanmakuLoadout): boolean {
  const allowed = hasItem(state, ITEM_ID.大角虫养成外骨骼) ? isGipsLevel(loadout.gipsLevel) : gipsLevels(state).includes(loadout.gipsLevel);
  return allowed &&
    (loadout.assistItem === undefined || Boolean(danmakuAssist(loadout.assistItem) && hasItem(state, loadout.assistItem)));
}

/** Only a victory earns the capped original GIPS bonus. */
export function danmakuGipsExperience(level: number, strongEnemy: boolean): number {
  return Math.min(15, Math.max(0, level)) * (strongEnemy ? level >= 10 ? 3 : 2 : 1);
}

/** The realtime engine has no dice. Map the restriction to weaker shots. */
export function danmakuShotDamage(base: number, loadout: DanmakuLoadout | undefined): number {
  const equip = loadout?.gipsLevel ?? 0;
  const bonus = danmakuAssist(loadout?.assistItem)?.shotBonus ?? 0;
  return Math.max(1, Math.round((base + bonus) * 100 / (100 + equip * 15)));
}
