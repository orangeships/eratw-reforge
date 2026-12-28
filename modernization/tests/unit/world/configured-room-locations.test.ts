/**
 * configured-room-locations lookup — sample for local-model batch 04.
 */
import { describe, it, expect } from "vitest";
import { resolveConfiguredRoomLocation } from "../../../runtime/world/configured-room-locations.js";

describe("resolveConfiguredRoomLocation", () => {
  it("maps known shrine room ids", () => {
    expect(resolveConfiguredRoomLocation(6)).toBe("神社:庫房");
    expect(resolveConfiguredRoomLocation(15)).toBe("神社:霊夢私室");
  });
  it("maps known village room ids", () => {
    expect(resolveConfiguredRoomLocation(208)).toBe("人間之里:雷鼓的房間");
    expect(resolveConfiguredRoomLocation(229)).toBe("人間之里:阿求私室");
  });
  it("returns null for unknown ids", () => {
    expect(resolveConfiguredRoomLocation(999)).toBeNull();
  });
});
