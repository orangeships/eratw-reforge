import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appendPlayerAiChatEpisode,
  ensureCognitiveState,
  ensureCurrentAgentLedgerDay,
  recordAgentDailyActivity,
} from "../../../modernization/runtime/agent/index.js";
import { buildInitialState } from "../state/game-state-store.js";
import { DEFAULT_AI_SETTINGS } from "./store.js";
import {
  configureAgentNightProviderForTests,
  runMultiAgentNightCycle,
} from "./agent-night.js";

afterEach(() => configureAgentNightProviderForTests(null));

const SETTINGS = {
  ...DEFAULT_AI_SETTINGS,
  enabled: true,
  baseUrl: "http://example.test/v1",
  model: "test-model",
};

function envelope(request: { user: string }): { charaNum: number; dayIndex: number; contextHash: string } {
  const charaNum = Number(request.user.match(/"charaNum"\s*:\s*(\d+)/)?.[1]);
  const dayIndex = Number(request.user.match(/"dayIndex"\s*:\s*(\d+)/)?.[1]);
  const contextHash = request.user.match(/"contextHash"\s*:\s*"([^"]+)"/)?.[1] ?? "";
  return { charaNum, dayIndex, contextHash };
}

function responseFor(request: { user: string }, interestingEvent: unknown = null): string {
  const meta = envelope(request);
  return JSON.stringify({
    schemaVersion: 2,
    ...meta,
    attitudeToPlayer: { text: "我愿意按自己的步调继续了解主人公。" },
    interestingEvent,
    nextTendency: { text: "明天想先完成自己的日常，再看看有没有机会说话。" },
    diaryText: "今天安安静静地过完了。偶尔想起和那个人说过的话，心里并不觉得讨厌。明天若还能碰见，也许可以照自己的步调，再多聊上几句。",
  });
}

function setup(charaNums: number[] = [1]) {
  const state = buildInitialState(1);
  const runtime = state.agentRuntime!;
  runtime.settings.masterEnabled = true;
  runtime.activeRoster = [...charaNums];
  runtime.previousRoster = [...charaNums];
  runtime.rosterSelectedDay = state.time.dayIndex;
  ensureCurrentAgentLedgerDay(state);
  return state;
}

function addStoryAnchor(state: ReturnType<typeof buildInitialState>, charaNum: number) {
  const slot = state.charas[charaNum]!;
  recordAgentDailyActivity(state, charaNum, {
    kind: "roam",
    startTick: state.time.tickValue,
    endTick: state.time.tickValue + 30,
    location: slot.location,
    label: "在附近闲逛",
  });
  return state.agentRuntime!.dailyLedger.days[0]!.characters[charaNum]!.activities[0]!;
}

