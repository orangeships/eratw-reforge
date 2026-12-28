import { describe, expect, it } from "vitest";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { ABL_ID, BASE_ID, CFLAG_ID, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import {
  activateRememberedMobGirl,
  canSearchMobGirls,
  ensureRinnosuke,
  ensureStoneContestClerk,
  materializeMobGirl,
  previewMobGirl,
  prepareMobGirlDayEnd,
  rememberedMobGirls,
  resolveMobGirlMemory,
} from "../../../runtime/world/dynamic-characters.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function stateAt(location = "人間之里:中央広場", minute = 600): GameState {
  return {
    time: { tickValue: minute, dayIndex: 0, hourOfDay: Math.floor(minute / 60) },
    master: { charaNum: 0, location, state: emptyCharaSlotState() },
    charas: {}, dynamicCharacters: {}, nextDynamicCharaNum: 10_000,
    flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("unified generated characters", () => {
  it("previews deterministically and creates an ordinary CharaSlot", () => {
    const state = stateAt();
    expect(previewMobGirl(state, 2)).toEqual(previewMobGirl(state, 2));
    const slot = materializeMobGirl(state, 2);
    expect(slot.charaNum).toBe(10_000);
    expect(slot.location).toBe(state.master.location);
    expect(slot.state.TALENT[TALENT_ID.路人]).toBe(1);
    expect(slot.state.BASE[0]).toBeGreaterThan(0);
    expect(state.dynamicCharacters?.[slot.charaNum]).toMatchObject({
      origin: "generated", lifecycle: "transient", active: true, encounterRegion: "人間之里",
    });
  });

  it("uses the upstream time/region gate and blocks while an individual is active", () => {
    const state = stateAt();
    expect(canSearchMobGirls(state)).toBe(true);
    state.time.tickValue = 500;
    expect(canSearchMobGirls(state)).toBe(false);
    state.time.tickValue = 600;
    materializeMobGirl(state, 0);
    expect(canSearchMobGirls(state)).toBe(false);
  });

  it("consumes DAILY_EV34 with a deterministic 1/2 race override and full combat/heat modifiers", () => {
    const state = stateAt();
    state.master.state.ABL[ABL_ID.战斗能力] = 8;
    state.mobRaceBuff = { race: "白狼天狗", days: 3 };
    const generated = Array.from({ length: 40 }, (_, index) => previewMobGirl(state, index))
      .find((candidate) => candidate.meta.raceBuffBattleBonus !== undefined);
    expect(generated).toBeDefined();
    expect(generated!.meta.species).toBe("白狼天狗");
    expect(generated!.meta.raceBuffBattleBonus).toBeGreaterThan(0);
    expect(generated!.meta.raceBuffHandicapMultiplier).toBe(1.1);
    expect(generated!.slot.state.TCVAR[TCVAR_ID.発情]).toBe(1);
    expect(generated!.slot.state.CFLAG[CFLAG_ID.溜まってる度]).toBeGreaterThanOrEqual(200);
  });

  it("promotes the same slot at day-end and recalls it with all state intact", () => {
    const state = stateAt();
    const slot = materializeMobGirl(state, 0);
    slot.state.CFLAG[CFLAG_ID.好感度] = 4321;
    prepareMobGirlDayEnd(state);
    expect(state.mobGirlMemorySession?.charaNum).toBe(slot.charaNum);
    expect(resolveMobGirlMemory(state, true)).toContain("记得很清楚");
    expect(state.charas[slot.charaNum]?.state.CFLAG[CFLAG_ID.好感度]).toBe(4321);
    expect(state.charas[slot.charaNum]?.state.TALENT[TALENT_ID.路人]).toBe(2);
    expect(rememberedMobGirls(state)).toHaveLength(1);
    expect(activateRememberedMobGirl(state, slot.charaNum)?.state.CFLAG[CFLAG_ID.好感度]).toBe(4321);
  });

  it("forgets a transient slot instead of leaving an orphan", () => {
    const state = stateAt();
    const slot = materializeMobGirl(state, 0);
    prepareMobGirlDayEnd(state);
    expect(resolveMobGirlMemory(state, false)).toContain("忘得一干二净");
    expect(state.charas[slot.charaNum]).toBeUndefined();
    expect(state.dynamicCharacters?.[slot.charaNum]).toBeUndefined();
  });

  it("replaces only the explicitly selected remembered slot", () => {
    const state = stateAt();
    const first = materializeMobGirl(state, 0);
    prepareMobGirlDayEnd(state);
    resolveMobGirlMemory(state, true, 4);
    const replacement = materializeMobGirl(state, 1);
    prepareMobGirlDayEnd(state);
    resolveMobGirlMemory(state, true, 4);
    expect(state.charas[first.charaNum]).toBeUndefined();
    expect(state.dynamicCharacters?.[replacement.charaNum]?.rememberedSlot).toBe(4);
  });

  it("keeps the authored contest clerk resident across day-end archival", () => {
    const state = stateAt("彼岸:賽の河原");
    const clerk = ensureStoneContestClerk(state);

    prepareMobGirlDayEnd(state);

    expect(state.mobGirlMemorySession).toBeUndefined();
    expect(state.charas[clerk.charaNum]).toBe(clerk);
    expect(state.dynamicCharacters?.[clerk.charaNum]).toMatchObject({
      origin: "authored",
      lifecycle: "resident",
      active: true,
      adult: true,
      role: "stone-contest-clerk",
    });
    expect(clerk.location).toBe("彼岸:賽の河原");
  });

  it("models Rinnosuke as one stable Kourindou resident without blocking mob searches", () => {
    const state = stateAt("人間之里:中央広場");
    const rinnosuke = ensureRinnosuke(state);
    const sameResident = ensureRinnosuke(state);

    expect(sameResident).toBe(rinnosuke);
    expect(rinnosuke.callName).toBe("霖之助");
    expect(rinnosuke.location).toBe("魔法之森:香霖堂");
    expect(rinnosuke.homeLocation).toBe("魔法之森:香霖堂");
    expect(rinnosuke.state.TALENT[TALENT_ID.性別]).toBe(2);
    expect(rinnosuke.state.BASE[0]).toBe(1_500);
    expect(rinnosuke.state.BASE[1]).toBe(1_700);
    expect(rinnosuke.state.BASE[BASE_ID.酒気]).toBe(0);
    expect(rinnosuke.state.MAXBASE[BASE_ID.酒気]).toBe(1_000);
    expect(state.dynamicCharacters?.[rinnosuke.charaNum]).toMatchObject({
      origin: "authored",
      lifecycle: "resident",
      active: true,
      adult: true,
      role: "kourindou-shopkeeper",
      species: "半人半妖",
    });
    expect(canSearchMobGirls(state)).toBe(true);

    prepareMobGirlDayEnd(state);
    expect(state.charas[rinnosuke.charaNum]).toBe(rinnosuke);
    expect(state.mobGirlMemorySession).toBeUndefined();
  });

  it("repairs the legacy zero alcohol ceiling and clears stale drunkenness", () => {
    const state = stateAt("魔法之森:香霖堂");
    const rinnosuke = ensureRinnosuke(state);
    rinnosuke.state.BASE[BASE_ID.酒気] = 240;
    rinnosuke.state.MAXBASE[BASE_ID.酒気] = 0;
    rinnosuke.state.TCVAR[TCVAR_ID.泥酔] = 1;

    const repaired = ensureRinnosuke(state);

    expect(repaired).toBe(rinnosuke);
    expect(repaired.state.BASE[BASE_ID.酒気]).toBe(0);
    expect(repaired.state.MAXBASE[BASE_ID.酒気]).toBe(1_000);
    expect(repaired.state.TCVAR[TCVAR_ID.泥酔]).toBe(0);
  });
});
