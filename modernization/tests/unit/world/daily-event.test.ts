import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { FARM_ITEM, harvestPlot } from "../../../runtime/state/farm.js";
import { itemCount } from "../../../runtime/state/items.js";
import { dailyLifeEvents, lifeClues } from "../../../runtime/world/daily-life.js";
import { sharedLifeMemory } from "../../../runtime/world/life-history.js";
import { describe, expect, it } from "vitest";
import type { DialogueRouter, Rng } from "../../../runtime/command/types.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import {
  dailyEventOpportunitySet,
  dailyEventPromptView,
  registerDailyEvent,
  runDailyEventTick,
  shuffleDailyEventSlots,
} from "../../../runtime/world/daily-event.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { ITEM_ID } from "../../../runtime/state/items.js";
import { TFLAG_ID } from "../../../runtime/state/tflag.js";
import { ABNORMAL_WEATHER } from "../../../runtime/weather/abnormal-weather.js";

function identityShuffleRng(tail: number[] = []): Rng {
  let calls = 0;
  return {
    next: () => 0.5,
    int: (max) => {
      calls += 1;
      if (calls <= 39) return max - 1;
      return Math.max(0, Math.min(max - 1, tail.shift() ?? max - 1));
    },
    pick: <T>(values: readonly T[]) => values[0]!,
  };
}

