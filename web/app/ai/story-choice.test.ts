// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import { useAiStore } from "./store.js";
import { configureAiProviderForTests, resetAiKojoRuntimeForTests } from "./kojo-runtime.js";
import { configureIntent } from "../../../modernization/runtime/intent/apply-intent.js";
import type { DialogueRouter } from "../../../modernization/runtime/kojo/types.js";
import { createFreeStoryArcFixture } from "../../../modernization/runtime/story/fixtures-v2.js";
import { compileStoryInteractionRequest, recordStoryInteraction, storyInteractionGrants } from "../../../modernization/runtime/story/interaction-progress.js";
import { CFLAG_ID, BASE_ID } from "../../../modernization/runtime/state/settlement.js";
import { cloneGameState } from "../../../modernization/runtime/state/game-state.js";
import { archivedCharacterBlocks, awaitMemoryCommits } from "./memory-archive.js";
import * as memoryStorage from "../ipc/memory-archive-storage.js";
import type { AiCompletionRequest } from "./types.js";
import { bindStoryChoice } from "./story-choice.js";
import { compileRuntimeCapabilityOptions, compileNarrativeSnapshot } from "../../../modernization/runtime/story/snapshot.js";
import { compileStoryGraphProposalV2 } from "../../../modernization/runtime/story/compiler.js";
import { issueHookGrant } from "../../../modernization/runtime/story/dialogue-hook.js";

const label = "先不急着分辨谁对谁错，在草席旁蹲下来，看看被压坏的边角；再请她指一指，究竟是哪一处最让她舍不得。";
const otherLabel = "把声音放低，先请她把刚才没说完的那半句话讲完。";
const answer = "她指了指席边松开的草绳，语气终于缓和了一些。";
const otherAnswer = "她沉默片刻，重新讲起刚才的争执。";
const branches = [{ label, effects: { 好感: 4, 愤怒: -11 }, lines: [{ text: answer, form: "PRINTFORMDL" }] },
  { label: "先把草席卷起来，找张凳子坐。", lines: [{ text: "也行。", form: "PRINTFORML" }] },
  { label: otherLabel, lines: [{ text: otherAnswer, form: "PRINTFORMDL" }] }];

beforeEach(() => {
  window.localStorage.clear();
  useGameStateStore.getState().reset();
  resetAiKojoRuntimeForTests();
  useAiStore.getState().updateSettings({ enabled: true, narrativeEnabled: true,
    baseUrl: "http://127.0.0.1:11434/v1", model: "test", timeoutMs: 10000,
    relationshipChangesEnabled: false, dialogueActionsEnabled: false });
  useAiStore.getState().updateCharacterProfile(1, { enabled: true });
  configureIntent({ dialogueRouter: { collect: () => [], resolveEventKojo: () => [],
    collectDetailed: () => ({ status: "not-authored", lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] }) } as unknown as DialogueRouter });
  const state = buildInitialState(100);
  state.charas[1]!.location = state.master.location;
  state.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
  state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
  state.charas[1]!.state.BASE[BASE_ID.憤怒] = 50;
  state.charas[1]!.state.MAXBASE[BASE_ID.憤怒] = 1000;
  state.agentRuntime!.settings.masterEnabled = true;
  state.storyArcs = [createFreeStoryArcFixture(state, [0, 1])!];
  expect(storyInteractionGrants(state, 1)).toHaveLength(1);
  state.narrativeHooks = [{ version: 1, id: "hook:current", storyId: "current-program", sceneId: "current-scene",
    speakerId: 1, revision: 1, priority: 20, objective: "说清草席受损后想先处理什么", guard: {}, factIds: [],
    status: "pending", completion: { kind: "expression" } }];
  useGameStateStore.setState({ state });
});
afterEach(async () => {
  await awaitMemoryCommits();
  vi.restoreAllMocks();
  useGameStateStore.getState().reset();
  resetAiKojoRuntimeForTests();
});

