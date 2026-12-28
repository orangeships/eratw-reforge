/**
 * Slice 5 — `COMF352 告白する` (confession / lover acquisition). MVP without
 * the 告白女神 subsystem.
 *
 * Pins:
 *   - execCheck gates: 甲斐性無 / 妄想中 / 多人在场 / 亲热<2 / 已有恋人 /
 *     恋人名额满 / 路人 / 睡眠 / 陪睡 / 気力0
 *   - handler: 放弃 noop; 成功 → 既成事實 bit2 + TALENT:恋人 both sides +
 *     炮友 cleared; 失败 → 好感小幅下降
 */

import { describe, it, expect } from "vitest";
import {
  confession352HandlerEntry,
  canMakeLover,
} from "../../../../runtime/command/handlers/confession.js";
import {
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { TFLAG_ID, setTflag } from "../../../../runtime/state/tflag.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";

const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function ctx(state: ReturnType<typeof buildEmptyGameState>, opts: { target?: number; answer?: boolean } = {}) {
  return {
    state,
    actor: 0,
    target: opts.target ?? 1,
    commandNo: 352,
    rng,
    now: () => 0,
    promptAnswer: opts.answer === undefined ? undefined : { kind: "ask_yn" as const, value: opts.answer },
  };
}

/** A baseline single-target state at the shrine, master + chara 1. */
function baseState() {
  const s = buildEmptyGameState();
  s.master.location = "神社:境内";
  s.master.state.BASE[BASE_ID.気力] = 100;
  s.charas[1] = { charaNum: 1, callName: "灵梦", location: "神社:境内", state: emptyCharaSlotState() };
  return s;
}

/** A confession-friendly target (好感 60000 + 恋慕 5 → judgement > 350). */
function readyState() {
  const s = baseState();
  s.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 60000;
  s.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 5;
  return s;
}

describe("COMF352 告白 execCheck gates", () => {
  it("甲斐性無 ≠ 0 → block", () => {
    const s = baseState();
    s.flagStore[FLAG_ID.甲斐性無] = 1;
    expect(confession352HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("妄想中 → block", () => {
    const s = baseState();
    setTflag(s, TFLAG_ID.妄想中, 1);
    expect(confession352HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("more than one present NPC → block", () => {
    const s = baseState();
    s.charas[2] = { charaNum: 2, callName: "魔理沙", location: "神社:境内", state: emptyCharaSlotState() };
    expect(confession352HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("亲热 < 2 (target 態度-derived) → block", () => {
    const s = baseState();
    // Low relationship → computeShinchitsu < 2.
    expect(confession352HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("master already has a lover → block", () => {
    const s = readyState();
    s.master.state.TALENT[TALENT_ID.恋人] = 3;
    expect(confession352HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("恋人名额满 (1 lover already) → block", () => {
    const s = readyState();
    s.charas[2] = { charaNum: 2, callName: "B", location: "神社:境内", state: emptyCharaSlotState() };
    s.charas[2]!.state.TALENT[TALENT_ID.恋人] = 1;
    expect(confession352HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("target is 路人 → block", () => {
    const s = baseState();
    s.charas[1]!.state.TALENT[TALENT_ID.路人] = 1;
    expect(confession352HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("target 睡眠 → block", () => {
    const s = baseState();
    s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(confession352HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("target 陪睡中 → block", () => {
    const s = baseState();
    s.charas[1]!.state.CFLAG[CFLAG_ID.陪睡中] = 1;
    expect(confession352HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("master 気力 <= 0 → block", () => {
    const s = baseState();
    s.master.state.BASE[BASE_ID.気力] = 0;
    expect(confession352HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("ready target passes", () => {
    const s = readyState();
    expect(confession352HandlerEntry.execCheck!(ctx(s)).ok).toBe(true);
  });
});

describe("canMakeLover", () => {
  it("default limit 1 — one lover blocks a second", () => {
    const s = baseState();
    s.charas[2] = { charaNum: 2, callName: "B", location: "x", state: emptyCharaSlotState() };
    s.charas[2]!.state.TALENT[TALENT_ID.恋人] = 1;
    expect(canMakeLover(s)).toBe(false);
  });

  it("追加恋人枠 lifts the cap", () => {
    const s = baseState();
    s.charas[2] = { charaNum: 2, callName: "B", location: "x", state: emptyCharaSlotState() };
    s.charas[2]!.state.TALENT[TALENT_ID.恋人] = 1;
    s.flagStore[FLAG_ID.追加恋人枠] = 1;
    expect(canMakeLover(s)).toBe(true);
  });

  it("左拥右抱 bypasses the limit", () => {
    const s = baseState();
    s.master.state.TALENT[TALENT_ID.左拥右抱] = 1;
    expect(canMakeLover(s)).toBe(true);
  });
});

describe("COMF352 告白 handler", () => {
  it("放弃 → noop, no state change", () => {
    const s = readyState();
    const r = confession352HandlerEntry.handler!(ctx(s, { answer: false }));
    expect(r.outcome).toBe("noop");
    expect(r.state.charas[1]!.state.TALENT[TALENT_ID.恋人] ?? 0).toBe(0);
  });

  it("成功 → 既成事實 bit2 both + TALENT:恋人 both + 炮友 cleared", () => {
    const s = readyState();
    s.charas[1]!.state.TALENT[TALENT_ID.炮友] = 1;
    s.master.state.TALENT[TALENT_ID.炮友] = 1;
    const r = confession352HandlerEntry.handler!(ctx(s, { answer: true }));
    expect(r.outcome).toBe("ok");
    // TALENT:MASTER:恋人 = targetNum (1); TARGET:恋人 = 1.
    expect(r.state.master.state.TALENT[TALENT_ID.恋人]).toBe(1);
    expect(r.state.charas[1]!.state.TALENT[TALENT_ID.恋人]).toBe(1);
    // 既成事實 |= bit2 (4) on both.
    expect((r.state.charas[1]!.state.CFLAG[CFLAG_ID.既成事實] ?? 0) & 4).toBe(4);
    expect((r.state.master.state.CFLAG[CFLAG_ID.既成事實] ?? 0) & 4).toBe(4);
    // 炮友 cleared.
    expect(r.state.charas[1]!.state.TALENT[TALENT_ID.炮友]).toBe(0);
    expect(r.state.master.state.TALENT[TALENT_ID.炮友]).toBe(0);
  });

  it("失败 (judgement ≤ 350) → 好感小幅下降", () => {
    const s = baseState();
    s.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 100; // low → fail
    const r = confession352HandlerEntry.handler!(ctx(s, { answer: true }));
    expect(r.outcome).toBe("ok");
    expect(r.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBe(50); // -50
    expect(r.state.charas[1]!.state.TALENT[TALENT_ID.恋人] ?? 0).toBe(0);
  });
});
