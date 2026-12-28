/**
 * Phase 5A — `resolveCommand` skeleton tests.
 *
 * Pins the three behaviors 5F will rely on when it switches
 * `apply_intent` from prototype command tables to this resolver:
 *
 * - Unknown `commandNo` → `outcome: "noop"` + `StatusMessage` +
 *   `unknown_command` `failReason`. State reference preserved.
 * - `execCheck` returning `{ ok: false }` → `outcome: "blocked"` +
 *   `StatusMessage` + `failReason`. Handler NOT called.
 * - Happy path: handler's `CommandResult` propagates unchanged.
 *
 * The 5A contract is "5B+ handlers get a real CommandContext with a
 * deterministic RNG; they return a CommandResult; the resolver does
 * not wrap it." These tests guard that contract.
 */

import { describe, it, expect, vi } from "vitest";
import {
  CommandCatalog,
  resolveCommand,
  type CommandContext,
  type CommandHandler,
  type HandlerEntry,
  type ResolverDeps,
} from "../../../runtime/command/index.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { mockIssueCommandIntent } from "../../../schemas/mock.js";
import { emptyCharaSlotState, openStoneContestLobby, type GameState } from "../../../runtime/state/index.js";
import type { DialogueRouter } from "../../../runtime/kojo/types.js";
import { enterHMode } from "../../../runtime/command/h-mode.js";
import { CFLAG_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";

// ---------------------------------------------------------------------------
// Stub helpers
// ---------------------------------------------------------------------------

interface CapturedCtx {
  state: Readonly<GameState>;
  actor: number;
  target: number;
  commandNo: number;
  rng: CommandContext["rng"];
}

/**
 * Build a handler that records the `CommandContext` it was called
 * with. `capturedRef.current` is `null` until the handler is invoked.
 */
function makeCapturingHandler(): {
  handler: CommandHandler;
  capturedRef: { current: CapturedCtx | null };
} {
  const capturedRef: { current: CapturedCtx | null } = { current: null };
  const handler: CommandHandler = (ctx) => {
    capturedRef.current = {
      state: ctx.state,
      actor: ctx.actor,
      target: ctx.target,
      commandNo: ctx.commandNo,
      rng: ctx.rng,
    };
    return {
      state: ctx.state as GameState,
      events: [],
      outcome: "ok",
    };
  };
  return { handler, capturedRef };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("command/resolver — unknown commandNo", () => {
  it("returns noop + StatusMessage + unknown_command failReason", () => {
    const cat = new CommandCatalog();
    const deps: ResolverDeps = { catalog: cat, now: () => 1700000000000 };
    const state = buildEmptyGameState();
    const intent = mockIssueCommandIntent(0, 999);

    const result = resolveCommand(intent, state, deps);

    expect(result.outcome).toBe("noop");
    expect(result.failReason).toEqual({
      kind: "unknown_command",
      commandNo: 999,
    });
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.kind).toBe("STATUS_MESSAGE");
    if (result.events[0]?.kind === "STATUS_MESSAGE") {
      expect(result.events[0].source).toBe("system");
      expect(result.events[0].text).toBe("unknown commandNo 999");
      expect(result.events[0].timestamp).toBe(1700000000000);
    }
    // Resolver does not mutate the input on the noop path.
    expect(result.state).toBe(state);
  });

  it("works without deps.now (uses default Date.now path)", () => {
    const cat = new CommandCatalog();
    const deps: ResolverDeps = { catalog: cat };
    const state = buildEmptyGameState();
    const intent = mockIssueCommandIntent(0, 999);

    // Just confirm no throw and outcome is correct.
    const result = resolveCommand(intent, state, deps);
    expect(result.outcome).toBe("noop");
    expect(result.events[0]?.kind).toBe("STATUS_MESSAGE");
  });
});

describe("command/resolver — handler invocation", () => {
  it("invokes the registered handler with the correct CommandContext", () => {
    const cat = new CommandCatalog();
    const { handler, capturedRef } = makeCapturingHandler();
    const entry: HandlerEntry = { commandNo: 300, handler };
    cat.register(entry);

    const state = buildEmptyGameState();
    const intent = mockIssueCommandIntent(0, 300);
    const deps: ResolverDeps = { catalog: cat, now: () => 1700000000000 };

    resolveCommand(intent, state, deps);

    expect(capturedRef.current).not.toBeNull();
    expect(capturedRef.current?.commandNo).toBe(300);
    expect(capturedRef.current?.actor).toBe(0);
    // target defaults to actor (IssueCommandIntent has no target)
    expect(capturedRef.current?.target).toBe(0);
    expect(capturedRef.current?.state).not.toBe(state);
    expect(state.turnContext).toBeUndefined();
    expect(capturedRef.current?.state.turnContext).toMatchObject({
      selectCom: 300,
      tflags: {},
      result: [],
      locals: [],
    });
    // RNG surface is present
    expect(capturedRef.current?.rng).toBeDefined();
    expect(typeof capturedRef.current?.rng.next).toBe("function");
    expect(typeof capturedRef.current?.rng.int).toBe("function");
    expect(typeof capturedRef.current?.rng.pick).toBe("function");
  });

  it("propagates the handler's CommandResult unchanged", () => {
    const cat = new CommandCatalog();
    const customEvent = {
      kind: "NARRATION" as const,
      timestamp: 1700000000000,
      text: "handler ran",
    };
    const handler: CommandHandler = (ctx) => ({
      state: ctx.state as GameState,
      events: [customEvent],
      outcome: "ok",
    });
    cat.register({ commandNo: 301, handler });

    const state = buildEmptyGameState();
    const intent = mockIssueCommandIntent(0, 301);
    const deps: ResolverDeps = { catalog: cat, now: () => 1700000000000 };

    const result = resolveCommand(intent, state, deps);

    expect(result.outcome).toBe("ok");
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toEqual(customEvent);
    expect(result.failReason).toBeUndefined();
    expect(result.transitions).toEqual([
      { kind: "command-completed", commandNo: 301, target: 0 },
    ]);
  });

  it.each([false, true])("records an encounter without mutating shared handler input (shallow bags: %s)", (shallowBags) => {
    const catalog = new CommandCatalog();
    catalog.register({ commandNo: 301, handler: (ctx) => ({
      state: shallowBags ? {
        ...ctx.state,
        master: { ...ctx.state.master, state: { ...ctx.state.master.state } },
        charas: Object.fromEntries(Object.entries(ctx.state.charas).map(([id, slot]) =>
          [id, { ...slot, state: { ...slot.state } }],
        )),
      } : ctx.state as GameState,
      events: [], outcome: "ok",
    }) });
    const state = buildEmptyGameState();
    state.time.dayIndex = 3;
    state.master.location = "神社:境内";
    state.charas[68] = { charaNum: 68, location: "神社:境内", state: emptyCharaSlotState() };
    const result = resolveCommand(mockIssueCommandIntent(0, 301, undefined, 68), state, { catalog, now: () => 0 });
    expect(result.state.charas[68]!.state.CFLAG[CFLAG_ID.最后见面的日子]).toBe(3);
    expect(result.state.charas[68]!.state.TCVAR[TCVAR_ID.今天有否见面]).toBe(1);
    expect(state.charas[68]!.state.TCVAR[TCVAR_ID.今天有否见面]).toBeUndefined();
  });

  it("reuses an isolated handler state for encounter and all-character bookkeeping", () => {
    const catalog = new CommandCatalog();
    catalog.register({ commandNo: 301, handler: (ctx) => ({ state: structuredClone(ctx.state), events: [], outcome: "ok" }) });
    const state = buildEmptyGameState();
    state.master.location = "神社:境内";
    state.charas[68] = { charaNum: 68, location: "神社:境内", state: emptyCharaSlotState() };
    state.charas[69] = { charaNum: 69, location: "神社:境内", state: emptyCharaSlotState() };
    const before = structuredClone(state);
    const clone = vi.spyOn(globalThis, "structuredClone");
    try {
      const result = resolveCommand(mockIssueCommandIntent(0, 301, undefined, 68), state, { catalog, now: () => 0 });
      expect(result.state.charas[68]!.state.TCVAR[TCVAR_ID.今天有否见面]).toBe(1);
      expect(result.state.charas[69]!.state.CFLAG[CFLAG_ID.前一次的位置]).toBe(0);
      expect(state).toEqual(before);
      const saveCopies = clone.mock.calls.filter(([value]) =>
        value && typeof value === "object" && "charas" in value && "eventLog" in value,
      );
      expect(saveCopies).toHaveLength(1);
    } finally {
      clone.mockRestore();
    }
  });

  it("withholds command-completed while authored kojo is paused", () => {
    const cat = new CommandCatalog();
    cat.register({
      commandNo: 305,
      handler: (ctx) => ({
        state: ctx.state as GameState,
        events: [],
        outcome: "ok",
        pendingKojoChoice: {
          kind: "command",
          charaNum: 1,
          commandNo: 305,
          seed: 7,
          choices: [],
          options: [{ label: "继续" }],
        },
      }),
    });

    const result = resolveCommand(
      mockIssueCommandIntent(0, 305, undefined, 1),
      buildEmptyGameState(),
      { catalog: cat },
    );

    expect(result.transitions).toEqual([]);
  });
});

describe("command/resolver — blocking NPC date invitation", () => {
  it("blocks unrelated commands until the named invitation is answered", () => {
    const cat = new CommandCatalog();
    const { handler, capturedRef } = makeCapturingHandler();
    cat.register({ commandNo: 300, handler });
    const state = buildEmptyGameState();
    state.charas[1] = { charaNum: 1, callName: "灵梦", location: state.master.location, state: emptyCharaSlotState() };
    state.worldEvents = [{ kind: "date-plan", id: "offer", partner: 1, seed: 1, phase: "offered", createdAtTick: 0 }];

    const result = resolveCommand(mockIssueCommandIntent(0, 300, undefined, 1), state, { catalog: cat, now: () => 10 });

    expect(result.outcome).toBe("blocked");
    expect(result.failReason).toEqual({ kind: "precondition", message: "请先回应灵梦的约会邀约。" });
    expect(capturedRef.current).toBeNull();
    expect(result.state).toBe(state);
  });

  it("surfaces the inviter when a seeking intention becomes offered", () => {
    const cat = new CommandCatalog();
    cat.register({
      commandNo: 300,
      handler: (ctx) => ({ state: structuredClone(ctx.state) as GameState, events: [], outcome: "ok" }),
    });
    const state = buildEmptyGameState();
    state.charas[1] = { charaNum: 1, callName: "灵梦", location: state.master.location, state: emptyCharaSlotState() };
    state.worldEvents = [{ kind: "date-plan", id: "offer", partner: 1, seed: 1, phase: "seeking-player", createdAtTick: 0 }];

    const result = resolveCommand(mockIssueCommandIntent(0, 300, undefined, 1), state, { catalog: cat, now: () => 10 });

    expect(result.outcome).toBe("ok");
    expect(result.state.worldEvents?.[0]).toMatchObject({ kind: "date-plan", phase: "offered", partner: 1 });
    const proposedLocation = result.state.worldEvents?.[0]?.kind === "date-plan"
      ? result.state.worldEvents[0].location
      : undefined;
    expect(proposedLocation).toBeTruthy();
    expect(result.events).toContainEqual(expect.objectContaining({
      kind: "NARRATION",
      text: `灵梦似乎想邀请你去${proposedLocation}约会。`,
    }));
  });
});

describe("command/resolver — full-screen contest lock", () => {
  it("blocks every ordinary command while a persisted COM633 session owns the UI", () => {
    const cat = new CommandCatalog();
    const handler = vi.fn<CommandHandler>((ctx) => ({
      state: ctx.state as GameState,
      events: [],
      outcome: "ok",
    }));
    cat.register({ commandNo: 300, handler });
    const state = openStoneContestLobby(buildEmptyGameState(), 0, 633);

    const result = resolveCommand(
      mockIssueCommandIntent(0, 300),
      state,
      { catalog: cat, now: () => 633 },
    );

    expect(result).toMatchObject({
      outcome: "blocked",
      failReason: { kind: "precondition", message: "积石竞赛进行中，其他命令暂时锁定。" },
    });
    expect(result.state).toBe(state);
    expect(result.events).toEqual([{ kind: "STATUS_MESSAGE", timestamp: 633, source: "system", text: "积石竞赛进行中，其他命令暂时锁定。" }]);
    expect(handler).not.toHaveBeenCalled();
  });
});

describe("command/resolver — execCheck short-circuit", () => {
  it("blocks an H-only command before its handler outside training", () => {
    const cat = new CommandCatalog();
    const handler = vi.fn<CommandHandler>((ctx) => ({
      state: ctx.state as GameState,
      events: [],
      outcome: "ok",
    }));
    cat.register({ commandNo: 88, gateStatus: "complete", handler });
    const state = buildEmptyGameState();
    state.master.location = "test";
    state.charas[1] = {
      charaNum: 1,
      location: "test",
      state: emptyCharaSlotState(),
    };

    const blocked = resolveCommand(
      mockIssueCommandIntent(0, 88, undefined, 1),
      state,
      { catalog: cat, now: () => 123 },
    );
    expect(blocked).toMatchObject({
      outcome: "blocked",
      failReason: { message: "该指令只能在调教状态中使用。" },
    });
    expect(handler).not.toHaveBeenCalled();

    enterHMode(state, 1);
    const allowed = resolveCommand(
      mockIssueCommandIntent(0, 88, undefined, 1),
      state,
      { catalog: cat, now: () => 123 },
    );
    expect(allowed.outcome).toBe("ok");
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("execCheck ok:false short-circuits to blocked + StatusMessage + no handler call", () => {
    const cat = new CommandCatalog();
    let handlerInvoked = false;
    const handler: CommandHandler = (_ctx) => {
      handlerInvoked = true;
      return { state: buildEmptyGameState(), events: [], outcome: "ok" };
    };
    cat.register({
      commandNo: 302,
      handler,
      execCheck: () => ({
        ok: false,
        reason: { kind: "precondition", message: "actor 0 not allowed" },
      }),
    });

    const state = buildEmptyGameState();
    const intent = mockIssueCommandIntent(0, 302);
    const deps: ResolverDeps = { catalog: cat, now: () => 1700000000000 };

    const result = resolveCommand(intent, state, deps);

    expect(result.outcome).toBe("blocked");
    expect(result.failReason).toEqual({
      kind: "precondition",
      message: "actor 0 not allowed",
    });
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.kind).toBe("STATUS_MESSAGE");
    if (result.events[0]?.kind === "STATUS_MESSAGE") {
      expect(result.events[0].text).toBe("actor 0 not allowed");
    }
    expect(handlerInvoked).toBe(false);
  });

  it("execCheck ok:true falls through to the handler", () => {
    const cat = new CommandCatalog();
    let handlerInvoked = false;
    const handler: CommandHandler = (ctx) => {
      handlerInvoked = true;
      return { state: ctx.state as GameState, events: [], outcome: "ok" };
    };
    cat.register({
      commandNo: 303,
      handler,
      execCheck: () => ({ ok: true }),
    });

    const state = buildEmptyGameState();
    const intent = mockIssueCommandIntent(0, 303);
    const deps: ResolverDeps = { catalog: cat, now: () => 1700000000000 };

    const result = resolveCommand(intent, state, deps);

    expect(handlerInvoked).toBe(true);
    expect(result.outcome).toBe("ok");
    expect(result.events).toHaveLength(0);
  });

  it("com_able reason surfaces its message via StatusMessage", () => {
    const cat = new CommandCatalog();
    cat.register({
      commandNo: 304,
      handler: () => ({
        state: buildEmptyGameState(),
        events: [],
        outcome: "ok",
      }),
      execCheck: () => ({
        ok: false,
        reason: { kind: "com_able", code: 304, message: "nope" },
      }),
    });

    const state = buildEmptyGameState();
    const intent = mockIssueCommandIntent(0, 304);
    const deps: ResolverDeps = { catalog: cat, now: () => 1700000000000 };

    const result = resolveCommand(intent, state, deps);

    expect(result.outcome).toBe("blocked");
    expect(result.failReason?.kind).toBe("com_able");
    if (result.events[0]?.kind === "STATUS_MESSAGE") {
      expect(result.events[0].text).toBe("nope");
    }
  });
});

describe("command/resolver — deps.now is honored", () => {
  it("uses deps.now for the emitted StatusMessage timestamp", () => {
    const cat = new CommandCatalog();
    const state = buildEmptyGameState();
    const intent = mockIssueCommandIntent(0, 999);
    const deps: ResolverDeps = { catalog: cat, now: () => 1234567890 };

    const result = resolveCommand(intent, state, deps);

    if (result.events[0]?.kind === "STATUS_MESSAGE") {
      expect(result.events[0].timestamp).toBe(1234567890);
    }
  });
});

describe("command/resolver — centralized command kojo fallback", () => {
  it("dispatches a bespoke handler's personal route after settlement and commits its effects", () => {
    const cat = new CommandCatalog();
    cat.register({
      commandNo: 448,
      handler: (ctx) => ({
        state: ctx.state as GameState,
        events: [{ kind: "NARRATION", timestamp: ctx.now(), text: "caught a bug" }],
        outcome: "ok",
      }),
    });
    const state = buildEmptyGameState();
    state.charas[1] = {
      charaNum: 1,
      location: "test",
      state: emptyCharaSlotState(),
    };
    const collectDetailed = vi.fn<NonNullable<DialogueRouter["collectDetailed"]>>(() => ({
      status: "resolved",
      lines: [{ text: "personal reaction", form: "PRINTFORMW", line: 1 }],
      effects: [{
        kind: "set",
        target: { ns: "FLAG", scope: "GLOBAL", id: 777 },
        value: 9,
        line: 2,
      }],
      unsupportedPredicates: [],
      unsupportedEffects: [],
      diagnostics: [],
    }));
    const dialogueRouter: DialogueRouter = {
      collect: () => [],
      collectDetailed,
    };

    const result = resolveCommand(
      mockIssueCommandIntent(0, 448, undefined, 1),
      state,
      { catalog: cat, dialogueRouter, now: () => 123 },
    );

    expect(collectDetailed).toHaveBeenCalledTimes(1);
    expect(collectDetailed).toHaveBeenCalledWith(1, 448, expect.anything(), expect.anything());
    expect(result.events).toContainEqual({
      kind: "DIALOGUE_LINE",
      timestamp: 123,
      charaNum: 1,
      text: "personal reaction",
      form: "PRINTFORMW",
    });
    expect(result.state.flagStore[777]).toBe(9);
    expect(result.kojoHandled).toBe(true);
  });

  it("does not dispatch again when a handler marks the command kojo as handled", () => {
    const cat = new CommandCatalog();
    cat.register({
      commandNo: 270,
      handler: (ctx) => ({
        state: ctx.state as GameState,
        events: [],
        outcome: "ok",
        kojoHandled: true,
      }),
    });
    const collect = vi.fn<DialogueRouter["collect"]>(() => []);

    const result = resolveCommand(
      mockIssueCommandIntent(0, 270, undefined, 1),
      buildEmptyGameState(),
      { catalog: cat, dialogueRouter: { collect } },
    );

    expect(collect).not.toHaveBeenCalled();
    expect(result.kojoHandled).toBe(true);
  });

  it("does not duplicate a dialogue event already emitted by the handler", () => {
    const cat = new CommandCatalog();
    cat.register({
      commandNo: 333,
      handler: (ctx) => ({
        state: ctx.state as GameState,
        events: [{
          kind: "DIALOGUE_LINE",
          timestamp: ctx.now(),
          charaNum: 1,
          text: "already routed",
          form: "PRINTFORMW",
        }],
        outcome: "ok",
      }),
    });
    const collect = vi.fn<DialogueRouter["collect"]>(() => []);

    const result = resolveCommand(
      mockIssueCommandIntent(0, 333, undefined, 1),
      buildEmptyGameState(),
      { catalog: cat, dialogueRouter: { collect } },
    );

    expect(collect).not.toHaveBeenCalled();
    expect(result.events.filter((event) => event.kind === "DIALOGUE_LINE")).toHaveLength(1);
  });
});

describe("command/resolver — PALAMCNG phase C dispatch", () => {
  const baseRouter = (resolvePalamKojoDetailed: DialogueRouter["resolvePalamKojoDetailed"]): DialogueRouter => ({
    collect: () => [],
    resolveEventKojo: () => [],
    resolveSpEventKojo: () => [],
    resolvePalamKojoDetailed,
  });

  it("fires authored PALAMCNG_C lines after a successful command with a target", () => {
    const cat = new CommandCatalog();
    cat.register({
      commandNo: 336,
      handler: (ctx) => ({ state: ctx.state as GameState, events: [], outcome: "ok" }),
    });
    const resolvePalam = vi.fn<DialogueRouter["resolvePalamKojoDetailed"]>(
      (_chara, kind) => ({
        status: "resolved",
        lines: [{ text: `PALAMCNG ${kind} reaction`, form: "PRINTFORMW", line: 1 }],
        effects: [],
        unsupportedPredicates: [],
        unsupportedEffects: [],
        diagnostics: [],
      }),
    );
    const result = resolveCommand(
      mockIssueCommandIntent(0, 336, undefined, 1),
      buildEmptyGameState(),
      { catalog: cat, dialogueRouter: baseRouter(resolvePalam), now: () => 1700000000000 },
    );

    expect(result.outcome).toBe("ok");
    expect(resolvePalam).toHaveBeenCalledWith(1, "C", undefined, expect.anything(), expect.anything());
    expect(result.events).toContainEqual({
      kind: "DIALOGUE_LINE",
      timestamp: 1700000000000,
      charaNum: 1,
      text: "PALAMCNG C reaction",
      form: "PRINTFORMW",
    });
  });

  it("does not fire PALAMCNG for commands without a target", () => {
    const cat = new CommandCatalog();
    cat.register({
      commandNo: 337,
      handler: (ctx) => ({ state: ctx.state as GameState, events: [], outcome: "ok" }),
    });
    const resolvePalam = vi.fn<DialogueRouter["resolvePalamKojoDetailed"]>();
    const result = resolveCommand(
      mockIssueCommandIntent(0, 337), // target defaults to actor 0 → skipped
      buildEmptyGameState(),
      { catalog: cat, dialogueRouter: baseRouter(resolvePalam) },
    );

    expect(result.outcome).toBe("ok");
    expect(resolvePalam).not.toHaveBeenCalled();
  });

  it("does not fire PALAMCNG while authored kojo is paused on a choice", () => {
    const cat = new CommandCatalog();
    cat.register({
      commandNo: 338,
      handler: (ctx) => ({
        state: ctx.state as GameState,
        events: [],
        outcome: "ok",
        pendingKojoChoice: {
          kind: "command",
          charaNum: 1,
          commandNo: 338,
          seed: 7,
          choices: [],
          options: [{ label: "继续" }],
        },
      }),
    });
    const resolvePalam = vi.fn<DialogueRouter["resolvePalamKojoDetailed"]>();
    resolveCommand(
      mockIssueCommandIntent(0, 338, undefined, 1),
      buildEmptyGameState(),
      { catalog: cat, dialogueRouter: baseRouter(resolvePalam) },
    );

    expect(resolvePalam).not.toHaveBeenCalled();
  });
});
