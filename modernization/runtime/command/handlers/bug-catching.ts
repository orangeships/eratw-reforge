/**
 * COMF449 虫捕り — bug-catching command handler (V1).
 *
 * V1 scope: core mechanics — partner selection, power/luck calculation,
 * bug drawing, item conversion, SOURCE/EXP rewards, TIME cost.
 *
 * TODO (V2 残件):
 * - Bug cage storage (MUSHI_CAGE → 留给 483/497)
 * - Bug collection book (MUSHI_COLLECT)
 * - G-type / X-type mutations
 * - Rank system for bug stats
 * - Full 100+ bug data table (currently ~20 representative bugs)
 * - MUSHI_PALAM battle stats (HP/ATK/SPD/SKL)
 * - 昆虫诱捕装置 mode
 */
import type { ObservationEvent } from "../../../schemas/types.js";
import type { CommandContext, FailReason, HandlerEntry } from "../types.js";
import { itemCount, removeItem } from "../../state/items.js";
import { cloneGameState, type CharaSlot, type GameState } from "../../state/game-state.js";
import {
  drawBug,
  bugBaitForItem,
  netWindow,
  type NetCast,
  planNpcNetCast,
  NET_SPOTS,
  calcBugPower,
  mushitoriSpot,
  isBugSeason,
  storeCaughtBug,
  BUG_BAIT_CATALOG,
  collectBugTrap,
  discardBugTrap,
  placeBugTrap,
} from "../../state/bug-catching.js";
import { pickOne, requirePickOne, type PromptSpec } from "../prompt.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  FLAG_ID,
  SOURCE_ID,
  TALENT_ID,
  advanceTimeTicks,
} from "../../state/settlement.js";
import { applySourceCheck } from "../source-check.js";
import { payBaseCosts } from "../source-downbase.js";
import { huntingSpot, currentHuntingTrap } from "../../state/hunting.js";
import { huntingEligibility, huntingPrompt, settleHunting } from "./hunting.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type CheckResult = { ok: true } | { ok: false; reason: FailReason };

function block(message: string): CheckResult {
  return { ok: false, reason: { kind: "precondition", message } };
}

function callName(ctx: CommandContext, charaNum: number): string {
  if (charaNum === 0) return ctx.state.master.callName ?? "主人公";
  return ctx.state.charas[charaNum]?.callName ?? `角色${charaNum}`;
}

function reasonMessage(reason: FailReason): string {
  if ("message" in reason) return reason.message;
  return `命令 ${reason.commandNo} 不存在。`;
}

// ---------------------------------------------------------------------------
// execCheck
// ---------------------------------------------------------------------------

