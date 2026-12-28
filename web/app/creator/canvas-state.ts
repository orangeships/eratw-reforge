import type { Node } from "@xyflow/react";

/** Selection/inspector renders must not reset a drag in progress or discard
 * React Flow's measured dimensions. Only an actual layout edit replaces positions. */
export function reconcileCanvasNodes<T extends Node>(previous: T[], incoming: T[], layoutChanged: boolean): T[] {
  const existing = new Map(previous.map(node => [node.id, node]));
  return incoming.map(node => {
    const current = existing.get(node.id);
    if (!current) return node;
    return {
      ...current, ...node,
      measured: node.measured ?? current.measured,
      position: current.dragging || !layoutChanged ? current.position : node.position,
    };
  });
}
