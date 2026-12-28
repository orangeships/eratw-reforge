import type { PlayCondition, PlayInstance, PlayLocalValue } from "./types.js";

export function playLocalNumber(value: PlayLocalValue | undefined): number {
  if (Array.isArray(value)) return value.length;
  if (typeof value === "boolean") return Number(value);
  return value ?? 0;
}

export function evaluatePlayCondition(condition: PlayCondition, state: Pick<PlayInstance, "values" | "tick" | "catalog">): boolean {
  if ("all" in condition) return condition.all.every(child => evaluatePlayCondition(child, state));
  if ("any" in condition) return condition.any.some(child => evaluatePlayCondition(child, state));
  if ("has" in condition) return playLocalNumber(state.values[condition.has]) > 0;
  if ("atLeast" in condition) return playLocalNumber(state.values[condition.atLeast[0]]) >= condition.atLeast[1];
  if ("compare" in condition) {
    const [left, comparator, right] = condition.compare;
    const a = playLocalNumber(state.values[left]);
    const b = playLocalNumber(state.values[right]);
    switch (comparator) {
      case "lt": return a < b;
      case "lte": return a <= b;
      case "eq": return a === b;
      case "gte": return a >= b;
      case "gt": return a > b;
    }
  }
  const elapsed = state.tick - state.catalog.startTick;
  if ("before" in condition) return elapsed < condition.before;
  return elapsed >= condition.after;
}
