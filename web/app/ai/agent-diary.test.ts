import { afterEach, describe, expect, it, vi } from "vitest";
import { buildJevDiaryRequest, createJevDiaryJudge, parseJevDiaryDecision, parseAgentDiaryText, withDiaryDeadline,
  type AgentDiaryInput } from "./agent-diary.js";
import * as transport from "./provider.js";
import { buildInitialState } from "../state/game-state-store.js";
import { configureAgentNightProviderForTests, runMultiAgentNightCycle } from "./agent-night.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "./store.js";
import { archivedCharacterBlocks } from "./memory-archive.js";
import { ensureCurrentAgentLedgerDay, recordAgentDailyActivity } from "../../../modernization/runtime/agent/index.js";
import { migrateGameState } from "../../../modernization/runtime/state/game-state-migration.js";
import type { AiCompletionRequest } from "./types.js";

const TEXT = "今晚静下来以后，我又想起白天提到的茶会。既然已经答应过，就该认真记住才是。下次见到那个人时，我会亲口给出回应。";
const settings = { ...DEFAULT_AI_SETTINGS, enabled: true, baseUrl: "http://example.test/v1", model: "test-model",
  dialogueActionsEnabled: false, dialogueActionApiKey: "" };
const input: AgentDiaryInput = { charaNum: 1, dayIndex: 2, contextHash: "owned-day", name: "灵梦", persona: ["不爱直说自己的在意"],
  reflection: { attitudeToPlayer: "记住了约定", interestingEvent: null, nextTendency: "回应茶会" },
  currentMind: { relationshipToPlayer: "还不算熟悉", currentTendency: "先工作" }, facts: {}, recentDiaries: [] };

function setup() {
  useAiStore.getState().resetEphemeral();
  const state = buildInitialState(1440);
  state.time = { ...state.time, dayIndex: 1, tickValue: 1440, hourOfDay: 0 };
  state.agentRuntime!.settings.masterEnabled = true; state.agentRuntime!.activeRoster = [1];
  ensureCurrentAgentLedgerDay(state);
  recordAgentDailyActivity(state, 1, { kind: "player-command-dialogue", startTick: 1440, endTick: 1450,
    location: state.charas[1]!.location, label: "玩家记得并回应了之前的约定", participants: [0] });
  return state;
}

function reflection(request: { user: string }) {
  return JSON.stringify({ schemaVersion: 3,
    charaNum: Number(request.user.match(/"charaNum"\s*:\s*(\d+)/)?.[1]),
    dayIndex: Number(request.user.match(/"dayIndex"\s*:\s*(\d+)/)?.[1]),
    contextHash: request.user.match(/"contextHash"\s*:\s*"([^"]+)"/)?.[1],
    attitudeToPlayer: { text: "他确实记得那个约定，我有点意外。" }, interestingEvent: null,
    nextTendency: { text: "下次见面回应茶会。" }, mindUpdates: { currentTendency: "下次见面回应茶会。" },
  });
}

