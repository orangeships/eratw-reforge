/**
 * COM490 — the directly usable item picker. Each supported item owns its
 * deterministic effect, and success consumes exactly one item. Failed guards
 * retain the item. Target use applies the same effect to the selected slot
 * while drug knowledge remains that of the player.
 */
import type { CommandContext, HandlerEntry } from "../types.js";
import type { ObservationEvent } from "../../../schemas/types.js";
import { cloneGameState, type CharaSlot, type GameState } from "../../state/game-state.js";
import { alcoholName, canDrink, drunken, syncDrunkenness } from "../../state/alcohol.js";
import { createRng } from "../rng.js";
import { isNpcConsumable, npcItemCount, npcMaterialName, NPC_CONSUMABLE_IDS, spendNpcItem, transferNpcItem } from "../../state/npc-items.js";
import { addItem, itemCount, ITEM_ID, removeItem } from "../../state/items.js";
import {
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
  TALENT_ID,
  TCVAR_ID,
  advanceTimeTicks,
  getMasterBase,
  setMasterBase,
  recoverBase,
  recoverPermil,
} from "../../state/settlement.js";
import { buffBase } from "../../state/buff.js";
import { minutesSinceLastBath } from "../../state/bath.js";
import { isHungryFor, riseFullness } from "../../state/dish.js";
import { TFLAG_ID, getTflag, setTflag } from "../../state/tflag.js";
import { itemExplanation } from "../../state/item-explanation.js";
import { charaDataOf } from "../../state/chara-data.js";
import { findOption, pickOne, type PromptSpec } from "../prompt.js";
import { gardenUseReason, SPECIAL_ITEM_USES, specialItemAvailable, specialItemPrompt, settleSpecialItem } from "./special-item-use.js";
import { raiseRoomBarrier } from "../../world/room-furnishings.js";

export interface MasterConsumable {
  id: number;
  name: string;
  /** One-line UI detail (prompt option + InventoryPanel). */
  detail: string;
  /**
   * Faithful `@COM490` effect on the effective user slot. Target use aliases
   * the focused NPC into that slot before invoking the same effect.
   * Mutates the cloned state.
   * `ok:false` → the item is NOT consumed (upstream `GOTO LOOP`, e.g. 精力剤
   * without a penis).
   */
  apply(state: GameState, originalMaster?: CharaSlot): { ok: boolean; text: string };
}

// ---------------------------------------------------------------------------
// Effect helpers
// ---------------------------------------------------------------------------

/**
 * `STR_MULTI_COUNT(good, features)` — how many `features` tokens appear in
 * the chara's taste string (`foodLike`/`foodDislike`). ITEM_TASTE adds ±10
 * per matched token.
 */
function multiCount(haystack: string, features: string): number {
  let n = 0;
  for (const token of features.split("/")) {
    if (token !== "" && haystack.includes(token)) n += 1;
  }
  return n;
}

/** `@GET_MONTH` 季节倍数 (season 1-4 = 春/夏/秋/冬, calendar.ts). */
function seasonalMultiplier(features: string, season: number | undefined): number {
  switch (season) {
    case 1:
      return features.includes("春物/") ? 1.3 : 1;
    case 2:
      return features.includes("冰淇淋/") ? 2.0
        : features.includes("西瓜/") ? 1.3 : 1;
    case 3:
      return features.includes("木通果/") ? 1.3 : 1;
    case 4:
      return features.includes("冰淇淋/") ? 0.5 : 1;
    default:
      return 1;
  }
}

/**
 * `@ITEM_TASTE(CHARA, 基準値, 食品特徴)` — base + (liked − disliked matches)*10,
 * then the season multiplier (TIMES truncation). Chara = MASTER (0); missing
 * chara-data (uncollected character) degrades to base.
 */
function itemTaste(state: Readonly<GameState>, base: number, features: string): number {
  // During target use the effect runner aliases the focused NPC as the
  // effective master slot, so taste data follows the recipient as upstream
  // ITEM_TASTE(対象) does.
  const data = charaDataOf(state.master.charaNum);
  const good = data?.foodLike ?? "";
  const bad = data?.foodDislike ?? "";
  let value = base + (multiCount(good, features) - multiCount(bad, features)) * 10;
  const mult = seasonalMultiplier(features, state.time.season);
  if (mult !== 1) value = Math.trunc(value * mult);
  return value;
}

/**
 * `@薬の知識(ARG)` — base × 1.1^(調合Lv + 禁断的知識 + 調合知識), TIMES truncating
 * per level. 調合/禁断的知識 are unmodeled in the modern runtime (clean chara
 * → 0), so this reduces to base; the ladder stays for when 調合 is ported.
 */
function drugKnowledge(state: Readonly<GameState>, base: number, originalMaster = state.master): number {
  const talents = originalMaster.state.TALENT;
  const lv = (talents[TALENT_ID.調合Lv] ?? 0)
    + (talents[TALENT_ID.調合知識] ?? 0)
    + (talents[TALENT_ID.禁断的知識] ?? 0);
  let value = base;
  for (let i = 0; i < lv; i += 1) value = Math.trunc(value * 1.1);
  return value;
}

function hasPenis(state: Readonly<GameState>): boolean {
  return ((state.master.state.TALENT[TALENT_ID.性別] ?? 0) & 2) !== 0;
}

