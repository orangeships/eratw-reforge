/**
 * Phase 7 (Wave 1) — COMF441 授業を受ける. Chore-help family (勉強 412 sibling).
 *
 * Two layers:
 *   1. **Def-level** (via `makeComfCtx`): pins the shared-bracket 歓楽
 *      formula (identical to 412), the 信頼度管理 trust ladder, and the
 *      EXP:学習経験 grants read from `COMF441 授業を受ける.ERB`. Crucially
 *      the engagement gate is `TARGET>0 && !CFLAG:睡眠` only — 441 does
 *      NOT exclude `CFLAG:行動==5` (unlike 412); it *requires* 慧音 仕事中
 *      via execCheck instead.
 *   2. **Handler-level**: pins the full `@COM_ABLE441` execCheck gate suite
 *      (寺子屋 + 慧音 co-located + 行動==5 + time window + 気力 + 诶嘿嘿 +
 *      時間停止) and the ok-path settlement (TIME+60, DOWNBASE 50/200, EXP,
 *      信頼度管理 flagStore write).
 */
import { describe, it, expect } from "vitest";
import {
  comf441Def,
  comf441HandlerEntry,
} from "../../../../runtime/command/comf/defs/comf441.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  FLAG_ID,
  SOURCE_ID,
} from "../../../../runtime/state/settlement.js";
import { TFLAG_ID, getTflag } from "../../../../runtime/state/tflag.js";
import { makeComfCtx } from "./_ctx.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import type { CommandContext } from "../../../../runtime/command/index.js";

const STUDY_EXP = EXP_ID.学習経験;
const TERAKOYA = "人間之里:寺子屋";
const KEINE = 67;

/** Deterministic RNG (441 has no real roll — the factory's draw is unused). */
const zeroRng = {
  next: () => 0,
  int: () => 0,
  pick: <T>(a: readonly T[]) => a[0]!,
};

/**
 * Build an execCheck-eligible state: master at 寺子屋 with 気力, 慧音 (67)
 * co-located and 仕事中 (行動==5), valid class time. Overrides mutate the
 * relevant field to exercise each failing gate.
 */
function buildEligibleState(): ReturnType<typeof buildEmptyGameState> {
  const state = buildEmptyGameState();
  state.time.tickValue = 600; // 10:00 — morning class window [450,720)
  state.master.location = TERAKOYA;
  state.master.state.BASE[BASE_ID.気力] = 100;
  state.charas[KEINE] = {
    charaNum: KEINE,
    location: TERAKOYA,
    state: {
      ...emptyCharaSlotState(),
      CFLAG: { [CFLAG_ID.行动]: 5 },
    },
  };
  return state;
}

function ctx(state: ReturnType<typeof buildEligibleState>): CommandContext {
  return { state, actor: 0, target: KEINE, commandNo: 441, rng: zeroRng, now: () => 0 };
}

