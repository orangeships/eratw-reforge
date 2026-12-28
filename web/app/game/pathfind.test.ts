import { describe, it, expect } from "vitest";
import { findPath } from "./pathfind";
import { SCENES_BY_LOCATION } from "./scenes";

describe("findPath — scene-graph pathfinding", () => {
  it("returns [] when already at the destination", () => {
    expect(findPath("人間之里:寺子屋", "人間之里:寺子屋")).toEqual([]);
  });

  it("returns a single hop to an adjacent room", () => {
    // 寺子屋 directly exits to 東大街/北大街/慧音宅.
    const path = findPath("人間之里:寺子屋", "人間之里:東大街");
    expect(path).not.toBeNull();
    expect(path).toHaveLength(1);
    expect(path![0]!.toLocation).toBe("人間之里:東大街");
  });

  it("walks a multi-hop path to a non-adjacent village room", () => {
    // 寺子屋 → … → 阿求私室 (deep in 稗田邸) is several hops away.
    const path = findPath("人間之里:寺子屋", "人間之里:阿求私室");
    expect(path).not.toBeNull();
    expect(path!.length).toBeGreaterThan(1);
    // Each hop lands in a real scene, the last is the destination.
    expect(path![path!.length - 1]!.toLocation).toBe("人間之里:阿求私室");
    for (const step of path!) {
      expect(SCENES_BY_LOCATION[step.toLocation]).toBeTruthy();
      expect(typeof step.commandNo).toBe("number");
    }
  });

  it("every hop is a real exit of the previous room (a walkable chain)", () => {
    const from = "人間之里:寺子屋";
    const to = "人間之里:鯢呑亭";
    const path = findPath(from, to)!;
    expect(path).not.toBeNull();
    let cur = from;
    for (const step of path) {
      const exits = SCENES_BY_LOCATION[cur]?.exits ?? [];
      const match = exits.find(
        (e) => e.commandNo === step.commandNo && e.toLocation === step.toLocation,
      );
      expect(match, `hop ${cur} -> ${step.toLocation} must be a real exit`).toBeTruthy();
      cur = step.toLocation;
    }
    expect(cur).toBe(to);
  });

  it("returns null for an unreachable destination", () => {
    expect(findPath("人間之里:寺子屋", "不存在的地方")).toBeNull();
  });

  it("finds the shrine ↔ village cross-map path (参道 boundary)", () => {
    // 居間 → … → 参道 → 人間之里 → … exists since 参道 holds the cross-map exit.
    const path = findPath("神社:居間", "人間之里");
    expect(path).not.toBeNull();
    expect(path!.length).toBeGreaterThan(1);
    expect(path![path!.length - 1]!.toLocation).toBe("人間之里");
  });
});
