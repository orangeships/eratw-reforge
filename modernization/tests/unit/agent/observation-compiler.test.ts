import { describe, expect, it } from "vitest";
import { compileObservations } from "../../../runtime/agent/observation-compiler.js";
import { ensureAgentRuntime, ensureCognitiveState, COGNITIVE_CAPS } from "../../../runtime/agent/init.js";
import type { GameState } from "../../../runtime/state/game-state.js";

function stubState(overrides: Partial<GameState> = {}): GameState {
  return {
    schemaVersion: 15,
    time: { tickValue: 1440, hourOfDay: 0, dayIndex: 1 },
    master: { charaNum: 0, callName: "主人公", location: "神社:自室", state: { CFLAG: {}, TALENT: {}, ABL: {}, EXP: {}, PALAM: {}, BASE: {}, MAXBASE: {}, TCVAR: {}, EX: {}, EQUIP: {}, MARK: {}, CUP: {}, CDOWN: {}, STAIN: {}, JUEL: {}, TEQUIP: {}, BUFF: {} } } as GameState["master"],
    charas: {
      1: { charaNum: 1, callName: "灵梦", location: "神社:居間", state: { CFLAG: {}, TALENT: {}, ABL: {}, EXP: {}, PALAM: {}, BASE: {}, MAXBASE: {}, TCVAR: {}, EX: {}, EQUIP: {}, MARK: {}, CUP: {}, CDOWN: {}, STAIN: {}, JUEL: {}, TEQUIP: {}, BUFF: {} } } as GameState["charas"][number],
    },
    flagStore: {},
    readOnlyMetadata: {} as GameState["readOnlyMetadata"],
    money: 0,
    eventLog: [],
    ...overrides,
  };
}

