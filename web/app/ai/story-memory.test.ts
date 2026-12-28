import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgentRuntimeState } from "../../../modernization/runtime/agent/init.js";
import type { AgentMemoryRecordV1 } from "../../../modernization/runtime/agent/memory-archive.js";
import { emptyCharaSlotState, type GameState } from "../../../modernization/runtime/state/game-state.js";
import { compileNarrativeArcEvolutionRequest, compileNarrativeSnapshot, createFreeStoryArcFixture,
  recordStoryInteraction, type NarrativeContextV1 } from "../../../modernization/runtime/story/index.js";
import { tableRecap } from "../../../modernization/runtime/story/table-turn.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock.js";
import * as storage from "../ipc/memory-archive-storage.js";
import * as archive from "./memory-archive.js";
import { DEFAULT_AI_SETTINGS } from "./store.js";
import { storyReferences, warmStoryMemory } from "./story-memory.js";
import { buildNarrativeArcEvolutionCompletion, buildNarrativeOpeningCompletion, buildNarrativeSituationsCompletion,
  buildStoryGraphCompletion, requestNarrativeContinuation } from "./story-runtime.js";
import type { AiCompletionRequest } from "./types.js";

const location = "神社:境内";
const record = (sourceId: string, text: string, charaNum = 1, tick = 600): AgentMemoryRecordV1 => ({
  kind: "ai-dialogue", sourceId, sessionId: sourceId, charaNum, dayIndex: 0, tick, location,
  lines: [{ speaker: "character", text }],
});

