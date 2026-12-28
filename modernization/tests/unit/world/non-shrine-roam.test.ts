/**
 * Phase 7 — non-shrine residents actually roam (Bug fix 2026-07-04).
 *
 * The deterministic NPC-location function previously had a hard
 * `slot.location.startsWith("神社:")` gate that made every non-shrine
 * resident frozen at their home room. After the fix, the gate falls
 * through to `roamInHomeMap` which picks a random 1-hop neighbor.
 */
import { describe, it, expect } from "vitest";
import { buildInitialState } from "../../../../web/app/state/game-state-store";
import { reprojectSchedules, seedRoomNeighbors } from "../../../runtime/world/scheduler";
import scenesBundle from "../../../../web/app/game/scenes.bundle.json";

// Bootstrap the roam-neighbor table from the committed scene data so
// every playable map gets walkable edges for its residents.
seedRoomNeighbors(
  scenesBundle as ReadonlyArray<{
    location: string;
    exits: ReadonlyArray<{ toLocation: string }>;
  }>,
);

const ZERO_RNG = {
  next: () => 0,
  int: () => 0,
  pick: <T>(a: readonly T[]) => a[0]!,
};

const MIDDAY_TICK = 480 + 240;

/** Sample where a chara stands across the daytime hours. `roamInHomeMap` is a
 *  deterministic snapshot keyed on the hour bucket (with a "stay home" phase),
 *  so a single tick may legitimately return home — the roam is proven by the
 *  VARIETY of rooms visited across the day, not by movement at one instant. */
function daytimeRooms(charaNum: number): Set<string> {
  const rooms = new Set<string>();
  for (const hour of [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]) {
    const s = buildInitialState(0);
    const tick = hour * 60;
    s.time.tickValue = tick;
    reprojectSchedules(s, 0, tick, () => 0);
    rooms.add(s.charas[charaNum]!.location);
  }
  return rooms;
}

describe("non-shrine resident roam (regression 2026-07-04)", () => {
  it("永遠亭 resident roams several rooms within 永遠亭 across the day", () => {
    const rooms = daytimeRooms(72);
    // Visits ≥2 distinct rooms over the day (no longer frozen at one room)…
    expect(rooms.size).toBeGreaterThanOrEqual(2);
    // …all inside 永遠亭 (never wanders into an unbuilt / off-map room).
    for (const r of rooms) expect(r.startsWith("永遠亭:")).toBe(true);
  });

  it("霧之湖 resident roams several rooms within 霧之湖 across the day", () => {
    const rooms = daytimeRooms(14);
    expect(rooms.size).toBeGreaterThanOrEqual(2);
    for (const r of rooms) expect(r.startsWith("霧之湖:")).toBe(true);
  });

  it("shrine residents still roam inside 神社 (no regression)", () => {
    const home5 = buildInitialState(0).charas[5]!.homeLocation!;
    const s2 = buildInitialState(0);
    s2.time.tickValue = MIDDAY_TICK + 5;
    reprojectSchedules(s2, MIDDAY_TICK, MIDDAY_TICK + 5, () => 0, {
      rng: { int: () => 5, next: () => 0, pick: <T>(a: readonly T[]) => a[Math.min(1, a.length - 1)]! },
    });
    const after = s2.charas[5]!.location;
    expect(after).not.toBe(home5);
    expect(after.startsWith("神社:")).toBe(true);
  });
});