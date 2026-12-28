/**
 * `runtime.scene_context` — the six-group H scene projection.
 *
 * The two properties worth guarding hardest:
 *   1. A missing receipt yields `"unknown"`, **never `[]`** — an empty array
 *      reads to the model as "nothing happened this turn", which is a claim we
 *      cannot make.
 *   2. Subject identity comes from the settlement receipt, so a master-side
 *      event can never be presented as the target's.
 */

import { describe, expect, it } from "vitest";
import {
  buildHSceneContext,
  l1SceneMode,
  type HSceneContextInput,
} from "../../../runtime/ai-state/h-scene-context.js";
import {
  emptyCharaSlotState,
  type GameState,
  type HSettlementReceipt,
  type TrainingSession,
} from "../../../runtime/state/game-state.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EX_ID, EXP_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { TOUCH_COMPONENT, setCurrentTouchRelation, TOUCH_PART } from "../../../runtime/state/touch-state.js";
import { enterHMode } from "../../../runtime/command/h-mode.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

const LABELS: Record<number, string> = { 60: "正常位", 850: "退出逆推", 300: "交流" };
const labelFor = (commandNo: number) => LABELS[commandNo] ?? `指令 ${commandNo}`;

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

function hState(commandNo = 60): GameState {
  const state = buildEmptyGameState();
  state.master.location = "room";
  state.charas[1] = { charaNum: 1, location: "room", state: emptyCharaSlotState() };
  state.training = makeSession();
  enterHMode(state, 1);
  void commandNo;
  return state;
}

function makeReceipt(overrides: Partial<HSettlementReceipt> = {}): HSettlementReceipt {
  return {
    version: 1,
    tick: 0,
    day: 0,
    commandNo: 60,
    actor: 0,
    session: {
      target: 1,
      mode: "h",
      participants: [0, 1],
      exited: false,
      exitReason: null,
      started: false,
    },
    events: [],
    edging: { gained: 0, cleared: 0 },
    marks: [],
    insertion: { v: false, a: false },
    insertionBefore: { v: false, a: false },
    vitality: [],
    ...overrides,
  };
}

function build(state: GameState, commandNo: number, receipt?: HSettlementReceipt | null, beforeState?: GameState) {
  const input: HSceneContextInput = { commandNo, receipt, labelFor, ...(beforeState ? { beforeState } : {}) };
  return buildHSceneContext(state, 1, input);
}

// ---------------------------------------------------------------------------
// l1SceneMode
// ---------------------------------------------------------------------------

describe("l1SceneMode", () => {
  it("is h while a session targets the character", () => {
    expect(l1SceneMode(hState(), 1, 60)).toBe("h");
  });

  it("is ordinary without a target", () => {
    expect(l1SceneMode(hState(), 0, 60)).toBe("ordinary");
  });

  it("is ordinary when the active session belongs to somebody else", () => {
    const state = hState();
    state.training = makeSession({ target: 2 });
    state.charas[2] = { charaNum: 2, location: "room", state: emptyCharaSlotState() };
    expect(l1SceneMode(state, 1, 60)).toBe("ordinary");
  });

  it("is h on the exit round, where training is already null", () => {
    const state = hState();
    state.training = null;
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 0;
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 0;
    const receipt = makeReceipt({
      commandNo: 850,
      tick: state.time.tickValue,
      session: { target: 1, mode: "h", participants: [0, 1], exited: true, exitReason: "exit-command", started: false },
    });

    expect(l1SceneMode(state, 1, 850, receipt)).toBe("h");
  });

  it("does not reuse a stale receipt from another command", () => {
    const state = hState();
    state.training = null;
    // Clear the うふふ mirror too, or rule 3 legitimately still calls this H.
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 0;
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 0;
    const receipt = makeReceipt({ commandNo: 850, tick: state.time.tickValue, session: null });
    expect(l1SceneMode(state, 1, 60, receipt)).toBe("ordinary");
  });
});

// ---------------------------------------------------------------------------
// unknown vs none
// ---------------------------------------------------------------------------

describe("buildHSceneContext — evidence", () => {
  it("reports unknown, not an empty list, when the receipt is missing", () => {
    const phase = build(hState(), 60, undefined).event_phase;

    expect(phase.evidence_status).toBe("unavailable");
    expect(phase.events_this_turn).toBe("unknown");
    expect(phase.progress).toBe("unknown");
    // An empty array here would read as the positive claim "nothing happened".
    expect(phase.events_this_turn).not.toEqual([]);
  });

  it("reports an empty list only when the receipt positively shows no events", () => {
    const phase = build(hState(), 60, makeReceipt()).event_phase;
    expect(phase.evidence_status).toBe("receipt");
    expect(phase.events_this_turn).toEqual([]);
  });

  it("ignores a receipt written at a different tick", () => {
    const state = hState();
    state.time.tickValue = 500;
    const phase = build(state, 60, makeReceipt({ tick: 100 })).event_phase;
    expect(phase.events_this_turn).toBe("unknown");
  });

  it("still reports aftermath, which is readable from persistent state", () => {
    const state = hState();
    state.charas[1]!.state.EX[EX_ID.精液残量] = 1200;
    state.charas[1]!.state.BASE[BASE_ID.絶頂余韻] = 250;
    const phase = build(state, 60, undefined).event_phase;

    expect(phase.aftermath.semen_remaining?.vaginal).toBe(1200);
    expect(phase.aftermath.afterglow?.label).toBeTruthy();
    // …but the turn's events stay unknown.
    expect(phase.events_this_turn).toBe("unknown");
  });
});

