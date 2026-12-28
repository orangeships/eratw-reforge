import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { GAME_STATE_SCHEMA_VERSION, migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { BASE_ID, CFLAG_ID, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { consumeNpcItem, itemUse490HandlerEntry, npcPossessions } from "../../../runtime/command/handlers/item-use.js";
import { NPC_CONSUMABLE_IDS, storeNpcItem, transferNpcItem } from "../../../runtime/state/npc-items.js";
import { continuationOptions, settleContinuation } from "../../../runtime/ai-state/continuation.js";
import { advanceFreeAction, interruptFreeAction } from "../../../runtime/world/free-action.js";
import { createRng } from "../../../runtime/command/rng.js";

function ready() {
  const state = buildEmptyGameState();
  for (const id of [1, 2]) {
    const s = emptyCharaSlotState();
    s.MAXBASE[BASE_ID.体力] = s.MAXBASE[BASE_ID.気力] = 1000;
    s.BASE[BASE_ID.体力] = s.BASE[BASE_ID.気力] = 100;
    state.charas[id] = { charaNum: id, callName: "角色" + id, location: state.master.location, state: s };
  }
  state.items = { 501: 1 };
  return state;
}

describe("personal possessions", () => {
  it.each([...NPC_CONSUMABLE_IDS])("uses only the owner's stock and stats for %i", id => {
    const s = ready();
    const before = structuredClone(s);
    storeNpcItem(s, 1, id, 1);
    expect(consumeNpcItem(s, 1, id)).toContain("使用了随身的");
    expect(s.npcItems?.[1]).toBeUndefined();
    expect(consumeNpcItem(s, 1, id)).toBeNull();
    expect(s.charas[1]!.state.BASE).not.toEqual(before.charas[1]!.state.BASE);
    expect(s.master).toEqual(before.master);
    expect(s.items).toEqual(before.items);
    expect(s.charas[2]).toEqual(before.charas[2]);
    expect(s.time).toEqual(before.time);
  });

  it("round-trips independent stacks and filters invalid entries without replenishing opted-in saves", () => {
    const s = ready();
    s.schemaVersion = GAME_STATE_SCHEMA_VERSION;
    s.npcItems = { 0: { 501: 1 }, 1: { 501: 3, 503: -1, 120: 1.5, 99999: 2 }, 2: { 501: 1200 }, 15: { 120: 1 } };
    const loaded = migrateGameState(JSON.parse(JSON.stringify(s)), ready()).state;
    expect(loaded.npcItems).toEqual({ 1: { 501: 3 }, 2: { 501: 999 } });
    expect(loaded.items).toEqual({ 501: 1 });
  });

  it("cannot transfer a missing, unsupported or full stack, or use a forged choice", () => {
    const s = ready();
    s.items![121] = 1;
    expect(transferNpcItem(s, 1, 121, true)).toBe(false);
    expect(transferNpcItem(s, 1, 503, true)).toBe(false);
    storeNpcItem(s, 1, 501, 999);
    expect(transferNpcItem(s, 1, 501, true)).toBe(false);
    expect(s.items![501]).toBe(1);
    s.items![501] = 999;
    expect(transferNpcItem(s, 1, 501, false)).toBe(false);
    expect(s.npcItems?.[1]?.[501]).toBe(999);
    expect(settleContinuation(s, 1, "COM490:give:501")).toBeNull();
    expect(settleContinuation(s, 2, "COM490:use:501")).toBeNull();
    expect(settleContinuation(s, 1, "COM490:use:0501")).toBeNull();
    const run = (values: string[]) => itemUse490HandlerEntry.handler({
      state: s, actor: 0, target: 1, commandNo: 490, rng: createRng(1), now: () => 0,
      promptAnswer: { kind: "pick_sequence", values },
    });
    for (const values of [["give","pocket:501"], ["pocket","use:501"], ["give","give:501"], ["pocket","pocket:501","extra"]]) {
      const result = run(values);
      expect(result.outcome).toBe("noop");
      expect(result.state.npcItems).toEqual(s.npcItems);
      expect(result.state.time).toEqual(s.time);
    }
  });

  it("retains a snack when full, sleeping or away and uses the NPC's own drug knowledge", () => {
    const s = ready(), npc = s.charas[1]!;
    storeNpcItem(s, 1, 120, 2);
    expect(consumeNpcItem(s, 1, 120)).toBeTruthy();
    expect(npc.state.TCVAR[TCVAR_ID.甜点空腹時刻]).toBe(60);
    expect(consumeNpcItem(s, 1, 120)).toBeNull();
    expect(continuationOptions(s, 1)).toHaveProperty("COM490:use:120");
    s.master.state.TCVAR[TCVAR_ID.甜点空腹時刻] = 60;
    expect(continuationOptions(s, 1)).not.toHaveProperty("COM490:use:120");
    expect(s.npcItems?.[1]?.[120]).toBe(1);
    storeNpcItem(s, 1, 501, 1);
    npc.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(consumeNpcItem(s, 1, 501)).toBeNull();
    npc.state.CFLAG[CFLAG_ID.睡眠] = 0;
    npc.location = "神社:鳥居";
    expect(consumeNpcItem(s, 1, 501)).toBeNull();
    npc.location = s.master.location;
    npc.state.TALENT[TALENT_ID.調合Lv] = 1;
    expect(consumeNpcItem(s, 1, 501)).toContain("体力+220");
  });

  it("eats one snack at low energy offscreen only when the break ends, never medicines", () => {
    const s = ready(), npc = s.charas[1]!;
    npc.location = "神社:鳥居";
    s.npcItems = { 1: { 501: 2, 626: 2 } };
    const rest = { type: 12, remainingMinutes: 10 };
    advanceFreeAction(s, npc, rest, 5);
    expect(s.npcItems[1]?.[626]).toBe(2);
    expect(advanceFreeAction(s, npc, rest, 5).text).toBeUndefined();
    expect(npc.state.BASE[BASE_ID.気力]).toBeGreaterThan(100);
    expect(s.npcItems[1]).toEqual({ 501: 2, 626: 1 });
    npc.state.BASE[BASE_ID.体力] = npc.state.BASE[BASE_ID.気力] = 900;
    advanceFreeAction(s, npc, { type: 12, remainingMinutes: 5 }, 5);
    expect(s.npcItems[1]).toEqual({ 501: 2, 626: 1 });
    expect(s.items).toEqual({ 501: 1 });
  });

  it("only a completed free gather stores actual finds, which the owner can offer", () => {
    const s = ready(), npc = s.charas[1]!;
    npc.location = "神社:鎮守之森";
    npc.state.TALENT[TALENT_ID.採集Lv] = 10;
    const action = { type: 9, remainingMinutes: 10 };
    interruptFreeAction(s, npc, action);
    advanceFreeAction(s, npc, action, 5);
    expect(s.npcItems).toBeUndefined();
    advanceFreeAction(s, npc, action, 5);
    const item = npcPossessions(s, 1)[0]!;
    expect(item.count).toBeGreaterThan(0);
    expect(s.items).toEqual({ 501: 1 });
    s.master.location = npc.location;
    const gift = settleContinuation(s, 1, "COM490:give:" + item.id)!;
    expect(gift.state.items?.[item.id]).toBe((s.items?.[item.id] ?? 0) + 1);
    expect(gift.state.npcItems?.[1]?.[item.id] ?? 0).toBe(item.count - 1);
    expect(gift.fact).toContain(item.name);
  });
});
