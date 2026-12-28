import { describe, expect, it } from "vitest";
import { buildHSceneContext } from "../../../runtime/ai-state/h-scene-context.js";
import { projectHSceneContextForPrompt } from "../../../runtime/ai-state/h-scene-prompt.js";
import { enterHMode } from "../../../runtime/command/h-mode.js";
import { emptyCharaSlotState, type GameState, type HSettlementReceipt } from "../../../runtime/state/game-state.js";
import { EX_ID, PALAM_ID, TCVAR_ID, TEQUIP_ID } from "../../../runtime/state/settlement.js";
import { clearHInsertionState, syncHInsertionState } from "../../../runtime/command/training-session.js";
import { setEquipped } from "../../../runtime/state/tequip.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function states() {
  const before = buildEmptyGameState();
  before.master.location = "room";
  before.charas[1] = { charaNum: 1, location: "room", state: emptyCharaSlotState() };
  enterHMode(before, 1);
  return { before, after: structuredClone(before) };
}

function receipt(state: GameState): HSettlementReceipt {
  return {
    version: 1, tick: state.time.tickValue, day: state.time.dayIndex,
    commandNo: 60, actor: 0,
    session: { target: 1, mode: "h", participants: [0, 1], exited: false, exitReason: null, started: false },
    events: [], edging: { gained: 0, cleared: 0 }, marks: [],
    insertion: { v: false, a: false }, insertionBefore: { v: false, a: false }, vitality: [],
  };
}

function prompt(before: GameState, after: GameState, currentReceipt?: HSettlementReceipt) {
  const context = buildHSceneContext(after, 1, {
    commandNo: 60, beforeState: before, receipt: currentReceipt,
    labelFor: (number) => number === 60 ? "正常位" : `命令${number}`,
  });
  return projectHSceneContextForPrompt(context, before, after, 1,
    (number) => number === 60 ? "正常位" : `命令${number}`);
}