describe("COMF441 授業を受ける — ComfDef (def-level)", () => {
  it("params: commandNo 441, master-centric, TIME 60, DOWNBASE 50/200, no roll", () => {
    expect(comf441Def.commandNo).toBe(441);
    expect(comf441Def.requiresTarget).toBe(false);
    expect(comf441Def.timeCost).toBe(60);
    expect(comf441Def.downbase).toEqual({
      [BASE_ID.体力]: 50,
      [BASE_ID.気力]: 200,
    });
    expect(comf441Def.greatThreshold).toBe(0);
    expect(comf441Def.failThreshold).toBe(101);
  });

  // -- buildSources: identical shared-bracket 歓楽 to 412 ----------------
  it("buildSources for a clean target → 歓楽 200", () => {
    expect(comf441Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.歓楽]: 200,
    });
  });

  it("buildSources with 従順4 (chore bracket: 500 + 4*60 = 740) → 940", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.従順]: 4 } });
    expect(comf441Def.buildSources(c)).toEqual({ [SOURCE_ID.歓楽]: 940 });
  });

  it("buildSources with 従順2 + 好感度1000 (320 + favor 666) → 1186", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 2 },
      cflag: { [CFLAG_ID.好感度]: 1000 },
    });
    expect(comf441Def.buildSources(c)).toEqual({ [SOURCE_ID.歓楽]: 1186 });
  });

  // -- buildSources: the engagement gate (differs from 412) --------------
  it("buildSources is empty when no target present", () => {
    expect(comf441Def.buildSources(makeComfCtx({ hasTarget: false }))).toEqual({});
  });

  it("buildSources is empty when the target is asleep (CFLAG:睡眠)", () => {
    const c = makeComfCtx({ cflag: { [CFLAG_ID.睡眠]: 1 } });
    expect(comf441Def.buildSources(c)).toEqual({});
  });

  it("buildSources is NOT empty when target is 仕事中 (CFLAG:行動==5) — 441 inverts 412's gate", () => {
    // 441 requires 慧音 仕事中; the body gate is `!CFLAG:睡眠` only.
    const c = makeComfCtx({ cflag: { [CFLAG_ID.行动]: 5 } });
    expect(comf441Def.buildSources(c)).toEqual({ [SOURCE_ID.歓楽]: 200 });
  });

  // -- body: 信頼度管理 trust ladder + EXP:学習経験 ----------------------
  it("body alone (no target): master 学習経験 +1 only, no 信頼度管理 write", () => {
    const c = makeComfCtx({ hasTarget: false });
    comf441Def.body?.(c);
    expect(c.master.state.EXP[STUDY_EXP]).toBe(1);
    expect(getTflag(c.next, TFLAG_ID.信頼度管理)).toBe(0);
  });

  it("adds the borrowed dictionary learning bonus", () => {
    const c = makeComfCtx({ hasTarget: false });
    c.ctx.state.items = { 103: 1 };
    c.next.items = { ...c.ctx.state.items };
    comf441Def.body?.(c);
    expect(c.master.state.EXP[STUDY_EXP]).toBe(2);
    expect(c.next.items).toEqual({ 103: 1 });
  });

  it("body with equal-教養 target: master +2, target +1, 信頼度管理 = 3", () => {
    // km==kt==0: no >/<-2 branch. trust = 3 (base only).
    const c = makeComfCtx({});
    comf441Def.body?.(c);
    expect(c.master.state.EXP[STUDY_EXP]).toBe(2);
    expect(c.t.state.EXP[STUDY_EXP]).toBe(1);
    expect(getTflag(c.next, TFLAG_ID.信頼度管理)).toBe(3);
  });

  it("body when master out-teaches target (教養 5 > 0): target +2, 信頼度管理 = 5", () => {
    // km>2 → trust++; km>kt → trust++ + target+2. trust = 3+1+1 = 5.
    // master: line58 +1, line52 +1 = 2. target: line19 +2, line53 +1 = 3.
    const c = makeComfCtx({ masterAbl: { [ABL_ID.教養]: 5 }, abl: { [ABL_ID.教養]: 0 } });
    comf441Def.body?.(c);
    expect(c.master.state.EXP[STUDY_EXP]).toBe(2);
    expect(c.t.state.EXP[STUDY_EXP]).toBe(3);
    expect(getTflag(c.next, TFLAG_ID.信頼度管理)).toBe(5);
  });

  it("body when target out-teaches master (教養 0 < 5-2): master +1 bonus, 信頼度管理 = 3", () => {
    // km<kt-2 → master+1. trust = 3 (km>2? no; km>kt? no).
    // master: line58 +1, line22 +1, line52 +1 = 3. target: line53 +1 = 1.
    const c = makeComfCtx({ masterAbl: { [ABL_ID.教養]: 0 }, abl: { [ABL_ID.教養]: 5 } });
    comf441Def.body?.(c);
    expect(c.master.state.EXP[STUDY_EXP]).toBe(3);
    expect(c.t.state.EXP[STUDY_EXP]).toBe(1);
    expect(getTflag(c.next, TFLAG_ID.信頼度管理)).toBe(3);
  });
});

