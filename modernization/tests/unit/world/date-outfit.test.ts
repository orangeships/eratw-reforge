/**
 * Date outfit: 衣装セット table + the `EX_COSTUME` / `OKIGAE` lifecycle that
 * `SET_DATE` (ERB/SET_CMN.ERB:302-312, 243-248) drives.
 *
 * Upstream anchors:
 *   - `EX_COSTUME` (衣服/CLOTHES.ERB:833-847) reads the chara-data `{TYPE}衣装`
 *     field; no field ⇒ early return, character keeps their outfit.
 *   - `@OKIGAE` (CLOTHES.ERB:851-884) saves `TCVAR:本来の服装` once, then
 *     points `CFLAG:基本服装セット` at the new set id.
 *   - Applying a set walks all 23 slots and clears the ones the set omits
 *     (`FOR LOCAL, 1, 23` + `GETMETH_INT` returning 0 —
 *     fromEN/QOL/QOL_CLOTHES_MISC.ERB).
 *   - `套装范围 = 200` (ERB/魔改内容/MODDING_VALUE.ERH:40).
 */

import { afterEach, describe, expect, it } from "vitest";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/index.js";
import { CFLAG_ID, EQUIP_SLOT, FLAG_ID, TALENT_ID, TCVAR_ID, TEQUIP_ID } from "../../../runtime/state/settlement.js";
import { setCharaDataTable, type CharaDataEntry } from "../../../runtime/state/chara-data.js";
import { OUTFIT_SETS, outfitSetIdByName, outfitSetName } from "../../../runtime/state/outfit-sets.generated.js";
import { clothingIdByName, clothingName } from "../../../runtime/state/clothing-catalog.js";
import {
  applyDateOutfit,
  applyOutfitSet,
  dateOutfitSetFor,
  restoreDateOutfit,
} from "../../../runtime/world/date-outfit.js";
import {
  competitiveSwimsuitEligible,
  resolveConditionalDateOutfit,
} from "../../../runtime/world/date-outfit-resolvers.js";
import type { GameState } from "../../../runtime/state/game-state.js";

/** `套装范围` (MODDING_VALUE.ERH:40) — ids above it are 角色衣装, not sets. */
const 套装范围 = 200;

/** Mirrors the real `chara-data.bundle.json` rows these tests exercise. */
const CHARA_DATA: Record<number, CharaDataEntry> = {
  15: { dateOutfitSet: 76 }, // 咲夜  → 外出女仆套装
  29: { villageDateOutfitSet: 70 }, // 文    → 鴨舌帽文套 (village only)
};

function withPartner(state: GameState, charaNum = 15): GameState {
  state.charas[charaNum] = {
    charaNum,
    callName: `#${charaNum}`,
    location: "人間之里",
    homeLocation: "命蓮寺",
    state: emptyCharaSlotState(),
  };
  return state;
}

/** Deterministic `RAND n` stand-in: returns `rolls` in order, then sticks. */
function scriptedRng(rolls: number[]): { int: (max: number) => number } {
  let i = 0;
  return { int: () => rolls[Math.min(i++, rolls.length - 1)]! };
}

afterEach(() => setCharaDataTable(null));

