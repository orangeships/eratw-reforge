import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { clothingIdByName } from "../../../runtime/state/clothing-catalog.js";
import { CFLAG_ID, EQUIP_SLOT, TALENT_ID } from "../../../runtime/state/settlement.js";
import {
  applyRabbitDayOutfits,
  restoreRabbitDayOutfits,
  runRabbitDayMorning,
  syncRabbitDayOutfits,
} from "../../../runtime/world/rabbit-day.js";
import { runDayEnd } from "../../../runtime/state/day-end.js";
import { emptyCharaSlotState, type CharaSlot } from "../../../runtime/state/game-state.js";

const now = () => 123;

function makeChara(charaNum: number): CharaSlot {
  return {
    charaNum,
    location: "神社:本殿",
    state: emptyCharaSlotState(),
  };
}

function piece(slot: keyof typeof EQUIP_SLOT, name: string): number {
  const id = clothingIdByName(EQUIP_SLOT[slot], name);
  if (id === undefined) throw new Error(`missing clothing catalog entry: ${slot}/${name}`);
  return id;
}

describe("兔子之日", () => {
  it("applies set 55 to eligible characters and preserves their original EQUIP", () => {
    const state = buildEmptyGameState();
    state.time = { tickValue: 27 * 1440, dayIndex: 27, hourOfDay: 8, season: 1, date: 28 };
    state.master.state.EQUIP[EQUIP_SLOT.裙子] = piece("裙子", "裙子");
    const eligible = makeChara(1);
    const male = makeChara(2);
    male.state.TALENT[TALENT_ID.性別] = 2;
    state.charas = { 1: eligible, 2: male };

    expect(applyRabbitDayOutfits(state)).toBe(2);
    for (const slot of [state.master, eligible]) {
      expect(slot.state.EQUIP[EQUIP_SLOT.帽子]).toBe(piece("帽子", "兔耳发箍"));
      expect(slot.state.EQUIP[EQUIP_SLOT.腕部装束]).toBe(piece("腕部装束", "袖套"));
      expect(slot.state.EQUIP[EQUIP_SLOT.レオタード]).toBe(piece("レオタード", "兔女郎服"));
      expect(slot.state.EQUIP[EQUIP_SLOT.襪子]).toBe(piece("襪子", "渔网袜"));
      expect(slot.state.EQUIP[EQUIP_SLOT.靴]).toBe(piece("靴", "高跟鞋"));
      expect(slot.state.EQUIP[EQUIP_SLOT.其他１]).toBe(piece("其他１", "领带"));
      expect(slot.state.CFLAG[CFLAG_ID.衣装一時変更]).toBe(55);
    }
    expect(male.state.EQUIP).toEqual({});
    expect(state.festivalOutfitSnapshots?.[0]).toEqual({ [EQUIP_SLOT.裙子]: piece("裙子", "裙子") });
    expect(state.festivalOutfitSnapshots?.[1]).toEqual({});
  });

  it("restores saved outfits after date 28 and clears the temporary marker", () => {
    const state = buildEmptyGameState();
    state.time = { tickValue: 27 * 1440, dayIndex: 27, hourOfDay: 8, season: 1, date: 28 };
    const chara = makeChara(1);
    const original = piece("上身衣服２", "女式衬衫");
    chara.state.EQUIP[EQUIP_SLOT.上身衣服２] = original;
    state.charas[1] = chara;
    applyRabbitDayOutfits(state);

    state.time.date = 29;
    syncRabbitDayOutfits(state);

    expect(chara.state.EQUIP).toEqual({ [EQUIP_SLOT.上身衣服２]: original });
    expect(chara.state.CFLAG[CFLAG_ID.衣装一時変更] ?? 0).toBe(0);
    expect(state.festivalOutfitSnapshots).toBeUndefined();
  });

  it("restores immediately when the authoritative day-end crosses midnight", () => {
    const state = buildEmptyGameState();
    state.time = { tickValue: 28 * 1440, dayIndex: 28, hourOfDay: 0, season: 1, date: 28 };
    const chara = makeChara(1);
    const original = piece("上身衣服２", "女式衬衫");
    chara.state.EQUIP[EQUIP_SLOT.上身衣服２] = original;
    state.charas[1] = chara;
    applyRabbitDayOutfits(state);

    runDayEnd(state);

    expect(state.time.date).toBe(29);
    expect(chara.state.EQUIP).toEqual({ [EQUIP_SLOT.上身衣服２]: original });
    expect(state.festivalOutfitSnapshots).toBeUndefined();
  });

  it("emits ordinary history narration, including the winter variant", () => {
    const state = buildEmptyGameState();
    state.time = { tickValue: 27 * 1440, dayIndex: 27, hourOfDay: 8, season: 1, date: 28 };
    expect(runRabbitDayMorning(state, now).map((event) => event.text)).toEqual([
      "今天是兔子之日。",
      "大家应该都穿着兔女郎服",
    ]);

    state.time.season = 4;
    expect(runRabbitDayMorning(state, now)[1]?.text).toBe("在寒空之下穿着兔女郎服度过艰难的一天……");
  });

  it("does not apply or narrate on ordinary dates", () => {
    const state = buildEmptyGameState();
    state.time = { tickValue: 0, dayIndex: 0, hourOfDay: 8, season: 1, date: 27 };
    syncRabbitDayOutfits(state);
    expect(state.festivalOutfitSnapshots).toBeUndefined();
    expect(runRabbitDayMorning(state, now)).toEqual([]);
  });

  it("applies EV25 fashion set 62 and restores the exact sparse outfit", () => {
    const state = buildEmptyGameState();
    state.time = { tickValue: 0, dayIndex: 0, hourOfDay: 8, season: 1, date: 27 };
    const original = piece("上身衣服２", "女式衬衫");
    state.master.state.EQUIP[EQUIP_SLOT.上身衣服２] = original;
    state.flagStore[880] = 62;
    syncRabbitDayOutfits(state);
    expect(state.master.state.CFLAG[CFLAG_ID.衣装一時変更]).toBe(62);
    expect(state.master.state.EQUIP[EQUIP_SLOT.裙子]).toBe(piece("裙子", "三色裙子"));
    expect(state.master.state.EQUIP[EQUIP_SLOT.上身衣服２]).toBe(piece("上身衣服２", "地獄Ｔ恤衬衫"));
    state.flagStore[880] = 0;
    syncRabbitDayOutfits(state);
    expect(state.master.state.EQUIP).toEqual({ [EQUIP_SLOT.上身衣服２]: original });
    expect(state.festivalOutfitSnapshots).toBeUndefined();
  });
});
