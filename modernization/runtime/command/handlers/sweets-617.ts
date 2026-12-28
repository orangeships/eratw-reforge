/**
 * COM617 甘味処へ誘う. The date requirement is commented out in 4.980.
 * A non-date visit requires an available partner physically at the shop.
 * The modern AI path retains its date gate, locations and previous meal timer.
 * MOREDATE and MAGIC_DLC are separate extensions.
 */

import type { GameState, CharaSlot } from "../../state/game-state.js";
import type { HandlerEntry } from "../types.js";
import { cloneGameState } from "../../state/game-state.js";
import { applySourceCheck } from "../source-check.js";
import { payBaseCosts } from "../source-downbase.js";
import { isHungryFor, riseFullness } from "../../state/dish.js";
import { canAfford, pay } from "../../state/money.js";
import {
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  FLAG_ID,
  SOURCE_ID,
  advanceTimeTicks,
  recoverPermil,
  times,
} from "../../state/settlement.js";
import { atPlayerBase, chkDateNow, placeFlagsOf } from "../../world/location-predicates.js";
import { hasPlace, PLACE_PRIVATE } from "../../world/place-flags.js";
import { locationToRoomId } from "../../world/room-id-location.js";
import { villageZoneOf } from "../../world/odekake-village.js";
import {
  dateSuccessRate,
  compute610Tier,
  compute610Sources,
} from "./date-meal.js";
import { allowOriginalEffects } from "../../state/original-effects.js";
import { TFLAG_ID, getTflag, isCommandActionPhase, setTflag } from "../../state/tflag.js";

const SWEETS_COST = 3000; // 円 — same as 610.

/** SWEETS_SHOP: explicit shops at home, public outing zones while away. */
export function sweetsShop(location: string, state?: GameState): boolean {
  if (location === "人間之里" || location === "人間之里:甜品店") return true;
  if (!state || !allowOriginalEffects(state)) return false;
  const id = locationToRoomId(location);
  if (id === 217 || id === 1106 || location === "魔界都市") return true;
  if (atPlayerBase(state, 0) || hasPlace(placeFlagsOf(location), PLACE_PRIVATE)) return false;
  return villageZoneOf(location) === "広場"
    || (id !== null && ((id >= 1101 && id <= 1152) || id === 1185 || id === 1186));
}

/** `RECOVER_PERMIL_BOTH` — recover chara + master. */
function recoverPermilBoth(
  state: GameState,
  charaNum: number,
  statId: number,
  permille: number,
): void {
  const slot = charaNum === 0 ? state.master : state.charas[charaNum];
  if (slot) recoverPermil(slot, statId, permille);
  if (charaNum !== 0) recoverPermil(state.master, statId, permille);
}

/** Bump TARGET's 約會経験 by 1. */
function bumpDateExp(slot: CharaSlot | undefined): void {
  if (!slot) return;
  slot.state.EXP[EXP_ID.約會経験] = (slot.state.EXP[EXP_ID.約會経験] ?? 0) + 1;
}

/** 617's tier TIMES — same 歓楽/情愛/征服/受動 multipliers as 610 (ERB 93-108). */
function apply617Tier(sources: Record<number, number>, tier: number): void {
  const k = (id: number, f: number) => {
    sources[id] = times(sources[id] ?? 0, f);
  };
  if (tier === -1) {
    k(SOURCE_ID.歓楽, 0.1);
    k(SOURCE_ID.情愛, 0.1);
    k(SOURCE_ID.征服, 0.5);
    k(SOURCE_ID.受動, 0.5);
  } else if (tier === 0) {
    k(SOURCE_ID.歓楽, 1.0);
    k(SOURCE_ID.情愛, 1.0);
    k(SOURCE_ID.征服, 1.0);
    k(SOURCE_ID.受動, 1.0);
  } else {
    k(SOURCE_ID.歓楽, 2.0);
    k(SOURCE_ID.情愛, 1.5);
    k(SOURCE_ID.征服, 2.0);
    k(SOURCE_ID.受動, 2.0);
  }
}

// ---------------------------------------------------------------------------
// Gate
// ---------------------------------------------------------------------------