function makeState(dayIndex = 31): GameState {
  return {
    time: { tickValue: dayIndex * 1440 + 480, hourOfDay: 8, dayIndex },
    homeLocation: "神社:自室",
    master: {
      charaNum: 0,
      callName: "主人公",
      location: "神社:自室",
      homeLocation: "神社:自室",
      state: emptyCharaSlotState(),
    },
    charas: {},
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function rankEvent(state: GameState, eventId: number): void {
  const opportunity = dailyEventOpportunitySet(state);
  state.acceptedEventRankings = [{
    setId: opportunity.setId,
    contextHash: opportunity.contextHash,
    channel: "daily",
    dayIndex: opportunity.dayIndex,
    candidateIds: [eventId],
    acceptedAtTick: state.time.tickValue,
  }];
}

describe("@DAILYEVENT dispatcher", () => {
  it("shuffles every canonical slot", () => {
    expect(shuffleDailyEventSlots(identityShuffleRng())).toEqual(
      Array.from({ length: 40 }, (_, id) => id),
    );
  });

  it("runs EV30 through the table and marks the day", () => {
    const state = makeState();
    rankEvent(state, 30);
    const result = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 7 });
    expect(result.firedEventId).toBe(30);
    expect(result.events.map((event) => event.kind === "NARRATION" ? event.text : "")).toEqual([
      "今天酒虫的状态很好。",
      "酿造进度比平时增加了。",
    ]);
    expect(state.brewDays).toBe(2);
    expect(state.dailyEventLastRunDay).toBe(31);
    expect(runDailyEventTick(state, identityShuffleRng([1, 0]), { sleepSeed: 7 }).events).toEqual([]);
  });

  it("ports EV3 liquor-store purchase boost with canonical flags", () => {
    const state = makeState();
    state.flagStore[FLAG_ID.最後に酒屋に訪れた日] = 10;
    state.flagStore[FLAG_ID.新聞購読] = 1;
    rankEvent(state, 3);
    const result = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 3 });
    expect(result.firedEventId).toBe(3);
    expect(state.flagStore[FLAG_ID.酒屋買取強化]).toBe(7);
    expect(result.events[0]).toMatchObject({ kind: "NARRATION" });
    expect(result.events[0]?.kind === "NARRATION" ? result.events[0].text : "").toContain("文文");
  });

  it("ports EV4 intimacy-driven next-day visit", () => {
    const state = makeState();
    state.charas[1] = { charaNum: 1, location: state.master.location, state: emptyCharaSlotState() };
    state.charas[1].state.ABL[ABL_ID.親密] = 5;
    rankEvent(state, 4);
    const result = runDailyEventTick(state, identityShuffleRng([0, 0]), { sleepSeed: 4 });
    expect(result.firedEventId).toBe(4);
    expect(state.charas[1].state.CFLAG[362]).toBe(1);
    expect(result.events).toHaveLength(2);
  });

  it("ports EV5's locked preference, ordinary reward, and atomic prompt", () => {
    const state = makeState();
    rankEvent(state, 5);
    const before = structuredClone(state);
    const pending = runDailyEventTick(state, identityShuffleRng([0, 1]), { sleepSeed: 5 });
    expect(pending.pending?.session).toMatchObject({
      kind: "ev5-oppai",
      eventId: 5,
      phase: "oppai-choice",
      data: { godType: 1 },
    });
    expect(pending.pending?.prompt.options.find((option) => option.id === "futanari")?.disabled).toBe(true);
    expect(state).toEqual(before);

    state.dailyEventSession = pending.pending!.session;
    const settled = runDailyEventTick(state, identityShuffleRng([0]), {
      sleepSeed: 5,
      answer: { kind: "pick_one", value: "large" },
    });
    expect(settled.firedEventId).toBe(5);
    expect(state.money).toBe(10000);
  });

  it("ports EV5's giant-breast blessing through persisted method and target prompts", () => {
    const state = makeState();
    state.charas[1] = { charaNum: 1, callName: "霊夢", location: state.master.location, state: emptyCharaSlotState() };
    state.charas[1].state.TALENT[TALENT_ID.性別] = 1;
    state.charas[1].state.TALENT[105] = 0;
    rankEvent(state, 5);
    const first = runDailyEventTick(state, identityShuffleRng([0, 5]), { sleepSeed: 55 });
    state.dailyEventSession = first.pending!.session;
    const method = runDailyEventTick(state, identityShuffleRng([0]), {
      sleepSeed: 55,
      answer: { kind: "pick_one", value: "large" },
    });
    expect(method.pending?.session).toMatchObject({ phase: "oppai-target", data: { direction: 1, stage: "method" } });
    expect(state.charas[1].state.TALENT[105]).toBe(0);

    state.dailyEventSession = method.pending!.session;
    const target = runDailyEventTick(state, identityShuffleRng([0]), {
      sleepSeed: 55,
      answer: { kind: "pick_one", value: "bless" },
    });
    expect(target.pending?.session.data?.stage).toBe("cup-target");

    state.dailyEventSession = target.pending!.session;
    const settled = runDailyEventTick(state, identityShuffleRng([0]), {
      sleepSeed: 55,
      answer: { kind: "pick_one", value: 1 },
    });
    expect(settled.firedEventId).toBe(5);
    expect(state.charas[1].state.TALENT[105]).toBe(1);
  });

  it("ports EV5's hidden futanari wish and revalidates its selected target", () => {
    const state = makeState();
    state.master.state.CFLAG[CFLAG_ID.累計精飲] = 5000;
    state.charas[2] = { charaNum: 2, callName: "対象", location: state.master.location, state: emptyCharaSlotState() };
    state.charas[2].state.TALENT[TALENT_ID.性別] = 1;
    rankEvent(state, 5);
    const first = runDailyEventTick(state, identityShuffleRng([0, 0]), { sleepSeed: 50 });
    expect(first.pending?.prompt.options.find((option) => option.id === "futanari")?.disabled).toBeFalsy();
    state.dailyEventSession = first.pending!.session;
    const wish = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 50, answer: { kind: "pick_one", value: "futanari" } });
    expect(wish.pending?.session.phase).toBe("oppai-futanari-choice");
    state.dailyEventSession = wish.pending!.session;
    const target = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 50, answer: { kind: "pick_one", value: "grow" } });
    expect(target.pending?.session.data?.stage).toBe("grow");
    state.dailyEventSession = target.pending!.session;
    const settled = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 50, answer: { kind: "pick_one", value: 2 } });
    expect(settled.firedEventId).toBe(5);
    expect(state.charas[2].state.TALENT[TALENT_ID.性別]).toBe(3);
  });

  it("ports EV7's authored drinking rounds, room dirt, hangover and Yuugi relationship gains", () => {
    const state = makeState();
    state.master.location = "地底:旧地獄";
    state.master.homeLocation = "地底:旧地獄";
    state.charas[64] = { charaNum: 64, callName: "勇仪", location: "地底:旧地獄", state: emptyCharaSlotState() };
    state.master.state.BASE[BASE_ID.酒気] = 0;
    state.master.state.MAXBASE[BASE_ID.酒気] = 3000;
    state.master.state.BASE[BASE_ID.気力] = 1000;
    state.master.state.MAXBASE[BASE_ID.気力] = 1000;
    rankEvent(state, 7);
    const result = runDailyEventTick(state, identityShuffleRng([0, 0, 0, 2, 1, 2, 0, 0, 0, 0, 0, 0]), { sleepSeed: 7 });
    expect(result.firedEventId).toBe(7);
    expect(state.master.state.CFLAG[CFLAG_ID.徹夜]).toBe(1);
    expect(state.master.state.BASE[BASE_ID.酒気]).toBe(1200);
    expect(state.master.state.MAXBASE[BASE_ID.酒気]).toBe(3000);
    expect(state.charas[64].state.CFLAG[2]).toBe(168);
    expect(state.charas[64].state.CFLAG[4]).toBe(106);
    expect(state.yogore?.[state.master.location]).toBe(1000);
    expect(result.events.filter((event) => event.kind === "NARRATION" && event.text.includes("被强行灌下了"))).toHaveLength(6);
  });

  it("ports EV9 seasonal underworld companion recovery", () => {
    const state = makeState();
    state.master.location = "地底:旧地獄";
    state.time.season = 4;
    state.master.state.BASE[BASE_ID.体力] = 100;
    state.master.state.MAXBASE[BASE_ID.体力] = 1000;
    state.master.state.BASE[BASE_ID.気力] = 100;
    state.master.state.MAXBASE[BASE_ID.気力] = 1000;
    rankEvent(state, 9);
    const result = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 9 });
    expect(result.firedEventId).toBe(9);
    expect(state.master.state.BASE[BASE_ID.体力]).toBe(400);
    expect(state.master.state.BASE[BASE_ID.気力]).toBe(600);
  });

  it("ports EV11 child-prayer fertility bonus", () => {
    const state = makeState();
    state.flagStore[580] = 1;
    state.charas[1] = { charaNum: 1, location: state.master.location, state: emptyCharaSlotState() };
    rankEvent(state, 11);
    const result = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 11 });
    expect(result.firedEventId).toBe(11);
    expect(state.charas[1].state.CFLAG[913]).toBe(1);
  });

  it("ports EV15's abnormal-weather marker, authored explanation and regional reset", () => {
    const state = makeState();
    rankEvent(state, 15);
    const result = runDailyEventTick(state, identityShuffleRng([0, 1]), { sleepSeed: 15 });
    expect(result.firedEventId).toBe(15);
    expect(state.flagStore[FLAG_ID.異常気象]).toBe(ABNORMAL_WEATHER.PANTSU);
    expect(state.weather?.gensokyoWeatherSystem[0]).toBe(0);
    expect(result.events.map((entry) => entry.kind === "NARRATION" ? entry.text : "").join(" ")).toContain("胖次吹得到处都是");
  });

  it("ports EV17's selected body-sensitivity effect and authored narration", () => {
    const state = makeState();
    rankEvent(state, 17);
    const result = runDailyEventTick(state, identityShuffleRng([0, 4]), { sleepSeed: 17 });
    expect(result.firedEventId).toBe(17);
    expect(state.flagStore[FLAG_ID.異常気象]).toBe(ABNORMAL_WEATHER.M_SENSITIVE);
    const text = result.events.map((entry) => entry.kind === "NARRATION" ? entry.text : "").join(" ");
    expect(text).toContain("配药室发生了爆炸");
    expect(text).toContain("嘴唇变敏感了");
  });

  it("ports EV24 fairy buffs and the gathering-season override", () => {
    const state = makeState();
    state.time.season = 1;
    state.time.date = 12;
    state.master.state.TALENT[TALENT_ID.妖精] = 1;
    state.master.state.BASE[BASE_ID.体力] = 1000;
    state.master.state.MAXBASE[BASE_ID.体力] = 1000;
    state.master.state.BASE[BASE_ID.気力] = 900;
    state.master.state.MAXBASE[BASE_ID.気力] = 900;
    rankEvent(state, 24);
    const result = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 24 });
    expect(result.firedEventId).toBe(24);
    expect(state.gatheringSeason).toBe(3);
    expect(state.master.state.BASE[BASE_ID.体力]).toBe(1300);
    expect(state.master.state.MAXBASE[BASE_ID.気力]).toBe(1200);
    expect(state.master.state.BUFF[BASE_ID.体力]).toBe(300);
  });

  it("ports EV2 dream emission with the miracle-stone branch", () => {
    const state = makeState();
    state.master.state.TALENT[TALENT_ID.濃厚精液] = 1;
    state.master.state.TALENT[TALENT_ID.性別] = 2;
    state.master.state.BASE[BASE_ID.精力] = 1000;
    state.master.state.MAXBASE[BASE_ID.精力] = 1000;
    rankEvent(state, 2);
    const result = runDailyEventTick(state, identityShuffleRng([0, 0]), { sleepSeed: 2 });
    expect(result.firedEventId).toBe(2);
    expect(state.master.state.TALENT[TALENT_ID.濃厚精液]).toBeUndefined();
    expect(state.master.state.BASE[BASE_ID.精力]).toBe(500);
    expect(state.master.state.EXP[11]).toBe(1);
    expect(state.items?.[ITEM_ID.奇跡之石]).toBe(1);
  });

  it("ports EV16's one-shot favor/trust penalty", () => {
    const state = makeState();
    state.tflagStore = { [TFLAG_ID.skirtFlipCount]: 300 };
    state.charas[1] = { charaNum: 1, location: state.master.location, state: emptyCharaSlotState() };
    state.charas[1].state.CFLAG[2] = 150;
    state.charas[1].state.CFLAG[4] = 80;
    rankEvent(state, 16);
    const result = runDailyEventTick(state, identityShuffleRng([0, 299]), { sleepSeed: 16 });
    expect(result.firedEventId).toBe(16);
    expect(state.charas[1].state.CFLAG[2]).toBe(50);
    expect(state.charas[1].state.CFLAG[4]).toBe(30);
  });

  it("randomizes eligible female physiology cycles in EV18", () => {
    const state = makeState();
    state.master.state.TALENT[TALENT_ID.性別] = 1;
    rankEvent(state, 18);
    const result = runDailyEventTick(state, identityShuffleRng([0, 0]), { sleepSeed: 18 });
    expect(result.firedEventId).toBe(18);
    expect(state.master.state.CFLAG[900]).toBe(10);
  });

  it("persists EV20's visit choice instead of defaulting the branch", () => {
    const state = makeState();
    state.charas[73] = { charaNum: 73, location: "人間之里:蛮奇的房間", state: emptyCharaSlotState() };
    state.charas[73].state.TALENT[TALENT_ID.思慕] = 1;
    rankEvent(state, 20);
    const pending = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 20 });
    expect(pending.pending?.session.kind).toBe("ev20-head-visit");
    state.dailyEventSession = pending.pending!.session;
    const settled = runDailyEventTick(state, identityShuffleRng([0]), {
      sleepSeed: 20,
      answer: { kind: "pick_one", value: "enter" },
    });
    expect(settled.firedEventId).toBe(20);
    expect(state.charas[73].state.CFLAG[2]).toBe(50);
    expect(state.master.state.CFLAG[354]).toBe(60);
  });

  it("ports EV21 mercy, including the next-visit and fertility bonus", () => {
    const state = makeState();
    state.flagStore[580] = 73;
    state.flagStore[700] = 100;
    state.charas[73] = { charaNum: 73, location: state.master.location, state: emptyCharaSlotState() };
    state.charas[73].state.TALENT[TALENT_ID.幽霊] = 1;
    rankEvent(state, 21);
    const result = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 21 });
    expect(result.firedEventId).toBe(21);
    expect(state.charas[73].state.CFLAG[362]).toBe(1);
    expect(state.charas[73].state.CFLAG[913]).toBe(1);
    expect(state.master.state.TALENT[TALENT_ID.濃厚精液]).toBe(1);
  });

  it("ports EV23's first visit, bargain package, immediate use, and relationship bits", () => {
    const state = makeState();
    state.money = 100000;
    state.master.state.TALENT[TALENT_ID.性別] = 2;
    state.master.state.TALENT[TALENT_ID.キス未経験] = 1;
    rankEvent(state, 23);
    const first = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 23 });
    expect(first.pending?.session.phase).toBe("sales-appearance");
    expect(state.dailyEventFlags).toBeUndefined();

    state.dailyEventSession = first.pending!.session;
    const listen = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 23, answer: { kind: "pick_one", value: "twintail" } });
    state.dailyEventSession = listen.pending!.session;
    const offer = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 23, answer: { kind: "pick_one", value: "listen" } });
    const frozenOfferPrompt = offer.pending!.session.prompt;
    state.money = 0;
    expect(dailyEventPromptView(state, offer.pending!.session)?.prompt).toEqual(frozenOfferPrompt);
    state.money = 100000;
    state.dailyEventSession = offer.pending!.session;
    const bargain = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 23, answer: { kind: "pick_one", value: "bargain" } });
    state.dailyEventSession = bargain.pending!.session;
    const use = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 23, answer: { kind: "pick_one", value: "buy" } });
    expect(use.pending?.session.data).toMatchObject({ cost: 29800, lube: 3, condoms: 10, stones: 1 });
    state.dailyEventSession = use.pending!.session;
    const settled = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 23, answer: { kind: "pick_one", value: "use" } });
    expect(settled.firedEventId).toBe(23);
    expect(state.money).toBe(70200);
    expect(state.items?.[40]).toBe(3);
    expect(state.items?.[45]).toBe(10);
    expect(state.items?.[ITEM_ID.奇跡之石]).toBe(0);
    expect(state.dailyEventFlags?.[23]).toBe(0b11101);
    expect(state.dailyEventValues?.[23]).toBe(1);
    expect(state.master.state.TALENT[TALENT_ID.非童貞]).toBe(1);
    expect(state.master.state.TALENT[TALENT_ID.キス未経験]).toBe(0);
    expect(state.firstKissHistory?.[0]?.partner).toMatchObject({ kind: "anonymous", label: "兔娘销售员" });
  });

  it("ports EV23's permanent refusal and preserves it outside the prompt session", () => {
    const state = makeState();
    state.money = 50000;
    rankEvent(state, 23);
    const first = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 230 });
    state.dailyEventSession = first.pending!.session;
    const listen = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 230, answer: { kind: "pick_one", value: "short" } });
    state.dailyEventSession = listen.pending!.session;
    const settled = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 230, answer: { kind: "pick_one", value: "refuse" } });
    expect(settled.firedEventId).toBe(23);
    expect(state.dailyEventFlags?.[23]).toBe(0b11);
    expect(state.dailyEventValues?.[23]).toBe(2);
    state.time.dayIndex += 1;
    state.dailyEventLastRunDay = undefined;
    rankEvent(state, 23);
    expect(runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 231 }).firedEventId).not.toBe(23);
  });

  it("ports EV23's return purchase at the relationship floor price", () => {
    const state = makeState();
    state.money = 30000;
    state.dailyEventFlags = { 23: 0b11001 };
    state.dailyEventValues = { 23: 1 };
    rankEvent(state, 23);
    const visit = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 232 });
    expect(visit.pending?.session.phase).toBe("sales-return");
    expect(visit.pending?.prompt.options.find((option) => option.id === "intimate")?.disabled).toBe(false);
    state.dailyEventSession = visit.pending!.session;
    const bought = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 232, answer: { kind: "pick_one", value: "buy" } });
    expect(bought.pending?.session.data?.cost).toBe(29800);
    state.dailyEventSession = bought.pending!.session;
    const settled = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 232, answer: { kind: "pick_one", value: "skip" } });
    expect(settled.firedEventId).toBe(23);
    expect(state.money).toBe(200);
    expect(state.items?.[ITEM_ID.奇跡之石]).toBe(1);
  });

  it("keeps EV23 use settlement atomic when a stale prompt has no stone", () => {
    const state = makeState();
    state.money = 30000;
    state.dailyEventSession = {
      kind: "ev23-visit-sales",
      eventId: 23,
      eventDay: state.time.dayIndex,
      sleepSeed: 233,
      phase: "sales-use",
      data: { flags: 0b1101, seller: 1, cost: 29800, stones: 0, lube: 3, condoms: 10 },
    };
    rankEvent(state, 23);
    const result = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 233, answer: { kind: "pick_one", value: "use" } });
    expect(result.firedEventId).toBeUndefined();
    expect(result.diagnostics[0]?.message).toContain("miracle stone missing");
    expect(state.money).toBe(30000);
    expect(state.items).toBeUndefined();
    expect(state.dailyEventFlags).toBeUndefined();
  });

  it("routes EV4 through authored DAILY kojo and replaces only the generic fallback", () => {
    const state = makeState();
    state.charas[1] = { charaNum: 1, callName: "霊夢", location: state.master.location, state: emptyCharaSlotState() };
    state.charas[1].state.ABL[ABL_ID.親密] = 5;
    const router = {
      resolveDailyKojoInteractive: () => ({
        status: "resolved", lines: [{ charaNum: 1, text: "作者写的思念口上" }], pending: null,
        effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
      }),
    } as unknown as DialogueRouter;
    rankEvent(state, 4);
    const result = runDailyEventTick(state, identityShuffleRng([0, 0]), { sleepSeed: 4, router });
    expect(result.events).toEqual([expect.objectContaining({ kind: "DIALOGUE_LINE", text: "作者写的思念口上" })]);
    expect(state.charas[1].state.CFLAG[CFLAG_ID.翌日来訪]).toBe(1);
  });

  it("persists an interactive DAILY kojo choice without committing EV4 early", () => {
    const state = makeState();
    state.charas[1] = { charaNum: 1, callName: "霊夢", location: state.master.location, state: emptyCharaSlotState() };
    state.charas[1].state.ABL[ABL_ID.親密] = 5;
    const router = {
      resolveDailyKojoInteractive: (_c: number, _e: number, _s: GameState, _r: Rng, _a: readonly number[], choices: readonly number[]) => choices.length === 0
        ? {
            status: "resolved", lines: [{ charaNum: 1, text: "要去看看吗？" }],
            pending: { line: 10, values: [7, 9], options: [{ label: "去" }, { label: "不去" }] },
            effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
          }
        : {
            status: "resolved", lines: [{ charaNum: 1, text: `选择了${choices[0]}` }], pending: null,
            effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
          },
    } as unknown as DialogueRouter;
    rankEvent(state, 4);
    const pending = runDailyEventTick(state, identityShuffleRng([0, 0]), { sleepSeed: 44, router });
    expect(pending.pending?.session).toMatchObject({ kind: "daily-kojo", eventId: 4, phase: "kojo-choice", data: { charaNum: 1 } });
    expect(pending.pending?.prompt.options.map((option) => option.id)).toEqual([7, 9]);
    expect(state.charas[1].state.CFLAG[CFLAG_ID.翌日来訪]).toBeUndefined();
    state.dailyEventSession = pending.pending!.session;
    const settled = runDailyEventTick(state, identityShuffleRng([0]), {
      sleepSeed: 44, router, answer: { kind: "pick_one", value: 7 },
    });
    expect(settled.firedEventId).toBe(4);
    expect(settled.events).toEqual([expect.objectContaining({ kind: "DIALOGUE_LINE", text: "选择了7" })]);
    expect(state.charas[1].state.CFLAG[CFLAG_ID.翌日来訪]).toBe(1);
  });

  it("settles EV23's anonymous seller intimacy and first-kiss experience", () => {
    const state = makeState();
    state.dailyEventFlags = { 23: 0b11001 };
    state.dailyEventValues = { 23: 1 };
    state.master.state.TALENT[TALENT_ID.キス未経験] = 1;
    rankEvent(state, 23);
    const visit = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 234 });
    expect(visit.pending?.prompt.options.find((option) => option.id === "intimate")?.disabled).toBe(false);
    state.dailyEventSession = visit.pending!.session;
    const payment = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 234, answer: { kind: "pick_one", value: "intimate" } });
    expect(payment.pending?.session.phase).toBe("sales-intimate-payment");
    state.dailyEventSession = payment.pending!.session;
    const settled = runDailyEventTick(state, identityShuffleRng([0]), { sleepSeed: 234, answer: { kind: "pick_one", value: "kiss" } });
    expect(settled.firedEventId).toBe(23);
    expect(state.master.state.EXP[EXP_ID.接吻経験]).toBe(1);
    expect(state.master.state.TALENT[TALENT_ID.キス未経験]).toBe(0);
    expect(state.firstKissHistory?.[0]?.partner).toMatchObject({ kind: "anonymous", label: "兔娘销售员" });
  });

  it("ports EV25/EV26/EV34 markers without forcing unrelated weather state", () => {
    const fashion = makeState();
    rankEvent(fashion, 25);
    expect(runDailyEventTick(fashion, identityShuffleRng([0, 0]), { sleepSeed: 25 }).firedEventId).toBe(25);
    expect(fashion.flagStore[880]).toBe(62);

    const wind = makeState();
    wind.flagStore[78] = 1;
    rankEvent(wind, 26);
    expect(runDailyEventTick(wind, identityShuffleRng([0]), { sleepSeed: 26 }).firedEventId).toBe(26);
    expect(wind.flagStore[89]).toBe(8);
    expect(wind.weather?.gensokyoWeatherSystem[0]).toBeUndefined();

    const mob = makeState();
    rankEvent(mob, 34);
    expect(runDailyEventTick(mob, identityShuffleRng([0]), { sleepSeed: 34 }).firedEventId).toBe(34);
    expect(mob.mobRaceBuff?.days).toBe(3);
  });

  it("returns a persisted EV0 prompt without committing event state", () => {
    const state = makeState();
    state.master.state.ABL[42] = 10;
    const before = structuredClone(state);
    const result = runDailyEventTick(state, identityShuffleRng([0, 0]), { sleepSeed: 99 });
    expect(result.pending?.session).toMatchObject({
      kind: "ev0-fairy-punishment",
      eventId: 0,
      eventDay: 31,
      sleepSeed: 99,
      phase: "punishment-choice",
    });
    expect(result.pending?.session.prompt).toMatchObject({
      kind: "ask_yn",
      question: "可恶……要教训妖精们一顿吗？",
      opening: expect.arrayContaining([
        expect.objectContaining({ kind: "narration", text: expect.stringContaining("妖精蜂拥而来") }),
      ]),
    });
    expect(state).toEqual(before);
  });

  it("stops after the first eligible registered event", () => {
    const state = makeState();
    const fired: number[] = [];
    const dispose1 = registerDailyEvent({
      id: 38,
      label: "first",
      condition: () => true,
      effect: (_state, _rng, context) => {
        fired.push(38);
        return { kind: "applied", events: [{ kind: "NARRATION", timestamp: context.now(), text: "first" }] };
      },
    });
    const dispose2 = registerDailyEvent({
      id: 39,
      label: "second",
      condition: () => true,
      effect: () => {
        fired.push(2);
        return { kind: "applied", events: [] };
      },
    });
    try {
      const result = runDailyEventTick(state, identityShuffleRng([1]), { sleepSeed: 1 });
      expect(result.firedEventId).toBe(38);
      expect(fired).toEqual([38]);
    } finally {
      dispose1();
      dispose2();
    }
  });

  it("fails closed atomically and does not fall through", () => {
    const state = makeState();
    const dispose1 = registerDailyEvent({
      id: 38,
      label: "broken",
      condition: () => true,
      effect: (draft) => {
        draft.money = 999;
        return { kind: "unsupported", reason: "not modeled" };
      },
    });
    const dispose2 = registerDailyEvent({
      id: 39,
      label: "must-not-run",
      condition: () => true,
      effect: (draft) => {
        draft.money = 123;
        return { kind: "applied", events: [] };
      },
    });
    try {
      const result = runDailyEventTick(state, identityShuffleRng([1]), { sleepSeed: 1 });
      expect(result.events).toEqual([]);
      expect(result.diagnostics[0]).toMatchObject({ eventId: 38, phase: "effect" });
      expect(state.money).toBe(0);
      expect(state.dailyEventLastRunDay).toBe(31);
    } finally {
      dispose1();
      dispose2();
    }
  });

  it("rejects built-in, duplicate and out-of-range registrations", () => {
    const definition = {
      id: 38,
      label: "test",
      condition: () => false,
      effect: () => ({ kind: "applied" as const, events: [] }),
    };
    const dispose = registerDailyEvent(definition);
    expect(() => registerDailyEvent(definition)).toThrow(/already registered/);
    expect(() => registerDailyEvent({ ...definition, id: 0 })).toThrow(/already registered/);
    expect(() => registerDailyEvent({ ...definition, id: 40 })).toThrow(/0\.\.39/);
    dispose();
    const disposeAgain = registerDailyEvent(definition);
    disposeAgain();
  });
});