async function reply(route: "chat" | "command" = "chat", mode: "story" | "plain" | "omitted" | "foreign" = "story") {
  const arcId = useGameStateStore.getState().state!.storyArcs![0]!.id;
  const provider = { complete: vi.fn(async (request: AiCompletionRequest) => {
    expect(request.system).toContain("不能每轮都列选项");
    expect(request.system).toContain("不必凑成赞成/反对");
    return JSON.stringify({ lines: [{ text: "这草席的边角都散开了，你也看看吧。", form: "PRINTFORML" }],
      hookResult: { hookId: "hook:current", revision: 1, disposition: "raise", lineIds: ["reply:0"] },
      ...(mode !== "omitted" ? { choice: { options: branches,
        ...(mode !== "plain" ? { storyArcId: mode === "foreign" ? "unknown:arc" : arcId } : {}) } } : {}) });
  }) };
  configureAiProviderForTests(provider);
  if (route === "chat") expect(useGameStateStore.getState().startAiChatAction(1, "先说说眼下的事情。" )).toBe(true);
  else useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
  await vi.waitFor(() => {
    const session = useGameStateStore.getState().dialogueQueue[0];
    expect(session).toBeDefined();
    expect(session!.aiRequestId).toBeUndefined();
  });
  return { provider, session: useGameStateStore.getState().dialogueQueue[0]!, arcId };
}
function pickedLines() { return [{ kind: "DIALOGUE_LINE" as const, timestamp: 1, charaNum: 1, text: answer, form: "PRINTFORMDL" as const }]; }

