import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { emptyCharaSlotState, type GameState } from "../../../modernization/runtime/state/game-state.js";
import { ABL_ID, CFLAG_ID, TALENT_ID } from "../../../modernization/runtime/state/settlement.js";
import { applyKojoEffects } from "../../../modernization/runtime/kojo/effects.js";
import { setTflag, TFLAG_ID } from "../../../modernization/runtime/state/tflag.js";
import { runFallStates } from "../../../modernization/runtime/world/fall-states.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock.js";
import { createBrowserKojoRouter, type BrowserKojoBundle } from "./kojo-router.js";

const bundle = JSON.parse(readFileSync(resolve(process.cwd(), "app/game/kojo.bundle.json"), "utf8")) as BrowserKojoBundle;
const rng = { next: () => 0, int: () => 0, pick: <T>(values: readonly T[]) => values[0]! };

function stateFor(charaNum: number, callName: string, trainingResult: number): GameState {
  const state: GameState = {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 10 },
    master: { charaNum: 0, callName: "主人公", location: "测试房间", state: emptyCharaSlotState() },
    charas: {
      [charaNum]: { charaNum, callName, location: "测试房间", state: emptyCharaSlotState() },
      97: { charaNum: 97, callName: "正邪", location: "别处", state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
  setTflag(state, TFLAG_ID.SELECTCOM的分岐, trainingResult);
  return state;
}

describe("real COM416 music templates", () => {
  it("distinguishes an unwritten template from disabled and populated routes in both walks", () => {
    const router = createBrowserKojoRouter(bundle);
    const s = stateFor(1, "灵梦", 0);
    expect(router.collectInteractive!(1, 416, s, rng, []).status).toBe("not-authored");
    expect(router.collectDetailed!(1, 416, s, rng).status).toBe("not-authored");
    s.disabledKojo = { 1: true };
    expect(router.collectInteractive!(1, 416, s, rng, []).status).toBe("gated");
    const authored = stateFor(11, "魔理沙", 1);
    authored.selectedKojoVariants = { 11: "1" };
    const personal = router.collectInteractive!(11, 416, authored, rng, []);
    expect(personal.status).toBe("resolved");
    expect(personal.lines.length).toBeGreaterThan(0);
  });

  it("evaluates accompaniment for Kasen and never bypasses a real conditional script", () => {
    const router = createBrowserKojoRouter(bundle);
    const kasen = stateFor(43, "华扇", 0);
    kasen.selectedKojoVariants = { 43: "1" };
    const reaction = router.collectInteractive!(43, 416, kasen, rng, []);
    expect(reaction.status).toBe("resolved");
    expect(reaction.lines.length).toBeGreaterThan(0);
    const conditional = stateFor(16, "听众", 0);
    conditional.selectedKojoVariants = { 16: "2" };
    expect(router.collectInteractive!(16, 416, conditional, rng, []).status).toBe("gated");
    expect(router.collectDetailed!(16, 416, conditional, rng).status).toBe("gated");
  });
});

describe("real authored COM300 dialogue routes", () => {
  it.each([
    [60, "帕露西", -1],
    [62, "辉夜", 1],
    [108, "铃瑚", 1],
  ] as const)("resolves command dialogue for #%i %s", (charaNum, callName, trainingResult) => {
    const router = createBrowserKojoRouter(bundle);
    const state = stateFor(charaNum, callName, trainingResult);
    const result = router.collectDetailed!(charaNum, 300, state, rng);
    expect(result.lines.length, JSON.stringify(result)).toBeGreaterThan(0);
    expect(result.lines.every((line) => line.text.trim().length > 0)).toBe(true);
  });

  it("delivers the original conversation reward for Suwako from the rebuilt browser bundle", () => {
    const router = createBrowserKojoRouter(bundle);
    const state = stateFor(33, "诹访子", 1);
    state.charas[33]!.state.ABL[ABL_ID.親密] = 15;
    const result = router.collectDetailed!(33, 300, state, rng);
    expect(result.diagnostics).toEqual([]);
    const next = applyKojoEffects(state, result.effects);
    expect(next.items?.[402]).toBe(1);
    expect(next.charas[33]!.state.CFLAG[1005]).toBe(1);
  });

  it("delivers Reisen's robe from the rebuilt browser bundle after the introductory conversation", () => {
    const router = createBrowserKojoRouter(bundle);
    const state = stateFor(100, "玲仙", 1);
    state.charas[100]!.state.TALENT[TALENT_ID.恋慕] = 1;
    const first = router.collectDetailed!(100, 300, state, rng);
    const introduced = applyKojoEffects(state, first.effects);
    const next = router.collectDetailed!(100, 300, introduced, rng);
    expect(next.diagnostics).toEqual([]);
    expect(applyKojoEffects(introduced, next.effects).items?.[405]).toBe(1);
  });

  it("delivers Ellen's anniversary pendant after the real encounter choice, and applies its magic-study bonus", () => {
    const router = createBrowserKojoRouter(bundle);
    const state = stateFor(44, "艾伦", 1);
    state.time.season = 1;
    state.time.date = 2;
    state.master.state.CFLAG[CFLAG_ID.現在位置] = 2;
    const first = router.resolveEncounterKojoInteractive!(44, state, rng, [0]);
    expect(first.pending).toBeNull();
    const met = applyKojoEffects(state, first.effects ?? []);
    expect(met.charas[44]!.state.CFLAG[1002]).toBe(2);
    met.time.dayIndex = 125;
    met.time.tickValue = 125 * 1440 + 600;
    const target = met.charas[44]!.state;
    target.TALENT[TALENT_ID.恋人] = 1;
    target.TALENT[TALENT_ID.恋慕] = 1;
    const reward = router.collectDetailed!(44, 300, met, rng);
    expect(reward.diagnostics).toEqual([]);
    const granted = applyKojoEffects(met, reward.effects);
    expect(granted.items?.[399]).toBe(1);
    granted.charas[44]!.state.CFLAG[1007] = 1; // disciple
    const highRng = { next: () => 0.99, int: (max: number) => max - 1, pick: <T>(values: readonly T[]) => values.at(-1)! };
    const study = router.collectDetailed!(44, 412, granted, highRng);
    const withPendant = applyKojoEffects(granted, study.effects);
    const noPendant = structuredClone(granted);
    delete noPendant.items![399];
    const withoutPendant = applyKojoEffects(noPendant, router.collectDetailed!(44, 412, noPendant, highRng).effects);
    expect(withPendant.charas[44]!.state.CFLAG[1008] ?? 0).toBe((withoutPendant.charas[44]!.state.CFLAG[1008] ?? 0) + 1);
  });
});

describe("real authored EVENT 21 fall-state dialogue routes", () => {
  it("awards the water orb through normal fall-state settlement in the original mermaid variant", () => {
    const router = createBrowserKojoRouter(bundle);
    const state = stateFor(93, "若鹭姬", 1);
    state.charas[93]!.state.CFLAG[CFLAG_ID.好感度] = 1500;
    state.charas[93]!.state.CFLAG[CFLAG_ID.信頼度] = 250;
    state.charas[93]!.state.ABL[ABL_ID.親密] = 5;
    runFallStates({ state, now: () => 1, rng, router });
    expect(state.items?.[406]).toBe(1);
    runFallStates({ state, now: () => 1, rng, router });
    expect(state.items?.[406]).toBe(1);
  });
  it.each([
    [6, "露娜", "总觉得和他一起会感到安心呢"],
    [13, "大妖精", "最近，开心的事情变得多了起来"],
  ] as const)("emits #%i %s's 思慕 acquisition prose during settlement", (charaNum, callName, anchor) => {
    const router = createBrowserKojoRouter(bundle);
    const state = stateFor(charaNum, callName, 1);
    state.master.callName = "伊川";
    const target = state.charas[charaNum]!;
    target.state.CFLAG[CFLAG_ID.好感度] = 1500;
    target.state.CFLAG[CFLAG_ID.信頼度] = 250;
    target.state.ABL[ABL_ID.親密] = 5;

    const direct = router.resolveEventKojoDetailed?.(charaNum, 21, state, rng, [2]);
    expect(direct?.lines.length, JSON.stringify(direct)).toBeGreaterThan(0);
    const events = runFallStates({ state, now: () => 1, rng, router });
    const dialogue = events.filter((event) => event.kind === "DIALOGUE_LINE");

    expect(dialogue.length, JSON.stringify(events)).toBeGreaterThan(0);
    expect(dialogue.some((event) => event.text.includes(anchor))).toBe(true);
    expect(dialogue.some((event) => event.text.includes("伊川"))).toBe(true);
    expect(events.some((event) => event.kind === "NARRATION" && event.text === `${callName}变得对伊川很在意的样子…`)).toBe(true);
  });
});

describe("real authored Counter dialogue routes", () => {
  it.each([1, 13])("keeps Reimu's personal Counter:%i lines visible", (action) => {
    const router = createBrowserKojoRouter(bundle);
    const state = stateFor(1, "Reimu", 1);
    state.charas[1]!.state.TCVAR[20] = action;
    const result = router.resolveCounterKojoDetailed?.(1, action, state, rng);
    expect(result?.status, JSON.stringify(result)).toBe("resolved");
    expect(result?.lines.length, JSON.stringify(result)).toBeGreaterThan(0);
  });
  it("gates personal Counter dialogue when roleplay is enabled without the flag", () => {
    const router = createBrowserKojoRouter(bundle);
    const state = stateFor(1, "Reimu", 1);
    state.flagStore[1030] = 1;
    const result = router.resolveCounterKojoDetailed?.(1, 13, state, rng);
    expect(result?.status).toBe("gated");
    expect(result?.lines).toEqual([]);
  });
});
