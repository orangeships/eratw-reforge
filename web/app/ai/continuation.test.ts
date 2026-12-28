// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DANMAKU_PATTERNS } from "../../../modernization/runtime/state/danmaku-game.js";
import { migrateGameState } from "../../../modernization/runtime/state/game-state-migration.js";
import { bugDefFor, netWindow, MUSHI_MAX_CAGE } from "../../../modernization/runtime/state/bug-catching.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, TALENT_ID } from "../../../modernization/runtime/state/settlement.js";
import { continuationOptions, settleContinuation } from "../../../modernization/runtime/ai-state/continuation.js";
import { offeredDateInvitations } from "../../../modernization/runtime/world/date-appointments.js";
import { currentIntentDeps, configureIntent } from "../../../modernization/runtime/intent/index.js";
import { buildInitialState, useGameStateStore as store } from "../state/game-state-store.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "./store.js";
import { configureAiProviderForTests, resetAiKojoRuntimeForTests } from "./kojo-runtime.js";
import { JEV_DECISIONS_URL } from "./dialogue-action.js";
import * as provider from "./provider.js";
import { publishReplyMenu } from "./fixtures/reply-menu.js";

const actor = DANMAKU_PATTERNS.suika.target!;
const line = "看好了，这种虫子我一下子就能抓到！";
const reply = (text: string) => JSON.stringify({ lines: [{ text }] });
const complete = vi.fn(async () => reply(line));
const voice = vi.fn(async (_request: { user: string; system: string }) => reply("怎么偏偏这时候飞了！"));
const voicedContext = () => {
  const user = voice.mock.calls[0]![0].user;
  return JSON.parse(user.slice(user.indexOf("{")));
};
const decision = (choice: string, accompany?: object, evidence: string | null = "line_0") => new Response(JSON.stringify({
  answers: { continuation: { type: "choice", choice }, accompany,
    ...(evidence !== null ? { continuation_evidence: { type: "choice", choice: evidence } } : {}) },
}));
const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => decision("COM449"));
const get = store.getState;
const chat = () => expect(get().startAiChatAction(actor, "我又没抓到虫子。")).toBe(true);
const finished = () => vi.waitFor(() => expect(useAiStore.getState().debugEntries.find(e => e.feature === "continuation")?.status).toBe("success"));
const prior = currentIntentDeps();

beforeEach(() => {
  get().reset();
  resetAiKojoRuntimeForTests();
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  configureAiProviderForTests({ complete });
  vi.spyOn(provider, "createOpenAiCompatibleProvider").mockReturnValue({ complete: voice });
  useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled: true, continuationEnabled: true,
    dialogueActionApiKey: "fixture", apiKey: "", baseUrl: "http://localhost/v1" } });
  const s = buildInitialState(1);
  s.time.hourOfDay = 10;
  s.time.tickValue = 600;
  s.sleepSession = null;
  const npc = s.charas[actor]!;
  s.master.location = npc.location = "神社:境内";
  s.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
  npc.state.CFLAG = { [CFLAG_ID.延迟]: 60, [CFLAG_ID.今日の運勢]: 1 };
  npc.state.TALENT[TALENT_ID.採集Lv] = 0;
  npc.state.ABL[ABL_ID.战斗能力] = 3;
  npc.state.BASE[BASE_ID.体力] = npc.state.BASE[BASE_ID.気力] = 1500;
  s.master.state.BASE[BASE_ID.体力] = s.master.state.BASE[BASE_ID.気力] = 2000;
  store.setState({ state: s });
});
afterEach(() => {
  get().reset();
  configureIntent(prior);
  resetAiKojoRuntimeForTests();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useAiStore.setState({ settings: DEFAULT_AI_SETTINGS });
});

