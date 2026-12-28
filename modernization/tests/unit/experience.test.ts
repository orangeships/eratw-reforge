import { describe, expect, it } from "vitest";
import {
  ACCEPTED_EXPERIENCE_SCHEMA_VERSION,
  MAX_ACCEPTED_EXPERIENCES,
  L1_EXPERIENCE_LOOKBACK_TICKS,
  acceptExperience,
  formatExperiencesForL1,
  getVisibleExperiences,
  pruneAcceptedExperiences,
  selectRelevantExperiencesForL1,
  validateAcceptedExperience,
  type AcceptedExperience,
} from "../../runtime/experience.js";
import { createAgentRuntimeState } from "../../runtime/agent/index.js";
import type { GameState } from "../../runtime/state/game-state.js";

function experience(overrides: Partial<AcceptedExperience> = {}): AcceptedExperience {
  return {
    id: "experience:interaction:1",
    schemaVersion: ACCEPTED_EXPERIENCE_SCHEMA_VERSION,
    factClass: "runtime-hard",
    kind: "character-interaction",
    startTick: 100,
    endTick: 110,
    actorIds: [1],
    participantIds: [0, 1],
    locationIds: ["神社:居間"],
    visibility: { participantIds: [0, 1], witnessIds: [], public: false },
    sourceIds: ["command:100:1"],
    contextHash: "context-1",
    payload: { summary: "主人公与灵梦进行了一次重要交谈。" },
    ...overrides,
  };
}

function l1State(
  experiences: AcceptedExperience[],
  nowTick = 20_000,
  masterEnabled = true,
): GameState {
  const agentRuntime = createAgentRuntimeState();
  agentRuntime.settings.masterEnabled = masterEnabled;
  return {
    time: { tickValue: nowTick },
    agentRuntime,
    acceptedExperiences: experiences,
  } as unknown as GameState;
}

describe("AcceptedExperience contract", () => {
  it("accepts a JSON-safe runtime-hard experience", () => {
    const value = experience();
    expect(validateAcceptedExperience(value)).toEqual([]);
    expect(JSON.parse(JSON.stringify(value))).toEqual(value);
  });

  it("keeps Experience distinct from subjective observations", () => {
    const value = experience({
      payload: { summary: "只记录已接受事件，不包含角色记忆或反思。" },
    }) as unknown as Record<string, unknown>;
    value.memory = "模型觉得这很重要";
    expect(validateAcceptedExperience(value)).toContain("experience has unknown or missing fields");
  });

  it("fails closed for unknown kind, mismatched factClass, or payload escape fields", () => {
    expect(validateAcceptedExperience(experience({ kind: "unknown" as AcceptedExperience["kind"] }))).toContain("kind is invalid");
    expect(validateAcceptedExperience(experience({ factClass: "character-soft" }))).toContain("kind does not belong to factClass");
    expect(validateAcceptedExperience(experience({ payload: { summary: "x", stateDiff: "FLAG:1=1" } as AcceptedExperience["payload"] })))
      .toContain("payload has unknown or missing fields");
  });

  it("allows only private, single-character character-soft history", () => {
    const valid = experience({
      id: "experience:soft:1",
      factClass: "character-soft",
      kind: "reading",
      actorIds: [1],
      participantIds: [1],
      visibility: { participantIds: [1], witnessIds: [], public: false },
      sourceIds: ["lazy:1:day:1"],
      payload: { summary: "灵梦独自读了一会儿旧书。" },
    });
    expect(validateAcceptedExperience(valid)).toEqual([]);
    expect(validateAcceptedExperience({
      ...valid,
      participantIds: [1, 2],
      visibility: { participantIds: [1, 2], witnessIds: [], public: false },
    })).toContain("character-soft experience has invalid private participants");
  });

  it("rejects duplicate ids and duplicate source events without mutating existing data", () => {
    const first = experience();
    const duplicateId = acceptExperience([first], experience({ sourceIds: ["command:other"] }));
    const duplicateSource = acceptExperience([first], experience({ id: "experience:interaction:2" }));
    expect(duplicateId).toMatchObject({ accepted: false, diagnostics: ["experience id already accepted"] });
    expect(duplicateSource).toMatchObject({ accepted: false, diagnostics: ["source event already accepted"] });
    expect(duplicateId.experiences).toEqual([first]);
    expect(duplicateSource.experiences).toEqual([first]);
  });

  it("prunes deterministically to the newest entries and enforces the global default cap", () => {
    const entries = Array.from({ length: MAX_ACCEPTED_EXPERIENCES + 4 }, (_, index) => experience({
      id: `experience:${index.toString().padStart(3, "0")}`,
      startTick: index,
      endTick: index,
      sourceIds: [`source:${index}`],
    })).reverse();
    const pruned = pruneAcceptedExperiences(entries);
    expect(pruned).toHaveLength(MAX_ACCEPTED_EXPERIENCES);
    expect(pruned[0].endTick).toBe(4);
    expect(pruned.at(-1)?.endTick).toBe(MAX_ACCEPTED_EXPERIENCES + 3);
  });

  it("projects public, participant, and witness visibility without leaking private entries", () => {
    const privateForOne = experience({ id: "private-1", sourceIds: ["private-1"] });
    const witnessedByTwo = experience({
      id: "witness-2",
      sourceIds: ["witness-2"],
      visibility: { participantIds: [0, 1], witnessIds: [2], public: false },
    });
    const publicEntry = experience({
      id: "public",
      sourceIds: ["public"],
      visibility: { participantIds: [0, 1], witnessIds: [], public: true },
    });
    const entries = [privateForOne, witnessedByTwo, publicEntry];
    expect(getVisibleExperiences(entries, 1).map((entry) => entry.id)).toEqual(["private-1", "public", "witness-2"]);
    expect(getVisibleExperiences(entries, 2).map((entry) => entry.id)).toEqual(["public", "witness-2"]);
    expect(getVisibleExperiences(entries, 3).map((entry) => entry.id)).toEqual(["public"]);
    expect(getVisibleExperiences(entries).map((entry) => entry.id)).toEqual(["public"]);
  });
});