describe("COMF441 授業を受ける — execCheck (@COM_ABLE441 gates)", () => {
  it("eligible state → ok", () => {
    expect(comf441HandlerEntry.execCheck!(ctx(buildEligibleState()))).toEqual({ ok: true });
  });

  it("時間停止 (FLAG:70==1) → blocked", () => {
    const s = buildEligibleState();
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(comf441HandlerEntry.execCheck!(ctx(s))).toMatchObject({ ok: false });
  });

  it("not at 寺子屋 → blocked", () => {
    const s = buildEligibleState();
    s.master.location = "人間之里:中央広場";
    expect(comf441HandlerEntry.execCheck!(ctx(s))).toMatchObject({ ok: false });
  });

  it("慧音 absent → blocked", () => {
    const s = buildEligibleState();
    delete s.charas[KEINE];
    expect(comf441HandlerEntry.execCheck!(ctx(s))).toMatchObject({ ok: false });
  });

  it("慧音 not co-located → blocked", () => {
    const s = buildEligibleState();
    s.charas[KEINE]!.location = "人間之里:慧音宅";
    expect(comf441HandlerEntry.execCheck!(ctx(s))).toMatchObject({ ok: false });
  });

  it("慧音 not 仕事中 (行動 != 5) → blocked", () => {
    const s = buildEligibleState();
    s.charas[KEINE]!.state.CFLAG[CFLAG_ID.行动] = 0;
    expect(comf441HandlerEntry.execCheck!(ctx(s))).toMatchObject({ ok: false });
  });

  it("lunch break (TIME 720-780) → blocked", () => {
    const s = buildEligibleState();
    s.time.tickValue = 750;
    expect(comf441HandlerEntry.execCheck!(ctx(s))).toMatchObject({ ok: false });
  });

  it("after class (TIME >= 840) → blocked", () => {
    const s = buildEligibleState();
    s.time.tickValue = 900;
    expect(comf441HandlerEntry.execCheck!(ctx(s))).toMatchObject({ ok: false });
  });

  it("master 気力 <= 0 → blocked", () => {
    const s = buildEligibleState();
    s.master.state.BASE[BASE_ID.気力] = 0;
    expect(comf441HandlerEntry.execCheck!(ctx(s))).toMatchObject({ ok: false });
  });

  it("慧音 诶嘿嘿 (any nonzero) → blocked", () => {
    const s = buildEligibleState();
    s.charas[KEINE]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(comf441HandlerEntry.execCheck!(ctx(s))).toMatchObject({ ok: false });
  });
});

describe("COMF441 授業を受ける — handler (ok-path settlement)", () => {
  it("remains available on later days and issues at most one homework assignment per unfinished lesson", () => {
    const state = buildEligibleState();
    state.time.tickValue = 3 * 1440 + 600;
    state.time.dayIndex = 3;
    state.master.state.BASE[BASE_ID.気力] = 1000;
    expect(comf441HandlerEntry.execCheck!(ctx(state)).ok).toBe(true);
    const result = comf441HandlerEntry.handler(ctx(state));
    expect(result.state.items?.[214]).toBe(1);
    expect(result.events.some(event => event.kind === "NARRATION" && event.text.includes("布置了一份作业"))).toBe(true);
    const repeat = comf441HandlerEntry.handler(ctx(result.state));
    expect(repeat.state.items?.[214]).toBe(1);
  });
  it.each([false, true])("eligible: TIME+60, DOWNBASE 50/200, EXP grants, 信頼度管理 written, input unmutated (AI %s)", ai => {
    const state = buildEligibleState();
    if (ai) state.aiPresentationActive = true;
    const result = comf441HandlerEntry.handler(ctx(state));

    expect(result.outcome).toBe("ok");
    expect(result.state.time.tickValue).toBe(660); // 600 + 60
    // DOWNBASE 体力 50 / 気力 200 (master started 体力 0 / 気力 100).
    // SOURCE_DOWNBASE floors each depleted resource at zero offline.
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(ai ? -50 : 0);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(ai ? -100 : 0);
    // EXP: equal-教養 path → master +2, 慧音 +1.
    expect(result.state.master.state.EXP[STUDY_EXP]).toBe(2);
    expect(result.state.charas[KEINE]?.state.EXP[STUDY_EXP]).toBe(1);
    // 信頼度管理 trust ladder written (equal 教養 → 3).
    expect(getTflag(result.state, TFLAG_ID.信頼度管理)).toBe(3);
    // Settlement ran → narration mentions the lesson.
    const narration = result.events.find((e) => e.kind === "NARRATION");
    expect(narration?.kind).toBe("NARRATION");
    if (narration?.kind === "NARRATION") {
      expect(narration.text).toMatch(/一同上课/);
    }
    // Input not mutated.
    expect(state.time.tickValue).toBe(600);
    expect(state.master.state.EXP[STUDY_EXP]).toBeUndefined();
    expect(getTflag(state, TFLAG_ID.信頼度管理)).toBe(0);
  });
});