describe("JEV personal plans", () => {
  const answers = (fields: Record<string, string>) => new Response(JSON.stringify({
    answers: Object.fromEntries(Object.entries(fields).map(([id, choice]) => [id, { type:"choice", choice }])),
  }));
  const meeting = { plan: "meet", place: "P1", arrival: "t840", until: "t900", evidence: "q0",
    release: "t810", shift: "leave", notice: "told" };
  it("accepts a plan independently of continuation, story and L2, retaining it for a later chat", async () => {
    get().state!.agentRuntime!.settings.masterEnabled = false;
    useAiStore.getState().updateSettings({ personalPlansEnabled:true, continuationEnabled:false, narrativeEnabled:false });
    complete.mockResolvedValueOnce(reply("我今天十三点半提前下班，下午两点在鸟居等你，等到三点。"));
    fetchMock.mockResolvedValueOnce(answers(meeting));
    chat();
    await finished();
    expect(fetchMock).toHaveBeenCalledOnce();
    const body = JSON.parse(String(fetchMock.mock.calls[0]![1].body));
    expect(body.questions.place.criteria.P1).toBe("神社:鳥居");
    expect(body.questions.release.criteria.t810).toBe("今天13:30");
    expect(body.questions.continuation).toBeUndefined();
    expect(get().state!.personalPlans?.pending[actor]).toMatchObject({
      depart:810, start:840, end:900, disclosed:true, destination:"神社:鳥居", work:"leave",
    });
    expect(get().state!.time.tickValue).toBe(600);
    get().clearArrivalPopup();
    fetchMock.mockResolvedValueOnce(answers({ plan:"cancel", evidence:"q0" }));
    complete.mockResolvedValueOnce(reply("先前的约定取消吧。"));
    chat();
    await vi.waitFor(() => expect(get().state!.personalPlans?.pending[actor]).toBeUndefined());
    const context = JSON.stringify(complete.mock.calls.at(-1));
    expect(context).toContain("personal_schedule");
    expect(context).toContain("今天14:00");
    expect(get().state!.personalPlans?.recent.at(-1)?.text).toContain("取消");
  });
  it("merges the immediate and schedule questions and keeps unspoken plans private", async () => {
    useAiStore.getState().updateSettings({ personalPlansEnabled:true });
    complete.mockResolvedValueOnce(JSON.stringify({ lines:[{ text:"她打算现在去鸟居待一会。", form:"PRINTFORMDL" }] }));
    fetchMock.mockResolvedValueOnce(answers({ ...meeting, plan:"go", arrival:"now", release:"same",
      shift:"keep", until:"half", continuation:"none" }));
    chat();
    await finished();
    const body = JSON.parse(String(fetchMock.mock.calls[0]![1].body));
    expect(body.questions.continuation).toBeTruthy();
    expect(body.questions.plan).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(get().state!.personalPlans?.pending[actor]).toMatchObject({ disclosed:false, end:630 });
    expect(get().state!.charas[actor]!.location).toBe("神社:鳥居");
    expect(get().state!.master.location).toBe("神社:境内");
  });
  it("can make a later appointment without dropping the immediate continuation", async () => {
    useAiStore.getState().updateSettings({ personalPlansEnabled:true });
    complete.mockResolvedValueOnce(reply("下午两点在鸟居等你，等到三点。我十三点半下班。我想先说说昨晚的宴会。"));
    fetchMock.mockResolvedValueOnce(answers({ ...meeting, continuation:"COM300", continuation_evidence:"line_2" }));
    chat();
    await finished();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(get().state!.personalPlans?.pending[actor]).toMatchObject({ start:840, destination:"神社:鳥居" });
    expect(get().dialogueQueue.some(s => s.owner === "event")).toBe(true);
  });
  it("judges the actual player-selected branch without executing the unchosen choice", async () => {
    useAiStore.getState().updateSettings({ personalPlansEnabled:true, continuationEnabled:false });
    const lines = [{ text:"明天下午两点在鸟居见。", form:"PRINTFORML" as const }];
    publishReplyMenu(actor, { lines:[{text:"明天什么时候见？"}], choice:{
      options:[{label:"下午",lines},{label:"上午",lines:[{text:"上午八点来。"}]},{label:"改天吧",lines:[{text:"那就先不定了。"}]}] } });
    await vi.waitFor(() => expect(get().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(answers({ ...meeting, shift:"keep", arrival:"t2280", release:"same", until:"normal" }));
    const session = get().dialogueQueue[0]!;
    complete.mockResolvedValueOnce(JSON.stringify({ lines }));
    expect(await get().appendAiChatBranchAction(session.id, "下午",
      lines.map(l => ({ ...l, kind:"DIALOGUE_LINE", charaNum:actor, timestamp:1 })))).toBe(true);
    await finished();
    expect(get().state!.personalPlans?.pending[actor]?.start).toBe(2280);
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1].body)).state.character_text).toBe(lines[0]!.text);
  });
  it.each([{place:"fake"}, {evidence:"q98"}, {arrival:"t601"}, {plan:"none"}])("rejects an unsupported selection %j", async override => {
    useAiStore.getState().updateSettings({ personalPlansEnabled:true });
    fetchMock.mockResolvedValueOnce(answers({ ...meeting, continuation:"none", ...override }));
    chat();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(useAiStore.getState().continuationPhase).toBeNull());
    expect(get().state!.personalPlans).toBeUndefined();
  });
});