/** 体力/気力/精力/TSP flat restore + 清醒剂 MAX + 徹夜 + 今日服薬 marker. */
function drugRestore(
  state: GameState,
  o: {
    body?: number;
    will?: number;
    energy?: number;
    tsp?: number;
    clarity?: number;
    overnight?: boolean;
  },
): void {
  if (o.body !== undefined) recoverBase(state.master, BASE_ID.体力, o.body);
  if (o.will !== undefined) recoverBase(state.master, BASE_ID.気力, o.will);
  if (o.energy !== undefined) recoverBase(state.master, BASE_ID.精力, o.energy);
  if (o.tsp !== undefined) recoverBase(state.master, BASE_ID.TSP, o.tsp);
  if (o.clarity !== undefined) {
    state.master.state.CFLAG[CFLAG_ID.清醒劑] = Math.max(
      state.master.state.CFLAG[CFLAG_ID.清醒劑] ?? 0,
      o.clarity,
    );
  }
  if (o.overnight) state.master.state.CFLAG[CFLAG_ID.徹夜] = 1;
  state.master.state.TCVAR[TCVAR_ID.薬] = 1; // 今日服薬 marker (fidelity; gate commented upstream)
}

// ---------------------------------------------------------------------------
// The consumable table (id → def), faithful to @COM490 SELECTCASE.
// ---------------------------------------------------------------------------

