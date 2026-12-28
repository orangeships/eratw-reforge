/**
 * Phase 8 (Slice 7) — ComfDef declarative @COM_ABLE gate compiler.
 *
 * Pins the factory's `gate` → `execCheck` compilation: each modelable guard
 * blocks/allows correctly, in upstream order, and a gate-less ComfDef still
 * gets the no-target check. Uses a minimal synthetic ComfDef so the test is
 * independent of any one command's coefficients.
 */

import { describe, it, expect } from "vitest";
import { makeComfHandler } from "../../../../runtime/command/comf/make-comf-handler.js";
import type { ComfDef } from "../../../../runtime/command/comf/comf-def.js";
import type { CommandContext } from "../../../../runtime/command/types.js";
import {
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
  TCVAR_ID,
} from "../../../../runtime/state/settlement.js";
import { TFLAG_ID, setTflag } from "../../../../runtime/state/tflag.js";
import { comf336HandlerEntry } from "../../../../runtime/command/comf/defs/comf336.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function def(gate: ComfDef["gate"]): ComfDef {
  return {
    commandNo: 7777,
    label: "测试指令",
    gate,
    timeCost: 0,
    buildSources: () => ({}),
    narration: () => "x",
  };
}

function ctx(state: ReturnType<typeof buildEmptyGameState>, target = 1): CommandContext {
  return { state, actor: 0, target, commandNo: 7777, rng, now: () => 0 };
}

function stateWithTarget() {
  const s = buildEmptyGameState();
  s.master.location = "神社";
  s.master.state.BASE[BASE_ID.気力] = 100;
  s.charas[1] = { charaNum: 1, location: "神社", state: emptyCharaSlotState() };
  s.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 400;
  return s;
}