function eligible(ctx: CommandContext): CheckResult {
  const master = ctx.state.master;

  // 时间停止中
  if ((ctx.state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0) {
    return block("时间停止中无法捕虫。");
  }
  // 昆虫採集套装がない
  if (!ctx.state.items || (ctx.state.items[25] ?? 0) === 0) {
    return block("需要昆虫採集套装才能捕虫。");
  }
  // 冬の間はおやすみ
  if (!isBugSeason(ctx.state.time.season ?? 1)) {
    return block("冬天没有虫子可抓。");
  }
  // 捕虫できる場所である
  if (!mushitoriSpot(master.location)) {
    return block("这里无法捕虫。");
  }
  // 约会中は约会的对象とだけ
  if ((ctx.state.flagStore[FLAG_ID.デート相手] ?? 0) !== 0) {
    const datePartner = ctx.state.flagStore[FLAG_ID.デート相手]!;
    if (!ctx.target || ctx.target !== datePartner) {
      return block("约会中只能和约会对象一起捕虫。");
    }
  }
  // 陪睡中
  if ((master.state.CFLAG[CFLAG_ID.陪睡中] ?? 0) !== 0) {
    return block("陪睡中无法捕虫。");
  }
  // 诶嘿嘿中
  if ((master.state.CFLAG[CFLAG_ID.诶嘿嘿] ?? 0) !== 0) {
    return block("当前状态下无法捕虫。");
  }
  // 睡眠中
  if ((master.state.CFLAG[CFLAG_ID.睡眠] ?? 0) !== 0) {
    return block("睡眠中无法捕虫。");
  }
  // 体力・気力不足
  if ((master.state.BASE[BASE_ID.気力] ?? 0) < 800 ||
      (master.state.BASE[BASE_ID.体力] ?? 0) < 800) {
    return block(`${callName(ctx, 0)}的体力或气力不足。`);
  }

  return { ok: true };
}

// ---------------------------------------------------------------------------
// Partner selection
// ---------------------------------------------------------------------------

function selectPartner(ctx: CommandContext): number {
  const datePartner = ctx.state.flagStore[FLAG_ID.デート相手] ?? 0;
  if (datePartner !== 0) {
    if ((ctx.state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0) {
      if (ctx.target && (ctx.state.charas[ctx.target]?.state.CFLAG[CFLAG_ID.時間停止行動] ?? 0) === 1) {
        return ctx.target;
      }
      return 0;
    }
    return datePartner;
  }

  if (ctx.target && ctx.target > 0) {
    const t = ctx.state.charas[ctx.target];
    if (t) {
      const intimacy = t.state.ABL[ABL_ID.親密] ?? 0;
      const gatheringLv = t.state.TALENT[TALENT_ID.採集Lv] ?? 0;
      const isAwake = (t.state.CFLAG[CFLAG_ID.睡眠] ?? 0) === 0;
      const notWorking = (t.state.CFLAG[CFLAG_ID.行动] ?? 0) !== 5;
      if (intimacy >= 5 - gatheringLv && isAwake && notWorking) {
        return ctx.target;
      }
    }
  }

  return 0;
}

// ---------------------------------------------------------------------------
// SOURCE calculation
// ---------------------------------------------------------------------------

/**
 * Build source record for bug-catching partner reward.
 * Returns a record suitable for `applySourceCheck()`.
 */
function buildBugSource(
  state: ReturnType<typeof cloneGameState>,
  charaNum: number,
  caught: boolean,
): Record<number, number> {
  const c = state.charas[charaNum]!;
  const obedience = c.state.ABL[ABL_ID.従順] ?? 0;
  const intimacy = c.state.ABL[ABL_ID.親密] ?? 0;
  const sadism = c.state.ABL[ABL_ID.施虐属性] ?? 0;

  let pleasure = 400;
  let affection = 50;

  if (obedience <= 1) {
    pleasure += obedience * 40;
    affection += intimacy * 20;
  } else if (obedience <= 3) {
    pleasure += 200 + obedience * 40;
    affection += 50 + intimacy * 30;
  } else if (obedience <= 5) {
    pleasure += 500 + obedience * 40;
    affection += 200 + intimacy * 30;
  } else if (obedience <= 8) {
    pleasure += 750 + obedience * 60;
    affection += 300 + intimacy * 40;
  } else if (obedience <= 11) {
    pleasure += 1000 + obedience * 60;
    affection += 600 + intimacy * 40;
  } else {
    pleasure += 1600 + obedience * 30;
    affection += 1000 + intimacy * 20;
  }

  let passive = 200 + 100 * obedience;
  let conquer = 200 + 100 * sadism;

  if (!caught) {
    pleasure = Math.floor(pleasure * 0.5);
    passive = Math.floor(passive * 0.5);
    conquer = Math.floor(conquer * 0.5);
  }

  // Emuera applies TIMES ×2 to these (time efficiency parity with fishing)
  const source: Record<number, number> = {};
  source[SOURCE_ID.歓楽] = pleasure * 2;
  source[SOURCE_ID.受動] = passive * 2;
  source[SOURCE_ID.征服] = conquer * 2;
  source[SOURCE_ID.情愛] = affection * 2;

  return source;
}

function scaledSource(source: Record<number, number>, factor: number, resentment = 0): Record<number, number> {
  const scaled = Object.fromEntries(Object.entries(source).map(([id, value]) => [Number(id), Math.floor(value * factor)]));
  if (resentment > 0) scaled[SOURCE_ID.反感] = resentment;
  return scaled;
}

type PartnerCatchChoice = "praise" | "seize" | "request";

function catchOptions(partner: string, species: string): PromptSpec {
  return pickOne(`${partner}捕获了${species}！`, [
    { id: "praise", label: "这相当不错嘛" },
    { id: "seize", label: "即使杀了你也要抢走" },
    { id: "request", label: "请让给我，拜托了！" },
  ]);
}

function validCast({ state, netCast: cast }: CommandContext): boolean {
  return cast === undefined || (!!cast && [0, 1, 2].includes(cast.spot)
    && Number.isSafeInteger(cast.elapsedMs) && cast.elapsedMs >= 0
    && (cast.baitItemId === undefined || (!!bugBaitForItem(cast.baitItemId) && itemCount(state, cast.baitItemId) >= 1)));
}

// The store gives the picker its own RNG at the command seed. Settlement
// replays these same draws, including the timed net, before spending anything.
function drawCatch(ctx: CommandContext, partner: CharaSlot | undefined) {
  const { master } = ctx.state;
  const luckM = Math.max(10, Math.min(1000, (master.state.CFLAG[CFLAG_ID.今日の運勢] ?? 500) + 1));
  const power = calcBugPower(luckM, master.state.TALENT[TALENT_ID.採集Lv] ?? 0);
  const draw = resolveCatch(ctx.state, power, ctx.rng.next, ctx.netCast);
  if (draw || !partner) return { bugResult: draw, caughtByPartner: false, catcherPower: power, luckM };
  const npc = rollNpcCatch(ctx.state, partner, ctx.rng.next);
  return { bugResult: npc.draw, caughtByPartner: !!npc.draw, catcherPower: npc.power, luckM };
}

function partnerCatchPrompt(ctx: CommandContext): PromptSpec | null {
  const id = selectPartner(ctx);
  if (!id || !ctx.state.charas[id] || !eligible(ctx).ok || !validCast(ctx)) return null;
  const { bugResult, caughtByPartner } = drawCatch(ctx, ctx.state.charas[id]);
  return caughtByPartner && bugResult ? catchOptions(callName(ctx, id), bugResult.bug.name) : null;
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

/** Timed and quick catches share the same draw, for either participant. */
function resolveCatch(state: Readonly<GameState>, power: number, random: () => number, cast?: NetCast) {
  const hit = cast ? netWindow(cast).hit : Math.floor(random() * power) >= 2;
  return hit ? drawBug(state.master.location, power, state.time.season ?? 1,
    state.time.hourOfDay, random, state.time.date ?? 1, cast?.spot) : null;
}

export function rollNpcCatch(state: Readonly<GameState>, slot: CharaSlot, random: () => number, mode: "quick" | "active" = "quick") {
  const luck = Math.max(10, (slot.state.CFLAG[CFLAG_ID.今日の運勢] ?? 500) + 1);
  const power = calcBugPower(luck, slot.state.TALENT[TALENT_ID.採集Lv] ?? 0);
  const cast = mode === "active" ? planNpcNetCast(slot.location, power, random) : undefined;
  return { power, luck, cast, draw: resolveCatch(state, power, random, cast) };
}

const catchingCost = { [BASE_ID.体力]: 150, [BASE_ID.気力]: 200 } as const;

export function settleNpcCatchCost(slot: CharaSlot) {
  const { EXP } = slot.state;
  EXP[EXP_ID.採集経験] = (EXP[EXP_ID.採集経験] ?? 0) + 1;
  payBaseCosts(slot, catchingCost);
}

export const comf449HandlerEntry: HandlerEntry = {
  commandNo: 449,
  execCheck: eligible,
  prompt: partnerCatchPrompt,
  handler: (ctx) => {
    const check = eligible(ctx);
    if (!check.ok) {
      return {
        state: cloneGameState(ctx.state),
        events: [{ kind: "NARRATION", timestamp: ctx.now(), text: reasonMessage(check.reason) }],
        outcome: "blocked",
        failReason: check.reason,
      };
    }

    const next = cloneGameState(ctx.state);
    const master = next.master;
    const partnerNum = selectPartner(ctx);
    const partner = partnerNum > 0 ? next.charas[partnerNum] : undefined;
    const events: ObservationEvent[] = [];
    const cast = ctx.netCast;
    if (!validCast(ctx)) {
      const reason = { kind: "precondition" as const, message: "挥网数据无效或诱饵不足。" };
      return { state: next, events: [{ kind: "NARRATION", timestamp: ctx.now(), text: reason.message }], outcome: "blocked", failReason: reason };
    }
    const { bugResult, caughtByPartner, catcherPower, luckM } = drawCatch(ctx, partner);
    const interactionChoice = caughtByPartner && bugResult
      ? requirePickOne(catchOptions(callName(ctx, partnerNum), bugResult.bug.name), ctx.promptAnswer) as PartnerCatchChoice | null
      : null;
    if (caughtByPartner && interactionChoice === null) {
      const reason: FailReason = { kind: "precondition", message: "需要选择同伴捕获时的回应。" };
      return { state: next, events: [{ kind: "NARRATION", timestamp: ctx.now(), text: reason.message }], outcome: "blocked", failReason: reason };
    }
    if (cast) {
      if (cast.baitItemId !== undefined) removeItem(next, cast.baitItemId, 1);
      events.push({ kind: "NARRATION", timestamp: ctx.now(), text:
        `${NET_SPOTS[cast.spot]}间挥网，${netWindow(cast).hit ? "正中虫影！" : "扑了个空。"}` });
    }

    // Apply EXP
    master.state.EXP[EXP_ID.採集経験] = (master.state.EXP[EXP_ID.採集経験] ?? 0) + 1;
    if (partner) settleNpcCatchCost(partner);

    // Apply costs (DOWNBASE)
    payBaseCosts(master, catchingCost);
    const prepaid = { master: catchingCost, target: catchingCost };

    if (bugResult) {
      const catcherLuck = caughtByPartner && partner
        ? Math.max(10, (partner.state.CFLAG[CFLAG_ID.今日の運勢] ?? 500) + 1)
        : luckM;
      const requested = caughtByPartner ? interactionChoice : null;
      let storesCapture = !caughtByPartner;
      let sourceFactor = 1;
      let resentment = 0;
      let reluctantTransfer = false;
      if (caughtByPartner && partner) {
        if (requested === "seize") {
          storesCapture = true;
          sourceFactor = 0.5;
          resentment = 500;
          // Upstream refunds the catching-time stamina cost for the violent grab.
          master.state.BASE[BASE_ID.体力] = (master.state.BASE[BASE_ID.体力] ?? 0) + 150;
          master.state.BASE[BASE_ID.気力] = (master.state.BASE[BASE_ID.気力] ?? 0) + 200;
          partner.state.BASE[BASE_ID.体力] = (partner.state.BASE[BASE_ID.体力] ?? 0) + 150;
          partner.state.BASE[BASE_ID.気力] = (partner.state.BASE[BASE_ID.気力] ?? 0) + 200;
        } else if (requested === "request") {
          const obedience = partner.state.ABL[ABL_ID.従順] ?? 0;
          const intimacy = partner.state.ABL[ABL_ID.親密] ?? 0;
          if (obedience < 6 || intimacy < 6 || (partner.state.MARK[1] ?? 0) > 0 || (partner.state.TALENT[TALENT_ID.心情] ?? 0) < 0) {
            resentment = 50;
          } else {
            storesCapture = true;
            if (obedience < 8 || intimacy < 8) {
              // Reluctant agreement: passive source ×1.5.
              reluctantTransfer = true;
            } else {
              // Wholehearted agreement: pleasant/passive/affection ×1.5.
              sourceFactor = 1.5;
            }
          }
        } else {
          sourceFactor = 1.5;
        }
      }
      const stored = storesCapture ? storeCaughtBug(next, bugResult, catcherPower, catcherLuck, ctx.rng.next) : null;

      if (caughtByPartner && partner) {
        partner.state.EXP[EXP_ID.採集経験] = (partner.state.EXP[EXP_ID.採集経験] ?? 0) + 1;
        const resultText = requested === "seize"
          ? `你强行从${callName(ctx, partnerNum)}手中抢走了${bugResult.bug.name}。`
          : requested === "request" && !storesCapture
            ? `${callName(ctx, partnerNum)}没有答应把${bugResult.bug.name}让给你。`
            : requested === "request"
              ? `${callName(ctx, partnerNum)}把${bugResult.bug.name}交给了你。`
              : `${callName(ctx, partnerNum)}捕获了${bugResult.bug.name}，自己收下了。`;
        events.push({ kind: "NARRATION", timestamp: ctx.now(),
          commandResult: { commandNo: 449, catcherId: partnerNum, species: bugResult.bug.name },
          text: stored
          ? `${resultText} 已放进虫笼！`
          : `${resultText}${storesCapture ? " 但虫笼已经满了，只能放生。" : ""}` });
      } else {
        master.state.EXP[EXP_ID.採集経験] = (master.state.EXP[EXP_ID.採集経験] ?? 0) + 1;
        events.push({ kind: "NARRATION", timestamp: ctx.now(),
          commandResult: { commandNo: 449, catcherId: 0, species: bugResult.bug.name },
          text: stored
          ? `捕获了${bugResult.bug.name}，放进了虫笼！`
          : `捕获了${bugResult.bug.name}，但虫笼已经满了，只能放生。` });
      }

      // SOURCE for partner (via applySourceCheck)
      if (partner) {
        const sourceValues = scaledSource(buildBugSource(next, partnerNum, true), sourceFactor, resentment);
        if (reluctantTransfer) sourceValues[SOURCE_ID.受動] = Math.floor((sourceValues[SOURCE_ID.受動] ?? 0) * 1.5);
        const sourceResult = applySourceCheck(next, partnerNum, sourceValues, 0, 0, requested === "seize" ? undefined : prepaid);
        events.push(...sourceResult.events.map(e => ({ ...e, timestamp: ctx.now() })));

        // TODO(V2): 妖虫 tribe bonus ×2.0, butterfly/拉尔瓦 bonus, rarity bonus
      }
    } else {
      events.push({
        kind: "NARRATION", timestamp: ctx.now(),
        commandResult: { commandNo: 449, catcherId: null },
        text: "没有抓到任何虫子……",
      });
      if (partner) {
        const sourceValues = buildBugSource(next, partnerNum, false);
        const sourceResult = applySourceCheck(next, partnerNum, sourceValues, 0, 0, prepaid);
        events.push(...sourceResult.events.map(e => ({ ...e, timestamp: ctx.now() })));
      }
    }

    // Advance time
    events.push(...advanceTimeTicks(next, 40).map(e => ({ ...e, timestamp: ctx.now() })));

    return { state: next, events, outcome: "ok" };
  },
};

// ---------------------------------------------------------------------------
// COMF448 昆虫诱捕装置
// ---------------------------------------------------------------------------

function trapEligible(ctx: CommandContext): CheckResult {
  if ((ctx.state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0) return block("时间停止中无法设置诱捕装置。");
  if ((ctx.state.items?.[25] ?? 0) <= 0) return block("需要昆虫採集套装才能设置诱捕装置。");
  if (!mushitoriSpot(ctx.state.master.location)) return block("这里无法设置昆虫诱捕装置。");
  if ((ctx.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] ?? 0) !== 0) return block("当前状态下无法设置诱捕装置。");
  return { ok: true };
}

function trapPrompt(ctx: CommandContext): PromptSpec | null {
  const trap = ctx.state.bugTrap;
  if (trap) {
    if (trap.location !== ctx.state.master.location || trap.caughtBugNum !== undefined) return null;
    return pickOne(`诱捕装置仍在等待（诱饵：${trap.baitName}，品质：${"☆".repeat(trap.baitQuality)}）。`, [
      { id: "keep", label: "保持原样" },
      { id: "discard", label: "拆除诱捕装置" },
    ]);
  }
  const baits = BUG_BAIT_CATALOG
    .filter((bait) => (ctx.state.items?.[bait.itemId] ?? 0) > 0)
    .map((bait) => ({ id: bait.itemId, label: bait.name, detail: `持有 ${ctx.state.items?.[bait.itemId] ?? 0}　${"☆".repeat(bait.quality)}　${bait.types}` }));
  return pickOne("选择要放入昆虫诱捕装置的诱饵", [...baits, { id: "cancel", label: "放弃设置" }]);
}

const insectTrapHandlerEntry: HandlerEntry = {
  commandNo: 448,
  gateStatus: "complete",
  execCheck: trapEligible,
  prompt: trapPrompt,
  handler: (ctx) => {
    const check = trapEligible(ctx);
    if (!check.ok) return { state: cloneGameState(ctx.state), events: [{ kind: "NARRATION", timestamp: ctx.now(), text: reasonMessage(check.reason) }], outcome: "blocked", failReason: check.reason };
    const next = cloneGameState(ctx.state);
    const existing = next.bugTrap;
    const answer = trapPrompt(ctx) ? requirePickOne(trapPrompt(ctx)!, ctx.promptAnswer) : null;
    if (existing) {
      if (existing.location !== next.master.location) {
        return { state: next, events: [{ kind: "NARRATION", timestamp: ctx.now(), text: `诱捕装置仍设置在${existing.location}，请先回去查看。` }], outcome: "blocked", failReason: { kind: "precondition", message: "诱捕装置不在当前地点" } };
      }
      const caught = collectBugTrap(next, ctx.rng.next);
      if (caught) {
        const text = caught.stored
          ? `诱捕装置捕获了${caught.bug.name}，已放进虫笼！`
          : `诱捕装置捕获了${caught.bug.name}，但虫笼已满，只能放生。`;
        return { state: next, events: [{ kind: "NARRATION", timestamp: ctx.now(), text }, ...advanceTimeTicks(next, 5).map((event) => ({ ...event, timestamp: ctx.now() }))], outcome: "ok" };
      }
      if (answer === "discard") {
        discardBugTrap(next);
        return { state: next, events: [{ kind: "NARRATION", timestamp: ctx.now(), text: "拆除了昆虫诱捕装置。" }, ...advanceTimeTicks(next, 5).map((event) => ({ ...event, timestamp: ctx.now() }))], outcome: "ok" };
      }
      return { state: next, events: [{ kind: "NARRATION", timestamp: ctx.now(), text: "诱捕装置还没有等到虫子来，保持原样。" }], outcome: "noop" };
    }
    if (answer === null || answer === "cancel") return { state: next, events: [{ kind: "NARRATION", timestamp: ctx.now(), text: "没有设置诱捕装置。" }], outcome: "noop" };
    const trap = typeof answer === "number" ? placeBugTrap(next, answer) : null;
    if (!trap) return { state: next, events: [{ kind: "NARRATION", timestamp: ctx.now(), text: "选择的道具不能作为昆虫诱饵。" }], outcome: "blocked", failReason: { kind: "precondition", message: "无效诱饵" } };
    next.master.state.BASE[BASE_ID.体力] = (next.master.state.BASE[BASE_ID.体力] ?? 0) - 50;
    next.master.state.BASE[BASE_ID.気力] = (next.master.state.BASE[BASE_ID.気力] ?? 0) - 50;
    return { state: next, events: [{ kind: "NARRATION", timestamp: ctx.now(), text: `在这里设置了昆虫诱捕装置（${trap.baitName}，${"☆".repeat(trap.baitQuality)}）。` }, ...advanceTimeTicks(next, 20).map((event) => ({ ...event, timestamp: ctx.now() }))], outcome: "ok" };
  },
};

/** The original COM448 chooses between hunting and insect traps when both
 * are applicable. Preserve the old one-step insect picker for direct callers. */
function trapModes(ctx: CommandContext) {
  const hunting = huntingSpot(ctx.state.master.location) !== 0;
  const insect = trapEligible(ctx).ok && (!ctx.state.bugTrap || ctx.state.bugTrap.location === ctx.state.master.location);
  return { hunting, insect };
}

function commonTrapCheck(ctx: CommandContext): CheckResult {
  const { master } = ctx.state;
  if (master.state.CFLAG[CFLAG_ID.睡眠] || master.state.CFLAG[CFLAG_ID.诶嘿嘿] || ctx.state.charas[ctx.target]?.state.CFLAG[CFLAG_ID.诶嘿嘿]) return block("当前状态下无法使用陷阱。");
  const date = ctx.state.flagStore[FLAG_ID.デート相手] ?? 0;
  if (date && date !== ctx.target) return block("约会中只能和约会对象一起设置陷阱。");
  if ((master.state.BASE[BASE_ID.体力] ?? 0) < 800 || (master.state.BASE[BASE_ID.気力] ?? 0) < 800) return block("体力或气力不足，无法设置或查看陷阱。");
  const modes = trapModes(ctx);
  if (modes.hunting || modes.insect) return { ok: true };
  return block("这里无法使用狩猎或昆虫诱捕陷阱。");
}

const HUNT_MODE = "hunt-mode";
export const INSECT_TRAP_MODE_ID = "insect-mode";

function combinedTrapPrompt(ctx: CommandContext): PromptSpec | null {
  if (!commonTrapCheck(ctx).ok) return null;
  const { hunting, insect } = trapModes(ctx);
  const choices = ctx.promptAnswer?.kind === "pick_sequence" ? ctx.promptAnswer.values : [];
  if (!choices.length && hunting && insect) {
    const reason = huntingEligibility(ctx);
    return pickOne("要使用哪种陷阱？", [
      { id: HUNT_MODE, label: currentHuntingTrap(ctx.state) ? "查看狩猎陷阱" : "设置狩猎陷阱", detail: reason, disabled: Boolean(reason) },
      { id: INSECT_TRAP_MODE_ID, label: ctx.state.bugTrap ? "查看昆虫诱捕装置" : "设置昆虫诱捕装置" },
    ]);
  }
  if (choices[0] === HUNT_MODE || (hunting && !insect)) {
    return hunting ? huntingPrompt(ctx, choices[0] === HUNT_MODE ? choices.slice(1) : choices) : null;
  }
  if (choices[0] === INSECT_TRAP_MODE_ID || (insect && !hunting)) {
    const used = choices[0] === INSECT_TRAP_MODE_ID ? choices.slice(1) : choices;
    return insect && !used.length ? trapPrompt(ctx) : null;
  }
  return null;
}

export const comf448HandlerEntry: HandlerEntry = {
  commandNo: 448,
  gateStatus: "complete",
  stagedPrompt: true,
  execCheck: commonTrapCheck,
  displayCheck: ctx => ({ shown: true, labelOverride: currentHuntingTrap(ctx.state) || ctx.state.bugTrap?.location === ctx.state.master.location ? "查看陷阱" : "设置陷阱" }),
  prompt: combinedTrapPrompt,
  handler(ctx) {
    const check = commonTrapCheck(ctx);
    const blocked = (message: string) => ({ state: cloneGameState(ctx.state), events: [{ kind: "NARRATION" as const, timestamp: ctx.now(), text: message }], outcome: "blocked" as const, failReason: { kind: "precondition" as const, message } });
    if (!check.ok) return blocked(reasonMessage(check.reason));
    const { hunting, insect } = trapModes(ctx);
    const answer = ctx.promptAnswer;
    if (answer?.kind === "pick_one" && insect) return insectTrapHandlerEntry.handler(ctx);
    const choices = answer?.kind === "pick_sequence" ? answer.values : [];
    if (choices[0] === HUNT_MODE || (hunting && !insect && choices[0] !== INSECT_TRAP_MODE_ID)) {
      return hunting ? settleHunting(ctx, choices[0] === HUNT_MODE ? choices.slice(1) : choices) : blocked("狩猎场所已经变化。");
    }
    if (choices[0] === INSECT_TRAP_MODE_ID || (insect && !hunting) || (insect && !choices.length && ctx.state.bugTrap?.caughtBugNum !== undefined)) {
      if (!insect) return blocked("昆虫诱捕装置的位置已经变化。");
      const selected = choices[0] === INSECT_TRAP_MODE_ID ? choices.slice(1) : choices;
      const spec = trapPrompt(ctx);
      if (selected.length !== (spec ? 1 : 0)) return blocked("昆虫诱捕选择无效。");
      const promptAnswer = selected.length ? { kind: "pick_one" as const, value: selected[0]! } : undefined;
      if (spec && requirePickOne(spec, promptAnswer) === null) return blocked("昆虫诱捕选择无效。");
      return insectTrapHandlerEntry.handler({ ...ctx, promptAnswer });
    }
    return blocked("请选择当前场所的陷阱类型。");
  },
};
