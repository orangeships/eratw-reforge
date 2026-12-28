// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import { useAiStore } from "./store.js";
import { configureStoryProviderForTests } from "./story-runtime.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { recordStoryPlayerInteraction } from "../../../modernization/runtime/story/reconciliation.js";
import { ACCEPTED_EXPERIENCE_SCHEMA_VERSION, acceptExperience, getVisibleExperiences } from "../../../modernization/runtime/experience.js";
import { compileNarrativeDirectorRequest } from "../../../modernization/runtime/story/director.js";
import { createFreeStoryArcFixture } from "../../../modernization/runtime/story/fixtures-v2.js";
import { advanceStoryProgram } from "../../../modernization/runtime/story/executor.js";
import { selectNarrativeTopic } from "../../../modernization/runtime/story/topic.js";
import { commitHookReceipt, issueHookGrant } from "../../../modernization/runtime/story/dialogue-hook.js";

/** An actual final L1 utterance, after the player has read the scene opening. */
function expressPendingStoryGoal() {
  const state = structuredClone(useGameStateStore.getState().state!);
  const hook = state.narrativeHooks!.find(entry => entry.storyId === state.storyProgram!.id && entry.status === "pending")!;
  expect(hook).toBeTruthy();
  const grant = issueHookGrant(state, hook.speakerId, 300, "test-l1-conversation")!;
  expect(commitHookReceipt(state, grant, { hookId: hook.id, revision: hook.revision, disposition: "raise", lineIds: ["reply:0"] },
    [{ id: "reply:0", text: "忙完这里，要一起看看星星吗？" }])).toBe(true);
  useGameStateStore.setState({ state, dialogueQueue: [] });
  useGameStateStore.getState().recoverStoryProgramAction();
}

function narrativeState() {
  const state = buildInitialState(8 * 1440 + 18 * 60);
  state.time = { tickValue: 8 * 1440 + 18 * 60, dayIndex: 8, hourOfDay: 18, season: 2, date: 7 };
  state.master.location = "神社:境内";
  state.charas[1]!.location = "神社:境内";
  // This fixture represents daytime play after the opening wake-up menu.
  state.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
  state.narrativeEvents = [];
  state.storyArcs = [];
  state.agentRuntime!.settings.masterEnabled = true;
  // L3 draws its cast from the active Agent roster, so the fixture has to
  // publish one. 灵梦 is the only character placed on scene.
  state.agentRuntime!.activeRoster = [1];
  return state;
}

/** Stage-A canned menu. Two situations so the parser's 2-3 rule is satisfied. */
function situationPayload(contextHash: string, locationId: string) {
  return JSON.stringify({
    version: 1,
    contextHash,
    situations: [
      { id: "festival-moment", premise: "灵梦正在境内张罗今晚的星空。", characters: [{ characterId: 1, wants: "想找个人一起看星星" }], tension: "她嘴上不说，但一直在等人。", meetingPoint: "去境内就能遇上她。", participantIds: [0, 1], locationIds: [locationId] },
      { id: "quiet-grounds", premise: "境内今晚安静得反常。", characters: [{ characterId: 1, wants: "想弄清楚风声的来源" }], tension: "她怀疑有人动过祭具。", meetingPoint: "去境内就能看到她四处查看。", participantIds: [0, 1], locationIds: [locationId] },
    ],
  });
}

/** Stage-B graph. The opening stage is answered first, then the graph. */
function storyGraphPayload(contextHash: string, participantIds: number[], locationIds: string[], capabilities: Array<{ id: string }>) {
  return JSON.stringify({
    version: 2,
    proposalId: "auto:tanabata:test",
    title: "七夕片刻",
    contextHash,
    participantIds,
    locationIds,
    factIds: [],
    startNodeId: "opening",
    nodes: [
      { id: "opening", kind: "narration", text: "星光落在境内。", nextNodeId: "talk" },
      { id: "talk", kind: "expression", actorId: 1, objective: "邀请主角一起看星空", fallbackText: "一起看看吧。", nextNodeId: "time" },
      { id: "time", kind: "capability", capabilityId: capabilities.find((entry) => entry.id === "time:5")!.id, nextNodeId: "end" },
      { id: "end", kind: "end", outcomeId: "shared-stars", summary: "一起看过了七夕的星光。" },
    ],
  });
}

function proposalProvider() {
  return {
    complete: vi.fn(async (request: { system: string; user: string }) => {
      const input = JSON.parse(request.user) as {
        runtime: { contextHash: string; currentLocationId: string; capabilities: Array<{ id: string }> };
        chosenSituation?: { participantIds: number[]; locationIds: string[] };
      };
      if (request.system.includes("局势阶段")) return situationPayload(input.runtime.contextHash, input.runtime.currentLocationId);
      if (request.system.includes("开场呈现")) {
        return JSON.stringify({
          version: 1,
          contextHash: input.runtime.contextHash,
          title: "七夕片刻",
          introText: "灵梦请你去境内看看星空。",
          objectiveText: "前往境内回应灵梦。",
          startCommandLabel: "赴境内共看星空",
        });
      }
      return storyGraphPayload(
        input.runtime.contextHash,
        input.chosenSituation!.participantIds,
        input.chosenSituation!.locationIds,
        input.runtime.capabilities,
      );
    }),
  };
}

/** Same two stages, but the situation is set in 神社:庭 while 灵梦 starts in
 *  神社:境内 — so acceptance has to move her for the opening to be true. */
function stagingProvider() {
  const elsewhere = "神社:庭";
  return {
    complete: vi.fn(async (request: { system: string; user: string }) => {
      const input = JSON.parse(request.user) as {
        runtime: { contextHash: string; currentLocationId: string; capabilities: Array<{ id: string }> };
        chosenSituation?: { participantIds: number[]; locationIds: string[] };
      };
      if (request.system.includes("局势阶段")) return situationPayload(input.runtime.contextHash, elsewhere);
      if (request.system.includes("开场呈现")) {
        return JSON.stringify({
          version: 1,
          contextHash: input.runtime.contextHash,
          title: "廊下的争执",
          introText: "灵梦横过御币，挡在廊前：「今天谁也不许乱动祭具。」",
          objectiveText: "她还在守着廊下。",
          startCommandLabel: "走向廊下",
        });
      }
      return storyGraphPayload(
        input.runtime.contextHash,
        input.chosenSituation!.participantIds,
        input.chosenSituation!.locationIds,
        input.runtime.capabilities,
      );
    }),
  };
}

async function parkForRecoveryTest() {
  configureStoryProviderForTests(proposalProvider());
  await useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false });
  await useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment");
  useGameStateStore.setState({ dialogueQueue: [] });
  // Let the published opening finish its coalesced readiness pass before this
  // fixture installs a manually parked round and a separate provider owner.
  await Promise.resolve();
  await Promise.resolve();
  const state = structuredClone(useGameStateStore.getState().state!);
  const event = state.narrativeEvents![0]!;
  event.status = "active";
  state.storyProgram = { ...event.program, status: "awaiting-player", startNodeId: "", cursorNodeId: null, nodes: [],
    executedNodeIds: [], executedCapabilityIds: [], selectedChoices: {}, capabilities: [], roundIndex: 1,
    rounds: [{ index: 1, outcomeId: "round-1", summary: "第一幕结束", resolvedAtTick: state.time.tickValue, nodeIds: [], narration: [] }] };
  recordStoryPlayerInteraction(state, { id: "owned-player-action", targetId: 1, commandNo: 300 });
  event.program = structuredClone(state.storyProgram);
  useGameStateStore.setState({ state, dialogueQueue: [] });
}

