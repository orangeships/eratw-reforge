import { describe, expect, it } from "vitest";
import type { GameState } from "../../../runtime/state/game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID, FLAG_ID } from "../../../runtime/state/settlement.js";
import { ensureWeatherState } from "../../../runtime/state/weather-state.js";
import { WEATHER_ID } from "../../../runtime/weather/constants.js";
import { applyWeatherExposure } from "../../../runtime/weather/effects.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function stateAt(masterLocation = "神社:境内", npcLocation = "神社:境内"): GameState {
  return {
    time: { tickValue: 900, dayIndex: 0, hourOfDay: 15, date: 1, season: 1 },
    master: { charaNum: 0, location: masterLocation, state: emptyCharaSlotState() },
    charas: {
      2: { charaNum: 2, location: npcLocation, state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("weather exposure settlement", () => {
  it("applies outdoor rain damage per elapsed minute without setting 衰弱", () => {
    const state = stateAt();
    const npc = state.charas[2]!;
    npc.state.BASE[BASE_ID.体力] = 100;
    npc.state.MAXBASE[BASE_ID.体力] = 1000;
    ensureWeatherState(state).gensokyoWeatherSystem[0] = WEATHER_ID.雨;
    applyWeatherExposure(state, npc, 20);
    expect(npc.state.BASE[BASE_ID.体力]).toBe(60);
    expect(npc.state.CFLAG[CFLAG_ID.衰弱] ?? 0).toBe(0);
  });

  it("does not settle remote NPC weather unless that NPC is the date partner", () => {
    const state = stateAt("神社:境内", "永遠亭:庭");
    const npc = state.charas[2]!;
    npc.state.BASE[BASE_ID.体力] = 100;
    npc.state.MAXBASE[BASE_ID.体力] = 1000;
    ensureWeatherState(state).gensokyoWeatherSystem[0] = WEATHER_ID.雨;
    applyWeatherExposure(state, npc, 20);
    expect(npc.state.BASE[BASE_ID.体力]).toBe(100);

    state.flagStore[FLAG_ID.デート相手] = 2;
    applyWeatherExposure(state, npc, 20);
    expect(npc.state.BASE[BASE_ID.体力]).toBe(60);
  });

  it("honors the partner-led intimate-mode low-stamina guard", () => {
    const state = stateAt();
    const npc = state.charas[2]!;
    npc.state.BASE[BASE_ID.体力] = 500;
    npc.state.MAXBASE[BASE_ID.体力] = 1000;
    npc.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    ensureWeatherState(state).gensokyoWeatherSystem[0] = WEATHER_ID.雨;
    applyWeatherExposure(state, npc, 20);
    expect(npc.state.BASE[BASE_ID.体力]).toBe(500);
  });
});
