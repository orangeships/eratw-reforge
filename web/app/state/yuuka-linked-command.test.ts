// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildInitialState, useGameStateStore } from "./game-state-store.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "../ai/store.js";
import * as aiKojo from "../ai/kojo-runtime.js";
import { createBrowserKojoRouter } from "../game/kojo-router.js";
import { yuukaHostKojo } from "../../scripts/yuuka-host-kojo.js";
import { yuukaDate, yuukaTalk, yuukaTea } from "../../scripts/yuuka-host-fixture.js";
import { configureIntent, currentIntentDeps } from "../../../modernization/runtime/intent/apply-intent.js";
import { CFLAG_ID, ABL_ID, BASE_ID, TALENT_ID } from "../../../modernization/runtime/state/settlement.js";
import { createRng } from "../../../modernization/runtime/command/rng.js";
import { comf480HandlerEntry } from "../../../modernization/runtime/command/handlers/danmaku.js";
import { commandKojoEventsFromSession } from "../../../modernization/runtime/command/command-kojo.js";
import { applyKojoEffects } from "../../../modernization/runtime/kojo/effects.js";
import { withAiPresentation } from "../../../modernization/runtime/state/original-effects.js";
import { roomIdToLocation } from "../../../modernization/runtime/world/room-id-location.js";
import type { DialogueRouter } from "../../../modernization/runtime/kojo/types.js";

const get = useGameStateStore.getState;
const deps = currentIntentDeps();
const savedAi = useAiStore.getState();
const flags = () => get().state!.charas[68]!.state.CFLAG;
const chat = () => get().applyIntentAction({ kind: "ISSUE_COMMAND", commandNo: 300, actor: 0, target: 68 });
const ai = (enabled: boolean) => useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled, baseUrl: "" } });
let router: DialogueRouter;
beforeAll(async () => {
  router = createBrowserKojoRouter({ byChara: { 68: await yuukaHostKojo() } });
});

beforeEach(() => {
  get().reset();
  ai(false);
  vi.spyOn(aiKojo, "generateRealtimeAiKojo").mockRejectedValue(new Error("no network for a scripted reply"));
  configureIntent({ dialogueRouter: router, counterEnabled: false });
  const state = yuukaDate(buildInitialState(0));
  yuukaTalk(state, 0);
  useGameStateStore.setState({ state });
});
afterEach(() => {
  get().reset();
  configureIntent({ dialogueRouter: deps.router, counterEnabled: deps.counterEnabled });
  useAiStore.setState(savedAi);
  vi.restoreAllMocks();
});

function story() {
  Object.assign(flags(), { 1001: 4, 1101: 15, 1205: 1, 1215: 0 });
  chat();
  const question = get().pendingKojoChoice!;
  expect(question.options).toHaveLength(2);
  expect(question.commandReplay?.sourceRevision).toBeTruthy();
  expect(flags()[1001]).toBe(4);
  return question;
}

