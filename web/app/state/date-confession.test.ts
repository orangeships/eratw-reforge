// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildInitialState, useGameStateStore } from "./game-state-store.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "../ai/store.js";
import * as aiKojo from "../ai/kojo-runtime.js";
import * as ipc from "../ipc/tauri-bridge.js";
import { createBrowserKojoRouter } from "../game/kojo-router.js";
import { applyIntent, configureIntent, currentIntentDeps } from "../../../modernization/runtime/intent/apply-intent.js";
import { migrateGameState } from "../../../modernization/runtime/state/game-state-migration.js";
import { CFLAG_ID, TALENT_ID } from "../../../modernization/runtime/state/settlement.js";
import { dateEventChecksum } from "../../../modernization/runtime/world/date-event.js";
import { yesNoAnswer } from "../../../modernization/runtime/command/prompt.js";
import type { DialogueRouter } from "../../../modernization/runtime/kojo/types.js";
import { yuukaDate, yuukaNight } from "../../scripts/yuuka-host-fixture.js";
import { yuukaHostKojo } from "../../scripts/yuuka-host-kojo.js";

const get = useGameStateStore.getState;
const dependencies = currentIntentDeps();
const previousAi = useAiStore.getState();
const flags = () => get().state!.charas[68]!.state.CFLAG;
const transcript = () => get().pendingArrivalEvents?.flatMap(e => "text" in e ? [e.text] : []);

function relationship() {
  const state = yuukaDate(buildInitialState(0));
  expect(dateEventChecksum(state, 68)).toBeGreaterThan(550);
  return state;
}

let real: DialogueRouter;
beforeAll(async () => {
  real = createBrowserKojoRouter({ byChara: { 68: await yuukaHostKojo() } });
});

const refusalPrefix = "说是这么说，可你分明感觉到握着的幽香的手在颤抖";

function confirmReturn() {
  get().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 68, commandNo: 19998 });
  expect(get().pendingPrompt?.spec.question).toContain("回家");
  get().resolvePromptAnswer(yesNoAnswer(true));
}

beforeEach(() => {
  get().reset();
  useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled: false } });
  configureIntent({ dialogueRouter: real, counterEnabled: false });
  useGameStateStore.setState({ state: relationship() });
});
afterEach(() => {
  get().reset();
  configureIntent({ dialogueRouter: dependencies.router, counterEnabled: dependencies.counterEnabled });
  useAiStore.setState(previousAi);
  vi.restoreAllMocks();
});

