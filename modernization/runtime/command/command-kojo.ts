import type { ObservationEvent } from "../../schemas/types.js";
import type { CommandContext, CommandKojoChoiceSession } from "./types.js";
import { createRng } from "./rng.js";
import { cloneGameState } from "../state/game-state.js";
import { allowOriginalEffects, withAiPresentation } from "../state/original-effects.js";
import { committableKojoEffects } from "../kojo/effects.js";
import { withKojoClock } from "../kojo/kojo-clock.js";
import type { KojoHostEvent, KojoResolution, KojoStagedEffect } from "../kojo/types.js";
import { CFLAG_ID, FLAG_ID } from "../state/settlement.js";

export interface CommandKojoCollection {
  events: ObservationEvent[];
  effects: KojoStagedEffect[];
  pendingKojoChoice?: CommandKojoChoiceSession;
  /** The actual route resolution that produced `events` (AI-PREPARE-PERF-PLAN
   *  §4.C)：eligibility 可直接复用，避免对同一命令做第二次完整求值。 */
  resolution?: KojoResolution;
}

/** Translate committed ERB presentation requests into session-owned events.
 * Keeping them distinct from DIALOGUE_LINE prevents visuals from becoming
 * quoted prose or escaping an ERB transaction that later rolls back. */
export function kojoHostEventsToObservationEvents(
  hostEvents: readonly KojoHostEvent[] | undefined,
  charaNum: number,
  now: () => number,
): ObservationEvent[] {
  return (hostEvents ?? []).map((event) => event.kind === "reset-color"
    ? { kind: "KOJO_HOST_EVENT" as const, timestamp: now(), charaNum, operation: "reset-color" as const }
    : {
      kind: "KOJO_HOST_EVENT" as const,
      timestamp: now(),
      charaNum,
      operation: "host-call" as const,
      name: event.name,
      args: [...event.args],
      stringArgs: [...event.stringArgs],
    });
}