describe("daily life choices", () => {
  function play(state: GameState, value?: number | string) {
    const result = runDailyEventTick(state, identityShuffleRng([0, 0, 0]), {
      sleepSeed: 12, ...(value === undefined ? {} : { answer: { kind: "pick_one" as const, value } }),
    });
    expect(result.diagnostics).toEqual([]);
    if (result.pending) state.dailyEventSession = result.pending.session;
    return result;
  }
  function resident(state: GameState) {
    const stats = emptyCharaSlotState();
    stats.CFLAG[CFLAG_ID.神社在住] = 1;
    state.charas[1] = { charaNum: 1, callName: "同伴", location: "神社:自室", state: stats };
    return stats;
  }
  it("counts real harvests, saves the offer and deducts only the redeemed produce", () => {
    const s = makeState();
    s.flagStore[FLAG_ID.田地工作的成果] = 58;
    s.farm = [{ name: "茄子", type: 151, grow: 8, food: 0, days: 8, dry: 0 }];
    harvestPlot(s, 0, identityShuffleRng());
    expect(s.flagStore[FLAG_ID.田地工作的成果]).toBe(65);
    expect(lifeClues(s)[0]).toContain("65 / 60");
    rankEvent(s, 8);
    expect(play(s).pending?.eventId).toBe(8);
    const loaded = migrateGameState(JSON.parse(JSON.stringify(s)), makeState()).state;
    expect(loaded.dailyEventSession?.prompt).toEqual(s.dailyEventSession?.prompt);
    expect(play(loaded, "soil").firedEventId).toBe(8);
    expect(loaded.flagStore[FLAG_ID.田地工作的成果]).toBe(5);
    expect(itemCount(loaded, FARM_ITEM.肥料)).toBe(3);
    expect(play(loaded).events).toEqual([]);
    expect(loaded.lifeHistory).toHaveLength(1);
  });
  it("keeps every training round reversible until the night commits", () => {
    const s = makeState();
    const stats = resident(s);
    stats.CFLAG[CFLAG_ID.信頼度] = 100;
    rankEvent(s, 12);
    expect(play(s).pending?.eventId).toBe(12);
    expect(play(s, 1).pending?.prompt.question).toContain("第 2");
    expect(s.lifeHistory).toBeUndefined();
    expect(s.master.state.EXP[EXP_ID.戦闘経験]).toBeUndefined();
    let result = play(s, 13);
    for (let i = 2; result.pending && i < 5; i++) result = play(s, i * 10 + 2);
    expect(result.firedEventId).toBe(12);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.信頼度]).toBeGreaterThan(100);
    expect(sharedLifeMemory(s, 1)).toContain("切磋弹幕");
    expect(sharedLifeMemory(s, 2)).toBeUndefined();
  });
  it("asks twice on the walk, keeps the same speaker and remembers tea", () => {
    const s = makeState();
    resident(s).CFLAG[CFLAG_ID.溜まってる度] = 701;
    rankEvent(s, 13);
    expect(play(s).pending?.eventId).toBe(13);
    expect(play(s, "walk").pending?.session.data?.walked).toBe(1);
    expect(play(s, "tea").firedEventId).toBe(13);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.信頼度]).toBe(4);
    expect(sharedLifeMemory(s, 1)).toContain("喝茶");
  });
  it("uses real school and independence milestones and never overdrafts medical costs", () => {
    const s = makeState(60);
    resident(s);
    s.money = 200;
    s.children = { 1: [{ id: 1, mother: 1, father: 0, sex: 1, name: "小春", birthdayDay: 1, love: 45, independent: false }] };
    rankEvent(s, 22);
    expect(play(s).pending?.eventId).toBe(22);
    expect(play(s, "hear").firedEventId).toBe(22);
    expect(s.money).toBe(0);
    expect(s.children[1]![0]!.love).toBe(55);
    s.time.dayIndex = 122;
    s.children[1]![0]!.independent = true;
    rankEvent(s, 10);
    expect(play(s).pending?.prompt.options[1]?.disabled).toBe(true);
    expect(play(s, "write").firedEventId).toBe(10);
    expect(s.money).toBe(10000);
  });
  it("never invents a family, harvest, or training partner and rejects invalid choices", () => {
    const s = makeState();
    expect(dailyLifeEvents.every(e => !e.condition(s, identityShuffleRng()))).toBe(true);
    s.flagStore[FLAG_ID.田地工作的成果] = 60;
    rankEvent(s, 8);
    play(s);
    const bad = runDailyEventTick(s, identityShuffleRng([0]), { sleepSeed: 12, answer: { kind: "pick_one", value: "invalid" } });
    expect(bad.diagnostics[0]?.phase).toBe("effect");
    expect(s.money).toBe(0);
    expect(s.lifeHistory).toBeUndefined();
  });
});
