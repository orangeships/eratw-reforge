import { describe, expect, it } from "vitest";
import { applySourceCheck, settleVisibleMarkObservers } from "../../../runtime/command/source-check.js";
import { beginKojoExecutionFrame, beginTurnContext, getTflag, setTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import { BASE_ID, CFLAG_ID, SOURCE_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

const rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };

function scene(covered: boolean, target = 2) {
  const initial = buildEmptyGameState();
  initial.master.location = "神社:境内";
  for (const id of [1, 2, 3, 4]) {
    initial.charas[id] = { charaNum: id, location: id === 4 ? "神社:居間" : initial.master.location, state: emptyCharaSlotState() };
    initial.charas[id]!.state.CFLAG[CFLAG_ID.好感度] = 3000;
    initial.charas[id]!.state.TALENT[TALENT_ID.恋慕] = 1;
  }
  setTflag(initial, TFLAG_ID.接吻マーク, 1);
  if (covered) setTflag(initial, TFLAG_ID.绷帯, 1);
  const state = beginTurnContext(initial, 300);
  const frame = beginKojoExecutionFrame(state, 0, target, 300);
  return { state, frame };
}

describe("visible relationship mark behavior", () => {
  it("adds aversion once to the focused observer and to other eligible same-room observers", () => {
    const { state, frame } = scene(false);
    applySourceCheck(state, 2, {});
    expect(frame.sourceByChara[2]?.[SOURCE_ID.反感]).toBeGreaterThan(0);
    const events = settleVisibleMarkObservers(state, () => 0, rng);
    expect(frame.markObservedByChara).toEqual({ 2: true, 3: true });
    expect(frame.sourceByChara[3]?.[SOURCE_ID.反感]).toBeGreaterThan(0);
    expect(frame.sourceByChara[1]).toBeUndefined();
    expect(frame.sourceByChara[4]).toBeUndefined();
    expect(events.filter(event => event.kind === "NARRATION" && event.text.includes("痕迹"))).toHaveLength(2);
  });

  it("suppresses observation when covered and lets the owner remove the bandage", () => {
    const covered = scene(true);
    applySourceCheck(covered.state, 2, {});
    expect(covered.frame.sourceByChara[2]?.[SOURCE_ID.反感] ?? 0).toBe(0);
    settleVisibleMarkObservers(covered.state, () => 0, rng);
    expect(covered.frame.sourceByChara[3]).toBeUndefined();
    const owner = scene(true, 1);
    settleVisibleMarkObservers(owner.state, () => 0, rng);
    expect(getTflag(owner.state, TFLAG_ID.绷帯)).toBe(0);
    expect(owner.state.charas[1]!.state.BASE[BASE_ID.憤怒]).toBe(500);
  });
});
