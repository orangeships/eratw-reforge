// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import { useAiStore } from "./store.js";
import { configureAiProviderForTests, resetAiKojoRuntimeForTests } from "./kojo-runtime.js";
import { configureStoryProviderForTests } from "./story-runtime.js";
import { awaitMemoryCommits } from "./memory-archive.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { createFreeStoryArcFixture } from "../../../modernization/runtime/story/fixtures-v2.js";
import { compileRuntimeCapabilityOptions, compileNarrativeSnapshot } from "../../../modernization/runtime/story/snapshot.js";
import { compileStoryGraphProposalV2 } from "../../../modernization/runtime/story/compiler.js";
import { advanceStoryProgram } from "../../../modernization/runtime/story/executor.js";
import { configureIntent } from "../../../modernization/runtime/intent/apply-intent.js";
import type { DialogueRouter } from "../../../modernization/runtime/kojo/types.js";

function enterDispute() {
  const s = buildInitialState(46500);
  s.time = { tickValue: 46680, dayIndex: 32, hourOfDay: 10, season: 2, date: 2 };
  s.master.location = "神社:倉庫"; s.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
  s.agentRuntime!.settings.masterEnabled = true; s.agentRuntime!.activeRoster = [10, 71];
  for (const id of [10, 71]) { s.charas[id]!.location = s.master.location; s.charas[id]!.state.CFLAG[CFLAG_ID.睡眠] = 0; }
  const arc = createFreeStoryArcFixture(s, [0, 10, 71])!;
  arc.title = "草席下的领地之争";
  arc.background = { version: 1, source: "generated", text: "针妙丸想保住草席下的据点，萃香想腾出睡觉的地方。", createdAtTick: 46500 };
  s.storyArcs = [arc]; s.narrativeEvents = [];
  const caps = compileRuntimeCapabilityOptions(s, [0, 10, 71]);
  const context = compileNarrativeSnapshot(s, caps, [0, 10, 71]);
  const compiled = compileStoryGraphProposalV2({ version: 2, proposalId: "original-dispute", title: arc.title,
    contextHash: context.snapshot.contextHash, participantIds: [0, 10, 71], locationIds: [s.master.location], factIds: [], startNodeId: "complain",
    nodes: [{ id: "complain", kind: "dialogue-hook", actorId: 71, objective: "请玩家阻止萃香挪动草席", nextNodeId: "old-time" },
      { id: "old-time", kind: "capability", capabilityId: "time:5", nextNodeId: "old-end" },
      { id: "old-end", kind: "end", outcomeId: "old-result", summary: "原来的冲突解决方式" }] }, context,
    { createdAtTick: s.time.tickValue, arcId: arc.id });
  expect(compiled.accepted, compiled.diagnostics.join()).toBe(true);
  if (!compiled.accepted) throw Error("fixture failed");
  s.storyProgram = compiled.program;
  useGameStateStore.setState({ state: advanceStoryProgram(s).state, dialogueQueue: [] });
  return arc.id;
}