function delayedContinuation() {
  let release!: (value: string) => void;
  const complete = vi.fn((_request: { system: string; user: string }) => new Promise<string>((resolve) => { release = resolve; }));
  configureStoryProviderForTests({ complete });
  return {
    complete,
    async finish() {
      await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
      const input = JSON.parse(complete.mock.calls[0]![0].user);
      release(storyGraphPayload(input.runtime.contextHash, input.chosenSituation.participantIds, input.chosenSituation.locationIds, input.runtime.capabilities));
    },
  };
}

describe("Narrative Director store owner boundary", () => {
  it("does not publish a candidate after Agent Runtime is disabled while the provider runs", async () => {
    let finish!: (raw: string) => void;
    let hash = "";
    const complete = vi.fn((request: { user: string }) => {
      hash = JSON.parse(request.user).runtime.contextHash;
      return new Promise<string>(resolve => { finish = resolve; });
    });
    configureStoryProviderForTests({ complete });
    const pending = useGameStateStore.getState().runNarrativeDirectorAction({ manual: true, playerIntent: "灵梦与主角散步" });
    expect(complete).toHaveBeenCalledTimes(1);
    const current = structuredClone(useGameStateStore.getState().state!);
    current.agentRuntime!.settings.masterEnabled = false;
    useGameStateStore.setState({ state: current });
    finish(situationPayload(hash, current.master.location));
    await expect(pending).resolves.toBe(false);
    expect(useGameStateStore.getState().state!.storyArcs).toHaveLength(0);
    expect(useGameStateStore.getState().state!.narrativeSituationSession).toBeFalsy();
    expect(useGameStateStore.getState().narrativeDirectorStatus).toBeNull();
    expect(useAiStore.getState().debugEntries.find(entry => entry.feature === "narrative-director")?.status).toBe("cancelled");
  });
  it("allows a named world character outside the L2 roster and reports an empty response without publishing", async () => {
    const state = useGameStateStore.getState().state!;
    state.charas[999] = { ...structuredClone(state.charas[1]!), charaNum: 999, callName: "测试小伞" };
    const complete = vi.fn(async (request: { user: string }) => JSON.stringify({
      version: 1, contextHash: JSON.parse(request.user).runtime.contextHash, situations: [],
    }));
    configureStoryProviderForTests({ complete });
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ manual: true,
      playerIntent: "灵梦与测试小伞争执之后的互动" })).resolves.toBe(false);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(useGameStateStore.getState().state!.storyArcs).toHaveLength(0);
    expect(useGameStateStore.getState().state!.narrativeEvents).toHaveLength(0);
    expect(useGameStateStore.getState().state!.narrativeSituationSession).toBeFalsy();
    expect(useGameStateStore.getState().narrativeDirectorStatus).toBeNull();
    const latest = useAiStore.getState().debugEntries.find(entry => entry.feature === "narrative-director");
    expect(latest?.status).toBe("skipped");
    expect(latest?.skipReason).not.toContain("不在活跃角色名单");
    expect(JSON.parse(complete.mock.calls[0]![0].user).runtime.cast.characters.map((character: { id: number }) => character.id)).toContain(999);
  });
  it("opens one valid candidate with a named non-roster world character through both provider stages", async () => {
    const state = useGameStateStore.getState().state!;
    state.charas[999] = { ...structuredClone(state.charas[1]!), charaNum: 999, callName: "测试小伞" };
    const provider = proposalProvider();
    configureStoryProviderForTests({ complete: vi.fn(async (request) => {
      const raw = await provider.complete(request);
      if (!request.system.includes("局势阶段")) return raw;
      const payload = JSON.parse(raw);
      payload.situations = payload.situations.slice(0, 1).map((situation: { participantIds: number[]; characters: unknown[] }) => ({
        ...situation, participantIds: [0, 1, 999], characters: [...situation.characters, { characterId: 999, wants: "参与商量" }],
      }));
      return JSON.stringify(payload);
    }) });
    const started = await useGameStateStore.getState().runNarrativeDirectorAction({ manual: true, playerIntent: "灵梦与测试小伞一起看星空" });
    expect(started, JSON.stringify(useAiStore.getState().debugEntries.map(({ status, error, skipReason }) => ({ status, error, skipReason })))).toBe(true);
    expect(useGameStateStore.getState().state?.narrativeSituationSession?.situations).toHaveLength(1);
    const opened = await useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment");
    expect(opened, JSON.stringify(useAiStore.getState().debugEntries.map(({ status, error, skipReason }) => ({ status, error, skipReason })))).toBe(true);
    expect(useGameStateStore.getState().state?.narrativeEvents?.[0]?.participantIds).toEqual([0, 1, 999]);
  });
  it("publishes a manual premise with its Arc only after the graph is accepted", async () => {
    const provider = proposalProvider();
    configureStoryProviderForTests(provider);
    const intent = "灵梦和我一起散步。".repeat(90) + "最后必须聊到那封未送出的信。";
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ manual: true, playerIntent: intent })).resolves.toBe(true);
    expect(useGameStateStore.getState().state!.storyArcs).toHaveLength(0);
    expect(useGameStateStore.getState().state!.narrativeSituationSession!.playerIntent).toBe(intent);
    await expect(useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment")).resolves.toBe(true);
    const published = useGameStateStore.getState().state!;
    const arc = published.storyArcs!.find(entry => entry.id === published.narrativeEvents![0]!.arcId)!;
    expect(arc.background).toMatchObject({ source: "player", text: intent });
    expect(published.narrativeSituationSession).toBeNull();
    const inputs = provider.complete.mock.calls.map(([request]) => JSON.parse(request.user));
    expect(inputs[1].runtime.currentStory.background.text).toBe(intent);
    expect(inputs[2].runtime.currentStory.background.text).toBe(intent);
    expect(inputs[2].openingPresentation.introText).toBe("灵梦请你去境内看看星空。");
  });

  it("keeps a manual premise retryable without creating an Arc when the generated graph is rejected", async () => {
    const base = proposalProvider();
    configureStoryProviderForTests({ complete: vi.fn(async request => request.system.includes("收敛阶段")
      ? "{}" : base.complete(request)) });
    const intent = "保留散步与邀请，不能换成调查";
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ manual: true, playerIntent: intent })).resolves.toBe(true);
    await expect(useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment")).resolves.toBe(false);
    expect(useGameStateStore.getState().state!.storyArcs).toHaveLength(0);
    expect(useGameStateStore.getState().state!.narrativeEvents).toHaveLength(0);
    expect(useGameStateStore.getState().state!.narrativeSituationSession!.playerIntent).toBe(intent);
  });

  it("reports candidate, opening, graph and validation stages separately from event creation", async () => {
    configureStoryProviderForTests(proposalProvider());
    const phases: string[] = [];
    const unsubscribe = useGameStateStore.subscribe(current => {
      if (current.narrativeDirectorStatus) phases.push(current.narrativeDirectorStatus.phase);
    });
    try {
      await expect(useGameStateStore.getState().runNarrativeDirectorAction({ manual: true })).resolves.toBe(true);
      expect(useGameStateStore.getState().state?.narrativeEvents).toHaveLength(0);
      expect(useGameStateStore.getState().state?.narrativeSituationSession?.situations).toHaveLength(2);
      await expect(useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment")).resolves.toBe(true);
      expect(useGameStateStore.getState().state?.narrativeEvents).toHaveLength(1);
      expect(phases).toEqual(expect.arrayContaining(["situations", "opening", "graph", "validating"]));
      expect(useGameStateStore.getState().narrativeDirectorStatus).toBeNull();
    } finally { unsubscribe(); }
  });
  afterEach(() => {
    useGameStateStore.getState().reset();
    configureStoryProviderForTests(null);
    vi.useRealTimers();
  });
  beforeEach(() => {
    window.localStorage.clear();
    useGameStateStore.getState().reset();
    useGameStateStore.setState({ state: narrativeState(), dialogueQueue: [] });
    useAiStore.getState().updateSettings({ enabled: true, kojoEnabled: true, fullAiKojoEnabled: true, narrativeEnabled: true, apiKey: "test", maxTokens: 1024 });
    configureStoryProviderForTests(null);
  });

  function pinWindow() {
    const state = useGameStateStore.getState().state!;
    state.time.date = 8;
    const arc = createFreeStoryArcFixture(state, [0, 1])!;
    arc.maintenance = { conflict: null, confirmedChanges: [], disposition: "wait", waitOn: null,
      nextChance: { earliestTick: state.time.tickValue, latestTick: state.time.tickValue + 360, locationIds: ["神社:境内"], onMiss: "defer" },
      lastFailure: null, recentScenes: [], consumedEvidenceIds: [], plannedBeats: [] };
    state.storyArcs = [arc];
    return arc;
  }

  it("ending an Arc cancels its in-flight director and never revives it from a late response", async () => {
    const arc = pinWindow();
    let finish!: (value: string) => void;
    const complete = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
    configureStoryProviderForTests({ complete });
    const pending = useGameStateStore.getState().runNarrativeDirectorAction({ pinArcId: arc.id, autoSelect: true });
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    const liveTick = useGameStateStore.getState().state!.time.tickValue;
    useGameStateStore.getState().setStoryArcStatusAction(arc.id, "abandoned");
    const ended = useGameStateStore.getState().state;
    expect(ended!.storyArcs![0]!.status).toBe("abandoned");
    finish(situationPayload("stale", "神社:境内"));
    await expect(pending).resolves.toBe(false);
    expect(useGameStateStore.getState().state).toBe(ended);
    expect(ended!.time.tickValue).toBe(liveTick);
    expect(ended!.narrativeEvents).toHaveLength(0);
    expect(useGameStateStore.getState().narrativeDirectorStatus).toBeNull();
  });

  it("ending an unstarted Arc removes its queued opening and preserves unrelated dialogue", async () => {
    const state = useGameStateStore.getState().state!;
    state.time.date = 8;
    configureStoryProviderForTests(proposalProvider());
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ manual: true })).resolves.toBe(true);
    await expect(useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment")).resolves.toBe(true);
    const current = useGameStateStore.getState();
    const event = current.state!.narrativeEvents![0]!;
    expect(event.arcId).toBeTruthy();
    expect(current.dialogueQueue).toEqual([]);
    // Simulate a leftover notification from the old UI.
    const intro = { id: `narrative-intro:${event.id}`, owner: "story" as const, dayIndex: 8,
      priority: 20, interruptible: false, transcript: [], choice: null };
    const unrelated = { ...intro, id: "unrelated-story-intro" };
    useGameStateStore.setState({ dialogueQueue: [intro, unrelated] });
    current.setStoryArcStatusAction(event.arcId!, "abandoned");
    expect(useGameStateStore.getState().dialogueQueue.map(session => session.id)).toEqual([unrelated.id]);
    expect(useGameStateStore.getState().state!.storyArcs!.find(arc => arc.id === event.arcId)!.status).toBe("abandoned");
  });

  it("retries a failed automatic opening without advancing game time and stops after two attempts", async () => {
    vi.useFakeTimers();
    pinWindow();
    const tick = useGameStateStore.getState().state!.time.tickValue;
    const complete = vi.fn(async () => { throw new Error("temporary provider failure"); });
    configureStoryProviderForTests({ complete });
    useGameStateStore.getState().clearArrivalPopup();
    await vi.advanceTimersByTimeAsync(1000);
    expect(complete).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(complete).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60_000);
    useGameStateStore.getState().clearArrivalPopup();
    await vi.advanceTimersByTimeAsync(0);
    expect(complete).toHaveBeenCalledTimes(2);
    expect(useGameStateStore.getState().state!.time.tickValue).toBe(tick);
    expect(useGameStateStore.getState().state!.narrativeSituationSession).toBeFalsy();
  });

  it("publishes one encounter after an automatic opening retry succeeds", async () => {
    vi.useFakeTimers();
    pinWindow();
    const canned = proposalProvider();
    let openings = 0;
    configureStoryProviderForTests({ complete: vi.fn(async (request) => {
      if (request.system.includes("开场呈现") && ++openings === 1) throw new Error("temporary opening failure");
      return canned.complete(request);
    }) });
    useGameStateStore.getState().clearArrivalPopup();
    await vi.advanceTimersByTimeAsync(1000);
    expect(openings).toBe(1);
    expect(useGameStateStore.getState().state!.narrativeSituationSession).toBeNull();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(openings).toBe(2);
    expect(useGameStateStore.getState().state!.narrativeEvents).toHaveLength(1);
    expect(useGameStateStore.getState().dialogueQueue[0]?.owner).toBe("story");
  });

  it("cancels a queued opening retry when the save owner resets", async () => {
    vi.useFakeTimers();
    pinWindow();
    const complete = vi.fn(async () => { throw new Error("temporary provider failure"); });
    configureStoryProviderForTests({ complete });
    useGameStateStore.getState().clearArrivalPopup();
    await vi.advanceTimersByTimeAsync(1000);
    expect(complete).toHaveBeenCalledTimes(1);
    useGameStateStore.getState().reset();
    useGameStateStore.setState({ state: narrativeState(), dialogueQueue: [] });
    pinWindow();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("gives both waiting Arcs their bounded retries without one exhausted Arc blocking the other", async () => {
    vi.useFakeTimers();
    const arc = pinWindow();
    arc.title = "窗口甲";
    const other = structuredClone(arc);
    other.id = `${arc.id}:other`;
    other.title = "窗口乙";
    useGameStateStore.getState().state!.storyArcs!.push(other);
    const attempts: string[] = [];
    configureStoryProviderForTests({ complete: vi.fn(async (request) => {
      attempts.push(JSON.parse(request.user).playerIntent);
      throw new Error("temporary provider failure");
    }) });
    useGameStateStore.getState().clearArrivalPopup();
    await vi.advanceTimersByTimeAsync(45_000);
    expect(attempts.filter((intent) => intent.includes("窗口甲"))).toHaveLength(2);
    expect(attempts.filter((intent) => intent.includes("窗口乙"))).toHaveLength(2);
    expect(attempts).toHaveLength(4);
  });

  it("discards a queued readiness callback after the save owner resets", async () => {
    vi.useFakeTimers();
    pinWindow();
    const provider = proposalProvider();
    configureStoryProviderForTests(provider);
    useGameStateStore.getState().clearArrivalPopup();
    useGameStateStore.getState().reset();
    useGameStateStore.setState({ state: narrativeState(), dialogueQueue: [] });
    pinWindow();
    await vi.advanceTimersByTimeAsync(1000);
    expect(provider.complete).not.toHaveBeenCalled();
  });

  it("resumes a window after a long realtime kojo completes without polling or replacing its state", async () => {
    vi.useFakeTimers();
    pinWindow();
    const canned = proposalProvider();
    configureStoryProviderForTests(canned);
    const session = { id: "waiting", owner: "command" as const, dayIndex: 8,
      priority: 20, interruptible: false, transcript: [], choice: null };
    useGameStateStore.setState({ dialogueQueue: [session, { ...session, id: "stream", aiRequestId: "stream-owner" }] });
    useGameStateStore.getState().clearArrivalPopup();
    const streamingState = useGameStateStore.getState().state;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(canned.complete).not.toHaveBeenCalled();
    expect(useGameStateStore.getState().state).toBe(streamingState);
    useGameStateStore.setState({ dialogueQueue: [{ ...session, id: "stream" }] });
    await vi.advanceTimersByTimeAsync(0);
    expect(canned.complete).not.toHaveBeenCalled();
    // Finishing the dialogue itself releases its foreground owner; no move or
    // unrelated command is needed to author and present the encounter.
    useGameStateStore.setState({ dialogueQueue: [] });
    await vi.advanceTimersByTimeAsync(2000);
    expect(useGameStateStore.getState().state!.narrativeEvents).toHaveLength(1);
    expect(useGameStateStore.getState().dialogueQueue[0]?.owner).toBe("story");
  });

  it.each(["background", "situations", "opening"] as const)("holds the %s result until a realtime command releases its state owner", async (phase) => {
    const arc = pinWindow();
    useGameStateStore.getState().state!.master.location = "神社:庭";
    if (phase === "background") {
      // Use a fresh background Arc; the pinned fixture deliberately represents
      // an already promised encounter and is protected from offscreen work.
      useGameStateStore.getState().state!.storyArcs = [createFreeStoryArcFixture(useGameStateStore.getState().state!, [0, 1])!];
    }
    const canned = proposalProvider();
    let heldState: ReturnType<typeof narrativeState> | undefined;
    configureStoryProviderForTests({ complete: vi.fn(async (request) => {
      const selectedPhase = request.system.includes("BACKGROUND_ARC_EVOLUTION") ? "background"
        : request.system.includes("局势阶段") ? "situations" : request.system.includes("开场呈现") ? "opening" : "graph";
      if (selectedPhase === phase) {
        heldState = useGameStateStore.getState().state!;
        useGameStateStore.setState({ dialogueQueue: [{ id: "live-command", owner: "command", dayIndex: 8,
          priority: 20, interruptible: false, transcript: [], choice: null, aiRequestId: "live-command-owner" }] });
      }
      const input = JSON.parse(request.user);
      if (selectedPhase === "background") return JSON.stringify({ version: 1, proposalId: "held-background",
        arcId: input.request.arcId, baseArcHash: input.request.baseArcHash,
        outcome: "advance", capabilityIds: [], summary: "NPCs prepare the next encounter." });
      if (selectedPhase === "situations") return situationPayload(input.runtime.contextHash, "神社:境内");
      return canned.complete(request);
    }) });
    let settled = false;
    const pending = phase === "background"
      ? useGameStateStore.getState().evolveNarrativeArcAction()
      : useGameStateStore.getState().runNarrativeDirectorAction({ pinArcId: arc.id, autoSelect: true, allowFree: false });
    void pending.then(() => { settled = true; });
    await vi.waitFor(() => expect(heldState).toBeDefined());
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(useGameStateStore.getState().state).toBe(heldState);
    const commandSettled = structuredClone(heldState!);
    commandSettled.money = 7777;
    commandSettled.time.tickValue += 5;
    useGameStateStore.setState({ state: commandSettled, dialogueQueue: [] });
    await expect(pending).resolves.toBe(true);
    expect(useGameStateStore.getState().state!.money).toBe(7777);
    expect(useGameStateStore.getState().state!.time.tickValue).toBe(commandSettled.time.tickValue);
  });

  it("publishes a pinned opening onto the live world after the player walks during generation", async () => {
    const arc = pinWindow();
    const canned = proposalProvider();
    let movedTick = 0;
    configureStoryProviderForTests({ complete: vi.fn(async (request) => {
      if (request.system.includes("开场呈现")) {
        const next = structuredClone(useGameStateStore.getState().state!);
        next.time.tickValue += 15;
        movedTick = next.time.tickValue;
        next.master.location = "神社:庭";
        next.money = 4321;
        next.charas[1]!.location = "神社:倉庫";
        useGameStateStore.setState({ state: next });
      }
      return canned.complete(request);
    }) });
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ pinArcId: arc.id, autoSelect: true, allowFree: false })).resolves.toBe(true);
    const state = useGameStateStore.getState().state!;
    expect(state.time.tickValue).toBe(movedTick);
    expect(state.master.location).toBe("神社:庭");
    expect(state.money).toBe(4321);
    expect(state.charas[1]!.location).toBe("神社:倉庫");
    expect(state.narrativeEvents![0]!.windowStartTick).toBe(movedTick);
    expect(state.narrativeSituationSession).toBeNull();
    expect(state.storyProgram).toBeUndefined();
  });

  it("retains new observations accepted during a manual opening request", async () => {
    const canned = proposalProvider();
    configureStoryProviderForTests({ complete: vi.fn(async (request) => {
      if (request.system.includes("开场呈现")) {
        const current = structuredClone(useGameStateStore.getState().state!);
        current.eventLog = [...current.eventLog, { kind: "NARRATION", timestamp: Date.now(), text: "生成期间收到的角色观察" }];
        useGameStateStore.setState({ state: current });
      }
      return canned.complete(request);
    }) });
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false })).resolves.toBe(true);
    await expect(useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment")).resolves.toBe(true);
    expect(useGameStateStore.getState().state!.eventLog.some((entry) => entry.kind === "NARRATION"
      && entry.text === "生成期间收到的角色观察")).toBe(true);
  });

  it("releases an automatic situation session when opening generation fails", async () => {
    const arc = pinWindow();
    const canned = proposalProvider();
    configureStoryProviderForTests({ complete: vi.fn(async (request) => {
      if (request.system.includes("开场呈现")) throw new Error("opening provider failed");
      return canned.complete(request);
    }) });
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ pinArcId: arc.id, autoSelect: true, allowFree: false })).resolves.toBe(false);
    expect(useGameStateStore.getState().state!.narrativeSituationSession).toBeNull();
    expect(useGameStateStore.getState().state!.storyArcs![0]!.maintenance!.nextChance).not.toBeNull();
    expect(useAiStore.getState().debugEntries.some((entry) => entry.error?.includes("opening provider failed"))).toBe(true);
  });

  it("runs one serialized background Arc pass and never opens a transcript", async () => {
    const state = useGameStateStore.getState().state!;
    state.storyArcs = [createFreeStoryArcFixture(state, [0, 1])!];
    const provider = {
      complete: vi.fn(async (request: { system: string; user: string }) => {
        expect(request.system).toContain("BACKGROUND_ARC_EVOLUTION");
        const input = JSON.parse(request.user) as { request: { arcId: string; baseArcHash: string } };
        return JSON.stringify({
          version: 1,
          proposalId: "background-store-pass",
          arcId: input.request.arcId,
          baseArcHash: input.request.baseArcHash,
          outcome: "advance",
          capabilityIds: [],
          summary: "NPCs continue their own arrangement.",
        });
      }),
    };
    configureStoryProviderForTests(provider);
    await expect(useGameStateStore.getState().evolveNarrativeArcAction("clock-boundary")).resolves.toBe(true);
    // A committed arc also triggers the pre-writing pass, so the provider is hit
    // more than once. Pin the *background evolution* pass specifically — that is
    // what "one serialized pass" is about.
    const backgroundPasses = provider.complete.mock.calls.filter(
      ([request]) => request.system.includes("BACKGROUND_ARC_EVOLUTION"),
    );
    expect(backgroundPasses).toHaveLength(1);
    expect(useGameStateStore.getState().state!.storyArcs![0]!.phase).toBe(2);
    expect(useGameStateStore.getState().dialogueQueue).toEqual([]);
    const callsAfterFirst = provider.complete.mock.calls.length;
    await expect(useGameStateStore.getState().evolveNarrativeArcAction("clock-boundary")).resolves.toBe(false);
    // The rejected pass must not spend another provider call. Counted
    // relatively, because one committed pass legitimately makes two.
    expect(provider.complete.mock.calls.length).toBe(callsAfterFirst);
  });

  it("preserves walking updates during background authoring and hands its new window to the director", async () => {
    const state = useGameStateStore.getState().state!;
    state.time.date = 8;
    state.storyArcs = [createFreeStoryArcFixture(state, [0, 1])!];
    const tick = state.time.tickValue + 15;
    const canned = proposalProvider();
    const complete = vi.fn(async (request: { system: string; user: string }) => {
      if (request.system.includes("BACKGROUND_ARC_EVOLUTION")) {
        const input = JSON.parse(request.user);
        const live = structuredClone(useGameStateStore.getState().state!);
        live.time.tickValue = tick;
        live.master.location = "神社:庭";
        live.money = 9876;
        useGameStateStore.setState({ state: live });
        return JSON.stringify({ version: 1, proposalId: "walking-background", arcId: input.request.arcId,
          baseArcHash: input.request.baseArcHash, outcome: "advance", capabilityIds: [], summary: "继续安排下一次会面。" });
      }
      if (request.system.includes("局势阶段")) {
        const input = JSON.parse(request.user);
        return situationPayload(input.runtime.contextHash, "神社:境内");
      }
      return canned.complete(request);
    });
    configureStoryProviderForTests({ complete });
    await expect(useGameStateStore.getState().evolveNarrativeArcAction()).resolves.toBe(true);
    await vi.waitFor(() => expect(useGameStateStore.getState().state!.narrativeEvents).toHaveLength(1));
    const live = useGameStateStore.getState().state!;
    expect(live.time.tickValue).toBe(tick);
    expect(live.master.location).toBe("神社:庭");
    expect(live.money).toBe(9876);
    expect(live.narrativeEvents![0]!.status).toBe("scheduled");
    expect(complete.mock.calls.filter(([request]) => request.system.includes("BACKGROUND_ARC_EVOLUTION"))).toHaveLength(1);
  });

  it("automatically hands off a waiting window when another background provider releases its owner", async () => {
    const arc = pinWindow();
    const state = useGameStateStore.getState().state!;
    const other = createFreeStoryArcFixture(state, [0, 1])!;
    other.id = `${arc.id}:other`;
    state.storyArcs!.push(other);
    let failBackground!: () => void;
    const canned = proposalProvider();
    configureStoryProviderForTests({ complete: vi.fn(async (request) => {
      if (request.system.includes("BACKGROUND_ARC_EVOLUTION")) {
        return await new Promise<string>((_resolve, reject) => { failBackground = () => reject(new Error("background failed")); });
      }
      return canned.complete(request);
    }) });
    const pending = useGameStateStore.getState().evolveNarrativeArcAction();
    await vi.waitFor(() => expect(failBackground).toBeTypeOf("function"));
    useGameStateStore.getState().clearArrivalPopup();
    await Promise.resolve();
    failBackground();
    await expect(pending).resolves.toBe(false);
    await vi.waitFor(() => expect(useGameStateStore.getState().state!.narrativeEvents?.some((event) => event.arcId === arc.id)).toBe(true));
    expect(useGameStateStore.getState().dialogueQueue[0]?.owner).toBe("story");
  });

  it("publishes a continuation into the latest state and waits for L1 before its closing scene", async () => {
    await parkForRecoveryTest();
    const delayed = delayedContinuation();
    const pending = useGameStateStore.getState().continueNarrativeStoryAction();
    const current = structuredClone(useGameStateStore.getState().state!);
    (current.eventLog as any[]).push({ kind: "NARRATION", timestamp: Date.now(), text: "请求期间新增的记录" });
    useGameStateStore.setState({ state: current });
    await delayed.finish();
    await expect(pending).resolves.toBe(true);
    expect(useGameStateStore.getState().state!.eventLog.some((event) => event.kind === "NARRATION" && event.text === "请求期间新增的记录")).toBe(true);
    expect(useGameStateStore.getState().state!.storyProgram!.status).toBe("active");
    expect(useGameStateStore.getState().dialogueQueue.some((session) => session.owner === "story" && session.transcript.length > 0)).toBe(true);
    expressPendingStoryGoal();
    expect(useGameStateStore.getState().state!.storyProgram!.status).toBe("completed");
  });

  it.each(["time", "move", "abort", "disable", "reset"] as const)("rejects a late continuation after %s", async (change) => {
    await parkForRecoveryTest();
    const delayed = delayedContinuation();
    const pending = useGameStateStore.getState().continueNarrativeStoryAction();
    if (change === "abort") useGameStateStore.getState().abortStoryProgramAction();
    else if (change === "disable") useAiStore.getState().updateSettings({ narrativeEnabled: false });
    else if (change === "reset") useGameStateStore.getState().reset();
    else {
      const current = structuredClone(useGameStateStore.getState().state!);
      current.money += 73;
      if (change === "time") current.time.tickValue += 10;
      if (change === "move") current.master.location = "神社:倉庫";
      useGameStateStore.setState({ state: current });
    }
    const before = structuredClone(useGameStateStore.getState().state);
    await delayed.finish();
    await expect(pending).resolves.toBe(false);
    expect(useGameStateStore.getState().state).toEqual(before);
  });

  it("makes at most one attempt per owned action and ignores old log entries", async () => {
    await parkForRecoveryTest();
    const delayed = delayedContinuation();
    const pending = useGameStateStore.getState().continueNarrativeStoryAction();
    await expect(useGameStateStore.getState().continueNarrativeStoryAction()).resolves.toBe(false);
    await delayed.finish();
    await pending;
    await expect(useGameStateStore.getState().continueNarrativeStoryAction()).resolves.toBe(false);
    expect(delayed.complete).toHaveBeenCalledTimes(1);
    await parkForRecoveryTest();
    const state = structuredClone(useGameStateStore.getState().state!);
    if (state.storyProgram?.version === 2) delete state.storyProgram.continuationEvidence;
    (state.eventLog as any[]).push({ kind: "DIALOGUE_LINE", charaNum: 1, text: "旧对白", form: "PRINTFORML", timestamp: Date.now() });
    useGameStateStore.setState({ state });
    const unused = delayedContinuation();
    await expect(useGameStateStore.getState().continueNarrativeStoryAction()).resolves.toBe(false);
    expect(unused.complete).not.toHaveBeenCalled();
  });

  it("auto-selects and schedules a situation silently", async () => {
    configureStoryProviderForTests(proposalProvider());
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: true, autoSelect: true })).resolves.toBe(true);
    const state = useGameStateStore.getState().state!;
    // The runtime decided; no menu is left behind for anyone to answer.
    expect(state.narrativeSituationSession).toBeNull();
    expect(state.narrativeEvents).toHaveLength(1);
    expect(state.narrativeEvents![0]!.status).toBe("scheduled");
    expect(state.narrativeEvents![0]!.startCommandLabel).toBeTruthy();
    expect(useGameStateStore.getState().dialogueQueue).toEqual([]);
    expect(state.narrativeEvents![0]!.introText).toBe("灵梦请你去境内看看星空。");
  });

  it("stops at a situation menu on the first call, then schedules the story on the choice", async () => {
    const provider = proposalProvider();
    configureStoryProviderForTests(provider);
    const promise = useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false });
    useGameStateStore.setState((store) => ({ state: store.state ? { ...store.state, money: 777 } : null }));
    await expect(promise).resolves.toBe(true);

    // Stage A spends one call, writes a menu, and commits no event yet.
    expect(provider.complete).toHaveBeenCalledTimes(1);
    expect(useGameStateStore.getState().state?.money).toBe(777);
    expect(useGameStateStore.getState().state?.narrativeEvents).toEqual([]);
    const session = useGameStateStore.getState().state?.narrativeSituationSession;
    expect(session?.situations).toHaveLength(2);

    // Stage B runs only after the player picks, and spends two more calls.
    await expect(useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment")).resolves.toBe(true);
    expect(provider.complete).toHaveBeenCalledTimes(3);
    expect(useGameStateStore.getState().state?.narrativeSituationSession).toBeNull();
    expect(useGameStateStore.getState().state?.narrativeEvents).toHaveLength(1);
    expect(useGameStateStore.getState().state?.narrativeEvents?.[0]?.status).toBe("scheduled");
    expect(useGameStateStore.getState().state?.narrativeEvents?.[0]).toMatchObject({
      introText: "灵梦请你去境内看看星空。",
      objectiveText: "前往境内回应灵梦。",
      startCommandLabel: "赴境内共看星空",
    });
    expect(useGameStateStore.getState().dialogueQueue).toEqual([]);
  });

  it("runs L3 with full AI kojo replacement switched off", async () => {
    // L3 stands on its own switch: it does not depend on the shell replacing
    // authored kojo with AI.
    useAiStore.getState().updateSettings({ kojoEnabled: false, fullAiKojoEnabled: false, narrativeEnabled: true });
    const provider = proposalProvider();
    configureStoryProviderForTests(provider);
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false })).resolves.toBe(true);
    expect(useGameStateStore.getState().state?.narrativeSituationSession).not.toBeNull();
    await expect(useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment")).resolves.toBe(true);
    expect(useGameStateStore.getState().state?.narrativeEvents).toHaveLength(1);
  });

  it("declining every situation leaves no event behind", async () => {
    const provider = proposalProvider();
    configureStoryProviderForTests(provider);
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false })).resolves.toBe(true);
    expect(useGameStateStore.getState().state?.narrativeSituationSession).not.toBeNull();
    useGameStateStore.getState().dismissNarrativeSituationsAction();
    expect(useGameStateStore.getState().state?.narrativeSituationSession).toBeNull();
    expect(useGameStateStore.getState().state?.narrativeEvents).toEqual([]);
    // Declining spends nothing beyond the menu generation itself.
    expect(provider.complete).toHaveBeenCalledTimes(1);
  });

  it("keeps a generated story pending without moving its cast or publishing an opening fact", async () => {
    configureStoryProviderForTests(stagingProvider());
    const originalLocation = useGameStateStore.getState().state!.charas[1]!.location;
    await useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false });
    await useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment");
    const state = useGameStateStore.getState().state!;
    expect(state.charas[1]!.location).toBe(originalLocation);
    expect(state.narrativeEvents![0]!.status).toBe("scheduled");
    expect((state.acceptedExperiences ?? []).filter(entry => entry.kind === "story-beat")).toHaveLength(0);
  });

  it("leaves a sleeping cast undisturbed and its scheduled scene in the journal", async () => {
    const state = structuredClone(useGameStateStore.getState().state!);
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const originalLocation = state.charas[1]!.location;
    useGameStateStore.setState({ state });
    configureStoryProviderForTests(stagingProvider());
    await useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false });
    await useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment");
    const current = useGameStateStore.getState();
    expect(current.state!.charas[1]!.location).toBe(originalLocation);
    expect(current.state!.charas[1]!.state.CFLAG[CFLAG_ID.睡眠]).toBe(1);
    expect(current.dialogueQueue).toEqual([]);
    expect(current.state!.narrativeEvents![0]!.status).toBe("scheduled");
  });

  it("keeps the opening in the journal without a preview session", async () => {
    configureStoryProviderForTests(stagingProvider());
    await useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false });
    await useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment");
    const current = useGameStateStore.getState();
    expect(current.dialogueQueue).toEqual([]);
    expect(current.state!.narrativeEvents![0]!.introText).toContain("灵梦横过御币");
  });

  it("carries a manual premise through both stages without erasing an unstarted story", async () => {
    const provider = proposalProvider();
    configureStoryProviderForTests(provider);
    // Run one full round so a real unstarted story exists to be replaced.
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false })).resolves.toBe(true);
    await expect(useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment")).resolves.toBe(true);
    expect(useGameStateStore.getState().state?.narrativeEvents?.map((event) => event.status)).toEqual(["scheduled"]);
    useGameStateStore.getState().clearArrivalPopup();

    const playerIntent = "我想和灵梦调查境内出现的奇怪星光";
    const prepared = await useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: true, playerIntent, manual: true });
    expect(prepared, JSON.stringify(useAiStore.getState().debugEntries.map(({ status, error, skipReason }) => ({ status, error, skipReason })))).toBe(true);
    // The premise is carried on the menu so the post-choice stage can reuse it.
    expect(useGameStateStore.getState().state?.narrativeSituationSession?.playerIntent).toBe(playerIntent);
    // The new menu supersedes only a previous menu. The accepted first story
    // remains live while the second request is being prepared.
    expect(useGameStateStore.getState().state?.narrativeEvents?.map((event) => event.status)).toEqual(["scheduled"]);

    await expect(useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment")).resolves.toBe(true);
    // Round one spent three calls (menu, opening, graph), so round two's menu
    // is the fourth request and its opening the fifth.
    const requests = provider.complete.mock.calls.map(([request]) => JSON.parse(request.user) as { playerIntent?: string });
    expect(requests[3]?.playerIntent).toBe(playerIntent);
    expect(requests[4]?.playerIntent).toBe(playerIntent);
    const events = useGameStateStore.getState().state?.narrativeEvents ?? [];
    expect(events.map((event) => event.status)).toEqual(["scheduled", "scheduled"]);
    expect(new Set(events.map((event) => event.id)).size).toBe(2);
    // Both AI-created stories now own an Arc with a stable background,
    // including the generated 七夕 interlude.
    expect((useGameStateStore.getState().state?.storyArcs ?? []).filter((arc) => arc.status === "active")).toHaveLength(2);
  });

  it("opens a manual story after today's slot was spent, without spending one itself", async () => {
    const provider = proposalProvider();
    configureStoryProviderForTests(provider);
    // Seed round one's accepted event as resolved; it consumes today's slot.
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false })).resolves.toBe(true);
    await expect(useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment")).resolves.toBe(true);
    const spent = structuredClone(useGameStateStore.getState().state!);
    spent.narrativeEvents![0]!.status = "resolved";
    spent.narrativeEvents![0]!.program.status = "completed";
    spent.storyArcs![0]!.status = "completed";
    spent.narrativeSituationSession = null;
    useGameStateStore.setState({ state: spent, dialogueQueue: [] });
    useAiStore.getState().updateSettings({ narrativeFrequency: "sparse" });

    // Automatic pacing is now exhausted for today.
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: true, autoSelect: true })).resolves.toBe(false);

    const playerIntent = "我想和灵梦调查境内出现的奇怪星光";
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({
      allowFree: true,
      playerIntent,
      manual: true,
    })).resolves.toBe(true);
    await expect(useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment")).resolves.toBe(true);
    const events = useGameStateStore.getState().state!.narrativeEvents!;
    expect(events.map((event) => event.status)).toEqual(["resolved", "scheduled"]);
    expect(events[1]!.manual).toBe(true);
  });

  it("continues a parked story from the player's own action", async () => {
    const provider = proposalProvider();
    let continuationRounds = 0;
    const base = provider.complete;
    provider.complete = vi.fn(async (request: { system: string; user: string }) => {
      // The continuation reuses the graph protocol; answer it with a closing
      // round so the story finishes instead of chaining forever.
      const input = JSON.parse(request.user) as { runtime: { contextHash: string }; chosenSituation?: { id?: string } };
      // A continuation reuses the graph protocol tagged with our sentinel id.
      if (request.system.includes("收敛阶段") && input.chosenSituation?.id === "continuation") {
        continuationRounds += 1;
        return JSON.stringify({
          version: 2, proposalId: "cont-1", title: "后续",
          contextHash: input.runtime.contextHash,
          participantIds: [0, 1], locationIds: ["神社:境内"], factIds: [],
          startNodeId: "n", nodes: [
            { id: "n", kind: "narration", text: "你又走了回来。", nextNodeId: "t" },
            { id: "t", kind: "expression", actorId: 1, objective: "回应刚才发生的事", fallbackText: "……嗯。", nextNodeId: "e" },
            { id: "e", kind: "end", outcomeId: "closed", summary: "这段插曲告一段落。" },
          ],
        });
      }
      return base(request as never);
    }) as never;

    configureStoryProviderForTests(provider);
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false })).resolves.toBe(true);
    await expect(useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment")).resolves.toBe(true);
    // The opening is scheduled as an event; the first act runs when the player
    // chooses to start it, so no program exists yet.
    expect(useGameStateStore.getState().state?.narrativeEvents?.[0]?.status).toBe("scheduled");
    expect(useGameStateStore.getState().state?.storyProgram).toBeFalsy();

    // Park a story mid-conversation, exactly as a round boundary would leave it.
    useGameStateStore.setState((store) => {
      const next = structuredClone(store.state!);
      const program = next.narrativeEvents![0]!.program;
      next.storyProgram = {
        ...structuredClone(program),
        status: "awaiting-player",
        cursorNodeId: null,
        nodes: [],
        executedNodeIds: [],
        executedCapabilityIds: [],
        selectedChoices: {},
        capabilities: [],
        roundIndex: 1,
        rounds: [{ index: 1, outcomeId: "round-1", summary: "第一轮结束。", resolvedAtTick: next.time.tickValue, nodeIds: ["a"], narration: ["发生过一件事。"] }],
      };
      next.narrativeEvents![0]!.status = "active";
      next.narrativeEvents![0]!.program = structuredClone(next.storyProgram);
      recordStoryPlayerInteraction(next, { id: "player-action-1", targetId: 1, commandNo: 300 });
      return { state: next };
    });

    await expect(useGameStateStore.getState().continueNarrativeStoryAction()).resolves.toBe(true);
    expect(continuationRounds).toBe(1);
    // The continuation keeps its identity; only the real L1 expression releases the ending.
    expect(useGameStateStore.getState().state?.storyProgram?.status).toBe("active");
    expressPendingStoryGoal();
    expect(useGameStateStore.getState().state?.storyProgram?.status).toBe("completed");
    const finished = useGameStateStore.getState().state?.storyProgram;
    expect(finished?.version === 2 ? finished.rounds?.map((round) => round.outcomeId) : undefined).toEqual(["round-1"]);
  });

  it("marks an arrived story ready but waits for the explicit generated Act_COM opening", async () => {
    configureStoryProviderForTests(proposalProvider());
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false })).resolves.toBe(true);
    await expect(useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment")).resolves.toBe(true);
    useGameStateStore.getState().clearArrivalPopup();
    useGameStateStore.setState((store) => {
      const next = structuredClone(store.state!);
      next.time.tickValue = next.narrativeEvents![0]!.windowStartTick;
      delete next.festivalEventSession;
      delete next.outingEventSession;
      delete next.dailyEventSession;
      delete next.dateSession;
      delete next.workRuntime;
      next.worldEvents = (next.worldEvents ?? []).filter((event) => event.kind !== "banquet");
      return { state: next };
    });

    expect(useGameStateStore.getState().refreshNarrativeEventsAction("clock-window")).toBe(true);
    expect(useGameStateStore.getState().state?.storyProgram).toBeUndefined();
    const eventId = useGameStateStore.getState().state?.narrativeEvents?.[0]?.id;
    expect(eventId).toBeTruthy();
    expect(useGameStateStore.getState().startNarrativeEventAction(eventId!)).toBe(true);
    expect(useGameStateStore.getState().state?.storyProgram?.status).toBe("active");
    expect(useGameStateStore.getState().dialogueQueue[0]).toMatchObject({ owner: "story" });
    expressPendingStoryGoal();
    expect(useGameStateStore.getState().state?.storyProgram?.status).toBe("completed");
  });

  it("presents a ready story on its own once the deterministic owners clear out", async () => {
    configureStoryProviderForTests(proposalProvider());
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false })).resolves.toBe(true);
    await expect(useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment")).resolves.toBe(true);
    useGameStateStore.getState().clearArrivalPopup();
    // Move the event into its window and clear every deterministic foreground
    // owner, so the only thing left in the way is the ready story itself.
    useGameStateStore.setState((store) => {
      const next = structuredClone(store.state!);
      next.time.tickValue = next.narrativeEvents![0]!.windowStartTick;
      delete next.festivalEventSession;
      delete next.outingEventSession;
      delete next.dailyEventSession;
      delete next.dateSession;
      delete next.workRuntime;
      next.worldEvents = (next.worldEvents ?? []).filter((event) => event.kind !== "banquet");
      return { state: next };
    });
    // Promoted to ready, but not started — no golden button was clicked.
    expect(useGameStateStore.getState().refreshNarrativeEventsAction("clock-window")).toBe(true);
    expect(useGameStateStore.getState().state?.storyProgram).toBeUndefined();
    // The next settled hook presents it by itself.
    useGameStateStore.getState().clearArrivalPopup();
    await vi.waitFor(() => {
      expect(useGameStateStore.getState().state?.storyProgram?.status).toBe("active");
    });
    expect(useGameStateStore.getState().dialogueQueue[0]).toMatchObject({ owner: "story" });
    expressPendingStoryGoal();
    expect(useGameStateStore.getState().state?.storyProgram?.status).toBe("completed");
  });

  it("carries one story across days without handing it to someone who was never there", async () => {
    configureStoryProviderForTests(proposalProvider());
    // Day 1 — the director opens a story and the player walks into it.
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false })).resolves.toBe(true);
    await expect(useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment")).resolves.toBe(true);
    useGameStateStore.getState().clearArrivalPopup();
    useGameStateStore.setState((store) => {
      const next = structuredClone(store.state!);
      next.time.tickValue = next.narrativeEvents![0]!.windowStartTick;
      delete next.festivalEventSession;
      delete next.outingEventSession;
      delete next.dailyEventSession;
      delete next.dateSession;
      delete next.workRuntime;
      next.worldEvents = (next.worldEvents ?? []).filter((event) => event.kind !== "banquet");
      return { state: next };
    });
    const eventId = useGameStateStore.getState().state?.narrativeEvents?.[0]?.id;
    expect(useGameStateStore.getState().startNarrativeEventAction(eventId!)).toBe(true);
    expressPendingStoryGoal();
    const day1 = structuredClone(useGameStateStore.getState().state!);
    const told = (day1.acceptedExperiences ?? []).find((entry) => entry.kind === "story-beat");
    expect(told).toBeTruthy();
    expect(told!.participantIds).toContain(1);

    // Day 2 — 灵梦 passes one corner of it on to 萃香, who was never present.
    const day2 = structuredClone(day1);
    day2.time = {
      ...day2.time,
      dayIndex: day2.time.dayIndex + 1,
      tickValue: day2.time.tickValue + 1440,
      date: (day2.time.date ?? 1) + 1,
    };
    const relay = acceptExperience(day2.acceptedExperiences ?? [], {
      id: "exp:relay",
      schemaVersion: ACCEPTED_EXPERIENCE_SCHEMA_VERSION,
      factClass: "story-runtime",
      kind: "story-beat",
      startTick: day2.time.tickValue,
      endTick: day2.time.tickValue,
      actorIds: [2, 3],
      participantIds: [2, 3],
      locationIds: [day2.master.location],
      visibility: { participantIds: [2, 3], witnessIds: [], public: false },
      sourceIds: ["relay:2-3"],
      contextHash: "cross-day",
      payload: { summary: "灵梦向萃香转述了今晚的事。", programId: "relay", beatId: "relay:beat", outcomeId: "relay:outcome" },
    });
    expect(relay.accepted).toBe(true);
    day2.acceptedExperiences = relay.experiences;

    // 萃香 picks up what she was told and nothing else; the day-1 beat never
    // becomes hers.
    expect(getVisibleExperiences(day2.acceptedExperiences, 3).map((entry) => entry.id)).toEqual(["exp:relay"]);
    expect(selectNarrativeTopic(day2, 3)).toMatchObject({ sourceId: "exp:relay" });

    // Day 3 — replaying settles nothing twice, the record still stands, and the
    // director is not deadlocked by the story it already told.
    const replay = advanceStoryProgram(day2);
    expect(replay.state.money).toBe(day2.money);
    expect(replay.state.acceptedExperiences).toHaveLength(day2.acceptedExperiences!.length);
    expect(day2.acceptedExperiences!.map((entry) => entry.id)).toContain(told!.id);
    day2.agentRuntime!.activeRoster = [1, 2, 3];
    expect(compileNarrativeDirectorRequest(day2, { generation: 1, allowFree: true })).not.toBeNull();
  });

  it("records why a waiting story is not presenting, once per distinct blocker", async () => {
    configureStoryProviderForTests(proposalProvider());
    await expect(useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false })).resolves.toBe(true);
    await expect(useGameStateStore.getState().chooseNarrativeSituationAction("festival-moment")).resolves.toBe(true);
    useGameStateStore.getState().clearArrivalPopup();
    useGameStateStore.setState((store) => {
      const next = structuredClone(store.state!);
      next.time.tickValue = next.narrativeEvents![0]!.windowStartTick;
      delete next.festivalEventSession;
      delete next.outingEventSession;
      delete next.dailyEventSession;
      delete next.dateSession;
      delete next.workRuntime;
      next.worldEvents = (next.worldEvents ?? []).filter((event) => event.kind !== "banquet");
      return { state: next };
    });
    expect(useGameStateStore.getState().refreshNarrativeEventsAction("clock-window")).toBe(true);

    // Three deterministic sessions, so two settled hooks still leave one.
    const blocker = (id: string) => ({
      id, owner: "command" as const, priority: 100, interruptible: true, transcript: [], choice: null,
    });
    useGameStateStore.setState({ dialogueQueue: [blocker("b1"), blocker("b2"), blocker("b3")] });
    const blocked = () => useAiStore.getState().debugEntries
      .filter((entry) => entry.feature === "narrative-director" && entry.skipReason?.includes("确定性对话占用前台"));

    useGameStateStore.getState().clearArrivalPopup();
    await vi.waitFor(() => expect(blocked()).toHaveLength(1));
    expect(useGameStateStore.getState().state?.storyProgram).toBeUndefined();

    // The same blocker is not re-logged on every settled command.
    useGameStateStore.getState().clearArrivalPopup();
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue).toHaveLength(1));
    expect(blocked()).toHaveLength(1);
  });

  it("discards late output after the L3 switch is turned off", async () => {
    let resolveDirection!: (value: string) => void;
    configureStoryProviderForTests({
      complete: vi.fn((request: { user: string }) => {
        const input = JSON.parse(request.user) as { runtime: { contextHash: string; currentLocationId: string } };
        return new Promise<string>((resolve) => {
          resolveDirection = () => resolve(situationPayload(input.runtime.contextHash, input.runtime.currentLocationId));
        });
      }),
    });
    const pending = useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false });
    useAiStore.getState().updateSettings({ narrativeEnabled: false });
    resolveDirection("ignored");
    await expect(pending).resolves.toBe(false);
    expect(useGameStateStore.getState().state?.narrativeSituationSession ?? null).toBeNull();
    expect(useGameStateStore.getState().state?.narrativeEvents).toEqual([]);
  });

  it("discards the first-stage response after a day change", async () => {
    let resolveDirection!: () => void;
    configureStoryProviderForTests({
      complete: vi.fn((request: { user: string }) => {
        const input = JSON.parse(request.user) as { runtime: { contextHash: string; currentLocationId: string } };
        return new Promise<string>((resolve) => {
          resolveDirection = () => resolve(situationPayload(input.runtime.contextHash, input.runtime.currentLocationId));
        });
      }),
    });
    const pending = useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false });
    useGameStateStore.setState((store) => {
      const next = structuredClone(store.state!);
      next.time.dayIndex += 1;
      next.time.tickValue += 1440;
      return { state: next };
    });
    resolveDirection();
    await expect(pending).resolves.toBe(false);
    expect(useGameStateStore.getState().state?.narrativeEvents).toEqual([]);
  });

  it("cancels a late response on game reset", async () => {
    let resolveDirection!: () => void;
    configureStoryProviderForTests({
      complete: vi.fn((request: { user: string }) => {
        const input = JSON.parse(request.user) as { runtime: { contextHash: string; currentLocationId: string } };
        return new Promise<string>((resolve) => {
          resolveDirection = () => resolve(situationPayload(input.runtime.contextHash, input.runtime.currentLocationId));
        });
      }),
    });
    const pending = useGameStateStore.getState().runNarrativeDirectorAction({ allowFree: false });
    useGameStateStore.getState().reset();
    resolveDirection();
    await expect(pending).resolves.toBe(false);
    expect(useGameStateStore.getState().state).toBeNull();
  });
});
