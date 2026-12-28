import { describe, expect, it } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
  type Rng,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { goOut405HandlerEntry } from "../../../../runtime/command/handlers/go-out.js";
import { dateMeal610HandlerEntry } from "../../../../runtime/command/handlers/date-meal.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import { CFLAG_ID, FLAG_ID, BASE_ID, TALENT_ID, TCVAR_ID } from "../../../../runtime/state/settlement.js";
import { TFLAG_ID, getTflag } from "../../../../runtime/state/tflag.js";
import { dateTravelMinutes } from "../../../../runtime/world/date-travel-time.js";
import { ensureWeatherState } from "../../../../runtime/state/weather-state.js";
import { WEATHER_ID, WIND_ID } from "../../../../runtime/weather/constants.js";
import {
  ODEKAKE_DESTINATIONS,
  ODEKAKE_MAP_ID_VILLAGE,
} from "../../../../runtime/world/odekake.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import { comf351HandlerEntry } from "../../../../runtime/command/handlers/family7.js";
import { acceptDialogueActionProposal, hasDialogueOutingConsent, prepareDialogueActionInput } from "../../../../runtime/ai-state/dialogue-action.js";

const missEventRng: Rng = {
  next: () => 0,
  int: (max) => max - 1,
  pick: <T,>(a: readonly T[]) => a[0]!,
};

function stateAtHome() {
  const state = buildSeededGameState();
  state.homeLocation = "神社:自室";
  state.master.location = "神社:居間";
  state.master.homeLocation = "神社:自室";
  state.charas[1] = {
    charaNum: 1,
    callName: "霊夢",
    location: "神社:居間",
    homeLocation: "神社:客間",
    state: emptyCharaSlotState(),
  };
  return state;
}

function ctx(
  state: ReturnType<typeof stateAtHome>,
  opts: Partial<Pick<CommandContext, "actor" | "target" | "commandNo" | "promptAnswer">> = {},
): CommandContext {
  return {
    state,
    actor: opts.actor ?? 0,
    target: opts.target ?? 1,
    commandNo: opts.commandNo ?? 405,
    rng: missEventRng,
    now: () => 0,
    promptAnswer: opts.promptAnswer,
  };
}