describe("real L1 publication into evolving L3", () => {
  beforeEach(() => {
    useGameStateStore.getState().reset(); resetAiKojoRuntimeForTests();
    useAiStore.getState().updateSettings({ enabled: true, narrativeEnabled: true, kojoEnabled: false, fullAiKojoEnabled: false,
      relationshipChangesEnabled: false, dialogueActionsEnabled: false, apiKey: "test", baseUrl: "http://mock.invalid/v1", model: "mock", timeoutMs: 1000 });
    configureIntent({ dialogueRouter: { collect: () => [], resolveEventKojo: () => [], collectDetailed: () => ({ status: "not-authored", lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] }) } as unknown as DialogueRouter });
  });
  afterEach(async () => { await awaitMemoryCommits(); useGameStateStore.getState().reset(); resetAiKojoRuntimeForTests(); configureStoryProviderForTests(null); });

  it("captures the other actor first and reassesses only after the player finishes reading", async () => {
    const arcId = enterDispute();
    const before = useGameStateStore.getState().state!;
    const l1 = vi.fn(async (request: { user: string }) => {
      const input = JSON.parse(request.user.slice(request.user.indexOf("{")));
      const grant = input.runtime.story_interactions.find((a: { arcId: string }) => a.arcId === arcId);
      expect(input.runtime.narrative_hook).toBeUndefined(); // current hook belongs to 71
      return JSON.stringify({ lines: [{ text: "那角落让她留着也没什么，你替我找个清静地方就行。" }],
        storyProgress: [{ arcId, revision: grant.revision, kind: "proposal", summary: "萃香提出保留据点、另找安静处的新办法", lineIds: ["reply:0"] }] });
    });
    configureAiProviderForTests({ complete: l1 });
    const l3 = vi.fn(async (request: { user: string; system: string }) => {
      const input = JSON.parse(request.user);
      if (!request.system.includes("BACKGROUND_ARC_EVOLUTION")) throw Error("unexpected authoring request");
      const r = input.request;
      expect(r.interaction.evidence[0].payload.lines[0].text).toBe("不要吵了，让她留着据点，你另外找个地方休息，可以吗？");
      return JSON.stringify({ version: 1, proposalId: "settle-without-fabricating-actions", arcId, baseArcHash: r.baseArcHash,
        outcome: "conclude", capabilityIds: [], summary: "萃香提出放弃争抢，这个小冲突可以不再由玩家追究。",
        interactionUpdate: { revision: r.interaction.revision, evidenceIds: r.interaction.evidence.map((e: { id: string }) => e.id),
          issues: [{ id: "corner", description: "萃香提出另找安静处；不认定已经搬动或双方和解", status: "abandoned", evidenceIds: r.interaction.evidence.map((e: { id: string }) => e.id) }],
          frontier: "conclude", summary: "结束旧的争执演出，不补记任何搬动、送礼或清理。" } });
    });
    configureStoryProviderForTests({ complete: l3 });
    expect(useGameStateStore.getState().startAiChatAction(10, "不要吵了，让她留着据点，你另外找个地方休息，可以吗？")).toBe(true);
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined(), { timeout: 10000 });
    const spoken = useGameStateStore.getState().state!;
    expect(spoken.storyArcs![0]!.maintenance!.interaction!.pending).toBe(true);
    expect(spoken.storyProgram!.status).toBe("active");
    expect(l3).not.toHaveBeenCalled();
    expect(l1).toHaveBeenCalledTimes(1);
    expect(spoken.time).toEqual(before.time);
    useGameStateStore.getState().clearArrivalPopup();
    await vi.waitFor(() => expect(useGameStateStore.getState().state!.storyArcs![0]!.status).toBe("completed"), { timeout: 10000 });
    const done = useGameStateStore.getState().state!;
    if (done.storyProgram?.version !== 2) throw Error("missing V2 program");
    expect(l3).toHaveBeenCalledTimes(1);
    expect(done.storyProgram!.status).toBe("aborted");
    expect(useGameStateStore.getState().dialogueQueue[0]).toMatchObject({
      owner: "story", transcript: [{ text: expect.stringContaining("草席下的领地之争 · 结局") }],
    });
    expect(done.storyArcs![0]!.beatHistory).toHaveLength(1);
    expect(done.storyProgram!.executedCapabilityIds).toEqual([]);
    expect(done.time).toEqual(before.time);
    expect(done.money).toBe(before.money);
    expect(done.charas[10]!.location).toBe(before.charas[10]!.location);
    expect(done.charas[71]!.location).toBe(before.charas[71]!.location);
  });

  it("records small talk without an extra L3 call, even after an earlier scene was aborted", async () => {
    enterDispute();
    const current = structuredClone(useGameStateStore.getState().state!);
    current.storyProgram!.status = "aborted";
    current.storyArcs![0]!.maintenance!.evolution = { cooldownUntilTick: current.time.tickValue + 180, nextTrigger: "clock-boundary" };
    useGameStateStore.setState({ state: current });
    const l1 = vi.fn(async () => JSON.stringify({ lines: [{ text: "今天太阳不错，坐着晒一会儿吧。" }] }));
    const l3 = vi.fn(async () => { throw Error("small talk must not call L3"); });
    configureAiProviderForTests({ complete: l1 }); configureStoryProviderForTests({ complete: l3 });
    expect(useGameStateStore.getState().startAiChatAction(10, "今天天气不错吧？")).toBe(true);
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined(), { timeout: 10000 });
    expect(useGameStateStore.getState().state!.acceptedExperiences!.filter(e => e.kind === "story-interaction")).toHaveLength(1);
    useGameStateStore.getState().clearArrivalPopup();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(l1).toHaveBeenCalledTimes(1); expect(l3).not.toHaveBeenCalled();
    expect(useGameStateStore.getState().state!.storyArcs![0]!.maintenance!.interaction!.pending).toBe(false);
  });

  it("turns the cleanup request into a new playable scene instead of replaying the original complaint", async () => {
    const arcId = enterDispute();
    const before = useGameStateStore.getState().state!;
    configureAiProviderForTests({ complete: async request => {
      const input = JSON.parse(request.user.slice(request.user.indexOf("{")));
      const grant = input.runtime.story_interactions[0];
      return JSON.stringify({ lines: [{ text: "她既然走了，就算了。你愿意帮我把翻出来的杂物理好吗？" }],
        storyProgress: [{ arcId, revision: grant.revision, kind: "request", summary: "针妙丸停止申诉，转而请求玩家整理杂物；玩家尚未答应", lineIds: ["reply:0"] }] });
    } });
    const director = vi.fn(async (request: { user: string; system: string }) => {
      const input = JSON.parse(request.user);
      if (request.system.includes("BACKGROUND_ARC_EVOLUTION")) {
        const r = input.request, evidenceIds = r.interaction.evidence.map((e: { id: string }) => e.id);
        return JSON.stringify({ version: 1, proposalId: "cleanup-progress", arcId, baseArcHash: r.baseArcHash,
          outcome: "advance", capabilityIds: [], summary: "转入整理杂物的善后请求。",
          nextOpportunity: { earliestTick: r.tick, latestTick: r.tick + 120, locationIds: ["神社:倉庫"] },
          interactionUpdate: { revision: r.interaction.revision, evidenceIds,
            issues: [{ id: "cleanup", description: "针妙丸请求整理杂物；玩家尚未答应或执行", status: "open", evidenceIds }],
            frontier: "replan", summary: "撤下原来的申诉与争辩节点，继续善后请求。" } });
      }
      expect(input.runtime.currentStory.interactionProgress.issues[0].id).toBe("cleanup");
      if (request.system.includes("局势阶段")) {
        const situation = { premise: "针妙丸希望玩家帮忙整理翻出的杂物", characters: [{ characterId: 71, wants: "询问玩家是否愿意帮忙" }, { characterId: 10, wants: "不再争抢原来的角落" }],
          tension: "玩家尚未回应请求", meetingPoint: "在仓库讨论如何收拾", participantIds: [0, 10, 71], locationIds: ["神社:倉庫"] };
        return JSON.stringify({ version: 1, contextHash: input.runtime.contextHash, situations: [{ ...situation, id: "cleanup" }, { ...situation, id: "later" }] });
      }
      if (request.system.includes("开场呈现")) return JSON.stringify({ version: 1, contextHash: input.runtime.contextHash,
        title: "草席后的整理请求", introText: "针妙丸指了指散落的杂物，等待你的回应。", objectiveText: "决定是否帮忙整理。", startCommandLabel: "回应整理请求" });
      return JSON.stringify({ version: 2, proposalId: "cleanup-scene", title: "草席后的整理请求", contextHash: input.runtime.contextHash,
        participantIds: [0, 10, 71], locationIds: ["神社:倉庫"], factIds: [], startNodeId: "request",
        nodes: [{ id: "request", kind: "dialogue-hook", actorId: 71, objective: "询问玩家是否愿意帮忙整理杂物，不假定玩家答应", nextNodeId: "reply" },
          { id: "reply", kind: "player-choice", question: "要帮忙吗？", options: [{ id: "yes", label: "愿意帮忙", nextNodeId: "yes-end" }, { id: "no", label: "暂时不帮", nextNodeId: "no-end" }] },
          { id: "yes-end", kind: "end", outcomeId: "cleanup-promised", summary: "玩家表示愿意帮忙，整理尚未执行。", continues: true },
          { id: "no-end", kind: "end", outcomeId: "cleanup-deferred", summary: "玩家暂时不帮忙，杂物仍在原处。", continues: false }] });
    });
    configureStoryProviderForTests({ complete: director });
    expect(useGameStateStore.getState().startAiChatAction(71, "她已经出去了，需要我做什么吗？")).toBe(true);
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined(), { timeout: 10000 });
    expect(director).not.toHaveBeenCalled();
    useGameStateStore.getState().clearArrivalPopup();
    await vi.waitFor(() => expect(useGameStateStore.getState().state!.narrativeEvents?.some(e => e.id === "cleanup-scene")).toBe(true), { timeout: 15000 });
    const live = useGameStateStore.getState().state!;
    const event = live.narrativeEvents!.find(e => e.id === "cleanup-scene")!;
    expect(event.program.nodes.some(n => n.id === "complain" || n.id === "old-time")).toBe(false);
    expect(event.program.nodes.find(n => n.id === "request")).toMatchObject({ kind: "dialogue-hook", actorId: 71 });
    expect(live.storyArcs![0]!.maintenance!.interaction!.issues[0]!.description).toContain("尚未答应");
    expect(live.time).toEqual(before.time);
    expect(live.money).toBe(before.money);
    expect(director).toHaveBeenCalledTimes(4); // one assessment + existing situation/opening/graph route
    const store = useGameStateStore;
    if (event.status !== "active") expect(store.getState().startNarrativeEventAction(event.id)).toBe(true);
    store.getState().clearArrivalPopup();
    const current = store.getState().state!;
    const hook = current.narrativeHooks!.find(h => h.storyId === event.program.id)!;
    const revision = current.storyArcs![0]!.maintenance!.interaction!.revision;
    configureAiProviderForTests({ complete: async () => JSON.stringify({
      lines: [{ text: "那这些杂物，你能帮忙收拾一下吗？" }],
      hookResult: { hookId: hook.id, revision: hook.revision, disposition: "raise", lineIds: ["reply:0"] },
      storyProgress: [{ arcId, revision, kind: "request", summary: "针妙丸请玩家整理杂物", lineIds: ["reply:0"] }],
    }) });
    expect(store.getState().startAiChatAction(71, "刚才说的杂物呢？")).toBe(true);
    await vi.waitFor(() => expect(store.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    store.getState().clearArrivalPopup();
    await vi.waitFor(() => expect(store.getState().dialogueQueue[0]?.choice?.storyBeatId).toBe("reply"));
    store.getState().resolveStoryChoiceAction("no");
    const done = store.getState().state!;
    expect(done.storyArcs![0]).toMatchObject({ status: "completed", beatHistory: [{ outcomeId: "cleanup-deferred" }],
      maintenance: { interaction: { pending: false }, nextChance: null } });
    expect(done.narrativeEvents!.find(e => e.id === event.id)?.status).toBe("resolved");
    expect(done.time).toEqual(before.time);
    expect(director).toHaveBeenCalledTimes(4);
  });

  it("drops partial, cancelled and failed replies without a progress record", async () => {
    enterDispute();
    let finish!: (value: string) => void;
    configureAiProviderForTests({ complete: () => new Promise(resolve => { finish = resolve; }) });
    expect(useGameStateStore.getState().startAiChatAction(71, "你需要我帮什么忙？")).toBe(true);
    useGameStateStore.getState().reset();
    finish(JSON.stringify({ lines: [{ text: "清理杂物。" }], storyProgress: [] }));
    await Promise.resolve();
    expect(useGameStateStore.getState().state).toBeNull();
  });

  it("does not accept progress embedded in a partial reply that subsequently fails", async () => {
    enterDispute();
    configureAiProviderForTests({ complete: async (request, _signal, onPartial) => {
      const input = JSON.parse(request.user.slice(request.user.indexOf("{")));
      const grant = input.runtime.story_interactions[0];
      onPartial?.(JSON.stringify({ lines: [{ text: "帮我清理一下。" }], storyProgress: [{ ...grant, kind: "request", summary: "请求清理", lineIds: ["reply:0"] }] }));
      throw Error("stream interrupted");
    } });
    expect(useGameStateStore.getState().startAiChatAction(71, "需要我帮什么忙？")).toBe(true);
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined(), { timeout: 10000 });
    expect(useGameStateStore.getState().state!.acceptedExperiences!.filter(e => e.kind === "story-interaction")).toHaveLength(0);
    expect(useGameStateStore.getState().state!.storyArcs![0]!.maintenance!.interaction).toBeUndefined();
  });

  it("feeds a natural request from ordinary COM300 into the same evidence path", async () => {
    enterDispute();
    const l1 = vi.fn(async (request: { user: string }) => {
      const input = JSON.parse(request.user.slice(request.user.indexOf("{")));
      const grant = input.runtime.story_interactions[0];
      return JSON.stringify({ lines: [{ text: "她走了就算了，你帮我整理一下杂物吧？" }], storyProgress: [{ arcId: grant.arcId, revision: grant.revision,
        kind: "request", summary: "针妙丸提出新的整理请求", lineIds: ["reply:0"] }] });
    });
    configureAiProviderForTests({ complete: l1 });
    useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 71, commandNo: 300 });
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined(), { timeout: 10000 });
    const live = useGameStateStore.getState().state!;
    expect(l1).toHaveBeenCalledTimes(1);
    expect(live.storyArcs![0]!.maintenance!.interaction!.pending).toBe(true);
    expect(live.acceptedExperiences!.filter(e => e.kind === "story-interaction")[0]!.payload).toMatchObject({ commandNo: 300, speakerId: 71 });
  });
});
