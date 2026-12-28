/**
 * Phase 7 — COMF412 勉強. Chore-help family exemplar test.
 *
 * Two layers:
 *   1. **Def-level** (via `makeComfCtx`): pins the shared-bracket 歓楽
 *      formula + the EXP:学習経験 grant logic read from
 *      `COMF412 勉強.ERB`, including the present/awake/not-working gate.
 *   2. **Handler-level** (via `makeComfHandler` + a real CommandContext):
 *      pins the factory's new master-centric/optional-target path — no
 *      crash when the player studies alone, settlement skipped, but
 *      time/downbase/EXP still applied.
 */
import { describe, it, expect } from "vitest";
import {
  comf412Def,
  comf412HandlerEntry,
} from "../../../../runtime/command/comf/defs/comf412.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  SOURCE_ID,
} from "../../../../runtime/state/settlement.js";
import { ITEM_ID } from "../../../../runtime/state/items.js";
import { defaultWeatherState } from "../../../../runtime/state/weather-state.js";
import { WEATHER_ID, COMMON_REGION } from "../../../../runtime/weather/constants.js";
import { makeComfCtx } from "./_ctx.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import type { CommandContext } from "../../../../runtime/command/index.js";
import { makeComfHandler } from "../../../../runtime/command/comf/make-comf-handler.js";
import type { ComfDef } from "../../../../runtime/command/comf/comf-def.js";

const STUDY_EXP = EXP_ID.学習経験;

/** Deterministic RNG (412 has no real roll — the factory's draw is unused). */
const zeroRng = {
  next: () => 0,
  int: () => 0,
  pick: <T>(a: readonly T[]) => a[0]!,
};

describe("COMF412 勉強 — ComfDef (def-level)", () => {
  it("params: commandNo 412, master-centric, TIME 60, no-furniture DOWNBASE, no roll", () => {
    expect(comf412Def.commandNo).toBe(412);
    expect(comf412Def.requiresTarget).toBe(false);
    expect(comf412Def.gate).toEqual({ requiresStudyRoom: true });
    const c = makeComfCtx({ hasTarget: false });
    const { timeCost, downbase } = comf412Def;
    expect(typeof timeCost === "function" ? timeCost(c) : timeCost).toBe(60);
    expect(typeof downbase === "function" ? downbase(c) : downbase).toEqual({
      [BASE_ID.体力]: 100,
      [BASE_ID.気力]: 300,
    });
    // No outcome roll: thresholds make 通常 the only reachable outcome.
    expect(comf412Def.greatThreshold).toBe(0);
    expect(comf412Def.failThreshold).toBe(101);
  });

  // -- buildSources: the shared bracket 歓楽 -----------------------------
  it("buildSources for a clean helping target → 歓楽 200", () => {
    const c = makeComfCtx({}); // hasTarget true, all 0
    expect(comf412Def.buildSources(c)).toEqual({ [SOURCE_ID.歓楽]: 200 });
  });

  it("buildSources with 従順4 (chore bracket: 500 + 4*60 = 740)", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.従順]: 4 } });
    expect(comf412Def.buildSources(c)).toEqual({ [SOURCE_ID.歓楽]: 940 });
  });

  it("buildSources with 従順2 + 好感度1000 (320 + favor 666)", () => {
    // 従順2 → 200 + 2*60 = 320; 好感度1000 → 500 + trunc(500/3)=666.
    const c = makeComfCtx({
      abl: { [ABL_ID.従順]: 2 },
      cflag: { [CFLAG_ID.好感度]: 1000 },
    });
    expect(comf412Def.buildSources(c)).toEqual({ [SOURCE_ID.歓楽]: 1186 });
  });

  it("buildSources with 好感度6000 (favor else-arm: 2000 + 200)", () => {
    const c = makeComfCtx({ cflag: { [CFLAG_ID.好感度]: 6000 } });
    expect(comf412Def.buildSources(c)).toEqual({ [SOURCE_ID.歓楽]: 2400 });
  });

  // -- buildSources: the present/awake/not-working gate ------------------
  it("buildSources is empty when no helper present (studying alone)", () => {
    expect(comf412Def.buildSources(makeComfCtx({ hasTarget: false }))).toEqual(
      {},
    );
  });

  it("buildSources is empty when the helper is asleep (CFLAG:睡眠)", () => {
    const c = makeComfCtx({ cflag: { [CFLAG_ID.睡眠]: 1 } });
    expect(comf412Def.buildSources(c)).toEqual({});
  });

  it("buildSources is empty when the helper is working (CFLAG:行动 == 5)", () => {
    const c = makeComfCtx({ cflag: { [CFLAG_ID.行动]: 5 } });
    expect(comf412Def.buildSources(c)).toEqual({});
  });

  // -- body: EXP:学習経験 grants -----------------------------------------
  it("body alone: master 学習経験 +1 only (ERB line 140)", () => {
    const c = makeComfCtx({ hasTarget: false });
    comf412Def.body?.(c);
    expect(c.master.state.EXP[STUDY_EXP]).toBe(1);
  });

  it("adds the dictionary and worksheet bonuses, consuming only the completed worksheet", () => {
    const c = makeComfCtx({ hasTarget: false });
    c.ctx.state.items = { 103: 1, 214: 1 };
    c.next.items = { ...c.ctx.state.items };
    comf412Def.body?.(c);
    expect(c.master.state.EXP[STUDY_EXP]).toBe(3);
    comf412Def.afterSettlement?.(c);
    expect(c.next.items?.[103]).toBe(1);
    expect(c.next.items?.[214] ?? 0).toBe(0);
  });

  it("body with equal-教養 helper: master +2, target +1", () => {
    // km==kt==0: no >/<-2 branch. line140 +1, lines66-67 master+1/target+1.
    const c = makeComfCtx({});
    comf412Def.body?.(c);
    expect(c.master.state.EXP[STUDY_EXP]).toBe(2);
    expect(c.t.state.EXP[STUDY_EXP]).toBe(1);
  });

  it("body when master out-teaches helper (教養 5 > 0): target +2 bonus", () => {
    // km>kt → target+2 (line36). master: line140 +1, line66 +1 = 2.
    // target: line36 +2, line67 +1 = 3.
    const c = makeComfCtx({ masterAbl: { [ABL_ID.教養]: 5 }, abl: { [ABL_ID.教養]: 0 } });
    comf412Def.body?.(c);
    expect(c.master.state.EXP[STUDY_EXP]).toBe(2);
    expect(c.t.state.EXP[STUDY_EXP]).toBe(3);
  });

  it("body when helper out-teaches master (教養 0 < 5-2): master +1 bonus", () => {
    // km<kt-2 → master+1 (line38). master: line140 +1, line38 +1, line66 +1 = 3.
    // target: line67 +1 = 1.
    const c = makeComfCtx({ masterAbl: { [ABL_ID.教養]: 0 }, abl: { [ABL_ID.教養]: 5 } });
    comf412Def.body?.(c);
    expect(c.master.state.EXP[STUDY_EXP]).toBe(3);
    expect(c.t.state.EXP[STUDY_EXP]).toBe(1);
  });
});

