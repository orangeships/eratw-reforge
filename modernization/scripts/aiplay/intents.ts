/** Player intentions expand to ordinary UI input. Never imports game state/runtime. */
import { hashGuard, type Action, type Guard } from "./engine";
import { createHash } from "node:crypto";

export interface Control {
  testId: string | null;
  name: string;
  disabled: boolean;
  data: Record<string, string | null>;
  title?: string | null;
  pressed?: boolean;
  characterName?: string;
  promptOption?: boolean;
}
export interface IntentView {
  guard: Guard;
  controls: Control[];
  location: string;
  clock: string;
  dialogue: string;
  encounterName: string;
  encounterResult: boolean;
  aiReply?: string;
}
export type Intent =
  | { kind: "read-night-report" }
  | { kind: "visit"; characterId: number }
  | { kind: "move"; location: string }
  | { kind: "command"; commandNo: number; characterId?: number; answers?: string[] }
  | { kind: "report-commission"; characterId: number }
  | { kind: "ai-chat"; characterId: number; message: string };
export interface IntentRequest {
  observedGuard: string;
  intent: Intent;
  /** Bound the complete intention, including one already-sent AI request. */
  timeoutMs: number;
  maxInputs: number;
}
export interface IntentPort {
  inspect(): Promise<IntentView>;
  perform(action: Action): Promise<void>;
  checkpoint(index: number, reason: string): Promise<string[]>;
  log(record: Record<string, unknown>): Promise<void>;
}
export interface IntentResult {
  status: "executed" | "review";
  reason: string;
  inputs: number;
  commandIssued: boolean;
  /** No automatic retry after an input that might already have settled. */
  paths: string[];
  view: IntentView;
  transcript: string[];
}
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
function fields(x: Record<string, unknown>, allowed: string[]): void {
  if (Object.keys(x).some(k => !allowed.includes(k))) throw new Error("Unknown intention field");
}
function integer(x: unknown, low: number, high: number): boolean { return Number.isSafeInteger(x) && Number(x) >= low && Number(x) <= high; }
function short(x: unknown, max: number): x is string { return typeof x === "string" && x.trim().length > 0 && x.length <= max; }
export function validateIntent(input: unknown): IntentRequest {
  if (!record(input)) throw new Error("Intention request must be an object");
  fields(input, ["observedGuard", "intent", "timeoutMs", "maxInputs"]);
  if (typeof input.observedGuard !== "string" || !/^[a-f0-9]{64}$/.test(input.observedGuard)) throw new Error("Intention requires latest observedGuard");
  const timeoutMs = input.timeoutMs ?? 120000;
  const maxInputs = input.maxInputs ?? 80;
  if (!integer(timeoutMs, 1000, 180000) || !integer(maxInputs, 1, 200)) throw new Error("Invalid intention bounds");
  const i = input.intent;
  if (!record(i)) throw new Error("Missing intention");
  switch (i.kind) {
    case "read-night-report": fields(i, ["kind"]); break;
    case "visit": case "report-commission": fields(i, ["kind", "characterId"]); break;
    case "move": fields(i, ["kind", "location"]); if (!short(i.location, 300)) throw new Error("Invalid location"); break;
    case "ai-chat": fields(i, ["kind", "characterId", "message"]); if (!short(i.message, 1000)) throw new Error("Invalid chat message"); break;
    case "command":
      fields(i, ["kind", "commandNo", "characterId", "answers"]);
      if (!integer(i.commandNo, 0, 99999)) throw new Error("Invalid command number");
      if (i.answers !== undefined && (!Array.isArray(i.answers) || i.answers.length > 12 || i.answers.some(a => !short(a, 300)))) throw new Error("Invalid explicit menu answers");
      break;
    default: throw new Error("Unsupported intention");
  }
  if ((i.kind !== "move" && i.kind !== "command" && i.kind !== "read-night-report") || i.characterId !== undefined) {
    if (!integer(i.characterId, 1, 99999)) throw new Error("Invalid character ID");
  }
  return { observedGuard: input.observedGuard, intent: i as Intent, timeoutMs: timeoutMs as number, maxInputs: maxInputs as number };
}
export function commandCatalog(view: IntentView): string[] {
  return view.controls.filter(c => c.testId === "action-button").map(c => `${c.data["command-no"]}:${c.name}:${c.disabled}`).sort();
}
/** Includes target identity and live commands, unlike the low-level boundary token. */
export function hashIntentView(view: IntentView): string {
  const controls = view.controls.filter(c => ["action-button", "scene-roster-name", "scene-portrait", "whereabouts-track"].includes(c.testId ?? ""))
    .map(c => [c.testId, c.name, c.disabled, c.data, c.pressed]);
  return createHash("sha256").update(JSON.stringify([hashGuard(view.guard), view.location, view.clock, controls])).digest("hex");
}
const norm = (s: string): string => s.replace(/[\[\]［］\s]/gu, "");
function one(view: IntentView, testId: string, data?: Record<string, string>): Control | undefined {
  const found = view.controls.filter(c => c.testId === testId && Object.entries(data ?? {}).every(([k, v]) => c.data[k] === v));
  if (found.length > 1) throw new Error(`ambiguous-intent-control:${testId}`);
  return found[0];
}
const click = (c: Control): Action => ({ type: "click", target: { testId: c.testId!, data: Object.fromEntries(Object.entries(c.data).filter((entry): entry is [string, string] => entry[1] !== null)) } });

