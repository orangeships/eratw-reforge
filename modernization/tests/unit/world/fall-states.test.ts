/**
 * Slice C3 — EVENTTURNEND fall-state / one-shot talent acquisition.
 * These tests pin the value-layer ids that the draft most easily drifts on:
 * 子宮口開発経験=57, 演奏経験=79, 子宮口性感=78, 音楽知識=161,
 * 音感=162, and MARK:反発刻印=3.
 */

import { describe, it, expect } from "vitest";
import { finishPlayerSleep } from "../../../runtime/command/handlers/sleep.js";
import { createRng } from "../../../runtime/command/rng.js";
import {
  ABL_ID,
  CFLAG_ID,
  EXP_ID,
  FLAG_ID,
  MARK_ID,
  PALAM_ID,
  TCVAR_ID,
  TALENT_ID,
} from "../../../runtime/state/settlement.js";
import { juelAdd } from "../../../runtime/state/juel.js";
import { MUSIC_SCORES, ownsMusicScore } from "../../../runtime/state/music-scores.js";
import {
  emptyCharaSlotState,
  type CharaSlot,
  type GameState,
} from "../../../runtime/state/index.js";
import {
  FALL_STATE_LOVE,
  FALL_STATE_YEARNING,
  FALL_STATE_DEEP_LOVE,
  computeFallStates,
  runFallStates,
} from "../../../runtime/world/fall-states.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

const NOW = () => 1_700_000_000_000;

function makeSlot(charaNum: number, name = `角色${charaNum}`): CharaSlot {
  return {
    charaNum,
    callName: name,
    location: "神社:居間",
    homeLocation: "神社:居間",
    state: emptyCharaSlotState(),
  };
}

function makeState(slots: CharaSlot[] = []): GameState {
  const state = buildEmptyGameState();
  state.time = { tickValue: 1440 + 480, dayIndex: 1, hourOfDay: 8, date: 2, season: 1 };
  state.master = {
    charaNum: 0,
    callName: "主人公",
    location: "神社:居間",
    homeLocation: "神社:居間",
    state: emptyCharaSlotState(),
  };
  state.charas = {};
  for (const slot of slots) state.charas[slot.charaNum] = slot;
  return state;
}

function run(state: GameState) {
  return runFallStates({ state, now: NOW, rng: createRng(0) });
}

describe("fall-states constants", () => {
  it("pins C3 ids to the glossary / source ids", () => {
    expect(EXP_ID.子宮口開発経験).toBe(57);
    expect(EXP_ID.演奏経験).toBe(79);
    expect(TALENT_ID.子宮口性感).toBe(78);
    expect(TALENT_ID.音楽知識).toBe(161);
    expect(TALENT_ID.音感).toBe(162);
    expect(MARK_ID.反発刻印).toBe(3);
  });
});

