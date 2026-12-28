import { describe, expect, it } from "vitest";
import { buildInitialState } from "../state/game-state-store.js";
import { DEFAULT_AI_SETTINGS } from "./store.js";
import {
  S4_EVALUATION_RECORD_LIMIT,
  buildS4EvaluationReport,
  evaluationRecordFromDebug,
  normalizeS4EvaluationRecords,
  serializeS4EvaluationReport,
  upsertS4EvaluationRecord,
} from "./s4-evaluation.js";
import type { AiDebugEntry } from "./types.js";

function lazyDebug(overrides: Partial<AiDebugEntry> = {}): AiDebugEntry {
  return {
    requestId: "lazy:1:test",
    createdAt: 1_000,
    feature: "agent-materialization",
    target: 1,
    gameDayIndex: 2,
    gameTick: 3_600,
    lazyTrigger: "encounter",
    status: "success",
    providerStarted: true,
    acceptedCount: 2,
    durationMs: 800,
    queueWaitMs: 20,
    tokenUsage: { promptTokens: 100, completionTokens: 20, totalTokens: 120, source: "provider" },
    experienceBytesDelta: 240,
    saveBytesDelta: 310,
    prompt: "SECRET PROMPT",
    response: "SECRET RESPONSE",
    error: "https://secret-provider.example/private-error",
    ...overrides,
  };
}

describe("S4 evaluation telemetry", () => {
  it("sanitizes Lazy diagnostics and never retains prompt, response, or raw provider errors", () => {
    const record = evaluationRecordFromDebug(lazyDebug({ status: "error", acceptedCount: 0 }));
    expect(record).toMatchObject({
      requestId: "lazy:1:test",
      gameDayIndex: 2,
      providerStarted: true,
      acceptedCount: 0,
      outcomeReason: "provider or validation error",
      outcomeCode: "provider-error",
    });
    const serialized = JSON.stringify(record);
    expect(serialized).not.toContain("SECRET PROMPT");
    expect(serialized).not.toContain("SECRET RESPONSE");
    expect(serialized).not.toContain("secret-provider");
  });

  it("upserts a request, restores valid bounded records, and rejects unrelated features", () => {
    let records = upsertS4EvaluationRecord([], lazyDebug({ status: "pending", acceptedCount: undefined }));
    records = upsertS4EvaluationRecord(records, lazyDebug({ status: "success" }));
    records = upsertS4EvaluationRecord(records, {
      ...lazyDebug(), requestId: "command", feature: "command-kojo",
    });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ status: "success", acceptedCount: 2 });
    expect(normalizeS4EvaluationRecords(records)).toEqual(records);

    const many = Array.from({ length: S4_EVALUATION_RECORD_LIMIT + 5 }, (_, index) =>
      lazyDebug({ requestId: `lazy:${index}`, createdAt: index }));
    let bounded = [] as typeof records;
    for (const entry of many) bounded = upsertS4EvaluationRecord(bounded, entry);
    expect(bounded).toHaveLength(S4_EVALUATION_RECORD_LIMIT);
    expect(bounded[0]?.requestId).toBe("lazy:5");
  });

  it("builds per-day cost/storage totals and an empty player-review template", () => {
    const state = buildInitialState(1);
    const records = [
      evaluationRecordFromDebug(lazyDebug())!,
      evaluationRecordFromDebug(lazyDebug({
        requestId: "lazy:2:test",
        status: "error",
        acceptedCount: 0,
        durationMs: 1_200,
        tokenUsage: { promptTokens: 90, completionTokens: 10, totalTokens: 100, source: "estimated" },
        experienceBytesDelta: 0,
        saveBytesDelta: -5,
        error: "timed out",
      }))!,
      evaluationRecordFromDebug(lazyDebug({
        requestId: "lazy:3:skip",
        gameDayIndex: 3,
        status: "skipped",
        providerStarted: false,
        acceptedCount: 0,
        durationMs: 0,
        tokenUsage: undefined,
        experienceBytesDelta: undefined,
        saveBytesDelta: undefined,
        skipReason: "daily request budget exhausted",
      }))!,
    ];
    const report = buildS4EvaluationReport(state, {
      ...DEFAULT_AI_SETTINGS,
      enabled: true,
      lazyMaterializationEnabled: true,
      fullAiKojoEnabled: true,
      apiKey: "SECRET API KEY",
    }, records, Date.UTC(2026, 7, 22));
    expect(report.configuration.fullAiKojoEnabled).toBe(true);
    expect(report.configuration.storyEnabled).toBe(false);
    expect(report.summary).toMatchObject({
      recordedAttempts: 3,
      providerRequests: 2,
      cachePolicy: "none",
      cacheHits: 0,
      cacheMisses: 2,
      success: 1,
      skipped: 1,
      errors: 1,
      acceptedExperiences: 2,
      promptTokens: 190,
      completionTokens: 30,
      totalTokens: 220,
      providerUsageRecords: 1,
      estimatedUsageRecords: 1,
      averageDurationMs: 1_000,
      maxDurationMs: 1_200,
      experienceBytesDelta: 240,
      saveBytesDelta: 305,
    });
    expect(report.byDay).toEqual([
      expect.objectContaining({ gameDayIndex: 2, attempts: 2, providerRequests: 2, totalTokens: 220 }),
      expect.objectContaining({ gameDayIndex: 3, attempts: 1, providerRequests: 0, skipped: 1 }),
    ]);
    expect(report.playerReview).toEqual(expect.objectContaining({
      continuityNoticeable1to5: null,
      interactionBlocked: null,
      notes: "",
    }));
    const serialized = serializeS4EvaluationReport(report);
    expect(serialized).not.toContain("SECRET API KEY");
    expect(serialized).not.toContain("SECRET");
  });

  it("retains safe failure stages while keeping raw provider diagnostics out", () => {
    expect(evaluationRecordFromDebug(lazyDebug({
      status: "error",
      acceptedCount: 0,
      error: "lazy response is not JSON: secret response text",
    }))!.outcomeCode).toBe("json-parse");
    expect(evaluationRecordFromDebug(lazyDebug({
      status: "error",
      acceptedCount: 0,
      error: "lazy response has unknown or missing fields",
    }))!.outcomeCode).toBe("schema-validation");
    expect(evaluationRecordFromDebug(lazyDebug({
      status: "error",
      acceptedCount: 0,
      error: "HTTP 401 secret provider detail",
    }))!.outcomeCode).toBe("provider-error");
    expect(evaluationRecordFromDebug(lazyDebug({
      status: "skipped",
      providerStarted: false,
      skipReason: "first encounter recorded",
    }))!.outcomeCode).toBe("first-encounter");
    const validation = evaluationRecordFromDebug(lazyDebug({
      status: "error",
      acceptedCount: 0,
      error: "lazy response has unknown or missing fields",
    }))!;
    expect(normalizeS4EvaluationRecords([validation])).toEqual([validation]);
  });
});
