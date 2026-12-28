/**
 * Slice O1 — COMF405 外出 / ODEKAKE entry.
 *
 * This is the modern equivalent of `@COM405` → `OTHERREGIONS("外出")` for the
 * narrowed date subsystem: a B9 `pick_one` over built ODEKAKE destinations,
 * then `enterOdekake` writes the MAPID-backed `CFLAG:约会中` state. The rich
 * GMF field map, road encounters, and full companion invitation logic are
 * later O-slices; this file only opens the state gate for already-ported
 * date commands.
 */

import type { GameState } from "../../state/game-state.js";
import { clearDialogueAccompanyPermit } from "../../ai-state/dialogue-action.js";
import type { CommandContext, HandlerEntry } from "../types.js";
import { cloneGameState } from "../../state/game-state.js";
import {
  CFLAG_ID,
  FLAG_ID,
  advanceTimeTicks,
  getMasterCflag,
} from "../../state/settlement.js";
import { atPlayerBase, chkDateNow, isGapGuest } from "../../world/location-predicates.js";
import {
  ODEKAKE_DESTINATIONS,
  enterOdekake,
  odekakeDestinationForMap,
} from "../../world/odekake.js";
import { runOutingDepartureEvents } from "../../world/outing-events.js";
import { canStartPlayerDate, startDate } from "../../world/date-session.js";
import { applyDateOutfit } from "../../world/date-outfit.js";
import { dateTravelMinutes, lunarJourneyMinutes } from "../../world/date-travel-time.js";
import { mapIdOfLocation } from "../../world/location-predicates.js";
import { pickOne, requirePickOne, type PromptSpec } from "../prompt.js";
import { hasActiveStealthSession } from "../../state/stealth.js";

const GO_OUT_TIME_COST = 5;

function block(message: string): { ok: false; reason: { kind: "precondition"; message: string } } {
  return { ok: false, reason: { kind: "precondition", message } };
}

function goOutPrompt(_ctx: CommandContext): PromptSpec {
  return pickOne(
    "どこへ出かける？",
    ODEKAKE_DESTINATIONS.map((d) => ({
      id: d.mapId,
      label: d.label,
    })),
  );
}

function checkGoOut(
  state: Readonly<GameState>,
  actor: number,
): { ok: true } | { ok: false; reason: { kind: "precondition"; message: string } } {
  if (actor !== 0) return block("外出は主人公だけが実行できます。");
  if (!atPlayerBase(state as GameState, 0)) return block("据点外では外出を開始できません。");
  if (chkDateNow(state.master.state.CFLAG[CFLAG_ID.约会中] ?? 0)) {
    return block("すでに外出中です。");
  }
  if ((state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0) return block("時間停止中です。");
  if (hasActiveStealthSession(state)) return block("潜伏中です。");
  if (isGapGuest(state as GameState, 0)) return block("隙間客の状態では外出できません。");
  if (getMasterCflag(state as GameState, CFLAG_ID.睡眠) !== 0) return block("睡眠中です。");
  if (getMasterCflag(state as GameState, CFLAG_ID.陪睡中) !== 0) return block("陪睡中です。");
  if (getMasterCflag(state as GameState, CFLAG_ID.恶作剧) !== 0) return block("恶作剧中です。");
  if (getMasterCflag(state as GameState, CFLAG_ID.诶嘿嘿) === 2) {
    return block("今は外出できません。");
  }
  return { ok: true };
}

export const goOut405HandlerEntry: HandlerEntry = {
  commandNo: 405,
  prompt: goOutPrompt,
  execCheck: (ctx) => checkGoOut(ctx.state, ctx.actor),
  handler: (ctx) => {
    const next: GameState = cloneGameState(ctx.state);
    const spec = goOutPrompt(ctx);
    if (!ctx.promptAnswer) {
      return { state: next, events: [{ kind: "NARRATION" as const, timestamp: ctx.now(), text: "还没有决定目的地。" }], outcome: "noop" as const };
    }
    const picked = requirePickOne(spec, ctx.promptAnswer);
    const mapId = typeof picked === "number" ? picked : Number(picked);
    const destination = Number.isFinite(mapId)
      ? odekakeDestinationForMap(mapId)
      : undefined;

    if (!destination) {
      return {
        state: next,
        events: [
          { kind: "NARRATION" as const, timestamp: ctx.now(), text: "还没有决定目的地。" },
        ],
        outcome: "noop" as const,
      };
    }

    const companions = Object.values(next.charas)
      .filter((slot) => (slot.state.CFLAG[CFLAG_ID.同行] ?? 0) > 0)
      .map((slot) => slot.charaNum)
      .sort((a, b) => a - b);
    if (companions.length > 1) {
      return { state: next, events: [{ kind: "NARRATION" as const, timestamp: ctx.now(), text: "单人约会模式不能带多名同行者外出。" }], outcome: "noop" as const };
    }
    if (companions.length === 1) {
      const check = canStartPlayerDate(next, companions[0]!);
      if (!check.ok) return { state: next, events: [{ kind: "NARRATION" as const, timestamp: ctx.now(), text: check.reason }], outcome: "noop" as const };
      clearDialogueAccompanyPermit(next, companions[0]!);
    }
    // Repair stale saves in which FLAG:潜伏 outlived every character's
    // CFLAG:潜伏状態. A coherent active session was rejected by execCheck.
    next.flagStore[FLAG_ID.潜伏] = (next.flagStore[FLAG_ID.潜伏] ?? 0) & ~1;
    const originLocation = next.master.location;
    const originMapId = mapIdOfLocation(originLocation) ?? 0;
    const entered = enterOdekake(next, destination.mapId, companions.length === 0 ? companions : []);
    let dressedUp = false;
    if (companions.length === 1) {
      // Upstream `SET_DATE` charges `所要時間` and, for a real outing map, calls
      // `EX_COSTUME` before the party sets off. The road itself is not modeled:
      // `startDate` places both participants at the destination and charges the
      // travel cost in the same pass.
      const travelMinutes = dateTravelMinutes(originMapId, destination.mapId, next, companions[0]!) ?? 0;
      startDate(next, {
        partner: companions[0]!,
        source: "player-405",
        mapId: destination.mapId,
        destination: destination.representativeLocation,
        travelMinutes,
      });
      // `ctx.rng` is required: 雛 / 青娥 roll their date outfit per date
      // (see date-outfit-resolvers.ts), so the hook is not a pure lookup.
      dressedUp = applyDateOutfit(next, companions[0]!, destination.mapId, ctx.rng);
    } else {
      advanceTimeTicks(next, lunarJourneyMinutes(next, originMapId, destination.mapId));
    }
    advanceTimeTicks(next, GO_OUT_TIME_COST);
    const outing = runOutingDepartureEvents(next, ctx.rng);

    const partner =
      companions.length > 0
        ? next.charas[companions[0]!]?.callName ?? `#${companions[0]}`
        : null;
    const text =
      partner != null
        ? `和${partner}一起去了${entered.label}。${dressedUp ? `\n${partner}为了约会专门打扮了。` : ""}`
        : `去了${entered.label}。`;

    return {
      state: outing.state,
      events: [
        { kind: "NARRATION" as const, timestamp: ctx.now(), text },
        ...outing.events,
      ],
      outcome: "ok" as const,
    };
  },
};