describe("computeFallStates / runFallStates — fall-state acquisition", () => {
  it("upgrades to deep love only with all original relationship and experience thresholds", () => {
    const partner = makeSlot(1, "恋人");
    const st = partner.state;
    st.TALENT[TALENT_ID.恋慕] = 1;
    st.TALENT[TALENT_ID.恋人] = 1;
    st.CFLAG[CFLAG_ID.好感度] = 40000;
    st.CFLAG[CFLAG_ID.信頼度] = 5000;
    st.ABL[ABL_ID.親密] = 20;
    st.EXP[EXP_ID.デート経験] = 500;
    st.EXP[EXP_ID.愛情経験] = 150;
    const state = makeState([partner]);
    expect(computeFallStates(st) & FALL_STATE_DEEP_LOVE).toBe(0);
    st.EXP[EXP_ID.デート経験] = 850;
    st.MARK[MARK_ID.反発刻印] = 1;
    expect(computeFallStates(st) & FALL_STATE_DEEP_LOVE).toBe(0);
    st.MARK[MARK_ID.反発刻印] = 0;
    expect(computeFallStates(st) & FALL_STATE_DEEP_LOVE).not.toBe(0);
    const result = run(state);
    expect(st.TALENT[TALENT_ID.恋慕]).toBe(2);
    expect(result.some(event => event.kind === "NARRATION" && event.text.includes("爱恋"))).toBe(true);
    expect(computeFallStates(st) & FALL_STATE_DEEP_LOVE).toBe(0);
  });
  it("writes the event-start flag instead of 開始時間 when recruiting a lover", () => {
    const lover = makeSlot(1, "恋人候補");
    lover.state.TALENT[TALENT_ID.恋慕] = 1;
    lover.state.EXP[EXP_ID.愛情経験] = 200;
    const state = makeState([lover]);

    run(state);

    expect(state.flagStore[FLAG_ID.SYS_EVENT起動FLAG]).toBe(3);
    expect(state.flagStore[FLAG_ID.開始時間]).toBeUndefined();
  });

  it("NPC with the 思慕 gates gains 思慕", () => {
    const reimu = makeSlot(1, "霊夢");
    reimu.state.CFLAG[CFLAG_ID.好感度] = 1500;
    reimu.state.CFLAG[CFLAG_ID.信頼度] = 250;
    reimu.state.ABL[ABL_ID.親密] = 5;
    const state = makeState([reimu]);
    state.master.callName = "伊川";

    expect(computeFallStates(reimu.state) & FALL_STATE_YEARNING).not.toBe(0);
    const events = run(state);

    expect(reimu.state.TALENT[TALENT_ID.思慕]).toBe(1);
    expect(events.some((e) => e.kind === "NARRATION" && e.text === "霊夢变得对伊川很在意的样子…")).toBe(true);
    expect(events.some((e) => "text" in e && e.text.includes("主人"))).toBe(false);
    expect(events.some((e) => e.kind === "NARRATION" && e.text.includes("获得了[思慕]"))).toBe(true);
  });

  it("NPC with the 恋慕 gates upgrades directly to 恋慕", () => {
    const reimu = makeSlot(1, "霊夢");
    reimu.state.CFLAG[CFLAG_ID.好感度] = 3000;
    reimu.state.CFLAG[CFLAG_ID.信頼度] = 700;
    reimu.state.ABL[ABL_ID.親密] = 10;
    const state = makeState([reimu]);

    expect(computeFallStates(reimu.state) & FALL_STATE_LOVE).not.toBe(0);
    run(state);

    expect(reimu.state.TALENT[TALENT_ID.恋慕]).toBe(1);
    expect(reimu.state.TALENT[TALENT_ID.思慕]).toBe(0);
    expect(MUSIC_SCORES.some(score => score.conditions.includes(1004) && ownsMusicScore(state, score.id))).toBe(true);
  });

  it("MARK:反発刻印 blocks 恋慕 while still allowing lower 思慕", () => {
    const reimu = makeSlot(1, "霊夢");
    reimu.state.CFLAG[CFLAG_ID.好感度] = 3000;
    reimu.state.CFLAG[CFLAG_ID.信頼度] = 700;
    reimu.state.ABL[ABL_ID.親密] = 10;
    reimu.state.MARK[MARK_ID.反発刻印] = 1;
    const state = makeState([reimu]);

    run(state);

    expect(reimu.state.TALENT[TALENT_ID.恋慕] ?? 0).toBe(0);
    expect(reimu.state.TALENT[TALENT_ID.思慕]).toBe(1);
  });
});

