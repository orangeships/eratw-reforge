/**
 * Slice C1 — `@JUEL_CHECK` + `@DENIAL_CHECK` day-end convert.
 * Numbers hand-computed against `PALAMLV[]`.
 */

import { describe, it, expect } from "vitest";
import {
  juelCheck,
  denialCheck,
  juelPalamValue,
} from "../../../runtime/state/juel-check.js";
import { runJuelCheckNarrated } from "../../../runtime/world/juel-check-flow.js";
import { juelOf, JUEL_DENIAL } from "../../../runtime/state/juel.js";
import { PALAM_ID } from "../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

describe("juelPalamValue (AFTERTRA.ERB:695-731 ladder)", () => {
  // PALAMLV ladder (settlement.ts:1218+):
  //   [0,1,10,30,100,500,1000,2000,3000,5000,8000,12000,25000,40000,60000,100000,150000,400000]
  // Indexed so PALAMLV[1]=1, PALAMLV[1]*3=3, PALAMLV[2]=10, …, PALAMLV[14]=100000.
  it("PALAM→level ladder matches AFTERTRA.ERB:695-730 (engine-standard PALAMLV)", () => {
    // Engine PALAMLV (settlement.ts:1218, 初期設定.ERB:80):
    //   [0,100,500,3000,10000,30000,60000,100000,150000,250000,
    //    400000,600000,900000,1500000,3000000,5000000]
    // AFTERTRA ladder maps PALAM ranges to jewel values; the levels are
    // what `JUEL_CHECK` banks as a getGrade reading (AFTERTRA:695-729).
    const ladder: Array<[number, number]> = [
      [0, 0],           // < 100 = PALAMLV[1]
      [100, 1],         // < 300 = *3 half-rung
      [300, 2],         // < 500 = PALAMLV[2]
      [500, 10],        // < 1500 = *3 half-rung
      [1500, 20],       // < 3000 = PALAMLV[3]
      [3000, 100],      // < 6000 = *2 half-rung
      [6000, 200],      // < 10000 = PALAMLV[4]
      [10000, 1000],    // < 30000 = PALAMLV[5]
      [30000, 2000],    // < 60000 = PALAMLV[6]
      [60000, 3000],    // < 100000 = PALAMLV[7]
      [100000, 5000],   // < 150000 = PALAMLV[8]
      [150000, 8000],   // < 250000 = PALAMLV[9]
      [250000, 12000],  // < 400000 = PALAMLV[10]
      [400000, 25000],  // < 600000 = PALAMLV[11]
      [600000, 40000],  // < 900000 = PALAMLV[12]
      [900000, 60000],  // < 1500000 = PALAMLV[13]
      [1_500_000, 100000], // < 3000000 = PALAMLV[14]
      [3_000_000, 150000], // ≥ PALAMLV[14] → AFTERTRA fallback (line 729-730)
      [50_000_000, 150000],
    ];
    for (const [p, expected] of ladder) {
      expect(juelPalamValue(p)).toBe(expected);
    }
  });
});

describe("juelCheck (AFTERTRA.ERB:690-810) — per-PALAM ladder grant", () => {
  it("快感系 adds EX[n]*1000 on top of the level value", () => {
    const st = emptyCharaSlotState();
    st.PALAM = { [PALAM_ID.快Ｃ]: 6000 }; // level 200 (PER ladder)
    st.EX = { 0: 5 }; // EX 快Ｃ = 5 → +5000
    juelCheck(st);
    expect(juelOf(st, PALAM_ID.快Ｃ)).toBe(5200);
  });

  it("30-32 (反感/不快/抑鬱) feed JUEL:100 only", () => {
    const st = emptyCharaSlotState();
    st.PALAM = {
      [PALAM_ID.反感]: 10000, // level 1000
      [PALAM_ID.不快]: 10000, // 1000
      [PALAM_ID.抑鬱]: 10000, // 1000
    };
    juelCheck(st);
    expect(juelOf(st, JUEL_DENIAL)).toBe(3000);
    expect(juelOf(st, PALAM_ID.反感)).toBe(0);
    expect(juelOf(st, PALAM_ID.不快)).toBe(0);
    expect(juelOf(st, PALAM_ID.抑鬱)).toBe(0);
  });

  it("潤滑 (id 9) does not bank a JUEL", () => {
    const st = emptyCharaSlotState();
    st.PALAM = { [PALAM_ID.潤滑]: 10000 };
    st.EX = { 9: 10 };
    juelCheck(st);
    expect(juelOf(st, PALAM_ID.潤滑)).toBe(0);
  });

  it("ordinary 在意系 (恭順/欲情/屈服) bank the level value once", () => {
    const st = emptyCharaSlotState();
    // Pick values that land on strictly-in-bracket tests (the upstream
    // ELSEIF ladder is strict `<`, so values exactly equal to PALAMLV[i]
    // fall through to the next bracket).
    st.PALAM = {
      [PALAM_ID.恭順]: 99999, // < 100000 → level 3000
      [PALAM_ID.欲情]: 249999, // < 250000 → level 8000
      [PALAM_ID.屈服]: 149999, // < 150000 → level 5000
    };
    juelCheck(st);
    expect(juelOf(st, PALAM_ID.恭順)).toBe(3000);
    expect(juelOf(st, PALAM_ID.欲情)).toBe(8000);
    expect(juelOf(st, PALAM_ID.屈服)).toBe(5000);
  });
});

