import { describe, expect, it } from "vitest";
import { ODEKAKE_DESTINATIONS } from "../../../modernization/runtime/world/odekake.js";
import { currentMapIdForLocation } from "./regions.js";

describe("outing destination navigation roots", () => {
  it("keeps movement and outing controls available after landing on every built map", () => {
    for (const destination of ODEKAKE_DESTINATIONS) {
      expect(
        currentMapIdForLocation(destination.representativeLocation),
        destination.label,
      ).toBe(destination.mapId);
    }
  });
});
