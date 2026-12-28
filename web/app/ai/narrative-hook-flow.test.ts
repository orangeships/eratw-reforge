// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureIntent } from "../../../modernization/runtime/intent/apply-intent.js";
import { ensureCognitiveState } from "../../../modernization/runtime/agent/index.js";
import type { DialogueRouter } from "../../../modernization/runtime/kojo/types.js";
import { acceptNarrativeSituationChoice, advanceStoryProgram, compileNarrativeDirectorRequest,
  compileNarrativeSnapshot, type StoryGraphProposalV2 } from "../../../modernization/runtime/story/index.js";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import { configureAiProviderForTests, resetAiKojoRuntimeForTests } from "./kojo-runtime.js";
import { awaitMemoryCommits } from "./memory-archive.js";
import { useAiStore } from "./store.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";

const authored = vi.fn(() => ({ status: "resolved", lines: [{ text: "原作者口上。", form: "PRINTFORML" }],
  effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] }));

function enterStory(withChoice = false) {
  const state = buildInitialState(8 * 1440 + 8 * 60);
  state.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
  state.master.location = "神社:境内"; state.charas[1]!.location = state.master.location;
  state.agentRuntime!.settings.masterEnabled = true; state.agentRuntime!.activeRoster = [1];
  ensureCognitiveState(state.agentRuntime!, 1).mind = { version: 1, revision: 1, updatedTick: state.time.tickValue,
    relationshipToPlayer: "还没熟到能随意约出门", currentTendency: "先把境内打扫完，再考虑看花", beliefs: [], goals: [], threads: [] };
  state.storyArcs = []; state.narrativeEvents = [];
  const situation = { id: "flowers", premise: "灵梦想在打扫之后看花", characters: [{ characterId: 1, wants: "看看是否有人愿意同行" }],
    tension: "工作未完，也还不知道对方是否有空", meetingPoint: "境内可以交谈", participantIds: [0, 1], locationIds: [state.master.location] };
  const request = compileNarrativeDirectorRequest(state, { generation: 1, manual: true,
    playerIntent: "故事背景：约好春日看花，但角色可以因为自己的心情推迟。", chosenSituation: situation })!;
  const proposal: StoryGraphProposalV2 = { version: 2, proposalId: "flower-l1", title: "扫帚与花", contextHash: request.context.snapshot.contextHash,
    participantIds: [0, 1], locationIds: situation.locationIds, factIds: [], startNodeId: "talk", nodes: [
      { id: "talk", kind: "dialogue-hook", actorId: 1, objective: "结合当前状态自然引出看花的打算，允许暂缓", nextNodeId: "time" },
      { id: "time", kind: "capability", capabilityId: "time:5", nextNodeId: "end" },
      { id: "end", kind: "end", outcomeId: "raised", summary: "看花的话题已被提起", continues: false },
    ] };
  if (withChoice) {
    proposal.nodes[0] = { id: "talk", kind: "dialogue-hook", actorId: 1, objective: "问对方是否愿意同行", nextNodeId: "reply" };
    proposal.nodes.push({ id: "reply", kind: "player-choice", question: "一起去吗？", options: [
      { id: "yes", label: "一起吧", nextNodeId: "time" }, { id: "no", label: "今天不去", nextNodeId: "declined" },
    ] }, { id: "declined", kind: "end", outcomeId: "declined", summary: "今天的邀约到此为止。" });
  }
  const accepted = acceptNarrativeSituationChoice(request, situation, proposal);
  expect(accepted.accepted, accepted.diagnostics.join("; ")).toBe(true);
  accepted.state.narrativeEvents![0]!.status = "active";
  accepted.state.storyProgram = structuredClone(accepted.state.narrativeEvents![0]!.program);
  useGameStateStore.setState({ state: advanceStoryProgram(accepted.state).state, dialogueQueue: [] });
  return useGameStateStore.getState().state!;
}

