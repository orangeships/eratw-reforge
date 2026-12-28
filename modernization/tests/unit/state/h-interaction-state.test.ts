import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { readHCurrentBodyState, readHInsertionRelation } from "../../../runtime/state/h-interaction-state.js";
import { clearHInsertionState, syncHInsertionChannel, syncHInsertionState } from "../../../runtime/command/training-session.js";
import { enterHMode } from "../../../runtime/command/h-mode.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { EX_ID, TCVAR_ID, TEQUIP_ID } from "../../../runtime/state/settlement.js";
import { setEquipped } from "../../../runtime/state/tequip.js";
import { setCurrentTouchRelation, touchSlot, TOUCH_COMPONENT, TOUCH_PART } from "../../../runtime/state/touch-state.js";

function state() {
  const value = buildEmptyGameState();
  value.master.location = "room";
  value.charas[1] = { charaNum: 1, location: "room", state: emptyCharaSlotState() };
  enterHMode(value, 1);
  value.training = {
    target: 1, startedAtTick: value.time.tickValue, startedDay: value.time.dayIndex,
    lastTick: value.time.tickValue, lastCommandNo: 60, commandCount: 0, mode: "h",
    participants: [0, 1], recentCommands: [],
  };
  return value;
}

describe("explicit current H state", () => {
  it("does not infer current insertion from history or session booleans", () => {
    const value = state();
    value.training!.vInserted = true;
    value.training!.recentCommands = [{ commandNo: 60, target: 1, tick: 0, day: 0, outcome: "ok" }];
    expect(readHInsertionRelation(value, 1, "v")).toEqual({ status: "none" });
  });

  it("updates mirrors on opening, adding a channel, switching and clearing all", () => {
    const value = state();
    syncHInsertionState(value, 1, "v", 0, { transferStain: false });
    expect(value.training).toMatchObject({ vInserted: true, aInserted: false });
    syncHInsertionChannel(value, 1, "a", 0, { transferStain: false });
    expect(value.training).toMatchObject({ vInserted: true, aInserted: true });
    syncHInsertionState(value, 1, "a", 0, { transferStain: false });
    expect(value.training).toMatchObject({ vInserted: false, aInserted: true });
    clearHInsertionState(value);
    expect(value.training).toMatchObject({ vInserted: false, aInserted: false });
    expect(readHCurrentBodyState(value, 1)!.insertions).toEqual({ v: { status: "none" }, a: { status: "none" } });
  });

  it.each(["v", "a"] as const)("identifies actor and receiver in both %s directions", (site) => {
    const value = state();
    syncHInsertionChannel(value, 1, site, 0, { transferStain: false });
    expect(readHInsertionRelation(value, 1, site)).toEqual({ status: "active", actor_id: 0, receiver_id: 1, bilateral: true });
    syncHInsertionChannel(value, 1, site, 1, { transferStain: false });
    expect(readHInsertionRelation(value, 1, site)).toEqual({ status: "active", actor_id: 1, receiver_id: 0, bilateral: true });
    expect(value.training).toMatchObject({ vInserted: false, aInserted: false });
  });

  it("does not mutate an unsupported participant write", () => {
    const value = state();
    const before = structuredClone(value);
    syncHInsertionState(value, 1, "v", 99);
    expect(value).toEqual(before);
  });

  it.each([
    { v: 0, link: 2, masterLink: 1 },
    { v: -1, link: 0, masterLink: 1 },
    { v: 0, link: 0, masterLink: 2 },
    { v: 3, link: 3, masterLink: 1 },
  ])("fails closed on contradictory or unsupported links %j", ({ v, link, masterLink }) => {
    const value = state();
    value.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理] = v;
    value.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交] = link;
    value.master.state.TEQUIP[TEQUIP_ID.Ｖ性交] = masterLink;
    expect(readHInsertionRelation(value, 1, "v")).toEqual({ status: "unknown" });
  });

  it("keeps a legacy one-sided relation readable without granting bilateral settlement", () => {
    const value = state();
    value.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理] = 0;
    expect(readHInsertionRelation(value, 1, "v")).toMatchObject({ status: "active", bilateral: false });
  });

  it("keeps toys independent of human insertion and reads present residue", () => {
    const value = state();
    setEquipped(value.charas[1]!, TEQUIP_ID.振動棒, true);
    value.charas[1]!.state.EX[EX_ID.精液残量] = 40;
    value.charas[1]!.state.EX[EX_ID.膣内精液] = 99999;
    const before = structuredClone(value);
    const body = readHCurrentBodyState(value, 1)!;
    expect(body.insertions.v).toEqual({ status: "none" });
    expect(body.devices).toContainEqual({ equipment_id: TEQUIP_ID.振動棒, kind: "vibrator", site: "v" });
    expect(body.cavities.v.residue).toBe(40);
    setEquipped(value.charas[1]!, TEQUIP_ID.振動棒, false);
    expect(readHCurrentBodyState(value, 1)!.devices).toEqual([]);
    expect(readHCurrentBodyState(before, 1)!.cavities.v.residue).toBe(40);
    expect(before.charas[1]!.state.TEQUIP[TEQUIP_ID.振動棒]).toBe(1);
  });

  it("is a pure projection and marks absent interaction partners unknown", () => {
    const value = state();
    syncHInsertionState(value, 1, "v", 0, { transferStain: false });
    const before = structuredClone(value);
    expect(readHCurrentBodyState(value, 1)).toEqual(readHCurrentBodyState(value, 1));
    expect(value).toEqual(before);
    value.charas[1]!.location = "elsewhere";
    expect(readHCurrentBodyState(value, 1)).toMatchObject({ present: false,
      insertions: { v: { status: "unknown" }, a: { status: "unknown" } }, devices: "unknown", contacts: "unknown" });
  });

  it("projects current upper/lower contact, displacement and pose without replaying the ring history", () => {
    const value = state();
    value.charas[1]!.state.TEQUIP[touchSlot(TOUCH_COMPONENT.Ｖ, 1)] = TOUCH_PART.Ｐ;
    expect(readHCurrentBodyState(value, 1)!.contacts).toEqual([]);
    setCurrentTouchRelation(value, 0, 1, TOUCH_PART.指, TOUCH_COMPONENT.Ｂ, { pose: 1 });
    setEquipped(value.charas[1]!, TEQUIP_ID.揉胸, true);
    setEquipped(value.charas[1]!, TEQUIP_ID.上半身裸露状態, true);
    setEquipped(value.charas[1]!, TEQUIP_ID.下半身ずらし状態, true);
    const body = readHCurrentBodyState(value, 1)!;
    expect(body.contacts).toEqual([{ subject_part: "Ｂ", other_part: "指" }]);
    expect(body.sustained_contact).toMatchObject({ breast_rubbing: true });
    expect(body.position).toMatchObject({ id: 1, label: expect.any(String) });
    expect(body.clothing).toMatchObject({ upper: { displaced: true }, lower: { displaced: true } });
  });

  it("round-trips both directions through real save migration", () => {
    const value = state();
    syncHInsertionChannel(value, 1, "v", 0, { transferStain: false });
    syncHInsertionChannel(value, 1, "a", 1, { transferStain: false });
    const loaded = migrateGameState(JSON.parse(JSON.stringify(value)), state()).state;
    expect(readHCurrentBodyState(loaded, 1)!.insertions).toEqual(readHCurrentBodyState(value, 1)!.insertions);
    expect(loaded.training).toMatchObject({ vInserted: true, aInserted: false });
  });

  it("migrates booleans-only saves once and never resurrects a withdrawal sentinel", () => {
    const value = state();
    value.training!.vInserted = true;
    value.training!.aInserted = true;
    value.charas[1]!.state.TCVAR[TCVAR_ID.A挿入管理] = -1;
    const loaded = migrateGameState(JSON.parse(JSON.stringify(value)), state()).state;
    expect(readHInsertionRelation(loaded, 1, "v")).toMatchObject({ status: "active", actor_id: 0, receiver_id: 1 });
    expect(readHInsertionRelation(loaded, 1, "a")).toEqual({ status: "none" });
    expect(loaded.training).toMatchObject({ vInserted: true, aInserted: false });
  });
});