describe("COMF412 勉強 — handler (optional-target factory path)", () => {
  it.each([1, 2, 3])("applies desk tier %i at home and preserves the independent EXP draw elsewhere", tier => {
    const state = buildEmptyGameState();
    state.master.location = state.homeLocation = "神社:霊夢私室";
    state.items = { [ITEM_ID.榉木桌椅]: tier };
    state.master.state.BASE[BASE_ID.体力] = state.master.state.BASE[BASE_ID.気力] = 1000;
    const ctx: CommandContext = { state, actor: 0, target: 0, commandNo: 412, rng: zeroRng, now: () => 0 };
    const canStudy = () => comf412HandlerEntry.execCheck!(ctx).ok;
    expect(canStudy()).toBe(true);
    const atHome = comf412HandlerEntry.handler(ctx).state;
    expect(atHome.master.state.BASE[BASE_ID.体力]).toBe(900 + tier * 10);
    expect(atHome.master.state.BASE[BASE_ID.気力]).toBe(700 + tier * 30);
    expect(atHome.master.state.EXP[STUDY_EXP]).toBe(2);
    expect(atHome.items).toEqual(state.items);
    state.aiPresentationActive = true;
    expect(canStudy()).toBe(false);
    state.master.location = "神社:居間";
    expect(canStudy()).toBe(true);
    const ai = comf412HandlerEntry.handler(ctx).state;
    expect(ai.master.state.EXP[STUDY_EXP]).toBe(1);
    expect(ai.master.state.BASE[BASE_ID.体力]).toBe(900);
    delete state.aiPresentationActive;
    const away = comf412HandlerEntry.handler(ctx).state;
    expect(away.master.state.BASE[BASE_ID.気力]).toBe(700);
    expect(away.master.state.EXP[STUDY_EXP]).toBe(2);
  });

  it.each([[WEATHER_ID.暴雨, 30], [WEATHER_ID.大雪, 30], [WEATHER_ID.大雨, 45], [WEATHER_ID.晴, 60]])(
    "uses regional weather %i for study duration %i only offline", (weather, minutes) => {
      const state = buildEmptyGameState();
      state.master.location = "神社:居間";
      state.weather = defaultWeatherState();
      state.weather.gensokyoWeatherSystem[COMMON_REGION] = weather;
      const ctx: CommandContext = { state, actor: 0, target: 0, commandNo: 412, rng: zeroRng, now: () => 0 };
      const elapsed = () => comf412HandlerEntry.handler(ctx).state.time.tickValue - state.time.tickValue;
      expect(elapsed()).toBe(minutes);
      state.aiPresentationActive = true;
      expect(elapsed()).toBe(60);
    },
  );

  it("execCheck allows study rooms and rejects non-study private rooms", () => {
    const studyState = buildEmptyGameState();
    studyState.master.location = "神社:居間";
    expect(comf412HandlerEntry.execCheck?.({
      state: studyState,
      actor: 0,
      target: 0,
      commandNo: 412,
      rng: zeroRng,
      now: () => 0,
    }).ok).toBe(true);

    const privateState = buildEmptyGameState();
    privateState.master.location = "神社:霊夢私室";
    expect(comf412HandlerEntry.execCheck?.({
      state: privateState,
      actor: 0,
      target: 0,
      commandNo: 412,
      rng: zeroRng,
      now: () => 0,
    }).ok).toBe(false);

    const shrineYard = buildEmptyGameState();
    shrineYard.master.location = "神社:境内";
    expect(comf412HandlerEntry.execCheck?.({
      state: shrineYard,
      actor: 0,
      target: 0,
      commandNo: 412,
      rng: zeroRng,
      now: () => 0,
    }).ok).toBe(false);

    const villageStudy = buildEmptyGameState();
    villageStudy.master.location = "人間之里:寺子屋";
    expect(comf412HandlerEntry.execCheck?.({
      state: villageStudy,
      actor: 0,
      target: 0,
      commandNo: 412,
      rng: zeroRng,
      now: () => 0,
    }).ok).toBe(true);

    const villageStreet = buildEmptyGameState();
    villageStreet.master.location = "人間之里:中央広場";
    expect(comf412HandlerEntry.execCheck?.({
      state: villageStreet,
      actor: 0,
      target: 0,
      commandNo: 412,
      rng: zeroRng,
      now: () => 0,
    }).ok).toBe(false);
  });

  it("studying alone (target=0): no crash, time+downbase+EXP, no settlement events", () => {
    const state = buildEmptyGameState();
    state.time.tickValue = 0;
    const ctx: CommandContext = {
      state,
      actor: 0,
      target: 0, // resolver default — no helper
      commandNo: 412,
      rng: zeroRng,
      now: () => 1700000000000,
    };

    const result = comf412HandlerEntry.handler(ctx);

    expect(result.outcome).toBe("ok");
    // Time + DOWNBASE on master.
    expect(result.state.time.tickValue).toBe(60);
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(-100);
    // 気力: master now starts at 100 (buildEmptyGameState seeds 気力 so the
    // faithful 気力>0 gates pass); 勉強 drains 300 → 100 - 300 = -200.
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(-200);
    // Master EXP still granted (ERB line 140).
    expect(result.state.master.state.EXP[STUDY_EXP]).toBe(1);
    // No SOURCE settlement / dialogue — only the NARRATION line.
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.kind).toBe("NARRATION");
    if (result.events[0]?.kind === "NARRATION") {
      expect(result.events[0].text).toMatch(/独自一人学习/);
    }
    // Input not mutated.
    expect(state.time.tickValue).toBe(0);
    expect(state.master.state.EXP[STUDY_EXP]).toBeUndefined();
  });

  it("studying with a present helper: settlement runs + both gain EXP", () => {
    const state = buildEmptyGameState();
    state.time.tickValue = 0;
    state.charas[1] = {
      charaNum: 1,
      location: "0",
      state: { ...emptyCharaSlotState() }, // awake, not working, 教養 0
    };
    const ctx: CommandContext = {
      state,
      actor: 0,
      target: 1,
      commandNo: 412,
      rng: zeroRng,
      now: () => 0,
    };

    const result = comf412HandlerEntry.handler(ctx);

    expect(result.outcome).toBe("ok");
    expect(result.state.time.tickValue).toBe(60);
    // EXP: master +2, target +1 (equal 教養 path).
    expect(result.state.master.state.EXP[STUDY_EXP]).toBe(2);
    expect(result.state.charas[1]?.state.EXP[STUDY_EXP]).toBe(1);
    // Settlement ran → narration mentions the helper.
    const narration = result.events.find((e) => e.kind === "NARRATION");
    expect(narration?.kind).toBe("NARRATION");
    if (narration?.kind === "NARRATION") {
      expect(narration.text).toMatch(/一同学习/);
    }
  });
});

