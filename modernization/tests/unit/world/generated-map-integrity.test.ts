import { describe, expect, it } from "vitest";
import { CommandCatalog } from "../../../runtime/command/catalog.js";
import { registerDailyHandlers } from "../../../runtime/command/handlers/index.js";
import { locationToRoomId, roomIdToLocation } from "../../../runtime/world/room-id-location.js";
import { GENERATED_MAP_ID_BY_PREFIX } from "../../../runtime/world/generated-map-prefixes.js";
import {
  GENERATED_LOCATION_TO_ROOM_ID,
  GENERATED_ROOM_ID_TO_LOCATION,
} from "../../../runtime/world/generated-room-locations.js";
import { ROOM_CATALOG } from "../../../runtime/world/room-catalog.js";
import scenesBundle from "../../../../web/app/game/scenes.bundle.json";
import { REGIONS } from "../../../../web/app/game/regions.js";

interface SceneAssetLike {
  location: string;
  exits?: Array<{ commandNo: number; toLocation?: string | null }>;
}

const generatedLocations = Object.values(GENERATED_ROOM_ID_TO_LOCATION);
const generatedLocationSet = new Set(generatedLocations);
const catalogLocationSet = new Set(ROOM_CATALOG.map((entry) => entry.location));
const scenes = scenesBundle as SceneAssetLike[];
const sceneLocations = new Set(scenes.map((scene) => scene.location));

describe("generated map integrity (mapId 5-10, excluding 魔界)", () => {
  it("marks every remaining non-魔界 region as built and leaves 魔界 unbuilt", () => {
    for (const mapId of [5, 6, 7, 8, 9, 10]) {
      expect(REGIONS.find((region) => region.mapId === mapId)).toMatchObject({
        built: true,
      });
    }
    const makai = REGIONS.find((region) => region.mapId === 11);
    expect(makai).toMatchObject({ built: false });
    expect(makai).not.toHaveProperty("commandNo");
  });

  it("maps generated prefixes only to mapId 5-10", () => {
    expect(Object.values(GENERATED_MAP_ID_BY_PREFIX).sort()).toEqual(
      expect.arrayContaining([5, 6, 7, 8, 9, 10]),
    );
    expect(Object.values(GENERATED_MAP_ID_BY_PREFIX)).not.toContain(11);
    for (const [prefix, mapId] of Object.entries(GENERATED_MAP_ID_BY_PREFIX)) {
      expect(prefix.length).toBeGreaterThan(0);
      expect(mapId).toBeGreaterThanOrEqual(5);
      expect(mapId).toBeLessThanOrEqual(10);
    }
  });

  it("keeps generated room ids and locations round-trippable", () => {
    expect(generatedLocations).toHaveLength(generatedLocationSet.size);

    for (const [roomIdText, location] of Object.entries(GENERATED_ROOM_ID_TO_LOCATION)) {
      const roomId = Number(roomIdText);
      expect(roomIdToLocation(roomId), `roomId ${roomId}`).toBe(location);
      expect(locationToRoomId(location), location).toBe(roomId);
      expect(GENERATED_LOCATION_TO_ROOM_ID[location], location).toBe(roomId);
    }
  });

  it("folds every mapId 5-10 generated room into the full catalog", () => {
    for (const location of generatedLocations) {
      expect(catalogLocationSet.has(location), location).toBe(true);
    }
  });

  it("bundles a scene for every generated room location", () => {
    for (const location of generatedLocations) {
      expect(sceneLocations.has(location), location).toBe(true);
    }
  });

  it("registers every generated scene exit and resolves generated exit targets", () => {
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);

    for (const scene of scenes) {
      if (!generatedLocationSet.has(scene.location)) continue;

      for (const exit of scene.exits ?? []) {
        expect(catalog.has(exit.commandNo), `${scene.location} command ${exit.commandNo}`).toBe(true);
        if (exit.toLocation && generatedLocationSet.has(exit.toLocation)) {
          expect(sceneLocations.has(exit.toLocation), `${scene.location} -> ${exit.toLocation}`).toBe(
            true,
          );
        }
      }
    }
  });
});