describe("OUTFIT_SETS generated table", () => {
  it("covers every upstream 衣装セット id inside 套装范围", () => {
    // Upstream defines 122 `@衣装セットNN` objects (衣装セット.ERB).
    expect(Object.keys(OUTFIT_SETS).length).toBe(122);
    for (const [idStr, set] of Object.entries(OUTFIT_SETS)) {
      const id = Number(idStr);
      expect(id).toBeGreaterThanOrEqual(1);
      expect(id).toBeLessThanOrEqual(套装范围);
      // An empty 名前 is upstream's own "this id is unused" marker — the
      // runtime tests for it (UPDATE_MAIN.ERB:587). Such placeholders carry
      // no pieces, so they are inert rather than half-built.
      if (set.名前 === "") {
        expect(Object.keys(set.pieces), `set ${id}`).toHaveLength(0);
      } else {
        expect(set.名前, `set ${id}`).not.toBe("");
      }
    }
  });

  it("round-trips every named set through outfitSetIdByName", () => {
    for (const [idStr, set] of Object.entries(OUTFIT_SETS)) {
      if (set.名前 === "") continue;
      const id = Number(idStr);
      expect(outfitSetIdByName(set.名前)).toBe(id);
      expect(outfitSetName(id)).toBe(set.名前);
    }
    expect(outfitSetIdByName("没有这样的套装")).toBeUndefined();
  });

  it("resolves every piece id to a real catalog name, except the documented raw id", () => {
    // Set 93 魔理沙睡衣套装 assigns 上半身内衣１ a raw `13` upstream (both
    // `@衣装セット93` and `@F衣装セット93` return the bare id) and no catalog
    // piece 13 accepts slot 7, so `clothingName` yields "". It is a *pajama*
    // set — unreachable from the date flow — and the only such case in the
    // file (the other two raw slot values are set 24's explicit `= 0`).
    const RAW_ID_EXCEPTIONS = new Set(["93:7:13"]);
    const unresolved: string[] = [];
    for (const [idStr, set] of Object.entries(OUTFIT_SETS)) {
      for (const [slotStr, pieceId] of Object.entries(set.pieces)) {
        const key = `${idStr}:${slotStr}:${pieceId}`;
        const name = clothingName(Number(slotStr) as never, pieceId);
        if (name === "") unresolved.push(key);
      }
    }
    expect(unresolved).toEqual([...RAW_ID_EXCEPTIONS]);
  });

  it("matches the upstream 浴衣穿搭 arm for 神綺 (set 68)", () => {
    // 衣装セット.ERB:1770-1775 — 靴=木屐, 和服=浴衣, 襪子=足袋, nothing else.
    expect(OUTFIT_SETS[68]?.pieces).toEqual({
      [EQUIP_SLOT.靴]: 2,
      [EQUIP_SLOT.襪子]: 7,
      [EQUIP_SLOT.和服]: 4,
    });
  });
});

describe("applyOutfitSet", () => {
  it("writes every slot the set declares and clears the rest", () => {
    setCharaDataTable(CHARA_DATA);
    const state = withPartner(buildSeededGameState());
    const chara = state.charas[15]!;
    // Pre-seed a full everyday outfit; a partial overlay would survive it.
    for (let slot = 1; slot <= 23; slot++) chara.state.EQUIP[slot] = 999;

    // Set 68 浴衣穿搭 has no `@F衣装セット68` branch, so the base table is the
    // whole truth here — set 76 would add a 襪子 slot via its F variant.
    expect(applyOutfitSet(state, 15, 68)).toBe(true);

    const set = OUTFIT_SETS[68]!;
    for (let slot = 1; slot <= 23; slot++) {
      expect(chara.state.EQUIP[slot], `slot ${slot}`).toBe(set.pieces[slot] ?? 0);
    }
    // Specifically: a slot the set omits is zeroed, not left at 999.
    expect(chara.state.EQUIP[EQUIP_SLOT.帽子]).toBe(0);
  });

  it("merges the @F衣装セット variant over the base table", () => {
    setCharaDataTable(CHARA_DATA);
    const state = withPartner(buildSeededGameState());
    const chara = state.charas[15]!;

    // `@F衣装セット76` chooses socks in the F function only — the base table
    // has no 襪子 entry at all, so the default arm still has to write one.
    expect(OUTFIT_SETS[76]!.pieces[EQUIP_SLOT.襪子]).toBeUndefined();
    state.flagStore[FLAG_ID.长筒襪着用] = 0;
    expect(applyOutfitSet(state, 15, 76)).toBe(true);
    expect(chara.state.EQUIP[EQUIP_SLOT.襪子]).toBe(
      clothingIdByName(EQUIP_SLOT.襪子, "袜子"),
    );

    // `FLAG:2` (長筒襪着用) is a global option; when on, over-knees win.
    state.flagStore[FLAG_ID.长筒襪着用] = 1;
    expect(applyOutfitSet(state, 15, 76)).toBe(true);
    expect(chara.state.EQUIP[EQUIP_SLOT.襪子]).toBe(
      clothingIdByName(EQUIP_SLOT.襪子, "吊带袜"),
    );
  });

  it("gives 猯藏和装 a 羽织 and 围巾 only in autumn/winter", () => {
    // `@F衣装erset72`: 其他２ = 围巾 when 季4; 外搭 = 羽织 when 季3 || 季4.
    const state = withPartner(buildSeededGameState(), 69);
    const chara = state.charas[69]!;
    const scarf = clothingIdByName(EQUIP_SLOT.其他２, "围巾");
    const haori = clothingIdByName(EQUIP_SLOT.外搭, "羽织");

    state.time.season = 4;
    expect(applyOutfitSet(state, 69, 72)).toBe(true);
    expect(chara.state.EQUIP[EQUIP_SLOT.其他２]).toBe(scarf);
    expect(chara.state.EQUIP[EQUIP_SLOT.外搭]).toBe(haori);

    state.time.season = 3;
    expect(applyOutfitSet(state, 69, 72)).toBe(true);
    expect(chara.state.EQUIP[EQUIP_SLOT.其他２]).toBe(0);
    expect(chara.state.EQUIP[EQUIP_SLOT.外搭]).toBe(haori);

    state.time.season = 2;
    expect(applyOutfitSet(state, 69, 72)).toBe(true);
    expect(chara.state.EQUIP[EQUIP_SLOT.其他２]).toBe(0);
    expect(chara.state.EQUIP[EQUIP_SLOT.外搭]).toBe(0);
  });

  it("rebuilds the TEQUIP exposure mask after writing EQUIP", () => {
    setCharaDataTable(CHARA_DATA);
    const state = withPartner(buildSeededGameState());
    const chara = state.charas[15]!;
    // 外出女仆套装 declares 連衣裙(13) but no underwear.
    expect(applyOutfitSet(state, 15, 76)).toBe(true);
    const t0 = chara.state.TEQUIP[TEQUIP_ID.下半身着衣状況] ?? 0;
    expect(t0 & (1 << 2)).toBe(0); // T0_SKIRT comes from 連衣裙
    expect(t0).not.toBe(0);
  });

  it("refuses an unknown set id without stripping the character", () => {
    const state = withPartner(buildSeededGameState());
    const chara = state.charas[15]!;
    chara.state.EQUIP[EQUIP_SLOT.和服] = 3;
    expect(applyOutfitSet(state, 15, 9999)).toBe(false);
    expect(chara.state.EQUIP[EQUIP_SLOT.和服]).toBe(3);
  });
});

