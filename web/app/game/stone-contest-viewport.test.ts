import { describe, it, expect } from "vitest";
import { stoneContestViewport } from "./stone-contest-viewport.js";
import { stoneOperationFromPointer } from "../../../modernization/runtime/state/stone-contest-physics.js";

describe("stone contest canvas geometry", () => {
  it.each([[1280, 730], [375, 660], [900, 360]])("uses the same scale for touching stones and input at %i x %i", (width, height) => {
    const viewport = stoneContestViewport(width, height);
    expect(viewport.x(5400) - viewport.x(4600)).toBeCloseTo(800 * viewport.scale);
    const rectLeft = 40;
    const operation = stoneOperationFromPointer(0, rectLeft + viewport.x(6200), rectLeft + viewport.left, viewport.worldWidth, 0, 0, 0);
    expect(operation.xQ).toBe(6200);
  });
});

it.each([[1280, 650], [390, 770], [900, 360]])("keeps a rotated preview below the scoreboard at %i x %i", (width, height) => {
  const v = stoneContestViewport(width, height);
  expect(v.floorY - 8050 * v.scale).toBeGreaterThanOrEqual(width <= 760 ? 64 : 88);
});

it("keeps a tall tower and its next release visible with an accurate pointer", () => {
  const v = stoneContestViewport(1280, 650, 13_000);
  expect(v.releaseQ).toBeGreaterThan(13_000);
  expect(v.floorY - (v.releaseQ + 1800) * v.scale).toBeGreaterThan(88);
  expect(stoneOperationFromPointer(0, v.x(5250), v.left, v.worldWidth, 0, 0, 0).xQ).toBe(5250);
});
