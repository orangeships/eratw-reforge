import { describe, expect, it } from "vitest";
import { clampDragVector, dragToDirectionalInput } from "./touch-gesture.js";

describe("touch gesture input", () => {
  it("keeps a stationary touch inside the dead zone", () => {
    expect(dragToDirectionalInput(3, -4)).toEqual({
      left: false,
      right: false,
      up: false,
      down: false,
      focus: false,
    });
  });

  it("maps a short diagonal drag to focused movement", () => {
    expect(dragToDirectionalInput(-18, 15)).toEqual({
      left: true,
      right: false,
      up: false,
      down: true,
      focus: true,
    });
  });

  it("maps a long drag to normal-speed movement", () => {
    expect(dragToDirectionalInput(52, -40)).toEqual({
      left: false,
      right: true,
      up: true,
      down: false,
      focus: false,
    });
  });

  it("clamps the rendered stick without changing its direction", () => {
    const vector = clampDragVector(60, 80, 50);
    expect(vector.x).toBeCloseTo(30);
    expect(vector.y).toBeCloseTo(40);
  });
});
