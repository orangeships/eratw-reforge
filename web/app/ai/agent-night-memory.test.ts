import { afterEach, describe, expect, it, vi } from "vitest";
import { buildInitialState } from "../state/game-state-store.js";
import { DEFAULT_AI_SETTINGS } from "./store.js";
import { configureAgentNightProviderForTests, runMultiAgentNightCycle } from "./agent-night.js";
import { archivedCharacterBlocks, pendingArchivedDialogues, prepareMemoryRecords } from "./memory-archive.js";
import { createMemoryArchive } from "../../../modernization/runtime/agent/memory-archive.js";
import * as storage from "../ipc/memory-archive-storage.js";

afterEach(() => { configureAgentNightProviderForTests(null); vi.restoreAllMocks(); });
const settings = { ...DEFAULT_AI_SETTINGS, enabled: true, baseUrl: "http://example.test/v1", model: "fixture" };
function response(request: { user: string }): string {
  return JSON.stringify({ schemaVersion: 2,
    charaNum: Number(request.user.match(/"charaNum"\s*:\s*(\d+)/)?.[1]),
    dayIndex: Number(request.user.match(/"dayIndex"\s*:\s*(\d+)/)?.[1]),
    contextHash: request.user.match(/"contextHash"\s*:\s*"([^"]+)"/)?.[1],
    attitudeToPlayer: { text: "我记得我们认真谈过这件事。" }, interestingEvent: null,
    nextTendency: { text: "明天继续考虑我们的约定。" },
  });
}
function world() {
  const state = buildInitialState(47);
  state.agentRuntime!.settings.masterEnabled = true;
  state.agentRuntime!.activeRoster = [1];
  state.agentRuntime!.memoryArchive = { ...createMemoryArchive(), legacyImported: true };
  return state;
}

describe("Night persistent reflection source", () => {
  it("reads complete originals and leaves unprocessed exchanges for the next reflection", async () => {
    const state = world(), runtime = state.agentRuntime!;
    runtime.memoryArchive = await prepareMemoryRecords(runtime, Array.from({ length: 20 }, (_, i) => ({
      kind: "ai-dialogue" as const, charaNum: 1, sourceId: `night-read:${i}`, sessionId: `night-read:${i}`,
      dayIndex: state.time.dayIndex, tick: state.time.tickValue, location: state.master.location,
      lines: [{ speaker: "player" as const, text: `第${i}次交谈` }, { speaker: "character" as const, text: "完整".repeat(800) + `完整尾部${i}。` }],
    })));
    const prompts: string[] = [];
    configureAgentNightProviderForTests({ complete: vi.fn(async request => { prompts.push(request.user); return response(request); }) });
    await runMultiAgentNightCycle(state, settings);
    expect(prompts[0]).toContain("完整尾部0。");
    expect(prompts[0]).not.toContain("完整尾部19。");
    expect(pendingArchivedDialogues(state.agentRuntime!, 1, state.time.dayIndex)).toHaveLength(8);
    const first = archivedCharacterBlocks(state.agentRuntime, 1).filter(b => b.record.kind === "nightly-reflection");
    expect(first).toHaveLength(1);
    expect(first[0]!.record.details).toMatchObject({ evidence: { pendingEpisodes: expect.arrayContaining([expect.objectContaining({ id: "night-read:0" })]) }, mindBefore: expect.any(Object), mindAfter: expect.any(Object) });
    await runMultiAgentNightCycle(state, settings);
    expect(prompts[1]).toContain("完整尾部19。");
    expect(pendingArchivedDialogues(state.agentRuntime!, 1, state.time.dayIndex)).toHaveLength(0);
    expect(archivedCharacterBlocks(state.agentRuntime, 1).filter(b => b.record.kind === "ai-dialogue")).toHaveLength(20);
    expect(archivedCharacterBlocks(state.agentRuntime, 2)).toHaveLength(0);
  });

  it("does not commit a reflection or consume sources when archive storage fails", async () => {
    const state = world();
    const before = structuredClone(state.agentRuntime);
    configureAgentNightProviderForTests({ complete: vi.fn(async request => response(request)) });
    vi.spyOn(storage, "persistMemoryBlock").mockRejectedValueOnce(new Error("storage unavailable"));
    await expect(runMultiAgentNightCycle(state, settings)).rejects.toThrow("storage unavailable");
    expect(state.agentRuntime).toEqual(before);
  });

  it("retains every completed night after the twelve-entry reflection cache rolls over", async () => {
    const state = world();
    configureAgentNightProviderForTests({ complete: vi.fn(async request => response(request)) });
    for (let day = 0; day < 16; day++) {
      state.time.dayIndex = day;
      state.time.tickValue = day * 1440 + 420;
      await runMultiAgentNightCycle(state, settings);
    }
    expect(state.agentRuntime!.cognitions[1]!.reflections).toHaveLength(12);
    const full = archivedCharacterBlocks(state.agentRuntime, 1).filter(block => block.record.kind === "nightly-reflection");
    expect(full).toHaveLength(16);
    expect(full[0]!.record.dayIndex).toBe(0);
    expect(full[15]!.record.dayIndex).toBe(15);
  });
});