export const MASTER_CONSUMABLES: Readonly<Record<number, MasterConsumable>> = {
  [ITEM_ID.即時結界]: {
    id: ITEM_ID.即時結界, name: "即时结界", detail: "自己的房间内展开当日结界，阻止非住户进入。",
    apply: state => raiseRoomBarrier(state)
      ? { ok: true, text: "结界展开了。今天留在自己的房间时，外人无法擅自进入。" }
      : { ok: false, text: "需要在自己的房间里使用，且当天没有已展开的结界。" },
  },
  [ITEM_ID.绷帯]: {
    id: ITEM_ID.绷帯, name: "绷带", detail: "遮住已有吻痕；当天结束或被取下时失效。",
    apply: state => {
      if (!getTflag(state, TFLAG_ID.接吻マーク)) return { ok: false, text: "现在没有需要遮盖的痕迹。" };
      if (getTflag(state, TFLAG_ID.绷帯)) return { ok: false, text: "已经用绷带遮住了。" };
      setTflag(state, TFLAG_ID.绷帯, 1);
      return { ok: true, text: "用绷带遮住了颈部的痕迹。" };
    },
  },
  [ITEM_ID.ミルク瓶]: {
    id: ITEM_ID.ミルク瓶, name: "瓶装牛奶", detail: "恢复体力450/气力960；沐浴后90分钟内恢复更多，返还空瓶。",
    apply: state => {
      const afterBath = minutesSinceLastBath(state) >= 0 && minutesSinceLastBath(state) < 90;
      recoverBase(state.master, BASE_ID.体力, afterBath ? 1440 : 450);
      recoverBase(state.master, BASE_ID.気力, afterBath ? 1800 : 960);
      recoverBase(state.master, BASE_ID.精力, afterBath ? 500 : 200);
      riseFullness(state, 0, "軽食", 180);
      addItem(state, ITEM_ID.瓶, 1);
      return { ok: true, text: "喝完了一瓶牛奶，留下空瓶。" };
    },
  },
  120: {
    id: 120, name: "黑雷神巧克力", detail: "恢复 体力50/气力50 甜点60",
    apply: (state) => {
      recoverBase(state.master, BASE_ID.体力, 50);
      recoverBase(state.master, BASE_ID.気力, 50);
      riseFullness(state, 0, "甜点", 60);
      return { ok: true, text: "吃黑雷神巧克力。……一股廉价的味道" };
    },
  },
  121: {
    id: 121, name: "巧克力", detail: "恢复 体力300/气力300",
    apply: (state) => {
      recoverBase(state.master, BASE_ID.体力, itemTaste(state, 300, "巧克力/甜/"));
      recoverBase(state.master, BASE_ID.気力, itemTaste(state, 300, "巧克力/甜/"));
      riseFullness(state, 0, "甜点", 180);
      return { ok: true, text: "吃巧克力。" };
    },
  },
  122: {
    id: 122, name: "高级巧克力", detail: "恢复 体力500/气力500",
    apply: (state) => {
      recoverBase(state.master, BASE_ID.体力, itemTaste(state, 500, "高級巧克力/甜/上品/豪華/高级食材/"));
      recoverBase(state.master, BASE_ID.気力, itemTaste(state, 500, "高級巧克力/甜/上品/豪華/高级食材/"));
      riseFullness(state, 0, "甜点", 180);
      return { ok: true, text: "吃高级巧克力。好吃！" };
    },
  },
  123: {
    id: 123, name: "本命巧克力", detail: "恢复 体力1000/气力1000",
    apply: (state) => {
      recoverBase(state.master, BASE_ID.体力, itemTaste(state, 1000, "本命巧克力/愛情/甜/"));
      recoverBase(state.master, BASE_ID.気力, itemTaste(state, 1000, "本命巧克力/愛情/甜/"));
      riseFullness(state, 0, "甜点", 180);
      return { ok: true, text: "吃本命巧克力。可以感受到爱！" };
    },
  },
  212: {
    id: 212, name: "槲葉糕", detail: "恢复 体力100",
    apply: (state) => {
      recoverBase(state.master, BASE_ID.体力, itemTaste(state, 100, "槲葉糕/甜/"));
      riseFullness(state, 0, "甜点", 180);
      return { ok: true, text: "吃槲葉糕。" };
    },
  },
  213: {
    id: 213, name: "冰淇淋", detail: "恢复 气力150",
    apply: (state) => {
      recoverBase(state.master, BASE_ID.気力, itemTaste(state, 150, "冰淇淋/冷/甜/"));
      riseFullness(state, 0, "甜点", 180);
      return { ok: true, text: "吃冰淇淋。" };
    },
  },
  500: {
    id: 500, name: "青汁", detail: "恢复 体力100 气力200",
    apply: (state) => {
      recoverBase(state.master, BASE_ID.体力, 100);
      recoverBase(state.master, BASE_ID.気力, itemTaste(state, 200, "青汁/苦/苦/苦/健康/野菜/葉物/野趣/"));
      return { ok: true, text: "喝青汁。不好喝！再来一杯！" };
    },
  },
  501: {
    id: 501, name: "营养饮料", detail: "恢复 体力200 气力100",
    apply: (state, originalMaster) => {
      drugRestore(state, {
        body: drugKnowledge(state, 200, originalMaster),
        will: drugKnowledge(state, 100, originalMaster),
        clarity: drugKnowledge(state, 20, originalMaster),
      });
      return { ok: true, text: "喝营养饮料。" };
    },
  },
  502: {
    id: 502, name: "精力剤", detail: "恢复 精力300",
    apply: (state, originalMaster) => {
      if (!hasPenis(state)) return { ok: false, text: "好像不属于精力剂的使用对象" };
      recoverBase(state.master, BASE_ID.精力, drugKnowledge(state, 300, originalMaster));
      state.master.state.TCVAR[TCVAR_ID.薬] = 1;
      return { ok: true, text: "喝精力剤。" };
    },
  },
  503: {
    id: 503, name: "大回復薬", detail: "恢复 体力500 气力300",
    apply: (state, originalMaster) => {
      drugRestore(state, {
        body: drugKnowledge(state, 500, originalMaster),
        will: drugKnowledge(state, 300, originalMaster),
        clarity: drugKnowledge(state, 60, originalMaster),
      });
      return { ok: true, text: "喝大回復薬。干劲满满、状态十足！" };
    },
  },
  505: {
    id: 505, name: "流星群Ｘ", detail: "恢复 体力800 气力600",
    apply: (state, originalMaster) => {
      drugRestore(state, {
        body: drugKnowledge(state, 800, originalMaster),
        will: drugKnowledge(state, 600, originalMaster),
        clarity: drugKnowledge(state, 180, originalMaster),
        overnight: true,
      });
      return { ok: true, text: "喝流星群Ｘ。感觉还能再战24小时…！" };
    },
  },
  506: {
    id: 506, name: "精力剤『天元凸破』", detail: "恢复 体力400 气力300 精力800",
    apply: (state, originalMaster) => {
      drugRestore(state, {
        body: drugKnowledge(state, 400, originalMaster),
        will: drugKnowledge(state, 300, originalMaster),
        energy: drugKnowledge(state, 800, originalMaster),
      });
      return { ok: true, text: "喝精力剤『天元凸破』。劳资的×××可是突破天际的！" };
    },
  },
  507: {
    id: 507, name: "薬水", detail: "恢复 气力150 TSP150",
    apply: (state, originalMaster) => {
      drugRestore(state, {
        will: drugKnowledge(state, 150, originalMaster),
        tsp: drugKnowledge(state, 150, originalMaster),
      });
      return { ok: true, text: "喝薬水。" };
    },
  },
  508: {
    id: 508, name: "魔法薬水", detail: "恢复 气力300 TSP600",
    apply: (state, originalMaster) => {
      drugRestore(state, {
        will: drugKnowledge(state, 300, originalMaster),
        tsp: drugKnowledge(state, 600, originalMaster),
      });
      return { ok: true, text: "喝魔法薬水。充盈着魔力…" };
    },
  },
  509: {
    id: 509, name: "破眠薬水", detail: "恢复 气力200",
    apply: (state, originalMaster) => {
      drugRestore(state, {
        will: drugKnowledge(state, 200, originalMaster),
        clarity: drugKnowledge(state, 240, originalMaster),
        overnight: true,
      });
      return { ok: true, text: "喝破眠薬水。" };
    },
  },
  510: {
    id: 510, name: "姜黄飲料", detail: "醒酒药",
    apply: (state) => {
      setTflag(state, TFLAG_ID.醒酒药, 1);
      return { ok: true, text: "喝姜黄飲料。肝机能增强了、变得不容易醉了" };
    },
  },
  511: {
    id: 511, name: "万能药", detail: "全恢复",
    apply: (state) => {
      const cap = (s: number) => Math.max(9999, state.master.state.MAXBASE[s] ?? 0);
      drugRestore(state, {
        body: cap(BASE_ID.体力),
        will: cap(BASE_ID.気力),
        energy: cap(BASE_ID.精力),
        tsp: cap(BASE_ID.TSP),
        clarity: 300,
      });
      return { ok: true, text: "喝万能药。疲劳被吹飞到另一个世界了…！" };
    },
  },
  512: {
    id: 512, name: "仙丹", detail: "体力/气力/精力 BUFF",
    apply: (state) => {
      for (const stat of [BASE_ID.体力, BASE_ID.気力, BASE_ID.精力]) {
        const delta = Math.max(Math.trunc((state.master.state.MAXBASE[stat] ?? 0) / 5), 500);
        buffBase(state.master, stat, delta);
      }
      return { ok: true, text: "吃下仙丹。非同寻常的力量……！" };
    },
  },
  352: {
    id: 352, name: "草莓", detail: "恢复 气力50",
    apply: (state) => {
      recoverBase(state.master, BASE_ID.気力, itemTaste(state, 50, "草莓/野菜/果物/甜/"));
      return { ok: true, text: "吃草莓。" };
    },
  },
  364: {
    id: 364, name: "西瓜", detail: "恢复 气力100",
    apply: (state) => {
      recoverBase(state.master, BASE_ID.気力, itemTaste(state, 100, "西瓜/野菜/果物/甜/"));
      return { ok: true, text: "吃西瓜。" };
    },
  },
  550: {
    id: 550, name: "八目鰻烤串", detail: "恢复 体力/气力/精力 4%/8%/5%",
    apply: (state) => {
      const features = "八目鰻烤串/魚料理/下酒菜/";
      recoverPermil(state.master, BASE_ID.体力, itemTaste(state, 40, features));
      recoverPermil(state.master, BASE_ID.気力, itemTaste(state, 80, features));
      recoverPermil(state.master, BASE_ID.精力, itemTaste(state, 50, features));
      riseFullness(state, 0, "軽食", 180);
      return { ok: true, text: "吃八目鰻烤串。" };
    },
  },
  576: {
    id: 576, name: "灰汁卷", detail: "恢复 体力150 气力150",
    apply: (state) => {
      recoverBase(state.master, BASE_ID.体力, itemTaste(state, 150, "灰汁卷/和食/米/団子/甜/软糯的/家庭的/春物/"));
      recoverBase(state.master, BASE_ID.気力, itemTaste(state, 150, "灰汁卷/和食/米/団子/甜/软糯的/家庭的/春物/"));
      riseFullness(state, 0, "主食", 180);
      return { ok: true, text: "吃灰汁卷。" };
    },
  },
  626: {
    id: 626, name: "树莓", detail: "恢复 气力50",
    apply: (state) => {
      recoverBase(state.master, BASE_ID.気力, itemTaste(state, 50, "树莓/果物/甜/酸/野趣/"));
      return { ok: true, text: "吃树莓。" };
    },
  },
  628: {
    id: 628, name: "木通果", detail: "恢复 体力80 气力80",
    apply: (state) => {
      recoverBase(state.master, BASE_ID.体力, 80);
      recoverBase(state.master, BASE_ID.気力, itemTaste(state, 80, "木通果/果物/甜/野趣/"));
      return { ok: true, text: "吃木通果。" };
    },
  },
  630: {
    id: 630, name: "仙桃", detail: "体力/气力/精力 BUFF",
    apply: (state) => {
      for (const stat of [BASE_ID.体力, BASE_ID.気力, BASE_ID.精力]) {
        const delta = Math.max(Math.trunc((state.master.state.MAXBASE[stat] ?? 0) / 10), 500);
        buffBase(state.master, stat, delta);
      }
      return { ok: true, text: "吃仙桃。非同寻常的力量……！" };
    },
  },
  // Modern extension: a gathered rice cracker can also be eaten as a snack.
  651: {
    id: 651, name: "仙贝", detail: "恢复气力 60，算作点心。",
    apply: state => {
      recoverBase(state.master, BASE_ID.気力, itemTaste(state, 60, "煎餅/米/和食/咸/サクサク/"));
      riseFullness(state, 0, "甜点", 60);
      return { ok: true, text: "咔嚓，咬了一口仙贝。" };
    },
  },
  665: {
    id: 665, name: "山葡萄", detail: "恢复 气力50",
    apply: (state) => {
      recoverBase(state.master, BASE_ID.気力, itemTaste(state, 50, "山葡萄/果物/甜/酸/野趣/"));
      return { ok: true, text: "吃山葡萄。" };
    },
  },
  669: {
    id: 669, name: "墨西哥卷饼", detail: "恢复 体力120 气力120",
    apply: (state) => {
      const features = "墨西哥卷饼/洋葱/番茄/卷心菜/洋食/野菜/獣肉/香料/乳酪/辣/丰盛/濃厚/機能的/野趣/新鲜/サクサク/";
      recoverBase(state.master, BASE_ID.体力, itemTaste(state, 120, features));
      recoverBase(state.master, BASE_ID.気力, itemTaste(state, 120, features));
      riseFullness(state, 0, "軽食", 180);
      return { ok: true, text: "吃墨西哥卷饼。" };
    },
  },
  215: {
    id: 215, name: "紅茶", detail: "预备下一次泡茶，提升同场角色的泡茶效果",
    apply: (state) => {
      const prepared = state.master.state.TCVAR[TCVAR_ID.特別的茶水] ?? 0;
      if (prepared & 1) return { ok: false, text: "已经准备好了红茶。" };
      state.master.state.TCVAR[TCVAR_ID.特別的茶水] = prepared | 1;
      return { ok: true, text: "准备好了一包红茶，下一次泡茶时使用。" };
    },
  },
  216: {
    id: 216, name: "糖", detail: "糖分 20（效果未建模）",
    apply: (state) => {
      state.master.state.TCVAR[TCVAR_ID.糖] = 20;
      return { ok: true, text: "剥开一颗硬糖含着。可以感受到丝丝甜味！" };
    },
  },
  514: {
    id: 514, name: "仙香玉兎", detail: "薰香生效 240 分钟，持续影响同场非免疫角色的情绪、理性与怒气。",
    apply: (state) => {
      if (getTflag(state, TFLAG_ID.仙香玉兎) > 0) return { ok: false, text: "已经用过了" };
      setTflag(state, TFLAG_ID.仙香玉兎, 240);
      return { ok: true, text: "把仙香玉兎插在了香炉上。周围漂浮着幻惑的薰香……" };
    },
  },
  515: {
    id: 515, name: "国士無双の薬", detail: "前三次强化体力和精力，第四次过量服用会产生反效果",
    apply: (state) => {
      const slot = state.master;
      const count = slot.state.TCVAR[TCVAR_ID.国士無双の薬] ?? 0;
      if (count >= 3) {
        buffBase(slot, BASE_ID.体力, Math.min(-Math.trunc((slot.state.MAXBASE[BASE_ID.体力] ?? 0) / 5), -450));
        buffBase(slot, BASE_ID.精力, Math.min(-Math.trunc((slot.state.MAXBASE[BASE_ID.精力] ?? 0) / 3), -450));
        slot.state.TCVAR[TCVAR_ID.国士無双の薬] = 0;
        return { ok: true, text: "服药过量，身体出现了严重的反效果。" };
      }
      buffBase(slot, BASE_ID.体力, Math.max(Math.trunc((slot.state.MAXBASE[BASE_ID.体力] ?? 0) / 15), 150));
      buffBase(slot, BASE_ID.精力, Math.max(Math.trunc((slot.state.MAXBASE[BASE_ID.精力] ?? 0) / 10), 150));
      slot.state.TCVAR[TCVAR_ID.国士無双の薬] = count + 1;
      return { ok: true, text: "服下国士无双之药，体力与精力得到了暂时强化。" };
    },
  },
  721: {
    id: 721, name: "神奇蘑菇", detail: "体力/气力 BUFF",
    apply: (state) => {
      for (const stat of [BASE_ID.体力, BASE_ID.気力]) {
        buffBase(state.master, stat, state.master.state.MAXBASE[stat] ?? 0);
      }
      state.master.state.CFLAG[CFLAG_ID.清醒劑] = Math.max(state.master.state.CFLAG[CFLAG_ID.清醒劑] ?? 0, 200);
      state.master.state.TCVAR[TCVAR_ID.薬] = 1;
      return { ok: true, text: "吃神奇蘑菇。一股莫名的力量涌上全身…！" };
    },
  },
};

