// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import { configureAiProviderForTests, resetAiKojoRuntimeForTests } from "./kojo-runtime.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "./store.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import type { AiCompletionRequest } from "./types.js";
function response(request: AiCompletionRequest) {
  const grant = JSON.parse(request.user.split("relationship_grant: ")[1]!);
  return JSON.stringify({ lines: [{ text: "我记住了，谢谢你。" }], relationship_changes: [{ grant_id: grant.grant_id, favor_delta: 2, trust_delta: 1, evidence_ids: [grant.evidence_id], reason: "这次交流让我放心" }] });
}
beforeEach(() => {
  useGameStateStore.getState().reset(); resetAiKojoRuntimeForTests();
  useAiStore.getState().updateSettings({ ...DEFAULT_AI_SETTINGS, enabled: true, relationshipChangesEnabled: true, apiKey: "", model: "fixture", baseUrl: "http://localhost/v1" });
  const s = buildInitialState(1); s.charas[1]!.location = s.master.location;
  s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
  useGameStateStore.setState({ state: s });
});
afterEach(() => { useGameStateStore.getState().reset(); resetAiKojoRuntimeForTests(); useAiStore.getState().updateSettings({ relationshipChangesEnabled: false }); });
describe("free chat relationship publication", () => {
  it("independently validates a player transaction and the character's own relationship proposal", async () => {
    const get = useGameStateStore.getState;
    const state = get().state!;
    state.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
    state.money = 250;
    configureAiProviderForTests({ complete: async r => JSON.stringify({
      ...JSON.parse(response(r)), player_effects: { 金钱: -70 },
    }) });
    expect(get().startAiChatAction(1, "付了茶钱，谢谢她今天的帮助。")).toBe(true);
    await vi.waitFor(() => expect(get().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    expect(get().state!.aiRelationshipLedger?.accounts[1]?.sequence).toBe(1);
    expect(get().state!.money).toBe(180);
    expect(get().dialogueQueue[0]?.transcript.at(-1)).toMatchObject({ surface: "player-change", text: "玩家　金钱-70" });
  });
  it("publishes the reply and actual relationship delta together without time advance", async () => {
    const before = useGameStateStore.getState().state!;
    configureAiProviderForTests({ complete: async r => response(r) });
    expect(useGameStateStore.getState().startAiChatAction(1, "谢谢你今天的帮助。")).toBe(true);
    await vi.waitFor(() => expect(useGameStateStore.getState().state?.aiRelationshipLedger?.accounts[1]?.sequence).toBe(1));
    const ui = useGameStateStore.getState();
    expect(ui.state!.time).toEqual(before.time);
    expect(ui.state!.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBe((before.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0) + 2);
    expect(ui.dialogueQueue[0]?.transcript.some(e => e.kind === "NARRATION" && e.text.includes("好感度 +2"))).toBe(true);
  });
  it("does not settle partials, or late output after reset", async () => {
    let finish!: () => void;
    configureAiProviderForTests({ complete: async (r, _signal, partial) => {
      const raw = response(r); partial?.(raw); await new Promise<void>(resolve => { finish = resolve; }); return raw;
    } });
    useGameStateStore.getState().startAiChatAction(1, "今天辛苦了。");
    expect(useGameStateStore.getState().state?.aiRelationshipLedger).toBeUndefined();
    useGameStateStore.getState().reset(); finish();
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(useGameStateStore.getState().state).toBeNull();
  });
  it("rechecks the relationship switch before final commit", async () => {
    let finish!: () => void;
    configureAiProviderForTests({ complete: async r => { await new Promise<void>(resolve => { finish = resolve; }); return response(r); } });
    useGameStateStore.getState().startAiChatAction(1, "你好。");
    useAiStore.getState().updateSettings({ relationshipChangesEnabled: false }); finish();
    await vi.waitFor(() => expect(useGameStateStore.getState().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    expect(useGameStateStore.getState().state?.aiRelationshipLedger).toBeUndefined();
  });
  it("treats null optional fields as omitted instead of rejecting a valid relationship proposal", async () => {
    configureAiProviderForTests({ complete: async request => {
      const parsed = JSON.parse(response(request));
      return JSON.stringify({ ...parsed, action: null, choice: null });
    } });
    expect(useGameStateStore.getState().startAiChatAction(1, "谢谢你。")).toBe(true);
    await vi.waitFor(() => expect(useGameStateStore.getState().state?.aiRelationshipLedger?.accounts[1]?.sequence).toBe(1));
    // debugEntries is newest-first and a later narrative-skip entry lands after the
    // chat resolves, so index 0 is order-fragile. Ask for this feature instead.
    expect(useAiStore.getState().debugEntries.find((e) => e.feature === "ai-chat")?.status).toBe("success");
  });

  it("accepts a bare object for relationship_changes instead of failing the whole reply", async () => {
    // 提示词给的是对象示例，模型经常省略数组包裹；形状放宽不改变任何裁决，
    // 真正的 grant/证据/额度校验仍在 settleRelationshipProposal。
    configureAiProviderForTests({ complete: async request => {
      const parsed = JSON.parse(response(request));
      return JSON.stringify({ ...parsed, relationship_changes: parsed.relationship_changes[0] });
    } });
    expect(useGameStateStore.getState().startAiChatAction(1, "谢谢你。")).toBe(true);
    await vi.waitFor(() => expect(useGameStateStore.getState().state?.aiRelationshipLedger?.accounts[1]?.sequence).toBe(1));
    // debugEntries is newest-first and a later narrative-skip entry lands after the
    // chat resolves, so index 0 is order-fragile. Ask for this feature instead.
    expect(useAiStore.getState().debugEntries.find((e) => e.feature === "ai-chat")?.status).toBe("success");
  });

  it("keeps the reply when the relationship proposal is unusable", async () => {
    // 两条都不该再抛错把对白一起丢掉：坏形状 → 只丢提案并记录原因。
    for (const broken of [
      [{ grant_id: "x" }, { grant_id: "y" }],
      "不是数组也不是对象",
    ]) {
      useGameStateStore.getState().reset();
      resetAiKojoRuntimeForTests();
      const s = buildInitialState(1); s.charas[1]!.location = s.master.location;
      s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
      useGameStateStore.setState({ state: s });
      useAiStore.getState().updateSettings({ ...DEFAULT_AI_SETTINGS, enabled: true, relationshipChangesEnabled: true, apiKey: "", model: "fixture", baseUrl: "http://localhost/v1" });

      configureAiProviderForTests({ complete: async request => {
        const parsed = JSON.parse(response(request));
        return JSON.stringify({ ...parsed, relationship_changes: broken });
      } });
      expect(useGameStateStore.getState().startAiChatAction(1, "谢谢你。")).toBe(true);
      await vi.waitFor(() => expect(useAiStore.getState().debugEntries[0]?.status).toBe("success"));
      expect(useGameStateStore.getState().state?.aiRelationshipLedger).toBeUndefined();
      expect(useGameStateStore.getState().dialogueQueue[0]?.transcript
        .some(entry => entry.kind === "DIALOGUE_LINE" && entry.text.includes("我记住了"))).toBe(true);
      expect(useAiStore.getState().debugEntries[0]?.skipReason).toContain("关系提案");
      useAiStore.getState().clearDebug();
    }
  });
});
