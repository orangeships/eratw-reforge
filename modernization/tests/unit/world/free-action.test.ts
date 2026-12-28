import { describe, expect, it } from "vitest";
import type { Rng } from "../../../runtime/command/types.js";
import type { GameState } from "../../../runtime/state/game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/index.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../runtime/state/settlement.js";
import { getYogore, setYogore } from "../../../runtime/state/yogore.js";
import { ensureWeatherState } from "../../../runtime/state/weather-state.js";
import { WEATHER_ID, WIND_ID } from "../../../runtime/weather/constants.js";
import { weatherDamage } from "../../../runtime/weather/effects.js";
import { resolvePitfallArrival, snowObjectDescription } from "../../../runtime/world/free-activity-events.js";
import {
  advanceFreeAction,
  canChainFreeActionType,
  canContinueFreeAction,
  canRunFreeAction,
  canStartFreeActionType,
  interruptFreeAction,
  maybeStartFreeAction,
} from "../../../runtime/world/free-action.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function rngWithInts(ints: number[]): Rng {
  let i = 0;
  return {
    next: () => 0.5,
    int: () => ints[i++] ?? 0,
    pick: <T>(a: readonly T[]) => a[0]!,
  };
}

function stateAt(location: string): GameState {
  const master = emptyCharaSlotState();
  const npc = emptyCharaSlotState();
  return {
    time: { tickValue: 900, dayIndex: 0, hourOfDay: 15, date: 1, season: 1 },
    master: { charaNum: 0, location, state: master },
    charas: {
      2: {
        charaNum: 2,
        callName: "留琴",
        location,
        homeLocation: "神社:小的倉庫",
        state: npc,
      },
    },
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("NPC FREE_ACT portable content", () => {
  it("starts an experiment only in a pharmacy or the experimenter's room, with a same-room helper exception", () => {
    const state = stateAt("神社:居間");
    const slot = state.charas[2]!;
    slot.state.BASE[BASE_ID.気力] = 501;
    slot.state.TALENT[TALENT_ID.調合Lv] = 1;
    slot.state.CFLAG[CFLAG_ID.神社在住] = 1;
    expect(canStartFreeActionType(state, slot, 11)).toBe(false);
    expect(canChainFreeActionType(state, slot, 11)).toBe(true);
    slot.location = slot.homeLocation!;
    expect(canStartFreeActionType(state, slot, 11)).toBe(true);
    slot.state.BASE[BASE_ID.気力] = 500;
    expect(canStartFreeActionType(state, slot, 11)).toBe(false);
    expect(canChainFreeActionType(state, slot, 11)).toBe(false);
  });

  it("keeps the preacher and listeners free for scheduled work until it ends", () => {
    const state = stateAt("神社:境内");
    const listener = state.charas[2]!;
    const eiki = state.charas[30] = { charaNum: 30, location: listener.location, state: emptyCharaSlotState() };
    const { BASE, TCVAR } = eiki.state;
    BASE[BASE_ID.仕事量] = 100;
    TCVAR[TCVAR_ID.工作開始] = 840;
    TCVAR[TCVAR_ID.工作結束] = 900;
    expect(canStartFreeActionType(state, eiki, 15)).toBe(false);
    state.time.tickValue++;
    expect(canStartFreeActionType(state, eiki, 15)).toBe(true);
    state.freeActions = { 30: { type: 15, remainingMinutes: 40 } };
    state.freeActionMeta = { sermon: { preacher: 30, location: eiki.location } };
    state.workRuntime = { dayIndex: state.time.dayIndex, entries: [{
      entryKey: "evening", charaNum: 2, jobType: 44, startMin: 1080, endMin: 1260,
      workRoomId: 8, location: "神社:厨房", workload: 1800, wage: 0, noHelp: 0, giftId: 0, status: "ready",
    }] };
    expect(canChainFreeActionType(state, listener, 15)).toBe(false);
    state.workRuntime.entries[0]!.status = "completed";
    expect(canChainFreeActionType(state, listener, 15)).toBe(true);
    eiki.location = "神社:居間";
    expect(canContinueFreeAction(state, eiki, state.freeActions[30]!)).toBe(false);
    expect(canChainFreeActionType(state, listener, 15)).toBe(false);
  });

  it("lets only Eiki originate FREE_ACT_15 and applies the authored follower exclusions", () => {
    const state = stateAt("神社:境内");
    const ordinary = state.charas[2]!;
    expect(canStartFreeActionType(state, ordinary, 15)).toBe(false);

    const eikiState = emptyCharaSlotState();
    const eiki = { charaNum: 30, callName: "映姫", location: ordinary.location, state: eikiState };
    state.charas[30] = eiki;
    expect(canStartFreeActionType(state, eiki, 15)).toBe(true);
    const started = maybeStartFreeAction(state, eiki, 20, rngWithInts(Array(80).fill(0)));
    expect(started?.action.type).toBe(15);
    state.freeActions = { 30: started!.action };
    expect(state.freeActionMeta?.sermon).toEqual({ preacher: 30, location: "神社:境内" });
    expect(canStartFreeActionType(state, ordinary, 15)).toBe(true);

    ordinary.state.TALENT[TALENT_ID.追加種族] = 4;
    expect(canStartFreeActionType(state, ordinary, 15)).toBe(false);
    ordinary.state.TALENT[TALENT_ID.追加種族] = 0;
    ordinary.state.TALENT[TALENT_ID.神霊] = 1;
    expect(canStartFreeActionType(state, ordinary, 15)).toBe(false);
  });

  it("restricts FREE_ACT_16 pitfall creation to the six authored pranksters and admits one victim", () => {
    const state = stateAt("神社:境内");
    const victim = state.charas[2]!;
    expect(canStartFreeActionType(state, victim, 16)).toBe(false);

    const prankster = {
      charaNum: 5,
      callName: "桑妮",
      location: "神社:境内",
      state: emptyCharaSlotState(),
    };
    state.charas[5] = prankster;
    expect(canStartFreeActionType(state, prankster, 16)).toBe(true);
    const trap = maybeStartFreeAction(state, prankster, 20, rngWithInts(Array(80).fill(0)));
    expect(trap?.action.type).toBe(16);
    state.freeActions = { 5: trap!.action };
    expect(state.freeActionMeta?.pitfall).toMatchObject({
      dayIndex: 0,
      initiator: 5,
      location: "神社:境内",
      records: { 5: 2 },
    });

    victim.state.ABL[ABL_ID.战斗能力] = 2;
    expect(canStartFreeActionType(state, victim, 16)).toBe(true);
    const fallen = maybeStartFreeAction(state, victim, 20, rngWithInts(Array(80).fill(0)));
    expect(fallen?.action).toEqual({ type: 16, remainingMinutes: 1 });
    expect(state.freeActionMeta?.pitfall?.victim).toBe(2);
    expect(state.freeActions[5]!.remainingMinutes).toBe(1);
  });

  it("settles the player's pitfall arrival once and preserves the upstream time cost", () => {
    const state = stateAt("神社:境内");
    state.master.state.BASE[BASE_ID.体力] = 2000;
    state.freeActionMeta = {
      pitfall: { dayIndex: state.time.dayIndex, initiator: 5, location: "神社:境内", records: { 5: 2 } },
    };
    const rng = rngWithInts([0, 0]);
    const fallen = resolvePitfallArrival(state, "神社:境内", rng);
    expect(fallen.outcome).toBe("fallen");
    expect(state.master.state.BASE[BASE_ID.体力]).toBe(1950);
    expect(state.time.tickValue).toBe(903);
    expect(state.freeActionMeta?.pitfall?.masterFell).toBe(true);
    expect(state.freeActionMeta?.pitfall?.fallenAtTick).toBe(903);

    expect(resolvePitfallArrival(state, "神社:境内", rng).outcome).toBe("none");
  });

  it("lets high combat ability avoid the pitfall without paying the fall penalty", () => {
    const state = stateAt("神社:境内");
    state.master.state.ABL[ABL_ID.战斗能力] = 10;
    state.freeActionMeta = {
      pitfall: { dayIndex: state.time.dayIndex, initiator: 5, location: "神社:境内", records: { 5: 2 } },
    };
    const avoided = resolvePitfallArrival(state, "神社:境内", rngWithInts([99]));
    expect(avoided.outcome).toBe("avoided");
    expect(state.time.tickValue).toBe(900);
    expect(state.master.state.BASE[BASE_ID.体力]).toBeUndefined();
    expect(state.freeActionMeta?.pitfall?.avoidedAtTick).toBe(900);
  });

  it("ports winter snow creation and its room-scoped snow consumption", () => {
    const state = stateAt("神社:境内");
    const slot = state.charas[2]!;
    state.time.season = 4;
    slot.state.BASE[BASE_ID.気力] = 600;
    setYogore(state, slot.location, 1000);
    expect(canStartFreeActionType(state, slot, 17)).toBe(true);
    const started = maybeStartFreeAction(state, slot, 20, rngWithInts(Array(80).fill(0)));
    expect(started?.action.type).toBe(17);
    expect(state.freeActionMeta?.snow?.objects[slot.location]?.creator).toBe(2);
    expect(canStartFreeActionType(state, slot, 17)).toBe(false);

    advanceFreeAction(state, slot, started!.action, 10);
    expect(getYogore(state, slot.location)).toBe(900);
  });

  it("keeps FA17 special names indexed by CHARA % 1000 and prefixes dynamic makers", () => {
    const creator = emptyCharaSlotState();
    expect(snowObjectDescription({ charaNum: 127, state: creator, location: "神社:境内" }, 1127).name)
      .toBe("可爱的超多段雪人");

    creator.TALENT[TALENT_ID.人类] = 4; // 月人
    expect(snowObjectDescription({ charaNum: 222, state: creator, location: "神社:境内" }, 222).name)
      .toBe("雪兔");
  });

  it("keeps FREE_ACT_19 nesting exclusive to NESTING characters in their home", () => {
    const state = stateAt("神社:小的倉庫");
    const slot = state.charas[2]!;
    state.time.tickValue = 300;
    slot.state.TCVAR[TCVAR_ID.空腹時刻] = 1000;
    expect(canStartFreeActionType(state, slot, 19)).toBe(false);
    slot.state.TALENT[TALENT_ID.NESTING] = 1;
    expect(canStartFreeActionType(state, slot, 19)).toBe(true);
    const started = maybeStartFreeAction(state, slot, 20, rngWithInts(Array(80).fill(0)));
    expect(started?.action.type).toBe(19);

    slot.location = "神社:居間";
    expect(canStartFreeActionType(state, slot, 19)).toBe(false);
  });

  it("starts FREE_ACT_2 eating when hungry, then recovers stamina/will while active", () => {
    const state = stateAt("神社:小的倉庫");
    const slot = state.charas[2]!;
    slot.state.BASE[BASE_ID.体力] = 100;
    slot.state.BASE[BASE_ID.気力] = 200;
    slot.state.MAXBASE[BASE_ID.体力] = 1000;
    slot.state.MAXBASE[BASE_ID.気力] = 1000;

    const started = maybeStartFreeAction(
      state,
      slot,
      20,
      rngWithInts([0, 0, 0, 0, 0, 0, 0, 0]),
    );

    expect(started?.action).toEqual({ type: 2, remainingMinutes: 60 });
    expect(started?.text).toContain("准备吃饭");
    expect(slot.state.TCVAR[TCVAR_ID.空腹時刻]).toBe(1020);

    state.time.tickValue = 920;
    const advanced = advanceFreeAction(state, slot, started!.action, 20);

    expect(advanced.completed).toBe(false);
    expect(started!.action.remainingMinutes).toBe(40);
    expect(slot.state.TCVAR[TCVAR_ID.空腹時刻]).toBe(1040);
    expect(slot.state.BASE[BASE_ID.体力]).toBe(160);
    expect(slot.state.BASE[BASE_ID.気力]).toBe(260);
  });

  it("applies FREE_ACT_4 cleaning dirt reduction and completion EXP", () => {
    const state = stateAt("神社:霊夢私室");
    const slot = state.charas[2]!;
    setYogore(state, slot.location, 4000);

    const action = { type: 4, remainingMinutes: 20 };
    const halfway = advanceFreeAction(state, slot, action, 10);

    expect(halfway.completed).toBe(false);
    expect(getYogore(state, slot.location)).toBe(3500);
    expect(slot.state.EXP[EXP_ID.清掃経験]).toBeUndefined();

    const done = advanceFreeAction(state, slot, action, 10);

    expect(done.completed).toBe(true);
    expect(getYogore(state, slot.location)).toBe(3000);
    expect(slot.state.EXP[EXP_ID.清掃経験]).toBe(3);
  });

  it("keeps FREE_ACT_4 available in a clean private room", () => {
    const state = stateAt("神社:霊夢私室");
    const slot = state.charas[2]!;
    slot.state.BASE[BASE_ID.気力] = 501;

    expect(getYogore(state, slot.location)).toBe(0);
    expect(canStartFreeActionType(state, slot, 4)).toBe(true);
  });

  it("grants reduced cleaning EXP when a cleaning free action is interrupted", () => {
    const state = stateAt("神社:霊夢私室");
    const slot = state.charas[2]!;

    interruptFreeAction(state, slot, { type: 4, remainingMinutes: 10 });

    expect(slot.state.EXP[EXP_ID.清掃経験]).toBe(1);
  });

  it("grants modeled completion EXP for combat, study, and gathering", () => {
    const state = stateAt("神社:境内");
    const slot = state.charas[2]!;

    for (const [type, expId] of [
      [5, EXP_ID.戦闘経験],
      [6, EXP_ID.学習経験],
      [9, EXP_ID.採集経験],
    ] as const) {
      const action = { type, remainingMinutes: 5 };
      const done = advanceFreeAction(state, slot, action, 5);
      expect(done.completed).toBe(true);
      expect(slot.state.EXP[expId]).toBe(1);
    }
  });

  it("ports the ordinary FREE_ACT condition matrix", () => {
    const kitchen = stateAt("神社:厨房");
    const kitchenSlot = kitchen.charas[2]!;
    kitchenSlot.state.TALENT[TALENT_ID.妖精] = 1;
    kitchenSlot.state.ABL[44] = 1;
    expect(canStartFreeActionType(kitchen, kitchenSlot, 3)).toBe(true);
    expect(canStartFreeActionType(kitchen, kitchenSlot, 7)).toBe(true);

    const music = stateAt("神社:境内");
    const musicSlot = music.charas[2]!;
    musicSlot.state.TALENT[TALENT_ID.音楽知識] = 1;
    musicSlot.state.BASE[BASE_ID.気力] = 1000;
    musicSlot.state.MAXBASE[BASE_ID.気力] = 1000;
    expect(canStartFreeActionType(music, musicSlot, 8)).toBe(true);

    const fishing = stateAt("霧之湖");
    const fishingSlot = fishing.charas[2]!;
    fishingSlot.state.TALENT[TALENT_ID.釣りLv] = 1;
    fishingSlot.state.BASE[BASE_ID.気力] = 501;
    expect(canStartFreeActionType(fishing, fishingSlot, 10)).toBe(true);

    const alchemy = stateAt("永遠亭:配药室");
    const alchemySlot = alchemy.charas[2]!;
    alchemySlot.state.TALENT[49] = 1;
    alchemySlot.state.BASE[BASE_ID.気力] = 501;
    expect(canStartFreeActionType(alchemy, alchemySlot, 11)).toBe(true);

    const rest = stateAt("神社:居間");
    expect(canStartFreeActionType(rest, rest.charas[2]!, 12)).toBe(true);

    const drink = stateAt("人間之里:酒屋");
    drink.time.tickValue = 1260;
    drink.charas[2]!.state.TALENT[TALENT_ID.酒耐性] = 0;
    expect(canStartFreeActionType(drink, drink.charas[2]!, 13)).toBe(true);
    expect(canStartFreeActionType(drink, drink.charas[2]!, 14)).toBe(false);

    const shop = stateAt("人間之里:花屋");
    shop.time.tickValue = 900;
    shop.charas[2]!.state.BASE[BASE_ID.気力] = 501;
    expect(canStartFreeActionType(shop, shop.charas[2]!, 14)).toBe(true);

    const kotatsu = stateAt("神社:居間");
    kotatsu.time.season = 4;
    expect(canStartFreeActionType(kotatsu, kotatsu.charas[2]!, 18)).toBe(true);
  });

  it("applies cooking, music, fishing, alchemy, and drinking lifecycle effects", () => {
    const state = stateAt("神社:厨房");
    const slot = state.charas[2]!;
    slot.state.BASE[BASE_ID.体力] = 100;
    slot.state.MAXBASE[BASE_ID.体力] = 1000;
    slot.state.TALENT[TALENT_ID.音楽知識] = 2;
    slot.state.TALENT[TALENT_ID.酒耐性] = 0;
    slot.state.MAXBASE[BASE_ID.酒気] = 1000;

    const cooked = advanceFreeAction(state, slot, { type: 7, remainingMinutes: 60 }, 60);
    expect(cooked.completed).toBe(true);
    expect(slot.state.EXP[EXP_ID.料理経験]).toBe(2);
    expect(slot.state.BASE[BASE_ID.体力]).toBe(190);

    advanceFreeAction(state, slot, { type: 8, remainingMinutes: 5 }, 5);
    expect(slot.state.EXP[80]).toBe(1);
    advanceFreeAction(state, slot, { type: 10, remainingMinutes: 5 }, 5);
    expect(slot.state.EXP[EXP_ID.釣り経験]).toBe(2);
    advanceFreeAction(state, slot, { type: 11, remainingMinutes: 5 }, 5);
    expect(slot.state.EXP[85]).toBe(1);

    advanceFreeAction(state, slot, { type: 13, remainingMinutes: 10 }, 10, rngWithInts([0]));
    expect(slot.state.BASE[BASE_ID.酒気]).toBe(40);
  });

  it("allows only authored chainable actions to recruit a same-room follower", () => {
    const state = stateAt("神社:居間");
    const slot = state.charas[2]!;
    slot.state.TALENT[49] = 1;
    slot.state.BASE[BASE_ID.気力] = 501;
    expect(canChainFreeActionType(state, slot, 11)).toBe(true);
    expect(canChainFreeActionType(state, slot, 0)).toBe(false);
    expect(canChainFreeActionType(state, slot, 6)).toBe(false);
  });

  it("applies the shared upstream gate before an NPC can free-act", () => {
    const state = stateAt("神社:境内");
    const slot = state.charas[2]!;
    slot.state.CFLAG[CFLAG_ID.現在位置] = 2;
    slot.state.CFLAG[CFLAG_ID.前一次的位置] = 2;
    expect(canRunFreeAction(state, slot)).toBe(true);

    slot.location = "永遠亭:庭";
    expect(canRunFreeAction(state, slot)).toBe(false);
    slot.location = "神社:境内";
    slot.state.CFLAG[CFLAG_ID.延迟] = 1;
    expect(canRunFreeAction(state, slot)).toBe(false);
    slot.state.CFLAG[CFLAG_ID.延迟] = 0;
    slot.state.CFLAG[CFLAG_ID.陪睡中] = 1;
    expect(canRunFreeAction(state, slot)).toBe(false);
    slot.state.CFLAG[CFLAG_ID.陪睡中] = 0;
    slot.state.TCVAR[TCVAR_ID.泥酔] = 1;
    expect(canRunFreeAction(state, slot)).toBe(false);
    slot.state.TCVAR[TCVAR_ID.泥酔] = 0;
    slot.state.CFLAG[CFLAG_ID.現在位置] = 8;
    slot.state.CFLAG[CFLAG_ID.前一次的位置] = 2;
    expect(canRunFreeAction(state, slot)).toBe(false);
    slot.state.CFLAG[CFLAG_ID.前一次的位置] = 8;
    slot.state.CFLAG[CFLAG_ID.妊娠自覚状態] = 1;
    expect(canRunFreeAction(state, slot)).toBe(false);
  });

  it("shares outdoor weather damage between movement-style gates and FREE_ACT", () => {
    const state = stateAt("神社:境内");
    const slot = state.charas[2]!;
    const weather = ensureWeatherState(state);
    weather.gensokyoWeatherSystem[0] = WEATHER_ID.雨;
    expect(weatherDamage(state, slot.location, slot.charaNum)).toBe(-2);
    expect(canRunFreeAction(state, slot)).toBe(false);

    slot.state.TALENT[TALENT_ID.水棲] = 1;
    expect(weatherDamage(state, slot.location, slot.charaNum)).toBe(3);
    expect(canRunFreeAction(state, slot)).toBe(true);

    weather.gensokyoWeatherSystem[0] = WEATHER_ID.大雨;
    weather.gensokyoWindVeSystem[0] = WIND_ID.暴风;
    slot.state.TALENT[TALENT_ID.水棲] = 0;
    expect(weatherDamage(state, slot.location, slot.charaNum)).toBe(-6);

    slot.location = "神社:境内";
    slot.state.TEQUIP[201] = 1;
    expect(weatherDamage(state, slot.location, slot.charaNum)).toBe(0);
  });
});