/**
 * `@使用可能道具` returns 1 for these modeled items: they remain
 * master-only even when an NPC is focused. The other modeled entries are
 * target-capable, with item 502 retaining its anatomy check.
 */
const MASTER_ONLY_CONSUMABLE_IDS = new Set([121, 122, 123, 215, 500, 510, 514, 515, ITEM_ID.ミルク瓶, ITEM_ID.绷帯, ITEM_ID.即時結界]);
const RECOVERY_DRUG_IDS = new Set([501, 502, 503, 505, 506, 507, 508, 509, 511, 721]);
const FOOD_ITEM_IDS = new Set([550, 576, 669, ITEM_ID.ミルク瓶]);
const DESSERT_ITEM_IDS = new Set([120, 121, 122, 123, 212, 213, 651]);

function canUseConsumableOnTarget(
  state: Readonly<GameState>,
  itemId: number,
  targetCharaNum: number,
): boolean {
  const item = MASTER_CONSUMABLES[itemId];
  const target = state.charas[targetCharaNum];
  if (targetCharaNum <= 0 || !item || !target || target.location !== state.master.location) return false;
  if (target.state.CFLAG[CFLAG_ID.睡眠] || target.state.CFLAG[CFLAG_ID.陪睡中] || target.state.CFLAG[CFLAG_ID.衰弱] || target.state.TCVAR[TCVAR_ID.泥酔]) return false;
  if (MASTER_ONLY_CONSUMABLE_IDS.has(itemId)) return false;
  if (itemId === 502) {
    return ((target.state.TALENT[TALENT_ID.性別] ?? 0) & 2) !== 0;
  }
  return true;
}