function check617Eligible(
  state: GameState,
  target: number,
): { ok: true } | { ok: false; reason: { kind: "precondition"; message: string } } {
  if ((state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0) {
    return { ok: false, reason: { kind: "precondition", message: "时间停止中。" } };
  }
  if (target < 1 || !state.charas[target]) {
    return { ok: false, reason: { kind: "precondition", message: "没有一起吃甜点的对象。" } };
  }
  const tSlot = state.charas[target]!;
  const dating = chkDateNow(tSlot.state.CFLAG[CFLAG_ID.约会中]);
  if (allowOriginalEffects(state)) {
    const phase = getTflag(state, TFLAG_ID.COMABLE管理);
    const partner = state.dateSession?.partner ?? state.flagStore[FLAG_ID.デート相手] ?? 0;
    if (!isCommandActionPhase(state) || phase === 2 || phase === 3 || state.flagStore[FLAG_ID.潜伏]) {
      return { ok: false, reason: { kind: "precondition", message: "现在不方便去吃甜点。" } };
    }
    if (state.master.location !== tSlot.location || (partner && partner !== target)
        || (!dating && (partner || chkDateNow(state.master.state.CFLAG[CFLAG_ID.约会中])))) {
      return { ok: false, reason: { kind: "precondition", message: "现在不能和对方一起去吃甜点。" } };
    }
  } else if (!dating) {
    return { ok: false, reason: { kind: "precondition", message: "不在约会中。" } };
  }
  if (!sweetsShop(state.master.location, state)) {
    return { ok: false, reason: { kind: "precondition", message: "这里不是甘味処。" } };
  }
  if (!isHungryFor(state, target, true)) {
    return { ok: false, reason: { kind: "precondition", message: "对方刚吃过甜点，还不饿。" } };
  }
  if (!canAfford(state, SWEETS_COST)) {
    return { ok: false, reason: { kind: "precondition", message: "钱不够。" } };
  }
  if ((tSlot.state.CFLAG[CFLAG_ID.睡眠] ?? 0) !== 0) {
    return { ok: false, reason: { kind: "precondition", message: "对方睡着了。" } };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

export const sweetsShop617HandlerEntry: HandlerEntry = {
  commandNo: 617,
  execCheck: (ctx) => check617Eligible(ctx.state, ctx.target),
  handler: (ctx) => {
    const next: GameState = cloneGameState(ctx.state);
    const target = ctx.target;
    const tSlot = next.charas[target];
    if (!tSlot) {
      return {
        state: next,
        events: [
          {
            kind: "NARRATION" as const,
            timestamp: ctx.now(),
            text: "没有一起吃甜点的对象。",
          },
        ],
        outcome: "noop" as const,
      };
    }

    const sr = dateSuccessRate(next, tSlot);
    const tier = compute610Tier(ctx.rng, sr);
    setTflag(next, TFLAG_ID.SELECTCOM的分岐, tier);

    // 大成功 EXP (ERB 27-31): master 会話+1, master/target 約會+1.
    if (tier === 1) {
      next.master.state.EXP[EXP_ID.会話経験] =
        (next.master.state.EXP[EXP_ID.会話経験] ?? 0) + 1;
      bumpDateExp(next.master);
      bumpDateExp(tSlot);
    }

    // DOWNBASE:気力 += 10 (ERB 42) — bare = TARGET (char-completion ON).
    const targetCosts = payBaseCosts(tSlot, { [BASE_ID.気力]: 10 });

    // SOURCE + tier TIMES (ERB 45-112). 617's SOURCE assembly is identical
    // to 610 — reuse `compute610Sources` and apply 617's tier TIMES.
    const sources = compute610Sources(tSlot);
    apply617Tier(sources, tier);

    // 情緒BONUS (ERB 103/111; 失敗 tier skips it — ERB 95-97 only scales
    // sources, no 情緒BONUS write).
    setTflag(next, TFLAG_ID.情緒BONUS, tier === 1 ? 50 : tier === 0 ? 30 : 0);

    // RECOVER_PERMIL_BOTH (ERB 115-117) — 100/400/50‰, smaller than 610.
    recoverPermilBoth(next, target, BASE_ID.体力, 100);
    recoverPermilBoth(next, target, BASE_ID.気力, 400);
    recoverPermilBoth(next, target, BASE_ID.精力, 50);

    // TIME += 60 (ERB 119).
    advanceTimeTicks(next, 60);

    // 約會経験++ (ERB 120-121) + 満腹度上昇 "甜点" (ERB 122-123).
    bumpDateExp(next.master);
    bumpDateExp(tSlot);
    const minutes = allowOriginalEffects(next) ? 180 : 360;
    riseFullness(next, target, "甜点", minutes);
    riseFullness(next, 0, "甜点", minutes);

    // MONEY -= 3000 (ERB 124).
    pay(next, SWEETS_COST);

    // TFLAG:授乳コマンド = 1 (ERB 134) — same as 610 (post-meal state).
    setTflag(next, TFLAG_ID.授乳コマンド, 1);

    if (allowOriginalEffects(next)) setTflag(next, TFLAG_ID.信頼度管理, getTflag(next, TFLAG_ID.信頼度管理) + 1);
    const settled = applySourceCheck(next, target, sources, 0, 0, { target: targetCosts });

    const tierWord =
      tier === 1 ? "甜点大受好评！" : tier === -1 ? "甜点不合口味……" : "";
    const text = `和对方一起吃了甜点。${tierWord}好感度 ${
      settled.favorDelta >= 0 ? "+" : ""
    }${settled.favorDelta}。`;
    return {
      state: next,
      events: [{ kind: "NARRATION" as const, timestamp: ctx.now(), text }, ...settled.events],
      outcome: "ok" as const,
    };
  },
};
