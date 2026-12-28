import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import {
  ROOM_ENTER_ROUTES,
  UNMODELED_ROOM_ENTER_KINDS,
  ROUTED_ROOM_ENTER_KINDS,
  roomEnterKindsFor,
  auditRoomEnter,
} from "../../../runtime/world/room-events.js";
import { placeFlagsOf } from "../../../runtime/world/location-predicates.js";
import type { GameState, WorldEventInstance } from "../../../runtime/state/game-state.js";

describe("room-enter route registry (P1-03)", () => {
  it("enumerates the modeled and unmodeled upstream routes", () => {
    expect(ROOM_ENTER_ROUTES).toHaveLength(7);
    expect(ROUTED_ROOM_ENTER_KINDS.sort()).toEqual(
      ["toilet", "bath", "locked-private", "encounter-greeting", "first-meeting", "trap-pit"].sort(),
    );
    expect(UNMODELED_ROOM_ENTER_KINDS.sort()).toEqual(["banquet-venue"].sort());
  });

  it("classifies a toilet room via the single place-flag authority", () => {
    const state = buildEmptyGameState();
    const location = "地灵殿:一層廁所";
    expect(placeFlagsOf(location)).not.toBe(0n);
    expect(roomEnterKindsFor(state, location)).toContain("toilet");
    const audit = auditRoomEnter(state, location);
    expect(audit.applicable.map((e) => e.kind)).toContain("toilet");
    expect(audit.applicable.find((e) => e.kind === "toilet")?.resolution).toBe("ok");
  });

  it("classifies a bath room as a routed bath route", () => {
    const state = buildEmptyGameState();
    const location = "神社:温泉";
    expect(roomEnterKindsFor(state, location)).toContain("bath");
    const audit = auditRoomEnter(state, location);
    expect(audit.applicable.map((e) => e.kind)).toContain("bath");
    expect(audit.applicable.find((e) => e.kind === "bath")?.resolution).toBe("ok");
  });

  it("reports a locked private room as a routed locked-private route", () => {
    const state = buildEmptyGameState();
    const audit = auditRoomEnter(state, "地灵殿:阿空私室");
    expect(audit.applicable.map((e) => e.kind)).toContain("locked-private");
  });

  it("records command-gated rooms separately (not an enter-event gap)", () => {
    const state = buildEmptyGameState();
    const kitchen = auditRoomEnter(state, "地灵殿:厨房");
    expect(kitchen.commandGated).toContain("kitchen");
    expect(kitchen.applicable).toHaveLength(0);

    const study = auditRoomEnter(state, "地灵殿:書斎");
    expect(study.commandGated).toContain("study");

    const training = auditRoomEnter(state, "迷いの竹林");
    expect(training.commandGated).toContain("training");
  });

  it("surfaces an active banquet venue as an unmodeled gap", () => {
    const state = buildEmptyGameState();
    const venue = "神社:境内";
    const worldEvent: WorldEventInstance = {
      kind: "banquet",
      id: "banquet-1",
      templateId: 1,
      seed: 1,
      venue,
      scheduledStartTick: 100,
      forcedEndTick: 600,
      phase: "active",
      participants: [],
      hosts: [],
      guests: [],
      excluded: [],
      workRemaining: {},
      cleanupRemaining: {},
      initialScale: 1,
      finalScale: 1,
    };
    state.worldEvents = [worldEvent];
    const audit = auditRoomEnter(state, venue);
    expect(audit.unmodeled.map((e) => e.kind)).toContain("banquet-venue");
    expect(audit.unmodeled[0]?.resolution).toBe("unmodeled");
  });

  it("keeps a resolved banquet out of the unmodeled bucket", () => {
    const state = buildEmptyGameState();
    const venue = "神社:境内";
    const worldEvent: WorldEventInstance = {
      kind: "banquet",
      id: "banquet-1",
      templateId: 1,
      seed: 1,
      venue,
      scheduledStartTick: 100,
      forcedEndTick: 600,
      phase: "resolved",
      participants: [],
      hosts: [],
      guests: [],
      excluded: [],
      workRemaining: {},
      cleanupRemaining: {},
      initialScale: 1,
      finalScale: 1,
    };
    state.worldEvents = [worldEvent];
    const audit = auditRoomEnter(state, venue);
    expect(audit.unmodeled.map((e) => e.kind)).not.toContain("banquet-venue");
  });

  it("routes an active pitfall by transient activity state", () => {
    const state = buildEmptyGameState();
    const location = "神社:境内";
    state.freeActionMeta = {
      pitfall: { dayIndex: state.time.dayIndex, initiator: 5, location, records: { 5: 2 } },
    };
    const audit = auditRoomEnter(state, location);
    expect(audit.applicable.map((e) => e.kind)).toContain("trap-pit");
    expect(audit.applicable.find((e) => e.kind === "trap-pit")?.resolution).toBe("ok");
    expect(audit.unmodeled).toHaveLength(0);
  });

  it("reports first-meeting and greeting only for occupied rooms", () => {
    const state = buildEmptyGameState();
    state.charas[1] = {
      charaNum: 1,
      location: "人間の里:大通り",
      state: state.master.state,
      callName: "通りすがり",
    };
    state.master.location = "人間の里:大通り";
    const occupied = auditRoomEnter(state, "人間の里:大通り");
    expect(occupied.hasOccupant).toBe(true);
    expect(occupied.applicable.map((e) => e.kind)).toContain("first-meeting");
    expect(occupied.applicable.map((e) => e.kind)).toContain("encounter-greeting");

    const empty = auditRoomEnter(state, "無名の部屋");
    expect(empty.hasOccupant).toBe(false);
    expect(empty.applicable.map((e) => e.kind)).not.toContain("encounter-greeting");
  });
});
