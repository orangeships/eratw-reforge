/**
 * Phase 7.1a — location predicates, pinned hand-computed from eraTW
 * `ROOMSETTING_0` (神社) + `ROOMSETTING_2` (人間の里) + `PLACE_拠点共通.ERB`
 * function bodies.
 */

import { describe, it, expect } from "vitest";
import {
  placeFlagsOf,
  hasLocationPlaceFlags,
  inHome,
  atOwnHome,
  atPlayerBase,
  inRoom,
  bathCheck,
  inToilet,
  placeSento,
  openPlace,
  outRoof,
  isGapGuest,
  intNoumin,
  mapKeyOf,
  sameMap,
} from "../../../runtime/world/location-predicates.js";
import {
  hasPlace,
  PLACE_BATH,
  PLACE_INDOOR,
  PLACE_PRIVATE,
  PLACE_BODY,
  PLACE_REST,
  PLACE_TRAINING,
  PLACE_WATER,
  PLACE_WIDE,
} from "../../../runtime/world/place-flags.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";

function makeState(masterLocation: string = "神社:居間"): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: masterLocation, state: emptyCharaSlotState() },
    charas: {},
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

describe("placeFlagsOf (ROOMSETTING transcription)", () => {
  it("神社:風呂 = 屋内|風呂|プライベート|身体測定", () => {
    const f = placeFlagsOf("神社:風呂");
    expect(hasPlace(f, PLACE_INDOOR)).toBe(true);
    expect(hasPlace(f, PLACE_BATH)).toBe(true);
    expect(hasPlace(f, PLACE_PRIVATE)).toBe(true);
    expect(hasPlace(f, PLACE_BODY)).toBe(true);
  });

  it("人間之里:貸切浴場 has 風呂 (a second bath location)", () => {
    expect(hasPlace(placeFlagsOf("人間之里:貸切浴場"), PLACE_BATH)).toBe(true);
  });

  it("loads generated ROOMSETTING flags for residences outside maps 0-4", () => {
    const bedroom = placeFlagsOf("白玉楼:空室");
    expect(hasPlace(bedroom, PLACE_INDOOR)).toBe(true);
    expect(hasPlace(bedroom, PLACE_REST)).toBe(true); // 被窝 auto-derivation
    expect(hasPlace(placeFlagsOf("白玉楼:風呂"), PLACE_BATH)).toBe(true);
    expect(hasPlace(placeFlagsOf("八云邸:八雲邸風呂"), PLACE_BATH)).toBe(true);
  });

  it("神社 side bath rooms P30/P39 have 風呂 (ROOMSETTING_0)", () => {
    expect(hasPlace(placeFlagsOf("神社:三妖精之家・風呂"), PLACE_BATH)).toBe(true);
    expect(hasPlace(placeFlagsOf("神社:夢幻遺跡・浴室"), PLACE_BATH)).toBe(true);
  });

  it("人間之里:銭湯 does NOT have 風呂 (PLACE_SENTO handles it)", () => {
    expect(hasPlace(placeFlagsOf("人間之里:銭湯"), PLACE_BATH)).toBe(false);
  });

  it("自宅 (ワンルーム) expands to a full private room", () => {
    const f = placeFlagsOf("自宅");
    expect(hasPlace(f, PLACE_INDOOR)).toBe(true);
    expect(hasPlace(f, PLACE_BATH)).toBe(false); // no bath
  });

  it("scene aliases preserve their upstream field-map flags", () => {
    const bamboo = placeFlagsOf("迷いの竹林");
    expect(hasPlace(bamboo, PLACE_WIDE)).toBe(true);
    expect(hasPlace(bamboo, PLACE_TRAINING)).toBe(true);
    const lake = placeFlagsOf("霧の湖");
    expect(hasPlace(lake, PLACE_WIDE)).toBe(true);
    expect(hasPlace(lake, PLACE_WATER)).toBe(true);
  });

  it.each([
    "魔法之森:菌菇群生地",
    "魔法之森:古木的大樹",
    "妖怪之山・山顶:守矢神社鳥居",
    "妖怪之山・山麓:猫之里",
    "妖怪之山・山麓:帚木",
    "圣域:圣域入口",
    "神社:夢幻遺跡・艦橋",
  ])("keeps explicit zero-bit ROOMSETTING rooms registered: %s", (location) => {
    expect(hasLocationPlaceFlags(location)).toBe(true);
    expect(placeFlagsOf(location)).toBe(0n);
  });
});

