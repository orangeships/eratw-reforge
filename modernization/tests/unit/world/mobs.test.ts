import { describe, expect, it } from "vitest";
import {
  accrueMobDirt,
  hasMobAt,
  mobAnimalName,
  mobDirtRate,
  mobInterruptionMessage,
  mobInterruptsHMode,
  mobMessage,
  maybeOfferMobMeal,
  resolveMobMeal,
} from "../../../runtime/world/mobs.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { getTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import { getYogore, setYogore } from "../../../runtime/state/yogore.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function stateAt(location: string, tickValue: number): GameState {
  return {
    time: { tickValue, dayIndex: Math.floor(tickValue / 1440), hourOfDay: Math.floor((tickValue % 1440) / 60), date: 1, season: 1 },
    master: { charaNum: 0, location, homeLocation: location, state: emptyCharaSlotState() },
    charas: {}, flagStore: {}, money: 0, yogore: {}, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

const zeroRng = { int: () => 0 };

describe("MOB_PLACE / ANIMALNAME", () => {
  it("derives the four upstream maps' occupied rooms from the current time zone", () => {
    expect(hasMobAt("紅魔館:庭", 360)).toBe(true); // zone 2
    expect(hasMobAt("紅魔館:厨房", 360)).toBe(false);
    expect(hasMobAt("紅魔館:厨房", 720)).toBe(true); // zone 3
    expect(hasMobAt("永遠亭:後院", 0)).toBe(true); // every zone
    expect(hasMobAt("地灵殿:後院", 0)).toBe(true); // every zone
    expect(hasMobAt("月之世界:桃林", 360)).toBe(true);
    expect(hasMobAt("月之世界:桃林", 720)).toBe(false);
    expect(hasMobAt("绵月亭:綿月亭・門", 0)).toBe(true); // CASEELSE
  });

  it("rotates the 25 animal names by minute and keeps the hidden case replaced by 孔雀", () => {
    expect(mobAnimalName(19)).toBe("孔雀");
    expect(mobAnimalName(44)).toBe("孔雀");
    expect(mobAnimalName(20)).toBe("鸵鸟");
  });
});

describe("MOB_MESSAGE / MOB_YOGORE", () => {
  it("uses the location-specific animal prose and pauses it during time stop", () => {
    const state = stateAt("地灵殿:後院", 720);
    expect(mobMessage(state, zeroRng)).toBe("鸵鸟在洗澡");
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(mobMessage(state, zeroRng)).toBe("鸵鸟停下了动作");
  });

  it("adds or removes dirt only for active MOB rooms and respects their sleep window", () => {
    const rabbits = stateAt("永遠亭:後院", 720);
    setYogore(rabbits, rabbits.master.location, 10);
    accrueMobDirt(rabbits, 710, 720);
    expect(getYogore(rabbits, rabbits.master.location)).toBe(20);

    const petsAtNight = stateAt("地灵殿:後院", 1200);
    expect(mobDirtRate(petsAtNight.master.location, petsAtNight.time.tickValue)).toBe(0);

    const goblins = stateAt("紅魔館:庭", 360);
    setYogore(goblins, goblins.master.location, 40);
    accrueMobDirt(goblins, 350, 360);
    expect(getYogore(goblins, goblins.master.location)).toBe(10);
  });
});

describe("MOB_TURNENDEVENT", () => {
  it("flags public H activity for interruption, except while time is stopped", () => {
    const state = stateAt("紅魔館:庭", 360);
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(mobInterruptsHMode(state)).toBe(true);
    expect(mobInterruptionMessage(state)).toContain("哥布林");
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(mobInterruptsHMode(state)).toBe(false);
  });
});

describe("@MAKANAI", () => {
  it("opens once per day in the occupied afternoon kitchen and snapshots eaters", () => {
    const state = stateAt("紅魔館:厨房", 720);
    state.charas[1] = { charaNum: 1, location: "紅魔館:厨房", state: emptyCharaSlotState() };
    const rolls = [0, 4];
    expect(maybeOfferMobMeal(state, { int: () => rolls.shift() ?? 0 })).toBe(true);
    expect(state.mobMealSession).toEqual(expect.objectContaining({
      kind: "mob-meal",
      participants: [0, 1],
      qualityRoll: 4,
    }));
    expect(getTflag(state, TFLAG_ID.まかない)).toBe(1);
    state.mobMealSession = null;
    expect(maybeOfferMobMeal(state, zeroRng)).toBe(false);
  });

  it("accepting restores everyone, raises light-meal fullness, and advances 15 minutes", () => {
    const state = stateAt("紅魔館:厨房", 720);
    state.charas[1] = { charaNum: 1, location: "紅魔館:厨房", state: emptyCharaSlotState() };
    for (const slot of [state.master, state.charas[1]!]) {
      slot.state.BASE[BASE_ID.体力] = 100;
      slot.state.MAXBASE[BASE_ID.体力] = 1000;
      slot.state.BASE[BASE_ID.気力] = 100;
      slot.state.MAXBASE[BASE_ID.気力] = 1000;
    }
    state.mobMealSession = {
      kind: "mob-meal", offeredAtTick: 720, location: "紅魔館:厨房", participants: [0, 1], qualityRoll: 4,
    };

    const events = resolveMobMeal(state, true, () => 7);
    expect(state.time.tickValue).toBe(735);
    expect(state.master.state.BASE[BASE_ID.体力]).toBe(400);
    expect(state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(600);
    expect(state.master.state.TCVAR[TCVAR_ID.空腹時刻]).toBe(900);
    expect(state.mobMealSession).toBeNull();
    expect(events.some((event) => event.kind === "NARRATION" && event.text === "这个真好吃！")).toBe(true);
  });

  it("refusing clears the prompt without consuming time", () => {
    const state = stateAt("紅魔館:厨房", 720);
    state.mobMealSession = {
      kind: "mob-meal", offeredAtTick: 720, location: "紅魔館:厨房", participants: [0], qualityRoll: 0,
    };
    expect(resolveMobMeal(state, false, () => 7)[0]).toEqual(expect.objectContaining({ text: "你断然拒绝了。" }));
    expect(state.time.tickValue).toBe(720);
  });
});