describe("L1 current-story action choices", () => {
  it("accepts a free reply inside the existing menu and records only the live exchange", async () => {
    const { session } = await reply("command");
    const text = "「我来缝这边，你帮我拉住另一头好吗？」";
    const complete = vi.fn(async (request: AiCompletionRequest) => {
      expect(request.user).toContain(text);
      expect(request.user).toContain("这草席的边角都散开了");
      expect(request.user).not.toContain(otherLabel);
      return JSON.stringify({ lines: [{ text: "我拉着呢，你慢慢来。", form: "PRINTFORML" }] });
    });
    configureAiProviderForTests({ complete });
    const submit = useGameStateStore.getState().appendAiChatBranchAction;
    expect(await submit(session.id, "  ")).toBe(false);
    expect(await submit(session.id, "字".repeat(201))).toBe(false);
    expect(await submit(session.id, text)).toBe(true);
    expect(await submit(session.id, text)).toBe(false);
    expect(complete).toHaveBeenCalledTimes(1);
    const live = useGameStateStore.getState();
    expect(live.dialogueQueue[0]?.transcript.slice(-2)).toMatchObject([{ charaNum: 0, text }, { charaNum: 1, text: "我拉着呢，你慢慢来。" }]);
    expect(JSON.stringify(live.dialogueQueue)).not.toContain(otherLabel);
    const evidence = compileStoryInteractionRequest(live.state!, live.state!.storyArcs![0]!)!.evidence;
    expect(JSON.stringify(evidence)).toContain(text);
    expect(JSON.stringify(evidence)).not.toContain(otherAnswer);
    expect(JSON.stringify(archivedCharacterBlocks(live.state!.agentRuntime!, 1))).toContain(text);
  });

  it("keeps the menu after a failed reply and rejects late results after leaving it", async () => {
    const { session } = await reply();
    const submit = useGameStateStore.getState().appendAiChatBranchAction;
    configureAiProviderForTests({ complete: async () => "invalid" });
    expect(await submit(session.id, "我想再看看。")).toBe(false);
    expect(useGameStateStore.getState().dialogueQueue[0]).toBe(session);
    let finish!: (value: string) => void;
    configureAiProviderForTests({ complete: () => new Promise<string>(resolve => { finish = resolve; }) });
    const pending = submit(session.id, "我想再看看。");
    await vi.waitFor(() => expect(finish).toBeDefined());
    expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeTruthy();
    expect(await submit(session.id, "重复输入")).toBe(false);
    expect(await submit(session.id, label, pickedLines())).toBe(false);
    useGameStateStore.setState({ dialogueQueue: [] });
    finish(JSON.stringify({ lines: [{ text: "好的。", form: "PRINTFORML" }] }));
    expect(await pending).toBe(false);
    expect(useGameStateStore.getState().dialogueQueue).toHaveLength(0);
  });
  it("registers a real selected response as continuation evidence only on the matching parked program", async () => {
    const { session, arcId } = await reply("command");
    const state = useGameStateStore.getState().state!;
    const context = compileNarrativeSnapshot(state, [], [0, 1]);
    const result = compileStoryGraphProposalV2({ version: 2, proposalId: "parked", title: "手边的草席",
      contextHash: context.snapshot.contextHash, participantIds: [0, 1], locationIds: [state.master.location], factIds: [],
      startNodeId: "talk", nodes: [{ id: "talk", kind: "dialogue-hook", actorId: 1,
        objective: "问问对方怎么看", nextNodeId: "end" },
      { id: "end", kind: "end", outcomeId: "later", summary: "等待答复。", continues: true }] },
      context, { createdAtTick: state.time.tickValue, arcId });
    if (!result.accepted) throw Error(result.diagnostics.join());
    state.storyProgram = { ...result.program, status: "awaiting-player", nodes: [], startNodeId: "", cursorNodeId: null, roundIndex: 1 };
    expect(await useGameStateStore.getState().appendAiChatBranchAction(session.id, label, pickedLines())).toBe(true);
    expect(useGameStateStore.getState().state!.storyProgram).toMatchObject({
      selectedChoices: {}, continuationEvidence: { summary: label, roundIndex: 1, targetId: 1 },
    });
  });

  it("binds options to the actual L3 hook without requiring the model to repeat its Arc ID", () => {
    const state = useGameStateStore.getState().state!;
    const arcId = state.storyArcs![0]!.id;
    const context = compileNarrativeSnapshot(state, compileRuntimeCapabilityOptions(state, [0, 1]), [0, 1]);
    const graph = compileStoryGraphProposalV2({ version: 2, proposalId: "scene:current", title: "草席旁",
      contextHash: context.snapshot.contextHash, participantIds: [0, 1], locationIds: [state.master.location], factIds: [],
      startNodeId: "current-scene", nodes: [{ id: "current-scene", kind: "dialogue-hook", actorId: 1,
        objective: "说清草席受损后想先处理什么", nextNodeId: "end" },
      { id: "end", kind: "end", outcomeId: "later", summary: "等待下一次现场变化", continues: true }] }, context,
    { createdAtTick: state.time.tickValue, arcId });
    expect(graph.accepted, graph.diagnostics.join()).toBe(true);
    if (!graph.accepted) throw Error("Invalid test scene");
    state.storyProgram = graph.program;
    state.narrativeHooks![0]!.storyId = graph.program.id;
    const hookGrant = issueHookGrant(state, 1, 300, "command:local")!;
    expect(hookGrant).not.toBeNull();
    const bound = bindStoryChoice(state, { requestId: "local", target: 1, hookGrant,
      storyGrants: storyInteractionGrants(state, 1) }, [{ text: "先看看席边吧。", form: "PRINTFORML",
      aiChoice: { options: branches.map(option => ({ ...option, lines: option.lines.map(line => ({ ...line, form: "PRINTFORMDL" as const })) })) } }]);
    expect(bound.grant?.arcId).toBe(arcId);
    expect(bound.lines[0]?.aiChoice?.storyArcId).toBe(arcId);
  });
  it.each(["chat", "command"] as const)("publishes only the chosen action and feeds it back to L3 (%s)", async route => {
    const { provider, session } = await reply(route);
    expect(session.storyChoiceGrant).toBeDefined();
    const before = cloneGameState(useGameStateStore.getState().state!);
    expect(before.storyArcs![0]!.maintenance!.interaction!.pending).toBe(false);
    expect(await useGameStateStore.getState().appendAiChatBranchAction(session.id, label, pickedLines())).toBe(true);
    const live = useGameStateStore.getState().state!;
    expect(live.storyArcs![0]!.maintenance!.interaction!.pending).toBe(true);
    const assessment = compileStoryInteractionRequest(live, live.storyArcs![0]!)!;
    expect(JSON.stringify(assessment.evidence)).toContain(label);
    expect(JSON.stringify(assessment.evidence)).not.toContain(otherAnswer);
    const transcript = useGameStateStore.getState().dialogueQueue[0]!.transcript;
    expect(transcript.some(e => e.kind === "DIALOGUE_LINE" && e.charaNum === 0 && e.text === label)).toBe(true);
    expect(transcript.some(e => e.kind === "DIALOGUE_LINE" && e.aiChoice)).toBe(false);
    expect(transcript.some(e => e.kind === "DIALOGUE_LINE" && e.text === answer)).toBe(true);
    expect(JSON.stringify(archivedCharacterBlocks(live.agentRuntime!, 1))).not.toContain(otherAnswer);
    expect(await useGameStateStore.getState().appendAiChatBranchAction(session.id, label, pickedLines())).toBe(false);
    expect(live.time).toEqual(before.time);
    expect(live.money).toBe(before.money);
    expect(live.master.location).toBe(before.master.location);
    const expected = before.charas[1]!.state;
    const first = provider.complete.mock.calls[0]![0].choiceDiagonal;
    expect([0, 1]).toContain(first);
    const flags = expected.CFLAG;
    flags[CFLAG_ID.好感度] = (flags[CFLAG_ID.好感度] ?? 0) + 4;
    flags[CFLAG_ID.信頼度] ??= 0;
    // COM300 may already have calmed the speaker before the menu opened.
    const anger = expected.BASE[BASE_ID.憤怒] ?? 0;
    if (anger > 0) expected.BASE[BASE_ID.憤怒] = Math.max(0, anger - 11);
    const receipt = anger > 0 ? `好感+4 · 愤怒-${Math.min(anger, 11)}` : "好感+4";
    expect(transcript.at(-1)).toMatchObject({ kind: "NARRATION", text: receipt });
    if (route === "chat") expect(receipt).toBe("好感+4 · 愤怒-11");
    expect(live.charas[1]!.state).toEqual(expected);
    expect(provider.complete).toHaveBeenCalledTimes(1); // Reading still owns the foreground.
  });

  it("does not settle the listed effects when the player types the exact label", async () => {
    const { session } = await reply();
    const get = useGameStateStore.getState;
    const before = cloneGameState(get().state!);
    configureAiProviderForTests({ complete: async () => JSON.stringify({ lines: [{ text: "我指给你看。" }] }) });
    expect(await get().appendAiChatBranchAction(session.id, label)).toBe(true);
    expect(get().state!.charas[1]!.state).toEqual(before.charas[1]!.state);
    expect(get().state!.aiRelationshipLedger).toEqual(before.aiRelationshipLedger);
  });

  it("records a selected contribution with L2 disabled", async () => {
    useGameStateStore.getState().state!.agentRuntime!.settings.masterEnabled = false;
    const { session } = await reply();
    const favor = () => useGameStateStore.getState().state!.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0;
    const before = favor();
    expect(await useGameStateStore.getState().appendAiChatBranchAction(session.id, label, pickedLines())).toBe(true);
    expect(favor()).toBe(before + 4);
    expect(useGameStateStore.getState().state!.charas[1]!.state.BASE[BASE_ID.憤怒]).toBe(39);
    expect(useGameStateStore.getState().state!.storyArcs![0]!.maintenance!.interaction!.pending).toBe(true);
  });

  it("keeps story choices available when the optional relationship route is enabled", async () => {
    useGameStateStore.getState().state!.narrativeHooks = [];
    useAiStore.getState().updateSettings({ relationshipChangesEnabled: true });
    const { session, provider } = await reply();
    expect(provider.complete.mock.calls[0]![0].system).toContain("仍可按原合同生成 choice");
    expect(session.storyChoiceGrant).toBeDefined();
    expect(await useGameStateStore.getState().appendAiChatBranchAction(session.id, label, pickedLines())).toBe(true);
  });

  it.each(["plain", "omitted", "foreign"] as const)("does not force or falsely bind a choice (%s)", async mode => {
    const { session } = await reply("chat", mode);
    expect(session.storyChoiceGrant).toBeUndefined();
    expect(session.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.aiChoice)).toBe(mode === "plain");
    expect(session.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.text.includes("草席"))).toBe(true);
    expect(useGameStateStore.getState().state!.storyArcs![0]!.maintenance!.interaction!.pending).toBe(false);
    if (mode === "plain") {
      expect(await useGameStateStore.getState().appendAiChatBranchAction(session.id, label, pickedLines())).toBe(true);
      expect(useGameStateStore.getState().state!.storyArcs![0]!.maintenance!.interaction!.pending).toBe(false);
    }
  });

  it("rejects forged branch content and stale story revisions", async () => {
    const { session } = await reply();
    expect(await useGameStateStore.getState().appendAiChatBranchAction(session.id, label, [{ ...pickedLines()[0]!, text: "凭空修好了。" }])).toBe(false);
    const next = cloneGameState(useGameStateStore.getState().state!);
    recordStoryInteraction(next, { id: "other:reply", sessionId: "other:session", speakerId: 1, commandNo: 19986, lines: [{ text: "再等等。" }] });
    useGameStateStore.setState({ state: next });
    const before = JSON.stringify(next);
    expect(await useGameStateStore.getState().appendAiChatBranchAction(session.id, label, pickedLines())).toBe(false);
    expect(JSON.stringify(useGameStateStore.getState().state)).toBe(before);
    expect(useGameStateStore.getState().dialogueQueue[0]!.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.aiChoice)).toBe(false);
  });

  it("releases an obsolete menu when L3 is disabled without recording a choice", async () => {
    const { session } = await reply();
    const before = JSON.stringify(useGameStateStore.getState().state);
    useAiStore.getState().updateSettings({ narrativeEnabled: false });
    expect(await useGameStateStore.getState().appendAiChatBranchAction(session.id, label, pickedLines())).toBe(false);
    expect(useGameStateStore.getState().dialogueQueue[0]!.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.aiChoice)).toBe(false);
    expect(JSON.stringify(useGameStateStore.getState().state)).toBe(before);
  });

  it("leaves the menu and story untouched when choice publication fails", async () => {
    const { session } = await reply();
    const before = JSON.stringify(useGameStateStore.getState().state);
    const save = vi.spyOn(memoryStorage, "persistMemoryBlock").mockRejectedValue(new Error("disk full"));
    expect(await useGameStateStore.getState().appendAiChatBranchAction(session.id, label, pickedLines())).toBe(false);
    expect(JSON.stringify(useGameStateStore.getState().state)).toBe(before);
    expect(useGameStateStore.getState().dialogueQueue[0]).toBe(session);
    save.mockRestore();
    expect(await useGameStateStore.getState().appendAiChatBranchAction(session.id, label, pickedLines())).toBe(true);
  });

  it("does not commit a late selected branch after its owner has closed", async () => {
    const { session } = await reply();
    const persist = memoryStorage.persistMemoryBlock;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const save = vi.spyOn(memoryStorage, "persistMemoryBlock").mockImplementation(async block => {
      await gate;
      await persist(block);
    });
    const result = useGameStateStore.getState().appendAiChatBranchAction(session.id, label, pickedLines());
    try {
      await vi.waitFor(() => expect(save).toHaveBeenCalled());
      useAiStore.getState().updateSettings({ narrativeEnabled: false });
      useGameStateStore.getState().clearArrivalPopup();
    } finally { release(); }
    expect(await result).toBe(false);
    expect(useGameStateStore.getState().dialogueQueue).toEqual([]);
    expect(useGameStateStore.getState().state!.storyArcs![0]!.maintenance!.interaction!.pending).toBe(false);
  });

  it("keeps partial menus inert until the complete reply is published", async () => {
    const arcId = useGameStateStore.getState().state!.storyArcs![0]!.id;
    const document = JSON.stringify({ lines: [{ text: "你想先看看席边吗？" }],
      hookResult: { hookId: "hook:current", revision: 1, disposition: "raise", lineIds: ["reply:0"] },
      choice: { storyArcId: arcId, options: branches } });
    let finish!: (raw: string) => void;
    let partial!: (raw: string) => void;
    configureAiProviderForTests({ complete: (_request, _signal, onPartial) => new Promise(resolve => {
      finish = resolve; partial = onPartial!;
    }) });
    expect(useGameStateStore.getState().startAiChatAction(1, "先看看眼下。" )).toBe(true);
    partial(document);
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.text.includes("席边"))).toBe(true));
    const pending = useGameStateStore.getState().dialogueQueue[0]!;
    expect(pending.storyChoiceGrant).toBeUndefined();
    expect(pending.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.aiChoice)).toBe(false);
    expect(await useGameStateStore.getState().appendAiChatBranchAction(pending.id, label, pickedLines())).toBe(false);
    finish(document);
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.storyChoiceGrant?.arcId).toBe(arcId));
  });
});
