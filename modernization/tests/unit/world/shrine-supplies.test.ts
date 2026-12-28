import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { BASE_ID, CFLAG_ID, FLAG_ID } from "../../../runtime/state/settlement.js";
import { npcItemCount, spendNpcItem } from "../../../runtime/state/npc-items.js";
import { consumeNpcItem, eatDuringNpcBreak, npcPossessions } from "../../../runtime/command/handlers/item-use.js";
import { advanceFreeAction, interruptFreeAction } from "../../../runtime/world/free-action.js";
import { runMorning, stubRng } from "../../../runtime/world/day-cycle.js";
import { beginOrRefreshWork, ensureWorkRuntime, finishWork, workRuntimeEntryAt } from "../../../runtime/world/work/work-system.js";
import { initializeShrineSupplies, restockShrineResident, SHRINE_SUPPLIES } from "../../../runtime/world/shrine-supplies.js";

function setDay(s: GameState, day: number) {
  s.time = { dayIndex: day, date: day + 1, season: 1, hourOfDay: 8, tickValue: day * 1440 + 480 };
}

function fixture(...actors: number[]) {
  const s = buildEmptyGameState();
  s.master.location = "神社:境内";
  for (const actor of actors) {
    s.charas[actor] = { charaNum: actor, location: s.master.location, state: emptyCharaSlotState() };
  }
  setDay(s, 0);
  return s;
}

describe("Hakurei personal supplies", () => {
  it("has fifteen distinct profiles with supported stock and at least one usable item per resident", () => {
    const actors = Object.keys(SHRINE_SUPPLIES).map(Number);
    const s = fixture(...actors, 14);
    initializeShrineSupplies(s);
    expect(actors).toHaveLength(15);
    expect(new Set(Object.values(s.npcItems!).map(bag => JSON.stringify(bag))).size).toBe(15);
    for (const actor of actors) {
      const held = npcPossessions(s, actor);
      expect(held.filter(item => !item.reason).length).toBeGreaterThan(0);
      for (const [id, limit] of SHRINE_SUPPLIES[actor]!) {
        expect(held.find(item => item.id === id)?.count).toBe(limit);
      }
    }
    expect(s.npcItems?.[14]).toBeUndefined();
    expect(s.items).toBeUndefined();
  });

  it.each([59, 60])("migrates v%i once even while travelling, preserves gifts and spent stacks", version => {
    const baseline = fixture(1, 9, 14);
    initializeShrineSupplies(baseline);
    const old = fixture(1, 9, 14);
    setDay(old, 23);
    old.schemaVersion = version;
    old.charas[1]!.location = "外出";
    old.items = { 651: 1 };
    if (version === 60) old.npcItems = { 1: { 651: 7, 503: 2 }, 9: { 352: 1 }, 14: { 120: 1 } };
    const s = migrateGameState(old, baseline).state;
    expect(s.npcItems?.[1]).toEqual(version === 60 ? { 651: 7, 503: 2, 212: 1 } : { 651: 2, 212: 1 });
    expect(s.npcItems?.[9]).toEqual({ 352: 3, 501: 1 });
    expect(s.npcItems?.[14]).toEqual(old.npcItems?.[14]);
    expect(s.items).toEqual(old.items);
    expect(s.npcSupplyDays?.[9]?.[352]).toBe(23);
    delete s.npcItems![9];
    const reload = migrateGameState(JSON.parse(JSON.stringify(s)), baseline).state;
    expect(reload.npcItems?.[9]).toBeUndefined();
    expect(restockShrineResident(reload, 9, "study")).toBeUndefined();
    expect(reload.npcItems).toEqual(s.npcItems);
  });

  it("uses a real morning and a completed activity, with caps and one top-up per day across saves", () => {
    const s = fixture(1);
    initializeShrineSupplies(s);
    s.npcItems = {};
    setDay(s, 1);
    const npc = s.charas[1]!;
    const action = { type: 4, remainingMinutes: 10 };
    interruptFreeAction(s, npc, action);
    advanceFreeAction(s, npc, action, 5);
    expect(s.npcItems[1]).toBeUndefined();
    expect(advanceFreeAction(s, npc, action, 5).text).toContain("仙贝");
    expect(s.npcItems[1]).toEqual({ 651: 1 });
    setDay(s, 3);
    runMorning(s, { now: () => 0 });
    expect(s.npcItems[1]).toEqual({ 651: 1, 212: 1 });
    const saved = migrateGameState({ ...s, schemaVersion: 61 }, fixture(1)).state;
    expect(restockShrineResident(saved, 1, "clean")).toBeUndefined();
    setDay(saved, 4);
    restockShrineResident(saved, 1);
    setDay(saved, 20);
    expect(restockShrineResident(saved, 1)).toBeUndefined();
    expect(saved.npcItems?.[1]).toEqual({ 651: 2, 212: 1 });
  });

  it("does not refill off-map, during stopped time, or when excluded", () => {
    const s = fixture(1);
    initializeShrineSupplies(s);
    spendNpcItem(s, 1, 651);
    setDay(s, 12);
    s.charas[1]!.location = "人間の里:広場";
    expect(restockShrineResident(s, 1)).toBeUndefined();
    s.charas[1]!.location = s.master.location;
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(restockShrineResident(s, 1)).toBeUndefined();
    s.flagStore[FLAG_ID.時間停止] = 0;
    s.charas[1]!.state.CFLAG[CFLAG_ID.出禁] = 1;
    expect(restockShrineResident(s, 1)).toBeUndefined();
    expect(npcItemCount(s, 1, 651)).toBe(1);
  });

  it("credits a kitchen shift only once after the actual work ends", () => {
    const s = fixture(2);
    initializeShrineSupplies(s);
    spendNpcItem(s, 2, 576);
    setDay(s, 1);
    ensureWorkRuntime(s, stubRng());
    const slot = s.charas[2]!;
    const entry = workRuntimeEntryAt(s, 2, 1080)!;
    beginOrRefreshWork(s, slot, entry, 1080);
    expect(npcItemCount(s, 2, 576)).toBe(1);
    finishWork(s, slot, () => 0);
    expect(npcItemCount(s, 2, 576)).toBe(2);
    spendNpcItem(s, 2, 576);
    finishWork(s, slot, () => 0);
    expect(npcItemCount(s, 2, 576)).toBe(1);
  });

  it("keeps Suika's drink out of automatic snack selection and respects drinking limits", () => {
    const s = fixture(10);
    initializeShrineSupplies(s);
    const { BASE, MAXBASE } = s.charas[10]!.state;
    MAXBASE[BASE_ID.酒気] = MAXBASE[BASE_ID.気力] = 1000;
    expect(eatDuringNpcBreak(s, 10)).toContain("烤串");
    BASE[BASE_ID.酒気] = 700;
    expect(consumeNpcItem(s, 10, 53)).toBeNull();
    BASE[BASE_ID.酒気] = 0;
    expect(consumeNpcItem(s, 10, 53)).toContain("鬼杀酒");
    expect(BASE[BASE_ID.酒気]).toBeGreaterThan(0);
    expect(npcItemCount(s, 10, 53)).toBe(0);
  });
});
