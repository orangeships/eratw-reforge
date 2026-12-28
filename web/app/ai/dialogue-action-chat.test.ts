// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import { configureAiProviderForTests, judgeRealtimeDialogueAction, resetAiKojoRuntimeForTests } from "./kojo-runtime.js";
import { acceptDialogueActionProposal, hasDialogueAccompanyPermit, hasDialogueOutingConsent, prepareDialogueActionInput } from "../../../modernization/runtime/ai-state/dialogue-action.js";
import { configureIntent, currentIntentDeps } from "../../../modernization/runtime/intent/index.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "./store.js";
import { BASE_ID, CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { comf351HandlerEntry } from "../../../modernization/runtime/command/handlers/family7.js";
import type { AiProvider } from "./types.js";
import { publishReplyMenu } from "./fixtures/reply-menu.js";

beforeEach(() => {
  useGameStateStore.getState().reset(); resetAiKojoRuntimeForTests();
  useAiStore.getState().updateSettings({ ...DEFAULT_AI_SETTINGS, enabled: true, dialogueActionsEnabled: true,
    apiKey: "", model: "fixture", baseUrl: "http://localhost/v1" });
  const s = buildInitialState(1); s.charas[1]!.location = s.master.location;
  s.sleepSession = null;
  s.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
  s.charas[1]!.state.CFLAG = {}; s.master.state.CFLAG[CFLAG_ID.约会中] = 0;
  s.master.state.BASE[BASE_ID.気力] = 1000;
  useGameStateStore.setState({ state: s });
});
afterEach(() => {
  useGameStateStore.getState().reset(); resetAiKojoRuntimeForTests();
  useAiStore.getState().updateSettings({ dialogueActionsEnabled: false });
});
const reply = JSON.stringify({ lines: [{ text: "好啊，我陪你出去。" }] });
const agreed = JSON.stringify({ action: "allow-accompany", evidence: "我陪你出去" });
const finished = async () => vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
const start = () => expect(useGameStateStore.getState().startAiChatAction(1, "陪我出去好吗？")).toBe(true);

describe("second request dialogue action publication", () => {
  const menu = JSON.stringify({ lines: [{ text: "有什么事吗？" }], choice: { options: [
    { label: "陪我走走？", lines: [{ text: "好啊，我陪你出去。" }] },
    { label: "你先忙", lines: [{ text: "那我先走了。" }] },
    { label: "没事", lines: [{ text: "那就算了。" }] },
  ] } });
  it.each(["pick", "custom", "move"])("defers standalone accompaniment until a published reply (%s)", async mode => {
    const get = useGameStateStore.getState;
    const complete = vi.fn<AiProvider["complete"]>().mockResolvedValueOnce(reply);
    let release!: (value: string) => void;
    if (mode === "move") complete.mockImplementationOnce(() => new Promise<string>(resolve => { release = resolve; }));
    else complete.mockResolvedValueOnce(agreed);
    configureAiProviderForTests({ complete });
    publishReplyMenu(1, JSON.parse(menu));
    expect(complete).not.toHaveBeenCalled();
    const session = get().dialogueQueue[0]!;
    expect(await get().appendAiChatBranchAction(session.id, "陪我走走？", mode === "custom" ? undefined :
      [{ kind: "DIALOGUE_LINE", charaNum: 1, text: "好啊，我陪你出去。", timestamp: 1 }])).toBe(true);
    expect(complete).toHaveBeenCalledTimes(mode === "custom" ? 1 : 2);
    if (mode === "move") {
      const state = structuredClone(get().state!);
      state.master.location = "神社:鳥居";
      useGameStateStore.setState({ state });
      release(agreed);
    }
    await vi.waitFor(() => expect(useAiStore.getState().continuationPhase).toBeNull());
    if (mode !== "pick") {
      expect(get().state!.aiDialogueAccompany?.[1]).toBeUndefined();
      return;
    }
    expect(JSON.parse(complete.mock.calls[1]![0].user)).toMatchObject({
      player_text: "陪我走走？", character_text: "好啊，我陪你出去。",
    });
    const state = get().state!;
    expect(state.aiDialogueAccompany?.[1]?.phase).toBe("offer");
    expect(comf351HandlerEntry.execCheck!({ state, target: 1, actor: 0, commandNo: 351, now: () => 0,
      rng: { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! } }).ok).toBe(true);
  });
  it("uses a short second request and opens COM351 without changing stats or time", async () => {
    const before = structuredClone(useGameStateStore.getState().state!);
    const complete = vi.fn<AiProvider["complete"]>().mockResolvedValueOnce(reply).mockResolvedValueOnce(agreed);
    configureAiProviderForTests({ complete }); start(); await finished();
    const s = useGameStateStore.getState().state!;
    expect(complete).toHaveBeenCalledTimes(2);
    const request = complete.mock.calls[1]![0];
    expect(request).toMatchObject({ temperature: 0, maxTokens: 128, jsonMode: true });
    expect(JSON.parse(request.user)).toMatchObject({ player_text: "陪我出去好吗？", character_text: "好啊，我陪你出去。",
      available_actions: ["allow-accompany", "invite-accompany", "reject-accompany"], currently_following: false });
    expect(s.aiDialogueAccompany?.[1]).toBeDefined();
    expect(comf351HandlerEntry.execCheck!({ state: s, target: 1, actor: 0, commandNo: 351, now: () => 0,
      rng: { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! } }).ok).toBe(true);
    expect(s.charas[1]!.state).toEqual(before.charas[1]!.state); expect(s.time).toEqual(before.time);
    expect(useGameStateStore.getState().dialogueQueue[0]?.transcript.some(e => e.kind === "NARRATION" && /许可|30 分钟|判断|带出去/.test(e.text))).toBe(false);
  });
  it.each(["none", "invalid", "failure"])("keeps good dialogue when the judgment is %s", async kind => {
    const complete = vi.fn<AiProvider["complete"]>().mockResolvedValueOnce(reply);
    if (kind === "failure") complete.mockRejectedValueOnce(new Error("offline"));
    else complete.mockResolvedValueOnce(kind === "none" ? '{"action":"none"}' : 'broken');
    configureAiProviderForTests({ complete }); start(); await finished();
    expect(useGameStateStore.getState().state!.aiDialogueAccompany?.[1]).toBeUndefined();
    expect(useGameStateStore.getState().dialogueQueue[0]?.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.text.includes("我陪你出去"))).toBe(true);
  });
  it("does no second request when disabled", async () => {
    useAiStore.getState().updateSettings({ dialogueActionsEnabled: false });
    const complete = vi.fn<AiProvider["complete"]>().mockResolvedValue(reply);
    configureAiProviderForTests({ complete }); start(); await finished(); expect(complete).toHaveBeenCalledTimes(1);
  });
  it.each(["reset", "disable", "move"])("drops an in-flight result after %s", async kind => {
    let finish!: (value: string) => void;
    const complete = vi.fn<AiProvider["complete"]>().mockResolvedValueOnce(reply)
      .mockImplementationOnce(async () => new Promise<string>(resolve => { finish = resolve; }));
    configureAiProviderForTests({ complete }); start();
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(2));
    if (kind === "reset") useGameStateStore.getState().reset();
    if (kind === "disable") useAiStore.getState().updateSettings({ dialogueActionsEnabled: false });
    if (kind === "move") {
      const s = structuredClone(useGameStateStore.getState().state!); s.master.location = "elsewhere";
      useGameStateStore.setState({ state: s });
    }
    finish(agreed);
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    expect(useGameStateStore.getState().state?.aiDialogueAccompany?.[1]).toBeUndefined();
  });
  it("removes an accepted permission when the feature is turned off", async () => {
    const complete = vi.fn<AiProvider["complete"]>().mockResolvedValueOnce(reply).mockResolvedValueOnce(agreed);
    configureAiProviderForTests({ complete }); start(); await finished();
    expect(useGameStateStore.getState().state?.aiDialogueAccompany?.[1]).toBeDefined();
    useAiStore.getState().updateSettings({ dialogueActionsEnabled: false });
    expect(useGameStateStore.getState().state?.aiDialogueAccompany).toBeUndefined();
  });
  it("disabling one character does not cancel another character's promise", () => {
    const s = structuredClone(useGameStateStore.getState().state!);
    s.charas[2] = { ...structuredClone(s.charas[1]!), charaNum: 2 };
    for (const target of [1, 2]) {
      const i = prepareDialogueActionInput(s, target, `promise-${target}`, "", "我陪你出去")!;
      expect(acceptDialogueActionProposal(s, i, { action: "allow-accompany", evidence: i.characterText })).toBe("accepted");
    }
    useGameStateStore.setState({ state: s });
    useAiStore.getState().updateCharacterProfile(1, { enabled: false });
    expect(hasDialogueAccompanyPermit(useGameStateStore.getState().state!, 1)).toBe(false);
    expect(hasDialogueAccompanyPermit(useGameStateStore.getState().state!, 2)).toBe(true);
  });
  it("revokes an old agreement only on a validated refusal", async () => {
    const complete = vi.fn<AiProvider["complete"]>().mockResolvedValueOnce(reply).mockResolvedValueOnce(agreed)
      .mockResolvedValueOnce(JSON.stringify({ lines: [{ text: "今天不去了。" }] })).mockResolvedValueOnce('{"action":"cancel-accompany","evidence":"今天不去了"}');
    configureAiProviderForTests({ complete }); start(); await finished();
    expect(useGameStateStore.getState().state?.aiDialogueAccompany?.[1]).toBeDefined();
    start(); expect(hasDialogueAccompanyPermit(useGameStateStore.getState().state!, 1)).toBe(true);
    await finished(); expect(hasDialogueAccompanyPermit(useGameStateStore.getState().state!, 1)).toBe(false);
    expect(useGameStateStore.getState().state?.aiDialogueAccompany?.[1]?.phase).toBe("cancelled");
  });
  it("cannot revive an agreement by leaving and returning", async () => {
    const complete = vi.fn<AiProvider["complete"]>().mockResolvedValueOnce(reply).mockResolvedValueOnce(agreed);
    configureAiProviderForTests({ complete }); start(); await finished();
    const s = structuredClone(useGameStateStore.getState().state!); const location = s.master.location;
    s.master.location = "elsewhere"; useGameStateStore.setState({ state: s });
    const returned = structuredClone(useGameStateStore.getState().state!); returned.master.location = location;
    useGameStateStore.setState({ state: returned });
    expect(useGameStateStore.getState().state?.aiDialogueAccompany?.[1]).toBeUndefined();
  });
  it("bounds even a provider that ignores cancellation", async () => {
    configureAiProviderForTests({ complete: async () => new Promise<string>(() => {}) });
    const input = prepareDialogueActionInput(useGameStateStore.getState().state!, 1, "timeout-test", "出去吗", "好啊，我陪你出去")!;
    expect(await judgeRealtimeDialogueAction(input, { ...DEFAULT_AI_SETTINGS, timeoutMs: 20 })).toBeNull();
  });
  it("disabling the experiment during L1 leaves the dialogue request running", async () => {
    let finish!: (value: string) => void;
    const complete = vi.fn<AiProvider["complete"]>().mockImplementationOnce(async () => new Promise<string>(resolve => { finish = resolve; }));
    configureAiProviderForTests({ complete }); start();
    useAiStore.getState().updateSettings({ dialogueActionsEnabled: false }); finish(reply);
    await finished(); expect(complete).toHaveBeenCalledTimes(1);
    expect(useGameStateStore.getState().dialogueQueue[0]?.transcript.some(e => e.kind === "DIALOGUE_LINE")).toBe(true);
  });
  it("keeps the agreement receipt when COM351 publishes following state", async () => {
    const complete = vi.fn<AiProvider["complete"]>().mockResolvedValueOnce(reply).mockResolvedValueOnce(agreed);
    configureAiProviderForTests({ complete }); start(); await finished();
    const state = useGameStateStore.getState().state!;
    const result = comf351HandlerEntry.handler({ state, actor: 0, target: 1, commandNo: 351, now: () => 0,
      rng: { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! } });
    useGameStateStore.setState({ state: result.state });
    expect(hasDialogueOutingConsent(useGameStateStore.getState().state!, 1)).toBe(true);
    expect(useGameStateStore.getState().state?.aiDialogueAccompany?.[1]?.phase).toBe("following");
  });
  it.each(["none", "invalid", "offline"])("preserves an agreement through unrelated chat or judgment %s", async kind => {
    const complete = vi.fn<AiProvider["complete"]>().mockResolvedValueOnce(reply).mockResolvedValueOnce(agreed)
      .mockResolvedValueOnce(JSON.stringify({ lines: [{ text: "今天风挺舒服的。" }] }));
    if (kind === "offline") complete.mockRejectedValueOnce(new Error("offline"));
    else complete.mockResolvedValueOnce(kind === "none" ? '{"action":"none"}' : '{"action":"arbitrary"}');
    configureAiProviderForTests({ complete }); start(); await finished();
    const deadline = useGameStateStore.getState().state!.aiDialogueAccompany![1]!.expiresTick;
    start(); await finished();
    expect(hasDialogueAccompanyPermit(useGameStateStore.getState().state!, 1)).toBe(true);
    expect(useGameStateStore.getState().state!.aiDialogueAccompany![1]!.expiresTick).toBe(deadline);
  });
  it.each(["accept", "reject", "cancel"] as const)("waits for the player to %s an NPC invitation, then rejects repeat clicks", async response => {
    const complete = vi.fn<AiProvider["complete"]>().mockResolvedValueOnce(JSON.stringify({ lines: [{ text: "要不要和我一起出门？" }] }))
      .mockResolvedValueOnce('{"action":"invite-accompany","evidence":"要不要和我一起出门"}');
    configureAiProviderForTests({ complete }); start(); await finished();
    const s = useGameStateStore.getState().state!, id = s.aiDialogueAccompany![1]!.requestId;
    expect(s.aiDialogueAccompany![1]!.phase).toBe("invited");
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.同行] ?? 0).toBe(0);
    expect(useGameStateStore.getState().respondDialogueAccompanyAction(1, id, response)).toBe(true);
    const next = useGameStateStore.getState().state!;
    expect(useGameStateStore.getState().dialogueQueue).toHaveLength(1);
    expect(useGameStateStore.getState().dialogueQueue[0]!.transcript.at(-1)).toMatchObject({ kind: "DIALOGUE_LINE", charaNum: 0 });
    if (response === "accept") {
      const playerReply = next.eventLog.findIndex(event => event.kind === "DIALOGUE_LINE" && event.charaNum === 0 && event.text === "好，一起走吧。");
      const following = next.eventLog.findIndex(event => event.kind === "NARRATION" && event.text.includes("跟着来了"));
      expect(playerReply).toBeGreaterThanOrEqual(0); expect(following).toBeGreaterThan(playerReply);
    }
    expect((next.charas[1]!.state.CFLAG[CFLAG_ID.同行] ?? 0) > 0).toBe(response === "accept");
    expect(useGameStateStore.getState().respondDialogueAccompanyAction(1, id, response)).toBe(false);
    expect(complete).toHaveBeenCalledTimes(2);
  });
  it("settles a spoken end of following via COM351 and keeps the character reply", async () => {
    const s = structuredClone(useGameStateStore.getState().state!);
    s.time.tickValue = 600; s.time.hourOfDay = 10;
    s.master.state.CFLAG[CFLAG_ID.同行] = 60; s.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 60;
    useGameStateStore.setState({ state: s });
    const complete = vi.fn<AiProvider["complete"]>().mockResolvedValueOnce(JSON.stringify({ lines: [{ text: "我不跟着你了，就在这里分开吧。" }] }))
      .mockResolvedValueOnce('{"action":"stop-accompany","evidence":"我不跟着你了"}');
    configureAiProviderForTests({ complete }); start(); await finished();
    const next = useGameStateStore.getState().state!;
    expect(next.charas[1]!.state.CFLAG[CFLAG_ID.同行]).toBe(0);
    expect(next.time.tickValue).toBe(601);
    expect(useGameStateStore.getState().dialogueQueue[0]!.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.text.includes("这里分开"))).toBe(true);
  });
  it.each([
    [0, "带出去", true],
    [60, "解除同行", false],
  ] as const)("keeps COM351 with %i remaining consistent in narration, follow-up judgment and history", async (timer, label, following) => {
    const prior = currentIntentDeps();
    configureIntent({ dialogueRouter: { collect: () => [], resolveEventKojo: () => [],
      collectDetailed: () => ({ status: "not-authored", lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] }) } as any });
    try {
      const state = structuredClone(useGameStateStore.getState().state!);
      state.time.tickValue = 600;
      state.time.hourOfDay = 10;
      const flags = state.charas[1]!.state.CFLAG;
      flags[CFLAG_ID.好感度] = 60000;
      flags[CFLAG_ID.信頼度] = 400;
      flags[CFLAG_ID.延迟] = 60;
      flags[CFLAG_ID.同行] = state.master.state.CFLAG[CFLAG_ID.同行] = timer;
      useGameStateStore.setState({ state });
      const complete = vi.fn<AiProvider["complete"]>()
        .mockResolvedValueOnce(JSON.stringify({ lines: [{ text: "知道了。" }] }))
        .mockResolvedValueOnce(JSON.stringify({ action: "none" }));
      configureAiProviderForTests({ complete });
      useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 351 });
      await finished();
      expect(complete).toHaveBeenCalledTimes(2);
      const prompt = complete.mock.calls[0]![0].user;
      const command = JSON.parse(prompt.slice(prompt.indexOf("{"))).runtime.command;
      expect(command).toMatchObject({ id: 351, label });
      expect(command.accompaniment).toContain(following ? "开始同行" : "结束同行");
      expect(JSON.parse(complete.mock.calls[1]![0].user).player_text).toBe(label);
      expect(useAiStore.getState().interactionHistory.at(-1)).toMatchObject({ commandNo: 351, commandLabel: label });
      const remaining = useGameStateStore.getState().state!.charas[1]!.state.CFLAG[CFLAG_ID.同行] ?? 0;
      expect(remaining > 0).toBe(following);
    } finally { configureIntent(prior); }
  });

  it("judges ordinary COM300 kojo against the settled command state", async () => {
    const prior = currentIntentDeps();
    configureIntent({ dialogueRouter: { collect: () => [], resolveEventKojo: () => [],
      collectDetailed: () => ({ status: "not-authored", lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] }) } as any });
    try {
      const s = structuredClone(useGameStateStore.getState().state!); s.time.tickValue = 600; s.time.hourOfDay = 10;
      s.charas[1]!.state.CFLAG[CFLAG_ID.延迟] = 60;
      useGameStateStore.setState({ state: s });
      const complete = vi.fn<AiProvider["complete"]>().mockResolvedValueOnce(reply).mockResolvedValueOnce(agreed);
      configureAiProviderForTests({ complete });
      useGameStateStore.getState().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 300 });
      await finished();
      expect(complete).toHaveBeenCalledTimes(2);
      const next = useGameStateStore.getState().state!;
      expect(hasDialogueAccompanyPermit(next, 1)).toBe(true);
      expect(next.aiDialogueAccompany![1]!.issuedTick).toBe(next.time.tickValue);
    } finally { configureIntent(prior); }
  });
});