// ---------------------------------------------------------------------------
// subject identity
// ---------------------------------------------------------------------------

describe("buildHSceneContext — action_state", () => {
  it("takes subject identity from the receipt, not from the actor", () => {
    const receipt = makeReceipt({
      actor: 0,
      events: [
        { subject: 1, kind: "orgasm", channel: "Ｖ", amount: 400 },
        { subject: 0, kind: "orgasm", channel: "Ｃ", amount: 150 },
      ],
    });

    const events = build(hState(), 60, receipt).event_phase.events_this_turn;
    expect(events).toEqual([
      { subject: 1, kind: "orgasm", channel: "Ｖ", amount: 400, multiple_ec: 0 },
      { subject: 0, kind: "orgasm", channel: "Ｃ", amount: 150, multiple_ec: 0 },
    ]);
  });

  it("derives multiple_ec from the channel hits rather than storing it", () => {
    const receipt = makeReceipt({
      events: [
        { subject: 1, kind: "orgasm", channel: "Ｖ", amount: 400 },
        { subject: 1, kind: "orgasm", channel: "Ａ", amount: 300 },
        { subject: 1, kind: "orgasm", channel: "Ｃ", amount: 200 },
      ],
    });

    const events = build(hState(), 60, receipt).event_phase.events_this_turn as Array<{ multiple_ec: number }>;
    expect(events.map((event) => event.multiple_ec)).toEqual([2, 2, 2]);
  });

  it("describes insertion changes as a diff, not as the resulting list", () => {
    const receipt = makeReceipt({
      insertionBefore: { v: false, a: false },
      insertion: { v: true, a: false },
    });

    const changes = build(hState(), 60, receipt).action_state.changes_this_turn;
    expect(changes).toMatchObject({ insertion_opened: ["v"], insertion_closed: [] });
  });

  it("reads body_part from the persisted touch ring", () => {
    const state = hState();
    // A forward position: master's Ｐ against the target's Ｖ.
    setCurrentTouchRelation(state, 0, 1, TOUCH_PART.Ｐ, TOUCH_COMPONENT.Ｖ);

    const action = build(state, 60, makeReceipt({ actor: 0 })).action_state.primary_action;
    expect(action.body_part).toEqual({ actor: "Ｐ", target: "Ｖ" });
  });

  it("also reads a reverse position, which lives on the other ring", () => {
    const state = hState();
    // される系: the target's Ｖ acts on the master's Ｐ, stored on the actor's ring.
    setCurrentTouchRelation(state, 0, 1, TOUCH_COMPONENT.Ｖ, TOUCH_PART.Ｐ);

    const action = build(state, 60, makeReceipt({ actor: 0 })).action_state.primary_action;
    expect(action.body_part).toEqual({ actor: "Ｖ", target: "Ｐ" });
  });

  it("omits body_part rather than guessing when there is no contact", () => {
    const action = build(hState(), 60, makeReceipt({ actor: 0 })).action_state.primary_action;
    expect(action).not.toHaveProperty("body_part");
  });
});

// ---------------------------------------------------------------------------
// other groups
// ---------------------------------------------------------------------------

describe("buildHSceneContext — remaining groups", () => {
  it("keeps long-term and immediate state in separate groups", () => {
    const state = hState();
    state.charas[1]!.state.EXP[EXP_ID.Ｖ経験] = 30;

    const context = build(state, 60, makeReceipt());

    expect(context.body_profile).toBeDefined();
    expect(context.physical_state.length).toBeGreaterThan(0);
    expect(context.physical_state[0]).toHaveProperty("subject_id");
  });

  it("references the authoritative relationship/emotion projections instead of copying them", () => {
    const mental = build(hState(), 60, makeReceipt()).mental_state;
    expect(mental.relationship_reference).toBe("runtime.relationship");
    expect(mental.emotion_reference).toBe("runtime.scene.emotion");
    expect(mental).not.toHaveProperty("affection");
  });

  it("separates the last success from the last attempt", () => {
    const state = hState();
    state.training = makeSession({
      // The ring includes THIS command (appended at settlement); the projection
      // must exclude it rather than report it as the previous action.
      recentCommands: [
        { commandNo: 59, target: 1, tick: 5, day: 0, outcome: "ok" },
        { commandNo: 61, target: 1, tick: 9, day: 0, outcome: "blocked" },
        { commandNo: 60, target: 1, tick: 12, day: 0, outcome: "ok" },
      ],
    });

    const memory = build(state, 60, makeReceipt()).interaction_memory;
    expect(memory.previous_successful_action).toEqual({ command_no: 59, tick: 5 });
    expect(memory.previous_attempted_action).toEqual({ command_no: 61, tick: 9, outcome: "blocked" });
  });

  it("reports session length from the runtime clock, never from request time", () => {
    const state = hState();
    state.time.tickValue = 40;
    state.training = makeSession({ startedAtTick: 10, startedDay: 0, startedAtDay: undefined } as never);

    const memory = build(state, 60, makeReceipt({ tick: 40 })).interaction_memory;
    expect(memory.session_elapsed_minutes).toBe(30);
  });

  it("degrades session length to unknown when the tick/day pair is inconsistent", () => {
    const state = hState();
    state.time.tickValue = 40;
    state.time.dayIndex = 3; // jumped days without the corresponding ticks
    state.training = makeSession({ startedAtTick: 10, startedDay: 0 });

    expect(build(state, 60, makeReceipt({ tick: 40 })).interaction_memory.session_elapsed_minutes).toBe("unknown");
  });
});