describe("ComfDef gate compiler", () => {
  it("a gate-less def still blocks with no target", () => {
    const entry = makeComfHandler(def(undefined));
    const noTarget = buildEmptyGameState();
    expect(entry.execCheck!(ctx(noTarget)).ok).toBe(false);
  });

  it("passes when all gates satisfied", () => {
    const entry = makeComfHandler(
      def({ notWhileTargetSleeping: true, requiresMasterStamina: true, notWhileTimeStopped: true }),
    );
    expect(entry.execCheck!(ctx(stateWithTarget())).ok).toBe(true);
  });

  it("notWhileTargetSleeping blocks an asleep target", () => {
    const s = stateWithTarget();
    s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const entry = makeComfHandler(def({ notWhileTargetSleeping: true }));
    expect(entry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("notWhileCoSleeping blocks 陪睡中", () => {
    const s = stateWithTarget();
    s.charas[1]!.state.CFLAG[CFLAG_ID.陪睡中] = 1;
    expect(makeComfHandler(def({ notWhileCoSleeping: true })).execCheck!(ctx(s)).ok).toBe(false);
  });

  it("notWhileTargetWorking blocks 行動==5", () => {
    const s = stateWithTarget();
    s.charas[1]!.state.CFLAG[CFLAG_ID.行动] = 5;
    expect(makeComfHandler(def({ notWhileTargetWorking: true })).execCheck!(ctx(s)).ok).toBe(false);
  });

  it("requiresMasterStamina blocks when 気力<=0", () => {
    const s = stateWithTarget();
    s.master.state.BASE[BASE_ID.気力] = 0;
    expect(makeComfHandler(def({ requiresMasterStamina: true })).execCheck!(ctx(s)).ok).toBe(false);
  });

  it("notWhileTimeStopped blocks when FLAG:70 set", () => {
    const s = stateWithTarget();
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(makeComfHandler(def({ notWhileTimeStopped: true })).execCheck!(ctx(s)).ok).toBe(false);
  });

  it("minIntimacy derives 亲热 from the target's 態度 (INFO.ERB), not a stored TCVAR", () => {
    // Regression: the gate used to read the master's stored TCVAR:130, which
    // no per-turn INFO pass ever writes → it sat at 0 and blocked every touch
    // command (305/306/307/309/311…) no matter how high the relationship was.
    // Now it derives 亲热 on demand from the target's 好感度/態度, like COMF350.
    const s = stateWithTarget();
    const entry = makeComfHandler(def({ minIntimacy: 2 }));

    // A stored master TCVAR:130 is now IRRELEVANT — the target relationship
    // decides. A clean, unrelated target (好感度 0) → 態度 0 → 亲热 0 → blocked.
    s.master.state.TCVAR[TCVAR_ID.亲热] = 3; // stale/unused; must not leak through
    expect(entry.execCheck!(ctx(s)).ok).toBe(false);

    // 好感度 20000 + neutral trust → 態度 1 → 亲热 1:
    // passes minIntimacy:1…
    s.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 20000;
    expect(makeComfHandler(def({ minIntimacy: 1 })).execCheck!(ctx(s)).ok).toBe(true);
    // …but still blocks minIntimacy:2 (亲热 1 < 2).
    expect(entry.execCheck!(ctx(s)).ok).toBe(false);

    // 好感度 60000 + neutral trust → 態度 2 → 亲热 2:
    // now minIntimacy:2 passes.
    s.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 60000;
    expect(entry.execCheck!(ctx(s)).ok).toBe(true);
  });

  it("requiresFemaleTarget blocks when 性別 bit0 clear", () => {
    const s = stateWithTarget();
    s.charas[1]!.state.TALENT[2] = 0; // not female
    expect(makeComfHandler(def({ requiresFemaleTarget: true })).execCheck!(ctx(s)).ok).toBe(false);
    s.charas[1]!.state.TALENT[2] = 1; // female
    expect(makeComfHandler(def({ requiresFemaleTarget: true })).execCheck!(ctx(s)).ok).toBe(true);
  });

  it("cooldown blocks until enough game-time passed since the stamp", () => {
    const s = stateWithTarget();
    s.time.tickValue = 1000;
    s.charas[1]!.state.TCVAR[304] = 980; // stamped 20 min ago
    const entry = makeComfHandler(def({ cooldown: { tcvarId: 304, minutes: 60 } }));
    expect(entry.execCheck!(ctx(s)).ok).toBe(false); // 20 < 60
    s.charas[1]!.state.TCVAR[304] = 900; // 100 min ago
    expect(entry.execCheck!(ctx(s)).ok).toBe(true); // 100 >= 60
  });

  it("an unstamped cooldown (0) is satisfied (never fired)", () => {
    const s = stateWithTarget();
    s.time.tickValue = 1000;
    const entry = makeComfHandler(def({ cooldown: { tcvarId: 304, minutes: 60 } }));
    expect(entry.execCheck!(ctx(s)).ok).toBe(true);
  });

  it("conditional minIntimacy follows COM_ABLE313/316 time-stop, sleep, and stealth bypasses", () => {
    const s = stateWithTarget();
    s.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 20000; // 亲热 1
    const entry = makeComfHandler(def({ minIntimacyOutsideBypassStates: 2 }));
    expect(entry.execCheck!(ctx(s)).ok).toBe(false);

    // FLAG:70 skips the threshold until the target has acted during time-stop.
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(entry.execCheck!(ctx(s)).ok).toBe(true);
    s.charas[1]!.state.CFLAG[CFLAG_ID.時間停止行動] = 1;
    expect(entry.execCheck!(ctx(s)).ok).toBe(false);

    // The upstream wrapper also skips the threshold for stealth and sleep.
    s.charas[1]!.state.CFLAG[CFLAG_ID.潜伏状態] = 1;
    expect(entry.execCheck!(ctx(s)).ok).toBe(true);
    s.charas[1]!.state.CFLAG[CFLAG_ID.潜伏状態] = 0;
    s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(entry.execCheck!(ctx(s)).ok).toBe(true);
  });

  it("COMF336 reads its global TFLAG cooldown at the 45-minute boundary", () => {
    const s = stateWithTarget();
    s.master.location = "神社:居間";
    s.charas[1]!.location = "神社:居間";
    s.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 60000;
    s.time.tickValue = 1000;
    setTflag(s, TFLAG_ID.膝枕した, 956); // 44 min ago.
    const commandContext = { ...ctx(s), commandNo: 336 };

    expect(comf336HandlerEntry.execCheck!(commandContext).ok).toBe(false);
    s.time.tickValue = 1001; // Exactly 45 min after the global stamp.
    expect(comf336HandlerEntry.execCheck!(commandContext).ok).toBe(true);
  });

  it("atMasterHome passes when master is in their own initial room", () => {
    const s = stateWithTarget();
    s.homeLocation = "神社:自室";
    s.master.location = "神社:自室";
    const entry = makeComfHandler(def({ atMasterHome: true }));
    expect(entry.execCheck!(ctx(s)).ok).toBe(true);
  });

  it("atMasterHome blocks a different private room (not the player's own)", () => {
    // The old `requiresPrivateRoom: true` would let 417 昼寝 fire in any
    // 私室. The faithful upstream check (`CFLAG:MASTER:現在位置 != 311`)
    // is stricter: only the master's own room passes.
    const s = stateWithTarget();
    s.homeLocation = "神社:自室";
    s.master.location = "神社:霊夢私室"; // private, but not the master's
    const r = makeComfHandler(def({ atMasterHome: true })).execCheck!(ctx(s));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason.message).toBe("需要回到自己的房间。");
  });

  it("atMasterHome blocks a field/外出 location (not 私室 at all)", () => {
    const s = stateWithTarget();
    s.homeLocation = "神社:自室";
    s.master.location = "迷途竹林:竹林入口";
    expect(makeComfHandler(def({ atMasterHome: true })).execCheck!(ctx(s)).ok).toBe(false);
  });

  it("atMasterHome blocks when state.homeLocation is unset (safe default)", () => {
    // Upstream CFLAG:311 always exists post-NEWGAME. If a test fixture omits
    // it, the gate should block rather than spuriously allow.
    const s = stateWithTarget();
    s.master.location = "神社:自室";
    expect(makeComfHandler(def({ atMasterHome: true })).execCheck!(ctx(s)).ok).toBe(false);
  });

  it("atMasterHome falls back to master slot homeLocation when state.homeLocation is unset", () => {
    const s = stateWithTarget();
    s.master.location = "神社:自室";
    s.master.homeLocation = "神社:自室";
    expect(makeComfHandler(def({ atMasterHome: true })).execCheck!(ctx(s)).ok).toBe(true);
  });
});

// ── DAY-CYCLE §S3: an ordinary command that crosses midnight (熬夜) fires the
// day-end settlement — wages cash out, 1/day gates reset — faithful to eraTW's
// @INFO_GO_NEXTDAY (INFO.ERB:1232), which fires whenever TIME crosses a day
// boundary, not only on sleep. (Was `{ runDayEnd: false }`, commit 20e0372a.)
describe("ComfDef handler — day-end settles on a command midnight cross (S3)", () => {
  /** A def that costs `mins` of game-time (no SOURCE, no target needed). */
  function timeDef(mins: number): ComfDef {
    return {
      commandNo: 7778,
      label: "深夜活动",
      requiresTarget: false,
      timeCost: mins,
      buildSources: () => ({}),
      narration: () => "做了点什么。",
    };
  }

  it("crossing midnight cashes out wages + resets 1/day gates + narrates it", () => {
    const s = stateWithTarget();
    // 23:50 on day 0; a 30-min command lands at 00:20 next day → 1 cross.
    s.time.tickValue = 23 * 60 + 50;
    // Seed an accrued wage credit + a set 1/day gate so runDayEnd has work.
    s.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 500;
    s.flagStore[FLAG_ID.祈願内容] = 3;
    const moneyBefore = s.money;
    const entry = makeComfHandler(timeDef(30));
    const r = entry.handler(ctx(s, 0));
    // The clock crossed midnight → day-end fired exactly once.
    expect(r.state.time.dayIndex).toBe(1);
    // Wage credit cashed out to MONEY and cleared.
    expect(r.state.money).toBe(moneyBefore + 500);
    expect(r.state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER]).toBe(0);
    // 1/day gate reset.
    expect(r.state.flagStore[FLAG_ID.祈願内容]).toBe(0);
    // The wage cashout NARRATION is spliced into the command's events (R1).
    expect(r.events.some((e) => e.kind === "NARRATION" && e.text.includes("帮忙干活"))).toBe(true);
  });

  it("staying within the same day fires no day-end (no cash out, no reset)", () => {
    const s = stateWithTarget();
    s.time.tickValue = 10 * 60; // 10:00
    s.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 500;
    s.flagStore[FLAG_ID.祈願内容] = 3;
    const entry = makeComfHandler(timeDef(30)); // → 10:30, no cross
    const r = entry.handler(ctx(s, 0));
    expect(r.state.time.dayIndex).toBe(0);
    expect(r.events.some((e) => e.kind === "NARRATION" && e.text.includes("帮忙干活"))).toBe(false);
    // Wage credit + gate untouched (no day-end fired).
    expect(r.state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER]).toBe(500);
    expect(r.state.flagStore[FLAG_ID.祈願内容]).toBe(3);
  });

  it("day-end fires once per crossed midnight — a later within-day advance adds none", () => {
    const s = stateWithTarget();
    s.time.tickValue = 23 * 60 + 50; // 23:50 day 0
    s.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 500;
    const entry = makeComfHandler(timeDef(30));
    const r1 = entry.handler(ctx(s, 0)); // → 00:20 day 1: 1 cross, wage cashed
    expect(r1.state.time.dayIndex).toBe(1);
    expect(r1.state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER]).toBe(0);
    // Accrue a fresh credit, then advance again but stay within day 1
    // (mirrors 就寝 to 08:00: 00:20 → 08:00 crosses no midnight).
    r1.state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 300;
    const r2 = entry.handler(ctx(r1.state, 0)); // → 00:50 day 1: no cross
    expect(r2.state.time.dayIndex).toBe(1);
    expect(r2.state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER]).toBe(300); // not re-cashed
    expect(r2.events.some((e) => e.kind === "NARRATION" && e.text.includes("帮忙干活"))).toBe(false);
  });
});