afterEach(() => { configureAgentNightProviderForTests(null); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("JEV binary diary decision", () => {
  it("offers exactly write/skip with semantic rules instead of command/day thresholds", () => {
    const request = buildJevDiaryRequest(input);
    expect(Object.keys(request.questions.diary.criteria)).toEqual(["write", "skip"]);
    expect(request.questions.diary.instructions).toContain("不是自动触发器");
    expect(request.questions.diary.instructions).toContain("已经写过");
    expect(request.state).toBe(input);
    expect(parseJevDiaryDecision({ answers: { diary: { type: "choice", choice: "write", probabilities: { write: 0.51, skip: 0.49 } } } })).toBe("write");
    expect(parseJevDiaryDecision({ answers: { diary: { type: "choice", choice: "skip" } } })).toBe("skip");
  });

  it.each([null, {}, { answers: { diary: { type: "choice", choice: "maybe" } } },
    { answers: { diary: { type: "choice", choice: "write", probabilities: { write: 0.1, skip: 0.9 } } } },
    { answers: { diary: { type: "choice", choice: "write", probabilities: { write: 1, injected: 0 } } } }])("rejects invalid classifier data %j", raw => {
    expect(() => parseJevDiaryDecision(raw)).toThrow();
  });

  it("uses the existing independent JEV connection without enabling dialogue actions or exposing its key in the body", async () => {
    const response = vi.spyOn(transport, "providerResponse").mockResolvedValue(new Response(JSON.stringify({
      answers: { diary: { type: "choice", choice: "skip" } },
    }), { status: 200 }));
    expect(await createJevDiaryJudge({ dialogueActionApiKey: "unit-test-key" }).judge(input, new AbortController().signal)).toBe("skip");
    expect(response.mock.calls[0]![2]?.body).not.toContain("unit-test-key");
    expect(JSON.parse(response.mock.calls[0]![2]!.body as string).questions.diary.criteria).toEqual({ write: "很重要，值得写日记", skip: "不写日记" });
  });

  it("rejects bad diary identity, length and invented effects", () => {
    expect(parseAgentDiaryText(JSON.stringify({ charaNum: 1, dayIndex: 2, contextHash: "owned-day", text: TEXT }), input)).toBe(TEXT);
    for (const patch of [{ charaNum: 2 }, { dayIndex: 3 }, { contextHash: "stale" }, { text: "太短" }, { effect: "raise-trust" }]) {
      expect(() => parseAgentDiaryText(JSON.stringify({ charaNum: 1, dayIndex: 2, contextHash: "owned-day", text: TEXT, ...patch }), input)).toThrow();
    }
  });

  it("releases a non-abortable native request on timeout and cancellation", async () => {
    vi.useFakeTimers();
    const never = () => new Promise<never>(() => {});
    const timed = withDiaryDeadline(never, undefined, 1000);
    const timedCheck = expect(timed).rejects.toThrow("超时");
    await vi.advanceTimersByTimeAsync(1000); await timedCheck;
    const controller = new AbortController();
    const cancelled = withDiaryDeadline(never, controller.signal, 1000);
    const cancelledCheck = expect(cancelled).rejects.toThrow("cancelled");
    controller.abort(); await cancelledCheck;
  });
});

describe("night reflection followed by optional diary", () => {
  it("archives reflection before a skip decision and never asks for diary prose", async () => {
    const state = setup();
    const complete = vi.fn(async (request: AiCompletionRequest) => reflection(request));
    configureAgentNightProviderForTests({ complete });
    const judge = vi.fn(async () => {
      expect(archivedCharacterBlocks(state.agentRuntime, 1).some(b => b.record.kind === "nightly-reflection")).toBe(true);
      return "skip" as const;
    });
    await runMultiAgentNightCycle(state, settings, { diaryJudge: { judge } });
    expect(judge).toHaveBeenCalledTimes(1); expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0]![0].user).not.toContain('"diaryText"');
    expect(state.agentRuntime!.cognitions[1]!.diaries).toEqual([]);
    expect(state.agentRuntime!.cognitions[1]!.mind!.currentTendency).toContain("回应茶会");
    expect(useAiStore.getState().debugEntries.at(-1)).toMatchObject({ feature: "agent-diary", status: "skipped", skipReason: "不写日记" });
  });

  it("only generates and saves a diary after write, with honest progress and save compatibility", async () => {
    const state = setup(), beforeTime = structuredClone(state.time);
    let calls = 0;
    configureAgentNightProviderForTests({ complete: async request => {
      calls++;
      if (request.system.includes("Night V3")) return reflection(request);
      const payload = JSON.parse(request.user);
      return JSON.stringify({ charaNum: payload.charaNum, dayIndex: payload.dayIndex, contextHash: payload.contextHash, text: TEXT });
    } });
    const phases: string[] = [];
    const judge = vi.fn(async (payload: AgentDiaryInput) => {
      expect(payload.reflection.attitudeToPlayer).toContain("约定");
      expect(payload.currentMind.currentTendency).toContain("回应茶会");
      expect(payload.facts).toMatchObject({ activities: [expect.objectContaining({ label: "玩家记得并回应了之前的约定" })] });
      expect(payload).not.toHaveProperty("pastMemories");
      return "write" as const;
    });
    await runMultiAgentNightCycle(state, settings, { diaryJudge: { judge }, onProgress: p => phases.push(p.entries[0]!.phase) });
    expect(calls).toBe(2); expect(phases).toContain("judging-diary"); expect(phases).toContain("writing");
    expect(state.time).toEqual(beforeTime);
    expect(state.agentRuntime!.cognitions[1]!.diaries).toEqual([expect.objectContaining({ text: TEXT, trigger: "jev" })]);
    expect(useAiStore.getState().debugEntries.at(-1)).toMatchObject({ feature: "agent-diary", status: "success", acceptedCount: 1 });
    expect(migrateGameState(JSON.parse(JSON.stringify(state)), buildInitialState()).state!.agentRuntime!.cognitions[1]!.diaries[0]!.trigger).toBe("jev");
    // A repeated night does not ask the classifier or write the same day's diary twice.
    await runMultiAgentNightCycle(state, settings, { diaryJudge: { judge } });
    expect(calls).toBe(3); expect(judge).toHaveBeenCalledTimes(1);
    expect(state.agentRuntime!.cognitions[1]!.diaries).toHaveLength(1);
  });

  it.each(["judge-error", "writer-error", "bad-diary"])("preserves reflection and archive on %s", async failure => {
    const state = setup(); let calls = 0;
    configureAgentNightProviderForTests({ complete: async request => {
      if (++calls === 1) return reflection(request);
      if (failure === "writer-error") throw new Error("writer unavailable");
      return "{}";
    } });
    const results = await runMultiAgentNightCycle(state, settings, { diaryJudge: { judge: async () => {
      if (failure === "judge-error") throw new Error("classifier unavailable");
      return "write";
    } } });
    expect(state.agentRuntime!.cognitions[1]!.reflections).toHaveLength(1);
    expect(state.agentRuntime!.cognitions[1]!.diaries).toEqual([]);
    expect(archivedCharacterBlocks(state.agentRuntime, 1).filter(b => b.record.kind === "nightly-reflection")).toHaveLength(1);
    expect(results[0]!.diagnostics.join(" ")).toContain("反思已保留");
  });

  it("discards a classification after the day changes and preserves the already committed reflection", async () => {
    const state = setup(); const complete = vi.fn(async (request: AiCompletionRequest) => reflection(request));
    configureAgentNightProviderForTests({ complete });
    let finish!: (decision: "write") => void;
    const judge = vi.fn(() => new Promise<"write">(resolve => { finish = resolve; }));
    const running = runMultiAgentNightCycle(state, settings, { diaryJudge: { judge } });
    await vi.waitFor(() => expect(judge).toHaveBeenCalledTimes(1));
    state.time.dayIndex++; state.time.tickValue += 1440; finish("write"); await running;
    expect(complete).toHaveBeenCalledTimes(1);
    expect(state.agentRuntime!.cognitions[1]!.diaries).toEqual([]);
    expect(state.agentRuntime!.cognitions[1]!.reflections).toHaveLength(1);
  });

  it("never sends a rejected unanchored story to the diary classifier", async () => {
    const state = setup();
    configureAgentNightProviderForTests({ complete: async request => {
      const value = JSON.parse(reflection(request));
      value.interestingEvent = { text: "没有发生过的约会", claim: { startTick: 1440, endTick: 1450,
        location: state.charas[1]!.location, participants: [0], anchorIds: ["invented-anchor"] } };
      return JSON.stringify(value);
    } });
    const judge = vi.fn(async (payload: AgentDiaryInput) => {
      expect(payload.reflection.interestingEvent).toBeNull();
      expect(JSON.stringify(payload)).not.toContain("没有发生过的约会");
      return "skip" as const;
    });
    await runMultiAgentNightCycle(state, settings, { diaryJudge: { judge } });
    expect(judge).toHaveBeenCalledTimes(1);
  });

  it("cancels an in-flight diary writer that ignores abort without losing reflection", async () => {
    const state = setup(), controller = new AbortController();
    let finish!: (text: string) => void;
    configureAgentNightProviderForTests({ complete: async request => {
      if (request.system.includes("Night V3")) return reflection(request);
      return new Promise<string>(resolve => { finish = resolve; });
    } });
    const running = runMultiAgentNightCycle(state, settings, { signal: controller.signal, diaryJudge: { judge: async () => "write" } });
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    controller.abort(); await running;
    expect(state.agentRuntime!.cognitions[1]!.reflections).toHaveLength(1);
    expect(state.agentRuntime!.cognitions[1]!.diaries).toEqual([]);
    finish("late reply");
    expect(useAiStore.getState().debugEntries.at(-1)?.status).toBe("cancelled");
  });
});