/** Apply an existing table entry with an NPC as its effective target slot. */
function applyWithTargetAlias(
  state: GameState,
  item: MasterConsumable,
  targetCharaNum: number,
  ownStock = false,
): { ok: boolean; text: string } {
  const target = state.charas[targetCharaNum];
  if (!target) return { ok: false, text: "没有找到可以使用道具的角色。" };
  const originalMaster = state.master;
  state.master = target;
  try {
    return item.apply(state, ownStock ? target : originalMaster);
  } finally {
    state.master = originalMaster;
  }
}

/**
 * Item 213 is authored as a shared dessert: with a focused target the
 * upstream command restores both the player and that target. Keep that one
 * special branch while the remaining items affect the selected target only.
 */
function applyConsumableEffect(
  state: GameState,
  item: MasterConsumable,
  targetCharaNum: number,
): { ok: boolean; text: string } {
  if (targetCharaNum <= 0) return item.apply(state);
  const masterResult = item.id === 213 ? item.apply(state) : undefined;
  const targetResult = applyWithTargetAlias(state, item, targetCharaNum);
  if (masterResult && !masterResult.ok) return masterResult;
  return targetResult;
}

/** Held COMF490 items whose deterministic effects are implemented. */
export function usableMasterConsumables(state: Readonly<GameState>): MasterConsumable[] {
  return Object.values(MASTER_CONSUMABLES)
    .filter((item) => itemCount(state, item.id) > 0)
    .sort((a, b) => a.id - b.id);
}

/** Items held by the player that the focused NPC may receive. */
export function usableTargetConsumables(
  state: Readonly<GameState>,
  targetCharaNum: number,
): MasterConsumable[] {
  return Object.values(MASTER_CONSUMABLES)
    .filter((item) => itemCount(state, item.id) > 0 && canUseConsumableOnTarget(state, item.id, targetCharaNum))
    .sort((a, b) => a.id - b.id);
}

/**
 * Authoritative COMF490 effect, shared by the command handler and SHOP [104].
 * Mutates the supplied cloned state. A successful use consumes one item and
 * advances five minutes, matching the upstream command's common tail.
 */
