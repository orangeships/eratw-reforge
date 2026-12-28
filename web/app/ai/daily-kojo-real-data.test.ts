// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configureIntent, currentIntentDeps } from "../../../modernization/runtime/intent/apply-intent.js";
import { createRng } from "../../../modernization/runtime/command/rng.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { createBrowserKojoRouter, type BrowserKojoBundle } from "../game/kojo-router.js";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import { buildAiKojoCompletion } from "./context.js";
import { dailySource, DAILY_SOURCES, recentlyPerformed } from "./daily-kojo.js";
import { configureAiProviderForTests, prepareRealtimeAiKojo, recordAiCommand } from "./kojo-runtime.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "./store.js";

const router = createBrowserKojoRouter(JSON.parse(readFileSync("app/game/kojo.bundle.json", "utf8")) as BrowserKojoBundle);
const cases = [
  [1, "0", 217284], [1, "2", 271605], [1, "2", 108642], [1, "3", 54321],
  [11, "0", 54321], [11, "0", 162963], [11, "1", 271605],
  [17, "1", 217284], [17, "1", 271605], [120, "0", 54321], [120, "1", 108642],
  [1, "2", 543210], [1, "3", 325926], [11, "0", 325926], [11, "0", 543210],
  [17, "1", 108642], [17, "1", 543210], [120, "1", 325926], [120, "1", 271605],
] as const;

afterEach(() => {
  useAiStore.getState().resetEphemeral();
  useAiStore.setState({ settings: DEFAULT_AI_SETTINGS });
});

describe("ordinary commands on the static player tree", () => {
  it.each([
    { full: false, variant: "0", interactive: true, fail: false },
    { full: true, variant: "0", interactive: true, fail: false },
    { full: false, variant: "2", interactive: false, fail: false },
    { full: true, variant: "2", interactive: false, fail: false },
    { full: true, variant: "0", interactive: true, fail: true },
  ])("respects author choices before a scene (variant $variant, full AI $full, failure $fail)", async ({ full, variant, interactive, fail }) => {
    const previous = currentIntentDeps().router;
    const game = useGameStateStore.getState;
    const state = buildInitialState(100);
    state.sleepSession = null;
    state.master.location = state.charas[1]!.location = "神社:居間";
    state.master.state.CFLAG[CFLAG_ID.睡眠] = state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    state.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 320;
    state.selectedKojoVariants = { 1: variant };
    state.agentRuntime!.settings.masterEnabled = true;
    state.agentRuntime!.activeRoster = [1];
    useAiStore.setState({ interactionHistory: [], settings: { ...DEFAULT_AI_SETTINGS, enabled: true, kojoEnabled: true,
      fullAiKojoEnabled: full, narrativeEnabled: true, baseUrl: "http://localhost", model: "test", apiKey: "" } });
    useGameStateStore.setState({ state, dialogueQueue: [], pendingPrompt: null });
    configureIntent({ dialogueRouter: router });
    const complete = vi.fn(async (_request: { user: string }) => JSON.stringify({
      lines: [{ text: "你倒是帮我腾只手呀。" }],
      choice: { options: [
        { label: "托稳茶盘", lines: [{ text: "好了，可以松手了。" }] },
        { label: "解开绳结", lines: [{ text: "别拽断了。" }] },
        { label: "「你先挑一只。」", lines: [{ text: "那只高的。" }] },
      ] },
    }));
    if (fail) complete.mockRejectedValueOnce(new Error("optional follow-through unavailable"));
    configureAiProviderForTests({ complete });
    try {
      const tick = state.time.tickValue;
      game().applyIntentAction({ kind: "ISSUE_COMMAND", commandNo: 301, actor: 0, target: 1 });
      const first = game().dialogueQueue[0]!;
      const choice = game().pendingKojoChoice;
      if (interactive) {
        expect(choice).toMatchObject({ kind: "command", commandNo: 301, charaNum: 1 });
        expect(complete).not.toHaveBeenCalled();
        expect(first.everyday).toBeUndefined();
        expect(game().state!.time.tickValue).toBe(tick + 30);
        game().resolveKojoChoiceAction(0);
        expect(game().pendingKojoChoice).toBeNull();
        expect(game().dialogueQueue[0]?.transcript.filter(e => e.kind === "DIALOGUE_LINE"))
          .toEqual(expect.arrayContaining(first.transcript.filter(e => e.kind === "DIALOGUE_LINE")
            .map(e => expect.objectContaining({ text: e.text }))));
      } else expect(choice).toBeNull();
      const settled = game().dialogueQueue[0]!;
      await vi.waitFor(() => expect(game().dialogueQueue[0]?.aiRequestId).toBeUndefined());
      const session = game().dialogueQueue[0];
      expect(game().state!.time.tickValue).toBe(tick + 30);
      expect(complete).toHaveBeenCalledOnce();
      if (choice) expect(complete.mock.calls[0]![0].user).toContain(JSON.stringify({ selected: choice.options[0]!.label }));
      if (fail) {
        expect(session?.id).toBe(first.id);
        expect(session?.transcript).toEqual(settled.transcript);
        expect(session?.pendingAfterScene).toBeUndefined();
        expect(session?.everyday).toBeUndefined();
        expect(useAiStore.getState().interactionHistory.some(e => e.source === "command" && e.everydayBeat)).toBe(false);
        return;
      }
      expect(session).toMatchObject({ id: first.id, everyday: "scene", owner: "command", aiCharaNum: 1 });
      expect(session?.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.aiChoice?.options.length === 3)).toBe(true);
      if (interactive || !full) expect(session?.transcript.some(e => e.kind === "DIALOGUE_LINE" && e.charaNum === 1 && e.origin !== "ai")).toBe(true);
    } finally {
      configureAiProviderForTests(null);
      configureIntent({ dialogueRouter: previous });
      game().reset();
    }
  }, 30000);
});

