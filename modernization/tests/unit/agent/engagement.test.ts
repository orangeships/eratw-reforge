import { describe, expect, it } from "vitest";
import {
  applyDecay,
  CHALLENGE_THRESHOLD,
  createEngagement,
  DECAY_HALF_LIFE_TICKS,
  effectiveScore,
  INCUMBENCY_BONUS,
  MAX_SIGNALS,
  recordSignal,
  SIGNAL_POINTS,
} from "../../../runtime/agent/engagement.js";

describe("createEngagement", () => {
  it("returns a zeroed engagement", () => {
    const eng = createEngagement();
    expect(eng.score).toBe(0);
    expect(eng.lastDecayTick).toBe(0);
    expect(eng.signals).toEqual([]);
  });
});

describe("recordSignal", () => {
  it("appends a signal and preserves order", () => {
    const eng = createEngagement();
    recordSignal(eng, { tick: 100, dayIndex: 0, kind: "command", points: 4, label: "test", charaNum: 1 });
    expect(eng.signals).toHaveLength(1);
    expect(eng.signals[0].tick).toBe(100);
  });

  it("trims to MAX_SIGNALS oldest-first", () => {
    const eng = createEngagement();
    for (let i = 0; i < MAX_SIGNALS + 10; i++) {
      recordSignal(eng, { tick: i, dayIndex: 0, kind: "command", points: 1, label: `s${i}`, charaNum: 1 });
    }
    expect(eng.signals).toHaveLength(MAX_SIGNALS);
    // Oldest 10 signals dropped — first retained should be tick=10
    expect(eng.signals[0].tick).toBe(10);
    expect(eng.signals[MAX_SIGNALS - 1].tick).toBe(MAX_SIGNALS + 9);
  });
});

describe("applyDecay", () => {
  it("does nothing when elapsed time is zero", () => {
    const eng = createEngagement();
    eng.score = 100;
    eng.lastDecayTick = 500;
    recordSignal(eng, { tick: 100, dayIndex: 0, kind: "command", points: 4, label: "test", charaNum: 1 });
    eng.score = 100;
    applyDecay(eng, 500);
    expect(eng.score).toBe(100);
    expect(eng.lastDecayTick).toBe(500);
  });

  it("halves score after exactly one half-life", () => {
    const eng = createEngagement();
    eng.lastDecayTick = 0;
    recordSignal(eng, { tick: 0, dayIndex: 0, kind: "command", points: 100, label: "test", charaNum: 1 });
    eng.score = 100;
    applyDecay(eng, DECAY_HALF_LIFE_TICKS);
    // e^(-ln(2) * HALF_LIFE / HALF_LIFE) = e^(-ln2) = 0.5
    expect(eng.score).toBeCloseTo(50, 5);
  });

  it("decays to roughly half after exactly one half-life from origin", () => {
    const eng = createEngagement();
    eng.lastDecayTick = 0;
    // Signal at tick 0, decay at tick HALF_LIFE
    recordSignal(eng, { tick: 0, dayIndex: 0, kind: "command", points: 8, label: "test", charaNum: 1 });
    applyDecay(eng, DECAY_HALF_LIFE_TICKS);
    expect(eng.score).toBeCloseTo(4, 5); // 8 * 0.5
  });

  it("decays a single signal correctly", () => {
    const eng = createEngagement();
    // Force a nonzero elapsed so applyDecay recomputes score.
    eng.lastDecayTick = -1;
    recordSignal(eng, { tick: 0, dayIndex: 0, kind: "date_banquet", points: 8, label: "fresh", charaNum: 1 });
    // Apply decay immediately — signal age is 0, so no decay
    applyDecay(eng, 0);
    expect(eng.score).toBeCloseTo(8, 5);

    // Advance one half-life — signal now ages by HALF_LIFE ticks
    applyDecay(eng, DECAY_HALF_LIFE_TICKS);
    expect(eng.score).toBeCloseTo(4, 5); // 8 * 0.5 = 4
  });

  it("is idempotent for the same nowTick", () => {
    const eng = createEngagement();
    eng.lastDecayTick = 0;
    recordSignal(eng, { tick: 0, dayIndex: 0, kind: "command", points: 10, label: "test", charaNum: 1 });
    applyDecay(eng, DECAY_HALF_LIFE_TICKS);
    const first = eng.score;
    applyDecay(eng, DECAY_HALF_LIFE_TICKS);
    expect(eng.score).toBe(first); // No change when called again with same tick
  });

  it("handles empty signals gracefully", () => {
    const eng = createEngagement();
    eng.lastDecayTick = 100;
    applyDecay(eng, 500);
    expect(eng.score).toBe(0);
    expect(eng.lastDecayTick).toBe(500);
  });
});

describe("effectiveScore", () => {
  it("applies incumbency bonus", () => {
    const eng = createEngagement();
    eng.score = 100;
    expect(effectiveScore(eng, true)).toBe(100 * INCUMBENCY_BONUS);
  });

  it("does not apply bonus for non-incumbents", () => {
    const eng = createEngagement();
    eng.score = 100;
    expect(effectiveScore(eng, false)).toBe(100);
  });
});

describe("signal points lookup", () => {
  it("has correct fixed point values", () => {
    expect(SIGNAL_POINTS.command).toBe(4);
    expect(SIGNAL_POINTS.dialogue).toBe(3);
    expect(SIGNAL_POINTS.date_banquet).toBe(8);
    expect(SIGNAL_POINTS.commission).toBe(8);
    expect(SIGNAL_POINTS.relation_delta).toBe(0); // dynamic
  });
});

describe("constants", () => {
  it("DECAY_HALF_LIFE_TICKS is 7 days", () => {
    expect(DECAY_HALF_LIFE_TICKS).toBe(7 * 1440);
  });

  it("CHALLENGE_THRESHOLD requires 15% improvement", () => {
    expect(CHALLENGE_THRESHOLD).toBe(1.15);
  });

  it("MAX_SIGNALS is 96", () => {
    expect(MAX_SIGNALS).toBe(96);
  });
});
