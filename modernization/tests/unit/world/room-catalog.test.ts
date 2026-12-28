import { describe, expect, it } from "vitest";
import {
  ROOM_CATALOG,
  ROOM_CATALOG_BY_ID,
  ROOM_CATALOG_BY_LOCATION,
  ROOM_CATALOG_COUNT,
  roomCatalogEntryForId,
  roomCatalogEntryForLocation,
} from "../../../runtime/world/room-catalog.js";
import { SHRINE_ROOM_PROPS } from "../../../runtime/command/comable/shrine-rooms.js";

const EXPECTED_MAP_COUNTS: Record<number, number> = {
  0: 55,
  1: 40,
  2: 44,
  3: 44,
  4: 60,
  5: 34,
  6: 52,
  7: 60,
  8: 60,
  9: 43,
  10: 55,
};

describe("ROOM_CATALOG", () => {
  it("is the complete built-map identity set", () => {
    expect(ROOM_CATALOG_COUNT).toBe(547);
    expect(ROOM_CATALOG).toHaveLength(547);
    expect(new Set(ROOM_CATALOG.map((entry) => entry.roomId)).size).toBe(547);
    expect(new Set(ROOM_CATALOG.map((entry) => entry.location)).size).toBe(547);
    expect([...new Set(ROOM_CATALOG.map((entry) => entry.mapId))].sort((a, b) => a - b)).toEqual(
      Object.keys(EXPECTED_MAP_COUNTS).map(Number),
    );

    for (const [mapIdText, expectedCount] of Object.entries(EXPECTED_MAP_COUNTS)) {
      const mapId = Number(mapIdText);
      expect(ROOM_CATALOG.filter((entry) => entry.mapId === mapId)).toHaveLength(expectedCount);
    }
  });

  it("preserves the upstream P-number formula and both lookup indexes", () => {
    for (const entry of ROOM_CATALOG) {
      expect(entry.roomId).toBe(entry.mapId * 100 + entry.localNumber);
      expect(entry.pId).toBe(`P${entry.roomId}`);
      expect(entry.localNumberText).toBe(String(entry.localNumber).padStart(2, "0"));
      expect(entry.status).toBe("built");
      expect(ROOM_CATALOG_BY_ID[entry.roomId]).toBe(entry);
      expect(ROOM_CATALOG_BY_LOCATION[entry.location]).toBe(entry);
      expect(roomCatalogEntryForId(entry.roomId)).toBe(entry);
      expect(roomCatalogEntryForLocation(entry.location)).toBe(entry);
    }
  });

  it("keeps the command-gating shrine source aligned with the catalog", () => {
    for (const room of Object.values(SHRINE_ROOM_PROPS)) {
      const roomId = Number(room.pNum.replace(/^P/, ""));
      expect(roomCatalogEntryForId(roomId)?.location, room.pNum).toBe(room.location);
    }
  });

  it("keeps repeated map cells as placements of one room identity", () => {
    const placementCount = ROOM_CATALOG.reduce((sum, entry) => sum + entry.placements.length, 0);
    expect(placementCount).toBe(665);

    const shrinePath = roomCatalogEntryForId(22);
    expect(shrinePath).not.toBeNull();
    expect(shrinePath!.placements.length).toBeGreaterThan(1);
    expect(shrinePath!.placements.some((placement) => placement.jump)).toBe(true);
  });

  it("records scope boundaries instead of inventing rooms", () => {
    expect(roomCatalogEntryForLocation("神社:自室")).toBeNull();
    expect(roomCatalogEntryForLocation("神社:大别墅")).toBeNull();
    for (const roomId of [57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67]) {
      expect(roomCatalogEntryForId(roomId), `P${roomId}`).toBeNull();
    }
    expect(roomCatalogEntryForId(68)).not.toBeNull();
    expect(roomCatalogEntryForId(201)).not.toBeNull();
    expect(roomCatalogEntryForId(1101)).toBeNull();
  });
});