describe("denialCheck (AFTERTRA.ERB:811-851)", () => {
  it("empty denial → no-op", () => {
    const st = emptyCharaSlotState();
    st.JUEL = { [JUEL_DENIAL]: 0, [PALAM_ID.恭順]: 1000 };
    expect(denialCheck(st)).toEqual({ drainedFrom1: 0, drainedFrom2: 0 });
    expect(juelOf(st, PALAM_ID.恭順)).toBe(1000);
  });

  it("denial 100 + 恭順 100 — geometric /2 drain consumes both piles to 0", () => {
    const st = emptyCharaSlotState();
    st.JUEL = { [JUEL_DENIAL]: 100, [PALAM_ID.恭順]: 100, [PALAM_ID.欲情]: 0 };
    // Each iteration: drain = min(denial/2, fuel). Both piles walk /2 in
    // lock-step until one hits 0; with equal start values, total drain
    // is 100 (full) and both end at 0.
    expect(denialCheck(st)).toEqual({ drainedFrom1: 100, drainedFrom2: 0 });
    expect(juelOf(st, JUEL_DENIAL)).toBe(0);
    expect(juelOf(st, PALAM_ID.恭順)).toBe(0);
  });

  it("denial exhausted before fuel: leaves fuel unchanged", () => {
    const st = emptyCharaSlotState();
    st.JUEL = { [JUEL_DENIAL]: 1000, [PALAM_ID.恭順]: 2000 };
    expect(denialCheck(st).drainedFrom1).toBe(1000);
    expect(juelOf(st, JUEL_DENIAL)).toBe(0);
    expect(juelOf(st, PALAM_ID.恭順)).toBe(1000);
  });

  it("second loop moves leftover denial into family-2 PILE", () => {
    const st = emptyCharaSlotState();
    st.JUEL = {
      [JUEL_DENIAL]: 800,
      [PALAM_ID.恭順]: 100, // family-1 small; exhausts on iter 1
      [PALAM_ID.欲情]: 0,
      [PALAM_ID.屈服]: 0,
      [PALAM_ID.恭順]: 100,
      [PALAM_ID.恥情]: 5000, // family-2
    };
    const r = denialCheck(st);
    // Loop 1 fully drains 100 family-1 PILE → denial 800-100=700.
    expect(r.drainedFrom1).toBe(100);
    // Loop 2 geometric /2 against 5000 → drains 700 fully.
    expect(r.drainedFrom2).toBe(700);
    expect(juelOf(st, JUEL_DENIAL)).toBe(0);
    expect(juelOf(st, PALAM_ID.恭順)).toBe(0);
    expect(juelOf(st, PALAM_ID.恥情)).toBe(4300);
  });

  it("denial 1 floors to 1 (the upstream `否定 == 1 ? 1` branch)", () => {
    const st = emptyCharaSlotState();
    st.JUEL = { [JUEL_DENIAL]: 1, [PALAM_ID.恭順]: 100 };
    expect(denialCheck(st).drainedFrom1).toBe(1);
    expect(juelOf(st, JUEL_DENIAL)).toBe(0);
    expect(juelOf(st, PALAM_ID.恭順)).toBe(99);
  });
});

describe("runJuelCheckNarrated — MASTER included (AFTERTRA.ERB:665 `FOR 0,CHARANUM`)", () => {
  it("banks the master's PALAM→JUEL and labels the narration 主人", () => {
    const state = buildEmptyGameState();
    state.master.callName = "主人";
    state.master.state.PALAM = { [PALAM_ID.快Ｃ]: 6000 }; // level 200
    state.master.state.EX = { 0: 5 }; // 快Ｃ EX +5000
    const events = runJuelCheckNarrated(state, { now: () => 0 });
    expect(juelOf(state.master.state, PALAM_ID.快Ｃ)).toBe(5200);
    expect(events.some((e) => e.kind === "NARRATION" && /主人/.test(e.text))).toBe(true);
  });

  it("NPC banking still works alongside the master (regression)", () => {
    const state = buildEmptyGameState();
    state.master.state.PALAM = {};
    state.charas[1] = {
      charaNum: 1,
      callName: "灵梦",
      location: "",
      state: emptyCharaSlotState(),
    };
    state.charas[1]!.state.PALAM = { [PALAM_ID.快Ｃ]: 6000 };
    state.charas[1]!.state.EX = { 0: 5 };
    runJuelCheckNarrated(state, { now: () => 0 });
    expect(juelOf(state.charas[1]!.state, PALAM_ID.快Ｃ)).toBe(5200);
  });
});
