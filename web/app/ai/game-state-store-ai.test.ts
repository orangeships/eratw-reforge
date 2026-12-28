// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { configureIntent, currentIntentDeps } from "../../../modernization/runtime/intent/apply-intent.js";
import { CommandCatalog } from "../../../modernization/runtime/command/catalog.js";
import { cloneGameState } from "../../../modernization/runtime/state/game-state.js";
import { ABL_ID, BASE_ID, CFLAG_ID, FLAG_ID, MARK_ID, TALENT_ID, TCVAR_ID, advanceTimeTicks } from "../../../modernization/runtime/state/settlement.js";
import { sceneDuringCommand } from "../state/dialogue-session.js";
import { allDishes, setDishMenu, type DishEntry } from "../../../modernization/runtime/state/dish-menu.js";
import * as scheduler from "../../../modernization/runtime/world/scheduler.js";
import { ensureCognitiveState } from "../../../modernization/runtime/agent/index.js";
import type { DialogueRouter } from "../../../modernization/runtime/kojo/types.js";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import {
  configureAiProviderForTests,
  resetAiKojoRuntimeForTests,
  resetWitnessDailyCountsForTests,
} from "./kojo-runtime.js";
import { useAiStore } from "./store.js";
import { formatCompletionPrompt } from "./completion-messages.js";
import { publishReplyMenu } from "./fixtures/reply-menu.js";
import { compileAgentActionOffers } from "../../../modernization/runtime/agent/action-offers.js";
import type { AiCompletionRequest } from "./types.js";
import { archivedCharacterBlocks, awaitMemoryCommits, playerDialogues } from "./memory-archive.js";
import * as memoryStorage from "../ipc/memory-archive-storage.js";
import lostBook from "../../../modernization/storylets/lost-book.storylet.json";

const NOT_AUTHORED_ROUTER = {
  collect: () => [],
  resolveEventKojo: () => [],
  collectDetailed: () => ({
    status: "not-authored" as const,
    lines: [],
    effects: [],
    unsupportedPredicates: [],
    unsupportedEffects: [],
    diagnostics: [],
  }),
} as unknown as DialogueRouter;

const AUTHORED_ROUTER = {
  collect: () => [{ text: "原作者口上。", form: "PRINTFORML" }],
  resolveEventKojo: () => [],
  collectDetailed: () => ({
    status: "resolved" as const,
    lines: [{ text: "原作者口上。", form: "PRINTFORML" as const }],
    effects: [],
    unsupportedPredicates: [],
    unsupportedEffects: [],
    diagnostics: [],
  }),
} as unknown as DialogueRouter;

