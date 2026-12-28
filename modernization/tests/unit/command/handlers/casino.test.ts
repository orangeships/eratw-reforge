/**
 * Phase 7 (Wave 2b) — casino / gambling minigame MVP stubs (631-634).
 *
 * Pins the portable execCheck gates + the MVP settlement (TIME+10 for
 * 631/634, NARRATION for 632/633). All four block on unbuilt locations →
 * live-unreachable; settlement exercised by direct handler calls.
 */
import { describe, it, expect } from "vitest";
import {
  comf631HandlerEntry,
  comf632HandlerEntry,
  comf633HandlerEntry,
  comf634HandlerEntry,
} from "../../../../runtime/command/handlers/casino.js";
import {
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
} from "../../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import type { CommandContext } from "../../../../runtime/command/index.js";

const zeroRng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function ctx(tickValue = 600): CommandContext {
  const state = buildEmptyGameState();
  state.time.tickValue = tickValue;
  state.master.state.BASE[BASE_ID.気力] = 100;
  return { state, actor: 0, target: 0, commandNo: 0, rng: zeroRng, now: () => 0 };
}

describe("COMF631 紅魔カジノ — MVP stub", () => {
  it("execCheck blocks on 時間停止", () => {
    const c = ctx();
    c.state.flagStore[FLAG_ID.時間停止] = 1;
    expect(comf631HandlerEntry.execCheck!(c)).toMatchObject({ ok: false });
  });
  it("execCheck blocks on unbuilt 紅魔館 location (deferred)", () => {
    expect(comf631HandlerEntry.execCheck!(ctx())).toMatchObject({ ok: false });
  });
  it("handler: TIME+10 + NARRATION, no other mutation", () => {
    const r = comf631HandlerEntry.handler(ctx(100));
    expect(r.outcome).toBe("ok");
    expect(r.state.time.tickValue).toBe(110); // 100 + 10
    expect(r.events[0]!.kind).toBe("NARRATION");
  });
});

describe("COMF632 組み手 — MVP stub", () => {
  it("execCheck blocks on 仕事中 (行動==5)", () => {
    const c = ctx();
    c.state.master.state.CFLAG[CFLAG_ID.行动] = 5;
    expect(comf632HandlerEntry.execCheck!(c)).toMatchObject({ ok: false });
  });
  it("execCheck blocks on 気力<=0", () => {
    const c = ctx();
    c.state.master.state.BASE[BASE_ID.気力] = 0;
    expect(comf632HandlerEntry.execCheck!(c)).toMatchObject({ ok: false });
  });
  it("execCheck blocks on 诶嘿嘿==2", () => {
    const c = ctx();
    c.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    expect(comf632HandlerEntry.execCheck!(c)).toMatchObject({ ok: false });
  });
  it("execCheck blocks on unbuilt 戦闘訓練可 spot (deferred)", () => {
    expect(comf632HandlerEntry.execCheck!(ctx())).toMatchObject({ ok: false });
  });
  it("handler: NARRATION only (battle deferred, no TIME change)", () => {
    const c = ctx(500);
    const r = comf632HandlerEntry.handler(c);
    expect(r.outcome).toBe("ok");
    expect(r.state.time.tickValue).toBe(500); // unchanged
    expect(r.events[0]!.kind).toBe("NARRATION");
  });
});

describe("COMF633 积石竞赛 — full-screen session", () => {
  it("execCheck blocks outside the 8:00-18:00 window (TIME 300)", () => {
    expect(comf633HandlerEntry.execCheck!(ctx(300))).toMatchObject({ ok: false });
  });
  it("execCheck blocks outside the window (TIME 1200)", () => {
    expect(comf633HandlerEntry.execCheck!(ctx(1200))).toMatchObject({ ok: false });
  });
  it("execCheck blocks outside the authored venue", () => {
    expect(comf633HandlerEntry.execCheck!(ctx(600))).toMatchObject({ ok: false });
  });
  it("execCheck blocks on 睡眠", () => {
    const c = ctx(600);
    c.state.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(comf633HandlerEntry.execCheck!(c)).toMatchObject({ ok: false });
  });
  it("opens a persisted lobby and allocates the authored adult resident once", () => {
    const c = ctx(600);
    c.state.master.location = "彼岸:賽の河原";
    expect(comf633HandlerEntry.execCheck!(c)).toEqual({ ok: true });
    const r = comf633HandlerEntry.handler(c);
    expect(r.outcome).toBe("ok");
    expect(r.state.time.tickValue).toBe(600);
    expect(r.state.stoneContestSession).toMatchObject({ mode: "lobby", phase: "lobby" });
    const clerkId = r.state.stoneContestProgress!.clerkCharaNum!;
    expect(r.state.dynamicCharacters?.[clerkId]).toMatchObject({ origin: "authored", lifecycle: "resident", role: "stone-contest-clerk", adult: true });
    const reopened = comf633HandlerEntry.handler({ ...c, state: { ...r.state, stoneContestSession: null } });
    expect(reopened.state.stoneContestProgress!.clerkCharaNum).toBe(clerkId);
    expect(Object.values(reopened.state.dynamicCharacters ?? {}).filter((meta) => meta.origin === "authored")).toHaveLength(1);
  });

  it("uses the canonical date partner gate", () => {
    const c = ctx(600);
    c.state.master.location = "彼岸:賽の河原";
    c.state.charas[7] = { charaNum: 7, location: c.state.master.location, state: { ...c.state.master.state } };
    c.state.dateSession = { partner: 7, source: "legacy", initialFavor: 0, startedAtTick: 0, mapId: 6, phase: "active" };
    expect(comf633HandlerEntry.execCheck!({ ...c, target: 0 })).toMatchObject({ ok: false });
    expect(comf633HandlerEntry.execCheck!({ ...c, target: 7 })).toEqual({ ok: true });
  });
});

describe("COMF634 賭場を探す — MVP stub", () => {
  it("execCheck blocks on 時間停止", () => {
    const c = ctx();
    c.state.flagStore[FLAG_ID.時間停止] = 1;
    expect(comf634HandlerEntry.execCheck!(c)).toMatchObject({ ok: false });
  });
  it("execCheck blocks on unbuilt 秘天崖 location (deferred)", () => {
    expect(comf634HandlerEntry.execCheck!(ctx())).toMatchObject({ ok: false });
  });
  it("handler: TIME+10 + NARRATION", () => {
    const r = comf634HandlerEntry.handler(ctx(200));
    expect(r.outcome).toBe("ok");
    expect(r.state.time.tickValue).toBe(210); // 200 + 10
    expect(r.events[0]!.kind).toBe("NARRATION");
  });
});