describe("COMF405 外出 / ODEKAKE O1", () => {
  function dialogueFollowingState() {
    const state = stateAtHome();
    state.charas[1]!.state.BASE[BASE_ID.気力] = 2000;
    state.charas[1]!.state.CFLAG[CFLAG_ID.来訪時間] = 480;
    state.charas[1]!.state.CFLAG[CFLAG_ID.帰宅時間] = 1080;
    state.time.tickValue = 600;
    const input = prepareDialogueActionInput(state, 1, "agreed-outing", "陪我出去吗？", "好啊，我陪你出去。")!;
    expect(acceptDialogueActionProposal(state, input, { action: "allow-accompany", evidence: "我陪你出去" })).toBe("accepted");
    const followContext = ctx(state, { commandNo: 351 });
    expect(comf351HandlerEntry.execCheck!(followContext).ok).toBe(true);
    return comf351HandlerEntry.handler(followContext).state;
  }

  it("lets a validated dialogue agreement complete COM351 then COM405 without attitude or romance talents", () => {
    const state = dialogueFollowingState();
    expect(hasDialogueOutingConsent(state, 1)).toBe(true);
    const before = structuredClone(state.charas[1]!.state);
    const destination = ODEKAKE_DESTINATIONS.find(item => item.mapId === 4)!;
    const result = goOut405HandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer(destination.mapId) }));
    expect(result.outcome).toBe("ok");
    expect(result.state.master.location).toBe(destination.representativeLocation);
    expect(result.state.charas[1]!.location).toBe(destination.representativeLocation);
    expect(result.state.dateSession?.partner).toBe(1);
    expect(result.state.charas[1]!.state.TALENT).toEqual(before.TALENT);
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(before.CFLAG[CFLAG_ID.好感度] ?? 0);
    expect(result.state.aiDialogueAccompany?.[1]).toBeUndefined();
  });

  it.each(["sleep", "work", "tired", "visit-window", "upcoming-work", "expiry", "release"])("keeps %s restrictions after dialogue consent", kind => {
    let state = dialogueFollowingState();
    const slot = state.charas[1]!;
    if (kind === "sleep") slot.state.CFLAG[CFLAG_ID.睡眠] = 1;
    if (kind === "work") slot.state.CFLAG[CFLAG_ID.行动] = 5;
    if (kind === "tired") slot.state.BASE[BASE_ID.気力] = 400;
    if (kind === "visit-window") slot.state.CFLAG[CFLAG_ID.帰宅時間] = 500;
    if (kind === "upcoming-work") {
      slot.state.BASE[BASE_ID.仕事量] = 100;
      slot.state.TCVAR[TCVAR_ID.工作開始] = state.time.tickValue + 60;
    }
    if (kind === "expiry") state.time.tickValue += 30;
    if (kind === "release") {
      state = comf351HandlerEntry.handler(ctx(state, { commandNo: 351 })).state;
      expect(state.aiDialogueAccompany?.[1]).toBeUndefined();
      // Rejoining without a fresh dialogue receipt cannot reuse the old agreement.
      state.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 60;
    }
    const result = goOut405HandlerEntry.handler(ctx(state, { promptAnswer: pickOneAnswer(4) }));
    expect(result.outcome).toBe("noop");
    expect(result.state.dateSession ?? null).toBeNull();
    expect(result.state.master.location).toBe(state.master.location);
    expect(result.state.time).toEqual(state.time);
  });

  it("is registered in the live command catalog", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(405)).toBe(true);
  });

  it("offers the built ODEKAKE destinations as a pick_one prompt", () => {
    const spec = goOut405HandlerEntry.prompt!(ctx(stateAtHome()));
    expect(spec?.kind).toBe("pick_one");
    expect(spec?.options.map((o) => o.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("blocks outside base/home maps and while already on a date map", () => {
    const away = stateAtHome();
    away.master.location = "迷いの竹林";
    expect(goOut405HandlerEntry.execCheck!(ctx(away)).ok).toBe(false);

    const dating = stateAtHome();
    dating.master.state.CFLAG[CFLAG_ID.约会中] = ODEKAKE_MAP_ID_VILLAGE;
    expect(goOut405HandlerEntry.execCheck!(ctx(dating)).ok).toBe(false);
  });

  it("blocks a coherent stealth session but ignores and repairs an orphan global stealth bit", () => {
    const active = stateAtHome();
    active.flagStore[FLAG_ID.潜伏] = 1;
    active.charas[1]!.state.CFLAG[CFLAG_ID.潜伏状態] = 1;
    expect(goOut405HandlerEntry.execCheck!(ctx(active))).toMatchObject({
      ok: false,
      reason: { message: "潜伏中です。" },
    });

    const orphan = stateAtHome();
    orphan.flagStore[FLAG_ID.潜伏] = 1;
    expect(goOut405HandlerEntry.execCheck!(ctx(orphan)).ok).toBe(true);

    const result = goOut405HandlerEntry.handler(
      ctx(orphan, { promptAnswer: pickOneAnswer(ODEKAKE_MAP_ID_VILLAGE) }),
    );
    expect(result.outcome).toBe("ok");
    expect(result.state.master.location).toBe("人間之里:中央広場");
    expect((result.state.flagStore[FLAG_ID.潜伏] ?? 0) & 1).toBe(0);
  });

  it("requires a destination answer before settling", () => {
    const res = goOut405HandlerEntry.handler(ctx(stateAtHome()));
    expect(res.outcome).toBe("noop");
    expect(res.state.master.state.CFLAG[CFLAG_ID.约会中] ?? 0).toBe(0);
  });

  it("enters the selected date map with a focused character who is actually 同行", () => {
    const state = stateAtHome();
    // `CAN_DATE` + `外出先から誘えるか` (DATE_CMN.ERB:208-230 /
    // 外出先から帰宅.ERB:183-199): inside the activity window, 気力 to go out,
    // and 思慕/恋慕/愛欲 before the partner will agree.
    state.charas[1]!.state.TALENT[TALENT_ID.思慕] = 1;
    state.charas[1]!.state.BASE[BASE_ID.気力] = 2000;
    state.charas[1]!.state.CFLAG[CFLAG_ID.来訪時間] = 480;
    state.charas[1]!.state.CFLAG[CFLAG_ID.帰宅時間] = 1080;
    state.time.tickValue = 600;
    state.master.state.CFLAG[CFLAG_ID.同行] = 60;
    state.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 60;
    state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 10000;
    state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 1000;
    // 迷途竹林's entry is an upstream DATE_PARTY location. The village map
    // entry is not: its meal command becomes available only after moving to
    // 商家町, so it is not a valid one-step reachability fixture for COM610.
    const dest = ODEKAKE_DESTINATIONS.find((item) => item.mapId === 4)!;
    const travelMinutes = dateTravelMinutes(0, dest.mapId)!;
    expect(travelMinutes).toBeGreaterThan(0);

    const res = goOut405HandlerEntry.handler(
      ctx(state, { promptAnswer: pickOneAnswer(dest.mapId) }),
    );

    expect(res.outcome).toBe("ok");
    // Upstream `SET_DATE` charges 所要時間; with the road retired the party is
    // already at the destination in the same pass.
    expect(res.state.time.tickValue).toBe(state.time.tickValue + 5 + travelMinutes);
    expect(res.state.master.location).toBe(dest.representativeLocation);
    expect(res.state.charas[1]!.location).toBe(dest.representativeLocation);
    expect(res.state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(dest.mapId);
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.约会中]).toBe(dest.mapId);
    expect(res.state.flagStore[FLAG_ID.デート相手]).toBe(1);
    expect(res.state.dateSession?.partner).toBe(1);
    expect(res.state.dateSession?.phase).toBe("active");
    expect(getTflag(res.state, TFLAG_ID.约会道中)).toBe(0);

    // The ported 610 handler used to be live-unreachable because no path set
    // CFLAG:约会中. O1 should open that gate — and with the road retired it
    // opens on arrival, without a second "wait out the road" command.
    expect(
      dateMeal610HandlerEntry.execCheck!(
        ctx(res.state, { commandNo: 610, target: 1 }),
      ).ok,
    ).toBe(true);
  });

  it("charges the mermaid's 50% regional travel burden until the pool motor is installed", () => {
    const s = stateAtHome();
    const partner = s.charas[1]!;
    partner.charaNum = 93;
    s.charas = { 93: partner };
    partner.state.TALENT[TALENT_ID.思慕] = 1;
    partner.state.BASE[BASE_ID.気力] = 2000;
    partner.state.CFLAG[CFLAG_ID.来訪時間] = 480;
    partner.state.CFLAG[CFLAG_ID.帰宅時間] = 1080;
    partner.state.CFLAG[CFLAG_ID.同行] = 60;
    partner.state.CFLAG[CFLAG_ID.好感度] = 10000;
    partner.state.CFLAG[CFLAG_ID.信頼度] = 1000;
    s.time.tickValue = 600;
    s.master.state.CFLAG[CFLAG_ID.同行] = 60;
    s.items = { 38: 1 };
    const run = () => goOut405HandlerEntry.handler(ctx(s, { promptAnswer: pickOneAnswer(4) }));
    const burdened = run();
    expect(burdened.outcome).toBe("ok");
    expect(burdened.state.time.tickValue).toBe(665);
    s.flagStore[FLAG_ID.泳池] = 1;
    expect(run().state.time.tickValue).toBe(645);
  });

  it("charges a solo trip to the moon using the original route time and caps it once the robe is owned", () => {
    const s = stateAtHome();
    const dest = ODEKAKE_DESTINATIONS.find(item => item.mapId === 10)!;
    const run = () => goOut405HandlerEntry.handler(ctx(s, { promptAnswer: pickOneAnswer(dest.mapId) }));
    const longJourney = run();
    expect(longJourney.outcome).toBe("ok");
    expect(longJourney.state.time.tickValue).toBe(s.time.tickValue + 125);
    s.items = { 405: 1 };
    const shortJourney = run();
    expect(shortJourney.state.time.tickValue).toBe(s.time.tickValue + 45);
    expect(shortJourney.state.items?.[405]).toBe(1);
    expect(dateTravelMinutes(10, 0, s)).toBe(40);
    expect(dateTravelMinutes(0, 2, s)).toBe(20);
  });

  it("raincoat halves only the extra weather and wind portion of actual regional travel", () => {
    const s = stateAtHome();
    const weather = ensureWeatherState(s);
    weather.gensokyoWeatherSystem[0] = WEATHER_ID.雨;
    weather.gensokyoWindVeSystem[0] = WIND_ID.强风;
    expect(dateTravelMinutes(0, 2, s)).toBe(48);
    s.items = { 994: 1 };
    expect(dateTravelMinutes(0, 2, s)).toBe(34);
    expect(s.items[994]).toBe(1);
    weather.gensokyoWeatherSystem[0] = WEATHER_ID.晴;
    weather.gensokyoWindVeSystem[0] = WIND_ID.无风;
    expect(dateTravelMinutes(0, 2, s)).toBe(20);
  });

  it("refuses a date partner the upstream CAN_DATE gates would reject", () => {
    const base = () => {
      const s = stateAtHome();
      s.charas[1]!.state.TALENT[TALENT_ID.思慕] = 1;
      s.charas[1]!.state.BASE[BASE_ID.気力] = 2000;
      s.charas[1]!.state.CFLAG[CFLAG_ID.来訪時間] = 480;
      s.charas[1]!.state.CFLAG[CFLAG_ID.帰宅時間] = 1080;
      s.time.tickValue = 600;
      s.master.state.CFLAG[CFLAG_ID.同行] = 60;
      s.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 60;
      return s;
    };
    const dest = ODEKAKE_DESTINATIONS.find((item) => item.mapId === 4)!;
    const run = (s: ReturnType<typeof stateAtHome>) =>
      goOut405HandlerEntry.handler(ctx(s, { promptAnswer: pickOneAnswer(dest.mapId) }));

    // 気力 < 500 (外出先から帰宅.ERB:193).
    const tired = base();
    tired.charas[1]!.state.BASE[BASE_ID.気力] = 400;
    const tiredResult = run(tired);
    expect(tiredResult.outcome).toBe("noop");
    expect(tiredResult.state.dateSession ?? null).toBeNull();

    // Outside the [来訪時間, 帰宅時間) window (COMMON.ERB:880).
    const asleepWindow = base();
    asleepWindow.charas[1]!.state.CFLAG[CFLAG_ID.来訪時間] = 600;
    asleepWindow.charas[1]!.state.CFLAG[CFLAG_ID.帰宅時間] = 700;
    expect(run(asleepWindow).outcome).toBe("noop");

    // No 思慕/恋慕/愛欲 (DATE_CMN.ERB:228).
    const stranger = base();
    stranger.charas[1]!.state.TALENT[TALENT_ID.思慕] = 0;
    expect(run(stranger).outcome).toBe("noop");

    // Still has work in the next three hours (外出先から帰宅.ERB:196).
    const working = base();
    working.charas[1]!.state.BASE[BASE_ID.仕事量] = 100;
    working.charas[1]!.state.TCVAR[TCVAR_ID.工作開始] = working.time.tickValue + 60;
    expect(run(working).outcome).toBe("noop");
  });

  it("does not pull a merely focused non-同行 character onto the outing map", () => {
    const state = stateAtHome();
    const originalNpcLocation = state.charas[1]!.location;

    const res = goOut405HandlerEntry.handler(
      ctx(state, { promptAnswer: pickOneAnswer(ODEKAKE_MAP_ID_VILLAGE) }),
    );

    expect(res.outcome).toBe("ok");
    expect(res.state.master.state.CFLAG[CFLAG_ID.约会中] ?? 0).toBe(0);
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.约会中] ?? 0).toBe(0);
    expect(res.state.charas[1]!.location).toBe(originalNpcLocation);
    expect(res.state.flagStore[FLAG_ID.デート相手]).toBe(0);
    expect(res.state.outing?.mapId).toBe(2);
  });
});