export function applyConsumable(state: GameState, itemId: number, targetCharaNum = 0): {
  ok: boolean;
  message: string;
  clockEvents: ReturnType<typeof advanceTimeTicks>;
} {
  const item = MASTER_CONSUMABLES[itemId];
  if (!item || itemCount(state, itemId) <= 0) {
    return { ok: false, message: SPECIAL_ITEM_USES[itemId] ? "请使用行动栏中的「使用道具」选择该物品的具体操作。" : "该道具尚未建模为可直接使用，或已经没有库存。", clockEvents: [] };
  }
  if (targetCharaNum > 0 && !canUseConsumableOnTarget(state, itemId, targetCharaNum)) {
    return { ok: false, message: "该道具不能对当前角色使用。", clockEvents: [] };
  }
  if (state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] && !RECOVERY_DRUG_IDS.has(itemId)) {
    return { ok: false, message: "当前只能使用恢复药品。", clockEvents: [] };
  }
  if (FOOD_ITEM_IDS.has(itemId) && !isHungryFor(state, targetCharaNum, false)) return { ok: false, message: "现在还不饿。", clockEvents: [] };
  if (DESSERT_ITEM_IDS.has(itemId) && !isHungryFor(state, targetCharaNum, true)) return { ok: false, message: "现在还不想吃零食。", clockEvents: [] };
  const applied = applyConsumableEffect(state, item, targetCharaNum);
  if (!applied.ok) {
    return { ok: false, message: applied.text, clockEvents: [] };
  }
  removeItem(state, itemId, 1);
  const clockEvents = spendItemUseTime(state);
  return { ok: true, message: applied.text, clockEvents };
}

function spendItemUseTime(state: GameState, extraMinutes = 0): ReturnType<typeof advanceTimeTicks> {
  if (state.flagStore[FLAG_ID.時間停止]) {
    setMasterBase(state, BASE_ID.TSP, Math.max(0, getMasterBase(state, BASE_ID.TSP) - 5));
    return [];
  }
  return advanceTimeTicks(state, 5 + extraMinutes);
}

/** Backward-compatible self-use entry point used by SHOP [104]. */
export function applyMasterConsumable(state: GameState, itemId: number): {
  ok: boolean;
  message: string;
  clockEvents: ReturnType<typeof advanceTimeTicks>;
} {
  return applyConsumable(state, itemId, 0);
}

function promptForItems(state: Readonly<GameState>, targetCharaNum = 0): PromptSpec | null {
  const items = targetCharaNum > 0
    ? usableTargetConsumables(state, targetCharaNum)
    : usableMasterConsumables(state);
  const options: PromptSpec["options"] = items
    .filter(item => !state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] || RECOVERY_DRUG_IDS.has(item.id))
    .map((item) => ({
      id: `use:${item.id}`,
      label: `${item.name} ×${itemCount(state, item.id)}`,
      detail: item.detail,
    }));
  if (targetCharaNum === 0) {
    for (const [rawId, item] of Object.entries(SPECIAL_ITEM_USES)) {
      const id = Number(rawId);
      if (itemCount(state, id) <= 0) continue;
      options.push({ id: `use:${id}`, label: `${item.name} ×${itemCount(state, id)}`,
        detail: id === ITEM_ID.毒气花园 ? gardenUseReason(state) ?? item.detail : item.detail,
        disabled: !specialItemAvailable(state, id) || Boolean(state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]) });
    }
  }
  const name = targetCharaNum > 0 ? state.charas[targetCharaNum]?.callName ?? "对方" : "自己";
  return options.length > 0 ? pickOne(`给${name}使用什么道具？`, options) : null;
}

function canUseOwnStock(state: Readonly<GameState>, actor: number) {
  const slot = state.charas[actor];
  return actor > 0 && actor !== state.master.charaNum && slot?.charaNum === actor
    && !state.flagStore[FLAG_ID.時間停止] && !slot.state.CFLAG[CFLAG_ID.诶嘿嘿]
    && !slot.state.CFLAG[CFLAG_ID.睡眠] && !slot.state.CFLAG[CFLAG_ID.陪睡中]
    && !slot.state.CFLAG[CFLAG_ID.衰弱] && !slot.state.TCVAR[TCVAR_ID.泥酔];
}

export function canHandleNpcItems(state: Readonly<GameState>, actor: number) {
  return canUseOwnStock(state, actor) && state.charas[actor]?.location === state.master.location
    && !state.master.state.CFLAG[CFLAG_ID.诶嘿嘿];
}

export function npcPossessions(state: Readonly<GameState>, actor: number) {
  return Object.keys(state.npcItems?.[actor] ?? {}).flatMap(key => {
    const id = Number(key), count = npcItemCount(state, actor, id);
    if (count && id === ITEM_ID.鬼殺し) {
      const reason = !canDrink(state, actor) ? "现在不适合饮酒。" : undefined;
      return [{ id, name: alcoholName(id), count, reason, detail: reason ?? "喝下自己带的酒，酒气会上升。" }];
    }
    const item = isNpcConsumable(id) ? MASTER_CONSUMABLES[id] : undefined;
    const name = item?.name ?? npcMaterialName(id);
    if (!count || !name) return [];
    const reason = !item ? "采集素材，不能直接使用。" :
      FOOD_ITEM_IDS.has(id) && !isHungryFor(state, actor, false) ? "现在还不饿。" :
      DESSERT_ITEM_IDS.has(id) && !isHungryFor(state, actor, true) ? "现在还不想吃零食。" : undefined;
    return [{ id, name, count, reason, detail: reason ?? item!.detail }];
  });
}

/** Player requests and voluntary actions share the same stock and effects.
 * The caller owns elapsed time. No player drug skill or stock is borrowed. */
export function consumeNpcItem(state: GameState, actor: number, id: number): string | null {
  return canHandleNpcItems(state, actor) ? useHeldConsumable(state, actor, id) : null;
}

/** NPC command 490 uses only the actor's own eligible stock and the actual player's condition. */
export function canUseNpcItemOnPlayer(state: Readonly<GameState>, actor: number, id: number): boolean {
  return canHandleNpcItems(state, actor) && npcItemCount(state, actor, id) > 0
    && isNpcConsumable(id) && !!MASTER_CONSUMABLES[id]
    && (!FOOD_ITEM_IDS.has(id) || isHungryFor(state, 0, false))
    && (!DESSERT_ITEM_IDS.has(id) || isHungryFor(state, 0, true));
}

