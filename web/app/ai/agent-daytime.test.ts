import { afterEach, describe, expect, it, vi } from "vitest";
import { ensureAgentRuntime } from "../../../modernization/runtime/agent/init.js";
import { projectDaytimeAgentFacts, getPendingDaytimeEvidence } from "../../../modernization/runtime/agent/daytime-sync.js";
import { buildInitialState } from "../state/game-state-store.js";
import { DEFAULT_AI_SETTINGS } from "./store.js";
import {
  buildAgentDaytimeCompletion,
  configureAgentDaytimeProviderForTests,
  AgentDaytimeSchemaError,
  parseAgentDaytimeReaction,
  requestAgentDaytimeReaction,
} from "./agent-daytime.js";

afterEach(() => configureAgentDaytimeProviderForTests(null));

function setup() {
  const state = buildInitialState(1);
  const runtime = ensureAgentRuntime(state);
  runtime.settings.masterEnabled = true;
  const first = Object.keys(state.charas).map(Number).sort((left, right) => left - right)[0]!;
  state.acceptedExperiences = [{
    id: "daytime-fact",
    schemaVersion: 1,
    factClass: "runtime-hard",
    kind: "relationship-event",
    startTick: state.time.tickValue,
    endTick: state.time.tickValue,
    actorIds: [first],
    participantIds: [first],
    locationIds: [state.master.location],
    visibility: { participantIds: [first], witnessIds: [], public: false },
    sourceIds: ["source:daytime-fact"],
    contextHash: "daytime-test",
    payload: { summary: "Runtime 已确认的新线索" },
  }];
  projectDaytimeAgentFacts(state, { relatedCharacterIds: [first] });
  return { state, charaNum: first, evidence: getPendingDaytimeEvidence(state, first)! };
}

describe("daytime L2 reaction route", () => {
  it("returns only an evidence-bound mind envelope and keeps Runtime state untouched", async () => {
    const { state, charaNum, evidence } = setup();
    const settings = { ...DEFAULT_AI_SETTINGS, enabled: true, apiKey: "test-key", baseUrl: "http://example.test/v1", model: "test" };
    const complete = vi.fn(async (_request: { user: string }) => JSON.stringify({
      schemaVersion: 1,
      charaNum,
      dayIndex: state.time.dayIndex,
      baseRevision: evidence.baseRevision,
      observationIds: evidence.observations.map((entry) => entry.id),
      mindUpdates: { currentTendency: "先确认线索", beliefs: [], goals: [], threads: [] },
    }));
    configureAgentDaytimeProviderForTests({ complete });

    const response = await requestAgentDaytimeReaction({
      requestId: "daytime-test-request",
      state,
      evidence,
      settings,
      signal: new AbortController().signal,
    });

    expect(complete).toHaveBeenCalledTimes(1);
    expect(response.observationIds).toEqual([evidence.observations[0]!.id]);
    expect(state.agentRuntime!.cognitions[charaNum]!.mind!.currentTendency).toBe("");
    expect(buildAgentDaytimeCompletion({ state, evidence, requestId: "prompt-test" }).user).toContain(evidence.observations[0]!.id);
  });

  it("strips unknown fields instead of rejecting the response, and keeps value checks fail-closed", () => {
    // Extra keys at the envelope and item level are dropped; the parsed result
    // simply does not carry them.
    const parsed = parseAgentDaytimeReaction(JSON.stringify({
      schemaVersion: 1,
      charaNum: 1,
      dayIndex: 1,
      baseRevision: 0,
      observationIds: ["obs-1"],
      mindUpdates: {
        currentTendency: "确认了线索",
        beliefs: [{ action: "add", topic: "player", text: "新理解", evidenceIds: ["obs-1"], confidence: 0.9, status: "active" }],
        inventedAction: "move",
      },
      notes: "模型顺手加的解释",
    }));
    expect(parsed.mindUpdates.currentTendency).toBe("确认了线索");
    expect(parsed.mindUpdates.beliefs).toEqual([
      { action: "add", topic: "player", text: "新理解", evidenceIds: ["obs-1"] },
    ]);
    expect(parsed).not.toHaveProperty("notes");

    // The no-op spellings both parse as an empty patch.
    const omitted = parseAgentDaytimeReaction(JSON.stringify({
      schemaVersion: 1, charaNum: 1, dayIndex: 1, baseRevision: 0, observationIds: ["obs-1"],
    }));
    const nulled = parseAgentDaytimeReaction(JSON.stringify({
      schemaVersion: 1, charaNum: 1, dayIndex: 1, baseRevision: 0, observationIds: ["obs-1"], mindUpdates: null,
    }));
    expect(omitted.mindUpdates).toEqual({});
    expect(nulled.mindUpdates).toEqual({});

    // Value validation stays fail-closed: an invalid action is still rejected.
    const invalidAction = () => parseAgentDaytimeReaction(JSON.stringify({
      schemaVersion: 1, charaNum: 1, dayIndex: 1, baseRevision: 0, observationIds: ["obs-1"],
      mindUpdates: { beliefs: [{ action: "move", evidenceIds: ["obs-1"] }] },
    }));
    expect(invalidAction).toThrow(AgentDaytimeSchemaError);
  });

  it("shows a read-only mind summary and concrete patch examples without runtime fields", () => {
    const { state, charaNum, evidence } = setup();
    const mind = state.agentRuntime!.cognitions[charaNum]!.mind!;
    mind.beliefs = [{
      id: "belief-1",
      topic: "player",
      text: "旧的主观理解",
      createdTick: 10,
      updatedTick: 20,
      evidenceIds: ["old-observation"],
      status: "active",
    }];
    mind.goals = [{
      id: "goal-1",
      topic: "self",
      text: "旧目标",
      createdTick: 10,
      updatedTick: 20,
      evidenceIds: ["old-observation"],
      status: "active",
    }];
    mind.threads = [{
      id: "thread-1",
      kind: "question",
      text: "旧线索",
      createdTick: 10,
      updatedTick: 20,
      evidenceIds: ["old-observation"],
      status: "open",
    }];

    const request = buildAgentDaytimeCompletion({ state, evidence, requestId: "prompt-contract" });
    const mindBlock = request.user.split("\n\n").find((part) => part.includes('"belief-1"')) ?? "";
    expect(mindBlock).toContain("belief-1");
    expect(mindBlock).not.toContain("createdTick");
    expect(mindBlock).not.toContain("updatedTick");
    expect(mindBlock).not.toContain("status");
    expect(mindBlock).not.toContain("observationIds");
    expect(request.user).toContain('"action":"add"');
    expect(request.user).toContain('"action":"update"');
    expect(request.user).toContain('"action":"resolve"');
  });
});