describe("幽香南风天 DATE_EVENT_CONFESSION from the return command", () => {
  it("holds the trip until a reply, cancels without writes, then settles acceptance exactly once", () => {
    const before = get().state!;
    confirmReturn();
    expect(get().dialogueQueue[0]?.owner).toBe("sp-event");
    expect(get().pendingKojoChoice?.options.map(o => o.label)).toEqual(["接受（只能有1名恋人）", "拒绝", "取消回家"]);
    expect(transcript()).toContain("要正视和幽香的感情吗？");
    expect(get().state?.eventLog).toEqual(before.eventLog);
    expect(get().state?.time).toEqual(before.time);
    expect(get().state?.master.location).toBe(before.master.location);
    expect(applyIntent(get().state!, { kind: "ISSUE_COMMAND", actor: 0, commandNo: 300, target: 68 }).validation.ok).toBe(false);
    const old = get().pendingKojoChoice!;
    get().resolveKojoChoiceAction(2, old);
    expect(get().state).toEqual(before);
    confirmReturn();
    get().resolveKojoChoiceAction(1, old);
    expect(get().state?.dateSession?.confession?.step).toBe("answer");
    const yes = get().pendingKojoChoice!;
    get().resolveKojoChoiceAction(0, yes);
    expect(get().state?.dateSession).toBeNull();
    expect(get().state?.master.state.TALENT[TALENT_ID.恋人]).toBe(68);
    expect(flags()[13]! & 2).toBe(2);
    expect(flags()[1001]).toBe(5);
    expect(flags()[1003]).toBe(1);
    expect(transcript()).toContain("『我想进一步下去』");
    expect(transcript()).not.toContain("要正视和幽香的感情吗？");
    const settled = get().state;
    get().resolveKojoChoiceAction(0, yes);
    expect(get().state).toBe(settled);
    expect(settled?.eventLog.filter(e => e.kind === "COMMAND_ISSUED" && e.commandNo === 19998)).toHaveLength(1);
  });

  it.each([0, 1])("restores the refusal reader and revalidates the nested answer %s", async pick => {
    const before = get().state!;
    confirmReturn();
    const question = get().pendingKojoChoice!;
    get().resolveKojoChoiceAction(1, question);
    get().resolveKojoChoiceAction(1, question);
    expect(get().state?.time).toEqual(before.time);
    expect(flags()[1001]).toBe(4);
    expect(get().pendingKojoChoice?.options.map(o => o.label)).toEqual([
      "告诉幽香你只是想和她保持肉体关系", "沉默是今晚的康桥", "取消回家",
    ]);
    const stale = get().pendingKojoChoice!;
    const save = vi.spyOn(ipc, "saveState").mockResolvedValue(undefined);
    vi.spyOn(ipc, "listSaveSlots").mockResolvedValue([]);
    expect(await get().save("mock-date", 1)).toBe(true);
    const data = JSON.parse(JSON.stringify(save.mock.calls[0]![2]));
    expect(data.dateSession.confession).not.toHaveProperty("effects");
    vi.spyOn(ipc, "loadState").mockResolvedValue(data);
    expect(await get().restore("mock-date", 1)).toBe(true);
    get().openEyesAction();
    expect(get().state?.master.location).toBe(before.master.location);
    expect(transcript()).toContain(refusalPrefix);
    get().resolveKojoChoiceAction(pick, stale);
    expect(get().state?.dateSession?.confession?.step).toBe("refusal");
    get().resolveKojoChoiceAction(pick, get().pendingKojoChoice!);
    expect(get().state?.dateSession).toBeNull();
    expect(get().state?.master.state.TALENT[TALENT_ID.恋人] ?? 0).toBe(0);
    expect(flags()[1001]).toBe(3);
    expect(flags()[CFLAG_ID.好感度]).toBe(pick === 0 ? 1300 : 1700);
    expect(flags()[CFLAG_ID.信頼度]).toBe(pick === 0 ? 400 : 600);
    expect(transcript()).toContain(pick === 0 ? "「你这个混蛋！」" : "「我会等着的，等着你亲口对我说出这个答案」");
    expect(transcript()).not.toContain(refusalPrefix);
    expect(get().state?.eventLog.filter(e => e.kind === "DIALOGUE_LINE" && e.text === refusalPrefix)).toHaveLength(1);
  });

  it.each(["global", "agent"] as const)("keeps the native lover decision but suppresses personal effects with %s AI", mode => {
    const generate = vi.spyOn(aiKojo, "generateRealtimeAiKojo").mockRejectedValue(new Error("unexpected request"));
    confirmReturn();
    if (mode === "global") useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled: true, fullAiKojoEnabled: true } });
    else get().updateAgentSettingsAction({ masterEnabled: true });
    get().resolveKojoChoiceAction(0);
    expect(get().state?.master.state.TALENT[TALENT_ID.恋人]).toBe(68);
    expect(flags()[1001]).toBe(4);
    expect(flags()[1003] ?? 0).toBe(0);
    expect(transcript()).toContain("『我想进一步下去』");
    expect(generate).not.toHaveBeenCalled();
  });

  it("ignores pre-v62, malformed and mismatched prompts and never commits an unsupported refusal", () => {
    confirmReturn();
    get().resolveKojoChoiceAction(1);
    const waiting = get().state!;
    const baseline = buildInitialState(0);
    expect(migrateGameState({ ...waiting, schemaVersion: 61 }, baseline).state.dateSession?.confession).toBeUndefined();
    const invalid = structuredClone(waiting);
    invalid.dateSession!.confession!.options = [];
    expect(migrateGameState(invalid, baseline).state.dateSession?.confession).toBeUndefined();
    const routes = createBrowserKojoRouter({ byChara: {} });
    routes.resolveSpEventKojoInteractive = () => ({ status: "unsupported", pending: null, effects: [], lines: [],
      diagnostics: [], unsupportedEffects: ["invalid"], unsupportedPredicates: [] });
    configureIntent({ dialogueRouter: routes });
    get().resolveKojoChoiceAction(0);
    expect(get().state).toEqual(waiting);
    expect(get().error).toContain("取消");
    get().clearArrivalPopup();
    expect(get().state?.dateSession?.confession).toBeUndefined();
  });

  it.each([false, true])("leaves even the rejection prefix uncommitted after a mid-choice AI switch (%s)", enabled => {
    useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled: !enabled } });
    confirmReturn();
    get().resolveKojoChoiceAction(1);
    expect(get().state?.dateSession?.confession?.step).toBe("refusal");
    expect(flags()[1001]).toBe(4);
    useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled } });
    get().resolveKojoChoiceAction(1);
    expect(transcript()).toContain("「我会等着的，等着你亲口对我说出这个答案」");
    expect(flags()[1001]).toBe(4);
    expect(flags()[CFLAG_ID.好感度]).toBe(1500);
    expect(flags()[CFLAG_ID.信頼度]).toBe(500);
  });

  it.each([false, true])("protects a question read with AI before or after a save (AI at start %s)", async enabled => {
    useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled } });
    confirmReturn();
    const data = (await ipc.exportSaveDocument(get().state)).state;
    expect(data).toHaveProperty("dateSession.confession.allowPersonalEffects", !enabled);
    expect(data).not.toHaveProperty("aiPresentationActive");
    useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled: !enabled } });
    vi.spyOn(ipc, "loadState").mockResolvedValue(data);
    vi.spyOn(ipc, "listSaveSlots").mockResolvedValue([]);
    expect(await get().restore("protected-date", 1)).toBe(true);
    expect(get().state?.dateSession?.confession?.allowPersonalEffects).toBe(false);
    useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled: false } });
    get().resolveKojoChoiceAction(0);
    expect(get().state?.master.state.TALENT[TALENT_ID.恋人]).toBe(68);
    expect(flags()[1001]).toBe(4);
    expect(flags()[1003] ?? 0).toBe(0);
  });
});