export function useNpcItemOnPlayer(state: GameState, actor: number, id: number): string | null {
  if (!canUseNpcItemOnPlayer(state, actor, id)) return null;
  const applied = applyConsumableEffect(state, MASTER_CONSUMABLES[id]!, 0);
  if (!applied.ok || !spendNpcItem(state, actor, id)) return null;
  return applied.text;
}

/** A completed daytime break may use one suitable snack. Never auto-dose
 * medicine, take from the player, or consume a second portion on an interrupt. */
export function eatDuringNpcBreak(state: GameState, actor: number): string | null {
  if (!state.npcItems?.[actor] || !canUseOwnStock(state, actor)) return null;
  const { BASE, MAXBASE } = state.charas[actor]!.state;
  const low = (id: number) => (BASE[id] ?? 0) * 2 < (MAXBASE[id] ?? 0);
  const body = low(BASE_ID.体力), will = low(BASE_ID.気力);
  if (!body && !will) return null;
  const snack = npcPossessions(state, actor).find(({ id, reason }) =>
    !reason && isNpcConsumable(id) && !RECOVERY_DRUG_IDS.has(id)
      && (body && [120, 212, 550, 576, 628, 669].includes(id) || will && id !== 212));
  return snack ? useHeldConsumable(state, actor, snack.id) : null;
}

function useHeldConsumable(state: GameState, actor: number, id: number): string | null {
  const held = npcPossessions(state, actor).find(entry => entry.id === id);
  if (!held || held.reason) return null;
  const slot = state.charas[actor]!;
  const stats = slot.state.BASE;
  if (id === ITEM_ID.鬼殺し) {
    const before = stats[BASE_ID.酒気] ?? 0;
    drunken(state, actor, id, createRng(state.time.tickValue * 1009 + actor * 97 + before));
    syncDrunkenness(state, actor);
    spendNpcItem(state, actor, id);
    return `${slot.callName ?? "对方"}喝了随身的${held.name}。酒气+${(stats[BASE_ID.酒気] ?? 0) - before}`;
  }
  const body = stats[BASE_ID.体力] ?? 0, will = stats[BASE_ID.気力] ?? 0;
  if (!applyWithTargetAlias(state, MASTER_CONSUMABLES[id]!, actor, true).ok) return null;
  spendNpcItem(state, actor, id);
  const changes = [ ["体力", (stats[BASE_ID.体力] ?? 0) - body], ["气力", (stats[BASE_ID.気力] ?? 0) - will] ] as const;
  const receipt = changes.filter(([, delta]) => delta > 0).map(([stat, delta]) => stat + "+" + delta);
  return `${slot.callName ?? "对方"}使用了随身的${held.name}。${receipt.join(" · ")}`;
}

function pocketPrompt(state: Readonly<GameState>, actor: number, give: boolean): PromptSpec | null {
  if (!canHandleNpcItems(state, actor)) return null;
  const name = state.charas[actor]!.callName ?? "对方";
  const options = give ? NPC_CONSUMABLE_IDS.filter(id => itemCount(state, id) > 0).map(id => ({
    id: `give:${id}`, label: `${MASTER_CONSUMABLES[id]!.name} ×${itemCount(state, id)}`,
    disabled: npcItemCount(state, actor, id) >= 999, detail: `交出一份，${name}已有 ${npcItemCount(state, actor, id)} 份。`,
  })) : npcPossessions(state, actor).map(entry => ({
    id: `pocket:${entry.id}`, label: `${entry.name} ×${entry.count}`, detail: entry.detail, disabled: !!entry.reason,
  }));
  return options.length ? pickOne(give ? `交给${name}哪件道具留着用？` : `${name}的随身物品 · 请对方使用一份`, options) : null;
}

function recipientPrompt(ctx: CommandContext): PromptSpec | null {
  const self = promptForItems(ctx.state);
  if (ctx.target <= 0) return self;
  const other = promptForItems(ctx.state, ctx.target);
  const give = pocketPrompt(ctx.state, ctx.target, true);
  const pocket = pocketPrompt(ctx.state, ctx.target, false);
  if (!self && !other && !give && !pocket) return null;
  const name = ctx.state.charas[ctx.target]?.callName ?? "对方";
  return pickOne("给谁使用或交付道具？", [
    { id: "self", label: "给自己使用", disabled: !self },
    { id: "target", label: `给${name}使用`, disabled: !other,
      ...(!other ? { detail: "当前没有能给对方使用的道具。" } : {}) },
    ...(give ? [{ id: "give", label: `交给${name}收下`, detail: "放入对方的随身物品，暂不使用。" }] : []),
    ...(pocket ? [{ id: "pocket", label: `${name}的随身物品`, detail: "查看物品，也可以请对方使用。" }] : []),
  ]);
}

function itemSelections(ctx: CommandContext): readonly (number | string)[] {
  return ctx.promptAnswer?.kind === "pick_sequence" ? ctx.promptAnswer.values : ctx.promptAnswer?.kind === "pick_one" ? [ctx.promptAnswer.value] : [];
}

function pickedItem(ctx: CommandContext): { id: number; target: number; remaining: readonly (number | string)[] } | null {
  const state = ctx.state;
  const values = itemSelections(ctx);
  const self = values[0] === "self";
  const target = self ? 0 : ctx.target;
  const explicit = self || values[0] === "target";
  if (explicit && ctx.target <= 0) return null;
  const value = values[explicit ? 1 : 0];
  const spec = promptForItems(state, target);
  if (typeof value !== "string" || !value.startsWith("use:") || !spec || !findOption(spec, value)) return null;
  const id = Number(value.slice(4));
  return { id, target, remaining: values.slice(explicit ? 2 : 1) };
}

