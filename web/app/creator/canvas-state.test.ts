import { describe, expect, it } from "vitest";
import type { Node } from "@xyflow/react";
import { reconcileCanvasNodes } from "./canvas-state.js";

const node = (id: string, x = 0): Node => ({ id, position: { x, y: 20 }, data: {} });
describe("canvas drag reconciliation", () => {
  it("keeps live coordinates and measurements through selection/inspector renders", () => {
    const current: Node = { ...node("a", 180), dragging: true, measured: { width: 280, height: 110 } };
    const selected: Node = { ...node("a"), selected: true };
    const result = reconcileCanvasNodes([current], [selected], false)[0]!;
    expect(result.position.x).toBe(180);
    expect(result.selected).toBe(true);
    expect(result.dragging).toBe(true);
    expect(result.measured).toEqual(current.measured);
    expect(reconcileCanvasNodes([{ ...result, dragging: false }], [selected], false)[0]!.position.x).toBe(180);
  });
  it("applies explicit layout edits after dragging and never resurrects deleted nodes", () => {
    const previous = [{ ...node("a", 180), dragging: false }, node("deleted")];
    const result = reconcileCanvasNodes(previous, [node("a", 400), node("new", 500)], true);
    expect(result.map(item => [item.id, item.position.x])).toEqual([["a", 400], ["new", 500]]);
  });
  it("does not interrupt an active drag when other nodes change layout", () => {
    const result = reconcileCanvasNodes([{ ...node("a", 180), dragging: true }, node("b")], [node("a", 400), node("b", 300)], true);
    expect(result.map(item => item.position.x)).toEqual([180, 300]);
  });
});