export function collectCommandKojo(
  ctx: CommandContext,
  target: number = ctx.target,
  commandNo: number = ctx.commandNo,
  choices: readonly number[] = [],
  kojoTimeMs?: number,
): CommandKojoCollection {
  if (!ctx.dialogueRouter || target <= 0) return { events: [], effects: [] };
  const targetSlot = ctx.state.charas[target];
  // Frozen targets cannot speak or execute personal Kojo effects. Command
  // handlers still retain their own narration (for example, time-stop work).
  if (
    (ctx.state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0 &&
    (targetSlot?.state.CFLAG[CFLAG_ID.時間停止行動] ?? 0) === 0
  ) return { events: [], effects: [] };
  const rng = createRng(commandKojoSeed(ctx));
  const continuation = choices.length === 0
    ? ctx.dialogueRouter.collectContinuation?.(target, commandNo, ctx.state, rng)
    : undefined;
  if (continuation) {
    const lines = continuation.resolution.lines;
    const events = lines.map((line) => ({
      kind: "DIALOGUE_LINE" as const,
      timestamp: ctx.now(),
      charaNum: target,
      text: line.text,
      form: line.form,
    }));
    if (continuation.pending && continuation.continuationId) {
      return {
        events,
        effects: [],
        resolution: continuation.resolution,
        pendingKojoChoice: {
          kind: "command",
          charaNum: target,
          commandNo,
          seed: commandKojoSeed(ctx),
          choices: [],
          options: continuation.pending.options,
          continuationId: continuation.continuationId,
          continuationValues: continuation.pending.values,
          continuationInputMode: continuation.pending.inputMode,
        },
      };
    }
    return {
      events: [...events, ...kojoHostEventsToObservationEvents(continuation.resolution.hostEvents, target, ctx.now)],
      effects: continuation.resolution.effects,
      resolution: continuation.resolution,
    };
  }
  // Pin one clock across a linked command's nested dialogue and replays.
  const clock = kojoTimeMs ?? (ctx.dialogueRouter.usesLinkedCommand?.(target, commandNo, ctx.state) ? ctx.now() : undefined);
  const snapshot = clock === undefined ? ctx.state : withKojoClock(ctx.state, clock);
  const interactive = ctx.dialogueRouter.collectInteractive?.(
    target,
    commandNo,
    snapshot,
    rng,
    choices,
  );
  const detailed = interactive
    ? null
    : ctx.dialogueRouter.collectDetailed?.(target, commandNo, snapshot, rng);
  const lines = interactive?.lines ?? detailed?.lines ?? ctx.dialogueRouter.collect(target, commandNo, snapshot, rng);
  const events = lines.map((line) => ({
    kind: "DIALOGUE_LINE" as const,
    timestamp: ctx.now(),
    charaNum: target,
    text: line.text,
    form: line.form,
  }));
  const hostEvents = interactive ? [] : kojoHostEventsToObservationEvents(detailed?.hostEvents, target, ctx.now);
  if (interactive?.pending) {
    return {
      events: [...events, ...hostEvents],
      effects: [],
      resolution: interactive,
      pendingKojoChoice: {
        kind: "command",
        charaNum: target,
        commandNo,
        seed: commandKojoSeed(ctx),
        kojoTimeMs: clock,
        ...(clock !== undefined && { replay: { state: cloneGameState(ctx.state), sourceRevision: interactive.sourceRevision } }),
        choices,
        options: interactive.pending.options,
      },
    };
  }
  return {
    events: [...events, ...hostEvents],
    effects: interactive?.effects ?? detailed?.effects ?? [],
    resolution: interactive ?? detailed ?? undefined,
  };
}

export function collectCommandKojoEvents(
  ctx: CommandContext,
  target: number = ctx.target,
  commandNo: number = ctx.commandNo,
): ObservationEvent[] {
  return collectCommandKojo(ctx, target, commandNo).events;
}

export function commandKojoSeed(ctx: CommandContext): number {
  return ctx.rngSeed ?? ctx.commandNo * 100003 + ctx.state.time.tickValue;
}

/** A battle has already settled by the time the reader can answer. Keep
 * the result parameters and evaluate choices on the pre-reward snapshot.
 * Only the returned effects can be applied to the current game. */
export function collectDanmakuKojo(
  ctx: CommandContext,
  remaining: number,
  masterRemaining: number,
  choices: readonly number[] = [],
): CommandKojoCollection {
  const seed = ctx.rngSeed ?? ctx.state.time.tickValue + 480;
  const response = ctx.dialogueRouter?.resolveDanmakuKojoDetailed?.(
    ctx.target, "戦闘後", ctx.state, createRng(seed), remaining, masterRemaining, choices,
  );
  if (!response) return { events: [], effects: [] };
  const events = response.lines.map(line => ({
    kind: "DIALOGUE_LINE" as const, timestamp: ctx.now(), charaNum: ctx.target, text: line.text, form: line.form,
  }));
  if (!response.pending) return { events, effects: response.effects, resolution: response };
  return {
    events, effects: [], resolution: response,
    pendingKojoChoice: {
      kind: "command", charaNum: ctx.target, commandNo: 480, seed, choices,
      options: response.pending.options,
      replay: { state: cloneGameState(ctx.state), danmaku: { remaining, masterRemaining }, sourceRevision: response.sourceRevision },
    },
  };
}

export function commandKojoEventsFromSession(
  ctx: CommandContext,
  session: Pick<CommandKojoChoiceSession, "charaNum" | "commandNo" | "choices" | "kojoTimeMs" | "replay">,
): CommandKojoCollection {
  // A multi-step answer is one transaction. Keep the original scene and the
  // strongest AI guard seen at entry or any answer, even if disabled later.
  const original = session.replay?.state;
  const replay = original
    ? { ...ctx, state: allowOriginalEffects(ctx.state) ? original : withAiPresentation(original, true) }
    : ctx;
  const battle = session.replay?.danmaku;
  const result = battle
    ? collectDanmakuKojo(replay, battle.remaining, battle.masterRemaining, session.choices)
    : collectCommandKojo(replay, session.charaNum, session.commandNo, session.choices, session.kojoTimeMs);
  if (session.replay?.sourceRevision && result.resolution?.sourceRevision !== session.replay.sourceRevision) {
    const detail = "KOJO_SOURCE changed while awaiting a choice";
    return { events: [], effects: [], resolution: {
      status: "unsupported", lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [detail],
      diagnostics: [{ code: "unsupported-effect", detail }],
    } };
  }
  if (original && !allowOriginalEffects(replay.state)) {
    return { ...result, effects: committableKojoEffects(replay.state, result.effects) };
  }
  return result;
}