describe("inHome / explicit home predicates", () => {
  it("base-map rooms are in-home (神社0 / 命蓮寺1 / 人里2 / 紅魔館3, whole-map)", () => {
    expect(inHome("神社:風呂")).toBe(true);
    expect(inHome("人間之里:中央広場")).toBe(true);
    expect(inHome("自宅")).toBe(true);
    expect(inHome("命蓮寺:境内")).toBe(true);
    expect(inHome("霊廟")).toBe(true); // mapId1 — same base map as 命蓮寺
    expect(inHome("紅魔館:大廳")).toBe(true); // mapId3 — was wrongly excluded
    expect(inHome("霧之湖")).toBe(true); // mapId3 — the 紅魔館 map's lake area
  });
  it("field/お出掛け maps + unknown places are NOT in-home", () => {
    expect(inHome("迷途竹林:竹林入口")).toBe(false); // mapId4 field
    expect(inHome("永遠亭:玄関")).toBe(false); // mapId4 field
    expect(inHome("魔界:入口")).toBe(false); // no mapId → not a base
  });
  it("atPlayerBase follows the active master base for legacy fixtures", () => {
    expect(atPlayerBase(makeState("神社:居間"), 0)).toBe(true);
    expect(atPlayerBase(makeState("紅魔館:大廳"), 0)).toBe(true); // active MAIN_MAP
    expect(atPlayerBase(makeState("迷途竹林:竹林入口"), 0)).toBe(false);
  });
  it("treats the selected generated residential map as the player's base", () => {
    const state = makeState("饭纲丸邸:龙的卧室");
    state.homeLocation = "饭纲丸邸:龙的卧室";
    state.master.homeLocation = state.homeLocation;
    expect(inHome(state.master.location)).toBe(false); // raw upstream map range
    expect(atPlayerBase(state, 0)).toBe(true); // context-aware AT_HOME
    state.master.location = "迷途竹林:竹林入口";
    expect(atPlayerBase(state, 0)).toBe(false);
  });
  it("does not confuse an NPC's own residence with the player's base", () => {
    const state = makeState("神社:居間");
    state.homeLocation = "神社:居間";
    state.master.homeLocation = state.homeLocation;
    state.charas[1] = {
      charaNum: 1,
      location: "永遠亭:永琳私室",
      homeLocation: "永遠亭:永琳私室",
      state: emptyCharaSlotState(),
    };

    expect(atOwnHome(state, 1)).toBe(true);
    expect(atPlayerBase(state, 1)).toBe(false);

    state.charas[1]!.location = "神社:走廊";
    expect(atOwnHome(state, 1)).toBe(false);
    expect(atPlayerBase(state, 1)).toBe(true);
  });
});

describe("bathCheck (PLACE_拠点共通.ERB:265)", () => {
  it("神社:風呂 → true", () => {
    expect(bathCheck(makeState(), "神社:風呂")).toBe(true);
  });
  it("神社:三妖精之家・風呂 / 夢幻遺跡・浴室 → true", () => {
    expect(bathCheck(makeState(), "神社:三妖精之家・風呂")).toBe(true);
    expect(bathCheck(makeState(), "神社:夢幻遺跡・浴室")).toBe(true);
  });
  it("人間之里:貸切浴場 → true", () => {
    expect(bathCheck(makeState(), "人間之里:貸切浴場")).toBe(true);
  });
  it("generated residential baths in 冥界 → true", () => {
    expect(bathCheck(makeState(), "白玉楼:風呂")).toBe(true);
    expect(bathCheck(makeState(), "八云邸:八雲邸風呂")).toBe(true);
  });
  it("人間之里:銭湯 → false (銭湯 is PLACE_SENTO, not 場所_風呂)", () => {
    expect(bathCheck(makeState(), "人間之里:銭湯")).toBe(false);
  });
  it("神社:境内 → false (no bath)", () => {
    expect(bathCheck(makeState(), "神社:境内")).toBe(false);
  });
  it("field location → false", () => {
    expect(bathCheck(makeState(), "迷いの竹林")).toBe(false);
  });
});