describe("L3 goals inside real L1 conversations", () => {
  beforeEach(() => {
    window.localStorage.clear(); useGameStateStore.getState().reset(); resetAiKojoRuntimeForTests(); authored.mockClear();
    useAiStore.getState().updateSettings({ enabled: true, baseUrl: "http://127.0.0.1:11434/v1", model: "test-model",
      timeoutMs: 10000, fullAiKojoEnabled: false, kojoEnabled: false, narrativeEnabled: true });
    configureIntent({ dialogueRouter: { collect: () => [], resolveEventKojo: () => [], collectDetailed: authored } as unknown as DialogueRouter });
  });
  afterEach(async () => { await awaitMemoryCommits(); useGameStateStore.getState().reset(); resetAiKojoRuntimeForTests(); });

  it.each([["yes", 5], ["no", 0]] as const)("keeps a raised invitation playable with a simultaneous progress signal, then settles %s exactly once", async (choice, minutes) => {
    const before = enterStory(true);
    const hook = before.narrativeHooks![0]!;
    const arcId = before.storyArcs![0]!.id;
    configureAiProviderForTests({ complete: async () => JSON.stringify({
      lines: [{ text: "一起去看看花吗？" }],
      hookResult: { hookId: hook.id, revision: hook.revision, disposition: "raise", lineIds: ["reply:0"] },
      storyProgress: [{ arcId, revision: 0, kind: "proposal", summary: "灵梦提出赏花邀请", lineIds: ["reply:0"] }],
    }) });
    const store = useGameStateStore;
    store.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
    await vi.waitFor(() => expect(store.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    expect(store.getState().state!.storyArcs![0]!.maintenance!.interaction).toMatchObject({
      pending: false, signals: [{ kind: "proposal" }],
    });
    store.getState().clearArrivalPopup();
    await vi.waitFor(() => expect(store.getState().dialogueQueue[0]?.choice?.storyBeatId).toBe("reply"));
    const restored = JSON.parse(JSON.stringify(store.getState().state));
    store.setState({ state: restored, dialogueQueue: [] });
    store.getState().recoverStoryProgramAction();
    store.getState().resolveStoryChoiceAction(choice);
    store.getState().resolveStoryChoiceAction(choice);
    const done = store.getState().state!;
    expect(done.time.tickValue).toBe(before.time.tickValue + 10 + minutes);
    expect(done.narrativeEvents![0]!.status).toBe("resolved");
    expect(done.storyArcs![0]).toMatchObject({ status: "completed", beatHistory: [{ outcomeId: choice === "yes" ? "raised" : "declined" }] });
    expect(done.storyArcs![0]!.maintenance!.confirmedChanges).toHaveLength(minutes ? 1 : 0);
    expect(advanceStoryProgram(JSON.parse(JSON.stringify(done))).state.time).toEqual(done.time);
  });

  it.each([
    ["withdraw", "reply:0", true], ["reject", "reply:0", true],
    ["request", "reply:1", true], ["proposal", "reply:0", false],
  ] as const)("keeps the assessment gate for %s on %s with choice=%s", async (kind, lineId, choice) => {
    const before = enterStory(choice);
    const hook = before.narrativeHooks![0]!;
    configureAiProviderForTests({ complete: async () => JSON.stringify({
      lines: [{ text: "说到赏花，我得再想想。" }, { text: "你能去看看门口吗？" }],
      hookResult: { hookId: hook.id, revision: hook.revision, disposition: "raise", lineIds: ["reply:0"] },
      storyProgress: [{ arcId: before.storyArcs![0]!.id, revision: 0, kind, summary: "情况有变", lineIds: [lineId] }],
    }) });
    const store = useGameStateStore;
    store.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
    await vi.waitFor(() => expect(store.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    const spoken = store.getState().state!;
    expect(spoken.narrativeHooks![0]!.status).toBe("resolved");
    expect(spoken.storyArcs![0]!.maintenance!.interaction!.pending).toBe(true);
    const blocked = advanceStoryProgram(spoken);
    expect(blocked.events).toEqual([]);
    expect(blocked.pendingChoice).toBeUndefined();
    expect(blocked.state.time.tickValue).toBe(before.time.tickValue + 10);
  });

  it("uses ordinary COM300 L1 with the full background and waits for its session to close before advancing", async () => {
    const before = enterStory();
    const hook = before.narrativeHooks![0]!;
    let finish!: (reply: string) => void;
    configureAiProviderForTests({ complete: request => new Promise(resolve => {
      const payload = JSON.parse(request.user.slice(request.user.indexOf("{")));
      expect(payload.runtime.narrative_hook).toMatchObject({ objective: hook.objective,
        currentMind: { relationshipUnderstanding: "还没熟到能随意约出门", tendency: "先把境内打扫完，再考虑看花" },
        creativeBackground: { source: "player", text: "故事背景：约好春日看花，但角色可以因为自己的心情推迟。" } });
      expect(payload.character_card).toBeTruthy(); expect(payload.runtime.relationship).toBeTruthy();
      expect(payload.runtime.scene.location).toBe(before.master.location);
      expect(request.system).toContain("不是要求角色完成的命令"); finish = resolve;
    }) });
    useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
    expect(authored).not.toHaveBeenCalled();
    expect(useGameStateStore.getState().state!.storyProgram!.status).toBe("active");
    finish(JSON.stringify({ lines: [{ text: "等这里扫完，你要是不忙，就一起看看花吧。" }], hookResult: {
      hookId: hook.id, revision: hook.revision, disposition: "raise", lineIds: ["reply:0"] } }));
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    const spoken = useGameStateStore.getState().state!;
    expect(spoken.storyProgram!.status).toBe("active");
    expect(spoken.time.tickValue).toBe(before.time.tickValue + 10); // COM300 cost only.
    expect(spoken.narrativeHooks![0]!.expressedLines).toEqual(["等这里扫完，你要是不忙，就一起看看花吧。"]);
    useGameStateStore.getState().recoverStoryProgramAction();
    expect(useGameStateStore.getState().state!.storyProgram!.status).toBe("active");
    useGameStateStore.getState().clearArrivalPopup();
    await vi.waitFor(() => expect(useGameStateStore.getState().state!.storyProgram!.status).toBe("completed"));
    expect(useGameStateStore.getState().state!.time.tickValue).toBe(before.time.tickValue + 15);
  });

  it.each(["defer", "missing", "failure"])("does not run later graph nodes when ordinary COM300 returns %s", async disposition => {
    const before = enterStory(), hook = before.narrativeHooks![0]!;
    configureAiProviderForTests({ complete: async () => {
      if (disposition === "failure") throw new Error("provider unavailable");
      return JSON.stringify({ lines: [{ text: "今天先算了，手边还没忙完。" }], ...(disposition === "missing" ? {} : {
        hookResult: { hookId: hook.id, revision: hook.revision, disposition, lineIds: ["reply:0"] } }) });
    } });
    useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    const live = useGameStateStore.getState().state!;
    expect(live.storyProgram).toMatchObject({ status: "aborted", cursorNodeId: "talk", executedNodeIds: [] });
    expect(live.storyArcs![0]!.status).toBe("active");
    expect(live.time.tickValue).toBe(before.time.tickValue + 10);
    expect(authored).not.toHaveBeenCalled();
  });

  it.each(["defer", "decline", "missing", "invalid", "failure"])("parks this opportunity on AI chat %s and does not offer it again", async disposition => {
    const before = enterStory();
    const hook = before.narrativeHooks![0]!;
    const provider = { complete: vi.fn(async () => {
      if (disposition === "failure") throw new Error("provider unavailable");
      return JSON.stringify({ lines: [{ text: "今天还没那个心情，先忙完再说吧。" }],
        ...(disposition === "missing" ? {} : { hookResult: { hookId: hook.id, revision: hook.revision,
          disposition: disposition === "invalid" ? "raise" : disposition,
          lineIds: [disposition === "invalid" ? "missing:0" : "reply:0"] } }) });
    }) };
    configureAiProviderForTests(provider);
    expect(useGameStateStore.getState().startAiChatAction(1, "你现在想去看花吗？")).toBe(true);
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    const live = useGameStateStore.getState().state!;
    expect(live.storyProgram).toMatchObject({ status: "aborted", cursorNodeId: "talk", executedNodeIds: [] });
    expect(live.storyArcs![0]!.status).toBe("active"); expect(live.time).toEqual(before.time);
    expect((live.acceptedExperiences ?? []).filter(e => e.kind !== "story-interaction")).toEqual(before.acceptedExperiences);
    expect((live.acceptedExperiences ?? []).filter(e => e.kind === "story-interaction")).toHaveLength(disposition === "failure" ? 0 : 1);
    if (["defer", "decline"].includes(disposition)) {
      expect(live.narrativeHooks![0]!.lastReceipt?.disposition).toBe(disposition);
      const snapshot = compileNarrativeSnapshot(live).snapshot;
      expect(snapshot.characters.find(c => c.id === 1)?.dialogueHooks?.[0]?.expressedLines).toEqual(["今天还没那个心情，先忙完再说吧。"]);
    } else expect(live.narrativeHooks![0]!.lastReceipt).toBeUndefined();
    configureAiProviderForTests({ complete: async request => {
      expect(JSON.parse(request.user.slice(request.user.indexOf("{"))).runtime.narrative_hook).toBeUndefined();
      return JSON.stringify({ lines: [{ text: "嗯，先聊别的吧。" }] });
    } });
    useGameStateStore.getState().clearArrivalPopup();
    expect(useGameStateStore.getState().startAiChatAction(1, "那聊点别的。")).toBe(true);
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    expect(useGameStateStore.getState().state!.storyProgram!.status).toBe("aborted");
  });
});