describe("date outfit lifecycle (EX_COSTUME / OKIGAE)", () => {
  it("saves the original set id, dresses up, and restores on date end", () => {
    setCharaDataTable(CHARA_DATA);
    const state = withPartner(buildSeededGameState());
    const chara = state.charas[15]!;
    chara.state.CFLAG[CFLAG_ID.基本服装SET] = 11; // everyday set
    chara.state.TCVAR[TCVAR_ID.本来の服装] = 0;

    expect(applyDateOutfit(state, 15, 1, scriptedRng([0]))).toBe(true);
    expect(chara.state.CFLAG[CFLAG_ID.基本服装SET]).toBe(76);
    expect(chara.state.TCVAR[TCVAR_ID.本来の服装]).toBe(11);
    expect(chara.state.EQUIP[EQUIP_SLOT.連衣裙]).toBe(OUTFIT_SETS[76]!.pieces[EQUIP_SLOT.連衣裙]);

    expect(restoreDateOutfit(state, 15)).toBe(true);
    expect(chara.state.CFLAG[CFLAG_ID.基本服装SET]).toBe(11);
    // Upstream clears 本来の服装 so a later date cannot restore a stale set.
    expect(chara.state.TCVAR[TCVAR_ID.本来の服装]).toBe(0);
  });

  it("is a no-op for a character with no date outfit field", () => {
    setCharaDataTable(CHARA_DATA);
    const state = withPartner(buildSeededGameState(), 99);
    const chara = state.charas[99]!;
    chara.state.CFLAG[CFLAG_ID.基本服装SET] = 7;
    chara.state.EQUIP[EQUIP_SLOT.帽子] = 5;

    expect(applyDateOutfit(state, 99, 1, scriptedRng([0]))).toBe(false);
    expect(chara.state.CFLAG[CFLAG_ID.基本服装SET]).toBe(7);
    expect(chara.state.TCVAR[TCVAR_ID.本来の服装] ?? 0).toBe(0);
    expect(chara.state.EQUIP[EQUIP_SLOT.帽子]).toBe(5);
    expect(restoreDateOutfit(state, 99)).toBe(false);
  });

  it("reads the MAPID-2 人里デート衣装 field only on the village map", () => {
    setCharaDataTable(CHARA_DATA);
    const state = withPartner(buildSeededGameState(), 29);
    expect(dateOutfitSetFor(29, 2)).toBe(70);
    // 文 declares no デート衣装 (only 人里/おうち), so elsewhere she keeps hers.
    expect(dateOutfitSetFor(29, 3)).toBeUndefined();
  });

  it("does not re-save 本来の服装 when it is already set", () => {
    // `@OKIGAE` writes TCVAR:本来の服装 only when it is 0, so a second date
    // started before the first ended cannot clobber the original.
    setCharaDataTable(CHARA_DATA);
    const state = withPartner(buildSeededGameState());
    const chara = state.charas[15]!;
    chara.state.CFLAG[CFLAG_ID.基本服装SET] = 4;
    chara.state.TCVAR[TCVAR_ID.本来の服装] = 11;

    expect(applyDateOutfit(state, 15, 1, scriptedRng([0]))).toBe(true);
    expect(chara.state.TCVAR[TCVAR_ID.本来の服装]).toBe(11);
  });
});

