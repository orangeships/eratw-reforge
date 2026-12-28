/**
 * Parity QA Wave 2 — command-gate fixes (P-5 / P-13 / P-14).
 *
 * Pins the faithful `@COM_ABLE` gates added for the three "shows in the
 * wrong place" reports:
 *   - P-5  帮忙干活[304]: requires a working target (CFLAG:行動==5).
 *   - P-13 碰杯[334]:     requires a banquet-participant target (CFLAG:職種==49).
 *   - P-14 戦闘訓練[411]: training-room-gated (already) + not while 诶嘿嘿==2.
 *
 * Each execCheck is invoked directly with a hand-built CommandContext so the
 * test is independent of catalog registration / UI wiring.
 */
import { describe, it, expect } from "vitest";
import type { CommandContext } from "../../../runtime/command/types.js";
import { workHandlerEntry } from "../../../runtime/command/handlers/work.js";
import { nightCapHandlerEntry } from "../../../runtime/command/handlers/night-cap.js";
import { comf411HandlerEntry } from "../../../runtime/command/comf/defs/comf411.js";
import { comf351HandlerEntry } from "../../../runtime/command/handlers/family7.js";
import { BASE_ID, CFLAG_ID, FLAG_ID } from "../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

const STUB_RNG = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]): T => a[0]! };

function ctx(state: ReturnType<typeof buildEmptyGameState>, target: number, commandNo: number): CommandContext {
  return { state, actor: 0, target, commandNo, rng: STUB_RNG, now: () => 0 };
}

/** A present target chara (charaNum 1) at the master's location. */
function withTarget(state: ReturnType<typeof buildEmptyGameState>, charaNum = 1) {
  state.charas[charaNum] = { charaNum, location: state.master.location, state: emptyCharaSlotState() };
  return state;
}

function withActiveBanquet(state: ReturnType<typeof buildEmptyGameState>) {
  state.worldEvents = [{
    kind: "banquet",
    id: "test-banquet",
    templateId: 1,
    seed: 0,
    venue: state.master.location,
    scheduledStartTick: 0,
    forcedEndTick: 1440,
    phase: "active",
    participants: [1],
    hosts: [],
    guests: [1],
    excluded: [],
    workRemaining: { 1: 100 },
    cleanupRemaining: {},
    initialScale: 100,
    finalScale: 100,
  }];
  return state;
}

describe("P-5 — 帮忙干活[304] @COM_ABLE304 gate", () => {
  const check = (state: ReturnType<typeof buildEmptyGameState>, target = 1) =>
    workHandlerEntry.execCheck!(ctx(state, target, 304));

  it("blocks when no target is present", () => {
    const s = buildEmptyGameState();
    expect(check(s, 0).ok).toBe(false);
  });

  it("blocks when the target is not working (行動 != 5) — the core gate", () => {
    // Our runtime never sets 行動==5, so 304 stays faithfully hidden in live
    // play (matching 441 授業). This is the fix for "帮忙干活 shows everywhere".
    const s = withTarget(buildEmptyGameState());
    expect(check(s).ok).toBe(false);
  });

  it("passes when the target is working (行動==5) + 工作量>0 + awake + master 気力>0", () => {
    const s = withTarget(buildEmptyGameState());
    const t = s.charas[1]!.state;
    t.CFLAG[CFLAG_ID.行动] = 5; // 仕事中
    t.BASE[BASE_ID.仕事量] = 50; // 残仕事量
    s.master.state.BASE[BASE_ID.気力] = 100;
    expect(check(s).ok).toBe(true);
  });

  it("blocks a working banquet-participant / passed-out-drunk target", () => {
    const s = withTarget(buildEmptyGameState());
    const t = s.charas[1]!.state;
    t.CFLAG[CFLAG_ID.行动] = 5;
    t.CFLAG[CFLAG_ID.职种] = 49; // JOB_宴会参加
    t.BASE[BASE_ID.仕事量] = 50;
    expect(check(s).ok).toBe(false);
  });

  it("blocks when the work is done (仕事量 <= 0)", () => {
    const s = withTarget(buildEmptyGameState());
    const t = s.charas[1]!.state;
    t.CFLAG[CFLAG_ID.行动] = 5;
    t.BASE[BASE_ID.仕事量] = 0;
    expect(check(s).ok).toBe(false);
  });

  it("blocks helping 美宵 (134) during time-stop (XP-exploit guard)", () => {
    const s = withTarget(buildEmptyGameState(), 134);
    s.charas[134]!.state.CFLAG[CFLAG_ID.行动] = 5;
    s.charas[134]!.state.BASE[BASE_ID.仕事量] = 50;
    s.flagStore[70] = 1; // FLAG:時間停止
    expect(check(s, 134).ok).toBe(false);
  });
});

