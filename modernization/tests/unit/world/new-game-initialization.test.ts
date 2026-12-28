import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { juelAdd } from "../../../runtime/state/juel.js";
import { ABL_ID, EXP_ID, PALAM_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import {
  runNewGameInitialLevelSync,
  runSourceAblup,
  setMinimumStartingExperience,
} from "../../../runtime/world/new-game-initialization.js";

const NOW = () => 1234;

describe("@INIT_STARTINGLV one-shot bridge", () => {
  it("raises imported life-skill EXP to the minimum implied by current ABL", () => {
    const state = buildEmptyGameState();
    state.master.state.ABL[ABL_ID.清扫技能] = 2;
    state.master.state.EXP[EXP_ID.清掃経験] = 1;
    setMinimumStartingExperience(state.master);
    expect(state.master.state.EXP[EXP_ID.清掃経験]).toBe(50); // EXPLV:4
  });

  it("runs the recurring SOURCE_ABLUP life-skill pass once per call", () => {
    const state = buildEmptyGameState();
    state.master.callName = "主人公";
    state.master.state.EXP[EXP_ID.戦闘経験] = 21; // > EXPLV:(0+3) = 20
    const first = runSourceAblup(state, { now: NOW });
    expect(state.master.state.ABL[ABL_ID.战斗能力]).toBe(1);
    expect(first.some((event) => event.text.includes("战斗能力变成了LV1"))).toBe(true);
    runSourceAblup(state, { now: NOW });
    expect(state.master.state.ABL[ABL_ID.战斗能力]).toBe(1); // 21 is not > EXPLV:4
  });

  it("repairs kissless state and includes MASTER in the opening jewel ABLUP", () => {
    const state = buildEmptyGameState();
    juelAdd(state.master.state, PALAM_ID.好意, 50);
    const events = runNewGameInitialLevelSync(state, { now: NOW });
    expect(state.master.state.TALENT[TALENT_ID.キス未経験]).toBe(1);
    expect(state.master.state.ABL[ABL_ID.親密]).toBe(1);
    expect(events[0]?.text).toBe("正在匹配经验与能力等级……");
    expect(events.some((event) => event.text.includes("親密 LVUP"))).toBe(true);
  });
});