describe("K68/1 original data through player commands and movement", () => {
  it("uses the linked compiler on both normal and exhausted COM300, charging only the normal command time", () => {
    const tick = get().state!.time.tickValue;
    for (let i = 1; i <= 5; ++i) {
      chat();
      expect(flags()[1001]).toBe(5 * i);
      expect(get().state!.time.tickValue).toBe(tick + i * 10);
      expect(get().pendingKojoChoice).toBeNull();
      while (get().dialogueQueue.length) get().clearArrivalPopup();
    }
    expect(aiKojo.generateRealtimeAiKojo).not.toHaveBeenCalled();
  });

  it.each([[5, 1201, 36], [10, 1202, 73]])("executes the flower-field scene at %i and returns to the caller", (progress, trigger, count) => {
    const state = get().state!;
    state.dateSession = null;
    const place = roomIdToLocation(438)!;
    expect(place).toBeTruthy();
    for (const actor of [state.master, state.charas[68]!]) {
      actor.location = place;
      actor.state.CFLAG[CFLAG_ID.現在位置] = 438;
      actor.state.CFLAG[CFLAG_ID.约会中] = 0;
    }
    state.time.dayIndex = 10;
    Object.assign(flags(), { 1001: progress, 1201: 1, 1202: 1 });
    const run = (s: typeof state) => router.resolveEventKojoDetailed!(68, 1, s, createRng(3), [1, 0]);
    const result = run(state);
    expect(result.diagnostics).toEqual([]);
    expect(result.lines).toHaveLength(count);
    if (progress === 5) expect(result.lines[0]!.text).toContain("你待在太阳花田地上的小土坡");
    else {
      const art = result.lines.filter(line => line.form === "PRINTL");
      expect(art).toHaveLength(40);
      expect(art.filter(line => /^\s/.test(line.text))).toHaveLength(25);
      expect(art.every(line => line.text.endsWith(" "))).toBe(true);
    }
    const next = applyKojoEffects(state, result.effects);
    expect(next.charas[68]!.state.CFLAG[trigger]).toBe(2);
    expect(next.charas[68]!.state.CFLAG[1001]).toBe(progress === 5 ? 5 : 11);
    expect(run(next).lines).not.toEqual(result.lines);
    const aiResult = run(withAiPresentation(state, true));
    expect(aiResult.lines).toEqual(result.lines);
    expect(aiResult.effects).toEqual([]);
  });

  it.each([0, 1, 2])("replays nested ASK_M and nickname %i without reissuing chat or changing Reimu's display name", pick => {
    const question = story();
    const settled = get().state!;
    const reimuName = settled.displayNames?.[1]?.[0];
    chat();
    get().resolveKojoChoiceAction(-1, question);
    expect(get().state).toBe(settled);
    get().resolveKojoChoiceAction(1, question);
    const second = get().pendingKojoChoice!;
    expect(second.options).toHaveLength(3);
    expect(flags()[1001]).toBe(4);
    get().resolveKojoChoiceAction(0, question);
    expect(get().pendingKojoChoice).toBe(second);
    get().resolveKojoChoiceAction(pick, second);
    const final = get().state!;
    expect(final.time).toEqual(settled.time);
    expect(final.displayNames?.[1]?.[0]).toBe(reimuName);
    expect(final.displayNames?.[68]?.[0]).toBe(["亲爱的", "老公", settled.master.callName][pick]);
    expect(flags()).toMatchObject({ 1001: 9, 1101: 20, 1205: 2 });
    get().resolveKojoChoiceAction(pick, second);
    expect(get().state).toBe(final);
  });

  it("handles the second break-up answer without touching another character or committing the first answer", () => {
    const question = story();
    const before = get().state!.charas[67]!.state;
    get().resolveKojoChoiceAction(0, question);
    expect(get().pendingKojoChoice?.options).toEqual(question.options);
    expect(flags()[1215]).toBe(0);
    get().resolveKojoChoiceAction(0, get().pendingKojoChoice!);
    expect(get().pendingKojoChoice).toBeNull();
    expect(get().state!.charas[67]!.state).toEqual(before);
    expect(flags()).toMatchObject({ 1001: 4, 1101: 15, 1205: 1, 1215: 0 });
    expect(get().pendingArrivalEvents).toContainEqual(expect.objectContaining({ text: expect.stringContaining("其他角色") }));
    expect(aiKojo.generateRealtimeAiKojo).not.toHaveBeenCalled();
  });

  it.each([false, true])("protects private progress if AI is active before or after the prompt (initial %s)", initial => {
    ai(initial);
    const question = story();
    get().resolveKojoChoiceAction(1, question);
    ai(!initial);
    get().resolveKojoChoiceAction(0, get().pendingKojoChoice!);
    expect(flags()).toMatchObject({ 1001: 4, 1101: 15, 1205: 1 });
    expect(get().pendingKojoChoice).toBeNull();
    expect(aiKojo.generateRealtimeAiKojo).not.toHaveBeenCalled();
  });

  it("keeps the numeric guard when only the middle answer was given with AI enabled", () => {
    const question = story();
    ai(true);
    get().resolveKojoChoiceAction(1, question);
    ai(false);
    get().resolveKojoChoiceAction(0, get().pendingKojoChoice!);
    expect(flags()).toMatchObject({ 1001: 4, 1101: 15, 1205: 1 });
    expect(get().state!.displayNames?.[68]?.[0]).toBe("亲爱的");
    expect(get().state!.aiPresentationActive).toBeFalsy();
    expect(aiKojo.generateRealtimeAiKojo).not.toHaveBeenCalled();
  });

  it("abandons an open nested menu without committing its draft or reusing its turn context", () => {
    const question = story();
    const tick = get().state!.time.tickValue;
    get().resolveKojoChoiceAction(1, question);
    const second = get().pendingKojoChoice!;
    get().clearArrivalPopup();
    get().resolveKojoChoiceAction(0, second);
    expect(get().pendingKojoChoice).toBeNull();
    expect(get().state!.turnContext).toBeUndefined();
    expect(flags()).toMatchObject({ 1001: 4, 1101: 15, 1205: 1 });
    expect(get().state!.time.tickValue).toBe(tick);
  });

  it("refuses to apply the same menu index after a hot reload of a helper", () => {
    const question = story();
    configureIntent({ dialogueRouter: {
      ...router,
      collectInteractive: (...args) => ({ ...router.collectInteractive!(...args), sourceRevision: "edited" }),
    } });
    get().resolveKojoChoiceAction(1, question);
    expect(get().pendingKojoChoice).toBeNull();
    expect(flags()[1001]).toBe(4);
    expect(get().pendingArrivalEvents).toContainEqual(expect.objectContaining({ text: expect.stringContaining("未结算") }));
  });

  it.each([0, 1])("presents the tea decision in COM301, then applies only answer %i after settling tea once", answer => {
    const s = get().state!;
    yuukaTea(s);
    const tick = s.time.tickValue;
    get().applyIntentAction({ kind: "ISSUE_COMMAND", commandNo: 301, actor: 0, target: 68 });
    const pending = get().pendingKojoChoice!;
    expect(pending.options.map(o => o.label)).toEqual(["承认", "不承认"]);
    expect(flags()[1002]).toBe(14);
    expect(get().state!.time.tickValue).toBe(tick + 30);
    get().resolveKojoChoiceAction(answer, pending);
    expect(get().state!.time.tickValue).toBe(tick + 30);
    expect(flags()).toMatchObject(answer
      ? { 1001: 5, 1002: 13, 1103: -1, 1104: 0, 1207: 1 }
      : { 1001: 7, 1002: 15, 1103: 0, 1104: 1, 1207: 2 });
    const art = get().pendingArrivalEvents!.filter(event => event.kind === "DIALOGUE_LINE" && event.form === "PRINTDL");
    expect(art).toHaveLength(22);
    expect(get().pendingKojoChoice).toBeNull();
    expect(aiKojo.generateRealtimeAiKojo).not.toHaveBeenCalled();
  });

  it.each([0, 1])("keeps COM302's first decision %i available offline until its numeric effects also commit", answer => {
    const s = get().state!;
    yuukaTea(s);
    s.dateSession = null;
    const partner = s.charas[68]!;
    partner.state.TALENT = {};
    Object.assign(flags(), { 1001: 16, 1103: 2, 1105: 4, 1115: 2, 1341: 0 });
    const run = (state: typeof s, answers: number[]) => router.collectInteractive!(68, 302, state, createRng(4), answers);
    expect(run(s, []).pending?.options).toHaveLength(2);
    const aiResult = run(withAiPresentation(s, true), [answer]);
    expect(aiResult.effects).toEqual([]);
    const offline = applyKojoEffects(s, aiResult.effects);
    expect(run(offline, []).pending?.options).toHaveLength(2);
    const picked = run(offline, [answer]);
    expect(picked.diagnostics).toEqual([]);
    expect(picked.lines).toEqual(aiResult.lines);
    const final = applyKojoEffects(offline, picked.effects);
    expect(final.charas[68]!.state.CFLAG).toMatchObject(answer
      ? { 1103: 1, 1105: 1000, 1115: 2 }
      : { 1103: 1, 1105: 3, 1115: 1 });
    expect(final.kojoMemory?.[68]?.firstTime?.['"1105"']).toBe(true);
    if (!answer) {
      const again = run({ ...s, kojoMemory: final.kojoMemory }, []);
      expect(again.diagnostics).toEqual([]);
      expect(again.pending).toBeNull();
      expect(again.lines.some(line => line.form === "PRINTFORMW")).toBe(true);
      expect(applyKojoEffects(s, again.effects).charas[68]!.state.TALENT[TALENT_ID.胸围]).toBe(1);
    }
  });

  it.each([4, 13])("pauses after a loss for the %i-point menu and resumes without replaying combat", progress => {
    const s = get().state!;
    s.dateSession = null;
    for (const actor of [s.master, s.charas[68]!]) {
      actor.location = "神社:境内";
      actor.state.BASE[BASE_ID.体力] = actor.state.BASE[BASE_ID.気力] = 1500;
      actor.state.CFLAG[CFLAG_ID.约会中] = 0;
    }
    s.items = {};
    s.master.state.ABL[ABL_ID.战斗能力] = 1;
    s.charas[68]!.state.ABL[ABL_ID.战斗能力] = 5;
    s.charas[68]!.state.ABL[ABL_ID.親密] = 2;
    Object.assign(flags(), { 1001: progress, 1101: 0, 1201: 1 });
    const ctx = { state: s, actor: 0, target: 68, commandNo: 480, rng: createRng(1), rngSeed: 3,
      now: () => 12345, dialogueRouter: router };
    const battle = comf480HandlerEntry.handler(ctx);
    expect(battle.failReason).toBeUndefined();
    expect(battle.outcome).toBe("ok");
    const pending = battle.pendingKojoChoice!;
    expect(pending.options.length).toBe(4);
    expect(!!pending.options[3]!.disabled).toBe(progress === 4);
    expect(battle.state.charas[68]!.state.CFLAG[1101]).toBe(0);
    const answer = commandKojoEventsFromSession({ ...ctx, state: battle.state }, { ...pending, choices: [1] });
    expect(answer.resolution?.diagnostics).toEqual([]);
    expect(answer.pendingKojoChoice).toBeUndefined();
    const settled = applyKojoEffects(battle.state, answer.effects);
    expect(settled.charas[68]!.state.CFLAG[1101]).toBe(1);
    expect(settled.time).toEqual(battle.state.time);
    expect(settled.master.state.EXP).toEqual(battle.state.master.state.EXP);
  });
});