describe("makeComfHandler — function-valued timeCost/downbase", () => {
  // Exercise both factory hooks independently of the actual study formulas.
  const def: ComfDef = {
    commandNo: 99901,
    label: "synthetic",
    requiresTarget: false,
    greatThreshold: 0,
    failThreshold: 101,
    timeCost: (c) => (c.mAbl(ABL_ID.教養) > 0 ? 30 : 60),
    downbase: (c) => ({ [BASE_ID.体力]: c.hasTarget ? 10 : 20 }),
    buildSources: () => ({}),
    narration: () => "synthetic",
  };
  const handler = makeComfHandler(def).handler;

  it("resolves timeCost from state (教養>0 → 30 min)", () => {
    const state = buildEmptyGameState();
    state.master.state.ABL[ABL_ID.教養] = 5;
    const ctx: CommandContext = {
      state, actor: 0, target: 0, commandNo: 99901, rng: zeroRng, now: () => 0,
    };
    expect(handler(ctx).state.time.tickValue).toBe(30);
  });

  it("resolves downbase from state (no target → 体力 -20)", () => {
    const state = buildEmptyGameState();
    const ctx: CommandContext = {
      state, actor: 0, target: 0, commandNo: 99901, rng: zeroRng, now: () => 0,
    };
    expect(handler(ctx).state.master.state.BASE[BASE_ID.体力]).toBe(-20);
  });
});
