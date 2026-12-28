/**
 * H-L1-0 — the persisted H settlement receipt.
 *
 * The receipt exists because `KojoExecutionFrame.nowExByChara` — the only
 * structured record of "this turn's orgasm / ejaculation / edging" — is
 * destroyed on the way out of the resolver (`apply-intent.ts` clears
 * `turnContext`; the save migration drops it). The L1 scene projection reads
 * it long after that, so two things must hold:
 *
 *   1. the snapshot is taken while the frame is still alive, and
 *   2. it is a *copy*, so later mutation of the frame cannot rewrite history.
 *
 * The last section drives a real `resolveCommand` to prove (1) holds at the
 * actual attach point rather than in a hand-built scenario.
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  resolveCommand,
  type CommandHandler,
  type ResolverDeps,
} from "../../../runtime/command/index.js";
import {
  buildHSettlementReceipt,
  isHSettlementCommand,
} from "../../../runtime/command/h-settlement-receipt.js";
import { enterHMode } from "../../../runtime/command/h-mode.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { mockIssueCommandIntent } from "../../../schemas/mock.js";
import { emptyCharaSlotState } from "../../../runtime/state/index.js";
import type {
  GameState,
  HSettlementReceipt,
  KojoExecutionFrame,
  TrainingSession,
} from "../../../runtime/state/index.js";
import { BASE_ID, EX_ID, MARK_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeFrame(overrides: Partial<KojoExecutionFrame> = {}): KojoExecutionFrame {
  return {
    actor: 0,
    target: 1,
    participants: [0, 1],
    commandNo: 60,
    sourceByChara: {},
    nowExByChara: {},
    args: [],
    results: [],
    roleAliases: { MASTER: 0, PLAYER: 0, TARGET: 1 },
    doubleMessageBlockedByChara: {},
    baseBeforeByChara: { 0: { stamina: 1000, will: 100 }, 1: { stamina: 800, will: 80 } },
    ...overrides,
  };
}

function makeSession(overrides: Partial<TrainingSession> = {}): TrainingSession {
  return {
    target: 1,
    startedAtTick: 0,
    startedDay: 0,
    lastTick: 0,
    lastCommandNo: 60,
    commandCount: 1,
    mode: "h",
    participants: [0, 1],
    recentCommands: [],
    ...overrides,
  };
}

/** Master + one same-room target, with an active H session. */
function hState(): GameState {
  const state = buildEmptyGameState();
  state.master.location = "room";
  state.charas[1] = { charaNum: 1, location: "room", state: emptyCharaSlotState() };
  state.training = makeSession();
  return state;
}

function withAfter(before: GameState, mutate: (after: GameState) => void): GameState {
  const after = structuredClone(before);
  mutate(after);
  return after;
}

function build(
  before: GameState,
  after: GameState,
  frame: KojoExecutionFrame | undefined,
): HSettlementReceipt | undefined {
  return buildHSettlementReceipt(before, after, { actor: 0, target: 1, commandNo: 60, frame });
}

// ---------------------------------------------------------------------------
// isHSettlementCommand
// ---------------------------------------------------------------------------

