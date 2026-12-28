import { describe, expect, it } from "vitest";
import { buildInitialState } from "../../../../web/app/state/game-state-store.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { CONFIGURED_ROSTER_IDS } from "../../../runtime/world/configured-roster.js";

const CHARACTOR_STATE_NAMESPACES = Object.keys(emptyCharaSlotState()).sort();

function legacyRosterSave() {
  return {
    time: { tickValue: 720, dayIndex: 3, hourOfDay: 12 },
    master: {
      charaNum: 0,
      location: "legacy-master-room",
      state: { CFLAG: { 18: 1 } },
    },
    charas: Object.fromEntries(
      CONFIGURED_ROSTER_IDS.map((charaNum) => [
        charaNum,
        {
          charaNum,
          location: `legacy-room-${charaNum}`,
          // Use a non-canonical sentinel key. Canonical fields such as
          // CFLAG:12 (date state) are intentionally reprojected from their
          // authoritative session during migration.
          state: { CFLAG: { 9999: charaNum + 1 } },
        },
      ]),
    ),
    flagStore: { 193: 7 },
    money: 321,
    eventLog: [],
  };
}

describe("P3 roster save matrix", () => {
  it("preserves a current full-roster save through JSON and migration", () => {
    const current = buildInitialState(0);
    const persisted = JSON.parse(JSON.stringify(current));
    const migrated = migrateGameState(persisted, buildInitialState(0));

    expect(migrated.valid).toBe(true);
    expect(Object.keys(migrated.state.charas)).toHaveLength(146);
    for (const charaNum of CONFIGURED_ROSTER_IDS) {
      const before = current.charas[charaNum]!;
      const after = migrated.state.charas[charaNum]!;
      expect(after.callName).toBe(before.callName);
      expect(after.homeLocation).toBe(before.homeLocation);
      expect(Object.keys(after.state).sort()).toEqual(CHARACTOR_STATE_NAMESPACES);
    }
  });

  it("repairs every old-roster character without aliasing FLAG into TFLAG", () => {
    const migrated = migrateGameState(legacyRosterSave(), buildInitialState(0));

    expect(migrated.valid).toBe(true);
    expect(migrated.state.flagStore[193]).toBe(7);
    expect(migrated.state.tflagStore?.[193]).toBeUndefined();
    expect(Object.keys(migrated.state.charas)).toHaveLength(146);
    for (const charaNum of CONFIGURED_ROSTER_IDS) {
      const slot = migrated.state.charas[charaNum]!;
      expect(slot.location).toBe(`legacy-room-${charaNum}`);
      expect(slot.state.CFLAG[9999]).toBe(charaNum + 1);
      expect(Object.keys(slot.state).sort()).toEqual(CHARACTOR_STATE_NAMESPACES);
    }
  });
});
