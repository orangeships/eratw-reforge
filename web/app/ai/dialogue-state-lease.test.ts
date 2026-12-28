import { describe, expect, it } from "vitest";
import { buildInitialState } from "../state/game-state-store.js";
import { cloneGameState } from "../../../modernization/runtime/state/game-state.js";
import { ensureCognitiveState } from "../../../modernization/runtime/agent/index.js";
import { createMemoryArchive } from "../../../modernization/runtime/agent/memory-archive.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { createNarrativeDialogueLease } from "./dialogue-state-lease.js";

describe("narrative deferred command private-state merge", () => {
  it("keeps newer private memories and archive roots without losing projected observations or the command settlement", () => {
    const base = buildInitialState(100);
    const before = ensureCognitiveState(base.agentRuntime!, 2);
    before.daytimeSync = { version: 1, pendingObservationIds: ["old"], consumedObservationIds: [], revision: 1, lastProjectedTick: 0 };
    const lease = createNarrativeDialogueLease(base, 1);
    const projected = cloneGameState(base);
    projected.time.tickValue += 10;
    projected.agentRuntime!.cognitions[2]!.daytimeSync = { ...before.daytimeSync, pendingObservationIds: ["old", "new-command"], revision: 2, lastProjectedTick: projected.time.tickValue };
    ensureCognitiveState(projected.agentRuntime!, 2).observations.push({ id: "new-command", tick: projected.time.tickValue,
      dayIndex: 0, kind: "command", text: "观察到玩家交流。", participants: [0, 1], location: base.master.location,
      witnessCharaNums: [2], factTags: [], sourceEventIds: ["command"], baseImportance: 2 });
    projected.agentRuntime!.memoryArchive = { ...createMemoryArchive(), heads: { 1: "a".repeat(32) }, legacyImported: true };
    const live = cloneGameState(base);
    live.agentRuntime!.cognitions[2]!.daytimeSync = { ...before.daytimeSync, pendingObservationIds: [], consumedObservationIds: ["old"], revision: 2, lastReactionTick: base.time.tickValue };
    ensureCognitiveState(live.agentRuntime!, 2).memories.push({ id: "private-new", createdDay: 0, createdTick: base.time.tickValue,
      sourceObservationIds: [], text: "新的私有理解", importance: 1 });
    live.agentRuntime!.memoryArchive = { ...createMemoryArchive(), heads: { 2: "b".repeat(32) }, legacyImported: true };
    expect(lease.accepts(live)).toBe(true);
    const merged = lease.merge(projected, live)!;
    expect(merged.time.tickValue).toBe(projected.time.tickValue);
    expect(merged.agentRuntime!.cognitions[2]!.observations.map(o => o.id)).toContain("new-command");
    expect(merged.agentRuntime!.cognitions[2]!.memories.map(m => m.id)).toContain("private-new");
    expect(merged.agentRuntime!.cognitions[2]!.daytimeSync).toMatchObject({ pendingObservationIds: ["new-command"], consumedObservationIds: ["old"], revision: 3 });
    expect(merged.agentRuntime!.memoryArchive!.heads).toEqual({ 1: "a".repeat(32), 2: "b".repeat(32) });
    expect(before.memories).toEqual([]);
  });
  it("rejects canonical state, speaker history and another actor's facts or schedules changing", () => {
    const base = buildInitialState(100);
    ensureCognitiveState(base.agentRuntime!, 1); ensureCognitiveState(base.agentRuntime!, 2);
    const lease = createNarrativeDialogueLease(base, 1);
    const relation = cloneGameState(base); relation.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 100;
    expect(lease.accepts(relation)).toBe(false);
    const clock = cloneGameState(base); clock.time.tickValue++;
    expect(lease.merge(base, clock)).toBeNull();
    const speaker = cloneGameState(base); speaker.agentRuntime!.cognitions[1]!.lastUpdatedTick++;
    expect(lease.accepts(speaker)).toBe(false);
    const facts = cloneGameState(base);
    facts.agentRuntime!.cognitions[2]!.observations.push({ id: "other-fact", tick: 0, dayIndex: 0, kind: "command", text: "新事实",
      participants: [2], location: "0", witnessCharaNums: [2], factTags: [], sourceEventIds: [], baseImportance: 1 });
    expect(lease.accepts(facts)).toBe(false);
  });
});
