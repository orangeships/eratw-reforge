import { describe, expect, it } from "vitest";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import {
  CFLAG_ID,
  BASE_ID,
  EQUIP_SLOT,
  TEQUIP_ID,
} from "../../../runtime/state/settlement.js";
import { describeClothing } from "../../../runtime/state/clothing.js";
import {
  isNaked,
  stripBottom,
} from "../../../runtime/state/clothing-write.js";
import { readTequip } from "../../../runtime/state/tequip.js";
import { mobClothForSpecies } from "../../../runtime/world/dynamic-portraits.js";
import {
  generateMobGirl,
  mobGirlSpeciesForLocation,
} from "../../../runtime/world/dynamic-characters.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function stateAt(location = "人間之里:中央広場"): GameState {
  return {
    time: { tickValue: 600, dayIndex: 0, hourOfDay: 10 },
    master: { charaNum: 0, location, state: emptyCharaSlotState() },
    charas: {}, dynamicCharacters: {}, nextDynamicCharaNum: 10_000,
    flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("mob girl clothing seed (upstream MOBGIRL_GENERATOR 1236-1270)", () => {
  it("every REGION_SPECIES species arrives dressed, not naked", () => {
    const regions = ["人間之里", "霧之湖", "紅魔館", "迷途竹林", "冥界", "妖怪之山山麓", "妖怪之山山頂", "地底", "月都", "命蓮寺", "神霊廟"];
    const covered = new Set<string>();
    for (const region of regions) {
      const pool = mobGirlSpeciesForLocation(`${region}:x`);
      expect(pool.length, `${region} should have a species pool`).toBeGreaterThan(0);
      const state = stateAt(`${region}:x`);
      for (const species of pool) {
        // Candidate species choice is deterministic per (tick, index); iterate
        // until this species shows up in the region's pool.
        let found = false;
        for (let index = 0; index < 60 && !found; index += 1) {
          const generated = generateMobGirl(state, index, 10_000 + index);
          if (generated.meta.species !== species) continue;
          found = true;
          covered.add(species);
          const clothing = describeClothing(generated.slot);
          expect(clothing.naked, `${species} should not be naked`).toBe(false);
          expect(clothing.lines.length, `${species} should list worn pieces`).toBeGreaterThan(0);
          expect(isNaked(generated.slot), `${species} isNaked should be false`).toBe(false);
        }
        expect(found, `species ${species} never generated from ${region}`).toBe(true);
      }
    }
    // Every cloth known to the outfit tables was exercised.
    expect(covered).toContain("村姑");
    expect(covered).toContain("妖怪狐");
    expect(covered).toContain("僵尸妖精");
  });

  it("maps portrait cloth to the upstream outfit sets (和服 species → kimono slots)", () => {
    expect(mobClothForSpecies("妖怪狐")).toBe("和服");
    expect(mobClothForSpecies("僵尸妖精")).toBe("ゴスロリ");
    expect(mobClothForSpecies("妖怪猫")).toBe("私服D");
    expect(mobClothForSpecies("村姑")).toBe("私服A"); // recipe fallback

    const state = stateAt("冥界:玄関");
    let fox = null;
    for (let index = 0; index < 60 && !fox; index += 1) {
      const generated = generateMobGirl(state, index, 10_000 + index);
      if (generated.meta.species === "妖怪狐") fox = generated.slot;
    }
    expect(fox).not.toBeNull();
    // 和服 set 11: 靴 + 襪子 + 和服 + 上半身内衣１(文胸)
    expect(fox!.state.EQUIP[EQUIP_SLOT.和服]).toBeGreaterThan(0);
    expect(fox!.state.EQUIP[EQUIP_SLOT.靴]).toBeGreaterThan(0);
    expect(fox!.state.EQUIP[EQUIP_SLOT.上半身内衣１]).toBeGreaterThan(0);
    // CLOTHES_SETTING_TRAIN: 和服 → TEQUIP:0 bit 裙子 + TEQUIP:1 はだけ可.
    expect(readTequip(fox!, TEQUIP_ID.下半身着衣状況) & 0b0001).toBe(0b0001);
    expect(readTequip(fox!, TEQUIP_ID.上半身着衣状況) & 0b0001).toBe(0b0001);
  });

  it("seeds 生理周期 (1..9) and measured sizes on generation", () => {
    const state = stateAt();
    for (let index = 0; index < 20; index += 1) {
      const generated = generateMobGirl(state, index, 10_000 + index);
      const cycle = generated.slot.state.CFLAG[CFLAG_ID.生理周期] ?? 0;
      expect(cycle).toBeGreaterThanOrEqual(1);
      expect(cycle).toBeLessThanOrEqual(9);
      // 身体測定=1 + MAKE_SIZE: height/weight computed in upstream units.
      expect(generated.slot.state.CFLAG[CFLAG_ID.身体測定]).toBe(1);
      expect(generated.slot.state.BASE[BASE_ID.身長] ?? 0).toBeGreaterThan(0);
      expect(generated.slot.state.BASE[BASE_ID.体重] ?? 0).toBeGreaterThan(0);
    }
  });

  it("the H strip chain works on a dressed mob girl", () => {
    const state = stateAt();
    let slot = null;
    for (let index = 0; index < 60 && !slot; index += 1) {
      const generated = generateMobGirl(state, index, 10_000 + index);
      if (generated.meta.species === "村姑") slot = generated.slot;
    }
    expect(slot).not.toBeNull();
    // Materialize so stripBottom can find the chara in state.charas.
    state.charas[slot!.charaNum] = slot!;
    // 村姑 wears 私服A (靴/襪子/裙子/Ｔ恤衬衫) — dressed before the strip.
    expect(slot!.state.EQUIP[EQUIP_SLOT.裙子]).toBeGreaterThan(0);
    expect(readTequip(slot!, TEQUIP_ID.下半身着衣状況)).not.toBe(0);
    const stripped = stripBottom(state, slot!.charaNum, 0);
    const strippedSlot = stripped.charas[slot!.charaNum]!;
    expect(strippedSlot.state.EQUIP[EQUIP_SLOT.裙子] ?? 0).toBe(0);
    // Exposure bits re-derived: nothing worn below → TEQUIP:0 == 0.
    expect(readTequip(strippedSlot, TEQUIP_ID.下半身着衣状況)).toBe(0);
    // Top (Ｔ恤衬衫) still on → not fully naked after a bottom strip.
    expect(describeClothing(strippedSlot).naked).toBe(false);
    expect(isNaked(strippedSlot)).toBe(false);
  });
});
