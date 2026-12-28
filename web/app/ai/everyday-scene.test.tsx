// @vitest-environment jsdom
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { configureIntent } from "../../../modernization/runtime/intent/apply-intent.js";
import type { DialogueRouter } from "../../../modernization/runtime/kojo/types.js";
import { ABL_ID, BASE_ID, CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { tableCheck } from "../../../modernization/runtime/story/table-turn.js";
import * as sceneRolls from "../../../modernization/runtime/story/scene-rolls.js";
import { buildInitialState, useGameStateStore } from "../state/game-state-store.js";
import { useSceneStore } from "../state/scene-store.js";
import { useUiPreferences } from "../state/ui-preferences.js";
import GameClient from "../game/GameClient.js";
import { useAiStore } from "./store.js";
import { configureAiProviderForTests, recordAiCommand, resetAiKojoRuntimeForTests } from "./kojo-runtime.js";
import { archivedCharacterBlocks } from "./memory-archive.js";
import { everydayCue } from "./everyday-scene.js";
import { conversationOwner } from "./conversation-turns.js";
import { tableSceneText } from "./table-host.js";
import type { AiCompletionRequest } from "./types.js";

const get = useGameStateStore.getState;
const original = "小心烫。";
function setup(authored: boolean) {
  const lines = authored ? [{ text: original, form: "PRINTFORML" }] : [];
  configureIntent({ dialogueRouter: { collect: () => lines, resolveEventKojo: () => [],
    collectDetailed: () => ({ status: authored ? "resolved" : "not-authored",
      lines, effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] }),
  } as unknown as DialogueRouter });
}
const scene = {
  lines: [{ text: "她把杯子挪开。桌上的水印偏偏缺了一角。", form: "PRINTFORMDL" },
    { text: "「你那只，底下也有个豁口？」" }],
  choice: { options: [
    { label: "把两只杯底拼起来", effects: { 情绪: 3 }, lines: [{ text: "「咦，合得上。那柜子里还有一只呢？」" }] },
    { label: "拿指尖沿缺口走一圈", lines: [{ text: "「别划着手。昨晚还没有的。」" }] },
    { label: "把自己的杯子推给她", lines: [{ text: "「你倒是舍得，先让我喝完这口。」" }] },
  ] },
};
const complete = vi.fn(async (_request: AiCompletionRequest) => JSON.stringify(scene));
function issue(commandNo = 301) {
  get().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo });
}
async function done() {
  await vi.waitFor(() => expect(get().dialogueQueue[0]?.aiRequestId).toBeUndefined());
  return get().dialogueQueue[0]!;
}
function Live() {
  const state = useGameStateStore(s => s.state);
  return state ? <GameClient state={state} onIntent={get().applyIntentAction} sceneDialogue /> : null;
}
const oldScene = useSceneStore.getState();
const oldUi = useUiPreferences.getState();
const oldSettings = useAiStore.getState().settings;
describe("daily play through an ordinary command", () => {
  beforeEach(() => {
    window.localStorage.clear();
    get().reset();
    resetAiKojoRuntimeForTests();
    useAiStore.setState({ interactionHistory: [], settings: { ...oldSettings, enabled: true, narrativeEnabled: true,
      kojoEnabled: true, fullAiKojoEnabled: false, model: "test", baseUrl: "http://localhost", apiKey: "test" } });
    const s = buildInitialState(100);
    s.sleepSession = null;
    s.master.location = s.charas[1]!.location = "神社:居間";
    s.master.state.CFLAG[CFLAG_ID.睡眠] = s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    s.agentRuntime!.settings.masterEnabled = true;
    s.agentRuntime!.activeRoster = [1];
    s.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 320;
    s.charas = { 1: s.charas[1]! };
    useGameStateStore.setState({ state: s, dialogueQueue: [], pendingPrompt: null });
    useSceneStore.setState({ screen: "mainGame", interaction: { open: false, rootCommandNo: null, eventLogIndexAtOpen: 0 } });
    setup(false);
    complete.mockClear();
    configureAiProviderForTests({ complete });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    cleanup();
    get().reset();
    configureAiProviderForTests(null);
    useSceneStore.setState(oldScene);
    useUiPreferences.setState(oldUi);
    useAiStore.setState({ settings: oldSettings, interactionHistory: [] });
  });

  it.each([true, false])("presents a scene in command order, with or without a clean author line (%s)", async authored => {
    setup(authored);
    const tick = get().state!.time.tickValue;
    issue();
    const session = await done();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0]![0].system.includes("日常插曲")).toBe(true);
    expect(session.everyday).toBe("scene");
    const text = session.transcript.flatMap(e => e.kind === "DIALOGUE_LINE" ? [e.text] : []);
    expect(text).toEqual([...(authored ? [original] : []), ...scene.lines.map(l => l.text)]);
    expect(get().state!.time.tickValue).toBe(tick + 30);
    expect(everydayCue(get().state!, 1, 301, "another")).toEqual({ invite: false });
    const entry = scene.choice.options[0]!;
    const reply = [{ kind: "DIALOGUE_LINE" as const, timestamp: 1, charaNum: 1, text: entry.lines[0]!.text }];
    expect(await get().appendAiChatBranchAction(session.id, entry.label, reply)).toBe(true);
    expect(get().dialogueQueue[0]?.transcript.at(-1)).toMatchObject({ kind: "NARRATION", text: "情绪+3" });
    expect(await get().appendAiChatBranchAction(session.id, entry.label, reply)).toBe(false);
    const archive = archivedCharacterBlocks(get().state!.agentRuntime!, 1).at(-1)!.record;
    expect(archive.lines).toContainEqual({ speaker: "player", text: entry.label });
    expect(JSON.stringify(archive)).not.toContain("昨晚还没有的");
    const later = get().state!;
    later.time.tickValue += 120;
    const cue = everydayCue(later, 1, 300, "later");
    expect(cue?.invite && cue.earlier?.text).toContain(entry.label);
    later.charas[2] = { ...later.charas[1]!, charaNum: 2 };
    expect(JSON.stringify(everydayCue(later, 1, 300, "later"))).not.toContain(entry.label);
  });

  it("keeps a failed or formulaic after-scene out, without losing the original or repeating the cost", async () => {
    setup(true);
    complete.mockResolvedValueOnce(JSON.stringify({ ...scene, lines: [{ text: "趁空闲坐一会儿" }] }));
    const tick = get().state!.time.tickValue;
    issue();
    const session = await done();
    expect(complete).toHaveBeenCalledOnce();
    expect(session.transcript.flatMap(e => e.kind === "DIALOGUE_LINE" ? [e.text] : [])).toEqual([original]);
    expect(session.everyday).toBeUndefined();
    expect(get().state!.time.tickValue).toBe(tick + 30);
    expect(useAiStore.getState().interactionHistory.at(-1)).not.toHaveProperty("everydaySource");
  });

  it("uses an actual duel result even when initiative misses, without reusing the same premise", () => {
    const state = get().state!;
    const draw = sceneRolls.rollScene("duel");
    vi.spyOn(sceneRolls, "rollScene").mockReturnValue({ ...draw, hits: [] });
    const entry = recordAiCommand({ state, target: 1, commandNo: 483, outcome: "ok", events: [] });
    const result = { commandNo: 483 as const, playerWon: false, opponentId: 1, rounds: 6,
      playerLead: "螳螂", opponentLead: "独角仙" };
    const evidence = { events: [{ kind: "NARRATION" as const, text: "胜负已分。", timestamp: 0, commandResult: result }] };
    const first = everydayCue(state, 1, 483, entry.id, undefined, evidence);
    expect(first).toMatchObject({ invite: true, plan: { lane: "agency" }, direction: { detail: result } });
    if (!first?.invite) throw Error("missing duel cue");
    useAiStore.getState().patchCommandHistory(entry.id, { everydaySource: first.plan.source });
    state.time.tickValue += 30;
    expect(everydayCue(state, 1, 483, "next", undefined, evidence)).toEqual({ invite: false });
  });

  it("lets a disclosed plan take priority during ordinary help, without telling a bystander", () => {
    const state = get().state!;
    const now = state.time.tickValue;
    state.personalPlans = { pending: { 1: { id: "appointment", actor: 1, kind: "meet", disclosed: true,
      destination: "神社:参道", depart: now + 10, start: now + 30, end: now + 60, work: "keep", status: "planned" } }, recent: [] };
    state.lifeHistory = [{ partner: 1, day: state.time.dayIndex, outcome: "roadWin" }];
    vi.spyOn(sceneRolls, "rollScene").mockReturnValue({ ...sceneRolls.rollScene("help"), hits: ["agency"] });
    const cue = everydayCue(state, 1, 304, "help");
    expect(cue).toMatchObject({ invite: true, plan: { source: "plan:appointment" },
      direction: { detail: expect.stringContaining("神社:参道") } });
    state.personalPlans.pending[1]!.disclosed = false;
    expect(everydayCue(state, 1, 304, "help")).toMatchObject({ direction: { detail: expect.stringContaining("弹幕") } });
    state.charas[2] = { ...state.charas[1]!, charaNum: 2 };
    expect(everydayCue(state, 1, 304, "help")).toEqual({ invite: false });
  });

  it("can invite a quiet observer by the third action without granting access to command text", () => {
    const state = get().state!;
    state.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 0;
    vi.spyOn(sceneRolls, "rollScene").mockReturnValue({ ...sceneRolls.rollScene("observer"), hits: ["agency"] });
    for (let i = 1; i <= 3; i++) {
      state.time.tickValue += 10;
      const entry = recordAiCommand({ state, target: 0, commandNo: 418, outcome: "ok",
        events: [{ kind: "NARRATION", timestamp: 0, text: "不共享的指令详情" }] });
      const cue = everydayCue(state, 1, 418, entry.id);
      expect(cue?.invite).toBe(i === 3);
      expect(useAiStore.getState().interactionHistory.at(-1)).toMatchObject({ witnessIds: [], everydayObserver: 1 });
      expect(JSON.stringify(cue)).not.toContain("不共享的指令详情");
      if (i === 3) expect(cue).toMatchObject({ plan: { source: "silent:1" } });
    }
  });

  it("keeps world news in the existing conversation, never sending a private trace or showing a menu", async () => {
    setup(true);
    const state = get().state!;
    useAiStore.getState().updateSettings({ sceneTracesEnabled: true });
    state.sceneTraces = { attemptedDay: state.time.dayIndex, entries: [{ location: state.master.location,
      description: "桥头的告示被雨打湿了。", privateNote: "不公开的来由", characterId: 2,
      createdAt: state.time.tickValue, days: 1 }] };
    vi.spyOn(sceneRolls, "rollScene").mockReturnValue({ ...sceneRolls.rollScene("news"), hits: ["world", "agency"] });
    complete.mockResolvedValueOnce(JSON.stringify({ ...scene, lines: [{ text: "告示上只剩落款还认得清。" }] }));
    issue(300);
    const session = await done();
    expect(complete.mock.calls[0]![0].user).toContain("桥头的告示");
    expect(complete.mock.calls[0]![0].user).not.toContain("不公开的来由");
    expect(session.transcript.at(-1)).toMatchObject({ text: "告示上只剩落款还认得清。" });
    expect(session.transcript.at(-1)).not.toHaveProperty("aiChoice");
    expect(session.everyday).toBeUndefined();
    expect(useAiStore.getState().interactionHistory.at(-1)).toMatchObject({ everydaySource: expect.stringMatching(/^trace:/) });
  });

  it("can stop waiting on an optional follow-through without cancelling the command", async () => {
    setup(true);
    let completeLate!: (value: string) => void;
    complete.mockImplementationOnce(() => new Promise(resolve => { completeLate = resolve; }));
    const tick = get().state!.time.tickValue;
    issue();
    expect(get().state!.time.tickValue).toBe(tick + 30);
    render(<Live />);
    await waitFor(() => expect(complete).toHaveBeenCalledOnce());
    fireEvent.click(await screen.findByText("[不等了]"));
    const session = await done();
    completeLate(JSON.stringify(scene));
    await Promise.resolve();
    expect(get().state!.time.tickValue).toBe(tick + 30);
    expect(session.transcript.flatMap(e => e.kind === "DIALOGUE_LINE" ? [e.text] : [])).toEqual([original]);
    expect(get().dialogueQueue[0]?.pendingAfterScene).toBeUndefined();
  });

  it("keeps dialogue and an attributed gesture separate when a provider mixes them", async () => {
    setup(true);
    const reply = { ...scene, lines: [{ form: "PRINTFORML", text: "她把壶放下：“慢点。”" }] };
    complete.mockResolvedValueOnce(JSON.stringify(reply));
    issue();
    const session = await done();
    expect(session.transcript.filter(e => e.kind === "DIALOGUE_LINE").slice(-2)).toMatchObject([
      { text: "她把壶放下。", form: "PRINTFORMDL" },
      { text: "慢点。", form: "PRINTFORML", aiChoice: { options: expect.any(Array) } },
    ]);
  });

  it("does not interrupt a greeting or a player with narrative off", async () => {
    setup(true);
    issue(300);
    await done();
    get().clearArrivalPopup();
    useAiStore.getState().updateSettings({ narrativeEnabled: false });
    issue();
    await done();
    expect(complete).not.toHaveBeenCalled();
  });
  it("gives an onlooker room to react to a missed catch without changing the catch or repeating the cost", async () => {
    const state = get().state!;
    state.master.location = state.charas[1]!.location = "神社:妖精的大樹";
    state.items = { 25: 1 };
    state.master.state.BASE[BASE_ID.体力] = state.master.state.BASE[BASE_ID.気力] = 2000;
    complete.mockResolvedValueOnce(JSON.stringify({
      lines: [{ text: "「停一下。你听，它还在响呢。」" }],
      choice: { options: [
        { label: "把网口贴到树干上", lines: [{ text: "「底下，往下一点。」" }] },
        { label: "「是不是你袖子里那只？」", lines: [{ text: "「……你别动。」" }] },
        { label: "屏住呼吸，等它先动", lines: [{ text: "「叶子上。喏，朝着光看。」" }] },
      ] },
    }));
    get().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 449, netCast: { spot: 1, elapsedMs: 0 } });
    const session = await done();
    expect(complete).toHaveBeenCalledOnce();
    expect(complete.mock.calls[0]![0].system.includes("没抓到虫子")).toBe(true);
    expect(session).toMatchObject({ everyday: "scene", aiCharaNum: 1 });
    expect(get().state!.time.tickValue).toBe(state.time.tickValue + 40);
    expect(get().state!.bugCage ?? []).toHaveLength(0);
    expect(everydayCue(get().state!, 1, 300, "next")).toEqual({ invite: false });
  });
  it.each([true, false])("runs one GM scene on a command with the opt-in (authored %s)", async authored => {
    setup(authored);
    useAiStore.getState().updateSettings({ gmCommandsEnabled: true, fullAiKojoEnabled: false });
    const tick = get().state!.time.tickValue;
    complete.mockResolvedValueOnce(JSON.stringify({ lines: [
      { text: "你掀开了盖子。", form: "PRINTFORMDL" },
      { text: "瓷沿上的裂纹一直延伸到杯底。", form: "PRINTFORMDL", check: "感知" },
      { text: "换我这只吧。" },
    ], choice: scene.choice }));
    issue();
    const s = await done();
    expect(get().state!.time.tickValue).toBe(tick + 30);
    expect(s.gmScene).toBe(true);
    expect(complete).toHaveBeenCalledOnce();
    expect(complete.mock.calls[0]![0].gm?.source).toBe("command");
    expect(s.everyday).toBeUndefined();
    expect(s.transcript.slice(0, 4)).toMatchObject([{ text: "你掀开了盖子。" }, { tableCheck: true },
      { text: "瓷沿上的裂纹一直延伸到杯底。" }, { text: "换我这只吧。" }]);
    expect(s.transcript.some(line => line.kind === "DIALOGUE_LINE" && (line.aiChoice || line.text === original))).toBe(false);
  });

  it.each([true, false])("settles only the extra player changes on a real COM416 picker (GM %s)", async gmCommandsEnabled => {
    useAiStore.getState().updateSettings({ gmCommandsEnabled, narrativeEnabled: false });
    const before = get().state!;
    before.money = 200;
    before.items = { 32: 1 };
    before.master.state.BASE[BASE_ID.体力] = before.master.state.MAXBASE[BASE_ID.体力] = 2000;
    const raw = JSON.stringify({ lines: [{ text: "这是给你的谢礼。" }], player_effects: { 金钱: 300, 体力: -50 } });
    let release!: (raw: string) => void;
    const pending = new Promise<string>(resolve => { release = resolve; });
    const requests: AiCompletionRequest[] = [];
    configureAiProviderForTests({ complete: async (request, _abort, partial) => {
      requests.push(request);
      partial?.(raw);
      return pending;
    } });
    issue(416);
    expect(get().pendingPrompt).toMatchObject({ target: 1, commandNo: 416 });
    expect(requests).toHaveLength(0);
    get().resolvePromptAnswer({ kind: "pick_one", value: 32 });
    await vi.waitFor(() => expect(requests.length).toBe(1));
    expect(requests[0]!.system).toContain("刚用吉他演奏");
    expect(requests[0]!.system).toContain("player_effects");
    expect(requests[0]!.system).toContain('"体力":-300');
    expect(get().state).toBe(before);
    expect(get().dialogueQueue[0]?.transcript.some(e => e.kind === "NARRATION" && e.surface === "player-change")).toBe(false);
    release(raw);
    const session = await done();
    expect(!!session.gmScene).toBe(gmCommandsEnabled);
    expect(session.transcript.filter(e => e.kind === "DIALOGUE_LINE" && e.charaNum === 1)).toHaveLength(1);
    expect(session.transcript.at(-1)).toMatchObject({ surface: "player-change", text: "玩家　金钱+300 · 体力-50" });
    expect(get().state!.money).toBe(500);
    expect(get().state!.master.state.BASE[BASE_ID.体力]).toBe(1650);
    expect(get().state!.time.tickValue).toBe(before.time.tickValue + 30);
    expect(before.money).toBe(200);
    expect(requests).toHaveLength(1);
  });

  it.each(["silent", "failed", "authored"] as const)("presents a single local COM416 listener when %s", async mode => {
    setup(mode === "authored");
    useAiStore.getState().updateSettings({ enabled: mode !== "silent", narrativeEnabled: false });
    if (mode === "failed") complete.mockRejectedValueOnce(new Error("offline"));
    get().state!.items = { 32: 1 };
    issue(416);
    get().resolvePromptAnswer({ kind: "pick_one", value: 32 });
    const session = await done();
    const speech = session.transcript.flatMap(e => e.kind === "DIALOGUE_LINE" && e.charaNum === 1 ? [e.text] : []);
    expect(speech).toHaveLength(1);
    expect(speech[0] === original).toBe(mode === "authored");
    expect(complete).toHaveBeenCalledTimes(mode === "failed" ? 1 : 0);
  });

  it("keeps only the original music cost if a streamed tip is cancelled before publication", async () => {
    useAiStore.getState().updateSettings({ gmCommandsEnabled: true, narrativeEnabled: false });
    const s = get().state!;
    s.items = { 32: 1 };
    s.money = 90;
    s.master.state.BASE[BASE_ID.体力] = s.master.state.MAXBASE[BASE_ID.体力] = 2000;
    let finish!: () => void;
    configureAiProviderForTests({ complete: async (_request, _signal, partial) => {
      const raw = JSON.stringify({ lines: [{ text: "请收下。" }], player_effects: { 金钱: 200, 体力: 100 } });
      partial?.(raw);
      await new Promise<void>(resolve => { finish = resolve; });
      return raw;
    } });
    issue(416);
    get().resolvePromptAnswer({ kind: "pick_one", value: 32 });
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    expect(get().state).toBe(s);
    get().clearArrivalPopup();
    finish();
    await vi.waitFor(() => expect(get().state!.time.tickValue).toBe(s.time.tickValue + 30));
    expect(get().state!.money).toBe(90);
    expect(get().state!.master.state.BASE[BASE_ID.体力]).toBe(1700);
    expect(get().dialogueQueue.flatMap(session => session.transcript)).not.toContainEqual(
      expect.objectContaining({ surface: "player-change" }));
  });

  it("recovers a named speaker from mixed GM prose without animating the surrounding narration", async () => {
    get().state!.charas[1]!.callName = "灵梦";
    complete.mockResolvedValueOnce(JSON.stringify({ lines: [
      { form: "PRINTFORMDL", text: "灵梦抬眼看了过来。「明明放在桌上了！」" },
      { form: "PRINTFORMDL", text: "墙上贴着一张纸。「请勿入内」" },
    ] }));
    expect(get().startAiChatAction(1, "找找那只杯子")).toBe(true);
    const session = await done();
    expect(session.transcript.slice(-3)).toMatchObject([
      { form: "PRINTFORMDL", text: "灵梦抬眼看了过来。" },
      { form: "PRINTFORML", charaNum: 1, text: "明明放在桌上了！" },
      { form: "PRINTFORMDL", text: "墙上贴着一张纸。「请勿入内」" },
    ]);
  });

  it.each([true, false])("settles a free GM turn once after publication (memory %s)", async memory => {
    const s = get().state!;
    s.agentRuntime!.settings.masterEnabled = memory;
    s.money = 480;
    s.master.state.BASE[BASE_ID.体力] = 1300;
    s.master.state.MAXBASE[BASE_ID.体力] = 2000;
    complete.mockResolvedValueOnce(JSON.stringify({ lines: [{ text: "稍微歇一会吧。" }], player_effects: { 金钱: -100, 体力: 250 } }));
    expect(get().startAiChatAction(1, "付了茶钱坐下休息")).toBe(true);
    const session = await done();
    expect(complete.mock.calls[0]![0].system).toContain("player_effects");
    expect(get().state!.money).toBe(380);
    expect(get().state!.master.state.BASE[BASE_ID.体力]).toBe(1550);
    expect(get().state!.time.tickValue).toBe(s.time.tickValue);
    expect(session.transcript.at(-1)).toMatchObject({ surface: "player-change", text: "玩家　金钱-100 · 体力+250" });
    expect(JSON.stringify(useAiStore.getState().interactionHistory)).not.toContain("金钱-100");
    expect(s.money).toBe(480);
  });

  it.each([true, false])("uses the published GM response to a menu, never an unselected label (typed %s)", async typed => {
    get().state!.money = 35;
    get().state!.agentRuntime!.settings.masterEnabled = !typed;
    const options = ["蹲下比对脚印", "循声追上去", "喊她的名字"].map(label => ({ label, player_effects: { 金钱: 888 } }));
    complete.mockResolvedValueOnce(JSON.stringify({ lines: scene.lines, choice: { options } }));
    issue();
    const session = await done();
    expect(get().state!.money).toBe(35);
    expect(session.everyday).toBe(typed ? "chat" : "scene");
    complete.mockResolvedValueOnce(JSON.stringify({ lines: [{ text: "你捡到了几枚硬币。", form: "PRINTFORMDL" }],
      player_effects: { 金钱: 5 } }));
    expect(await get().appendAiChatBranchAction(session.id, options[0]!.label, typed ? undefined : [])).toBe(true);
    expect(get().state!.money).toBe(40);
    expect(get().dialogueQueue[0]?.transcript.at(-1)).toMatchObject({ surface: "player-change" });
    expect(await get().appendAiChatBranchAction(session.id, options[0]!.label, [])).toBe(false);
    expect(get().state!.money).toBe(40);
  });

  it.each(["oversized", "truncated", "invalid", "disabled", "stale"] as const)("does not publish %s player changes", async mode => {
    const s = get().state!;
    s.money = 99;
    const raw = JSON.stringify({ lines: [{ text: mode === "truncated" ? "字".repeat(1100) : "嗯，听到了。" }],
      player_effects: mode === "oversized" ? { 金钱: 1001 } : { 金钱: 300 } });
    configureAiProviderForTests({ complete: async (_request, _signal, partial) => {
      partial?.(raw);
      if (mode === "disabled") useAiStore.getState().updateSettings({ enabled: false });
      if (mode === "stale") useGameStateStore.setState({ state: { ...s, money: 123 } });
      return mode === "invalid" ? raw.slice(0, -1) : raw;
    } });
    expect(get().startAiChatAction(1, "打个招呼")).toBe(true);
    const session = await done();
    expect(get().state!.money).toBe(mode === "stale" ? 123 : 99);
    expect(session.transcript.some(e => e.kind === "NARRATION" && e.surface === "player-change")).toBe(false);
    if (mode === "oversized") expect(session.transcript.at(-1)).toMatchObject({ text: "嗯，听到了。" });
  });

  it("restores the authored lines exactly once after failed opt-in narration", async () => {
    setup(true);
    const tick = get().state!.time.tickValue;
    useAiStore.getState().updateSettings({ gmCommandsEnabled: true, fullAiKojoEnabled: false });
    complete.mockRejectedValueOnce(new Error("offline"));
    issue();
    const s = await done();
    expect(get().state!.time.tickValue).toBe(tick + 30);
    expect(s.transcript.filter(line => line.kind === "DIALOGUE_LINE" && line.text === original)).toHaveLength(1);
  });

  it("hosts a one-shot scene with checks interleaved, even with L2 and L3 off", async () => {
    get().state!.agentRuntime!.settings.masterEnabled = false;
    useAiStore.getState().updateSettings({ narrativeEnabled: false });
    const tick = get().state!.time.tickValue;
    complete.mockResolvedValueOnce(JSON.stringify({ lines: [
      { form: "PRINTFORMDL", check: "移动", text: "墙头的碎瓦晃了一下。" }, { text: "「你从哪边过来的？」" },
      { form: "PRINTFORMDL", check: "感知", text: "墙下传来一声回响。" },
    ], choice: scene.choice }));
    expect(get().startAiChatAction(1, "翻墙逃跑")).toBe(true);
    const session = await done();
    const request = complete.mock.calls[0]![0];
    expect(request.sceneTurn).toMatchObject({ source: "input", check: { method: "movement" } });
    expect(session.transcript[1]).toMatchObject({ kind: "NARRATION", tableCheck: true, text: request.gm!.first!.text });
    expect(session.transcript[4]).toMatchObject({ tableCheck: true, text: expect.stringContaining("感知") });
    expect(session.transcript[5]).toMatchObject({ text: "墙下传来一声回响。" });
    expect(session.everyday).toBeUndefined();
    expect(session.transcript.some(line => line.kind === "DIALOGUE_LINE" && line.aiChoice)).toBe(false);
    expect(await get().appendAiChatBranchAction(session.id, "博丽神社。")).toBe(false);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(get().state!.time.tickValue).toBe(tick);
    expect(useAiStore.getState().interactionHistory.at(-1)).toMatchObject({
      aiLines: ["墙头的碎瓦晃了一下。", "「你从哪边过来的？」", "墙下传来一声回响。"], memorySessionId: session.id,
    });
  });

  it("streams native GM bytes to the scene reader before the first sentence or settlement is finished", async () => {
    configureAiProviderForTests(null);
    useUiPreferences.setState({ textSpeed: 0 });
    get().state!.agentRuntime!.settings.masterEnabled = false;
    get().state!.money = 100;
    // Mount first, as in live play. The initial AI preference sync updates
    // the world snapshot and must happen before the turn takes ownership.
    render(<Live />);
    let send!: (event: unknown) => void;
    const invoke = vi.fn(async (command: string, args: { onEvent: { onmessage: typeof send } }) => {
      if (command !== "ai_http_stream") return;
      send = args.onEvent.onmessage;
      send({ kind: "headers", status: 200, contentType: "text/event-stream" });
      // Even if the invoke promise resolves first, IPC may still deliver the body later.
    });
    vi.stubGlobal("__TAURI_INTERNALS__", { invoke, transformCallback: () => 1 });
    const encoder = new TextEncoder();
    const packet = (content: string) => encoder.encode("data: " + JSON.stringify({ choices: [{ delta: { content } }] }) + "\n\n");
    const chunk = (bytes: Uint8Array) => send({ kind: "chunk", bytes: [...bytes] });
    expect(get().startAiChatAction(1, "买一杯茶")).toBe(true);
    await vi.waitFor(() => expect(send).toBeTypeOf("function"));
    const first = packet('{"lines":[{"form":"PRINTFORMDL","text":"热茶刚');
    const split = first.findIndex(b => b > 127) + 1;
    chunk(first.slice(0, split));
    chunk(first.slice(split));
    await vi.waitFor(() => expect(get().dialogueQueue[0]?.transcript.at(-1)).toMatchObject({ text: "热茶刚" }));
    const reader = await screen.findByTestId("interaction-stream");
    await waitFor(() => expect(reader.textContent).toContain("热茶刚"));
    expect(reader.textContent).not.toMatch(/�|PRINTFORMDL/);
    expect(get().dialogueQueue[0]?.aiRequestId).toBeTruthy();
    expect(get().state!.money).toBe(100);
    chunk(packet('倒好。"},{"form":"PRINTFORML","text":"趁热喝。"}],"player_effects":{"金钱":-20}}'));
    await waitFor(() => expect(reader.textContent).toContain("趁热喝。"));
    expect(get().state!.money).toBe(100);
    chunk(encoder.encode("data: [DONE]\n\n"));
    send({ kind: "end" });
    await waitFor(() => expect(get().state!.money).toBe(80));
    const held = await screen.findByTestId("scene-dialogue-afterimage");
    expect(held.textContent?.match(/热茶刚倒好。/g)).toHaveLength(1);
    expect(held.textContent).toContain("金钱-20");
  });

  it.each([true, false])("renders GM character acting and the player receipt in the real scene reader (effects %s)", async effects => {
    useUiPreferences.setState({ dialogueEffects: effects, textSpeed: 0 });
    const s = get().state!;
    s.agentRuntime!.settings.masterEnabled = false;
    s.charas[1]!.callName = "灵梦";
    s.charas[2] = { ...s.charas[1]!, charaNum: 2, callName: "魔理沙" };
    s.money = 100;
    const lead = { emotion: "惊讶", beats: [["找回", "重读"]] };
    const guest = { emotion: "轻快", beats: [["收好", "雀跃"]] };
    const raw = JSON.stringify({ lines: [
      { form: "PRINTFORMDL", performance: lead, text: "一枚硬币落在桌上。" },
      { form: "PRINTFORML", performance: lead, text: "居然找回了！",
        replies: [{ speakerId: 2, performance: guest, text: "快收好吧。" }] },
    ], player_effects: { 金钱: 1 } });
    complete.mockResolvedValueOnce(raw);
    expect(get().startAiChatAction(1, "问问掉在地上的钱")).toBe(true);
    const session = await done();
    expect(complete.mock.calls[0]![0].system.includes('"performance"')).toBe(effects);
    expect(session.gmScene).toBe(true);
    expect(session.transcript).toContainEqual(expect.objectContaining({ charaNum: 2, performance: guest }));
    render(<Live />);
    const held = await screen.findByTestId("scene-dialogue-afterimage", {}, { timeout: 4000 });
    expect(held.textContent).toContain("魔理沙");
    expect(held.textContent).toContain("结算玩家　金钱+1");
    expect(held.querySelectorAll(".kojo-text")).toHaveLength(effects ? 2 : 0);
    expect(held.querySelector('[data-mood="惊讶"] .kojo-stress')?.textContent).toBe(effects ? "找回" : undefined);
    expect(held.querySelector('[data-mood="轻快"] .kojo-bounce')?.textContent).toBe(effects ? "收好" : undefined);
    expect(get().state!.money).toBe(101);
  });

  it("only hosts a command decision on selection, keeping the menu retryable if narration fails", async () => {
    const options = ["蹲下比对脚印", "循声追上去", "喊她的名字"].map(label => ({ label }));
    complete.mockResolvedValueOnce(JSON.stringify({ lines: scene.lines, choice: { options } }));
    issue();
    const session = await done();
    expect(complete.mock.calls[0]![0].sceneCommand).toBe(true);
    expect(complete.mock.calls[0]![0].sceneTurn).toBeUndefined();
    expect(session.transcript.some(e => e.kind === "NARRATION" && e.tableCheck)).toBe(false);
    const history = useAiStore.getState().interactionHistory;
    expect(await get().appendAiChatBranchAction(session.id, "自己杜撰的选项", [])).toBe(false);
    complete.mockRejectedValueOnce(new Error("offline"));
    expect(await get().appendAiChatBranchAction(session.id, options[0]!.label, [])).toBe(false);
    expect(get().dialogueQueue[0]).toBe(session);
    expect(useAiStore.getState().interactionHistory).toEqual(history);
    complete.mockResolvedValueOnce(JSON.stringify({ lines: [{ text: "「两行脚印都是左脚。」" }] }));
    expect(await get().appendAiChatBranchAction(session.id, options[0]!.label, [])).toBe(true);
    const request = complete.mock.calls.at(-1)![0];
    expect(request.sceneTurn).toMatchObject({ source: "choice", check: { method: "perception" } });
    expect(request.user).not.toContain(options[1]!.label);
    expect(get().dialogueQueue[0]?.transcript.slice(-3)).toMatchObject([
      { text: options[0]!.label }, { tableCheck: true }, { text: "「两行脚印都是左脚。」" },
    ]);
  });

  it("streams only the chosen approach without republishing the menu during memory storage", async () => {
    issue();
    const session = await done();
    const entry = scene.choice.options[0]!;
    const draft = [{ kind: "DIALOGUE_LINE" as const, timestamp: 1, charaNum: 1, text: entry.lines[0]!.text }];
    const raw = JSON.stringify({ lines: [{ form: "PRINTFORMDL", check: "感知", text: "手指沾到了水。" },
      { form: "PRINTFORML", text: "杯底裂开了。" }], choice: scene.choice });
    let finish!: (value: string) => void;
    configureAiProviderForTests({ complete: (_request, _signal, partial) => new Promise(resolve => {
      finish = resolve;
      partial?.(raw.slice(0, raw.indexOf("杯底")));
    }) });
    const showing: boolean[] = [];
    const off = useGameStateStore.subscribe(ui => showing.push(!!ui.dialogueQueue[0]?.transcript.some(line =>
      line.kind === "DIALOGUE_LINE" && line.aiChoice)));
    try {
      const pending = get().appendAiChatBranchAction(session.id, entry.label, draft);
      await vi.waitFor(() => expect(get().dialogueQueue[0]?.transcript.at(-1)).toMatchObject({ text: "手指沾到了水。" }));
      expect(get().dialogueQueue[0]?.transcript.at(-2)).toMatchObject({ tableCheck: true });
      expect(await get().appendAiChatBranchAction(session.id, entry.label, draft)).toBe(false);
      finish(raw);
      expect(await pending).toBe(true);
      expect(get().dialogueQueue[0]?.aiRequestId).toBeUndefined();
      expect(showing).not.toContain(true);
      expect(JSON.stringify(get().dialogueQueue[0]?.transcript)).not.toContain(entry.lines[0]!.text);
    } finally { off(); }
  });

  it("starts a new explicit action with the previous scene in history, never reopening the previous input", async () => {
    complete.mockResolvedValueOnce(JSON.stringify({ lines: [{ text: "「你还记着那半页？」" }] }));
    expect(get().startAiChatAction(1, "书我带来了。")).toBe(true);
    const session = await done();
    expect(session.everyday).toBeUndefined();
    complete.mockResolvedValueOnce(JSON.stringify({ lines: [{ text: "「还是从折角那儿开始吧。」" }] }));
    expect(get().startAiChatAction(1, "要念给你听吗？")).toBe(true);
    const later = await done();
    expect(later.id).not.toBe(session.id);
    expect(JSON.stringify(complete.mock.calls.at(-1)![0])).toContain("你还记着那半页");
    expect(get().dialogueQueue[0]?.transcript).toMatchObject([
      { text: "要念给你听吗？" }, { text: "「还是从折角那儿开始吧。」" },
    ]);
  });
  it("does not settle a previously offered branch after the feature is switched off", async () => {
    issue();
    const session = await done();
    const before = get().state;
    useAiStore.getState().updateSettings({ narrativeEnabled: false });
    const entry = scene.choice.options[0]!;
    expect(await get().appendAiChatBranchAction(session.id, entry.label, [
      { kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 1, text: entry.lines[0]!.text },
    ])).toBe(false);
    expect(get().state).toBe(before);
    expect(get().dialogueQueue[0]).toBe(session);
  });

  it("invites on the second ordinary conversation and leaves the next one quiet", async () => {
    setup(true);
    issue(300);
    await done();
    expect(complete).not.toHaveBeenCalled();
    get().clearArrivalPopup();
    issue(300);
    await done();
    expect(complete).toHaveBeenCalledOnce();
    get().clearArrivalPopup();
    issue(300);
    await done();
    expect(complete).toHaveBeenCalledOnce();
  });

  it("can act, preserve the evidence, and talk again in the SAME ordinary session", async () => {
    issue();
    const s = await done();
    const state = get().state!;
    const action = "悄悄偷看她的杯底";
    const lines = [{ text: "杯底刻着半个字。" }, { speakerId: 1, text: "「看清了吗？」" }];
    const owner = conversationOwner(state, s);
    const turns = [{ action, die: "普通" as const, lines,
      scene: tableSceneText(state, lines) }];
    expect(await get().appendAiChatBranchAction(s.id, action, undefined, { owner, turns: [{ ...turns[0]!, scene: "伪造" }] })).toBe(false);
    expect(await get().appendAiChatBranchAction(s.id, action, undefined, { owner, turns })).toBe(true);
    expect(await get().appendAiChatBranchAction(s.id, action, undefined, { owner, turns })).toBe(false);
    const after = get().dialogueQueue[0]!;
    expect(after.transcript.slice(-4)).toMatchObject([{ charaNum: 0, text: action },
      { kind: "NARRATION", tableCheck: true }, { kind: "NARRATION", text: lines[0]!.text }, { charaNum: 1, text: lines[1]!.text }]);
    complete.mockResolvedValueOnce(JSON.stringify({ lines: [{ text: "「你那半个呢？」" }] }));
    expect(await get().appendAiChatBranchAction(s.id, "有半个字。")).toBe(true);
    expect(complete.mock.calls.at(-1)![0].user).toContain(action);
    expect(complete.mock.calls.at(-1)![0].user).toContain("杯底刻着半个字");
    expect(get().dialogueQueue[0]!.transcript.at(-1)).toMatchObject({ text: "「你那半个呢？」" });
    expect(get().state!.time.tickValue).toBe(state.time.tickValue);
  });
  it("keeps a real clue on returning to chat and consumes it on the next attempt", async () => {
    issue();
    const s = await done();
    // Fix a successful setup roll independently of the wall-clock request ID.
    const state = get().state!;
    state.master.state.ABL[ABL_ID.教養] = 3;
    s.id = Array.from({ length: 32 }, (_, i) => "door-" + i).find(id =>
      tableCheck(state, conversationOwner(state, { ...s, id }), 0, { action: "贴着门听动静" })?.receipt.grade === "success")!;
    async function act(action: string, scene: string) {
      const owner = conversationOwner(get().state!, get().dialogueQueue[0]!);
      expect(await get().appendAiChatBranchAction(s.id, action, undefined, { owner, turns: [{ action, scene }] })).toBe(true);
    }
    await act("贴着门听动静", "门后的脚步声渐渐远了。");
    expect(get().dialogueQueue[0]!.priorObservation).toBe("贴着门听动静");
    await act("轻轻撬开门锁", "门闩错开了一寸。");
    expect(get().dialogueQueue[0]!.transcript.at(-2)).toMatchObject({ tableCheck: true, text: expect.stringContaining("线索+2") });
    expect(get().dialogueQueue[0]!.priorObservation).toBeUndefined();
  });
  it.each(["pass", "pick", "act", "check"])("opens an ordinary GameClient menu and lets the player %s without switching modes", async mode => {
    if (mode === "act") useAiStore.getState().updateSettings({ apiKey: "" });
    if (mode === "check") {
      const menu = structuredClone(scene);
      menu.choice.options[1]!.label = "仔细比对两只杯底";
      complete.mockResolvedValueOnce(JSON.stringify(menu));
    }
    issue();
    await done();
    render(<Live />);
    await waitFor(() => expect(screen.getByTestId("interaction-box")).toBeTruthy());
    const reader = screen.getByTestId("interaction-stream");
    for (let i = 0; i < 10 && reader && !screen.queryByText(scene.choice.options[0]!.label); i++) fireEvent.click(reader);
    expect(await screen.findByText(scene.choice.options[0]!.label, {}, { timeout: 3500 })).toBeTruthy();
    expect(screen.getByLabelText("自己回应")).toBeTruthy();
    expect(screen.queryByTestId("life-play-offer")).toBeNull();
    const sessionId = get().dialogueQueue[0]!.id;
    if (mode === "pass") {
      fireEvent.click(screen.getByText("略过"));
      expect(get().dialogueQueue).toHaveLength(0);
      expect(archivedCharacterBlocks(get().state!.agentRuntime!, 1)).toHaveLength(0);
      return;
    }
    if (mode === "pick") {
      complete.mockResolvedValueOnce(JSON.stringify({ lines: [{ text: "她拢紧了两只杯子。", form: "PRINTFORMDL" }] }));
      fireEvent.click(screen.getByTestId("interaction-ai-choice-0"));
      await waitFor(() => expect(get().dialogueQueue[0]!.transcript.at(-1)).toMatchObject({ text: "情绪+3" }));
      expect(get().dialogueQueue[0]?.id).toBe(sessionId);
      expect(screen.queryByTestId("interaction-ai-choice-0")).toBeNull();
      expect(screen.queryByTestId("interaction-ai-chat-input")).toBeNull();
      expect(complete).toHaveBeenCalledTimes(2);
      expect(complete.mock.calls[1]![0].sceneTurn).toMatchObject({ source: "choice" });
      expect(complete.mock.calls[1]![0].user).not.toContain("柜子里还有一只");
      await waitFor(() => expect(screen.getByTestId("scene-dialogue-afterimage").textContent).toContain("情绪+3"), { timeout: 5000 });
      expect(get().dialogueQueue).toHaveLength(0);
      expect(screen.queryByRole("textbox")).toBeNull();
      return;
    }
    const lines = [{ text: "两个缺口恰好吻合。", form: "PRINTFORMDL", check: "感知" }, { text: "「我就说嘛。」" }];
    complete.mockResolvedValueOnce(JSON.stringify({ lines }));
    if (mode === "check") {
      const choice = screen.getByTestId("interaction-ai-choice-1");
      expect(choice.textContent).toContain("感知");
      expect(choice.textContent).not.toContain("D20");
      expect(screen.getByTestId("interaction-ai-choice-0").textContent).not.toContain("感知");
      fireEvent.click(choice);
    } else {
      fireEvent.change(screen.getByLabelText("自己回应"), { target: { value: "仔细比对两只杯底" } });
      fireEvent.click(screen.getByText("回应"));
    }
    await waitFor(() => expect(get().dialogueQueue[0]!.transcript.at(-1)).toMatchObject({ text: lines[1]!.text }));
    expect(get().dialogueQueue[0]?.id).toBe(sessionId);
    expect(get().dialogueQueue[0]?.transcript.at(-3)).toMatchObject({ tableCheck: true });
    expect(complete.mock.calls[1]![0].sceneTurn).toMatchObject({
      source: mode === "check" ? "choice" : "input", check: { method: "perception" },
    });
    expect(JSON.stringify(get().dialogueQueue[0]?.transcript)).not.toContain("昨晚还没有的");
    expect(screen.queryByLabelText("跑团行动")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("scene-dialogue-afterimage").textContent).toContain("感知"), { timeout: 5000 });
    expect(get().dialogueQueue).toHaveLength(0);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(complete).toHaveBeenCalledTimes(2);
  });
});