describe("one contextual NPC turn", () => {
  it("carries a witnessed COM449 miss into the next chat, then only charges Suika for her own attempt", async () => {
    const s = get().state!;
    s.items = { 25: 1 };
    s.master.state.TALENT[TALENT_ID.採集Lv] = 0;
    s.master.state.CFLAG[CFLAG_ID.今日の運勢] = 1;
    useAiStore.getState().updateSettings({ kojoEnabled: false });
    get().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 449 });
    const after = get().state!;
    expect(after.time.tickValue).toBeGreaterThan(600);
    expect(after.charas[actor]!.location).toBe(after.master.location);
    expect(get().dialogueQueue[0]?.transcript).toContainEqual(expect.objectContaining({ text: "没有抓到任何虫子……" }));
    get().clearArrivalPopup();
    useAiStore.getState().updateSettings({ kojoEnabled: true });
    chat();
    await finished();
    const body = JSON.parse(String(fetchMock.mock.calls.at(-1)![1].body));
    expect(body.state.recent.join(" ")).toContain("没有抓到任何虫子");
    expect(get().state!.time).toEqual(after.time);
    expect(get().state!.master).toEqual(after.master);
    expect(get().state!.charas[actor]!.state.EXP[EXP_ID.採集経験]).toBe((after.charas[actor]!.state.EXP[EXP_ID.採集経験] ?? 0) + 1);
  });

  it("keeps missing credentials and offline classification out of command settlement", async () => {
    useAiStore.getState().updateSettings({ dialogueActionApiKey: "" });
    chat();
    await vi.waitFor(() => expect(get().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useAiStore.getState().continuationPhase).toBeNull();
    useAiStore.getState().updateSettings({ dialogueActionApiKey: "fixture" });
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    chat();
    await vi.waitFor(() => expect(useAiStore.getState().debugEntries.find(e => e.feature === "continuation")?.status).toBe("error"));
    expect(useAiStore.getState().continuationPhase).toBeNull();
    expect(get().dialogueQueue[0]?.aiRequestId).toBeUndefined();
    expect(get().dialogueQueue[0]?.transcript).toContainEqual(expect.objectContaining({ text: line }));
  });

  it("releases the turn on a 403 and does not replay refused context into the next decision", async () => {
    useAiStore.getState().updateSettings({ personalPlansEnabled: true, dialogueActionsEnabled: true });
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      error: { message: "Input flagged for moderation: private-echo" },
    }), { status: 403 }));
    chat();
    await vi.waitFor(() => expect(useAiStore.getState().debugEntries.find(e => e.feature === "continuation"))
      .toMatchObject({ status: "error", skipReason: "JEV HTTP 403 · 内容审核拒绝", acceptedCount: 0 }));
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1].body)).state.recent).not.toContainEqual(expect.stringContaining(line));
    expect(useAiStore.getState().continuationPhase).toBeNull();
    expect(get().dialogueQueue[0]?.transcript).toContainEqual(expect.objectContaining({ text: line }));
    expect(get().state!.time.tickValue).toBe(600);
    expect(get().state!.personalPlans?.pending[actor]).toBeUndefined();
    expect(voice).not.toHaveBeenCalled();
    get().clearArrivalPopup();
    complete.mockResolvedValueOnce(reply("我想聊聊眼前这间屋子。"));
    fetchMock.mockResolvedValueOnce(decision("COM300"));
    chat();
    await finished();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]![1].body)).not.toContain(line);
    expect(useAiStore.getState().interactionHistory.some(e => e.visibleLines.includes(line))).toBe(true);
  });

  it("unlocks on the JEV deadline even if the transport ignores abort", async () => {
    vi.useFakeTimers();
    try {
      fetchMock.mockImplementationOnce(() => new Promise(() => {}));
      chat();
      await vi.waitFor(() => expect(useAiStore.getState().continuationPhase).toBe("judging"));
      get().clearArrivalPopup();
      useAiStore.getState().clearDebug();
      expect(useAiStore.getState().continuationPhase).toBe("judging");
      await vi.advanceTimersByTimeAsync(8000);
      expect(useAiStore.getState().continuationPhase).toBeNull();
      expect(get().dialogueQueue).toHaveLength(0);
    } finally { vi.useRealTimers(); }
  });

  it("releases the chat before JEV resolves, then settles only Suika and voices the actual miss once", async () => {
    let resolve!: (value: Response) => void;
    let finishVoice!: (value: string) => void;
    voice.mockImplementationOnce(() => new Promise(r => { finishVoice = r; }));
    fetchMock.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    const before = get().state!;
    chat();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(JEV_DECISIONS_URL);
    const request = JSON.parse(String(init.body));
    expect(request.state.character_text).toContain(line);
    expect(request.questions.continuation.criteria["COM449"]).toBeTruthy();
    expect(request.questions.continuation_evidence.criteria.line_0).toBe(line);
    expect(get().dialogueQueue[0]?.aiRequestId).toBeUndefined();
    get().clearArrivalPopup();
    expect(useAiStore.getState().continuationPhase).toBe("judging");
    resolve(decision("COM449"));
    await vi.waitFor(() => expect(useAiStore.getState().continuationPhase).toBe("voicing"));
    expect(get().dialogueQueue).toHaveLength(0);
    finishVoice(reply("怎么偏偏这时候飞了！"));
    await finished();
    expect(useAiStore.getState().continuationPhase).toBeNull();
    const after = get().state!;
    expect(after.master).toEqual(before.master);
    expect(after.bugCage).toEqual(before.bugCage);
    expect(after.time).toEqual(before.time);
    const npc = after.charas[actor]!.state;
    expect(npc.EXP[EXP_ID.採集経験]).toBe((before.charas[actor]!.state.EXP[EXP_ID.採集経験] ?? 0) + 1);
    expect(npc.BASE[BASE_ID.体力]).toBe(1350);
    expect(npc.BASE[BASE_ID.気力]).toBe(1300);
    expect(get().dialogueQueue[0]?.owner).toBe("event");
    const replay = get().dialogueQueue[0]!.netReplay!;
    expect(netWindow(replay.cast).hit).toBe(false);
    expect(replay.catch).toBeUndefined();
    expect(get().dialogueQueue[0]?.transcript).toMatchObject([{ text: expect.stringContaining("抓了个空") }, { text: "怎么偏偏这时候飞了！" }]);
    expect(JSON.stringify(voice.mock.calls)).toContain("抓了个空");
    expect(voicedContext().action_evidence).toBe(line);
    get().clearArrivalPopup();
    expect(get().dialogueQueue).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("keeps a successful catch in context for the next conversation and never rolls on the response itself", async () => {
    const s = get().state!;
    s.charas[actor]!.state.TALENT[TALENT_ID.採集Lv] = 10;
    for (let n = 0; n < 20 && !settleContinuation(s, actor, "COM449")!.fact.includes("抓到了一只"); n++) {
      s.time.tickValue++;
    }
    const expected = settleContinuation(s, actor, "COM449")!.fact;
    expect(expected).toContain("抓到了一只");
    voice.mockResolvedValueOnce(reply("我没骗你吧？"));
    chat();
    await finished();
    expect(get().dialogueQueue[1]?.transcript[0]).toMatchObject({ text: expected });
    const replay = get().dialogueQueue[1]!.netReplay!;
    expect(netWindow(replay.cast).hit).toBe(true);
    expect(expected).toContain(bugDefFor(replay.catch!.bugNum)!.name);
    get().clearArrivalPopup();
    get().clearArrivalPopup();
    expect(fetchMock).toHaveBeenCalledOnce();
    fetchMock.mockResolvedValueOnce(decision("none"));
    chat();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.stringify(complete.mock.calls[1])).toContain(expected);
    expect(JSON.parse(String(fetchMock.mock.calls[1]![1].body)).state.recent.join(" ")).toContain(expected);
  });

  it("uses actual species draws and records the NPC's capture without filling the player's cage", () => {
    const s = get().state!;
    s.agentRuntime!.settings.masterEnabled = true;
    s.charas[actor]!.state.TALENT[TALENT_ID.採集Lv] = 10;
    let caught = false;
    for (let i = 0; i < 20; i++) {
      s.time.tickValue++;
      const res = settleContinuation(s, actor, "COM449")!;
      if (!res.fact.includes("抓到了一只")) continue;
      expect(res.state.bugCage).toEqual(s.bugCage);
      expect(res.state.bugCollection).toEqual(s.bugCollection);
      expect(res.state.npcBugCages?.[actor]).toHaveLength(1);
      const bug = res.state.npcBugCages![actor]![0]!;
      expect(res.netReplay?.catch).toEqual({ bugNum: bug.bugNum, rank: bug.rank, kept: true });
      expect(res.netReplay?.cast.baitItemId).toBeUndefined();
      s.npcBugCages = { [actor]: Array.from({ length: MUSHI_MAX_CAGE }, (_, n) => ({ ...bug, id: String(n) })) };
      const full = settleContinuation(s, actor, "COM449")!;
      expect(full.netReplay?.catch).toMatchObject({ bugNum: bug.bugNum, kept: false });
      expect(full.fact).toContain("放生");
      expect(full.state.npcBugCages).toEqual(s.npcBugCages);
      delete s.npcBugCages;
      const raw = JSON.parse(JSON.stringify(res.state));
      expect(migrateGameState(raw, s).state.npcBugCages).toEqual(res.state.npcBugCages);
      expect(migrateGameState({ ...raw, schemaVersion: 44 }, s).state.npcBugCages).toBeUndefined();
      expect(JSON.stringify(res.state.agentRuntime!.dailyLedger)).toContain(res.fact);
      expect(settleContinuation(s, actor, "COM449")?.fact).toBe(res.fact);
      caught = true;
      break;
    }
    expect(caught).toBe(true);
  });

  it("filters season, location and unsupported actions, without an affection gate", () => {
    const s = get().state!;
    const options = continuationOptions(s, actor);
    expect(Object.keys(options)).toEqual(expect.arrayContaining([
      "COM300", "COM302", "COM305", "COM306", "COM307", "COM308", "COM309", "COM311",
      "COM312", "COM335", "COM336", "COM351", "COM449", "COM480", "COM603", "COM992",
      "COM490:give:53", "COM490:give:550",
    ]));
    for (const invalid of ["pat", "time-stop", "tea", "__proto__", 449]) expect(settleContinuation(s, actor, invalid)).toBeNull();
    s.time.season = 4;
    expect(settleContinuation(s, actor, "COM449")).toBeNull();
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(continuationOptions(s, actor)).toEqual({});
    s.flagStore[FLAG_ID.時間停止] = 0;
    s.charas[actor]!.location = "别处";
    expect(continuationOptions(s, actor)).toEqual({});
  });

  it("requires the actual location, and starts NPC fishing without using the player's rod", () => {
    const s = get().state!, npc = s.charas[actor]!;
    npc.location = s.master.location = "神社:居間";
    npc.state.TALENT[TALENT_ID.釣りLv] = 2;
    for (const id of ["COM411", "COM445", "COM483", "COM480", "COM621"])
      expect(settleContinuation(s, actor, id)).toBeNull();
    npc.location = s.master.location = "紅魔館:霧之湖";
    const fishing = settleContinuation(s, actor, "COM621")!.state;
    expect(fishing.freeActions?.[actor]).toMatchObject({ type: 10 });
    expect(fishing.fishingGame).toBeFalsy();
    expect(fishing.items).toEqual(s.items);
    expect(settleContinuation(fishing, actor, "COM621")).toBeNull();
  });

  it.each(["give", "use"])("settles the selected NPC %s from their own stock once", async mode => {
    const s = get().state!;
    s.npcItems = { [actor]: { 501: 1 } };
    s.items = {};
    s.master.state.MAXBASE[BASE_ID.体力] = 3000;
    complete.mockResolvedValueOnce(reply(mode === "give" ? "这瓶营养饮料给你吧。" : "我现在给你用这瓶营养饮料。"));
    fetchMock.mockResolvedValueOnce(decision("COM490:" + mode + ":501"));
    chat();
    await finished();
    expect(JSON.stringify(complete.mock.calls)).toContain("own_items");
    expect(get().state!.npcItems?.[actor]?.[501]).toBeUndefined();
    expect(get().state!.items?.[501] ?? 0).toBe(mode === "give" ? 1 : 0);
    if (mode === "use") expect(get().state!.master.state.BASE[BASE_ID.体力]).toBeGreaterThan(s.master.state.BASE[BASE_ID.体力]!);
    expect(get().dialogueQueue[1]?.transcript[0]).toMatchObject({ text: expect.stringContaining("营养饮料") });
  });

  it("uses the NPC's own gathering power for both outcomes and never awards player items", () => {
    const s = get().state!, npc = s.charas[actor]!;
    npc.location = s.master.location = "神社:鎮守之森";
    npc.state.ABL[ABL_ID.教養] = 0;
    s.master.state.TALENT[TALENT_ID.採集Lv] = 10;
    const miss = settleContinuation(s, actor, "COM445")!;
    expect(miss.fact).toContain("没有发现");
    expect(miss.state.charas[actor]!.state.EXP[EXP_ID.採集経験]).toBe((npc.state.EXP[EXP_ID.採集経験] ?? 0) + 3);
    npc.state.TALENT[TALENT_ID.採集Lv] = 10;
    const hit = settleContinuation(s, actor, "COM445")!;
    expect(hit.fact).toMatch(/找到了.+ ×\d+/);
    expect(hit.state.items).toEqual(s.items);
    expect(hit.state.time).toEqual(s.time);
  });

  it.each(["none", "talk", "time-stop", "constructor"])("preserves the player's turn on %s", async id => {
    fetchMock.mockResolvedValueOnce(decision(id));
    chat();
    await vi.waitFor(() => expect(useAiStore.getState().debugEntries.find(e => e.feature === "continuation")?.status).toBe("skipped"));
    expect(useAiStore.getState().continuationPhase).toBeNull();
    expect(get().dialogueQueue.map(s => s.owner)).toEqual(["command"]);
    expect(voice).not.toHaveBeenCalled();
    const body = JSON.parse(String(fetchMock.mock.calls[0]![1].body));
    expect(body.questions.continuation.criteria).not.toHaveProperty("talk");
  });

  it.each([null, "none", "line_999", "constructor"])("skips an immediate action with unbound evidence %s", async evidence => {
    fetchMock.mockResolvedValueOnce(decision("COM480", undefined, evidence));
    chat();
    await vi.waitFor(() => expect(useAiStore.getState().debugEntries.find(e => e.feature === "continuation"))
      .toMatchObject({ status: "skipped", skipReason: "缺少本轮行动依据" }));
    expect(get().dialogueQueue.map(s => s.owner)).toEqual(["command"]);
    expect(get().state!.danmakuBattle).toBeFalsy();
    expect(voice).not.toHaveBeenCalled();
  });

  it("uses the full L1 prompt with the selected evidence and settled NPC COM", async () => {
    const quote = "刚才累着了吧，让我摸摸你的头。";
    const response = "忙完就歇会儿，别逞强。";
    complete.mockResolvedValueOnce(reply("雨小了。" + quote));
    voice.mockResolvedValueOnce(reply(response));
    fetchMock.mockResolvedValueOnce(decision("COM309", undefined, "line_1"));
    expect(get().startAiChatAction(actor, "我搬完酒坛了。" )).toBe(true);
    await finished();
    const request = JSON.parse(String(fetchMock.mock.calls[0]![1].body));
    expect(request.state).toMatchObject({ player_text: "我搬完酒坛了。", character_text: "雨小了。" + quote });
    expect(request.questions.continuation_evidence.criteria.line_1).toBe(quote);
    const prompt = voice.mock.calls[0]![0].system;
    for (const heading of ["# 创作方向", "# 情境续写", "# 上下文", "# relationship 枚举表", "# 本轮任务"]) expect(prompt).toContain(heading);
    expect(prompt).toContain("当前命令 COM309 摸头");
    expect(voicedContext()).toMatchObject({ action: "COM309", action_evidence: quote, result: expect.stringContaining("头发"),
      player_text: "我搬完酒坛了。", character_text: "雨小了。" + quote,
      protagonist: expect.any(Object), character_card: expect.any(Object),
      runtime: { command: { id: 309, initiator: "character", recipient: "protagonist" }, relationship: expect.any(Object) } });
    expect(get().dialogueQueue[1]?.transcript.at(-1)).toMatchObject({ text: response });
  });

  it.each([["COM309", "头"], ["COM311", "抱"], ["COM335", "照看"], ["COM308", "脸颊"]])("queues one %s behind its owner and retains a fallback on voice failure", async (id, text) => {
    fetchMock.mockResolvedValueOnce(decision(id));
    voice.mockRejectedValueOnce(new Error("offline"));
    chat();
    await finished();
    expect(get().dialogueQueue.map(s => s.owner)).toEqual(["command", "event"]);
    get().clearArrivalPopup();
    expect(get().dialogueQueue[0]?.transcript).toMatchObject([
      { text: expect.stringContaining(text) }, { charaNum: actor, kind: "DIALOGUE_LINE" }]);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("uses the action's plain fallback when voiced text contains markup or entities", async () => {
    fetchMock.mockResolvedValueOnce(decision("COM309"));
    voice.mockResolvedValueOnce(reply("*听得见*&#x5417;**？**"));
    chat();
    await finished();
    expect(get().dialogueQueue[1]?.transcript.at(-1)).toMatchObject({ text: "好啦，好啦。" });
  });

  it.each([true, false])("only enters COM480 after explicit acceptance (%s)", async accept => {
    complete.mockResolvedValueOnce(reply("现在就来跟我打一场弹幕吧！"));
    fetchMock.mockResolvedValueOnce(decision("COM480"));
    chat();
    await finished();
    const event = get().dialogueQueue[1]!;
    expect(event).toMatchObject({ npcJointCommand: 480, aiCharaNum: actor });
    expect(voice).toHaveBeenCalledOnce();
    expect(voicedContext().runtime.command.settlement).toBe("awaiting_player_reply");
    expect(get().respondNpcJointCommand(event.id, true)).toBe(false);
    get().clearArrivalPopup();
    expect(get().state!.danmakuBattle).toBeFalsy();
    expect(get().respondNpcJointCommand(event.id, accept)).toBe(true);
    expect(!!get().state!.danmakuBattle).toBe(accept);
    expect(get().respondNpcJointCommand(event.id, true)).toBe(false);
    if (accept) expect(get().state!.danmakuBattle?.config.target).toBe(actor);
  });

  it("publishes an NPC-initiated conversation as COM300 without starting another decision", async () => {
    complete.mockResolvedValueOnce(reply("我倒想聊聊昨晚宴会上的那坛酒。"));
    voice.mockResolvedValueOnce(reply("昨晚宴会那坛酒，你尝出是哪家酿的了吗？"));
    fetchMock.mockResolvedValueOnce(decision("COM300"));
    chat();
    await finished();
    expect(get().dialogueQueue[1]).toMatchObject({ npcCommandNo: 300, aiCharaNum: actor });
    expect(get().dialogueQueue[1]?.transcript.at(-1)).toMatchObject({ text: expect.stringContaining("哪家酿") });
    get().clearArrivalPopup();
    expect(get().dialogueQueue[0]?.npcCommandNo).toBe(300);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("starts COM411 training only after an answer in the invitation's own session", async () => {
    complete.mockResolvedValueOnce(reply("现在陪我做一会儿战斗训练吧。"));
    fetchMock.mockResolvedValueOnce(decision("COM411"));
    chat();
    await finished();
    const event = get().dialogueQueue[1]!;
    expect(event).toMatchObject({ npcJointCommand: 411, aiCharaNum: actor });
    expect(get().state!.danmakuBattle).toBeFalsy();
    get().clearArrivalPopup();
    expect(get().respondNpcJointCommand(event.id, true)).toBe(true);
    expect(get().state!.danmakuBattle?.config.target).toBe(actor);
  });

  it("lets the player respond to COM351 with only continuation enabled", async () => {
    useAiStore.getState().updateSettings({ dialogueActionsEnabled: false });
    complete.mockResolvedValueOnce(reply("要不要现在一起去鸟居？"));
    fetchMock.mockResolvedValueOnce(decision("COM351"));
    chat();
    await finished();
    const permission = get().state!.aiDialogueAccompany?.[actor];
    expect(permission).toMatchObject({ phase: "invited", npcCommand: 351 });
    expect(get().state!.charas[actor]!.state.CFLAG[CFLAG_ID.同行] ?? 0).toBe(0);
    expect(get().respondDialogueAccompanyAction(actor, permission!.requestId, "accept")).toBe(true);
    expect(get().state!.aiDialogueAccompany?.[actor]?.phase).toBe("following");
    expect(get().state!.charas[actor]!.state.CFLAG[CFLAG_ID.同行]).toBeGreaterThan(0);
    expect(get().respondDialogueAccompanyAction(actor, permission!.requestId, "accept")).toBe(false);
  });

  it.each([[19989, "scheduled"], [19988, "declined"]] as const)("routes COM992 response through command %s", async (commandNo, phase) => {
    const npc = get().state!.charas[actor]!;
    npc.state.TALENT[TALENT_ID.思慕] = npc.state.TALENT[TALENT_ID.恋慕] = npc.state.TALENT[TALENT_ID.愛欲] = 0;
    complete.mockResolvedValueOnce(reply("我想找个时间和你约会。"));
    fetchMock.mockResolvedValueOnce(decision("COM992"));
    chat();
    await finished();
    const invitation = offeredDateInvitations(get().state!)[0]!;
    expect(invitation).toMatchObject({ phase: "offered", partner: actor, scheduledStartTick: expect.any(Number), location: expect.any(String) });
    expect(get().state!.dateSession).toBeFalsy();
    get().clearArrivalPopup();
    get().clearArrivalPopup();
    get().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: actor, commandNo });
    expect(get().state!.worldEvents?.find(event => event.id === invitation.id))
      .toMatchObject({ phase, scheduledStartTick: invitation.scheduledStartTick, location: invitation.location });
  });

  it("judges a settled COM300 with the same one-turn route", async () => {
    configureIntent({ counterEnabled: false, dialogueRouter: { collect: () => [], resolveEventKojo: () => [],
      collectDetailed: () => ({ status: "not-authored", lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] }) } as any });
    get().applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, target: actor, commandNo: 300 });
    await finished();
    expect(get().state!.time.tickValue).toBeGreaterThan(600);
    expect(get().dialogueQueue.map(s => s.owner)).toEqual(["command", "event"]);
  });

  it.each([
    ["evidence_0", "好啊，我陪你出去。", "offer"],
    ["invite-accompany_evidence_0", "一起出去吧！", "invited"],
    ["none", "让我摸摸你的头。", "COM309"],
  ])("judges only the selected reply with plans disabled (%s)", async (choice, text, outcome) => {
    useAiStore.getState().updateSettings({ dialogueActionsEnabled: true, personalPlansEnabled: false });
    const label = "你愿意陪我吗？";
    publishReplyMenu(actor, { lines: [{ text: "你想做什么？" }], choice: { options: [
      { label, lines: [{ text }] }, { label: "等一下", lines: [{ text: "我等着。" }] },
      { label: "走开", lines: [{ text: "我不去了。" }] },
    ] } });
    await vi.waitFor(() => expect(get().dialogueQueue[0]?.aiRequestId).toBeUndefined());
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(decision("COM309", { type: "choice", choice, probabilities: { [choice]: 1 } }));
    const session = get().dialogueQueue[0]!;
    const lines = [{ kind: "DIALOGUE_LINE" as const, charaNum: actor, text, timestamp: 1, form: "PRINTFORML" as const }];
    complete.mockResolvedValueOnce(JSON.stringify({ lines: [{ text }] }));
    expect(await get().appendAiChatBranchAction(session.id, label, lines)).toBe(true);
    await finished();
    expect(await get().appendAiChatBranchAction(session.id, label, lines)).toBe(false);
    expect(fetchMock).toHaveBeenCalledOnce();
    const body = JSON.parse(String(fetchMock.mock.calls[0]![1].body));
    expect(body.state).toMatchObject({ player_text: label, character_text: text });
    expect(JSON.stringify(body)).not.toContain("我不去了");
    if (outcome === "COM309") {
      expect(get().dialogueQueue[1]?.transcript[0]).toMatchObject({ kind: "NARRATION", text: expect.stringContaining("头") });
      expect(get().state!.aiDialogueAccompany?.[actor]).toBeUndefined();
    } else {
      expect(get().state!.aiDialogueAccompany?.[actor]?.phase).toBe(outcome);
      expect(get().dialogueQueue).toHaveLength(1);
    }
  });

  it("does not treat a narrated thought as a spoken invitation", async () => {
    useAiStore.getState().updateSettings({ dialogueActionsEnabled: true });
    complete.mockResolvedValueOnce(JSON.stringify({ lines: [
      { text: "她差点就说出一起出去吧，最后没开口。", form: "PRINTFORMDL" },
    ] }));
    fetchMock.mockResolvedValueOnce(decision("none"));
    chat();
    await vi.waitFor(() => expect(useAiStore.getState().debugEntries.find(e => e.feature === "continuation")?.status).toBe("skipped"));
    expect(get().state!.aiDialogueAccompany?.[actor]).toBeUndefined();
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1].body)).questions.accompany).toBeUndefined();
  });

  it("merges the existing invitation classifier and never executes both choices", async () => {
    useAiStore.getState().updateSettings({ dialogueActionsEnabled: true });
    complete.mockResolvedValueOnce(reply("一起出去吧！"));
    fetchMock.mockResolvedValueOnce(decision("COM309", { type: "choice", choice: "invite-accompany_evidence_0",
      probabilities: { "invite-accompany_evidence_0": 1 } }));
    chat();
    await finished();
    expect(get().state!.aiDialogueAccompany?.[actor]?.phase).toBe("invited");
    expect(get().dialogueQueue).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledOnce();
  });

  it.each(["reset", "disable", "move", "another chat"])("rejects a late choice after %s", async operation => {
    let resolve!: (value: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    chat();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    if (operation === "reset") get().reset();
    if (operation === "disable") useAiStore.getState().updateSettings({ continuationEnabled: false });
    if (operation === "move") {
      const next = structuredClone(get().state!);
      next.master.location = "别处";
      store.setState({ state: next });
    }
    if (operation === "another chat") { fetchMock.mockResolvedValueOnce(decision("none")); chat(); }
    resolve(decision("COM449"));
    await new Promise(r => setTimeout(r, 30));
    expect(useAiStore.getState().continuationPhase).toBeNull();
    expect(voice).not.toHaveBeenCalled();
    expect(get().state?.charas[actor]?.state.BASE[BASE_ID.体力]).not.toBe(1350);
  });
});
