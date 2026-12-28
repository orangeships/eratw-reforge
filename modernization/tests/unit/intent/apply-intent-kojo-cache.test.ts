/**
 * Phase 6D — applyIntent + KojoCache end-to-end (M2.5).
 *
 * The full lazy path: real `kojo-index.json` + real eraTW ERB files,
 * wired through `createKojoRuntime` → `configureIntent` → `applyIntent`
 * → `resolveCommand` → handler → `KojoCache.collect`.
 *
 * Proves M2.5: ANY present chara executing a ported command (会話/頭撫)
 * gets that chara's own reaction lines, with the player-visible name
 * tokens resolved to the real callName (no hardcoded "灵梦", no raw
 * `%CALLNAME%`). Skipped if the index or ERB subtree is missing.
 */

import { describe, it, expect, beforeAll } from "vitest";
import { existsSync } from "node:fs";
import { applyIntent, configureIntent } from "../../../runtime/intent/index.js";
import {
  createKojoRuntime,
  defaultIndexPath,
  defaultProjectRoot,
} from "../../../runtime/kojo/node-index.js";
import { CommandCatalog } from "../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../runtime/command/handlers/index.js";
import { finishPlayerSleep } from "../../../runtime/command/handlers/sleep.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";
import type { AgentIntent, ObservationEvent } from "../../../schemas/types.js";

const hasIndex = existsSync(defaultIndexPath());
const hasProject = existsSync(defaultProjectRoot());

/** A state with `charaNum` present alongside the master at the shrine.
 *  Master 気力 + target relationship seeded so the faithful @COM_ABLE gates
 *  (気力>0; 309 needs derived 亲热>=1) pass. */
