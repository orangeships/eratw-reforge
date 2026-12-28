import type { GameState } from "../state/game-state.js";

// Save only closed, player-visible outcomes. Never forward raw prompt, log or
// save text to an AI request. A character can recall only a shared moment.
export const lifeOutcomes = {
  morningTea: "早起后一起喝茶聊了今天的安排", prank: "一早开了个玩笑，约好下次换主人公出题",
  fox: "救过的狐狸把饮料留在了门口", tanuki: "救过的狸猫在菜畦旁留下了肥料",
  soil: "收到了菜园送来的肥料", market: "托菜园的访客去赶集",
  write: "给独立生活的孩子写了回信", parcel: "给独立生活的孩子寄了点心",
  hear: "一起听孩子说起了寺子屋的事", practice: "陪孩子做完了寺子屋的功课",
  tea: "夜里在廊下喝茶，聊到茶凉", quiet: "夜里互道晚安，主人公留下了一盏灯",
  stay: "听见夜里的脚步声，留在房里休息",
  win: "在廊下切磋弹幕，主人公赢了", loss: "在廊下切磋弹幕，主人公落败", draw: "在廊下切磋弹幕，不分胜负",
  decline: "收起纸灯，约好下次再切磋",
  roadWin: "在路上赢下了弹幕对战", roadLoss: "路上的弹幕对战失利", roadDraw: "路上的弹幕对战打成平手",
} as const;
export type LifeOutcome = keyof typeof lifeOutcomes;
export interface LifeMemory { day: number; outcome: LifeOutcome; partner?: number }

export function rememberLife(state: GameState, outcome: LifeOutcome, partner?: number) {
  state.lifeHistory = [...(state.lifeHistory ?? []).slice(-11),
    { day: state.time.dayIndex, outcome, ...(partner ? { partner } : {}) }];
}

export function sharedLifeMemory(state: Readonly<GameState>, target: number): string | undefined {
  const entry = state.lifeHistory?.slice().reverse().find(m =>
    m.partner === target && m.day <= state.time.dayIndex && m.day >= state.time.dayIndex - 3);
  if (!entry) return;
  return `你与主人公${entry.day === state.time.dayIndex ? "今天" : "近日"}${lifeOutcomes[entry.outcome]}。仅在话题相关时自然提及。`;
}