describe("幽香南风天 EVENT 31 through the sleep owner", () => {
  it.each([[false, false], [false, true], [true, false], [true, true]])(
    "publishes the monologue in the night report once (AI %s, met today %s)", async (enabled, met) => {
      const state = yuukaNight(relationship(), met);
      useGameStateStore.setState({ state });
      useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled } });
      get().finishSleepAction();
      await get().awaitNightCycle();
      const next = get().state!;
      expect(get().error).toBeNull();
      expect(next.sleepSession).toBeNull();
      const header = "▼幽香的呢喃";
      const lines = next.nightReport?.flatMap(e => e.kind === "DIALOGUE_LINE" && e.charaNum === 68 ? [e.text] : []) ?? [];
      expect(lines.filter(text => text === header)).toHaveLength(1);
      expect(lines.length).toBeGreaterThan(1);
      expect(next.eventLog.some(e => e.kind === "DIALOGUE_LINE" && e.text === header)).toBe(false);
      expect(flags()[1401] ?? 0).toBe(met || enabled ? 0 : 8);
      expect((flags()[1402] ?? 0) > 0).toBe(!enabled);
      expect(flags()[1301] ?? 0).toBe(met || enabled ? 0 : 1);
      expect(flags()[1210]).toBe(met && !enabled ? 0 : 1);
      expect(flags()[1001]).toBe(met && !enabled ? 5 : 4);
    },
  );
});