describe("runMultiAgentNightCycle V2", () => {
  it("commits one structured reflection without letting legacy diary text bypass JEV", async () => {
    const state = setup();
    const complete = vi.fn(async (request: { user: string }) => responseFor(request));
    configureAgentNightProviderForTests({ complete });

    const results = await runMultiAgentNightCycle(state, SETTINGS);

    expect(results).toHaveLength(1);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0]![0].user).toContain("角色人设与口吻");
    expect(complete.mock.calls[0]![0].user).not.toContain('"diaryText"');
    const cognition = state.agentRuntime!.cognitions[1]!;
    expect(cognition.memories).toEqual([]);
    expect(cognition.reflections).toHaveLength(1);
    expect(cognition.reflections[0]!.parts).toMatchObject({
      interestingEvent: null,
      attitudeToPlayer: expect.stringContaining("主人公"),
    });
    expect(cognition.diaries).toEqual([]);
    expect(cognition.reflections[0]!.text).toContain("对主角的态度");
  });

  it("merges a V3 mind proposal and consumes only the observed pending episode", async () => {
    const state = setup();
    const anchor = addStoryAnchor(state, 1);
    appendPlayerAiChatEpisode(state.agentRuntime!, {
      charaNum: 1,
      sessionId: "command:pending-1",
      requestId: "pending-1",
      dayIndex: 0,
      tick: state.time.tickValue,
      semantic: "下次一起喝茶吗？",
      responseLines: ["如果有时间，我愿意。"],
    });
    configureAgentNightProviderForTests({ complete: async (request: { user: string }) => {
      const meta = envelope(request);
      return JSON.stringify({
        schemaVersion: 3,
        ...meta,
        attitudeToPlayer: { text: "我愿意慢慢了解主人公。" },
        interestingEvent: null,
        nextTendency: { text: "下次见面时回应茶会。" },
        diaryText: "今晚静下来以后，我又想起白天提到的茶会。既然已经答应过，就该认真记住才是。下次见到那个人时，我会亲口给出回应。",
        mindUpdates: {
          relationshipToPlayer: "我觉得这段约定值得认真对待。",
          currentTendency: "下次见面时回应茶会。",
          beliefs: [{ action: "add", topic: "relationship", text: "玩家提出了喝茶的邀约。", evidenceIds: [anchor.id] }],
          goals: [],
          threads: [{ action: "add", kind: "promise", text: "记得回应喝茶邀约。", evidenceIds: [anchor.id] }],
        },
      });
    } });

    await runMultiAgentNightCycle(state, SETTINGS);

    const cognition = state.agentRuntime!.cognitions[1]!;
    expect(cognition.mind?.beliefs).toHaveLength(1);
    expect(cognition.mind?.threads[0]).toMatchObject({ kind: "promise", status: "open" });
    expect(cognition.mind?.relationshipToPlayer).toContain("约定");
    expect(cognition.pendingEpisodes).toEqual([]);
  });

  it("accepts a feasible free story only after the independent batch audit", async () => {
    const state = setup();
    const anchor = addStoryAnchor(state, 1);
    const story = {
      text: "傍晚的风让神社显得比平时安静。",
      claim: { startTick: anchor.startTick, endTick: anchor.endTick, location: anchor.location, participants: [], anchorIds: [anchor.id] },
    };
    const complete = vi.fn(async (request: { user: string }) => {
      if (!request.user.includes("阶段：")) return responseFor(request, story);
      const meta = envelope(request);
      return JSON.stringify({ schemaVersion: 1, dayIndex: meta.dayIndex, contextHash: meta.contextHash,
        decisions: [{ charaNum: 1, action: "accept" }] });
    });
    configureAgentNightProviderForTests({ complete });

    await runMultiAgentNightCycle(state, SETTINGS);

    expect(complete).toHaveBeenCalledTimes(2);
    expect(state.agentRuntime!.cognitions[1]!.reflections[0]).toMatchObject({
      auditStatus: "accepted",
      parts: { interestingEvent: story.text },
    });
  });

  it("rechecks an audit rewrite once and commits only the repaired story", async () => {
    const state = setup();
    const anchor = addStoryAnchor(state, 1);
    const original = {
      text: "原稿。",
      claim: { startTick: anchor.startTick, endTick: anchor.endTick, location: anchor.location, participants: [], anchorIds: [anchor.id] },
    };
    const rewritten = { ...original, text: "修复后的主观故事。" };
    const complete = vi.fn(async (request: { user: string }) => {
      if (!request.user.includes("阶段：")) return responseFor(request, original);
      const meta = envelope(request);
      if (request.user.includes("阶段：initial")) {
        return JSON.stringify({ schemaVersion: 1, dayIndex: meta.dayIndex, contextHash: meta.contextHash,
          decisions: [{ charaNum: 1, action: "rewrite", interestingEvent: rewritten }] });
      }
      return JSON.stringify({ schemaVersion: 1, dayIndex: meta.dayIndex, contextHash: meta.contextHash,
        decisions: [{ charaNum: 1, action: "accept" }] });
    });
    configureAgentNightProviderForTests({ complete });

    await runMultiAgentNightCycle(state, SETTINGS);

    expect(complete).toHaveBeenCalledTimes(3);
    expect(state.agentRuntime!.cognitions[1]!.reflections[0]).toMatchObject({
      auditStatus: "rewritten",
      parts: { interestingEvent: rewritten.text },
    });
  });

  it("removes a rewritten story when the second pass still rejects it", async () => {
    const state = setup();
    const anchor = addStoryAnchor(state, 1);
    const original = {
      text: "原稿。",
      claim: { startTick: anchor.startTick, endTick: anchor.endTick, location: anchor.location, participants: [], anchorIds: [anchor.id] },
    };
    const rewritten = { ...original, text: "仍有冲突的修复稿。" };
    configureAgentNightProviderForTests({
      complete: async (request: { user: string }) => {
        if (!request.user.includes("阶段：")) return responseFor(request, original);
        const meta = envelope(request);
        return JSON.stringify({
          schemaVersion: 1,
          dayIndex: meta.dayIndex,
          contextHash: meta.contextHash,
          decisions: request.user.includes("阶段：initial")
            ? [{ charaNum: 1, action: "rewrite", interestingEvent: rewritten }]
            : [{ charaNum: 1, action: "delete" }],
        });
      },
    });

    await runMultiAgentNightCycle(state, SETTINGS);

    expect(state.agentRuntime!.cognitions[1]!.reflections[0]).toMatchObject({
      auditStatus: "story-dropped",
      parts: { interestingEvent: null },
    });
  });

  it("audits all successful stories together and permits objectively compatible subjective differences", async () => {
    const state = setup([1, 2]);
    const firstAnchor = addStoryAnchor(state, 1);
    const secondAnchor = addStoryAnchor(state, 2);
    const stories = new Map([
      [1, { text: "我觉得风有些冷。", claim: { startTick: firstAnchor.startTick, endTick: firstAnchor.endTick, location: firstAnchor.location, participants: [], anchorIds: [firstAnchor.id] } }],
      [2, { text: "我觉得今天的风很舒服。", claim: { startTick: secondAnchor.startTick, endTick: secondAnchor.endTick, location: secondAnchor.location, participants: [], anchorIds: [secondAnchor.id] } }],
    ]);
    const complete = vi.fn(async (request: { user: string }) => {
      if (!request.user.includes("阶段：")) {
        const meta = envelope(request);
        return responseFor(request, stories.get(meta.charaNum));
      }
      expect(request.user).toContain("我觉得风有些冷");
      expect(request.user).toContain("我觉得今天的风很舒服");
      const meta = envelope(request);
      return JSON.stringify({ schemaVersion: 1, dayIndex: meta.dayIndex, contextHash: meta.contextHash,
        decisions: [{ charaNum: 1, action: "accept" }, { charaNum: 2, action: "accept" }] });
    });
    configureAgentNightProviderForTests({ complete });

    await runMultiAgentNightCycle(state, SETTINGS);

    expect(complete).toHaveBeenCalledTimes(3);
    expect(state.agentRuntime!.cognitions[1]!.reflections[0]!.auditStatus).toBe("accepted");
    expect(state.agentRuntime!.cognitions[2]!.reflections[0]!.auditStatus).toBe("accepted");
  });

  it("deterministically deletes a story whose claimed participant was never co-located", async () => {
    const state = setup([1, 2]);
    const anchor = addStoryAnchor(state, 1);
    state.charas[2]!.location = "人間之里:広場";
    const impossible = {
      text: "和魔理沙一起散步。",
      claim: { startTick: anchor.startTick, endTick: anchor.endTick, location: anchor.location, participants: [2], anchorIds: [anchor.id] },
    };
    const complete = vi.fn(async (request: { user: string }) => responseFor(request, envelope(request).charaNum === 1 ? impossible : null));
    configureAgentNightProviderForTests({ complete });

    await runMultiAgentNightCycle(state, SETTINGS);

    expect(complete).toHaveBeenCalledTimes(2); // two individual calls; no audit survives
    expect(state.agentRuntime!.cognitions[1]!.reflections[0]).toMatchObject({
      auditStatus: "story-dropped",
      parts: { interestingEvent: null },
    });
  });

  it("drops all free stories when the first audit is invalid but still commits attitude and tendency", async () => {
    const state = setup();
    const anchor = addStoryAnchor(state, 1);
    const story = {
      text: "有锚点的故事。",
      claim: { startTick: anchor.startTick, endTick: anchor.endTick, location: anchor.location, participants: [], anchorIds: [anchor.id] },
    };
    configureAgentNightProviderForTests({
      complete: async (request: { user: string }) => request.user.includes("阶段：") ? "not-json" : responseFor(request, story),
    });

    await runMultiAgentNightCycle(state, SETTINGS);

    const reflection = state.agentRuntime!.cognitions[1]!.reflections[0]!;
    expect(reflection.auditStatus).toBe("audit-failed");
    expect(reflection.parts?.interestingEvent).toBeNull();
    expect(reflection.parts?.attitudeToPlayer).toContain("主人公");
  });

  it("isolates an individual provider failure and publishes successful cognition as one completed batch", async () => {
    const state = setup([1, 2]);
    configureAgentNightProviderForTests({
      complete: async (request: { user: string }) => envelope(request).charaNum === 2 ? "bad-json" : responseFor(request),
    });

    await runMultiAgentNightCycle(state, SETTINGS);

    expect(state.agentRuntime!.cognitions[1]!.reflections).toHaveLength(1);
    expect(state.agentRuntime!.cognitions[2]).toBeUndefined();
    expect(state.agentRuntime!.acceptedDecisions).toHaveLength(1);
  });

  it("does not expose partial cognition while individual providers are still pending", async () => {
    const state = setup([1, 2]);
    const pending: Array<{ request: { user: string }; resolve(value: string): void }> = [];
    configureAgentNightProviderForTests({
      complete: (request: { user: string }) => new Promise<string>((resolve) => pending.push({ request, resolve })),
    });
    const running = runMultiAgentNightCycle(state, SETTINGS);
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    expect(state.agentRuntime!.cognitions).toEqual({});
    for (const item of pending) item.resolve(responseFor(item.request));
    await running;
    expect(Object.keys(state.agentRuntime!.cognitions).map(Number).sort()).toEqual([1, 2]);
  });

  it("propagates cancellation and leaves cognition unchanged", async () => {
    const state = setup();
    let providerSignal: AbortSignal | undefined;
    configureAgentNightProviderForTests({
      complete: (_request, signal) => {
        providerSignal = signal;
        return new Promise<string>((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
      },
    });
    const controller = new AbortController();
    const running = runMultiAgentNightCycle(state, SETTINGS, { signal: controller.signal });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    controller.abort();
    await running;
    expect(providerSignal?.aborted).toBe(true);
    expect(state.agentRuntime!.cognitions).toEqual({});
  });

  it("discards the whole batch when cognition used by the prompt changes while pending", async () => {
    const state = setup();
    let request!: { user: string };
    let finish!: (value: string) => void;
    configureAgentNightProviderForTests({
      complete: (nextRequest: { user: string }) => new Promise<string>((resolve) => {
        request = nextRequest;
        finish = resolve;
      }),
    });
    const running = runMultiAgentNightCycle(state, SETTINGS);
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    ensureCognitiveState(state.agentRuntime!, 1).reflections.push({
      id: "concurrent",
      createdDay: 0,
      createdTick: state.time.tickValue,
      text: "并发写入的旧式反思",
    });
    finish(responseFor(request));
    await running;
    expect(state.agentRuntime!.cognitions[1]!.reflections.map((entry) => entry.id)).toEqual(["concurrent"]);
    expect(state.agentRuntime!.cognitions[1]!.diaries).toEqual([]);
    expect(state.agentRuntime!.acceptedDecisions).toEqual([]);
  });

  it("records every eligible NPC but calls at most the configured active 20", async () => {
    const state = buildInitialState(1);
    const ids = Object.keys(state.charas).map(Number).filter((id) => id > 0).slice(0, 22);
    state.agentRuntime!.settings.masterEnabled = true;
    state.agentRuntime!.settings.maxActiveAgents = 20;
    state.agentRuntime!.activeRoster = ids;
    state.agentRuntime!.previousRoster = ids;
    ensureCurrentAgentLedgerDay(state);
    const complete = vi.fn(async (request: { user: string }) => responseFor(request));
    configureAgentNightProviderForTests({ complete });

    await runMultiAgentNightCycle(state, SETTINGS);

    expect(Object.keys(state.agentRuntime!.dailyLedger.days[0]!.characters).length).toBeGreaterThanOrEqual(ids.length);
    expect(complete).toHaveBeenCalledTimes(20);
    expect(Object.keys(state.agentRuntime!.cognitions)).toHaveLength(20);
  });

  it("hard-caps a caller-supplied night concurrency above four", async () => {
    const seed = buildInitialState(1);
    const ids = Object.keys(seed.charas).map(Number).filter((id) => id > 0).slice(0, 5);
    const state = setup(ids);
    let active = 0;
    let peak = 0;
    const pending: Array<{ request: { user: string }; resolve: (value: string) => void }> = [];
    configureAgentNightProviderForTests({
      complete: (request: { user: string }) => new Promise<string>((resolve) => {
        active += 1;
        peak = Math.max(peak, active);
        pending.push({
          request,
          resolve: (value) => {
            active -= 1;
            resolve(value);
          },
        });
      }),
    });

    const running = runMultiAgentNightCycle(state, SETTINGS, { maxConcurrency: 99 });
    await vi.waitFor(() => expect(pending).toHaveLength(4));
    expect(peak).toBe(4);
    for (const item of pending.splice(0)) item.resolve(responseFor(item.request));
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    pending[0]!.resolve(responseFor(pending[0]!.request));
    await running;

    expect(peak).toBe(4);
  });

  it("does not force a diary on command days or after an old cadence interval", async () => {
    const state = setup();
    const runtime = state.agentRuntime!;
    const cognition = ensureCognitiveState(runtime, 1);

    cognition.diaries.push({ id: "d0", dayIndex: 0, tick: 0, text: "d0", sourceObservationIds: [], trigger: "cadence" });

    runtime.engagements[1] = {
      score: 4,
      lastDecayTick: 0,
      signals: [{ tick: 14400, dayIndex: 10, kind: "command", points: 4, label: "command", charaNum: 1 }],
    };
    state.time.dayIndex = 10; state.time.tickValue = 14400;
    configureAgentNightProviderForTests({ complete: async request => responseFor(request) });
    await runMultiAgentNightCycle(state, SETTINGS);
    expect(state.agentRuntime!.cognitions[1]!.diaries).toHaveLength(1);
    expect(state.agentRuntime!.cognitions[1]!.reflections).toHaveLength(1);
  });

  it("emits night cycle progress: preparing → auditing → committing → complete with per-chara phases", async () => {
    const state = setup([1, 2]);
    configureAgentNightProviderForTests({
      // chara 2 returns garbage JSON → prepareDraft yields no draft ("failed").
      complete: async (request: { user: string }) => envelope(request).charaNum === 2 ? "bad-json" : responseFor(request),
    });
    const progress: import("./agent-night.js").NightCycleProgress[] = [];
    await runMultiAgentNightCycle(state, SETTINGS, { onProgress: (p) => progress.push(p) });

    const phases = progress.map((p) => p.phase);
    expect(phases[0]).toBe("preparing");
    expect(phases).toContain("auditing");
    expect(phases).toContain("committing");
    expect(phases[phases.length - 1]).toBe("complete");

    const last = progress[progress.length - 1]!;
    const entry1 = last.entries.find((e) => e.charaNum === 1);
    const entry2 = last.entries.find((e) => e.charaNum === 2);
    expect(entry1?.phase).toBe("settled");
    expect(entry2?.phase).toBe("failed");
    expect(entry1?.name).toBe(state.charas[1]!.callName);
    expect(entry2?.name).toBe(state.charas[2]!.callName);
    // Per-chara granularity: at least one emit happened while chara 1 was
    // still "reflecting" (before its prepareDraft call settled).
    expect(
      progress.some((p) => p.entries.some((e) => e.charaNum === 1 && e.phase === "reflecting")),
    ).toBe(true);
  });

  it("retries a character once after a provider failure", async () => {
    const state = setup([1]);
    let calls = 0;
    configureAgentNightProviderForTests({
      complete: async (request: { user: string }) => {
        calls += 1;
        // First attempt is garbage; the retry is a valid response.
        return calls === 1 ? "bad-json" : responseFor(request);
      },
    });

    await runMultiAgentNightCycle(state, SETTINGS);

    expect(calls).toBe(2);
    expect(state.agentRuntime!.cognitions[1]!.reflections).toHaveLength(1);
    expect(state.agentRuntime!.cognitions[1]!.diaries).toEqual([]);
  });

  it("retries a character once when the response fails validation", async () => {
    const state = setup([1]);
    let calls = 0;
    configureAgentNightProviderForTests({
      complete: async (request: { user: string }) => {
        calls += 1;
        if (calls > 1) return responseFor(request);
        // Well-formed JSON, but diaryText is too short to pass the validator.
        const body = JSON.parse(responseFor(request)) as Record<string, unknown>;
        body.diaryText = "太短。";
        return JSON.stringify(body);
      },
    });

    await runMultiAgentNightCycle(state, SETTINGS);

    expect(calls).toBe(2);
    expect(state.agentRuntime!.cognitions[1]!.reflections).toHaveLength(1);
  });

  it("gives up after the second attempt and never loops", async () => {
    const state = setup([1]);
    let calls = 0;
    configureAgentNightProviderForTests({
      complete: async () => { calls += 1; return "bad-json"; },
    });

    await runMultiAgentNightCycle(state, SETTINGS);

    // Exactly two attempts per character, then the night moves on.
    expect(calls).toBe(2);
    expect(state.agentRuntime!.cognitions[1]).toBeUndefined();
  });

  it("does not write a diary entry when the response omits diaryText", async () => {
    const state = setup([1]);
    configureAgentNightProviderForTests({
      complete: async (request: { user: string }) => {
        const body = JSON.parse(responseFor(request)) as Record<string, unknown>;
        // Legacy V2 responses may omit the field entirely.
        delete body.diaryText;
        return JSON.stringify(body);
      },
    });

    await runMultiAgentNightCycle(state, SETTINGS);

    const cognition = state.agentRuntime!.cognitions[1]!;
    // The reflection still lands, but the structured reflection text must
    // never be smuggled in as the diary.
    expect(cognition.reflections).toHaveLength(1);
    expect(cognition.diaries).toEqual([]);
  });

  it("emits no progress on the early-return path (AI disabled)", async () => {
    const state = setup();
    const progress: import("./agent-night.js").NightCycleProgress[] = [];
    await runMultiAgentNightCycle(state, { ...SETTINGS, enabled: false }, { onProgress: (p) => progress.push(p) });
    expect(progress).toEqual([]);
  });
});