/** One AI decision, many locally checked UI steps. Only known mechanical surfaces are consumed. */
export async function runIntent(input: unknown, port: IntentPort, now: () => number = Date.now): Promise<IntentResult> {
  const request = validateIntent(input);
  const intent = request.intent;
  let view = await port.inspect();
  const initialSignals = new Set(view.guard.signals);
  const deadline = now() + request.timeoutMs;
  let inputs = 0;
  let commandIssued = false;
  let answersUsed = 0;
  let searches = 0;
  let routeActive = false;
  let targetName = "";
  let chatStage: "open" | "fill" | "send" | "sent" = "open";
  let reason = "intention-timeout";
  const transcript: string[] = [];
  let previousReply = "";
  let receivedReply = false;
  let settlementChecked = false;
  let destinationVerified = false;
  let resamples = 0;
  const characterId = "characterId" in intent ? intent.characterId : undefined;
  const execute = async (action: Action, beforeSend?: () => void): Promise<void> => {
    if (inputs >= request.maxInputs) throw new Error("intention-input-limit");
    // Detect a choice/error arriving between planning this input and sending it.
    const current = await port.inspect();
    if (action.type === "wait") { view = current; await port.perform(action); view = await port.inspect(); return; }
    if (hashIntentView(current) !== hashIntentView(view)) {
      view = current;
      throw new Error("intention-resample");
    }
    inputs++;
    beforeSend?.();
    await port.perform(action);
    await port.log({ intent: intent.kind, input: inputs, action });
    view = await port.inspect();
  };
  try {
    if (hashIntentView(view) !== request.observedGuard) throw new Error("observed-guard-mismatch");
    while (now() < deadline) {
      try {
      const g = view.guard;
      if (view.dialogue.trim() && transcript.at(-1) !== view.dialogue) transcript.push(view.dialogue);
      if (chatStage === "sent" && !g.pending.length && view.aiReply?.trim() && view.aiReply !== previousReply) receivedReply = true;
      if (g.errors.length) throw new Error("page-error");
      if (g.signals.some(s => !initialSignals.has(s))) throw new Error("visible-acquisition-signal-review");
      if (intent.kind === "read-night-report") {
        if (g.choices.length || g.dialogs.length) throw new Error("night-event-review");
        if (g.night !== "settlement") throw new Error("night-stage-review");
        if (g.pending.length) { await execute({ type: "wait", ms: 500 }); continue; }
        // Read-only presentation advancement, never the morning barrier/continue button.
        if (one(view, "night-continue-menu")) return { status: "executed", reason: "night-report-read", inputs, commandIssued, paths: [], view, transcript };
        const more = one(view, "night-more");
        if (!more || more.disabled) throw new Error("night-report-control-unavailable");
        await execute(click(more)); continue;
      }
      if (g.night || !g.screen.includes("game-client")) throw new Error("night-or-non-game-review");
      // Never answer a story/kojo choice. Explicit menu answers only apply after our command.
      if (g.choices.length) {
        const expected = intent.kind === "command" && commandIssued ? intent.answers?.[answersUsed] : undefined;
        const menu = one(view, "prompt-menu");
        if (!expected || !menu || !g.choices.every(c => c.startsWith("prompt-option:"))) throw new Error("new-choice-review");
        const choices = view.controls.filter(c => c.name === expected && c.promptOption);
        if (choices.length !== 1 || choices[0]!.disabled) throw new Error("expected-menu-answer-unavailable");
        await execute({ type: "click", target: { name: expected } }); answersUsed++; continue;
      }
      const unknown = g.dialogs.filter(d => !(d === "excom-panel:所在地察觉" || d.startsWith("walk-encounter:")));
      if (unknown.length) throw new Error("unknown-dialog-review");
      // Waiting is local and bounded. Never skip/cancel/re-send an AI request.
      if (g.pending.length) { await execute({ type: "wait", ms: 500 }); continue; }
      const walk = one(view, "walk-encounter");
      if (walk) {
        if (!routeActive) throw new Error("unplanned-encounter-review");
        if (view.encounterResult) { await execute(click(walk)); continue; }
        const stopHere = characterId !== undefined && targetName && norm(view.encounterName) === norm(targetName);
        const choice = one(view, stopHere ? "walk-stop" : "walk-greet");
        if (!choice || choice.disabled) throw new Error("encounter-choice-unavailable");
        await execute(click(choice)); continue;
      }
      // Reveal all ordinary narration, without choosing an answer or skipping a speaker.
      const reveal = one(view, "interaction-show-all") ?? one(view, "interaction-more-button");
      const stream = one(view, "interaction-stream");
      const close = one(view, "interaction-exit-button");
      const editingChat = intent.kind === "ai-chat" && (chatStage === "fill" || chatStage === "send");
      const narration = editingChat ? undefined : reveal ?? (stream?.title ? stream : undefined) ?? close;
      if (narration) { await execute(click(narration)); continue; }

      if (commandIssued && (intent.kind !== "ai-chat" || chatStage === "sent")) {
        if (!settlementChecked) { settlementChecked = true; await execute({ type: "wait", ms: 500 }); continue; }
        if (intent.kind === "ai-chat" && !receivedReply) throw new Error("ai-reply-unverified");
        if (intent.kind === "command" && answersUsed !== (intent.answers?.length ?? 0)) throw new Error("expected-menu-not-shown");
        return { status: "executed", reason: "ui-flow-finished", inputs, commandIssued, paths: [], view, transcript };
      }
      if (intent.kind === "move") {
        if (destinationVerified) return { status: "executed", reason: "arrived", inputs, commandIssued, paths: [], view, transcript };
        if (norm(view.location) === norm(intent.location)) return { status: "executed", reason: "arrived", inputs, commandIssued, paths: [], view, transcript };
        const room = one(view, "colored-map-roomlabel", { room: intent.location });
        if (room?.disabled && room.title?.startsWith("当前所在")) {
          const closeMap = one(view, "map-close");
          if (!closeMap) throw new Error("map-close-unavailable");
          await execute(click(closeMap), () => { destinationVerified = true; }); continue;
        }
        if (room && !room.disabled) { routeActive = true; await execute(click(room)); continue; }
        if (one(view, "colored-map")) throw new Error("destination-unavailable-on-current-map");
        const map = one(view, "excom-move") ?? one(view, "open-map-button");
        if (!map || map.disabled) throw new Error("map-unavailable");
        await execute(click(map)); continue;
      }
      if (characterId !== undefined) {
        const data = { chara: String(characterId) };
        const present = one(view, "scene-roster-name", data) ?? one(view, "scene-portrait", data);
        const where = one(view, "excom-whereabouts-body");
        if (where) {
          if (present) {
            const exit = one(view, "excom-panel-close");
            if (!exit) throw new Error("whereabouts-close-unavailable");
            await execute(click(exit)); continue;
          }
          const track = one(view, "whereabouts-track", data);
          if (!track || track.disabled) throw new Error("character-not-found-on-current-map");
          if (++searches > 3) throw new Error("character-keeps-moving-review");
          targetName = track.characterName ?? "";
          routeActive = true; await execute(click(track)); continue;
        }
        if (!present) {
          const search = one(view, "excom-whereabouts");
          if (!search || search.disabled) throw new Error("whereabouts-unavailable");
          await execute(click(search)); continue;
        }
        if (!present.pressed && present.data.selected !== "true") { await execute(click(present)); continue; }
        if (intent.kind === "visit") return { status: "executed", reason: "character-selected", inputs, commandIssued, paths: [], view, transcript };
      }
      if (intent.kind === "ai-chat") {
        const input = one(view, "interaction-ai-chat-input");
        if (chatStage === "open") {
          const button = one(view, "ai-chat-button");
          if (!button || button.disabled) throw new Error("ai-chat-unavailable");
          await execute(click(button)); chatStage = "fill"; continue;
        }
        if (!input) throw new Error("chat-input-unavailable");
        if (chatStage === "fill") { await execute({ type: "fill", target: { testId: input.testId! }, value: intent.message }); chatStage = "send"; continue; }
        // The form's accessible text is also "[发送]"; it is not the submit button.
        const send = view.controls.filter(c => c.name === "[发送]" && c.testId !== "interaction-ai-chat-input");
        if (send.length !== 1 || send[0]!.disabled) throw new Error("chat-send-unavailable");
        previousReply = view.aiReply ?? "";
        await execute({ type: "click", target: send[0]!.testId ? { testId: send[0]!.testId } : { name: "[发送]" } }, () => { commandIssued = true; });
        chatStage = "sent"; continue;
      }
      const no = intent.kind === "report-commission" ? 366 : intent.kind === "command" ? intent.commandNo : undefined;
      if (no === undefined) throw new Error("unhandled-intention");
      const command = one(view, "action-button", { "command-no": String(no) });
      if (!command || command.disabled) throw new Error("command-unavailable");
      if (intent.kind === "report-commission" && command.name !== "委托报告") throw new Error("commission-not-ready-to-report");
      await execute({ type: "command", commandNo: no }, () => { commandIssued = true; });
      } catch (error) {
        if (error instanceof Error && error.message === "intention-resample" && ++resamples <= 8) {
          // A normal arrival/typing completion can race the planned input.
          // Re-enter the same state machine; it will stop on any unknown event.
          await port.log({ intent: intent.kind, resample: resamples, guard: view.guard });
          await port.perform({ type: "wait", ms: 250 });
          view = await port.inspect();
          continue;
        }
        throw error;
      }
    }
  } catch (error) { reason = error instanceof Error ? error.message : "intention-error"; }
  await port.log({ intent: intent.kind, reason, inputs, commandIssued });
  // Every uncertain result returns a complete page for AI fallback. Never retry a settlement.
  const paths = await port.checkpoint(inputs, reason);
  return { status: "review", reason, inputs, commandIssued, paths, view, transcript };
}