describe("compileObservations", () => {
  it("projects only observer-visible Experience once at the current projection tick", () => {
    const state = stubState({
      time: { tickValue: 2_000, dayIndex: 2, hourOfDay: 9 },
      acceptedExperiences: [
        {
          id: "lazy-private-1", schemaVersion: 1, factClass: "character-soft", kind: "reading",
          startTick: 500, endTick: 700, actorIds: [1], participantIds: [1], locationIds: [],
          visibility: { participantIds: [1], witnessIds: [], public: false },
          sourceIds: ["lazy-source-1"], contextHash: "h1", payload: { summary: "灵梦独自读了一会儿书。" },
        },
        {
          id: "private-2", schemaVersion: 1, factClass: "character-soft", kind: "walk",
          startTick: 600, endTick: 800, actorIds: [2], participantIds: [2], locationIds: [],
          visibility: { participantIds: [2], witnessIds: [], public: false },
          sourceIds: ["lazy-source-2"], contextHash: "h2", payload: { summary: "魔理沙独自散步。" },
        },
      ],
    });
    const runtime = ensureAgentRuntime(state);
    ensureCognitiveState(runtime, 1).lastUpdatedTick = 1_500;
    const projected = compileObservations(state, 1, 2);
    expect(projected).toHaveLength(1);
    expect(projected[0]).toMatchObject({
      id: "obs-experience:1:lazy-private-1",
      tick: 2_000,
      participants: [1],
      sourceEventIds: ["experience:lazy-private-1", "lazy-source-1"],
    });
    expect(compileObservations(state, 1, 2)).toEqual([]);
    expect(projected[0].tick).toBeGreaterThan(runtime.cognitions[1].lastUpdatedTick);
    expect(runtime.cognitions[1].lastUpdatedTick).toBe(1_500);
  });

  it("keeps participant, witness, public, and private visibility scopes isolated", () => {
    const makeExperience = (
      id: string,
      visibility: { participantIds: number[]; witnessIds: number[]; public: boolean },
    ) => ({
      id, schemaVersion: 1 as const, factClass: "runtime-hard" as const,
      kind: "character-interaction" as const, startTick: 100, endTick: 120,
      actorIds: [2], participantIds: [2], locationIds: [], visibility,
      sourceIds: [`source-${id}`], contextHash: `hash-${id}`,
      payload: { summary: id },
    });
    const state = stubState({
      acceptedExperiences: [
        makeExperience("participant-only", { participantIds: [2], witnessIds: [], public: false }),
        makeExperience("witness-only", { participantIds: [], witnessIds: [1], public: false }),
        makeExperience("public", { participantIds: [], witnessIds: [], public: true }),
      ],
    });

    expect(compileObservations(state, 1, 1).map((entry) => entry.text)).toEqual([
      "public",
      "witness-only",
    ]);
    expect(compileObservations(state, 2, 1).map((entry) => entry.text)).toEqual([
      "participant-only",
      "public",
    ]);
    expect(compileObservations(state, 3, 1).map((entry) => entry.text)).toEqual(["public"]);
  });

  it("never projects a future settlement before its world time has actually arrived", () => {
    const state = stubState({
      acceptedExperiences: [{
        id: "future-meeting", schemaVersion: 1, factClass: "runtime-hard", kind: "commitment-event",
        startTick: 1450, endTick: 1450, actorIds: [0, 1], participantIds: [0, 1], locationIds: [],
        visibility: { participantIds: [0, 1], witnessIds: [], public: false },
        sourceIds: ["future-receipt"], contextHash: "meeting-hash",
        payload: { summary: "已经见面。", commitmentId: "meeting", status: "completed" },
      }],
    });
    expect(compileObservations(state, 1)).toEqual([]);
    state.time.tickValue = 1450;
    expect(compileObservations(state, 1).map(entry => entry.text)).toEqual(["已经见面。"]);
    expect(compileObservations(state, 2)).toEqual([]);
  });

  it("does not turn raw settlement EXP/ABL/relationship numbers into observations", () => {
    const state = stubState({
      daySettlementReport: [
        { charaNum: 1, name: "灵梦", changes: ["战斗经验 +1", "亲密能力 +1", "好感度 +120", "信赖 +50"] },
      ],
    });
    ensureAgentRuntime(state);
    const obs = compileObservations(state, 1);
    expect(obs).toEqual([]);
  });

  it("compiles observations from engagement signals", () => {
    const state = stubState();
    const rt = ensureAgentRuntime(state);
    rt.settings.masterEnabled = true;
    rt.engagements[1] = {
      score: 10,
      lastDecayTick: 0,
      signals: [
        { tick: 500, dayIndex: 1, kind: "command", points: 4, label: "COM#300 会话", charaNum: 1 },
        { tick: 600, dayIndex: 1, kind: "commission", points: 8, label: "委托受理", charaNum: 1 },
        { tick: 100, dayIndex: 0, kind: "command", points: 4, label: "old", charaNum: 1 },
      ],
    };
    const obs = compileObservations(state, 1);
    // Only dayIndex=1 signals should be included
    const commandObs = obs.filter((o) => o.kind === "command");
    expect(commandObs).toHaveLength(1);
    expect(commandObs[0].text).toBe("COM#300 会话");
    const commissionObs = obs.filter((o) => o.kind === "commission");
    expect(commissionObs).toHaveLength(1);
  });

  it("merges with existing observations and trims to cap", () => {
    const state = stubState();
    const rt = ensureAgentRuntime(state);
    const cog = ensureCognitiveState(rt, 1);
    // Pre-fill with many existing observations
    for (let i = 0; i < COGNITIVE_CAPS.observations; i++) {
      cog.observations.push({
        id: `old-${i}`,
        tick: 0,
        dayIndex: 0,
        kind: "test",
        text: `old ${i}`,
        participants: [1],
        location: "神社",
        witnessCharaNums: [1],
        factTags: ["test"],
        sourceEventIds: [`old-source-${i}`],
        baseImportance: 1,
      });
    }
    rt.engagements[1] = {
      score: 3,
      lastDecayTick: 0,
      signals: [{ tick: 500, dayIndex: 1, kind: "dialogue", points: 3, label: "确定性对话", charaNum: 1 }],
    };
    const obs = compileObservations(state, 1);
    expect(cog.observations).toHaveLength(COGNITIVE_CAPS.observations);
    // New entries should be at the end
    const lastObs = cog.observations[cog.observations.length - 1];
    expect(lastObs.dayIndex).toBe(1);
  });

  it("returns empty array when no relevant events", () => {
    const state = stubState();
    ensureAgentRuntime(state);
    const obs = compileObservations(state, 999); // non-existent chara
    expect(obs).toEqual([]);
  });

  it("caps new observations at 24 per night", () => {
    const changes: string[] = [];
    for (let i = 0; i < 30; i++) {
      changes.push(`变化 ${i}`);
    }
    const state = stubState({
      daySettlementReport: [
        { charaNum: 1, name: "灵梦", changes },
      ],
    });
    ensureAgentRuntime(state);
    const obs = compileObservations(state, 1);
    const dailyChanges = obs.filter((o) => o.kind === "daily_change");
    expect(dailyChanges.length).toBeLessThanOrEqual(12); // daily changes capped at 12
  });

  it("does not advance the thought cursor and de-duplicates repeated compilation", () => {
    const state = stubState();
    const rt = ensureAgentRuntime(state);
    const cog = ensureCognitiveState(rt, 1);
    rt.engagements[1] = {
      score: 4,
      lastDecayTick: 0,
      signals: [{ tick: 500, dayIndex: 1, kind: "command", points: 4, label: "COM#300", charaNum: 1 }],
    };
    cog.lastUpdatedTick = 100;
    expect(compileObservations(state, 1)).toHaveLength(1);
    expect(cog.lastUpdatedTick).toBe(100);
    expect(compileObservations(state, 1)).toEqual([]);
    expect(cog.observations).toHaveLength(1);
  });
});
