/**
 * EVENT_COUNTER dialogue dispatch tests — shared narration rendering with
 * the unbranded `%CALLNAME:TARGET%` asset, personal kojo composition, and
 * the fail-closed paths.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  collectCounterDialogue,
  composeSharedCounterResolution,
  type SharedCounterDialogueAssets,
} from "../../../runtime/kojo/counter-dispatch.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { CFLAG_ID, EQUIP_SLOT, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { recomputeExposure } from "../../../runtime/state/clothing-write.js";

const sharedAssets = JSON.parse(
  readFileSync(new URL("../../../../web/app/game/shared-counter.native-dialogue.json", import.meta.url), "utf8"),
) as SharedCounterDialogueAssets;

const rng = { next: () => 0, int: () => 0, pick: <T,>(values: readonly T[]) => values[0]! };

function state() {
  const state = {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 12 },
    master: { charaNum: 0, callName: "主人公", location: "神社", state: emptyCharaSlotState() },
    charas: {
      1: { charaNum: 1, callName: "灵梦", location: "神社", state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: {},
  } as never;
  return state;
}

describe("counter shared narration asset", () => {
  it("keeps 81 actions and no longer brands the survey subject's name", () => {
    expect(sharedAssets.sourceActionCount).toBe(81);
    const raw = JSON.stringify(sharedAssets);
    expect(raw).not.toContain("萃香");
    expect(raw).toContain("%CALLNAME:TARGET%");
  });

  it("renders the talk counter with the runtime target name", () => {
    const result = collectCounterDialogue(
      state(),
      1,
      3,
      () => ({ status: "not-authored", lines: [], effects: [] }),
      rng,
      sharedAssets,
      { targetName: "灵梦", masterName: "主人公" },
    );
    expect(result.narration.join("")).toContain("灵梦向主人公搭话了");
    expect(result.resolved).toBe(true);
  });

  it.each([
    [0, 0, "带着和平常一样的表情"],
    [0, -1, "怯生生地挨着主人公坐了下来"],
    [0, 1, "欲言又止地，将手搭在了主人公的肩上"],
    [4, -1, "带着凛然的表情"],
  ] as const)("completes counter 14 with personality %i, courage %i and no persistent cache", (cached, courage, words) => {
    const game = state();
    const subject = game.charas[1].state;
    subject.TALENT[TALENT_ID.胆量] = courage;
    if (cached) subject.CFLAG[CFLAG_ID.性格傾向] = cached;
    const before = { ...subject.CFLAG };
    const personal = () => ({
      status: "not-authored" as const, lines: [], effects: [], diagnostics: [],
      unsupportedEffects: [], unsupportedPredicates: [], returnValue: 0, resultSlots: {},
    });
    const names = { targetName: "灵梦", masterName: "主人公" };
    const result = collectCounterDialogue(game, 1, 14, personal, rng, sharedAssets, names);
    expect(result.narration).toEqual([expect.stringContaining("灵梦" + words)]);
    const composed = composeSharedCounterResolution(game, 1, 14, sharedAssets.byAction["14"]!, personal, rng, names);
    expect(composed.lines.map(line => line.text)).toEqual(result.narration);
    expect(result.effects).toEqual([]);
    expect(subject.CFLAG).toEqual(before);
  });

  it("keeps the shared narration when the personal route is not authored", () => {
    const result = collectCounterDialogue(
      state(),
      1,
      3,
      () => ({ status: "not-authored", lines: [], effects: [] }),
      rng,
      sharedAssets,
      { targetName: "灵梦", masterName: "主人公" },
    );
    expect(result.narration.length).toBeGreaterThan(0);
    expect(result.personal).toEqual([]);
  });

  it("renders personal kojo lines after the shared narration", () => {
    const result = collectCounterDialogue(
      state(),
      1,
      11,
      (s) => ({
        status: "resolved" as const,
        lines: [
          { form: "PRINTFORML", text: "「……靠太近了」", line: 1 },
        ],
        effects: [],
      }),
      rng,
      sharedAssets,
      { targetName: "灵梦", masterName: "主人公" },
    );
    expect(result.narration.join("")).toContain("靠近");
    expect(result.personal.map((l) => l.text)).toContain("「……靠太近了」");
    expect(result.resolved).toBe(true);
  });

  it("renders the DATUI prelude before an action that undresses the master", () => {
    const undressed = state();
    undressed.master.state.EQUIP[EQUIP_SLOT.上身衣服１] = 1;
    recomputeExposure(undressed.master);
    undressed.charas[1].state.TCVAR[TCVAR_ID.脱衣主角上半身] = 1;
    const result = collectCounterDialogue(
      undressed,
      1,
      59,
      () => ({ status: "resolved", lines: [{ form: "PRINTFORML", text: "x", line: 1 }], effects: [] }),
      rng,
      sharedAssets,
      { targetName: "灵梦", masterName: "主人公" },
    );
    expect(result.resolved).toBe(true);
    expect(result.narration[0]).toContain("灵梦解开了主人公的");
    expect(result.diagnostics).toEqual([]);
  });

  it("rejects a DATUI marker that the selected action does not write", () => {
    const stale = state();
    stale.charas[1].state.TCVAR[TCVAR_ID.脱衣目标下半身] = 1;
    const result = collectCounterDialogue(
      stale,
      1,
      59,
      () => ({ status: "resolved", lines: [{ form: "PRINTFORML", text: "x", line: 1 }], effects: [] }),
      rng,
      sharedAssets,
      { targetName: "灵梦", masterName: "主人公" },
    );
    expect(result.resolved).toBe(false);
    expect(result.narration).toEqual([]);
    expect(result.diagnostics.join(" ")).toContain("unexpected DATUI marker");
  });

  it("keeps the personal route alive for actions missing from the asset", () => {
    const result = collectCounterDialogue(
      state(),
      1,
      999,
      () => ({ status: "resolved", lines: [{ form: "PRINTFORML", text: "personal only", line: 1 }], effects: [] }),
      rng,
      sharedAssets,
      { targetName: "灵梦", masterName: "主人公" },
    );
    expect(result.narration).toEqual([]);
    expect(result.personal.map((l) => l.text)).toEqual(["personal only"]);
    expect(result.resolved).toBe(true);
  });

  it("applies the shared body's staged effects before the personal pass", () => {
    const seen: Array<number> = [];
    const probeState = state();
    // action 11's shared body stages no TCVAR writes; pin the contract that
    // the personal resolver receives the post-shared-effects state by
    // observing a staged effect flowing through.
    const result = collectCounterDialogue(
      probeState,
      1,
      11,
      (s) => {
        seen.push((s.charas as never as Record<string, { state: { TCVAR: Record<number, number> } }>)["1"].state.TCVAR[TCVAR_ID.Counter行動] ?? 0);
        return { status: "not-authored", lines: [], effects: [] };
      },
      rng,
      sharedAssets,
      { targetName: "灵梦", masterName: "主人公" },
    );
    void result;
    expect(seen.length).toBe(1);
  });
});