describe("branchy デート衣装 declarations (runtime resolvers)", () => {
  it("龍 picks the formal kimono in seasons 1 and 4, else the yukata", () => {
    // Chara_data_140: SELECTCASE DAY:2 / CASE 1,4 → 盛装和服套装, ELSE 浴衣穿搭
    const state = buildSeededGameState();
    const formal = outfitSetIdByName("盛装和服套装")!;
    const yukata = outfitSetIdByName("浴衣穿搭")!;
    const rng = scriptedRng([0]);
    for (const [season, expected] of [[1, formal], [4, formal], [2, yukata], [3, yukata]] as const) {
      state.time.season = season;
      expect(resolveConditionalDateOutfit(140, "date", state, rng)).toBe(expected);
    }
  });

  it("雛 takes set 23 only on a 1-in-3 roll", () => {
    // Chara_data_79: SIF !RAND:(3 - 2*勝負内衣判定) → MAKE_INT(V_NAME, 23)
    // With the predicate failing (default fixture), the weight is RAND:3.
    const state = buildSeededGameState();
    expect(resolveConditionalDateOutfit(79, "date", state, scriptedRng([0]))).toBe(23);
    expect(resolveConditionalDateOutfit(79, "date", state, scriptedRng([1]))).toBeUndefined();
    expect(resolveConditionalDateOutfit(79, "date", state, scriptedRng([2]))).toBeUndefined();
  });

  it("青娥 maps RAND:3 to 生足美鈴套 / 辣妹系休闲套装 / none", () => {
    // Chara_data_90: SELECTCASE RAND:3 / CASE 2 → 生足美鈴套, CASE 1 → 辣妹系休闲套装
    const state = buildSeededGameState();
    expect(resolveConditionalDateOutfit(90, "date", state, scriptedRng([2]))).toBe(
      outfitSetIdByName("生足美鈴套"),
    );
    expect(resolveConditionalDateOutfit(90, "date", state, scriptedRng([1]))).toBe(
      outfitSetIdByName("辣妹系休闲套装"),
    );
    // Roll 0 matches no CASE, so the MAKE_INT never runs (upstream: no outfit).
    expect(resolveConditionalDateOutfit(90, "date", state, scriptedRng([0]))).toBeUndefined();
  });

  it("leaves characters without a resolver undefined", () => {
    const state = buildSeededGameState();
    expect(resolveConditionalDateOutfit(1, "date", state, scriptedRng([0]))).toBeUndefined();
  });

  it("competitiveSwimsuitEligible: 無知 blocks every arm", () => {
    // The `IF !TALENT:無知` wrapper encloses all three arms, so even a state
    // that would otherwise qualify must return 0.
    const state = withPartner(buildSeededGameState(), 79);
    const st = state.charas[79]!.state;
    st.TALENT[TALENT_ID.恋慕] = 1;
    st.CFLAG[CFLAG_ID.翌日来訪] = 1;
    state.time.season = 1;
    state.time.date = 14;
    expect(competitiveSwimsuitEligible(state, 79)).toBe(1);

    st.TALENT[TALENT_ID.無知] = 1;
    expect(competitiveSwimsuitEligible(state, 79)).toBe(0);
  });

  it("competitiveSwimsuitEligible: 翌日来訪 arm needs consent or 恋慕", () => {
    // `(既成事実 & 合意_诶嘿嘿 || 恋慕) && 翌日来訪`
    const state = withPartner(buildSeededGameState(), 79);
    const st = state.charas[79]!.state;
    state.time.season = 2; // summer — outside both festival windows
    state.time.date = 10;

    // No visit booked → 0, even with consent.
    st.CFLAG[CFLAG_ID.既成事実] = 1 << 1;
    expect(competitiveSwimsuitEligible(state, 79)).toBe(0);

    // Visit booked + consent → 1.
    st.CFLAG[CFLAG_ID.翌日来訪] = 1;
    expect(competitiveSwimsuitEligible(state, 79)).toBe(1);

    // Visit booked + 恋慕 instead of consent → 1.
    st.CFLAG[CFLAG_ID.既成事実] = 0;
    st.TALENT[TALENT_ID.恋慕] = 1;
    expect(competitiveSwimsuitEligible(state, 79)).toBe(1);

    // Neither consent nor 恋慕 → 0.
    st.TALENT[TALENT_ID.恋慕] = 0;
    expect(competitiveSwimsuitEligible(state, 79)).toBe(0);
  });

  it("competitiveSwimsuitEligible: festival days require 恋慕", () => {
    // 春14 = 白色情人节, 冬14/24/25 = 情人节/平安夜/圣诞.
    const state = withPartner(buildSeededGameState(), 79);
    const st = state.charas[79]!.state;
    st.CFLAG[CFLAG_ID.翌日来訪] = 0;
    st.CFLAG[CFLAG_ID.既成事実] = 0;

    for (const [season, date, expected] of [
      [1, 14, 1], // 白色情人节
      [1, 13, 0],
      [4, 14, 1], // 情人节
      [4, 24, 1], // 平安夜
      [4, 25, 1], // 圣诞
      [4, 23, 0],
      [2, 14, 0], // summer — never
      [3, 14, 0], // autumn — never
    ] as const) {
      st.TALENT[TALENT_ID.恋慕] = 1;
      state.time.season = season;
      state.time.date = date;
      expect(competitiveSwimsuitEligible(state, 79), `season ${season} date ${date}`).toBe(expected);
    }

    // Without 恋慕 a festival day is not enough.
    st.TALENT[TALENT_ID.恋慕] = 0;
    state.time.season = 1;
    state.time.date = 14;
    expect(competitiveSwimsuitEligible(state, 79)).toBe(0);
  });

  it("雛's roll becomes 1-in-1 when the predicate holds", () => {
    // The whole point of porting 勝負内衣判定: upstream's weight is
    // `3 - 2*判定`, so a qualifying state rolls `RAND:1` (always set 23),
    // where the old hard-coded `RAND:3` declined two times out of three.
    const state = withPartner(buildSeededGameState(), 79);
    const st = state.charas[79]!.state;
    st.TALENT[TALENT_ID.恋慕] = 1;
    st.CFLAG[CFLAG_ID.翌日来訪] = 1;
    state.time.season = 2;

    // `RAND:1` can only return 0, so every scripted roll sets the outfit.
    for (const roll of [0]) {
      expect(resolveConditionalDateOutfit(79, "date", state, scriptedRng([roll]))).toBe(23);
    }

    // And with the predicate failing the weight is back to RAND:3.
    st.CFLAG[CFLAG_ID.翌日来訪] = 0;
    expect(resolveConditionalDateOutfit(79, "date", state, scriptedRng([1]))).toBeUndefined();
  });

  it("reaches the resolver through applyDateOutfit when the bundle has no field", () => {
    setCharaDataTable(CHARA_DATA); // no entry for 90
    const state = withPartner(buildSeededGameState(), 90);
    const chara = state.charas[90]!;
    state.time.season = 1;

    expect(applyDateOutfit(state, 90, 1, scriptedRng([2]))).toBe(true);
    expect(chara.state.CFLAG[CFLAG_ID.基本服装SET]).toBe(outfitSetIdByName("生足美鈴套"));

    // A losing roll leaves her untouched, matching upstream's early return.
    const other = withPartner(buildSeededGameState(), 90);
    other.charas[90]!.state.EQUIP[EQUIP_SLOT.帽子] = 4;
    expect(applyDateOutfit(other, 90, 1, scriptedRng([0]))).toBe(false);
    expect(other.charas[90]!.state.EQUIP[EQUIP_SLOT.帽子]).toBe(4);
  });
});
