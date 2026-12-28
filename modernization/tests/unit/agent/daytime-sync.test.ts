import { describe, expect, it } from "vitest";
import {
  applyDaytimeMindUpdates,
  getPendingDaytimeEvidence,
  projectDaytimeAgentFacts,
} from "../../../runtime/agent/daytime-sync.js";
import { ensureAgentRuntime } from "../../../runtime/agent/init.js";
import type { GameState } from "../../../runtime/state/game-state.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";

function slot(charaNum: number, name: string): GameState["charas"][number] {
  return {
    charaNum,
    callName: name,
    location: "shrine:hall",
    state: { CFLAG: {}, TALENT: {}, ABL: {}, EXP: {}, PALAM: {}, BASE: {}, MAXBASE: {}, TCVAR: {}, EX: {}, EQUIP: {}, MARK: {}, CUP: {}, CDOWN: {}, STAIN: {}, JUEL: {}, TEQUIP: {}, BUFF: {} },
  } as GameState["charas"][number];
}

function state(overrides: Partial<GameState> = {}): GameState {
  return {
    schemaVersion: 31,
    time: { tickValue: 1_500, hourOfDay: 10, dayIndex: 1 },
    master: { charaNum: 0, callName: "主人公", location: "shrine:hall", state: {} } as GameState["master"],
    charas: { 1: slot(1, "Reimu"), 2: slot(2, "Marisa") },
    flagStore: {},
    readOnlyMetadata: {} as GameState["readOnlyMetadata"],
    money: 0,
    eventLog: [],
    acceptedExperiences: [],
    ...overrides,
  };
}

function experience(id: string, visibility: { participantIds: number[]; witnessIds: number[]; public: boolean }) {
  return {
    id,
    schemaVersion: 1 as const,
    factClass: "runtime-hard" as const,
    kind: "relationship-event" as const,
    startTick: 1_400,
    endTick: 1_400,
    actorIds: [1],
    participantIds: visibility.participantIds,
    locationIds: ["shrine:hall"],
    visibility,
    sourceIds: [`source:${id}`],
    contextHash: "test",
    payload: { summary: id },
  };
}

describe("daytime agent sync", () => {
  it("projects public/private facts immediately with the existing visibility boundary", () => {
    const current = state({
      acceptedExperiences: [
        experience("private-1", { participantIds: [1], witnessIds: [], public: false }),
        experience("public-1", { participantIds: [], witnessIds: [], public: true }),
      ],
    });
    const runtime = ensureAgentRuntime(current);
    runtime.settings.masterEnabled = true;
    runtime.activeRoster = [1, 2];

    const projection = projectDaytimeAgentFacts(current);
    expect(projection.affectedCharaNums).toEqual([1, 2]);
    expect(current.agentRuntime!.cognitions[1]!.observations.map((entry) => entry.text)).toEqual(["private-1", "public-1"]);
    expect(current.agentRuntime!.cognitions[2]!.observations.map((entry) => entry.text)).toEqual(["public-1"]);
    expect(getPendingDaytimeEvidence(current, 2)?.observations).toHaveLength(1);
    expect(projectDaytimeAgentFacts(current)).toEqual({ affectedCharaNums: [], observationIds: [] });
  });

  it("accepts an evidence-backed mind patch once and rejects stale retries", () => {
    const current = state({ acceptedExperiences: [experience("fact-1", { participantIds: [1], witnessIds: [], public: false })] });
    const runtime = ensureAgentRuntime(current);
    runtime.settings.masterEnabled = true;
    const projection = projectDaytimeAgentFacts(current, { relatedCharacterIds: [1] });
    const batch = getPendingDaytimeEvidence(current, 1)!;
    const result = applyDaytimeMindUpdates(current, {
      charaNum: 1,
      baseRevision: batch.baseRevision,
      observationIds: batch.observations.map((entry) => entry.id),
      updates: {
        currentTendency: "先确认这条线索",
        beliefs: [{ action: "add", topic: "player", text: "玩家刚刚带来了新消息", evidenceIds: batch.observations.map((entry) => entry.id) }],
      },
    });
    expect(result.accepted).toBe(true);
    expect(result.mindRevision).toBe(1);
    expect(current.agentRuntime!.cognitions[1]!.daytimeSync!.pendingObservationIds).toEqual([]);
    expect(current.agentRuntime!.cognitions[1]!.mind!.currentTendency).toBe("先确认这条线索");
    const stale = applyDaytimeMindUpdates(current, {
      charaNum: 1,
      baseRevision: batch.baseRevision,
      observationIds: projection.observationIds,
      updates: { currentTendency: "旧回复" },
    });
    expect(stale.accepted).toBe(false);
    expect(stale.stale).toBe(true);
    expect(current.agentRuntime!.cognitions[1]!.mind!.currentTendency).toBe("先确认这条线索");
  });

  it("projects a successful private chat transcript as daytime evidence for that character", () => {
    const current = state();
    const runtime = ensureAgentRuntime(current);
    runtime.settings.masterEnabled = true;
    const cognition = runtime.cognitions[1] ?? (runtime.cognitions[1] = {
      observations: [], memories: [], reflections: [], goals: [], diaries: [], lastUpdatedTick: 0,
    });
    cognition.pendingEpisodes = [{
      id: "episode-chat-1",
      charaNum: 1,
      sessionId: "session-chat-1",
      dayIndex: 1,
      createdTick: 1_450,
      updatedTick: 1_460,
      lines: [
        { speaker: "player", text: "今天找到了一条线索。" },
        { speaker: "character", text: "我会先确认它。" },
      ],
      choices: [],
      heat: 4,
    }];
    const projection = projectDaytimeAgentFacts(current, { relatedCharacterIds: [1] });
    const evidence = getPendingDaytimeEvidence(current, 1);
    expect(projection.affectedCharaNums).toEqual([1]);
    expect(evidence?.observations[0]).toMatchObject({
      id: "obs-episode:1:episode-chat-1",
      kind: "player-dialogue",
    });
    expect(evidence?.observations[0]?.text).toContain("今天找到了一条线索");
  });

  it("is a no-op when the agent master switch is off", () => {
    const current = state({ acceptedExperiences: [experience("fact-1", { participantIds: [1], witnessIds: [], public: true })] });
    expect(projectDaytimeAgentFacts(current, { relatedCharacterIds: [1] })).toEqual({ affectedCharaNums: [], observationIds: [] });
    expect(current.agentRuntime).toBeUndefined();
  });

  it("migrates the daytime queue with safe defaults and preserves pending evidence", () => {
    const current = state({ acceptedExperiences: [experience("persisted-fact", { participantIds: [1], witnessIds: [], public: false })] });
    const runtime = ensureAgentRuntime(current);
    runtime.settings.masterEnabled = true;
    projectDaytimeAgentFacts(current, { relatedCharacterIds: [1] });
    const restored = migrateGameState(JSON.parse(JSON.stringify(current)), state()).state;
    const sync = restored.agentRuntime!.cognitions[1]!.daytimeSync!;
    expect(sync.version).toBe(1);
    expect(sync.pendingObservationIds).toHaveLength(1);
    expect(sync.revision).toBe(1);
  });
});
