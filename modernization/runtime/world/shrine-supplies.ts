import type { GameState } from "../state/game-state.js";
import { ITEM_ID } from "../state/items.js";
import { npcItemCount, storeNpcItem } from "../state/npc-items.js";
import { CFLAG_ID, FLAG_ID } from "../state/settlement.js";
import { roomCatalogEntryForLocation } from "./room-catalog.js";

export type SupplyActivity = "clean" | "cook" | "train" | "play" | "study" | "music" | "rest" | "drink";
type Supply = readonly [item: number, limit: number, days: number, source: string, activity: SupplyActivity];

// Ordinary residents whose imported initial room is on map 0. The limits
// govern personal provisions only, never gifts or actual gathering yields.
export const SHRINE_SUPPLIES: Readonly<Record<number, readonly Supply[]>> = {
  1: [ // 灵梦
    [651, 2, 2, "从茶盘里留了块仙贝", "clean"],
    [212, 1, 3, "收起了参拜客送来的槲叶糕", "rest"],
  ],
  2: [ // 留琴
    [576, 2, 2, "把厨房里多做的灰汁卷包了起来", "cook"],
    [501, 1, 4, "从家务备用箱里添了一瓶营养饮料", "clean"],
  ],
  3: [ // 卡娜
    [120, 2, 2, "往口袋里塞了块黑雷神巧克力", "rest"],
    [352, 1, 3, "从茶点碟里挑走了一颗草莓", "music"],
  ],
  4: [ // 魅魔
    [605, 1, 5, "从施法材料里拣出了一朵魔法菌菇", "study"],
    [669, 1, 3, "备了一份多加辣的墨西哥卷饼", "train"],
  ],
  5: [ // 桑尼
    [120, 2, 2, "从树屋的零食罐里摸了块黑雷神巧克力", "play"],
    [627, 1, 4, "从林边带回来一小罐蜂蜜", "rest"],
  ],
  6: [ // 露娜
    [352, 2, 2, "把树屋里留着的草莓装进小盒", "play"],
    [212, 1, 3, "留了块槲叶糕当夜宵", "study"],
  ],
  7: [ // 斯塔
    [626, 2, 2, "从林间小径旁摘了些树莓", "play"],
    [550, 1, 4, "从夜雀摊带回了一串烤八目鳗", "cook"],
  ],
  8: [ // 千百合
    [501, 2, 3, "从飞船的值班柜取了瓶营养饮料", "study"],
    [669, 1, 3, "给下一班值勤备了份墨西哥卷饼", "cook"],
  ],
  9: [ // 梦美
    [352, 3, 2, "从研究室的冷藏箱里取了草莓", "study"],
    [501, 1, 4, "从实验室的补给柜取了瓶营养饮料", "rest"],
  ],
  10: [ // 萃香
    [ITEM_ID.鬼殺し, 1, 5, "从自己的酒藏取出一瓶鬼杀酒", "drink"],
    [550, 2, 3, "给晚上的酒配了一串烤八目鳗", "train"],
  ],
  57: [ // 秦心
    [576, 1, 2, "把排练间隙吃的灰汁卷包好", "music"],
    [364, 1, 4, "收下了看客送来的西瓜", "rest"],
  ],
  71: [ // 针妙丸
    [651, 1, 3, "把一整块仙贝搬进了小碗", "rest"],
    [352, 1, 2, "从点心盘里挑了一颗小草莓", "play"],
  ],
  120: [ // 阿吽
    [212, 2, 2, "把巡守时收到的槲叶糕收好了", "clean"],
    [550, 1, 3, "从参道口带回一串烤八目鳗", "rest"],
  ],
  158: [ // 瑞灵
    [638, 1, 5, "在神社背后寻到了一缕彷徨灵魂", "rest"],
    [669, 1, 3, "留了一份辛辣的墨西哥卷饼", "cook"],
  ],
  159: [ // 先代
    [651, 2, 2, "收好了扫除后配茶的仙贝", "clean"],
    [576, 1, 3, "给修行后的自己留了个灰汁卷", "train"],
  ],
};

/** Start the cooldown on the current game day, even for an old late-game save.
 * A saved empty bag is meaningful. Never use emptiness to detect a new game. */
export function initializeShrineSupplies(state: GameState, saved?: unknown, seed = true) {
  const days: Record<number, Record<number, number>> = {};
  state.npcSupplyDays = days;
  const day = state.time.dayIndex;
  for (const [key, supplies] of Object.entries(SHRINE_SUPPLIES)) {
    const actor = Number(key);
    if (!state.charas[actor] || actor === state.master.charaNum) continue;
    const row: Record<number, number> = days[actor] = {};
    const prior = saved && typeof saved === "object" && !Array.isArray(saved)
      ? (saved as Record<string, unknown>)[key] : undefined;
    for (const [id, limit] of supplies) {
      const stamp = prior && typeof prior === "object" && !Array.isArray(prior)
        ? (prior as Record<number, unknown>)[id] : undefined;
      row[id] = !seed && typeof stamp === "number" && Number.isSafeInteger(stamp) && stamp >= 0 && stamp <= day ? stamp : day;
      if (seed) storeNpcItem(state, actor, id, limit - npcItemCount(state, actor, id));
    }
  }
}

/** One personal top-up per day. Relevant finished activities can bring a
 * provision forward by one day. Waiting away from home never grants stock. */
export function restockShrineResident(state: GameState, actor: number, activity?: SupplyActivity): string | undefined {
  const slot = state.charas[actor], days = state.npcSupplyDays?.[actor];
  const supplies = SHRINE_SUPPLIES[actor], today = state.time.dayIndex;
  if (!slot || !days || !supplies || Object.values(days).some(day => day >= today)
    || state.flagStore[FLAG_ID.時間停止] || slot.state.CFLAG[CFLAG_ID.出禁]
    || roomCatalogEntryForLocation(slot.location)?.mapId !== 0) return;
  const pick = supplies.filter(([id, limit, interval, , trigger]) =>
    (!activity || trigger === activity) && today - days[id]! >= interval - (activity ? 1 : 0)
    && npcItemCount(state, actor, id) < limit).sort(([a], [b]) => days[a]! - days[b]!)[0];
  if (!pick || !storeNpcItem(state, actor, pick[0], 1)) return;
  days[pick[0]] = today;
  return `${slot.callName ?? slot.name ?? "对方"}${pick[3]}。`;
}