describe("H prompt scene projection", () => {
  it("projects maintained current relations independently of receipts and recent action history", () => {
    const { before, after } = states();
    syncHInsertionState(after, 1, "v", 0, { transferStain: false });
    const snapshot = structuredClone(after);
    const projection = prompt(before, after);
    expect(projection.current_body_state?.insertions.v).toEqual({ status: "active", actor_id: 0, receiver_id: 1 });
    expect(projection.current_body_state?.insertions.a).toEqual({ status: "none" });
    expect(projection.event_phase.events_this_turn).toBe("unknown");
    expect(after).toEqual(snapshot);
  });

  it("distinguishes toy occupancy, reverse participants, withdrawal and remaining volume", () => {
    const { before, after } = states();
    setEquipped(after.charas[1]!, TEQUIP_ID.振動棒, true);
    expect(prompt(before, after).current_body_state).toMatchObject({
      devices: [{ kind: "vibrator", site: "v" }], insertions: { v: { status: "none" } },
    });
    syncHInsertionState(after, 1, "a", 1, { transferStain: false });
    expect(prompt(before, after).current_body_state?.insertions.a).toEqual({ status: "active", actor_id: 1, receiver_id: 0 });
    after.charas[1]!.state.EX[EX_ID.精液残量] = 35;
    after.charas[1]!.state.EX[EX_ID.膣内精液] = 99999;
    clearHInsertionState(after, 1);
    const body = prompt(before, after).current_body_state!;
    expect(body.insertions).toEqual({ v: { status: "none" }, a: { status: "none" } });
    expect(body.cavities.v.residue).toBe(35);
    expect(body.devices).toEqual([{ kind: "vibrator", site: "v" }]);
    expect(prompt(before, after).interaction_memory).not.toHaveProperty("position");
  });

  it("keeps contradictory current links unknown in every L1 state group", () => {
    const { before, after } = states();
    after.training = { target: 1, startedAtTick: 0, startedDay: 0, lastTick: 0,
      lastCommandNo: 60, commandCount: 0, mode: "h", participants: [0, 1], recentCommands: [] };
    syncHInsertionState(after, 1, "v", 0, { transferStain: false });
    after.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理] = -1;
    expect(prompt(before, after).current_body_state?.insertions.v).toEqual({ status: "unknown" });
    expect(prompt(before, after).action_state.concurrent_actions).toBe("unknown");
  });
  it("reports every changed PALAM axis for the correct subject with semantic labels", () => {
    const { before, after } = states();
    const ids = Object.values(PALAM_ID);
    for (const id of ids) {
      before.charas[1]!.state.PALAM[id] = 1000;
      after.charas[1]!.state.PALAM[id] = 2000;
    }
    before.master.state.PALAM[PALAM_ID.快Ｃ] = 1000;
    after.master.state.PALAM[PALAM_ID.快Ｃ] = 4000;
    const projection = prompt(before, after, receipt(after));
    const [player, character] = projection.palam_state;

    expect(player).toMatchObject({ subject: "主角", subject_id: 0,
      changes_this_turn: [{ name: "快感Ｃ", direction: "上升", previous_level: 2, current_level: 3 }] });
    expect(character).toMatchObject({ subject: "对象", subject_id: 1 });
    expect(character!.changes_this_turn).toHaveLength(ids.length);
    expect(character!.changes_this_turn).toContainEqual({
      name: "羞耻", direction: "上升", current_level: 2, same_tier: true,
    });
    expect(character!.changes_this_turn).toContainEqual({
      name: "当下好意", direction: "上升", current_level: 2, same_tier: true,
    });
    expect(JSON.stringify(projection)).not.toContain('"evidence"');
    expect(projection).not.toHaveProperty("diagnostics");
    expect(projection).not.toHaveProperty("consumedFieldIds");
    expect(projection).not.toHaveProperty("scene_mode");
    expect(projection.action_state).not.toHaveProperty("primary_action");
    expect(projection.mental_state).not.toHaveProperty("desire");
  });

  it("reports a decrease to zero and does not duplicate changed axes in current", () => {
    const { before, after } = states();
    before.charas[1]!.state.PALAM[PALAM_ID.屈服] = 150;
    after.charas[1]!.state.PALAM[PALAM_ID.屈服] = 0;
    before.charas[1]!.state.PALAM[PALAM_ID.快Ｖ] = 1000;
    after.charas[1]!.state.PALAM[PALAM_ID.快Ｖ] = 2000;
    const character = prompt(before, after, receipt(after)).palam_state[1]!;

    expect(character.changes_this_turn).toContainEqual({
      name: "屈服", direction: "下降", previous_level: 1, current_level: 0,
    });
    expect(character.current?.some(({ name }) => name === "快感Ｖ")).not.toBe(true);
  });

  it("keeps missing or stale receipts unknown, even if before/after differ", () => {
    const { before, after } = states();
    after.charas[1]!.state.PALAM[PALAM_ID.恥情] = 2000;
    expect(prompt(before, after).palam_state[1]!.changes_this_turn).toBe("unknown");
    expect(prompt(before, after, { ...receipt(after), commandNo: 61 })
      .palam_state[1]!.changes_this_turn).toBe("unknown");
    expect(prompt(before, after, { ...receipt(after), tick: after.time.tickValue - 1 })
      .palam_state[1]!.changes_this_turn).toBe("unknown");
    expect(prompt(before, after, { ...receipt(after), day: after.time.dayIndex + 1 })
      .palam_state[1]!.changes_this_turn).toBe("unknown");
    expect(prompt(before, after, { ...receipt(after), session: { ...receipt(after).session!, target: 2 } })
      .palam_state[1]!.changes_this_turn).toBe("unknown");
  });

  it("keeps positive evidence of no changes distinct from unknown", () => {
    const { before, after } = states();
    const full = buildHSceneContext(after, 1, {
      commandNo: 60, beforeState: before, receipt: receipt(after), labelFor: () => "正常位",
    });
    const projected = prompt(before, after, receipt(after));
    expect(JSON.stringify(projected).length).toBeLessThan(JSON.stringify(full).length);
    expect(projected.palam_state[1]!.changes_this_turn).toEqual([]);
    expect(prompt(before, after).event_phase.events_this_turn).toBe("unknown");
    expect(projected.event_phase.events_this_turn).toEqual([]);
  });
});
