import type { GameState } from "./game-state.js";
import { ITEM_ID, hasItem } from "./items.js";
import { CFLAG_ID, FLAG_ID } from "./settlement-ids.js";
import { canAfford, pay } from "./money.js";
import { atPlayerBase, openPlace } from "../world/location-predicates.js";

// TOOL_CUSTOM in COMF443: four persistent modifications to the portable pool.
export const POOL_MOD = { motor: 1, heater: 2, shower: 4, bubble: 8 } as const;
const BASIC_MODS = POOL_MOD.motor | POOL_MOD.heater | POOL_MOD.shower;
const MOD_PRICE = 5000;
export const WAKASAGIHIME_ID = 93;

export function poolHasMod(state: Readonly<GameState>, mask: number): boolean {
  return ((state.flagStore[FLAG_ID.泳池] ?? 0) & mask) === mask;
}

export function hasPoolWalkingBurden(state: Readonly<GameState>): boolean {
  return Boolean(state.charas[WAKASAGIHIME_ID]?.state.CFLAG[CFLAG_ID.同行]) &&
    !state.flagStore[FLAG_ID.時間停止] && !poolHasMod(state, POOL_MOD.motor);
}

export function hasPoolSprinkler(state: Readonly<GameState>): boolean {
  return hasItem(state, ITEM_ID.簡易泳池) && poolHasMod(state, POOL_MOD.shower);
}

export function canRelaxInPool(state: Readonly<GameState>): boolean {
  return hasItem(state, ITEM_ID.簡易泳池) &&
    (state.time.season === 2 || poolHasMod(state, POOL_MOD.heater)) &&
    openPlace(state, state.master.location) === 2 && atPlayerBase(state, 0);
}

const MODS = [
  { id: "motor", mask: POOL_MOD.motor, name: "自走马达", detail: "消除若鹭姬同行时的额外移动时间和体力负担。" },
  { id: "heater", mask: POOL_MOD.heater, name: "温水机能", detail: "全年可在据点宽敞的室外泳池放松。" },
  { id: "shower", mask: POOL_MOD.shower, name: "喷淋装置", detail: "菜园一次浇水全部畑，调合时可直接用水。" },
  { id: "bubble", mask: POOL_MOD.bubble, name: "不可思议的泡", detail: "使若鹭姬能够自主来访。" },
] as const;

export function poolUpgradeOptions(state: Readonly<GameState>) {
  const basicsComplete = poolHasMod(state, BASIC_MODS);
  const owned = hasItem(state, ITEM_ID.簡易泳池);
  const options = MODS.filter(mod => mod.id !== "bubble" || basicsComplete).map(mod => {
    const installed = poolHasMod(state, mod.mask);
    return { ...mod, cost: MOD_PRICE, installed, available: owned && !installed && canAfford(state, MOD_PRICE) };
  });
  const missing = MODS.slice(0, 3).filter(mod => !poolHasMod(state, mod.mask));
  if (!basicsComplete) {
    const cost = missing.length * MOD_PRICE;
    return [...options, { id: "all", mask: BASIC_MODS, name: "三个基础改造", detail: "安装所有尚未完成的基础改造。", cost, installed: false, available: owned && canAfford(state, cost) }];
  }
  return options;
}

/** Quotes again at settlement, so repeated or forged choices cannot charge twice. */
export function upgradePool(state: GameState, id: string) {
  const option = poolUpgradeOptions(state).find(candidate => candidate.id === id);
  if (!option?.available) return null;
  pay(state, option.cost);
  state.flagStore[FLAG_ID.泳池] = (state.flagStore[FLAG_ID.泳池] ?? 0) | option.mask;
  return option;
}