describe("inToilet (PLACE_拠点共通.ERB:307)", () => {
  it("人間之里:公用廁所 → true", () => {
    expect(inToilet("人間之里:公用廁所")).toBe(true);
  });
  it("神社:風呂 → false (bath, not toilet)", () => {
    expect(inToilet("神社:風呂")).toBe(false);
  });
  it("a field map → false (not IN_HOME)", () => {
    expect(inToilet("迷いの竹林")).toBe(false);
  });
});

describe("placeSento (COMF432:378)", () => {
  it("人間之里:銭湯 → 2", () => {
    expect(placeSento("人間之里:銭湯")).toBe(2);
  });
  it("other locations → 0", () => {
    expect(placeSento("神社:風呂")).toBe(0);
    expect(placeSento("人間之里:中央広場")).toBe(0);
  });
});

describe("openPlace (PLACE_拠点共通.ERB:142)", () => {
  it("広阔 outdoor room → 2", () => {
    // 神社:境内 = 広阔|訓練, no 屋内 → inRoom 0 → 2
    expect(openPlace(makeState(), "神社:境内")).toBe(2);
  });
  it("人間之里:中央広場 (広阔, outdoor) → 2", () => {
    expect(openPlace(makeState(), "人間之里:中央広場")).toBe(2);
  });
  it("non-広阔 room → 0", () => {
    expect(openPlace(makeState(), "神社:居間")).toBe(0);
    expect(openPlace(makeState(), "自宅")).toBe(0);
  });
});

describe("outRoof (PLACE_拠点共通.ERB:105)", () => {
  it("indoor → 0", () => {
    expect(outRoof(makeState(), "神社:風呂")).toBe(0);
    expect(outRoof(makeState(), "神社:本堂")).toBe(0);
  });
  it("広阔 outdoor (no 屋内/屋根) → 1", () => {
    expect(outRoof(makeState(), "神社:境内")).toBe(1);
  });
  it("field (unmapped, not in-home) → 1 (roofless)", () => {
    expect(outRoof(makeState(), "迷いの竹林")).toBe(1);
  });
});

describe("inRoom (PLACE_拠点共通.ERB:73)", () => {
  it("屋内 (和室) → 1", () => {
    expect(inRoom(makeState(), "神社:風呂")).toBe(1);
  });
  it("outdoor base room → 0", () => {
    expect(inRoom(makeState(), "神社:境内")).toBe(0);
  });
  it("自宅 (ワンルーム→屋内) → 1", () => {
    expect(inRoom(makeState(), "自宅")).toBe(1);
  });
  it("generated residential rooms use their ROOMSETTING indoor flag", () => {
    expect(inRoom(makeState(), "白玉楼:空室")).toBe(1);
    expect(inRoom(makeState(), "白玉楼:風呂")).toBe(1);
  });
});

describe("mapKeyOf / sameMap", () => {
  it("same-prefix locations are on the same map", () => {
    expect(sameMap("神社:境内", "神社:風呂")).toBe(true);
  });
  it("different prefixes are different maps", () => {
    expect(sameMap("神社:境内", "人間之里:中央広場")).toBe(false);
  });
  it("mapKeyOf splits on colon", () => {
    expect(mapKeyOf("神社:風呂")).toBe("神社");
    expect(mapKeyOf("自宅")).toBe("自宅");
  });
});

describe("deferred predicates", () => {
  it("isGapGuest → false (CFLAG not modeled)", () => {
    expect(isGapGuest(makeState(), 0)).toBe(false);
  });
  it("intNoumin → null (地主 not modeled)", () => {
    expect(intNoumin(makeState(), 0, "場所ID")).toBeNull();
  });
});