describe("L1 Experience selection", () => {
  it("includes the seventh-day boundary and rejects future, expired, or invalid entries", () => {
    const now = 20_000;
    const boundary = now - L1_EXPERIENCE_LOOKBACK_TICKS;
    const entries = [
      experience({ id: "boundary", startTick: boundary, endTick: boundary, sourceIds: ["boundary"] }),
      experience({ id: "future", startTick: now + 1, endTick: now + 1, sourceIds: ["future"] }),
      experience({ id: "expired", startTick: boundary - 1, endTick: boundary - 1, sourceIds: ["expired"] }),
      { ...experience({ id: "invalid", sourceIds: ["invalid"] }), payload: { summary: "x", stateDiff: "FLAG:1=1" } } as AcceptedExperience,
    ];
    expect(selectRelevantExperiencesForL1(l1State(entries, now), {
      observerIds: [1],
      relatedCharacterIds: [0, 1],
      locationId: "神社:居間",
    }).map((entry) => entry.id)).toEqual(["boundary"]);
  });

  it("ranks character relevance above location-only relevance with stable newest ordering and a three-entry cap", () => {
    const entries = [
      experience({ id: "char-b", startTick: 100, endTick: 300, sourceIds: ["char-b"] }),
      experience({ id: "char-a", startTick: 100, endTick: 300, sourceIds: ["char-a"] }),
      experience({ id: "char-new", startTick: 200, endTick: 400, sourceIds: ["char-new"] }),
      experience({ id: "char-old", startTick: 100, endTick: 200, sourceIds: ["char-old"] }),
      experience({
        id: "location-newest",
        startTick: 450,
        endTick: 450,
        actorIds: [3],
        participantIds: [3],
        locationIds: ["神社:居間"],
        visibility: { participantIds: [3], witnessIds: [], public: true },
        sourceIds: ["location-newest"],
      }),
    ];
    expect(selectRelevantExperiencesForL1(l1State(entries, 500), {
      observerIds: [1],
      relatedCharacterIds: [0, 1],
      locationId: "神社:居間",
    }).map((entry) => entry.id)).toEqual(["char-new", "char-a", "char-b"]);
  });

  it("supports participant, witness, and public visibility while requiring every NPC observer to see a shared fact", () => {
    const participant = experience({ id: "participant", sourceIds: ["participant"] });
    const witness = experience({
      id: "witness",
      sourceIds: ["witness"],
      visibility: { participantIds: [0, 1], witnessIds: [2], public: false },
    });
    const publicEntry = experience({
      id: "public",
      sourceIds: ["public"],
      visibility: { participantIds: [0, 1], witnessIds: [], public: true },
    });
    const state = l1State([participant, witness, publicEntry], 500);
    expect(selectRelevantExperiencesForL1(state, {
      observerIds: [1], relatedCharacterIds: [1], locationId: "神社:居間",
    }).map((entry) => entry.id)).toEqual(["participant", "public", "witness"]);
    expect(selectRelevantExperiencesForL1(state, {
      observerIds: [2], relatedCharacterIds: [1], locationId: "神社:居間",
    }).map((entry) => entry.id)).toEqual(["public", "witness"]);
    expect(selectRelevantExperiencesForL1(state, {
      observerIds: [1, 2], relatedCharacterIds: [1, 2], locationId: "神社:居間",
    }).map((entry) => entry.id)).toEqual(["public", "witness"]);
  });

  it("uses only the Agent master read gate and formats no provenance or raw envelope fields", () => {
    const entry = experience();
    expect(selectRelevantExperiencesForL1(l1State([entry], 500, false), {
      observerIds: [1], relatedCharacterIds: [1], locationId: "神社:居間",
    })).toEqual([]);

    const enabled = l1State([entry], 500, true);
    // There is deliberately no Lazy read switch in GameState. Its default-off
    // shell setting controls proposal generation, not accepted-history reads.
    const selected = selectRelevantExperiencesForL1(enabled, {
      observerIds: [1], relatedCharacterIds: [1], locationId: "神社:居間",
    });
    const lines = formatExperiencesForL1(selected);
    expect(lines).toEqual(["第1日 01:40 至 第1日 01:50；character-interaction：主人公与灵梦进行了一次重要交谈。"]);
    expect(lines.join("\n")).not.toContain(entry.id);
    expect(lines.join("\n")).not.toContain(entry.sourceIds[0]);
    expect(lines.join("\n")).not.toContain(entry.contextHash);
  });
});
