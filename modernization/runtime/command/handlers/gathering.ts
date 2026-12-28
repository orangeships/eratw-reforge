/**
 * COM445 — location-specific gathering with the active QoL weighted draw,
 * seasonal availability, daily fortune, companion contributions and settlement.
 * The selected material is granted before the one authoritative time/cost
 * settlement. Treasure chests, interactive rerolls and magic DLC are separate
 * upstream paths which are still deferred.
 */

import type { CharaSlot, GameState } from "../../state/game-state.js";
import type { ObservationEvent } from "../../../schemas/types.js";
import type { HandlerEntry, CommandContext } from "../types.js";
import { cloneGameState } from "../../state/game-state.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  FLAG_ID,
  SOURCE_ID,
  TCVAR_ID,
  advanceTimeTicks,
  getMasterBase,
  setMasterBase,
} from "../../state/settlement.js";
import { addItem, hasItem, itemCount, ITEM_ID } from "../../state/items.js";
import { itemExplanation } from "../../state/item-explanation.js";
import { gatherFirstFind, gatheringPower, gatheringSpot, gatheringDifficulty, gatheringItemInSeason, gatheringItemsForSpot, gatheringLandBenefit } from "../../state/gathering.js";
import { setTflag, TFLAG_ID } from "../../state/tflag.js";
import { applySourceCheck } from "../source-check.js";

// ---------------------------------------------------------------------------
// execCheck — `@COM_ABLE445` core (ERB 317-344)
// ---------------------------------------------------------------------------

