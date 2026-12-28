/** Player-side automation only. This module has no game, filesystem or network imports. */
import { createHash } from "node:crypto";
export interface Target {
  testId?: string;
  name?: string;
  /** Exact visible tooltip, used by repeated SAVE/LOAD slot buttons. */
  title?: string;
  /** Attribute suffixes: { room: "..." } matches data-room. No CSS selectors. */
  data?: Record<string, string>;
}
export const KEYS = ["Enter", "Escape", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"] as const;
export type Action = (
  | { type: "command"; commandNo: number }
  | { type: "click"; target: Target }
  | { type: "fill"; target: Target; value: string }
  | { type: "key"; key: typeof KEYS[number]; target?: Target }
  | { type: "wait"; ms: number }
  | { type: "scroll"; deltaY: number; target?: Target }
) & { expectAfter?: { screen?: string; scene?: string } };
export interface Plan { observedGuard: string; checkpointEvery: number; actions: Action[] }
export interface Guard {
  screen: string;
  scene: string;
  night: string;
  dialogs: string[];
  choices: string[];
  pending: string[];
  errors: string[];
  signals: string[];
}
export interface Port {
  guard(): Promise<Guard>;
  perform(action: Action): Promise<void>;
  checkpoint(index: number, reason: string): Promise<string[]>;
  log(record: Record<string, unknown>): Promise<void>;
}
export interface BatchResult {
  status: "complete" | "stopped";
  reason: string;
  completed: number;
  remaining: number;
  paths: string[];
}
function object(v: unknown): v is Record<string, unknown> { return !!v && typeof v === "object" && !Array.isArray(v); }
function only(v: Record<string, unknown>, keys: string[]): void {
  if (Object.keys(v).some(k => !keys.includes(k))) throw new Error("Unknown plan/action/target field");
}
function target(v: unknown): void {
  if (!object(v)) throw new Error("Target must be an object");
  only(v, ["testId", "name", "title", "data"]);
  if (v.testId === undefined && v.name === undefined) throw new Error("Target needs testId or exact name");
  for (const key of ["testId", "name", "title"]) {
    if (v[key] !== undefined && (typeof v[key] !== "string" || !(v[key] as string).trim() || (v[key] as string).length > 300)) throw new Error("Invalid target text");
  }
  if (v.data !== undefined && (!object(v.data) || Object.entries(v.data).some(([k, val]) => !/^[a-z][a-z0-9-]*$/.test(k) || typeof val !== "string" || val.length > 300))) throw new Error("Invalid data attribute filter");
}
export function validatePlan(input: unknown): Plan {
  if (!object(input)) throw new Error("Plan must be an object");
  only(input, ["observedGuard", "checkpointEvery", "actions"]);
  if (typeof input.observedGuard !== "string" || !/^[a-f0-9]{64}$/.test(input.observedGuard)) throw new Error("Plan requires observedGuard from the latest observe/checkpoint summary.guardToken");
  const every = input.checkpointEvery ?? 5;
  if (!Number.isInteger(every) || (every as number) < 1 || (every as number) > 5) throw new Error("checkpointEvery must be 1..5");
  if (!Array.isArray(input.actions) || input.actions.length > 100) throw new Error("actions must be an array with at most 100 entries");
  for (const a of input.actions) {
    if (!object(a)) throw new Error("Invalid action");
    if (a.expectAfter !== undefined) {
      if (!object(a.expectAfter)) throw new Error("Invalid expectAfter");
      only(a.expectAfter, ["screen", "scene"]);
      if (!Object.keys(a.expectAfter).length || Object.values(a.expectAfter).some(v => typeof v !== "string" || v.length > 500)) throw new Error("Expected screen/scene must be exact strings");
    }
    switch (a.type) {
      case "command": only(a, ["type", "commandNo", "expectAfter"]); if (!Number.isSafeInteger(a.commandNo) || (a.commandNo as number) < 0) throw new Error("Invalid commandNo"); break;
      case "click": only(a, ["type", "target", "expectAfter"]); target(a.target); break;
      case "fill": only(a, ["type", "target", "value", "expectAfter"]); target(a.target); if (typeof a.value !== "string" || a.value.length > 1000) throw new Error("fill value must be <=1000 characters"); break;
      case "key": only(a, ["type", "key", "target", "expectAfter"]); if (!(KEYS as readonly unknown[]).includes(a.key)) throw new Error("Unsupported key"); if (a.target !== undefined) target(a.target); break;
      case "wait": only(a, ["type", "ms", "expectAfter"]); if (!Number.isInteger(a.ms) || (a.ms as number) < 0 || (a.ms as number) > 10000) throw new Error("wait ms must be 0..10000"); break;
      case "scroll": only(a, ["type", "deltaY", "target", "expectAfter"]); if (!Number.isFinite(a.deltaY) || Math.abs(a.deltaY as number) > 2000) throw new Error("scroll deltaY must be within +/-2000"); if (a.target !== undefined) target(a.target); break;
      default: throw new Error("Unsupported action type");
    }
  }
  return { observedGuard: input.observedGuard, checkpointEvery: every as number, actions: input.actions as Action[] };
}
/** Used for both the HTTP debugger and each advertised websocket URL. */
export function assertLoopback(raw: string, websocket = false): URL {
  const url = new URL(raw);
  const protocols = websocket ? ["ws:", "wss:"] : ["http:", "https:"];
  if (!protocols.includes(url.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.username || url.password || url.hash || url.search) throw new Error("CDP endpoint must be a credential-free loopback URL");
  if (!websocket && url.pathname !== "/") throw new Error("CDP HTTP endpoint must have no path");
  return url;
}
export function hashGuard(guard: Guard): string {
  const { screen, scene, night, dialogs, choices, pending, errors, signals } = guard;
  return createHash("sha256").update(JSON.stringify([screen, scene, night, ...[dialogs, choices, pending, errors, signals].map(values => [...values].sort())])).digest("hex");
}
export function boundary(before: Guard, after: Guard, expected?: Action["expectAfter"]): string | undefined {
  if (after.errors.length) return "page-error";
  if (after.signals.some(signal => !before.signals.includes(signal))) return "visible-acquisition-signal-review";
  if (before.night !== after.night) return "night-stage-changed";
  if (after.pending.length) return "pending";
  if (JSON.stringify(before.choices) !== JSON.stringify(after.choices)) return "choice-changed";
  if (JSON.stringify(before.dialogs) !== JSON.stringify(after.dialogs)) return "dialog-changed";
  if (expected?.screen !== undefined ? expected.screen !== after.screen : before.screen !== after.screen) return "screen-changed";
  if (expected?.scene !== undefined ? expected.scene !== after.scene : before.scene !== after.scene) return "scene-changed";
  return undefined;
}
export async function runBatch(planInput: unknown, port: Port): Promise<BatchResult> {
  const plan = validatePlan(planInput);
  let completed = 0;
  let reason = "plan-complete";
  const paths: string[] = [];
  let capturedStep = -1;
  const evidence = async (why: string): Promise<void> => {
    if (capturedStep === completed) return;
    paths.push(...await port.checkpoint(completed, why));
    capturedStep = completed;
  };
  try {
    let previous = await port.guard();
    const guarded = previous.choices.length || previous.dialogs.length || previous.night || previous.pending.length;
    if (plan.observedGuard !== hashGuard(previous)) reason = "observed-guard-mismatch";
    else if (previous.errors.length) reason = "page-error";
    else if (guarded && plan.actions.length > 1) reason = "guarded-start-requires-single-step";
    else if (previous.pending.length && plan.actions.some(a => a.type !== "wait")) reason = "pending-start-allows-wait-only";
    else {
      for (const action of plan.actions) {
        // Recheck asynchronous UI changes immediately before every input.
        const current = await port.guard();
        const changed = boundary(previous, current);
        if (changed && !(changed === "pending" && action.type === "wait" && plan.actions.length === 1)) { reason = changed; break; }
        await port.perform(action);
        completed++;
        const after = await port.guard();
        const stop = boundary(current, after, action.expectAfter);
        await port.log({ step: completed, action, guard: after, boundary: stop ?? null });
        if (stop || completed % plan.checkpointEvery === 0 || completed === plan.actions.length) {
          await evidence(stop ?? (completed === plan.actions.length ? "plan-complete" : "interval"));
        }
        previous = after;
        if (stop) { reason = stop; break; }
      }
    }
  } catch (error) {
    reason = error instanceof Error ? error.message : "automation-error";
    await port.log({ step: completed, error: reason });
  }
  await evidence(reason);
  return { status: reason === "plan-complete" ? "complete" : "stopped", reason, completed, remaining: plan.actions.length - completed, paths };
}