describe("daily authored COM300 on the static player tree", () => {
  it("keeps a resolved self-answer or a reversal outside the curated cast, once per recent window", () => {
    const state = buildInitialState(1);
    const settings = { ...DEFAULT_AI_SETTINGS, fullAiKojoEnabled: true };
    for (const [target, draw] of [[5, 5], [57, 2], [65, 1], [66, 5]] as const) {
      state.selectedKojoVariants = { [target]: "0" };
      state.charas[target]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
      const settled = router.collectInteractive!(target, 300, state, createRng(draw * 54321), []);
      const events = settled.lines.map(line => ({ kind: "DIALOGUE_LINE" as const,
        charaNum: target, text: line.text, form: line.form, timestamp: 1 }));
      const source = dailySource(target, "0", settled, events);
      expect(source?.source, String(target)).toBe("local-reversal");
      expect(dailySource(target, "0", { ...settled, status: "unsupported" }, events)).toBeUndefined();
      expect(dailySource(target, "0", settled, events.slice(1))).toBeUndefined();
      expect(dailySource(target, "0", settled, events.map(e => ({ ...e, charaNum: 0 })))).toBeUndefined();
      const build = () => {
        const entry = recordAiCommand({ state, target, commandNo: 300, outcome: "ok", events });
        return buildAiKojoCompletion({ beforeState: state, afterState: state, settings, target, events,
          historyEntryId: entry.id, requestId: entry.id, commandNo: 300, routeStatus: "authored-reference" }, settled);
      };
      if (target === 65) {
        expect(build()?.user).toContain("手头还有事");
        continue;
      }
      expect(build()).toBeNull();
      expect(build()?.user).toContain(target === 57 ? "刚才叫停" : "刚演过");
    }
  });

  it("keeps a question open instead of cutting to a new routine, until the scene changes", () => {
    const state = buildInitialState(1);
    const target = 11;
    state.charas[target]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    const settings = { ...DEFAULT_AI_SETTINGS, fullAiKojoEnabled: true };
    const settled = router.collectInteractive!(target, 300, state, createRng(54321), []);
    const events = settled.lines.map(line => ({ kind: "DIALOGUE_LINE" as const,
      charaNum: target, text: line.text, form: line.form, timestamp: 1 }));
    const first = recordAiCommand({ state, target, commandNo: 300, outcome: "ok",
      events: [{ kind: "DIALOGUE_LINE", charaNum: target, text: "你猜这回是谁？", timestamp: 0 }] });
    const second = recordAiCommand({ state, target, commandNo: 300, outcome: "ok", events });
    const build = () => buildAiKojoCompletion({ beforeState: state, afterState: state, settings, target, events,
      historyEntryId: second.id, requestId: second.id, commandNo: 300, routeStatus: "authored-reference" }, settled);
    expect(build()?.user).toContain("谜底");
    expect(build()?.system).toContain("没说新台词");
    useAiStore.setState({ interactionHistory: [first, { ...second, sceneEpoch: first.sceneEpoch + 1 }] });
    expect(build()).toBeNull();
  });
  it("distinguishes a paraphrased bit from just mentioning one of the dolls", () => {
    const dolls = DAILY_SOURCES.find(source => source.target === 17 && source.treatment === "adapt")!;
    expect(recentlyPerformed(dolls, ["上海！"])).toBe(false);
    expect(recentlyPerformed(dolls, ["蓬莱拉着上海，绕着来客飞了半圈。"])).toBe(true);
  });
  it("feeds twenty resolved turns per speaker through the same daily request builder", () => {
    const state = buildInitialState(1);
    const settings = { ...DEFAULT_AI_SETTINGS, fullAiKojoEnabled: true };
    for (const [target, variant] of [[1, "2"], [11, "0"], [17, "1"], [120, "0"]] as const) {
      useAiStore.getState().resetEphemeral();
      state.selectedKojoVariants = { [target]: variant };
      state.charas[target]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
      const plans = new Set<string>();
      for (let i = 1; i <= 20; i++) {
        const settled = router.collectInteractive!(target, 300, state, createRng(i * 54321), []);
        expect(settled.status).toBe("resolved");
        expect(settled.pending).toBeNull();
        const events = settled.lines.map(line => ({ kind: "DIALOGUE_LINE" as const,
          timestamp: i, charaNum: target, text: line.text, form: line.form }));
        const history = recordAiCommand({ state, commandNo: 300, events, target, outcome: "ok" });
        const result = buildAiKojoCompletion({ requestId: "turn-" + i, target, historyEntryId: history.id,
          commandNo: 300, beforeState: state, afterState: state, events, settings, routeStatus: "authored-reference" }, settled);
        const motive = result ? JSON.parse(result.user.slice(result.user.indexOf("{"))).generation.motive : "original";
        plans.add(motive);
        if (i === 1) expect(motive).not.toContain("刚演过");
        // No provider in this replay. History therefore retains the visible
        // original transcript, just like the normal failed-request path.
      }
      expect(plans.size).toBeGreaterThan(1);
    }
  }, 60000);

  it("recognizes only the exact settled actor, variant and transcript and keeps effects with the original", () => {
    const state = buildInitialState(1);
    const hits = new Set();
    useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled: true, kojoEnabled: true,
      fullAiKojoEnabled: true, baseUrl: "http://localhost", model: "test" } });
    for (const [target, variant, seed] of cases) {
      state.selectedKojoVariants = { [target]: variant };
      state.charas[target]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
      const resolve = (choices: number[]) => router.collectInteractive!(target, 300, state, createRng(seed), choices);
      const first = resolve([]);
      const settled = first.pending ? resolve([0]) : first;
      const events = settled.lines.map(line => ({ kind: "DIALOGUE_LINE" as const, timestamp: 1, charaNum: target, text: line.text, form: line.form }));
      expect(settled.status).toBe("resolved");
      if (first.pending) expect(dailySource(target, variant, first, events)).toBeUndefined();
      const source = dailySource(target, variant, settled, events);
      expect(source, [target, variant, seed].join("/")).toBeDefined();
      hits.add(source!.source);
      expect(dailySource(target, "99", settled, events)).toBeUndefined();
      expect(dailySource(target, variant, { ...settled, status: "gated" }, events)).toBeUndefined();
      expect(dailySource(target, variant, { ...settled, unsupportedEffects: ["unknown"] }, events)).toBeUndefined();
      expect(dailySource(target, variant, settled, events.map(e => ({ ...e, charaNum: 99 })))).toBeUndefined();
      expect(dailySource(target, variant, settled, events.slice(1))).toBeUndefined();
      const input = { target, commandNo: 300, beforeState: state, afterState: state, seed, events, router,
        outcome: "ok" as const, historyEntryId: "current", authoredResolution: settled };
      const snapshot = JSON.stringify(settled);
      const onKeepOriginal = vi.fn();
      const result = prepareRealtimeAiKojo({ ...input, onKeepOriginal });
      expect(JSON.stringify(settled)).toBe(snapshot);
      expect(onKeepOriginal).toHaveBeenCalledTimes(source!.treatment === "original"
        && !settled.effects.length && !settled.hostEvents?.length ? 1 : 0);
      if (source!.treatment === "original" || settled.effects.length) {
        expect(result, source!.source).toBeNull();
      } else {
        expect(result?.completion.user).toContain(source!.direction);
        expect(result?.completion.user).not.toContain(source!.source);
      }
      if (target === 11 && seed === 54321) {
        const event = { target, commandNo: 300, outcome: "ok" as const, state, events };
        recordAiCommand(event);
        const historyEntryId = recordAiCommand(event).id;
        expect(prepareRealtimeAiKojo({ ...input, historyEntryId })?.completion.user).toContain("刚演过");
        useAiStore.getState().resetEphemeral();
        expect(prepareRealtimeAiKojo({ ...input, historyEntryId })).toBeNull();
      }
    }
    expect(hits.size).toBe(DAILY_SOURCES.length);
  }, 60000);
});