describe("game-state store realtime AI command dialogue", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useGameStateStore.getState().reset();
    resetAiKojoRuntimeForTests();
    useAiStore.getState().updateSettings({
      enabled: true,
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "test-model",
      timeoutMs: 10_000,
      fullAiKojoEnabled: false,
    });
    configureIntent({ dialogueRouter: NOT_AUTHORED_ROUTER });
    const state = buildInitialState(100);
    state.charas[1]!.location = state.master.location;
    useGameStateStore.setState({ state });
  });

  it.each(["self", "target"])("routes item-use to %s and voices only the NPC recipient", async recipient => {
    const store = useGameStateStore.getState;
    store().state!.items = { 501: 2 };
    const complete = vi.fn(async () => JSON.stringify({ lines: [{ text: "好多了，谢谢你。" }] }));
    configureAiProviderForTests({ complete });
    store().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 490 });
    expect(store().pendingPrompt?.spec.question).toContain("给谁");
    store().resolvePromptAnswer({ kind: "pick_one", value: recipient });
    expect(store().pendingPrompt?.target).toBe(recipient === "self" ? 0 : 1);
    store().resolvePromptAnswer({ kind: "pick_one", value: "use:501" });
    await vi.waitFor(() => expect(store().state!.items?.[501]).toBe(1));
    expect(complete).toHaveBeenCalledTimes(recipient === "self" ? 0 : 1);
    if (recipient === "target") {
      expect(JSON.stringify(complete.mock.calls)).toContain("刚刚给你使用了道具");
      expect(JSON.stringify(complete.mock.calls)).toContain(`给${store().state!.charas[1]!.callName}使用了`);
      expect(store().dialogueQueue[0]?.transcript).toEqual(expect.arrayContaining([expect.objectContaining({ charaNum: 1, text: "好多了，谢谢你。" })]));
    }
  });
  it.each(["give", "pocket"])("uses COM490 to %s a personal item with a matching response", async mode => {
    const get = useGameStateStore.getState;
    const s = get().state!, npc = s.charas[1]!;
    npc.state.CFLAG[CFLAG_ID.睡眠] = 0;
    npc.state.BASE[BASE_ID.体力] = 100;
    npc.state.MAXBASE[BASE_ID.体力] = 1000;
    s.items = mode === "give" ? { 501: 1 } : {};
    s.npcItems = mode === "give" ? {} : { 1: { 501: 1 } };
    const complete = vi.fn(async () => JSON.stringify({ lines: [{ text: "谢谢你。" }] }));
    configureAiProviderForTests({ complete });
    get().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 490 });
    expect(get().pendingPrompt?.spec.options.some(o => o.id === mode)).toBe(true);
    get().resolvePromptAnswer({ kind: "pick_one", value: mode });
    expect(get().pendingPrompt?.spec.options[0]?.label).toContain("营养饮料 ×1");
    get().resolvePromptAnswer({ kind: "pick_one", value: mode + ":501" });
    await vi.waitFor(() => expect(get().state!.npcItems?.[1]?.[501] ?? 0).toBe(mode === "give" ? 1 : 0));
    expect(get().state!.items?.[501]).toBeUndefined();
    expect(get().state!.charas[1]!.state.BASE[BASE_ID.体力]).toBe(mode === "give" ? 100 : 300);
    expect(complete).toHaveBeenCalledOnce();
    expect(JSON.stringify(complete.mock.calls)).toContain(mode === "give" ? "刚收下玩家" : "使用了自己随身的物品");
  });

  function readyBattle() {
    const state = useGameStateStore.getState().state!;
    for (const slot of [state.master, state.charas[1]!]) {
      slot.location = "神社:境内";
      slot.state.BASE[BASE_ID.体力] = 2000;
      slot.state.BASE[BASE_ID.気力] = 2000;
      slot.state.ABL[ABL_ID.战斗能力] = 4;
    }
    return state;
  }

  it("keeps the cooking helper and finished dish on a failed response", async () => {
    const store = useGameStateStore.getState;
    const state = readyBattle();
    const oldMenu = Object.fromEntries(allDishes().map(d => [d.no, d]));
    const data = await import("../game/dishes.bundle.json");
    setDishMenu({ dishes: data.default.dishes as unknown as Record<string, DishEntry> });
    try {
      state.master.location = state.charas[1]!.location = "神社:厨房";
      state.items = { 81: 2 };
      let prompt = "";
      configureAiProviderForTests({ complete: async request => { prompt = request.system; return "bad json"; } });
      store().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 413 });
      store().resolvePromptAnswer({ kind: "pick_sequence", values: ["type:1", "dish:101", "ingredient:81", "drug:0", "additive:0", "commit:yes"] });
      await vi.waitFor(() => expect(store().dialogueQueue[0]?.aiRequestId).toBeUndefined());
      expect(prompt).toContain("刚一起做好了");
      expect(store().dialogueQueue[0]?.transcript[0]).toMatchObject({ kind: "DIALOGUE_LINE", charaNum: 1, text: expect.stringContaining("做好了") });
      expect(store().state!.items![81]).toBe(1);
    } finally { setDishMenu({ dishes: oldMenu }); }
  });

  it.each(["offline", "success", "gated", "authored", "disabled"])("preserves the correct COM483 response before quick frames (%s)", async mode => {
    const store = useGameStateStore.getState;
    const state = readyBattle();
    state.items = { 25: 1 };
    state.bugCage = [{ id: "private-id", bugNum: 88, rank: 20, gType: false, xType: false, caughtDay: 0, location: state.master.location }];
    if (mode === "gated") configureIntent({ dialogueRouter: { ...NOT_AUTHORED_ROUTER,
      collectDetailed: (...args) => ({ ...NOT_AUTHORED_ROUTER.collectDetailed!(...args), status: "gated" }) } });
    if (mode === "authored") configureIntent({ dialogueRouter: AUTHORED_ROUTER });
    if (mode === "disabled") useAiStore.getState().updateSettings({ enabled: false });
    let prompt = "";
    configureAiProviderForTests({ complete: async request => {
      prompt = request.system;
      if (mode === "offline") throw new Error("offline");
      return JSON.stringify({ lines: [{ text: "你的虫子很厉害。" }] });
    } });
    store().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 483 });
    store().resolvePromptAnswer({ kind: "pick_one", value: "quick" });
    await vi.waitFor(() => expect(store().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    const events = store().dialogueQueue[0]!.transcript;
    const lines = events.filter(e => e.kind === "DIALOGUE_LINE");
    expect(lines).toHaveLength(mode === "gated" ? 0 : 1);
    if (mode === "success" || mode === "offline") expect(prompt).toContain("斗虫已经结束");
    else expect(prompt).toBe("");
    if (mode === "success") expect(lines[0]?.text).toBe("你的虫子很厉害。");
    if (mode === "authored") expect(lines[0]?.text).toBe("原作者口上。");
    const frame = events.findIndex(e => e.kind === "NARRATION" && e.surface === "bug-report");
    expect(frame).toBeGreaterThan(0);
    if (lines.length) expect(events.indexOf(lines[0]!)).toBeLessThan(frame);
    expect(store().state!.time.tickValue).toBe(state.time.tickValue + 60);
  });

  it("settles once even if the transport ignores abort after returning from battle", async () => {
    const state = readyBattle();
    const store = useGameStateStore.getState;
    useAiStore.getState().updateSettings({ timeoutMs: 1000 });
    configureAiProviderForTests({ complete: () => new Promise(() => {}) });
    expect(store().startDanmakuBattleAction(480, 1)).toBe(true);
    store().finishDanmakuBattleAction("defeat", 0);
    expect(store().dialogueQueue[0]?.aiRequestId).toBeTruthy();
    await vi.waitFor(() => expect(store().dialogueQueue[0]?.aiRequestId).toBeUndefined(), { timeout: 3000 });
    expect(store().dialogueQueue[0]?.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.charaNum === 1)).toBe(true);
    expect(store().state!.time.tickValue).toBe(state.time.tickValue + 60);
  });

  it("hands a lost duel and forced rest to the opponent with the correct subject", async () => {
    const state = readyBattle();
    const store = useGameStateStore.getState;
    state.master.callName = "伊川";
    state.master.state.BASE[BASE_ID.体力] = 500;
    state.master.state.MAXBASE[BASE_ID.体力] = 2000;
    state.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
    const star = state.charas[7]!;
    star.callName = "斯塔";
    star.location = state.master.location;
    star.state = structuredClone(state.charas[1]!.state);
    let prompt = "";
    configureAiProviderForTests({ complete: async request => {
      prompt = request.system;
      return JSON.stringify({ lines: [{ text: "伊川，先坐下来歇一歇。" }] });
    } });
    expect(store().startDanmakuBattleAction(480, 7)).toBe(true);
    store().finishDanmakuBattleAction("defeat", 0);
    await vi.waitFor(() => expect(store().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    expect(store().state?.sleepSession?.forced).toBe(true);
    expect(prompt).toContain("胜者是斯塔，败者是伊川");
    expect(prompt).toContain("体力耗尽、撑不住的是玩家伊川");
    expect(store().dialogueQueue[0]?.transcript[0]).toMatchObject({ kind: "DIALOGUE_LINE", charaNum: 7 });
  });

  it("returns from a duel into the command stream and keeps the speaker through the last line", async () => {
    const before = readyBattle();
    const store = useGameStateStore.getState;
    let finish!: (text: string) => void;
    configureAiProviderForTests({ complete: () => new Promise(resolve => { finish = resolve; }) });
    expect(store().startDanmakuBattleAction(480, 1)).toBe(true);
    const movement = vi.spyOn(scheduler, "reprojectSchedules").mockImplementationOnce(state => {
      state.charas[1]!.location = "神社:居間";
      return [
        { kind: "NARRATION", presentation: "ambient", timestamp: 1, text: "灵梦回到了居间。" },
        { kind: "DIALOGUE_LINE", charaNum: 2, timestamp: 2, text: "我回来了！" },
      ];
    });
    try {
      store().finishDanmakuBattleAction("defeat", 0);
    } finally {
      movement.mockRestore();
    }
    expect(store().state?.danmakuBattle).toBeNull();
    expect(store().dialogueQueue[0]).toMatchObject({ owner: "command", aiCharaNum: 1, aiSettlesCommand: true });
    expect(store().state?.time.tickValue).toBe(before.time.tickValue);
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    finish(JSON.stringify({ lines: [{ text: "刚才最后那一招，你躲得还挺漂亮的。" }] }));
    await vi.waitFor(() => expect(store().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    const session = store().dialogueQueue[0]!;
    expect(session.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.text.includes("最后那一招"))).toBe(true);
    expect(session.transcript.some(e => e.kind === "NARRATION" && e.text.includes("输掉"))).toBe(true);
    expect(store().state!.time.tickValue).toBe(before.time.tickValue + 60);
    const reading = sceneDuringCommand(store().state!, session.commandScene);
    expect(reading.charas[1]!.location).toBe("神社:境内");
    expect(reading.eventLog.some(e => "text" in e && e.text === "灵梦回到了居间。")).toBe(false);
    expect(session.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.charaNum === 2)).toBe(false);
    expect(store().state!.charas[1]!.location).toBe("神社:居間");
    store().clearArrivalPopup();
    expect(store().dialogueQueue[0]?.transcript[0]).toMatchObject({ text: "我回来了！" });
  });

  it("opens the training reply on return and aborting practice emits nothing", () => {
    const before = readyBattle();
    const store = useGameStateStore.getState;
    configureIntent({ dialogueRouter: AUTHORED_ROUTER });
    expect(store().startDanmakuBattleAction(411, 1)).toBe(true);
    store().finishDanmakuBattleAction("aborted", 0);
    expect(store().dialogueQueue).toHaveLength(0);
    expect(store().startDanmakuBattleAction(411, 1)).toBe(true);
    store().finishDanmakuBattleAction("complete", 0);
    expect(store().dialogueQueue[0]?.owner).toBe("command");
    expect(store().dialogueQueue[0]?.transcript.filter(e => e.kind === "DIALOGUE_LINE" && e.text === "原作者口上。")).toHaveLength(1);
    expect(store().state!.time.tickValue).toBe(before.time.tickValue + 60);
  });

  it("plays a portable story from immediate opening through ordinary dialogue response to an arrival choice", async () => {
    const state = useGameStateStore.getState().state!;
    state.master.location = "神社:境内"; state.charas[1]!.location = state.master.location;
    state.agentRuntime!.settings.masterEnabled = true;
    useAiStore.getState().updateSettings({ enabled: false });
    expect(useGameStateStore.getState().acceptStoryletAction(lostBook, { characters: { 伙伴: 1 },
      locations: { 神社: "神社:境内", 村里: "人間之里:中央広場" } })).toBe(true);
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.owner).toBe("story"));
    expect(useGameStateStore.getState().state!.storyProgram).toBeNull();
    useGameStateStore.getState().clearArrivalPopup();
    await vi.waitFor(() => expect(useGameStateStore.getState().state!.narrativeHooks?.some(h => h.sceneId === "invitation")).toBe(true));
    useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    const session = useGameStateStore.getState().dialogueQueue[0]!;
    expect(session.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.aiChoice?.options[0]?.label === "去旧书摊问问")).toBe(true);
    expect(await useGameStateStore.getState().appendAiChatBranchAction(session.id, "去旧书摊问问", [
      { kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 1, text: "谢谢。那就拜托你了。", form: "PRINTFORML" },
    ])).toBe(true);
    useGameStateStore.getState().clearArrivalPopup();
    await vi.waitFor(() => expect(useGameStateStore.getState().state!.storylets![0]!.currentSceneId).toBe("bookstall"));
    expect(useGameStateStore.getState().state!.storyProgram).toBeNull();
    const arrived = cloneGameState(useGameStateStore.getState().state!);
    arrived.master.location = "人間之里:中央広場"; arrived.time.tickValue += 20;
    useGameStateStore.setState({ state: arrived });
    expect(useGameStateStore.getState().progressStoryletsAction()).toBe(true);
    expect(useGameStateStore.getState().dialogueQueue[0]?.choice?.options.map(o => o.label)).toEqual(["看看书名", "先离开"]);
    useGameStateStore.getState().resolveStoryChoiceAction("inspect");
    expect(useGameStateStore.getState().state!.storylets![0]!.status).toBe("completed");
    expect(useGameStateStore.getState().state!.charas[1]!.location).toBe("神社:境内");
  });

  it("passes a high-priority hook to AI chat and commits a complete defer without inventing acceptance", async () => {
    const state = useGameStateStore.getState().state!;
    state.agentRuntime!.settings.masterEnabled = true;
    state.narrativeHooks = [{ version: 1, id: "book", storyId: "book-story", sceneId: "invite", speakerId: 1,
      revision: 1, priority: 10, objective: "提出一起找书的邀请", guard: {}, factIds: [], status: "pending" }];
    let finish!: (response: string) => void;
    let partial!: (response: string) => void;
    configureAiProviderForTests({ complete: (request, _signal, onPartial) => new Promise(resolve => {
      expect(request.user).toContain("narrative_hook");
      expect(request.system).toContain("不是要求角色完成的命令");
      finish = resolve; partial = onPartial!;
    }) });
    for (const id of [2, 3]) {
      state.charas[id]!.location = state.master.location;
      state.charas[id]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    }
    expect(useGameStateStore.getState().startAiChatAction(1, "今天先聊点别的。" )).toBe(true);
    const lines = [{ text: "好，书的事情晚些再提。", replies: [
      { speakerId: 2, text: "书签还夹在里面呢。" }, { speakerId: 3, text: "我瞧瞧？" },
    ] }];
    partial(JSON.stringify({ lines }));
    expect(useGameStateStore.getState().dialogueQueue[0]!.transcript
      .flatMap(e => e.kind === "DIALOGUE_LINE" && e.charaNum > 0 ? [e.charaNum] : [])).toEqual([1, 2, 3]);
    expect(useGameStateStore.getState().state!.narrativeHooks![0]!.status).toBe("pending");
    finish(JSON.stringify({ lines, hookResult: {
      hookId: "book", revision: 1, disposition: "defer", lineIds: ["reply:0"] } }));
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    const live = useGameStateStore.getState().state!;
    expect(live.narrativeHooks![0]!.status).toBe("deferred");
    expect(live.narrativeHooks![0]!.lastReceipt?.disposition).toBe("defer");
    expect(JSON.stringify(archivedCharacterBlocks(live.agentRuntime!, 1).at(-1)?.record)).not.toContain("书签还夹在里面呢");
    expect(useGameStateStore.getState().dialogueQueue[0]!.transcript).toContainEqual(
      expect.objectContaining({ charaNum: 3, text: "我瞧瞧？" }));
    expect(archivedCharacterBlocks(live.agentRuntime!, 1).at(-1)?.record.details).toMatchObject({ hookReceipt: { disposition: "defer" } });
    expect(live.charas[1]!.location).toBe(state.charas[1]!.location);
  });

  it.each(["player-response", "capability"] as const)("commits formal Runtime response with completion=%s and archives only the chosen branch", async kind => {
    const state = useGameStateStore.getState().state!;
    state.agentRuntime!.settings.masterEnabled = true;
    state.narrativeHooks = [{ version: 1, id: "respond", storyId: "book-story", sceneId: "invite", speakerId: 1,
      revision: 1, priority: 10, objective: "找书邀请", guard: {}, factIds: [], status: "pending",
      completion: kind === "capability" ? { kind, programId: "book-program", idempotencyKey: "book-move" } : { kind },
      responses: [{ id: "yes", label: "愿意帮忙", result: "accept", lines: ["谢谢，那就一起去找吧。"] },
        { id: "no", label: "这次不帮忙", result: "reject", lines: ["那我自己去找。"] }] }];
    configureAiProviderForTests({ complete: async () => JSON.stringify({ lines: [{ text: "你愿意帮我找书吗？" }],
      hookResult: { hookId: "respond", revision: 1, disposition: "raise", lineIds: ["reply:0"] } }) });
    expect(useGameStateStore.getState().startAiChatAction(1, "有什么事情？")).toBe(true);
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    const session = useGameStateStore.getState().dialogueQueue[0]!;
    const dialogue = session.transcript.find(e => e.kind === "DIALOGUE_LINE" && e.aiChoice);
    expect(dialogue?.kind === "DIALOGUE_LINE" ? dialogue.aiChoice?.options.map(o => o.label) : []).toEqual(["愿意帮忙", "这次不帮忙"]);
    const responseLines = [{ kind: "DIALOGUE_LINE" as const, timestamp: 1, charaNum: 1, text: "谢谢，那就一起去找吧。", form: "PRINTFORML" as const }];
    expect(await useGameStateStore.getState().appendAiChatBranchAction(session.id, "愿意帮忙", [{ ...responseLines[0]!, text: "伪造的分支。" }])).toBe(false);
    expect(await useGameStateStore.getState().appendAiChatBranchAction(session.id, "愿意帮忙", responseLines)).toBe(true);
    const live = useGameStateStore.getState().state!;
    expect(live.narrativeHooks![0]!.status).toBe(kind === "capability" ? "offered" : "resolved");
    expect(live.narrativeHooks![0]!.playerResponse?.id).toBe("yes");
    const branch = archivedCharacterBlocks(live.agentRuntime!, 1).at(-1)!.record;
    expect(branch.details).toMatchObject({ hookPlayerResponse: { result: "accept" } });
    expect(branch.lines.map(l => l.text)).not.toContain("那我自己去找。");
    expect(live.charas[1]!.location).toBe(state.charas[1]!.location);
    expect(live.time).toEqual(state.time);
    expect(await useGameStateStore.getState().appendAiChatBranchAction(session.id, "愿意帮忙", responseLines)).toBe(false);
  });

  it("routes ordinary talk through the hook before authored effects even with kojo fallback disabled", async () => {
    const state = useGameStateStore.getState().state!;
    state.agentRuntime!.settings.masterEnabled = true;
    state.narrativeHooks = [{ version: 1, id: "ordinary-book", storyId: "book-story", sceneId: "invite", speakerId: 1,
      revision: 1, priority: 10, objective: "提出找书的邀请", guard: {}, factIds: [], fallback: ["请帮忙找书。"], status: "pending" }];
    const original = vi.fn(() => { throw new Error("authored COM300 effect must not run"); });
    configureIntent({ dialogueRouter: { ...AUTHORED_ROUTER, collect: original, collectDetailed: original } });
    useAiStore.getState().updateSettings({ kojoEnabled: false });
    try {
      let finish!: (response: string) => void;
      configureAiProviderForTests({ complete: request => new Promise(resolve => {
        expect(request.user).toContain("narrative_hook"); finish = resolve;
      }) });
      useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
      expect(original).not.toHaveBeenCalled();
      expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeTruthy();
      expect(useGameStateStore.getState().state!.time.tickValue).toBe(state.time.tickValue);
      finish(JSON.stringify({ lines: [{ text: "我的书找不到了，你愿意帮我看看吗？" }], hookResult: {
        hookId: "ordinary-book", revision: 1, disposition: "raise", lineIds: ["reply:0"] } }));
      await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
      const live = useGameStateStore.getState().state!;
      expect(live.time.tickValue).toBe(state.time.tickValue + 10);
      expect(live.narrativeHooks![0]!.status).toBe("offered");
      expect(archivedCharacterBlocks(live.agentRuntime!, 1).at(-1)?.record.details).toMatchObject({ hookReceipt: { disposition: "raise" } });
      expect(useGameStateStore.getState().dialogueQueue[0]?.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.text.includes("找不到了"))).toBe(true);
    } finally { useAiStore.getState().updateSettings({ kojoEnabled: true }); }
  });

  it.each([true, false])("plays accepted offline dialogue and formal choices with L2=%s", async enabled => {
    const state = useGameStateStore.getState().state!;
    state.agentRuntime!.settings.masterEnabled = enabled;
    state.narrativeHooks = [{ version: 1, id: "offline", storyId: "book-story", sceneId: "invite", speakerId: 1,
      revision: 1, priority: 10, objective: "找书邀请", guard: {}, factIds: [], status: "pending", fallback: ["请帮忙找书。"],
      responses: [{ id: "yes", label: "愿意帮忙", result: "accept", lines: ["谢谢。"] }] }];
    const provider = { complete: vi.fn(async () => { throw new Error("offline must not call a provider"); }) };
    configureAiProviderForTests(provider);
    useAiStore.getState().updateSettings({ enabled: false });
    useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    const live = useGameStateStore.getState().state!;
    expect(live.narrativeHooks![0]!.status).toBe("offered");
    expect(live.time.tickValue).toBe(state.time.tickValue + 10);
    expect(provider.complete).not.toHaveBeenCalled();
    const session = useGameStateStore.getState().dialogueQueue[0]!;
    expect(session.id).toBe(live.narrativeHooks![0]!.lastReceipt?.sessionId);
    expect(session.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.text === "请帮忙找书。" && e.aiChoice?.options[0]?.label === "愿意帮忙")).toBe(true);
    if (enabled) expect(archivedCharacterBlocks(live.agentRuntime!, 1).at(-1)!.record.details).toMatchObject({ origin: "accepted-fallback" });
    expect(await useGameStateStore.getState().appendAiChatBranchAction(session.id, "愿意帮忙", [
      { kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 1, text: "谢谢。", form: "PRINTFORML" },
    ])).toBe(true);
    expect(useGameStateStore.getState().state!.narrativeHooks![0]!.status).toBe("resolved");
  });

  it("keeps an offline hook pending when storage fails while retaining the command's canonical cost", async () => {
    const state = useGameStateStore.getState().state!;
    state.agentRuntime!.settings.masterEnabled = true;
    state.narrativeHooks = [{ version: 1, id: "offline-failure", storyId: "book-story", sceneId: "invite", speakerId: 1,
      revision: 1, priority: 10, objective: "找书邀请", guard: {}, factIds: [], status: "pending", fallback: ["请帮忙找书。"] }];
    useAiStore.getState().updateSettings({ enabled: false });
    const write = vi.spyOn(memoryStorage, "persistMemoryBlock").mockRejectedValue(new Error("disk full"));
    try {
      useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
      await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
      expect(useGameStateStore.getState().state!.time.tickValue).toBe(state.time.tickValue + 10);
      expect(useGameStateStore.getState().state!.narrativeHooks![0]!.status).toBe("pending");
      expect(useGameStateStore.getState().state!.narrativeHooks![0]!.lastReceipt).toBeUndefined();
      expect(useGameStateStore.getState().error).toContain("剧情记忆保存失败");
    } finally { write.mockRestore(); }
  });

  it("dismissing an offline archive owner keeps the canonical command cost and hides the uncommitted expression", async () => {
    const state = useGameStateStore.getState().state!;
    state.agentRuntime!.settings.masterEnabled = true;
    state.narrativeHooks = [{ version: 1, id: "offline-dismiss", storyId: "book-story", sceneId: "invite", speakerId: 1,
      revision: 1, priority: 10, objective: "找书邀请", guard: {}, factIds: [], status: "pending", fallback: ["请帮忙找书。"] }];
    useAiStore.getState().updateSettings({ enabled: false });
    const persist = memoryStorage.persistMemoryBlock;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const write = vi.spyOn(memoryStorage, "persistMemoryBlock").mockImplementation(async block => { await gate; await persist(block); });
    try {
      useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
      await vi.waitFor(() => expect(write).toHaveBeenCalled());
      useGameStateStore.getState().clearArrivalPopup();
      release(); await awaitMemoryCommits();
      const live = useGameStateStore.getState().state!;
      expect(live.time.tickValue).toBe(state.time.tickValue + 10);
      expect(live.narrativeHooks![0]!.status).toBe("pending");
      expect(archivedCharacterBlocks(live.agentRuntime!, 1)).toEqual([]);
      expect(useGameStateStore.getState().dialogueQueue).toEqual([]);
    } finally { release(); write.mockRestore(); }
  });

  it("preserves another actor's private memory update while a generated ordinary hook waits", async () => {
    const state = useGameStateStore.getState().state!;
    state.agentRuntime!.settings.masterEnabled = true;
    ensureCognitiveState(state.agentRuntime!, 2);
    state.narrativeHooks = [{ version: 1, id: "merge-hook", storyId: "book-story", sceneId: "invite", speakerId: 1,
      revision: 1, priority: 10, objective: "找书邀请", guard: {}, factIds: [], status: "pending" }];
    let finish!: (response: string) => void;
    configureAiProviderForTests({ complete: () => new Promise(resolve => { finish = resolve; }) });
    useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
    const live = cloneGameState(useGameStateStore.getState().state!);
    live.agentRuntime!.cognitions[2]!.memories.push({ id: "new-private", createdDay: 0, createdTick: live.time.tickValue,
      sourceObservationIds: [], text: "新的私有理解", importance: 1 });
    useGameStateStore.setState({ state: live });
    finish(JSON.stringify({ lines: [{ text: "帮我找书吧。" }], hookResult: {
      hookId: "merge-hook", revision: 1, disposition: "raise", lineIds: ["reply:0"] } }));
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    const published = useGameStateStore.getState().state!;
    expect(published.time.tickValue).toBe(state.time.tickValue + 10);
    expect(published.narrativeHooks![0]!.status).toBe("offered");
    expect(published.agentRuntime!.cognitions[2]!.memories.map(m => m.id)).toContain("new-private");
  });

  it.each([true, false])("recovers failed ordinary story generation with fallback=%s without executing authored dialogue", async fallback => {
    const state = useGameStateStore.getState().state!;
    state.agentRuntime!.settings.masterEnabled = true;
    state.narrativeHooks = [{ version: 1, id: "recover-book", storyId: "book-story", sceneId: "invite", speakerId: 1,
      revision: 1, priority: 10, objective: "找书邀请", guard: {}, factIds: [], status: "pending",
      ...(fallback ? { fallback: ["请帮忙找书。"] } : {}) }];
    const original = vi.fn(() => { throw new Error("authored route is not a story fallback"); });
    configureIntent({ dialogueRouter: { ...AUTHORED_ROUTER, collect: original, collectDetailed: original } });
    configureAiProviderForTests({ complete: async () => { throw new Error("model unavailable"); } });
    useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    expect(original).not.toHaveBeenCalled();
    const live = useGameStateStore.getState().state!;
    expect(live.time.tickValue).toBe(state.time.tickValue + 10);
    expect(live.narrativeHooks![0]!.status).toBe(fallback ? "offered" : "pending");
    expect(useGameStateStore.getState().dialogueQueue[0]?.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.text === "请帮忙找书。")).toBe(fallback);
    expect(archivedCharacterBlocks(live.agentRuntime!, 1).some(b => b.record.sourceId.startsWith("story-dialogue:"))).toBe(fallback);
  });

  it("keeps an ordinary hook pending if its full expression cannot be archived", async () => {
    const state = useGameStateStore.getState().state!;
    state.agentRuntime!.settings.masterEnabled = true;
    state.narrativeHooks = [{ version: 1, id: "full-disk", storyId: "book-story", sceneId: "invite", speakerId: 1,
      revision: 1, priority: 10, objective: "找书邀请", guard: {}, factIds: [], status: "pending", fallback: ["请帮忙找书。"] }];
    const write = vi.spyOn(memoryStorage, "persistMemoryBlock").mockRejectedValue(new Error("disk full"));
    try {
      configureAiProviderForTests({ complete: async () => JSON.stringify({ lines: [{ text: "帮我找书吧。" }],
        hookResult: { hookId: "full-disk", revision: 1, disposition: "raise", lineIds: ["reply:0"] } }) });
      useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
      await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
      const live = useGameStateStore.getState().state!;
      expect(live.narrativeHooks![0]!.status).toBe("pending");
      expect(live.narrativeHooks![0]!.lastReceipt).toBeUndefined();
      expect(live.time.tickValue).toBe(state.time.tickValue + 10);
      expect(useGameStateStore.getState().dialogueQueue[0]?.transcript.some(e => e.kind === "DIALOGUE_LINE")).toBe(false);
    } finally { write.mockRestore(); }
  });

  it("releases a pending ordinary story reply when AI is disabled during generation", async () => {
    useGameStateStore.getState().newGame();
    const state = useGameStateStore.getState().state!;
    state.charas[1]!.location = state.master.location;
    expect(state.aiPresentationActive).toBe(true);
    state.narrativeHooks = [{ version: 1, id: "disabled", storyId: "book-story", sceneId: "invite", speakerId: 1,
      revision: 1, priority: 10, objective: "找书邀请", guard: {}, factIds: [], status: "pending" }];
    let finish!: (response: string) => void;
    configureAiProviderForTests({ complete: () => new Promise(resolve => { finish = resolve; }) });
    useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
    useAiStore.getState().updateSettings({ enabled: false });
    finish(JSON.stringify({ lines: [{ text: "帮我找书吧。" }], hookResult: {
      hookId: "disabled", revision: 1, disposition: "raise", lineIds: ["reply:0"] } }));
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    expect(useGameStateStore.getState().state!.narrativeHooks![0]!.status).toBe("pending");
    expect(useGameStateStore.getState().state!.time.tickValue).toBe(state.time.tickValue + 10);
  });

  it("generates every missing reaction in realtime, keeps adjacent actions, and binds the result to its session", async () => {
    useAiStore.getState().updateCharacterProfile(1, {
      lore: "博丽神社的巫女，表面随性但有责任感。",
      styleGuide: "简短直接，不使用其他角色的口癖。",
    });
    const prompts: string[] = [];
    const systems: string[] = [];
    const provider = {
      complete: vi.fn(async (request: AiCompletionRequest) => {
        prompts.push(formatCompletionPrompt(request));
        systems.push(request.system);
        return JSON.stringify({ lines: [{ performance: { emotion: "轻快", beats: [["回应", "闪亮"]] },
          text: prompts.length === 1 ? "第一次回应。" : "承接上一次回应。" }] });
      }),
    };
    configureAiProviderForTests(provider);

    useGameStateStore.getState().applyIntentAction({
      kind: "ISSUE_COMMAND",
      actor: 0,
      target: 1,
      commandNo: 300,
    });
    expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeTruthy();
    await vi.waitFor(() => {
      expect(useGameStateStore.getState().dialogueQueue[0]?.transcript.some(
        (event) => event.kind === "DIALOGUE_LINE" && event.origin === "ai" && event.text === "第一次回应。"
          && event.performance?.beats[0]?.[1] === "闪亮",
      )).toBe(true);
    });
    expect(useGameStateStore.getState().state!.eventLog.some(
      (event) => event.kind === "DIALOGUE_LINE" && event.origin === "ai",
    )).toBe(false);

    useGameStateStore.getState().clearArrivalPopup();
    useGameStateStore.getState().applyIntentAction({
      kind: "ISSUE_COMMAND",
      actor: 0,
      target: 1,
      commandNo: 300,
    });
    await vi.waitFor(() => expect(provider.complete).toHaveBeenCalledTimes(2));
    expect(prompts[1]).toContain('"id": 300');
    expect(prompts[1]).toContain('"label": "交流"');
    expect(prompts[1]).toContain("[assistant]\n第一次回应。");
    expect(systems[0]).toContain('"performance"');
    expect(prompts[1]).not.toContain('["回应","闪亮"]');
    expect(prompts[1]).toContain("表面随性但有责任感");
    expect(prompts[1]).toContain("简短直接");
    expect(systems[1]).toContain("不要求逐项体现");
    expect(prompts[1]).toContain('"rhythm":');
    expect(systems[1]).toContain("character_card：角色长期人格、知识、习惯、能力和说话风格");
    expect(prompts[1]).not.toContain("先把正事做完再说");
  });

  it("does not cancel AI when deferred readiness refresh sees provisional state", async () => {
    let finish!: (value: string) => void;
    configureAiProviderForTests({
      complete: () => new Promise<string>((resolve) => { finish = resolve; }),
    });

    useGameStateStore.getState().applyIntentAction({
      kind: "ISSUE_COMMAND",
      actor: 0,
      target: 1,
      commandNo: 300,
    });

    const requestId = useGameStateStore.getState().dialogueQueue[0]?.aiRequestId;
    expect(requestId).toBeTruthy();
    const stateBeforeRefresh = useGameStateStore.getState().state;

    await Promise.resolve();
    await Promise.resolve();

    expect(useGameStateStore.getState().state).toBe(stateBeforeRefresh);

    finish(JSON.stringify({ lines: [{ text: "AI survives readiness refresh" }] }));

    await vi.waitFor(() => {
      const session = useGameStateStore.getState().dialogueQueue[0];
      expect(session?.aiRequestId).toBeUndefined();
      expect(
        session?.transcript.some(
          (event) =>
            event.kind === "DIALOGUE_LINE" &&
            event.origin === "ai" &&
            event.text === "AI survives readiness refresh",
        ),
      ).toBe(true);
    });

    expect(useAiStore.getState().debugEntries.find((entry) => entry.requestId === requestId)).toMatchObject({
      status: "success",
    });
  });

  it("starts the next AI command at the visible queue head without closing the prior session", async () => {
    let call = 0;
    configureAiProviderForTests({
      complete: vi.fn(async () => {
        call += 1;
        return JSON.stringify({ lines: [{ text: `AI-${call}` }] });
      }),
    });

    const issue = () => useGameStateStore.getState().applyIntentAction({
      kind: "ISSUE_COMMAND",
      actor: 0,
      target: 1,
      commandNo: 300,
    });

    issue();
    await vi.waitFor(() => {
      const session = useGameStateStore.getState().dialogueQueue[0];
      expect(session?.aiRequestId).toBeUndefined();
      expect(session?.transcript.some((event) => event.kind === "DIALOGUE_LINE" && event.text === "AI-1")).toBe(true);
    });

    // A new command is a presentation boundary even when the old transcript
    // was not explicitly closed by the player.
    issue();
    await vi.waitFor(() => {
      const queue = useGameStateStore.getState().dialogueQueue;
      expect(queue[0]?.transcript.some((event) => event.kind === "DIALOGUE_LINE" && event.text === "AI-2")).toBe(true);
    });
    expect(useGameStateStore.getState().dialogueQueue).toHaveLength(1);
  });

  it("blocks new commands, walks, and story starts while a realtime AI kojo streams", async () => {
    let finish!: (value: string) => void;
    configureAiProviderForTests({
      complete: () => new Promise<string>((resolve) => { finish = resolve; }),
    });
    useAiStore.getState().updateSettings({ storyEnabled: true, apiKey: "" });

    useGameStateStore.getState().applyIntentAction({
      kind: "ISSUE_COMMAND",
      actor: 0,
      target: 1,
      commandNo: 300,
    });
    expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeTruthy();
    const streamingState = useGameStateStore.getState().state;

    useGameStateStore.getState().applyIntentAction({
      kind: "ISSUE_COMMAND",
      actor: 0,
      target: 1,
      commandNo: 300,
    });
    expect(useGameStateStore.getState().error).toContain("命令无法执行");
    expect(useGameStateStore.getState().state).toBe(streamingState);

    useGameStateStore.getState().walkPathAction(["神社:境内"]);
    expect(useGameStateStore.getState().error).toContain("移动无法执行");
    expect(useGameStateStore.getState().state).toBe(streamingState);

    await expect(useGameStateStore.getState().startStoryProgramAction(1, 1)).resolves.toBe(false);
    expect(useGameStateStore.getState().error).toContain("故事无法开始");
    expect(useGameStateStore.getState().state).toBe(streamingState);

    finish(JSON.stringify({ lines: [{ text: "生成完成。" }] }));
    await vi.waitFor(() =>
      expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined(),
    );

    // The block is a defer, not a lockout: the same intent succeeds afterwards.
    useGameStateStore.getState().clearArrivalPopup();
    useGameStateStore.getState().applyIntentAction({
      kind: "ISSUE_COMMAND",
      actor: 0,
      target: 1,
      commandNo: 300,
    });
    await vi.waitFor(() =>
      expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeTruthy(),
    );
  });

  it("discards a late response after the owning command session closes", async () => {    let finish!: (value: string) => void;
    configureAiProviderForTests({
      complete: () => new Promise<string>((resolve) => { finish = resolve; }),
    });
    useGameStateStore.getState().applyIntentAction({
      kind: "ISSUE_COMMAND",
      actor: 0,
      target: 1,
      commandNo: 300,
    });
    expect(useGameStateStore.getState().dialogueQueue).toHaveLength(1);
    useGameStateStore.getState().clearArrivalPopup();
    finish(JSON.stringify({ lines: [{ text: "迟到的回应。" }] }));
    await Promise.resolve();
    await Promise.resolve();
    expect(useGameStateStore.getState().dialogueQueue).toHaveLength(0);
    expect(useGameStateStore.getState().state!.eventLog.some(
      (event) => event.kind === "DIALOGUE_LINE" && event.text === "迟到的回应。",
    )).toBe(false);
    const history = useAiStore.getState().interactionHistory.at(-1);
    expect(history?.source === "command" ? history.aiLines : undefined).toEqual([]);
  });

  it("command kojo: parseable partial text publishes before the provider stream closes", async () => {
    let pushPartial!: (value: string) => void;
    let finish!: (value: string) => void;
    configureAiProviderForTests({
      complete: (_request, _signal, onPartial) => new Promise<string>((resolve) => {
        pushPartial = onPartial!;
        finish = resolve;
      }),
    });
    useGameStateStore.getState().applyIntentAction({
      kind: "ISSUE_COMMAND",
      actor: 0,
      target: 1,
      commandNo: 300,
    });
    expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeTruthy();
    // Provider 已经产出的文字立即进入当前会话，无需靠移动刷新页面。
    pushPartial('{"lines":[{"text":"正在回');
    expect(useGameStateStore.getState().dialogueQueue[0]?.transcript.some(
      (event) => event.kind === "DIALOGUE_LINE" && event.origin === "ai" && event.text === "正在回",
    )).toBe(true);

    finish('{"lines":[{"text":"正在回应。","form":"PRINTFORML"}]}');
    await vi.waitFor(() => {
      expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined();
    });
    expect(useGameStateStore.getState().dialogueQueue[0]?.transcript.some(
      (event) => event.kind === "DIALOGUE_LINE" && event.text === "正在回应。",
    )).toBe(true);
  });

  it("AI chat: partial JSON updates the live session before final completion", async () => {
    let pushPartial!: (value: string) => void;
    let finish!: (value: string) => void;
    configureAiProviderForTests({
      complete: (_request, _signal, onPartial) => new Promise<string>((resolve) => {
        pushPartial = onPartial!;
        finish = resolve;
      }),
    });
    useAiStore.getState().updateCharacterProfile(1, { lore: "测试角色。", styleGuide: "简短。" });
    const started = useGameStateStore.getState().startAiChatAction(1, "你好吗？");
    expect(started).toBe(true);
    const waiting = useGameStateStore.getState().dialogueQueue[0]!;
    expect(waiting.transcript).toHaveLength(1); // 只有玩家行
    expect(waiting.aiRequestId).toBeTruthy();
    // 当前页面先显示已生成部分，同时保留 pending owner。
    pushPartial('{"lines":[{"text":"正在回');
    expect(useGameStateStore.getState().dialogueQueue[0]!.transcript.some(
      (event) => event.kind === "DIALOGUE_LINE" && event.text === "正在回",
    )).toBe(true);

    finish(JSON.stringify({ lines: [{ text: "我很好。" }] }));
    await vi.waitFor(() => {
      const s = useGameStateStore.getState().dialogueQueue[0]!;
      expect(s.aiRequestId).toBeUndefined();
    });
    const settled = useGameStateStore.getState().dialogueQueue[0]!;
    expect(settled.transcript.some(
      (event) => event.kind === "DIALOGUE_LINE" && event.origin === "ai" && event.text === "我很好。",
    )).toBe(true);
    expect(useGameStateStore.getState().dialogueQueue).toHaveLength(1); // 会话保留
  });

  it("streaming command kojo: a failed final response retracts provisional AI lines", async () => {
    let finish!: (value: string) => void;
    configureAiProviderForTests({
      complete: (_request, _signal, onPartial) => new Promise<string>((resolve) => {
        onPartial?.('{"lines":[{"text":"临时文字');
        finish = resolve;
      }),
    });
    useGameStateStore.getState().applyIntentAction({
      kind: "ISSUE_COMMAND",
      actor: 0,
      target: 1,
      commandNo: 300,
    });
    // Partial text is visible while pending, then retracted if strict final
    // validation fails.
    expect(useGameStateStore.getState().dialogueQueue[0]?.transcript.some(
      (event) => event.kind === "DIALOGUE_LINE" && event.text === "临时文字",
    )).toBe(true);
    finish("invalid final response");
    await vi.waitFor(() => {
      expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined();
    });
    expect(useGameStateStore.getState().dialogueQueue[0]?.transcript.some(
      (event) => event.kind === "DIALOGUE_LINE" && event.origin === "ai",
    )).toBe(false);
  });

  it("runs a free AI chat turn in its own session without changing GameState", async () => {
    const prompts: string[] = [];
    configureAiProviderForTests({
      complete: vi.fn(async (request) => {
        prompts.push(request.user);
        return JSON.stringify({ lines: [{ text: "如果只是看星星，我倒是不反对。", form: "PRINTFORML" }] });
      }),
    });
    const beforeState = useGameStateStore.getState().state;
    const beforeTick = beforeState!.time.tickValue;

    expect(useGameStateStore.getState().startAiChatAction(1, "今晚一起看星星吗？")).toBe(true);
    expect(useGameStateStore.getState().state).toBe(beforeState);
    expect(useGameStateStore.getState().dialogueQueue[0]).toMatchObject({
      owner: "command",
      aiCharaNum: 1,
    });
    expect(useGameStateStore.getState().dialogueQueue[0]?.transcript[0]).toMatchObject({
      kind: "DIALOGUE_LINE",
      charaNum: 0,
      text: "今晚一起看星星吗？",
    });

    await vi.waitFor(() => {
      expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined();
    });
    expect(useGameStateStore.getState().dialogueQueue[0]?.transcript).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "DIALOGUE_LINE", charaNum: 1, origin: "ai", text: "如果只是看星星，我倒是不反对。" }),
    ]));
    expect(useGameStateStore.getState().state).toBe(beforeState);
    expect(useGameStateStore.getState().state!.time.tickValue).toBe(beforeTick);
    expect(prompts[0]).toContain('"player_semantic": "今晚一起看星星吗？"');
  });

  it.each([true, false])("keeps stage directions visible without quoting them in free chat memories (spoken=%s)", async hasSpeech => {
    const get = useGameStateStore.getState;
    get().state!.agentRuntime!.settings.masterEnabled = true;
    const semantic = "那封信还在吗？";
    const gesture = { text: "她把纸角压在杯底。", form: "PRINTFORMDL" };
    const reply = { text: "「……你小声点。」", form: "PRINTFORML" };
    const lines = hasSpeech ? [gesture, reply] : [gesture];
    configureAiProviderForTests({ complete: vi.fn(async () => JSON.stringify({ lines })) });
    expect(get().startAiChatAction(1, semantic)).toBe(true);
    await vi.waitFor(() => expect(get().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    expect(get().dialogueQueue[0]!.transcript).toMatchObject([{ text: semantic }, ...lines]);
    const state = get().state!;
    const runtime = state.agentRuntime!;
    const record = archivedCharacterBlocks(runtime, 1).find(b => b.record.kind === "ai-dialogue")!.record;
    const exchange = [{ speaker: "player", text: semantic },
      ...(hasSpeech ? [{ speaker: "character", text: reply.text }] : [])];
    expect(record.lines).toEqual(exchange);
    expect(record.details).toMatchObject({
      responseForms: hasSpeech ? [reply.form] : [], responseNarration: [{ index: 0, text: gesture.text }],
    });
    expect((runtime.cognitions[1]?.pendingEpisodes ?? []).map(episode => episode.lines))
      .toEqual(hasSpeech ? [exchange] : []);
    expect(playerDialogues(state, 1, "").entries.map(entry => entry.text))
      .toEqual(hasSpeech ? ["玩家：" + semantic + "\n角色：" + reply.text] : []);
  });

  it("archives exactly the visible GM scene before the bounded episode clips it", async () => {
    useGameStateStore.getState().state!.agentRuntime!.settings.masterEnabled = true;
    const reply = ["第一段".repeat(150), "第二段".repeat(150), "末段约定".repeat(100)];
    configureAiProviderForTests({ complete: vi.fn(async () => JSON.stringify({ lines: reply.map(text => ({ text })) })) });
    const input = "请把这段约定说完整。".repeat(35);
    expect(useGameStateStore.getState().startAiChatAction(1, input)).toBe(true);
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    const runtime = useGameStateStore.getState().state!.agentRuntime!;
    const record = archivedCharacterBlocks(runtime, 1).find(b => b.record.kind === "ai-dialogue")!;
    const visible = useGameStateStore.getState().dialogueQueue[0]!.transcript.flatMap(line =>
      line.kind === "DIALOGUE_LINE" && line.charaNum === 1 ? [line.text] : []);
    expect(visible.join("")).toHaveLength(1000);
    expect(visible.at(-1)).toBe(reply[2]!.slice(0, 99) + "…");
    expect(record.record.lines.map(line => line.text)).toEqual([input, ...visible]);
    expect(runtime.cognitions[1]!.pendingEpisodes![0]!.lines.reduce((sum, line) => sum + line.text.length, 0)).toBeLessThanOrEqual(1200);
    expect(JSON.stringify(runtime)).not.toContain(reply[2]);
  });

  it("does not publish a successful chat or episode when its original cannot be persisted", async () => {
    useGameStateStore.getState().state!.agentRuntime!.settings.masterEnabled = true;
    const before = useGameStateStore.getState().state;
    const failed = vi.spyOn(memoryStorage, "persistMemoryBlock").mockRejectedValueOnce(new Error("disk full"));
    configureAiProviderForTests({ complete: vi.fn(async () => JSON.stringify({ lines: [{ text: "不会被记为成功的回复。" }] })) });
    expect(useGameStateStore.getState().startAiChatAction(1, "测试存储失败。")).toBe(true);
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    expect(useGameStateStore.getState().state).toBe(before);
    expect(archivedCharacterBlocks(before!.agentRuntime, 1)).toEqual([]);
    expect(useGameStateStore.getState().dialogueQueue[0]!.transcript.some(event => event.kind === "DIALOGUE_LINE" && event.text === "不会被记为成功的回复。")).toBe(false);
    failed.mockRestore();
  });

  it("preserves an unrelated character's new cognition during an archive write", async () => {
    useGameStateStore.getState().state!.agentRuntime!.settings.masterEnabled = true;
    const write = memoryStorage.persistMemoryBlock;
    const changed = vi.spyOn(memoryStorage, "persistMemoryBlock").mockImplementationOnce(async block => {
      const next = cloneGameState(useGameStateStore.getState().state!);
      ensureCognitiveState(next.agentRuntime!, 2).mind!.currentTendency = "忙自己的事情。";
      useGameStateStore.setState({ state: next });
      await write(block);
    });
    configureAiProviderForTests({ complete: vi.fn(async () => JSON.stringify({ lines: [{ text: "记得我们的约定。" }] })) });
    expect(useGameStateStore.getState().startAiChatAction(1, "聊聊我们的约定。")).toBe(true);
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    expect(useGameStateStore.getState().state!.agentRuntime!.cognitions[2]!.mind!.currentTendency).toBe("忙自己的事情。");
    expect(archivedCharacterBlocks(useGameStateStore.getState().state!.agentRuntime, 1)).toHaveLength(1);
    changed.mockRestore();
  });

  it("rejects a friendly reply when the addressed character becomes hostile during archiving", async () => {
    useGameStateStore.getState().state!.agentRuntime!.settings.masterEnabled = true;
    const write = memoryStorage.persistMemoryBlock;
    const changed = vi.spyOn(memoryStorage, "persistMemoryBlock").mockImplementationOnce(async block => {
      const next = cloneGameState(useGameStateStore.getState().state!);
      next.charas[1]!.state.MARK[MARK_ID.反発刻印] = 3;
      useGameStateStore.setState({ state: next });
      await write(block);
    });
    configureAiProviderForTests({ complete: vi.fn(async () => JSON.stringify({ lines: [{ text: "当然愿意帮忙。" }] })) });
    expect(useGameStateStore.getState().startAiChatAction(1, "可以帮忙吗？")).toBe(true);
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    expect(useGameStateStore.getState().state!.charas[1]!.state.MARK[MARK_ID.反発刻印]).toBe(3);
    expect(archivedCharacterBlocks(useGameStateStore.getState().state!.agentRuntime, 1)).toEqual([]);
    expect(useGameStateStore.getState().dialogueQueue[0]!.transcript.some(event => event.kind === "DIALOGUE_LINE" && event.text === "当然愿意帮忙。")).toBe(false);
    changed.mockRestore();
  });

  it("starts free AI chat after replacing completed dialogue", async () => {
    configureAiProviderForTests({
      complete: vi.fn(async () => JSON.stringify({ lines: [{ text: "可以继续聊。", form: "PRINTFORML" }] })),
    });
    useGameStateStore.setState({
      dialogueQueue: [{
        id: "completed-command",
        owner: "command",
        priority: 100,
        interruptible: true,
        transcript: [{ kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 1, text: "上一条已完成口上。" }],
        choice: null,
      }],
      pendingArrivalEvents: [{ kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 1, text: "上一条已完成口上。" }],
    });

    expect(useGameStateStore.getState().startAiChatAction(1, "接着聊吧。")).toBe(true);
    const started = useGameStateStore.getState().dialogueQueue;
    expect(started).toHaveLength(1);
    expect(started[0]?.id).not.toBe("completed-command");
    expect(started[0]?.transcript[0]).toMatchObject({
      kind: "DIALOGUE_LINE",
      charaNum: 0,
      text: "接着聊吧。",
    });
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
  });

  it.each(["direct", "pick", "stay", "stale", "disabled", "asleep"])("settles only the selected AI chat action (%s)", async mode => {
    useAiStore.getState().updateSettings({
      kojoEnabled: true,
      fullAiKojoEnabled: true,
      narrativeEnabled: true,
    });
    const initial = useGameStateStore.getState().state!;
    initial.agentRuntime!.settings.masterEnabled = true;
    initial.sleepSession = null;
    initial.master.state.CFLAG[CFLAG_ID.睡眠] = initial.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    const beforeLocation = initial.charas[1]!.location;
    const move = compileAgentActionOffers(initial, 1).find(offer => offer.kind === "move-self")!;
    const action = { offerId: move.id, parameters: { destination: move.parameters[0]!.options[0]!.id } };
    configureAiProviderForTests({
      complete: vi.fn(async () => JSON.stringify({
        lines: [{ text: mode === "stay" ? "那我等一会儿。" : "那我先过去看看。" }],
        ...(mode === "direct" ? { action } : {}),
      })),
    });
    if (mode === "direct") {
      expect(useGameStateStore.getState().startAiChatAction(1, "你先去附近看看。")).toBe(true);
      await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    } else {
      publishReplyMenu(1, { lines: [{ text: "我去看看？" }], choice: { options: [
        { label: "去吧", lines: [{ text: "那我先过去看看。" }], action },
        { label: "等等", lines: [{ text: "那我等一会儿。" }] },
        { label: "别去", lines: [{ text: "好吧。" }] },
      ] } });
      const ui = useGameStateStore.getState();
      expect(ui.state!.charas[1]!.location).toBe(beforeLocation);
      const menu = ui.dialogueQueue[0]!.transcript.find(e => e.kind === "DIALOGUE_LINE" && e.aiChoice);
      expect(menu?.kind === "DIALOGUE_LINE" && menu.aiChoice?.options[0]?.action?.offerId).toContain("move-self");
      if (mode === "asleep") ui.state!.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
      if (mode === "stale") ui.state!.time.tickValue++;
      if (mode === "disabled") useAiStore.getState().updateSettings({ fullAiKojoEnabled: false });
      const stay = mode === "stay";
      expect(await ui.appendAiChatBranchAction(ui.dialogueQueue[0]!.id, stay ? "等等" : "去吧", [
        { kind: "DIALOGUE_LINE", charaNum: 1, timestamp: 1, text: stay ? "那我等一会儿。" : "那我先过去看看。" },
      ])).toBe(mode !== "asleep");
      if (mode !== "pick") {
        expect(useGameStateStore.getState().state!.charas[1]!.location).toBe(beforeLocation);
        return;
      }
    }
    expect(useGameStateStore.getState().state!.charas[1]!.location).not.toBe(beforeLocation);
    expect(useGameStateStore.getState().dialogueQueue[0]!.transcript.some(
      (event) => event.kind === "NARRATION" && event.text.includes("前往了"),
    )).toBe(true);
  });

  it("shows only generated dialogue on full-AI success and restores authored dialogue on failure", async () => {
    configureIntent({ dialogueRouter: AUTHORED_ROUTER });
    useAiStore.getState().updateSettings({ fullAiKojoEnabled: true });
    const prompts: string[] = [];
    configureAiProviderForTests({
      complete: vi.fn(async (request) => {
        prompts.push(request.user);
        return JSON.stringify({ lines: [{ text: "AI 重写口上。", form: "PRINTFORML" }] });
      }),
    });

    useGameStateStore.getState().applyIntentAction({
      kind: "ISSUE_COMMAND",
      actor: 0,
      target: 1,
      commandNo: 300,
    });
    await vi.waitFor(() => {
      expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined();
    });
    const successfulTranscript = useGameStateStore.getState().dialogueQueue[0]?.transcript ?? [];
    expect(successfulTranscript.some(
      (event) => event.kind === "DIALOGUE_LINE" && event.origin === "ai" && event.text === "AI 重写口上。",
    )).toBe(true);
    expect(successfulTranscript.some(
      (event) => event.kind === "DIALOGUE_LINE" && event.text === "原作者口上。",
    )).toBe(false);
    // 问题1 — a successful replace-authored run records the author line keys
    // so the immersive history can hide the original kojo in favour of the AI
    // output. The deterministic eventLog keeps the author line untouched.
    const replacedKeys = useGameStateStore.getState().replacedAuthorLineKeys;
    expect(replacedKeys.some((key) => key.includes("原作者口上。"))).toBe(true);
    expect(prompts[0]).not.toContain('"route_status"');
    expect(prompts[0]).not.toContain('"purpose": "voice"');
    expect(prompts[0]).not.toContain("作者互动口上样例");
    expect(prompts[0]).not.toContain("原作者口上。");
    const successfulHistory = useAiStore.getState().interactionHistory.at(-1);
    expect(successfulHistory?.visibleLines).toContain("AI 重写口上。");
    expect(successfulHistory?.visibleLines.some((line) => line.includes("原作者口上"))).toBe(false);

    useGameStateStore.getState().clearArrivalPopup();
    configureAiProviderForTests({ complete: vi.fn(async () => "invalid final response") });
    useGameStateStore.getState().applyIntentAction({
      kind: "ISSUE_COMMAND",
      actor: 0,
      target: 1,
      commandNo: 300,
    });
    await vi.waitFor(() => {
      expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined();
    });
    const fallbackTranscript = useGameStateStore.getState().dialogueQueue[0]?.transcript ?? [];
    expect(fallbackTranscript.some(
      (event) => event.kind === "DIALOGUE_LINE" && event.text === "原作者口上。" && event.origin !== "ai",
    )).toBe(true);
    expect(fallbackTranscript.some(
      (event) => event.kind === "DIALOGUE_LINE" && event.origin === "ai",
    )).toBe(false);
  });

  it("returns an authored command with internal choices to L1 after the choice completes", async () => {
    const previous = currentIntentDeps();
    const commandNo = 900021;
    const authoredResolution = (complete: boolean) => ({
      status: "resolved" as const,
      lines: [{ text: complete ? "choice complete" : "choice pending", form: "PRINTFORML" as const, line: 0 }],
      effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
      ...(complete ? {} : { pending: { options: [{ label: "pick" }] } }),
    });
    const router = {
      collect: () => [],
      collectDetailed: () => authoredResolution(true),
      collectInteractive: (_target: number, _command: number, _state: unknown, _rng: unknown, choices: readonly number[]) =>
        authoredResolution(choices.length > 0),
    } as unknown as DialogueRouter;
    const catalog = new CommandCatalog();
    catalog.register({
      commandNo,
      handler: (ctx) => ({
        state: cloneGameState(ctx.state as never),
        outcome: "ok",
        events: [{ kind: "DIALOGUE_LINE", timestamp: ctx.now(), charaNum: 72, text: "choice pending", form: "PRINTFORML" }],
        commandKojoResolution: authoredResolution(false),
        pendingKojoChoice: {
          kind: "command", charaNum: 72, commandNo, seed: commandNo * 100003 + ctx.state.time.tickValue,
          choices: [], options: [{ label: "pick" }],
        },
      }),
    });
    configureAiProviderForTests({
      complete: vi.fn(async () => JSON.stringify({ lines: [{ text: "AI Eirin reply", form: "PRINTFORML" }] })),
    });
    useAiStore.getState().updateSettings({ fullAiKojoEnabled: true });
    const state = buildInitialState(100);
    state.charas[72]!.location = state.master.location;
    useGameStateStore.setState({ state });

    try {
      configureIntent({ catalog, dialogueRouter: router, counterEnabled: false });
      useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 72, commandNo });
      expect(useGameStateStore.getState().pendingKojoChoice?.kind).toBe("command");
      expect(useAiStore.getState().interactionHistory).toHaveLength(0);

      useGameStateStore.getState().resolveKojoChoiceAction(0);
      await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
      const transcript = useGameStateStore.getState().dialogueQueue[0]?.transcript ?? [];
      expect(transcript.some((event) => event.kind === "DIALOGUE_LINE" && event.origin === "ai"
        && event.text === "AI Eirin reply")).toBe(true);
      expect(transcript.some((event) => event.kind === "DIALOGUE_LINE" && event.origin !== "ai")).toBe(false);
      expect(useAiStore.getState().interactionHistory).toHaveLength(1);
    } finally {
      configureIntent({
        catalog: previous.catalog,
        dialogueRouter: previous.router,
        counterEnabled: previous.counterEnabled,
      });
    }
  });

  // ------------------------------------------------------------------
  // witness kojo — 在场者对无 target 命令的即兴反应
  // ------------------------------------------------------------------

  describe("witness kojo", () => {
    beforeEach(() => {
      resetWitnessDailyCountsForTests();
      const state = useGameStateStore.getState().state!;
      state.charas[2]!.location = state.master.location;
      // 同行优先于普通在场者（selectWitnessSpeaker 排序钉子）。
      state.charas[2]!.state.CFLAG[CFLAG_ID.同行] = 320;
      useGameStateStore.setState({ state });
    });

    it("publishes COM337 immediately without AI for the focused character or a witness", async () => {
      const store = useGameStateStore.getState;
      const state = store().state!;
      const tick = state.time.tickValue;
      const owner = state.charas[2]!;
      state.flagStore[FLAG_ID.兒童描写] = 1;
      state.master.state.BASE[BASE_ID.気力] = 1000;
      state.children = { 2: [{ mother: 2, father: 0, name: "小月", sex: 1, id: 1, love: 17, independent: false,
        birthdayDay: state.time.dayIndex, activity: { tick, action: "睡眠", hunger: 0 } }] };
      expect(owner.location).toBe(state.master.location);
      const complete = vi.fn(async () => "");
      configureAiProviderForTests({ complete });
      store().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 337, target: 1 });
      expect(store().state!.time.tickValue).toBe(tick + 10);
      expect(store().state!.children![2]![0]!.love).toBe(17);
      expect(store().dialogueQueue.some(q => q.aiRequestId)).toBe(false);
      await Promise.resolve();
      expect(complete).not.toHaveBeenCalled();
    });

    it("keeps COM497 focused on a virtual trainer and publishes the 30 minutes once a witness responds", async () => {
      const store = useGameStateStore.getState;
      const state = readyBattle();
      state.charas[2]!.location = state.master.location;
      state.items = { 25: 1 };
      state.bugCage = [{ id: "private-id", bugNum: 88, rank: 20, gType: false, xType: false, caughtDay: 0, location: state.master.location }];
      const initial = state.time.tickValue;
      let finish!: (value: string) => void;
      const complete = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
      configureAiProviderForTests({ complete });
      store().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 497, target: 1 });
      expect(store().pendingPrompt?.target).toBe(0);
      store().resolvePromptAnswer({ kind: "pick_one", value: 1 });
      expect(store().dialogueQueue[0]?.aiCharaNum).toBe(2);
      expect(store().state!.time.tickValue).toBe(initial);
      await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
      finish(JSON.stringify({ lines: [{ text: "你们这一局真快。" }] }));
      await vi.waitFor(() => expect(store().state!.time.tickValue).toBe(initial + 30));
      expect(store().state!.charas[1]!.state.TCVAR[TCVAR_ID.斗虫参加可否] ?? 0).toBe(0);
      expect(store().state!.charas[999]).toBeUndefined();
      expect(complete).toHaveBeenCalledTimes(1);
    });

    it("settles consecutive garden plots with a witness without queuing an invisible AI reaction", () => {
      const store = useGameStateStore.getState;
      const state = store().state!;
      state.master.location = state.charas[2]!.location = "神社:庭";
      state.master.state.BASE[BASE_ID.気力] = 2000;
      state.master.state.TALENT[TALENT_ID.採集Lv] = 2;
      state.items = { 150: 1, 151: 2 };
      const start = state.time.tickValue;
      try {
        for (const plot of [0, 1]) {
          store().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 418 });
          expect(store().farmScreenOpen).toBe(true);
          store().resolvePromptAnswer({ kind: "pick_one", value: "plant:" + plot + ":151" });
          expect(store().state!.farm?.[plot]?.type).toBe(151);
          expect(store().dialogueQueue.some(session => session.aiSettlesCommand)).toBe(false);
        }
        expect(store().state!.time.tickValue - start).toBe(20);
        expect(store().state!.items?.[151] ?? 0).toBe(0);
      } finally {
        store().setFarmScreenOpen(false);
      }
    });

    it("previews the actual net cast, then settles the same partner catch exactly once", () => {
      useAiStore.getState().updateSettings({ enabled: false });
      const store = useGameStateStore.getState;
      const state = store().state!;
      state.items = { 25: 1, 41: 1 };
      state.time.tickValue = 0;
      state.time.hourOfDay = 10;
      state.time.season = 1;
      for (const slot of [state.master, state.charas[1]!]) {
        slot.location = "神社:妖精的大樹";
        slot.state.CFLAG[CFLAG_ID.睡眠] = slot.state.CFLAG[CFLAG_ID.行动] = 0;
        slot.state.BASE[BASE_ID.体力] = slot.state.BASE[BASE_ID.気力] = 2000;
        slot.state.TALENT[TALENT_ID.採集Lv] = 5;
      }
      const cast = (elapsedMs: number) => store().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 449,
        target: 1, netCast: { spot: 0, elapsedMs, baitItemId: 41 } });
      cast(0);
      const question = store().pendingPrompt?.spec.question;
      expect(question).toContain(state.charas[1]!.callName + "捕获了");
      expect(store().state!.time.tickValue).toBe(0);
      expect(store().state!.items![41]).toBe(1);
      store().resolvePromptAnswer({ kind: "pick_one", value: "praise" });
      expect(store().state!.time.tickValue).toBe(40);
      expect(store().state!.items![41] ?? 0).toBe(0);
      expect(store().dialogueQueue.flatMap(session => session.transcript)).toContainEqual(
        expect.objectContaining({ text: expect.stringContaining(question!.slice(0, -1)) }));
      useGameStateStore.setState({ state: cloneGameState(state), dialogueQueue: [] });
      cast(1054);
      expect(store().pendingPrompt).toBeNull();
      expect(store().state!.time.tickValue).toBe(40);
      expect(store().state!.bugCage).toHaveLength(1);
    });

    it("publishes a real net miss with named witnesses, then preserves the result on provider failure", async () => {
      const store = useGameStateStore.getState;
      const state = store().state!;
      const location = "神社:妖精的大樹";
      state.master.location = state.charas[1]!.location = state.charas[2]!.location = location;
      state.items = { 25: 1 };
      state.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
      state.master.state.BASE[BASE_ID.体力] = state.master.state.BASE[BASE_ID.気力] = 2000;
      const cast = () => store().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 449,
        netCast: { spot: 1, elapsedMs: 0 } });
      let prompt = "";
      configureAiProviderForTests({ complete: async request => {
        prompt = request.system;
        return JSON.stringify({ lines: [{ text: "差一点。", replies: [{ speakerId: 1, text: "再来！" }] }] });
      } });
      cast();
      await vi.waitFor(() => expect(store().dialogueQueue[0]?.aiRequestId).toBeUndefined());
      expect(prompt).toContain("没抓到虫子");
      const lines = store().dialogueQueue[0]!.transcript.filter(e => e.kind === "DIALOGUE_LINE");
      expect(lines.map(e => [e.charaNum, e.text])).toEqual([[2, "差一点。"], [1, "再来！"]]);
      expect(store().state!.time.tickValue).toBe(state.time.tickValue + 40);
      store().clearArrivalPopup();
      useGameStateStore.setState({ state: cloneGameState(state), dialogueQueue: [] });
      configureAiProviderForTests({ complete: async () => { throw new Error("offline"); } });
      cast();
      await vi.waitFor(() => expect(store().dialogueQueue[0]?.aiRequestId).toBeUndefined());
      expect(store().dialogueQueue[0]?.transcript).toContainEqual(expect.objectContaining({ kind: "DIALOGUE_LINE", charaNum: 2, text: expect.stringContaining("差一点") }));
      expect(store().state!.time.tickValue).toBe(state.time.tickValue + 40);
      for (let round = 3; round <= 4; round++) {
        useGameStateStore.setState({ state: cloneGameState(state), dialogueQueue: [] });
        cast();
        expect(store().dialogueQueue[0]?.aiRequestId).toBeTruthy();
        await vi.waitFor(() => expect(store().dialogueQueue[0]?.aiRequestId).toBeUndefined());
      }
    });

    const registerSilentCommand = () => {
      const catalog = new CommandCatalog();
      catalog.register({
        commandNo: 900030,
        handler: (ctx) => ({
          state: cloneGameState(ctx.state as never),
          outcome: "ok" as const,
          events: [{ kind: "NARRATION" as const, timestamp: ctx.now(), text: "仪式完成。" }],
        }),
      });
      return catalog;
    };

    it.each([true, false])("accepts one extra player change for a real untargeted command (GM %s)", async gmCommandsEnabled => {
      const get = useGameStateStore.getState;
      const state = get().state!;
      const old = useAiStore.getState().settings;
      const previous = currentIntentDeps();
      const location = "神社:妖精的大樹";
      state.master.location = state.charas[1]!.location = state.charas[2]!.location = location;
      state.items = { 25: 1 };
      state.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
      state.master.state.BASE[BASE_ID.体力] = state.master.state.BASE[BASE_ID.気力] = 2000;
      state.money = 90;
      let prompt = "";
      configureAiProviderForTests({ complete: async request => {
        prompt = request.system;
        return JSON.stringify({ lines: [{ text: "你顺手捡起落在草里的两枚硬币。", form: "PRINTFORMDL",
          replies: [{ speakerId: 1, text: "小心！", player_effects: { 金钱: 900 } }] }], player_effects: { 金钱: 2 } });
      } });
      try {
        useAiStore.getState().updateSettings({ gmCommandsEnabled });
        configureIntent({ dialogueRouter: NOT_AUTHORED_ROUTER, counterEnabled: false });
        get().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 449, netCast: { spot: 1, elapsedMs: 0 } });
        await vi.waitFor(() => expect(get().dialogueQueue[0]?.aiRequestId).toBeUndefined());
        expect(prompt).toContain("player_effects");
        expect(get().state!.money).toBe(92);
        expect(get().dialogueQueue[0]?.transcript.at(-1)).toMatchObject({ surface: "player-change", text: "玩家　金钱+2" });
      } finally {
        configureIntent({ catalog: previous.catalog, dialogueRouter: previous.router, counterEnabled: previous.counterEnabled });
        useAiStore.setState({ settings: old });
      }
    });

    it("adds a co-located witness AI reaction to a target-less command and defers the settlement", async () => {
      const previous = currentIntentDeps();
      let finish!: (value: string) => void;
      configureAiProviderForTests({
        complete: () => new Promise<string>((resolve) => { finish = resolve; }),
      });
      try {
        configureIntent({ catalog: registerSilentCommand(), dialogueRouter: NOT_AUTHORED_ROUTER, counterEnabled: false });
        useGameStateStore.getState().applyIntentAction({
          kind: "ISSUE_COMMAND",
          actor: 0,
          commandNo: 900030,
        });
        const head = useGameStateStore.getState().dialogueQueue[0];
        expect(head?.aiRequestId).toBeTruthy();
        expect(head?.aiCharaNum).toBe(2); // 同行（chara 2）优先于普通在场者（chara 1）
        expect(useGameStateStore.getState().state!.eventLog.some(
          (event) => "text" in event && event.text === "仪式完成。",
        )).toBe(false); // 结算延迟发布

        finish(JSON.stringify({ lines: [{ text: "「又是这种仪式……」" }] }));
        await vi.waitFor(() => {
          expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined();
        });
        const settled = useGameStateStore.getState();
        expect(settled.state!.eventLog.some((event) => "text" in event && event.text === "仪式完成。")).toBe(true);
        expect(settled.dialogueQueue[0]?.transcript.some(
          (event) => event.kind === "DIALOGUE_LINE" && event.origin === "ai" && event.charaNum === 2
            && event.text === "「又是这种仪式……」",
        )).toBe(true);
        expect(settled.dialogueQueue[0]?.transcript.some(
          (event) => event.kind === "NARRATION" && event.text === "仪式完成。",
        )).toBe(true);
        expect(useAiStore.getState().debugEntries.find(
          (entry) => entry.feature === "witness-kojo",
        )).toMatchObject({ target: 2 });
      } finally {
        configureIntent({ catalog: previous.catalog, dialogueRouter: previous.router, counterEnabled: previous.counterEnabled });
      }
    });

    it("restores the authored transcript and settles when the witness provider fails", async () => {
      const previous = currentIntentDeps();
      configureAiProviderForTests({
        complete: () => Promise.reject(new Error("provider down")),
      });
      try {
        configureIntent({ catalog: registerSilentCommand(), dialogueRouter: NOT_AUTHORED_ROUTER, counterEnabled: false });
        useGameStateStore.getState().applyIntentAction({
          kind: "ISSUE_COMMAND",
          actor: 0,
          commandNo: 900030,
        });
        await vi.waitFor(() => {
          expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined();
        });
        const settled = useGameStateStore.getState();
        expect(settled.state!.eventLog.some((event) => "text" in event && event.text === "仪式完成。")).toBe(true);
        expect(settled.dialogueQueue[0]?.transcript.some((event) => "text" in event && event.text === "仪式完成。")).toBe(true);
        expect(settled.dialogueQueue[0]?.transcript.some((event) => "origin" in event && event.origin === "ai")).toBe(false);
      } finally {
        configureIntent({ catalog: previous.catalog, dialogueRouter: previous.router, counterEnabled: previous.counterEnabled });
      }
    });

    it("stops reacting after the per-character daily limit", async () => {
      const previous = currentIntentDeps();
      configureAiProviderForTests({
        complete: async () => JSON.stringify({ lines: [{ text: "「看看就好。」" }] }),
      });
      try {
        configureIntent({ catalog: registerSilentCommand(), dialogueRouter: NOT_AUTHORED_ROUTER, counterEnabled: false });
        for (let round = 0; round < 3; round++) {
          useGameStateStore.getState().applyIntentAction({
            kind: "ISSUE_COMMAND",
            actor: 0,
            commandNo: 900030,
          });
          await vi.waitFor(() =>
            expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined(),
          );
        }
        // 第 4 次：配额耗尽 → 无 witness 会话，走原路径直接结算。
        useGameStateStore.getState().applyIntentAction({
          kind: "ISSUE_COMMAND",
          actor: 0,
          commandNo: 900030,
        });
        const head = useGameStateStore.getState().dialogueQueue[0];
        expect(head?.aiRequestId).toBeUndefined();
        expect(head?.transcript.some((event) => "text" in event && event.text === "仪式完成。")).toBe(true);
      } finally {
        configureIntent({ catalog: previous.catalog, dialogueRouter: previous.router, counterEnabled: previous.counterEnabled });
      }
    });
  });

  it.each(["listed", "typed"])("keeps a departing speaker through the command, counter and %s player reply before announcing movement", async mode => {
    const previous = currentIntentDeps();
    const store = useGameStateStore.getState;
    const s = store().state!;
    const room = "神社:居間";
    s.master.location = s.charas[1]!.location = s.charas[2]!.location = room;
    s.charas[2]!.callName = "卡娜";
    const catalog = new CommandCatalog();
    catalog.register({ commandNo: 900020, handler(ctx) {
      const next = cloneGameState(ctx.state as never);
      advanceTimeTicks(next, 10);
      next.charas[1]!.state.TCVAR[TCVAR_ID.Counter行動] = 1;
      return { state: next, outcome: "ok", events: [
        { kind: "DIALOGUE_LINE", timestamp: ctx.now(), text: "早啊。", charaNum: 1 },
        { kind: "NARRATION", timestamp: ctx.now(), text: "灵梦回过头。", origin: "counter" },
      ] };
    } });
    const movement = vi.spyOn(scheduler, "reprojectSchedules").mockImplementationOnce(state => {
      state.charas[1]!.location = "神社:霊夢私室";
      return [{ kind: "NARRATION", timestamp: 1, text: "灵梦回房了。" }];
    });
    const router = { ...AUTHORED_ROUTER, resolveCounterKojoDetailed: () => ({
      status: "not-authored", lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
    }) } as unknown as DialogueRouter;
    const ai = vi.fn(async () => JSON.stringify({ lines: [{ text: "找我有事吗？", form: "PRINTFORML" }],
      choice: { options: ["问早", "问路", "转身就走"].map(label => ({ label, effects: { 好感: label === "问早" ? 3 : -1 }, lines: [{ text: "知道了。", form: "PRINTFORML" }] })) } }));
    configureAiProviderForTests({ complete: ai });
    try {
      configureIntent({ catalog, dialogueRouter: router, counterEnabled: false });
      store().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 900020 });
      const reading = () => sceneDuringCommand(store().state!, store().dialogueQueue[0]?.commandScene);
      expect(store().state!.charas[1]!.location).toBe("神社:霊夢私室");
      expect(reading().charas[1]!.location).toBe(room);
      expect(store().dialogueQueue[0]?.owner).toBe("command");
      store().clearArrivalPopup();
      expect(store().dialogueQueue[0]?.owner).toBe("event");
      expect(reading().charas[1]!.location).toBe(room);
      await vi.waitFor(() => expect(store().dialogueQueue[0]?.aiRequestId).toBeUndefined());
      const reply = store().dialogueQueue[0]!;
      expect(reply.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.aiChoice)).toBe(true);
      expect(reading().eventLog.some(e => "text" in e && e.text === "灵梦回房了。")).toBe(false);
      const favor = () => store().state!.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0;
      const original = favor();
      if (mode === "typed") {
        ai.mockResolvedValueOnce(JSON.stringify({ lines: [{ text: "知道了。", form: "PRINTFORML" }] }));
        expect(await store().appendAiChatBranchAction(reply.id, "就是来跟你道声早安。")).toBe(true);
      } else {
        expect(await store().appendAiChatBranchAction(reply.id, "问早", [
          { kind: "DIALOGUE_LINE", timestamp: 2, charaNum: 1, text: "知道了。", form: "PRINTFORML" },
        ])).toBe(true);
      }
      expect(reading().charas[1]!.location).toBe(room);
      const tail = store().dialogueQueue[0]?.transcript.at(-1);
      if (mode === "typed") {
        expect(tail).toMatchObject({ text: "知道了。" });
        expect(favor()).toBe(original);
      } else {
        expect(tail).toMatchObject({ kind: "NARRATION", text: "好感+3" });
        expect(favor()).toBe(original + 3);
        expect(await store().appendAiChatBranchAction(reply.id, "问早", [])).toBe(false);
      }
      store().clearArrivalPopup();
      expect(reading().charas[1]!.location).toBe("神社:霊夢私室");
      expect(reading().charas[2]!.location).toBe(room);
      expect(reading().time.tickValue).toBe(s.time.tickValue + 10);
      expect(ai).toHaveBeenCalledTimes(mode === "typed" ? 2 : 1);
    } finally {
      movement.mockRestore();
      configureIntent({ catalog: previous.catalog, dialogueRouter: previous.router, counterEnabled: previous.counterEnabled });
    }
  });

  it("adds AI dialogue to an already-settled silent Counter without changing its action", async () => {
    const previous = currentIntentDeps();
    let emitAuthored = false;
    const catalog = new CommandCatalog();
    catalog.register({
      commandNo: 900020,
      handler: (ctx) => {
        const next = cloneGameState(ctx.state as never);
        next.charas[1]!.state.TCVAR[TCVAR_ID.Counter行動] = 1;
        return {
          state: next,
          outcome: "ok" as const,
          events: [
            {
              kind: "NARRATION" as const,
              timestamp: ctx.now(),
              text: "灵梦向主角靠近了一步。",
              origin: "counter" as const,
            },
            ...(emitAuthored ? [{
              kind: "DIALOGUE_LINE" as const,
              timestamp: ctx.now(),
              charaNum: 1,
              text: "作者写下的主动口上。",
              origin: "counter" as const,
            }] : []),
          ],
        };
      },
    });
    const router = {
      collect: () => [],
      resolveEventKojo: () => [],
      collectDetailed: () => ({
        status: "gated" as const,
        lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
      }),
      resolveCounterKojoDetailed: () => emitAuthored
        ? {
            status: "resolved" as const,
            lines: [{ text: "作者写下的主动口上。", form: "PRINTFORML" as const }],
            effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
          }
        : {
            status: "not-authored" as const,
            lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
          },
    } as unknown as DialogueRouter;
    const prompts: string[] = [];
    configureAiProviderForTests({
      complete: vi.fn(async (request) => {
        prompts.push(request.user);
        return JSON.stringify({ lines: [{ text: "她像是有话想说。", form: "PRINTFORML" }] });
      }),
    });
    try {
      configureIntent({ catalog, dialogueRouter: router, counterEnabled: false });
      useGameStateStore.getState().applyIntentAction({
        kind: "ISSUE_COMMAND",
        actor: 0,
        target: 1,
        commandNo: 900020,
      });
      await vi.waitFor(() => {
        const counterSession = useGameStateStore.getState().dialogueQueue.find((session) => session.owner === "event");
        expect(counterSession?.aiRequestId).toBeUndefined();
        expect(counterSession?.transcript.some(
          (event) => event.kind === "DIALOGUE_LINE" && event.origin === "ai" && event.text === "她像是有话想说。",
        )).toBe(true);
      });
      const counterSession = useGameStateStore.getState().dialogueQueue.find((session) => session.owner === "event")!;
      expect(counterSession.transcript.some(
        (event) => event.kind === "NARRATION" && event.text === "灵梦向主角靠近了一步。",
      )).toBe(true);
      expect(useGameStateStore.getState().state!.charas[1]!.state.TCVAR[TCVAR_ID.Counter行動]).toBe(1);
      expect(useGameStateStore.getState().state!.eventLog.some(
        (event) => event.kind === "DIALOGUE_LINE" && event.origin === "ai",
      )).toBe(false);
      expect(prompts[0]).toContain('"counter_action"');

      useGameStateStore.getState().clearArrivalPopup();
      emitAuthored = true;
      useAiStore.getState().updateSettings({ fullAiKojoEnabled: true });
      configureAiProviderForTests({
        complete: vi.fn(async () => JSON.stringify({ lines: [{ text: "AI 重写的主动口上。" }] })),
      });
      useGameStateStore.getState().applyIntentAction({
        kind: "ISSUE_COMMAND",
        actor: 0,
        target: 1,
        commandNo: 900020,
      });
      await vi.waitFor(() => {
        const session = useGameStateStore.getState().dialogueQueue.find((candidate) => candidate.owner === "event");
        expect(session?.aiRequestId).toBeUndefined();
        expect(session?.transcript.some(
          (event) => event.kind === "DIALOGUE_LINE" && event.origin === "ai" && event.text === "AI 重写的主动口上。",
        )).toBe(true);
      });
      expect(useGameStateStore.getState().dialogueQueue[0]?.transcript.some(
        (event) => event.kind === "DIALOGUE_LINE" && event.text === "作者写下的主动口上。",
      )).toBe(false);

      useGameStateStore.getState().clearArrivalPopup();
      configureAiProviderForTests({ complete: vi.fn(async () => "invalid final response") });
      useGameStateStore.getState().applyIntentAction({
        kind: "ISSUE_COMMAND",
        actor: 0,
        target: 1,
        commandNo: 900020,
      });
      await vi.waitFor(() => {
        const session = useGameStateStore.getState().dialogueQueue.find((candidate) => candidate.owner === "event");
        expect(session?.aiRequestId).toBeUndefined();
        expect(session?.transcript.some(
          (event) => event.kind === "DIALOGUE_LINE" && event.text === "作者写下的主动口上。" && event.origin !== "ai",
        )).toBe(true);
      });
    } finally {
      configureIntent({
        catalog: previous.catalog,
        dialogueRouter: previous.router,
        trainMessageRouter: previous.trainMessageRouter,
        counterSharedAssets: previous.counterSharedAssets,
        counterEnabled: previous.counterEnabled,
        callNames: previous.callNames,
      });
    }
  });

  it("runs the authored StoryProgram fixture through the owner-aware dialogue session", async () => {
    useAiStore.getState().updateSettings({ storyEnabled: true, apiKey: "" });
    const beforeTick = useGameStateStore.getState().state!.time.tickValue;
    await expect(useGameStateStore.getState().startStoryProgramAction(1, 1)).resolves.toBe(true);
    const opened = useGameStateStore.getState();
    expect(opened.state?.storyProgram?.status).toBe("active");
    expect(opened.dialogueQueue[0]).toMatchObject({ owner: "story", choice: { kind: "story" } });
    expect(opened.dialogueQueue[0]?.transcript.some(
      (event) => event.kind === "DIALOGUE_LINE" && event.origin !== "ai",
    )).toBe(true);

    useGameStateStore.setState({ dialogueQueue: [], pendingArrivalEvents: null, pendingKojoChoice: null });
    useGameStateStore.getState().recoverStoryProgramAction();
    expect(useGameStateStore.getState().dialogueQueue[0]).toMatchObject({ owner: "story", choice: { kind: "story" } });
    useGameStateStore.getState().resolveStoryChoiceAction("help");
    const completed = useGameStateStore.getState();
    expect(completed.state?.storyProgram?.status).toBe("completed");
    expect(completed.state?.time.tickValue).toBe(beforeTick + 10);
    expect(completed.state?.acceptedExperiences?.at(-1)?.factClass).toBe("story-runtime");
    expect(completed.dialogueQueue[0]?.choice).toBeNull();
  });
});
