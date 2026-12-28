import { describe, expect, it } from "vitest";
import { comf448HandlerEntry as entry, INSECT_TRAP_MODE_ID } from "../../../../runtime/command/handlers/bug-catching.js";
import type { CommandContext } from "../../../../runtime/command/types.js";
import { liveAvailableCommands } from "../../../../runtime/intent/apply-intent.js";
import { ABL_ID, BASE_ID, CFLAG_ID, FLAG_ID, advanceTimeTicks } from "../../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { huntingSpot, HUNTING_CRITTERS, currentHuntingTrap, drawHuntingCritter, huntingRewardQuantity, huntingCritter, huntingSearch, placeHuntingTrap, progressHuntingTraps } from "../../../../runtime/state/hunting.js";
import { itemCount } from "../../../../runtime/state/items.js";
import { setTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import { ensureWeatherState } from "../../../../runtime/state/weather-state.js";
import { migrateGameState, GAME_STATE_SCHEMA_VERSION } from "../../../../runtime/state/game-state-migration.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const zeroRng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };
const highRng = { int: (max: number) => max - 1 };

function seed(location = "魔法之森:菌菇群生地") {
  const state = buildEmptyGameState();
  state.time = { tickValue: 600, dayIndex: 0, hourOfDay: 10, season: 1, date: 1 };
  state.master.location = location;
  state.master.state.BASE[BASE_ID.体力] = 2000;
  state.master.state.BASE[BASE_ID.気力] = 2000;
  state.master.state.BASE[BASE_ID.TSP] = 900;
  state.master.state.ABL[ABL_ID.教養] = 5;
  state.master.state.ABL[ABL_ID.战斗能力] = 3;
  state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 999;
  state.items = { 132: 2, 133: 2, 134: 2 };
  const weather = ensureWeatherState(state);
  weather.gensokyoWeatherSystem.fill(1);
  weather.gensokyoWindVeSystem.fill(0);
  return state;
}

function context(state = seed(), choices: (string | number)[] = [], target = 0): CommandContext {
  return { state, target, actor: 0, commandNo: 448, now: () => 0, rng: zeroRng, promptAnswer: { kind: "pick_sequence", values: choices } };
}

describe("COM448 hunting traps", () => {
  it("loads the authored animal table and recognizes all six original hunting areas", () => {
    expect(HUNTING_CRITTERS).toHaveLength(37);
    expect(["神社:鎮守之森", "迷途竹林:斜角的竹林", "魔法之森:菌菇群生地", "妖怪之山・山麓:山道・通往沼澤之道", "妖怪之山・山顶:頂上", "幻想風穴"].map(huntingSpot)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(huntingSpot("神社:夢幻遺跡・第二資料室")).toBe(0);
    expect(liveAvailableCommands(seed(), 0).find(action => action.commandNo === 448)?.usable).toBe(true);
  });

  it("replays a staged search from the same state, consumes one trap and settles the original placement cost", () => {
    const state = seed();
    const preview = entry.prompt!(context(state))!;
    expect(preview.options.some(option => option.id === "again")).toBe(true);
    const found = entry.handler(context(state, ["again", "place:132"]));
    expect(found.outcome).toBe("ok");
    expect(itemCount(found.state, 132)).toBe(1);
    expect(found.state.huntingTraps).toEqual([{ location: state.master.location, type: 132, durability: 25, alertness: 75, density: Math.floor(huntingSearch(state, 0, 2) / 10), placedDay: 0, progressedDay: 0 }]);
    expect(found.state.time.tickValue).toBe(642);
    expect(found.state.master.state.BASE[BASE_ID.体力]).toBe(1870);
    expect(found.state.master.state.BASE[BASE_ID.気力]).toBe(1934);
    expect(state.huntingTraps).toBeUndefined();
    expect(itemCount(state, 132)).toBe(2);
    expect(entry.handler(context(state, ["place:132", "again"])).outcome).toBe("blocked");
  });

  it("offers a mode choice with an insect kit and preserves the independent insect trap", () => {
    const state = seed();
    state.items![25] = 1;
    state.items![41] = 1;
    expect(entry.prompt!(context(state))?.options.map(option => option.id)).toEqual(["hunt-mode", INSECT_TRAP_MODE_ID]);
    const hunt = entry.handler(context(state, ["hunt-mode", "place:133"]));
    expect(hunt.outcome).toBe("ok");
    const bug = entry.handler(context(hunt.state, [INSECT_TRAP_MODE_ID, 41]));
    expect(bug.outcome).toBe("ok");
    expect(bug.state.bugTrap).toBeTruthy();
    expect(bug.state.huntingTraps).toHaveLength(1);
  });

  it("limits concurrent traps to three locations and lets the player retrieve intact traps", () => {
    const state = seed();
    const locations = ["魔法之森:菌菇群生地", "妖怪之山・山麓:山道・通往沼澤之道", "幻想風穴"];
    for (const location of locations) {
      state.master.location = location;
      expect(placeHuntingTrap(state, 132, 3) ?? placeHuntingTrap(state, 133, 3)).toBeTruthy();
    }
    state.master.location = "斜角的竹林";
    expect(placeHuntingTrap(state, 134, 3)).toBeUndefined();
    state.master.location = locations[0]!;
    const keep = entry.handler(context(state, ["keep"]));
    expect(keep.outcome).toBe("noop");
    expect(keep.state.time.tickValue).toBe(state.time.tickValue);
    const recovered = entry.handler(context(state, ["retrieve"]));
    expect(recovered.outcome).toBe("ok");
    expect(itemCount(recovered.state, 132)).toBe(1);
    expect(recovered.state.huntingTraps).toHaveLength(2);
  });

  it("advances at day-end once, checks durability and allows collection exactly once", () => {
    const state = seed();
    const trap = placeHuntingTrap(state, 133, 10)!;
    setTflag(state, TFLAG_ID.幸運補正, 3);
    state.time.dayIndex = 1;
    state.time.tickValue = 2040;
    progressHuntingTraps(state, highRng);
    expect(trap.caughtId).toBeDefined();
    expect(trap.caughtDay).toBe(1);
    expect(trap.durability).toBeLessThan(40);
    const after = structuredClone(trap);
    progressHuntingTraps(state, highRng);
    expect(trap).toEqual(after);
    const critter = huntingCritter(trap.caughtId!)!;
    const reward = huntingRewardQuantity(state, critter);
    const result = entry.handler(context(state, ["harvest"]));
    expect(result.outcome).toBe("ok");
    expect(itemCount(result.state, critter.meat)).toBe(reward);
    expect(itemCount(result.state, 133)).toBe(2);
    expect(result.state.huntingCaptures?.[critter.id]).toBe(1);
    expect(currentHuntingTrap(result.state)).toBeUndefined();
    expect(entry.handler(context(result.state, ["harvest"])).outcome).toBe("blocked");
  });

  it("runs trap progression from the normal clock at midnight and does not return a broken trap", () => {
    const state = seed();
    const trap = placeHuntingTrap(state, 134, 0)!;
    trap.durability = 1;
    state.time.tickValue = 1439;
    state.time.hourOfDay = 23;
    advanceTimeTicks(state, 2);
    expect(trap.progressedDay).toBe(1);
    expect(trap.durability).toBe(0);
    state.time.hourOfDay = 10;
    const result = entry.handler(context(state));
    expect(result.outcome).toBe("ok");
    expect(itemCount(result.state, 134)).toBe(1);
    expect(result.state.huntingTraps).toEqual([]);
  });

  it("honors permissions, time and weather; time stop still pays TSP", () => {
    const state = seed("神社:鎮守之森");
    expect(entry.handler(context(state, ["place:132"])).outcome).toBe("blocked");
    const owner = emptyCharaSlotState();
    owner.ABL[ABL_ID.親密] = 5;
    state.charas[1] = { charaNum: 1, location: "神社:自室", state: owner };
    state.time.hourOfDay = 19;
    expect(entry.handler(context(state, ["place:132"])).outcome).toBe("blocked");
    state.flagStore[FLAG_ID.時間停止] = 1;
    const stopped = entry.handler(context(state, ["place:132"]));
    expect(stopped.outcome).toBe("ok");
    expect(stopped.state.time.tickValue).toBe(state.time.tickValue);
    expect(stopped.state.master.state.BASE[BASE_ID.TSP]).toBe(714);
    state.weather!.gensokyoWeatherSystem.fill(5);
    expect(entry.handler(context(state, ["place:132"])).outcome).toBe("blocked");
  });

  it("applies habitat, trap-size and seasonal constraints while keeping the source rabbit exception", () => {
    const state = seed();
    for (let i = 0; i < 35; i++) {
      const critter = drawHuntingCritter(state, 3, 134, { int: max => i % max })!;
      expect(critter.quantity).toBeGreaterThanOrEqual(4);
      expect(critter.tags).toContain("魔");
    }
    expect(drawHuntingCritter(state, 2, 134, zeroRng)?.id).toBe(13);
  });

  it("respects a companion's authored mandatory release without granting meat", () => {
    const state = seed();
    const companion = emptyCharaSlotState();
    companion.ABL[ABL_ID.親密] = 5;
    state.charas[52] = { charaNum: 52, callName: "铃仙", location: state.master.location, state: companion };
    const trap = placeHuntingTrap(state, 132, 5)!;
    trap.caughtId = 13;
    trap.caughtDay = 0;
    expect(entry.prompt!(context(state, [], 52))).toBeNull();
    expect(entry.handler(context(state, ["harvest"], 52)).outcome).toBe("blocked");
    const result = entry.handler(context(state, [], 52));
    expect(result.outcome).toBe("ok");
    expect(itemCount(result.state, 702)).toBe(0);
    expect(itemCount(result.state, 132)).toBe(2);
    expect(result.state.huntingCaptures?.[13]).toBe(1);
  });

  it("preserves current save traps and capture counts, rejects corrupt records and migrates old saves", () => {
    const state = seed();
    const trap = placeHuntingTrap(state, 132, 2)!;
    state.huntingCaptures = { 13: 3 };
    state.schemaVersion = GAME_STATE_SCHEMA_VERSION;
    const valid = migrateGameState(state, seed()).state;
    expect(valid.huntingTraps).toEqual([trap]);
    expect(valid.huntingCaptures).toEqual({ 13: 3 });
    state.huntingTraps!.push({ ...trap, location: "not a hunting spot", durability: -1 });
    state.huntingCaptures[999] = 100;
    const repaired = migrateGameState(state, seed()).state;
    expect(repaired.huntingTraps).toEqual([trap]);
    expect(repaired.huntingCaptures).toEqual({ 13: 3 });
    const old = seed();
    old.schemaVersion = 48;
    expect(migrateGameState(old, seed()).state.huntingTraps).toEqual([]);
  });
});