describe("runFallStates — one-shot talents", () => {
  it("接吻経験 + M感覚 grants the real 接吻魔 talent id", () => {
    const reimu = makeSlot(1, "霊夢");
    reimu.state.EXP[EXP_ID.接吻経験] = 301;
    reimu.state.ABL[ABL_ID.Ｍ感覚] = 6;
    const state = makeState([reimu]);

    run(state);

    expect(reimu.state.TALENT[TALENT_ID.接吻魔]).toBe(1);
    expect(reimu.state.TALENT[87] ?? 0).toBe(0);
  });

  it("子宮口開発経験 57 grants 子宮口性感 78, not the old draft ids", () => {
    const reimu = makeSlot(1, "霊夢");
    reimu.state.EXP[EXP_ID.子宮口開発経験] = 51;
    const state = makeState([reimu]);

    run(state);

    expect(reimu.state.TALENT[TALENT_ID.子宮口性感]).toBe(1);
    expect(reimu.state.EXP[82] ?? 0).toBe(0);
    expect(reimu.state.TALENT[89] ?? 0).toBe(0);
  });

  it("演奏経験 79 grants 音楽知識 161", () => {
    const reimu = makeSlot(1, "霊夢");
    reimu.state.EXP[EXP_ID.演奏経験] = 1000;
    reimu.state.ABL[ABL_ID.技巧] = 4;
    const state = makeState([reimu]);

    run(state);

    expect(reimu.state.TALENT[TALENT_ID.音楽知識]).toBe(1);
    expect(reimu.state.TALENT[91] ?? 0).toBe(0);
  });

  it("master gets one-shot talents but is skipped by the fall-state FSM", () => {
    const state = makeState();
    state.master.state.EXP[EXP_ID.接吻経験] = 301;
    state.master.state.ABL[ABL_ID.Ｍ感覚] = 6;
    state.master.state.CFLAG[CFLAG_ID.好感度] = 3000;
    state.master.state.CFLAG[CFLAG_ID.信頼度] = 700;
    state.master.state.ABL[ABL_ID.親密] = 10;

    run(state);

    expect(state.master.state.TALENT[TALENT_ID.接吻魔]).toBe(1);
    expect(state.master.state.TALENT[TALENT_ID.思慕] ?? 0).toBe(0);
    expect(state.master.state.TALENT[TALENT_ID.恋慕] ?? 0).toBe(0);
  });
});

describe("runFallStates — EVENTTURNEND tail state", () => {
  it("心情不快 decrements and rebounds to 1 when 反発刻印 is present", () => {
    const reimu = makeSlot(1, "霊夢");
    reimu.state.CFLAG[CFLAG_ID.心情不快] = 1;
    reimu.state.MARK[MARK_ID.反発刻印] = 1;
    const state = makeState([reimu]);

    run(state);

    expect(reimu.state.CFLAG[CFLAG_ID.心情不快]).toBe(1);
  });

  it("漏尿癖 uses FLAG:おもらし有効 and the real talent id", () => {
    const reimu = makeSlot(1, "霊夢");
    reimu.state.EXP[EXP_ID.放尿経験] = 101;
    const state = makeState([reimu]);
    state.flagStore[FLAG_ID.おもらし有効] = 1;

    run(state);

    expect(reimu.state.TALENT[TALENT_ID.漏尿癖]).toBe(1);
    expect(reimu.state.TALENT[90] ?? 0).toBe(0);
  });
});

describe("finishPlayerSleep integration — D display position", () => {
  it("splices fall-state events after ABLUP and before day-end money in nightReport", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:霊夢私室";
    state.time = { tickValue: 1300, dayIndex: 0, hourOfDay: 21, date: 1, season: 1 };
    state.sleepSession = { startedAtTick: 1300, requestedWakeMinute: 480, forced: false };
    const reimu = makeSlot(1, "霊夢");
    reimu.state.CFLAG[CFLAG_ID.好感度] = 1500;
    reimu.state.CFLAG[CFLAG_ID.信頼度] = 250;
    reimu.state.ABL[ABL_ID.親密] = 4;
    juelAdd(reimu.state, PALAM_ID.好意, 1_000_000);
    state.charas[1] = reimu;
    state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER] = 500;

    const events = finishPlayerSleep(state, NOW, undefined, createRng(1));
    const report = state.nightReport ?? [];
    const ablupIndex = report.findIndex((e) => e.kind === "NARRATION" && e.text.includes("親密 LVUP"));
    const fallIndex = report.findIndex((e) => e.kind === "NARRATION" && e.text.includes("获得了[思慕]"));
    const wageIndex = report.findIndex((e) => e.kind === "NARRATION" && e.text.includes("帮忙干活"));

    expect(ablupIndex).toBeGreaterThanOrEqual(0);
    expect(fallIndex).toBeGreaterThan(ablupIndex);
    expect(wageIndex).toBeGreaterThan(fallIndex);
    expect(report.some((e) => e.kind === "NARRATION" && e.text.startsWith("睡了 "))).toBe(false);
    expect(events.some((e) => e.kind === "NARRATION" && e.text.startsWith("睡了 "))).toBe(true);
  });
});