function makeMaster() {
  const s = emptyCharaSlotState();
  s.BASE[1] = 88; // 気力
  return s;
}
function stateWith(charaNum: number): GameState {
  const targetState = emptyCharaSlotState();
  targetState.CFLAG[CFLAG_ID.好感度] = 60000;
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社:居間", state: makeMaster() },
    charas: {
      [charaNum]: { charaNum, location: "神社:居間", state: targetState },
    },
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

function issue(commandNo: number, target: number): AgentIntent {
  return { kind: "ISSUE_COMMAND", actor: 0, commandNo, target };
}

const dialogueLines = (events: ReadonlyArray<ObservationEvent>) =>
  events.filter((e): e is Extract<ObservationEvent, { kind: "DIALOGUE_LINE" }> =>
    e.kind === "DIALOGUE_LINE");

const narration = (events: ReadonlyArray<ObservationEvent>) =>
  events.find((e): e is Extract<ObservationEvent, { kind: "NARRATION" }> =>
    e.kind === "NARRATION");

describe.skipIf(!hasIndex || !hasProject)("applyIntent + KojoCache (M2.5)", () => {
  beforeAll(() => {
    const { cache, callNames } = createKojoRuntime();
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);
    configureIntent({ catalog, dialogueRouter: cache, callNames });
  });

  it("会話 (300) emits 霊夢's own lines, name tokens resolved", () => {
    const r = applyIntent(stateWith(1), issue(300, 1));
    const lines = dialogueLines(r.appended);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect(l.charaNum).toBe(1);
      expect(l.text.length).toBeGreaterThan(0);
      expect(l.text).not.toContain("%CALLNAME");
      expect(l.text).not.toContain("[CALLNAME");
    }
    // Handler NARRATION names the player + target, no raw tokens.
    const n = narration(r.appended);
    expect(n?.text).toContain("灵梦");
    expect(n?.text).not.toContain("%CALLNAME");
  });

  it("頭撫 (309) emits a DIALOGUE_LINE for 霊夢", () => {
    const r = applyIntent(stateWith(1), issue(309, 1));
    expect(dialogueLines(r.appended).length).toBeGreaterThan(0);
  });

  it("泡茶 (301) emits personal kojo for an awake present character", () => {
    const state = stateWith(1);
    state.time.tickValue = 120;
    state.master.location = "神社:居間";
    state.charas[1]!.location = "神社:居間";
    const r = applyIntent(state, issue(301, 1));
    const lines = dialogueLines(r.appended);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((line) => line.charaNum === 1)).toBe(true);
  });

  it("留琴 (2) keeps safe partial kojo and its own narration name", () => {
    const r = applyIntent(stateWith(2), issue(300, 2));
    const lines = dialogueLines(r.appended);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line.charaNum).toBe(2);
      expect(line.text).not.toContain("%CALLNAME");
    }
    const n = narration(r.appended);
    // Partial personal kojo and command narration both keep the target's own
    // callName rather than hardcoding another character.
    expect(n?.text).toContain("留琴");
    expect(n?.text).not.toContain("灵梦");
  });

  it("会話 routes per-chara across several present characters", () => {
    // These indexed COM:300 paths currently resolve without unsupported
    // predicates. Character 2 is covered separately by the fail-closed case.
    for (const charaNum of [1, 4, 5, 9]) {
      const r = applyIntent(stateWith(charaNum), issue(300, charaNum));
      const lines = dialogueLines(r.appended);
      expect(lines.length, `chara ${charaNum} should produce lines`).toBeGreaterThan(0);
      for (const l of lines) {
        expect(l.charaNum).toBe(charaNum);
        expect(l.text).not.toContain("%CALLNAME");
      }
    }
  });

  it("blocks gracefully with no present target (no crash, no lines)", () => {
    const r = applyIntent(stateWith(1), issue(300, 0));
    expect(dialogueLines(r.appended).length).toBe(0);
    // A STATUS_MESSAGE explains the block.
    expect(r.appended.some((e) => e.kind === "STATUS_MESSAGE")).toBe(true);
  });

  // ── Phase 8 朝夜挨拶 ─────────────────────────────────────────────
  // 就寝 (402) with a 陪睡中 companion (TARGET) fires the personal
  // EVENT-arm kojo: arm 3 (おやすみ) at bed-down + arm 2 (おはよう) on
  // wake. Upstream: SLEEP.ERB:122 / BEFORETRAIN.ERB:653. The arm-3 body
  // branches on `ARG == 2` (同床) — the `ARG` binding (args=[2]) makes
  // reimu's 眠そう ELSE branch resolve; without it every `IF ARG == n`
  // arm is `unknown`→false and greetings stay silent.
  it("就寝 (402) fires 霊夢's おやすみ greeting (arm 3, ARG=2 同床)", () => {
    // Bed-capable room so the 402 execCheck passes; tickValue 1200 (20:00)
    // clears the Wave 7 NEMUKE>=720 sleepiness gate.
    const s = stateWith(1);
    s.master.location = "神社:霊夢私室";
    s.homeLocation = "神社:霊夢私室";
    s.charas[1]!.location = "神社:霊夢私室";
    s.time.tickValue = 1200;
    const r = applyIntent(s, issue(402, 1));
    const lines = dialogueLines(r.appended);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect(l.charaNum).toBe(1);
      expect(l.text.length).toBeGreaterThan(0);
      expect(l.text).not.toContain("%CALLNAME");
    }
    // arm 3 (おやすみ) fires BEFORE the sleep NARRATION; arm 2 (おはよう)
    // fires AFTER wake. Both are 霊夢's lines. A plain 霊夢 (no 恋慕/恋人)
    // resolves arm 3's 眠そう ELSE branch but arm 2's 共通 has no ELSE →
    // arm 2 stays silent (faithful). So ≥1 line is the おやすみ greeting.
    const sleepNarration = r.appended.findIndex((e) => e.kind === "NARRATION");
    const firstLine = r.appended.findIndex((e) => e.kind === "DIALOGUE_LINE");
    expect(firstLine).toBeGreaterThanOrEqual(0);
    expect(firstLine).toBeLessThan(sleepNarration);
    // Two-phase sleep: applyIntent(402) only sets the sleepSession (bed-down +
    // おやすみ greeting); the day advances when the wake settlement runs.
    finishPlayerSleep(r.state, () => 0);
    expect(r.state.time.dayIndex).toBe(1);
  });

  it("就寝 with no companion (target 0) emits no greeting lines", () => {
    const s = stateWith(1);
    s.master.location = "神社:霊夢私室";
    s.homeLocation = "神社:霊夢私室";
    s.time.tickValue = 1200; // Wave 7: NEMUKE>=720 gate
    const r = applyIntent(s, issue(402, 0));
    expect(dialogueLines(r.appended).length).toBe(0);
    // Two-phase: the day advances on the wake settlement, not on 402 itself.
    finishPlayerSleep(r.state, () => 0);
    expect(r.state.time.dayIndex).toBe(1);
  });
});