function checkGatheringEligible(
  ctx: CommandContext,
): { ok: true } | { ok: false; reason: { kind: "precondition"; message: string } } {
  const master = ctx.state.master;
  const spot = gatheringSpot(master.location);
  if (spot === 0) {
    return { ok: false, reason: { kind: "precondition", message: "这里不是可以采集的地方。" } };
  }
  const datePartner = ctx.state.flagStore[FLAG_ID.デート相手] ?? 0;
  if (datePartner > 0 && ctx.target !== datePartner) {
    return { ok: false, reason: { kind: "precondition", message: "约会中只能和约会对象一起采集。" } };
  }
  if ((ctx.state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0 && getMasterBase(ctx.state, BASE_ID.TSP) < 120) {
    return { ok: false, reason: { kind: "precondition", message: "时间停止力不足。" } };
  }
  const owner = spot === 4 ? 68 : spot === 13 ? 34 : spot === 68 ? 142 : undefined;
  if (owner !== undefined && (ctx.state.flagStore[FLAG_ID.催眠強度] ?? 0) <= 50) {
    const slot = ctx.state.charas[owner];
    if ((slot?.state.ABL[ABL_ID.親密] ?? 0) < 5 && !(slot?.state.CFLAG[CFLAG_ID.弾幕勝負勝利] ?? 0)) {
      return { ok: false, reason: { kind: "precondition", message: "擅自在这里采集可能会惹上麻烦。" } };
    }
  }
  // ERB 332: not sleeping.
  if ((master.state.CFLAG[CFLAG_ID.睡眠] ?? 0) !== 0) {
    return { ok: false, reason: { kind: "precondition", message: "睡眠中无法采集。" } };
  }
  // ERB 334: not in 诶嘿嘿.
  if ((master.state.CFLAG[CFLAG_ID.诶嘿嘿] ?? 0) !== 0) {
    return { ok: false, reason: { kind: "precondition", message: "现在不是采集的时候。" } };
  }
  // ERB 337: 気力 >= 650 && 体力 >= 680.
  if ((getMasterBase(ctx.state, BASE_ID.気力) ?? 0) < 650) {
    return { ok: false, reason: { kind: "precondition", message: "気力不足，无法采集。" } };
  }
  if ((getMasterBase(ctx.state, BASE_ID.体力) ?? 0) < 680) {
    return { ok: false, reason: { kind: "precondition", message: "体力不足，无法采集。" } };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// handler — `@COM445` core (solo, base algorithm, non-time-stop)
// ---------------------------------------------------------------------------

/** @COM445 CHARA selection, using the live target and its activity. */
function gatheringAssistant(state: GameState, target: number): CharaSlot | undefined {
  if ((state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0 || target <= 0) return undefined;
  const slot = state.charas[target];
  if (!slot || slot.location !== state.master.location) return undefined;
  if ((state.flagStore[FLAG_ID.デート相手] ?? 0) === target) return slot;
  const cf = slot.state.CFLAG;
  if ((slot.state.ABL[ABL_ID.親密] ?? 0) < 5 || cf[CFLAG_ID.睡眠] || cf[CFLAG_ID.陪睡中] ||
      cf[CFLAG_ID.衰弱] || slot.state.TCVAR[TCVAR_ID.泥酔] || cf[CFLAG_ID.行动] === 5) return undefined;
  return slot;
}

function companionGatherSources(assistant: CharaSlot, itemId: number, price: number, dating: boolean): Record<number, number> {
  const obedient = assistant.state.ABL[ABL_ID.従順] ?? 0;
  const intimacy = assistant.state.ABL[ABL_ID.親密] ?? 0;
  const rank = obedient <= 1 ? 0 : obedient <= 3 ? 1 : obedient <= 5 ? 2 : obedient <= 8 ? 3 : obedient <= 11 ? 4 : 5;
  const pleasure = 300 + [0, 200, 500, 750, 1000, 1600][rank]! + [40, 40, 40, 60, 60, 30][rank]! * obedient;
  const affection = dating ? 0 : 50 + [0, 50, 200, 300, 600, 1000][rank]! + [20, 30, 30, 40, 40, 20][rank]! * intimacy;
  const tier = !itemId ? -1 : price < 500 ? 0 : price < 1000 ? 1 : price < 3000 ? 2 : price < 6000 ? 3 : price < 10000 ? 4 : price < 15000 ? 5 : 6;
  const common = tier < 0 ? .5 : [1, 1.1, 1.25, 1.5, 1.75, 2, 2.25][tier]!;
  const conquest = tier < 0 ? .5 : [1, 1.1, 1.15, 1.25, 1.5, 1.75, 2][tier]!;
  let reaction = 1;
  let passiveReaction = 1;
  if (itemId === ITEM_ID.青蛙) {
    if (assistant.charaNum === 14) reaction = passiveReaction = 2;
    else if (assistant.charaNum === 33) reaction = passiveReaction = .5;
    else reaction = 1.25;
  }
  return {
    [SOURCE_ID.歓楽]: Math.trunc(pleasure * common * reaction),
    [SOURCE_ID.情愛]: affection,
    [SOURCE_ID.受動]: Math.trunc((200 + 100 * obedient) * common * passiveReaction),
    [SOURCE_ID.征服]: Math.trunc((200 + 100 * (assistant.state.ABL[ABL_ID.施虐属性] ?? 0)) * conquest * passiveReaction),
    [SOURCE_ID.達成]: itemId === ITEM_ID.青蛙 ? 110 : tier < 0 ? 0 : [80, 115, 125, 150, 200, 300, 350][tier]!,
  };
}

export const gatheringHandlerEntry: HandlerEntry = {
  commandNo: 445,
  execCheck: (ctx) => {
    const r = checkGatheringEligible(ctx);
    return r.ok ? { ok: true } : { ok: false, reason: r.reason };
  },
  handler: (ctx) => {
    const next: GameState = cloneGameState(ctx.state);

    // ERB 80 / 99: 採集位置 = GATHERING_SPOT(現在位置). execCheck guaranteed
    // a non-zero spot from the generated gathering location catalog.
    const spot = gatheringSpot(next.master.location);
    // Defensive — execCheck should have blocked this, but stay correct if
    // the handler is ever called directly.
    if (spot === 0) {
      return {
        state: next,
        events: [
          { kind: "NARRATION" as const, timestamp: ctx.now(), text: "这里不是可以采集的地方。" },
        ],
        outcome: "noop" as const,
      };
    }

    const assistant = gatheringAssistant(next, ctx.target);
    const power = gatheringPower(next, next.master, assistant) + gatheringLandBenefit(next);
    const { id: foundId, qty: foundQty, name: foundName } = gatherFirstFind(next, ctx.rng, next.master, assistant);

    // ERB 134-138: grant via GET_ITEM (999 hold cap, addItem). Capture the
    // before/after counts so the result card can print the upstream
    // `（旧→新）` delta (`@MESSAGE_COM445`, EVENT_MESSAGE_COM400.ERB:1170).
    const heldBefore = foundId !== 0 ? itemCount(next, foundId) : 0;
    if (foundId !== 0) {
      addItem(next, foundId, foundQty);
    }
    const heldAfter = foundId !== 0 ? itemCount(next, foundId) : 0;

    // ERB 188: 時間経過 (non-treasure-chest, non-time-stop) → TIME += 60.
    const battle = next.master.state.ABL[ABL_ID.战斗能力] ?? 0;
    const stopped = (next.flagStore[FLAG_ID.時間停止] ?? 0) !== 0;
    if (stopped) {
      setMasterBase(next, BASE_ID.TSP, Math.max(0, getMasterBase(next, BASE_ID.TSP) - (spot === 68 ? 290 : 120)));
    } else {
      advanceTimeTicks(next, 60);
      const staminaCost = spot === 68 ? 320 - battle * 10 : 180 - battle * 15;
      setMasterBase(next, BASE_ID.体力, getMasterBase(next, BASE_ID.体力) - staminaCost);
      setMasterBase(next, BASE_ID.気力, getMasterBase(next, BASE_ID.気力) - (spot === 68 ? 280 : 150));
    }

    // ERB 142-152: EXP grants (solo — participant branches deferred).
    //   EXP:採集経験 += 1 (always); += 2 extra when nothing found.
    next.master.state.EXP[EXP_ID.採集経験] =
      (next.master.state.EXP[EXP_ID.採集経験] ?? 0) + 1 + (foundId === 0 ? 2 : 0) + (hasItem(next, 108) && ctx.rng.int(2) === 0 ? 1 : 0);
    if (assistant) assistant.state.EXP[EXP_ID.採集経験] = (assistant.state.EXP[EXP_ID.採集経験] ?? 0) + 1;
    // ERB 151-152: ABL:教養 <= 2 → EXP:学習経験 += 1.
    if ((next.master.state.ABL[ABL_ID.教養] ?? 0) <= 2) {
      next.master.state.EXP[EXP_ID.学習経験] =
        (next.master.state.EXP[EXP_ID.学習経験] ?? 0) + 1;
    }

    // Result presentation — `@MESSAGE_COM445`
    // (EVENT_MESSAGE_COM400.ERB:1155-1176). Upstream prints, in order:
    //   1. `%ITEMNAME_TR%共{TFLAG:194}个找到了！（旧→新）` in green (0x00FF00),
    //   2. `DRAWLINE`,
    //   3. `CALL ITEM_DESCRIPTION(TFLAG:193)` — the item's 说明文 地文.
    // The count-delta and the 说明文 become separate NARRATION lines so the
    // interaction box reveals them one click apart (the DRAWLINE beat), and
    // the find line carries `surface: "gather"` so the UI can color it the way
    // SETCOLOR 0x00FF00 does upstream. `共…个` uses 只 for 青蛙 (706), matching
    // the upstream `GROUPMATCH(TFLAG:193, 706)? 只# 个` inline ternary.
    const events: ObservationEvent[] = [];
    if (spot === 68 && !stopped) events.push({ kind: "NARRATION", timestamp: ctx.now(), text: "矿坑内空气稀薄，令人感到非常疲惫。" });
    setTflag(next, TFLAG_ID.SELECTCOM的分岐, foundId);
    setTflag(next, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐, heldAfter - heldBefore);
    if (foundId !== 0) {
      const unit = foundId === ITEM_ID.青蛙 ? "只" : "个";
      events.push({
        kind: "NARRATION" as const,
        timestamp: ctx.now(),
        text: `${foundName}共 ${heldAfter - heldBefore} ${unit}找到了！（${heldBefore}→${heldAfter}）`,
        surface: "gather" as const,
        tone: "auspicious" as const,
      });
      // Upstream's `"??????"` no-explanation fallback is omitted rather than
      // printed — a result card reading "薬草:??????" is worse than no line.
      const explanation = itemExplanation(next, foundId);
      if (explanation !== null) {
        events.push({
          kind: "NARRATION" as const,
          timestamp: ctx.now(),
          text: `${foundName}：${explanation}`,
          surface: "gather" as const,
          tone: "plain" as const,
        });
      }
    } else {
      // ERB 1159: `什么都没有找到……`. The trailing hints are a modern
      // addition — upstream leaves the player to work out that 採集Lv/教養
      // gate the spot's cheapest material (SQRT(10+1000) = 31). 採集経験 rises
      // on a miss either way (ERB 143-144: +1 then +2 more), so the EXP line
      // is printed in both arms.
      events.push({
        kind: "NARRATION" as const,
        timestamp: ctx.now(),
        text:
          gatheringItemsForSpot(spot).some((item) => gatheringItemInSeason(next, spot, item.id) && itemCount(next, item.id) < 999 && power < gatheringDifficulty(next, item))
            ? "什么都没有找到……\n采集能力还不足，不过采集经验增加了。"
            : "什么都没有找到……\n采集经验增加了。",
        surface: "gather" as const,
        tone: "plain" as const,
      });
    }
    if (assistant) {
      const price = gatheringItemsForSpot(spot).find((item) => item.id === foundId)?.price ?? 0;
      const dating = (next.flagStore[FLAG_ID.デート相手] ?? 0) === assistant.charaNum;
      events.push(...applySourceCheck(next, assistant.charaNum, companionGatherSources(assistant, foundId, price, dating), 0).events);
    }
    return {
      state: next,
      events,
      outcome: "ok" as const,
    };
  },
};