async function fixture(...records: AgentMemoryRecordV1[]) {
  const slot = (charaNum: number) => ({ charaNum, callName: "角色" + charaNum, location, state: emptyCharaSlotState() });
  const runtime = createAgentRuntimeState();
  runtime.settings.masterEnabled = true;
  runtime.memoryArchive = await archive.prepareMemoryRecords(runtime, records);
  const state: GameState = {
    time: { tickValue: 2040, dayIndex: 1, hourOfDay: 10 },
    master: slot(0), charas: { 1: slot(1), 2: slot(2) }, flagStore: {}, money: 0, eventLog: [],
    agentRuntime: runtime, readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
  const arc = createFreeStoryArcFixture(state, [0, 1, 2])!;
  state.storyArcs = [arc];
  const snapshot = () => ({ ...compileNarrativeSnapshot(state), storyArcId: arc.id });
  return { state, runtime, arc, snapshot };
}

beforeEach(() => {
  archive.clearMemoryArchiveCache();
  vi.spyOn(storage, "persistMemoryBlock").mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  archive.clearMemoryArchiveCache();
});

describe("director recall", () => {
  it("uses the addressed player's actual action in continuation, honoring time and the snapshot's own branch", async () => {
    const { runtime, arc, snapshot } = await fixture(record("old", "银色纸鸢藏在柜子里。"),
      record("future", "银色纸鸢，明天。", 1, 2041), record("other", "银色纸鸢，另一人的秘密。", 2));
    const context: NarrativeContextV1 = snapshot();
    const continuation = { programId: "current", arcId: arc.id, roundIndex: 1, recentRounds: [],
      playerInteraction: { id: "actual", targetId: 1, commandNo: 0, tick: 2040, roundIndex: 1, summary: "玩家另作回应：把银色纸鸢翻过来。" } };
    const focused = { ...context, snapshot: { ...context.snapshot, storyContinuation: continuation } };
    // A different save may already have warmed the same actor's newer index.
    await archive.prepareMemoryRecords(runtime, [record("other-branch", "银色纸鸢，另一条存档。")]);
    const complete = vi.fn(async (_request: AiCompletionRequest): Promise<string> => { throw new Error("captured"); });
    await expect(requestNarrativeContinuation(focused, DEFAULT_AI_SETTINGS, new AbortController().signal,
      "下一轮", [0, 1, 2], [location], { complete })).rejects.toThrow("captured");
    const sent = JSON.parse(complete.mock.calls[0]![0].user).runtime;
    const actor = (id: number) => sent.cast.characters.find((entry: { id: number }) => entry.id === id);
    expect(actor(1).pastMemories).toEqual([expect.objectContaining({ sourceId: "old" })]);
    expect(actor(1).pastMemoryScope).toContain("仅此角色");
    expect(actor(2).pastMemories).toBeUndefined();
    expect(JSON.stringify(sent.evidence)).not.toContain("柜子");
    expect(sent.worldLore).toBeUndefined();
  });

  it("uses selected participants for personal history and keeps public reference material separate from evidence", async () => {
    const { snapshot } = await fixture(record("first", "赛钱箱底下垫了一块石头。"), record("second", "赛钱箱旁的私话。", 2));
    const context = snapshot();
    const situation = { id: "key", premise: "赛钱箱", characters: [{ characterId: 1, wants: "把箱子摆正" }],
      tension: "地面不平", meetingPoint: "路过", participantIds: [0, 1], locationIds: [location] };
    for (const input of [buildNarrativeOpeningCompletion(context, situation, DEFAULT_AI_SETTINGS),
      buildStoryGraphCompletion(context, situation, DEFAULT_AI_SETTINGS, "扶稳箱子")]) {
      const sent = JSON.parse(input.user).runtime;
      expect(sent.worldLore).toContainEqual(expect.objectContaining({ id: "shrine" }));
      expect(sent.cast.characters.find((c: { id: number }) => c.id === 1).pastMemories[0].sourceId).toBe("first");
      expect(input.user).not.toContain("旁的私话");
      expect(JSON.stringify(sent.evidence)).not.toContain("赛钱箱");
      expect(input.system).toContain("不能覆盖当前状态");
    }
  });

  it("uses only published tabletop narration as a scene cue, never as a committed effect or a new die", async () => {
    const { state, arc, snapshot } = await fixture(record("old", "琉璃鱼灯曾经被风吹灭。"),
      record("private", "琉璃鱼灯背后的暗号。", 2));
    const context = snapshot();
    const narration = tableRecap([{ action: "隔窗向里望", die: "普通", scene: "琉璃鱼灯在窗纸上晃了一晃。" }], "scene")!;
    const focused = { ...context, snapshot: { ...context.snapshot, storyContinuation: {
      programId: "current", arcId: arc.id, roundIndex: 1,
      playerInteraction: { id: "action", targetId: 1, commandNo: 0, tick: 2040, roundIndex: 1, summary: "玩家另作回应：隔窗向里望" },
      recentRounds: [{ index: 1, outcomeId: "open-reply", summary: "玩家另作回应：隔窗向里望", resolvedAtTick: 2040, nodeIds: [], narration }],
    } } };
    const request = compileNarrativeArcEvolutionRequest(state, { arc, trigger: "clock-boundary" })!;
    const complete = vi.fn(async (_request: AiCompletionRequest): Promise<string> => { throw new Error("captured"); });
    await expect(requestNarrativeContinuation(focused, DEFAULT_AI_SETTINGS, new AbortController().signal,
      "下一轮", [0, 1, 2], [location], { complete })).rejects.toThrow("captured");
    for (const input of [complete.mock.calls[0]![0], buildNarrativeArcEvolutionCompletion(focused, request, DEFAULT_AI_SETTINGS)]) {
      const { runtime } = JSON.parse(input.user);
      expect(runtime.continuity.currentProgram.recentRounds[0].narration).toEqual(narration);
      const cast = runtime.cast?.characters ?? runtime.characters;
      expect(cast.find((c: { id: number }) => c.id === 1).pastMemories[0].sourceId).toBe("old");
      expect(input.user).not.toContain("背后的暗号");
      expect(runtime.evidence?.recentExperiences ?? runtime.arc.acceptedFactIds).toEqual([]);
      expect(input.system).toContain("不再掷骰");
      expect(input.system).toContain("都不能证明已经移动、获物、改变关系");
    }
  });

  it("uses unresolved issues and played scenes without seeding from other plots, dropped issues or future beats", async () => {
    const { state, arc, snapshot } = await fixture(record("issue", "风铃响了。"), record("scene", "乌木梳的齿断了一根。"),
      record("discarded", "琥珀指环还在。"), record("unplayed", "翡翠扇子落在门外。"), record("elsewhere", "红玛瑙不见了。"));
    const m = arc.maintenance!;
    m.interaction = { version: 1, revision: 1, pending: false, evidenceIds: [], evaluatedEvidenceIds: [], signals: [], issues: [
      { id: "a", description: "风铃", status: "changed", evidenceIds: [] },
      { id: "b", description: "琥珀指环", status: "settled", evidenceIds: [] },
    ] };
    m.recentScenes.push({ programId: "played", outcomeId: "seen", atTick: 1900, summary: "乌木梳" });
    m.plannedBeats.push({ atTick: 2200, kind: "翡翠扇子" });
    state.storyArcs!.push({ ...structuredClone(arc), id: "other", unresolvedThreads: ["红玛瑙"] });
    const context = snapshot();
    const request = compileNarrativeArcEvolutionRequest(state, { arc, trigger: "clock-boundary" })!;
    const candidate = JSON.parse(buildNarrativeSituationsCompletion(context, DEFAULT_AI_SETTINGS, "free").user);
    const evolution = JSON.parse(buildNarrativeArcEvolutionCompletion(context, request, DEFAULT_AI_SETTINGS).user);
    for (const cast of [candidate.runtime.cast.characters, evolution.runtime.characters]) {
      const memories = cast.find((c: { id: number }) => c.id === 1).pastMemories;
      expect(memories.map((m: { sourceId: string }) => m.sourceId)).toEqual(["issue", "scene"]);
    }
  });

  it("keeps private dialogue cues and already represented sessions out of other actors' recall", async () => {
    const { state, arc, snapshot } = await fixture(record("old", "文文新闻的印刷时间变了。"),
      record("just-spoken", "文文新闻", 1, 2040), record("private", "文文新闻旁边写着密语。", 2));
    expect(recordStoryInteraction(state, { id: "selected", sessionId: "just-spoken", speakerId: 1, commandNo: 300,
      grants: [{ arcId: arc.id, revision: 0 }], choice: true, playerText: "文文新闻", lines: [{ text: "这期吗？" }] })).toBe(true);
    const request = compileNarrativeArcEvolutionRequest(state, { arc, trigger: "clock-boundary" })!;
    const { runtime } = JSON.parse(buildNarrativeArcEvolutionCompletion(snapshot(), request, DEFAULT_AI_SETTINGS).user);
    expect(runtime.characters.find((c: { id: number }) => c.id === 1).pastMemories).toEqual([expect.objectContaining({ sourceId: "old" })]);
    expect(runtime.characters.find((c: { id: number }) => c.id === 2).pastMemories).toBeUndefined();
    expect(runtime.worldLore).toBeUndefined();
  });

  it("bounds all optional local encoding together and retains ordinary retrieval when it stalls", async () => {
    const { arc, snapshot } = await fixture(record("old", "琉璃鱼灯"));
    arc.unresolvedThreads = ["琉璃鱼灯"];
    const context = snapshot();
    vi.useFakeTimers();
    vi.spyOn(archive, "getLocalMemoryEncoder").mockReturnValue({ modelId: "test", encode: async () => null });
    const warming = vi.spyOn(archive, "warmCharacterMemoryVectors").mockImplementation(() => new Promise(() => {}));
    const pending = warmStoryMemory(context, {}, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(80);
    await pending;
    expect(warming).toHaveBeenCalledOnce();
    expect(storyReferences(context, {}).forCharacter(context.snapshot.characters.find(c => c.id === 1)!).pastMemories?.[0].sourceId).toBe("old");
  });

  it("does not send a request after a story loses its owner during optional prewarming", async () => {
    const { arc, snapshot } = await fixture(record("old", "琉璃鱼灯"));
    arc.unresolvedThreads = ["琉璃鱼灯"];
    const signal = new AbortController().signal;
    vi.spyOn(archive, "getLocalMemoryEncoder").mockReturnValue({ modelId: "test", encode: async () => null });
    vi.spyOn(archive, "warmCharacterMemoryVectors").mockResolvedValue(undefined);
    const complete = vi.fn(async () => "unused");
    await expect(requestNarrativeContinuation(snapshot(), DEFAULT_AI_SETTINGS, signal, "下一轮",
      [0, 1], [location], { complete }, () => false)).rejects.toMatchObject({ name: "AbortError" });
    expect(complete).not.toHaveBeenCalled();
  });
});