function stagedItemPrompt(ctx: CommandContext): PromptSpec | null {
  const values = itemSelections(ctx);
  if (!values.length) return recipientPrompt(ctx);
  if (values.length === 1 && (values[0] === "give" || values[0] === "pocket"))
    return pocketPrompt(ctx.state, ctx.target, values[0] === "give");
  if (values.length === 1 && values[0] === "target" && ctx.target > 0) return promptForItems(ctx.state, ctx.target);
  if (values.length === 1 && values[0] === "self" && ctx.target > 0) return promptForItems(ctx.state);
  const picked = pickedItem(ctx);
  return picked && SPECIAL_ITEM_USES[picked.id] ? specialItemPrompt(ctx.state, picked.id, picked.remaining) : null;
}

export const itemUse490HandlerEntry: HandlerEntry = {
  commandNo: 490,
  stagedPrompt: true,
  // COM_ABLE490 only reaches the menu; individual item branches own their gates.
  execCheck: () => ({ ok: true }),
  prompt: stagedItemPrompt,
  handler: (ctx) => {
    const next = cloneGameState(ctx.state);
    const values = itemSelections(ctx);
    if (values[0] === "give" || values[0] === "pocket") {
      const give = values[0] === "give";
      const spec = pocketPrompt(next, ctx.target, give);
      const option = spec && values.length === 2 && findOption(spec, values[1]!);
      const id = option ? Number(String(option.id).split(":")[1]) : 0;
      const text = !option ? null : !give ? consumeNpcItem(next, ctx.target, id) :
        transferNpcItem(next, ctx.target, id, true)
          ? `${next.charas[ctx.target]!.callName ?? "对方"}收下了${MASTER_CONSUMABLES[id]!.name} ×1，放进了随身物品。` : null;
      if (!text) return { state: next, outcome: "noop", events: [
        { kind: "NARRATION", timestamp: ctx.now(), text: "当前无法交付或使用这件物品。" },
      ] };
      // Upstream COM490 lines assume the player administered the item.
      // These new exchanges have no authored route of their own.
      return { state: next, outcome: "ok", kojoHandled: true,
        commandKojoResolution: { status: "not-authored", lines: [], effects: [], diagnostics: [],
          unsupportedPredicates: [], unsupportedEffects: [] },
        events: [...spendItemUseTime(next).map(e => ({ ...e, timestamp: ctx.now() })),
          { kind: "NARRATION", timestamp: ctx.now(), text, surface: "item-use",
            npcItemAction: give ? "receive" : "consume", tone: "plain" }] };
    }
    const picked = pickedItem(ctx);
    if (!picked || (!SPECIAL_ITEM_USES[picked.id] && picked.remaining.length > 0)) {
      return {
        state: next,
        events: [{ kind: "NARRATION" as const, timestamp: ctx.now(), text: "没有选择可直接使用的道具。" }],
        outcome: "noop" as const,
      };
    }
    const { id: itemId, target: targetCharaNum, remaining } = picked;
    const special = SPECIAL_ITEM_USES[itemId];
    const item = special ?? MASTER_CONSUMABLES[itemId]!;
    let applied: ReturnType<typeof applyConsumable>;
    if (special) {
      const result = settleSpecialItem(next, ctx, itemId, remaining);
      if (result.ok) removeItem(next, itemId, 1);
      applied = { ok: result.ok, message: result.text, clockEvents: result.ok ? spendItemUseTime(next, result.extraMinutes) : [] };
    } else applied = applyConsumable(next, itemId, targetCharaNum);
    if (applied.ok) {
      // COMF490 アイテム.ERB:106-107 — `TFLAG:193 = 使用道具`（used item id）
      // and `TFLAG:194 = 対象 == MASTER ? MASTER # 1`（self use → 0, NPC use
      // → 1）. Written on the result state so `withCommandKojo`'s
      // collectCommandKojo evaluates the authored COM490 routes (22 characters
      // ship them) against the same transient flags the upstream kojo reads.
      setTflag(next, TFLAG_ID.SELECTCOM的分岐, itemId);
      setTflag(next, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐, targetCharaNum === 0 ? 0 : 1);
    }
    const events: ObservationEvent[] = [
      ...applied.clockEvents.map((event) => ({ ...event, timestamp: ctx.now() })),
    ];
    if (applied.ok && targetCharaNum > 0) {
      const receiver = next.charas[targetCharaNum];
      events.push({
        kind: "NARRATION" as const,
        timestamp: ctx.now(),
        text: `给${receiver?.callName ?? `角色#${targetCharaNum}`}使用了${item.name}。`,
        surface: "item-use" as const,
        tone: "plain" as const,
      });
    }
    events.push({
      kind: "NARRATION" as const,
      timestamp: ctx.now(),
      text: applied.message,
      ...(applied.ok ? { surface: "item-use" as const, tone: "plain" as const } : {}),
    });
    if (applied.ok) {
      // Same convention as 採集 (@MESSAGE_COM445 prints the item's 地文
      // introduction): the upstream `"??????"` no-explanation fallback is
      // omitted rather than printed.
      const explanation = itemExplanation(next, itemId);
      if (explanation !== null) {
        events.push({
          kind: "NARRATION" as const,
          timestamp: ctx.now(),
          text: `${item.name}：${explanation}`,
          surface: "item-use" as const,
          tone: "plain" as const,
        });
      }
    }
    return {
      state: next,
      events,
      outcome: applied.ok ? "ok" as const : "noop" as const,
      ...(applied.ok && itemId === ITEM_ID.結婚指輪 ? { kojoHandled: true } : {}),
    };
  },
};