// ---------------------------------------------------------------------------
// first_occurrence
// ---------------------------------------------------------------------------

describe("buildHSceneContext — first_occurrence", () => {
  const scopeOf = (state: GameState, scope: string) =>
    build(state, 60, makeReceipt()).event_phase.first_occurrence.find((entry) => entry.scope === scope)!;

  it("reports lifetime_vaginal yes only while the character is still a virgin", () => {
    const state = hState();
    state.charas[1]!.state.TALENT[TALENT_ID.処女] = 1;
    expect(scopeOf(state, "lifetime_vaginal")).toMatchObject({ value: "yes" });

    const lost = hState();
    lost.charas[1]!.state.TALENT[TALENT_ID.処女] = 0;
    lost.charas[1]!.state.CFLAG[CFLAG_ID.処女喪失記念日] = 12;
    expect(scopeOf(lost, "lifetime_vaginal")).toMatchObject({ value: "no" });
  });

  it("returns unknown for lifetime_vaginal when there is no evidence either way", () => {
    // 処女 = -1 means lost without a record: neither "first" nor a dated "no".
    const state = hState();
    state.charas[1]!.state.TALENT[TALENT_ID.処女] = -1;
    expect(scopeOf(state, "lifetime_vaginal")).toMatchObject({ value: "unknown" });
  });

  it("scopes with_player separately from lifetime", () => {
    const state = hState();
    state.charas[1]!.state.CFLAG[CFLAG_ID.処女喪失相手] = 7; // somebody else
    expect(scopeOf(state, "with_player_vaginal")).toMatchObject({ value: "no" });

    const withPlayer = hState();
    withPlayer.charas[1]!.state.CFLAG[CFLAG_ID.処女喪失相手] = withPlayer.master.charaNum;
    expect(scopeOf(withPlayer, "with_player_vaginal")).toMatchObject({ value: "yes" });
  });

  it("states the scene window in the evidence instead of implying lifetime", () => {
    const state = hState();
    state.training = makeSession({
      recentCommands: [{ commandNo: 61, target: 1, tick: 5, day: 0, outcome: "ok" }],
    });
    const entry = scopeOf(state, "scene_first_this_act");

    expect(entry.value).toBe("yes");
    expect(entry.evidence).toContain("COM60");
    expect(entry.evidence).toContain("最近 1 条");
  });
});

// ---------------------------------------------------------------------------
// consumedFieldIds
// ---------------------------------------------------------------------------

describe("buildHSceneContext — consumedFieldIds", () => {
  it("claims a field once it has a tier, so the model does not see two rankings", () => {
    const state = hState();
    state.charas[1]!.state.EXP[EXP_ID.Ｖ経験] = 30;
    state.charas[1]!.state.ABL[ABL_ID.Ｖ感覚] = 4;

    const consumed = build(state, 60, makeReceipt()).consumedFieldIds;

    expect(consumed).toContain("EXP.Ｖ経験");
    expect(consumed).toContain("ABL.Ｖ感覚");
    // A never-trained channel still has a tier ("none"), which is strictly more
    // informative than the raw 0 — so it is claimed as well.
    expect(consumed).toContain("EXP.Ａ経験");
  });

  it("leaves an unknown axis out, so its raw value is not lost", () => {
    const state = hState();
    // A present-but-non-numeric reading is the only way a tier goes unknown.
    state.charas[1]!.state.EXP[EXP_ID.Ｖ経験] = Number.NaN;

    const consumed = build(state, 60, makeReceipt()).consumedFieldIds;

    // Excluding it would leave the model with neither a tier nor a raw value.
    expect(consumed).not.toContain("EXP.Ｖ経験");
    expect(consumed).toContain("EXP.Ａ経験");
  });

  it("excludes nothing when there is no profile at all", () => {
    const context = buildHSceneContext(hState(), 9, { commandNo: 60, labelFor });
    expect(context.consumedFieldIds).toEqual([]);
    expect(context.body_profile).toBeUndefined();
  });
});