describe("isHSettlementCommand", () => {
  it("accepts H-family commands and rejects everyday ones", () => {
    const state = hState();
    expect(isHSettlementCommand(state, 1, 60)).toBe(true);   // 正常位
    expect(isHSettlementCommand(state, 1, 850)).toBe(true);  // exit command
    expect(isHSettlementCommand(state, 1, 127)).toBe(true);  // 127 ends via afterSettlement
    // The command number alone is enough for an H-family act: a solo
    // 700-series command in a 433 session has no partner but still settles
    // real NOWEX, so it must produce a receipt.
    const idle = buildEmptyGameState();
    expect(isHSettlementCommand(idle, 0, 700)).toBe(true);
    // 300 会話 is not in any training set and the state is not in H-mode.
    expect(isHSettlementCommand(idle, 0, 300)).toBe(false);
  });

  it("accepts an ordinary-numbered command while an H session targets that chara", () => {
    const state = hState();
    expect(isHSettlementCommand(state, 1, 300)).toBe(true);
    // …but not when the session belongs to somebody else.
    expect(isHSettlementCommand(state, 2, 300)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// buildHSettlementReceipt
// ---------------------------------------------------------------------------

describe("buildHSettlementReceipt — events", () => {
  it("returns undefined (unknown) when the frame is already gone", () => {
    const state = hState();
    expect(build(state, state, undefined)).toBeUndefined();
  });

  it("takes subject identity from the nowExByChara key, never from the actor", () => {
    const before = hState();
    const after = withAfter(before, (s) => {
      s.charas[1]!.state.EX[EX_ID.Ｖ絶頂] = 400;
    });
    const frame = makeFrame({
      nowExByChara: { 1: { [EX_ID.Ｖ絶頂]: 400 }, 0: { [EX_ID.Ｃ絶頂]: 150 } },
    });

    const receipt = build(before, after, frame)!;

    // Ordered by subject ascending, independent of key insertion order.
    expect(receipt.events).toEqual([
      { subject: 0, kind: "orgasm", channel: "Ｃ", amount: 150 },
      { subject: 1, kind: "orgasm", channel: "Ｖ", amount: 400 },
    ]);
  });

  it("separates 無自覚 channels from conscious ones", () => {
    const before = hState();
    const frame = makeFrame({
      nowExByChara: { 1: { [EX_ID.無自覚Ｖ絶頂]: 300 } },
    });

    const receipt = build(before, before, frame)!;

    expect(receipt.events).toEqual([
      { subject: 1, kind: "unaware-orgasm", channel: "Ｖ", amount: 300 },
    ]);
  });

  it("records an ejaculation with its site and marker labels", () => {
    const before = hState();
    const after = withAfter(before, (s) => {
      s.master.state.TCVAR[TCVAR_ID.射精箇所] = 1; // 膣内
      s.charas[1]!.state.TCVAR[TCVAR_ID.口上出力用射精部位] = 1 << 0;
    });
    const frame = makeFrame({ nowExByChara: { 0: { [EX_ID.射精]: 1 } } });

    const receipt = build(before, after, frame)!;

    expect(receipt.events).toHaveLength(1);
    expect(receipt.events[0]).toMatchObject({ subject: 0, kind: "ejaculation", amount: 1 });
    expect(receipt.events[0]!.site).toMatchObject({ code: 1, kind: "ejaculation-site" });
    expect(receipt.events[0]!.markerLabels).toBeDefined();
  });

  it("claims an empty event list only when the frame positively shows none", () => {
    const before = hState();
    const receipt = build(before, before, makeFrame())!;
    expect(receipt.events).toEqual([]);
  });
});

describe("buildHSettlementReceipt — edging, marks, insertion, vitality", () => {
  it("diffs 寸止め per channel so a simultaneous gain and clear both survive", () => {
    const before = withAfter(hState(), (s) => {
      s.charas[1]!.state.EX[EX_ID.Ｃ寸止め] = 200;
      s.charas[1]!.state.EX[EX_ID.Ｖ寸止め] = 300;
    });
    const after = withAfter(before, (s) => {
      s.charas[1]!.state.EX[EX_ID.Ｃ寸止め] = 500; // gained 300
      s.charas[1]!.state.EX[EX_ID.Ｖ寸止め] = 0;   // cleared 300
    });

    const receipt = build(before, after, makeFrame())!;

    expect(receipt.edging).toEqual({ gained: 300, cleared: 300 });
  });

  it("reports only brands that were newly acquired or raised", () => {
    const before = withAfter(hState(), (s) => {
      s.charas[1]!.state.MARK[MARK_ID.苦痛刻印] = 1;
      s.charas[1]!.state.MARK[MARK_ID.快楽刻印] = 2;
    });
    const after = withAfter(before, (s) => {
      s.charas[1]!.state.MARK[MARK_ID.苦痛刻印] = 2; // raised
      // 快楽刻印 unchanged — must not appear.
    });

    const receipt = build(before, after, makeFrame())!;

    expect(receipt.marks).toEqual(["苦痛刻印Lv2"]);
  });

  it("reads insertion from the settled state", () => {
    const before = hState();
    const after = withAfter(before, (s) => {
      s.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理] = 0;
      s.master.state.TEQUIP[50] = 1;
    });

    expect(build(before, after, makeFrame())!.insertion).toEqual({ v: true, a: false });
  });

  it("derives vitality from the frame's command-start BASE snapshot", () => {
    const before = hState();
    const after = withAfter(before, (s) => {
      s.master.state.BASE[BASE_ID.体力] = 1000 - 120;
      s.master.state.BASE[BASE_ID.気力] = 100 - 10;
      s.charas[1]!.state.BASE[BASE_ID.体力] = 800 - 60;
      s.charas[1]!.state.BASE[BASE_ID.気力] = 80;
    });

    const receipt = build(before, after, makeFrame())!;

    expect(receipt.vitality).toEqual([
      { subject: 0, stamina: -120, will: -10 },
      { subject: 1, stamina: -60, will: 0 },
    ]);
  });
});

describe("buildHSettlementReceipt — session continuity", () => {
  it("marks a session that this command started", () => {
    const before = buildEmptyGameState();
    before.master.location = "room";
    before.charas[1] = { charaNum: 1, location: "room", state: emptyCharaSlotState() };
    const after = withAfter(before, (s) => { s.training = makeSession(); });

    const receipt = build(before, after, makeFrame())!;

    expect(receipt.session).toMatchObject({ target: 1, mode: "h", started: true, exited: false });
  });

  it("keeps the scene identity on the exit round, when training is already null", () => {
    const before = hState();
    const summary = {
      target: 1,
      startedAtTick: 0,
      endedAtTick: 30,
      startedDay: 0,
      endedDay: 0,
      commandCount: 4,
      mode: "h" as const,
      lastCommandNo: 850,
      reason: "exit-command" as const,
    };
    const after = withAfter(before, (s) => {
      s.training = null;
      s.lastTrainingSummary = summary;
      s.time.tickValue = 30;
    });

    const receipt = build(before, after, makeFrame())!;

    expect(receipt.session).toMatchObject({
      target: 1,
      mode: "h",
      exited: true,
      exitReason: "exit-command",
      started: false,
    });
    // The receipt carries the post-command clock — the freshness key the L1
    // projection matches against the request's command.
    expect(receipt.tick).toBe(30);
    expect(receipt.session!.participants).toEqual([0, 1]);
  });

  it("does not borrow a stale lastTrainingSummary as this turn's exit reason", () => {
    // A summary left over from an *earlier* session: different partner and
    // different start tick, so it cannot be this turn's exit record.
    const stale = {
      target: 2,
      startedAtTick: 500,
      endedAtTick: 505,
      startedDay: 0,
      endedDay: 0,
      commandCount: 1,
      mode: "h" as const,
      lastCommandNo: 850,
      reason: "manual" as const,
    };
    const before = withAfter(hState(), (s) => { s.lastTrainingSummary = stale; });
    const after = withAfter(before, (s) => {
      s.training = null;
      s.time.tickValue = 30;
    });

    expect(build(before, after, makeFrame())!.session!.exitReason).toBeNull();
  });
});

describe("buildHSettlementReceipt — snapshot semantics", () => {
  it("does not alias the live frame or the source state", () => {
    const before = hState();
    const frame = makeFrame({ nowExByChara: { 1: { [EX_ID.Ｖ絶頂]: 400 } } });

    const receipt = build(before, before, frame)!;

    frame.nowExByChara[1]![EX_ID.Ｖ絶頂] = 9999;
    frame.nowExByChara[1]![EX_ID.Ａ絶頂] = 1;
    expect(receipt.events).toEqual([
      { subject: 1, kind: "orgasm", channel: "Ｖ", amount: 400 },
    ]);
  });
});

// ---------------------------------------------------------------------------
// Wiring — proves the frame is still alive at the resolver's attach point
// ---------------------------------------------------------------------------

/** Handler that advances the clock and writes the given NOWEX entries into the
 *  command's live frame, exactly where a real settlement pipeline would. */
function nowExHandler(nowExByChara: Record<number, Record<number, number>>): CommandHandler {
  return (ctx) => {
    const state = ctx.state as GameState;
    state.time.tickValue += 30;
    const frame = state.turnContext?.frame;
    if (frame) {
      for (const [subject, entries] of Object.entries(nowExByChara)) {
        frame.nowExByChara[Number(subject)] ??= {};
        Object.assign(frame.nowExByChara[Number(subject)]!, entries);
      }
    }
    return { state, events: [], outcome: "ok" };
  };
}

function deps(commandNo: number, handler: CommandHandler): ResolverDeps {
  const catalog = new CommandCatalog();
  catalog.register({ commandNo, handler });
  return { catalog, now: () => 1700000000000 };
}

describe("resolveCommand wiring", () => {
  it("writes a receipt for an H command, capturing NOWEX before the frame is cleared", () => {
    const state = hState();
    enterHMode(state, 1);
    // 21 何もしない — in the clean-baseline set, so the Act_COM state wall
    // does not require an extracted gate this fixture cannot supply.
    const commandNo = 21;

    const result = resolveCommand(
      mockIssueCommandIntent(0, commandNo, undefined, 1),
      state,
      deps(commandNo, nowExHandler({ 1: { [EX_ID.Ｖ絶頂]: 400 } })),
    );

    expect(result.outcome).toBe("ok");
    const receipt = result.state.lastHSettlement!;
    expect(receipt).toBeDefined();
    expect(receipt.commandNo).toBe(commandNo);
    expect(receipt.tick).toBe(30);
    expect(receipt.events).toEqual([
      { subject: 1, kind: "orgasm", channel: "Ｖ", amount: 400 },
    ]);
    // The receipt outlives the frame it was read from.
    expect(result.state.turnContext?.frame?.nowExByChara[1]?.[EX_ID.Ｖ絶頂]).toBe(400);
  });

  it("leaves ordinary commands untouched, so their saves never grow the field", () => {
    const state = buildEmptyGameState();
    state.master.location = "room";
    state.charas[1] = { charaNum: 1, location: "room", state: emptyCharaSlotState() };

    const result = resolveCommand(
      mockIssueCommandIntent(0, 300, undefined, 1),
      state,
      deps(300, nowExHandler({})),
    );

    expect(result.outcome).toBe("ok");
    expect(Object.hasOwn(result.state, "lastHSettlement")).toBe(false);
  });
});