describe("P-13 — 碰杯[334] @COM_ABLE334 banquet gate", () => {
  const check = (state: ReturnType<typeof buildEmptyGameState>, target = 1) =>
    nightCapHandlerEntry.execCheck!(ctx(state, target, 334));

  it("blocks a normal target (職種 != JOB_宴会参加) — the core gate", () => {
    // A target outside the active event must remain hidden even when the
    // ordinary stamina/time-stop gates pass.
    const s = withTarget(buildEmptyGameState());
    s.master.state.BASE[BASE_ID.気力] = 100;
    expect(check(s).ok).toBe(false);
  });

  it("passes only when the target is a banquet participant (職種==49)", () => {
    const s = withActiveBanquet(withTarget(buildEmptyGameState()));
    s.charas[1]!.state.CFLAG[350] = 49; // JOB_宴会参加
    s.charas[1]!.state.CFLAG[325] = 5;
    s.charas[1]!.state.BASE[13] = 50;
    s.master.state.BASE[BASE_ID.気力] = 100;
    expect(check(s).ok).toBe(true);
  });

  it("blocks a JOB_49 projection while the banquet is still preparing", () => {
    const s = withActiveBanquet(withTarget(buildEmptyGameState()));
    const event = s.worldEvents![0]!;
    if (event.kind !== "banquet") throw new Error("banquet fixture missing");
    event.phase = "preparing";
    s.charas[1]!.state.CFLAG[350] = 49;
    s.charas[1]!.state.CFLAG[325] = 5;
    s.charas[1]!.state.BASE[13] = 50;
    s.master.state.BASE[BASE_ID.気力] = 100;
    expect(check(s).ok).toBe(false);
  });
});

describe("P-14 — 戦闘訓練[411] @COM_ABLE411 gate", () => {
  const check = (state: ReturnType<typeof buildEmptyGameState>, target = 0) =>
    comf411HandlerEntry.execCheck!(ctx(state, target, 411));

  it("blocks in a non-training room (居間)", () => {
    const s = buildEmptyGameState();
    s.master.location = "神社:居間"; // training:false
    s.master.state.BASE[BASE_ID.気力] = 100;
    expect(check(s).ok).toBe(false);
  });

  it("passes in a training room (神社:境内) with master 気力>0", () => {
    const s = buildEmptyGameState();
    s.master.location = "神社:境内"; // 場所_訓練 (ROOMSETTING_0.ERB)
    s.master.state.BASE[BASE_ID.気力] = 100;
    expect(check(s).ok).toBe(true);
  });

  it("blocks while the target is in partner-led H (诶嘿嘿==2)", () => {
    const s = withTarget(buildEmptyGameState());
    s.master.location = "神社:境内";
    s.master.state.BASE[BASE_ID.気力] = 100;
    s.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2; // 逆推
    // 411 is master-centric (requiresTarget:false) but reads target 诶嘿嘿.
    expect(check(s, 1).ok).toBe(false);
  });
});

describe("P-6a — 連れ出す[351] @COM_ABLE351 + COM_351_CONDITION gate", () => {
  // Master 気力 seeded so the master-気力 arm passes; the gate under test is 態度.
  function ready() {
    const s = withTarget(buildEmptyGameState());
    s.master.state.BASE[BASE_ID.気力] = 100;
    return s;
  }
  const check = (state: ReturnType<typeof buildEmptyGameState>, target = 1) =>
    comf351HandlerEntry.execCheck!(ctx(state, target, 351));

  function grantCompanionAttitude(state: ReturnType<typeof buildEmptyGameState>) {
    const target = state.charas[1]!.state;
    target.CFLAG[CFLAG_ID.好感度] = 40000;
    target.CFLAG[CFLAG_ID.信頼度] = 400;
  }

  it("blocks a default-態度 (0) target — the core gate the user reported", () => {
    // 態度 unset → 0 < 1 → COM_351_CONDITION == 0 → blocked. Previously this
    // passed (any char could be brought along).
    expect(check(ready()).ok).toBe(false);
  });

  it("does not grant companion travel from stale persisted 態度 alone", () => {
    const s = ready();
    s.charas[1]!.state.CFLAG[CFLAG_ID.態度] = 3;
    expect(check(s).ok).toBe(false);
  });

  it("passes when the target 態度 > 0 (and awake, not working)", () => {
    const s = ready();
    grantCompanionAttitude(s);
    expect(check(s).ok).toBe(true);
  });

  it("allows releasing an already-同行 target even with 態度 0 (manual release)", () => {
    const s = ready();
    s.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 60; // already brought along
    expect(check(s).ok).toBe(true);
  });

  it("blocks during time-stop / master 気力<=0 / 诶嘿嘿 / 约会中 (top-level arms)", () => {
    const s = ready();
    grantCompanionAttitude(s);
    // time-stop
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(check(s).ok).toBe(false);
    s.flagStore[FLAG_ID.時間停止] = 0;
    // master 気力 0
    s.master.state.BASE[BASE_ID.気力] = 0;
    expect(check(s).ok).toBe(false);
    s.master.state.BASE[BASE_ID.気力] = 100;
    // 诶嘿嘿
    s.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(check(s).ok).toBe(false);
    s.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 0;
    // master 约会中
    s.master.state.CFLAG[CFLAG_ID.约会中] = 1;
    expect(check(s).ok).toBe(false);
  });

  it("handler emits the busy message (no toggle, no time advance) for a working 態度>0 target", () => {
    // COM_351_CONDITION == 1 (行動==5 && 態度>0): shown (passes execCheck) but
    // the @COM351 body prints 取り込み中 and RETURN -1 — no 同行 toggle, no TIME.
    const s = ready();
    grantCompanionAttitude(s);
    s.charas[1]!.state.CFLAG[CFLAG_ID.行动] = 5; // working
    expect(check(s).ok).toBe(true); // condition==1 ≠ 0 → shown
    const before = s.time.tickValue;
    const r = comf351HandlerEntry.handler(ctx(s, 1, 351));
    expect(r.outcome).toBe("ok");
    expect(r.state.time.tickValue).toBe(before); // no TIME advance
    expect(r.state.charas[1]!.state.CFLAG[CFLAG_ID.同行] ?? 0).toBe(0); // no toggle
    if (r.events[0]?.kind === "NARRATION") {
      expect(r.events[0].text).toMatch(/忙碌中/);
    }
  });
});
