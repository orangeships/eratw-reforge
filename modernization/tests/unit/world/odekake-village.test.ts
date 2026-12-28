import { describe, expect, it } from "vitest";
import {
  ODEKAKE_ZONES,
  villageZoneOf,
  type VillageZone,
} from "../../../runtime/world/odekake-village.js";

describe("odekake-village zone map (人間の里 mapId=2, ELSE base branch)", () => {
  it("has the 7 zone points in @ODEKAKEMAP_SETTING_2 SELECTCASE order", () => {
    expect(ODEKAKE_ZONES.map((z) => z.zone)).toEqual<VillageZone[]>([
      "広場",
      "商家町",
      "呑屋小道",
      "寺子屋",
      "大衆浴場",
      "情人用宿屋",
      "長屋街",
    ]);
    expect(ODEKAKE_ZONES.map((z) => z.region)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("decodes upstream 座標 (col*10+row) to 1-indexed grid cells", () => {
    const coord = (zone: VillageZone) =>
      ODEKAKE_ZONES.find((z) => z.zone === zone)!.coord;
    expect(coord("広場")).toEqual({ col: 5, row: 5 }); // 55
    expect(coord("商家町")).toEqual({ col: 7, row: 5 }); // 75
    expect(coord("呑屋小道")).toEqual({ col: 5, row: 7 }); // 57
    expect(coord("寺子屋")).toEqual({ col: 7, row: 3 }); // 73
    expect(coord("大衆浴場")).toEqual({ col: 7, row: 7 }); // 77
    expect(coord("情人用宿屋")).toEqual({ col: 2, row: 4 }); // 24
    expect(coord("長屋街")).toEqual({ col: 3, row: 7 }); // 37
  });

  it("carries the @ODEKAKEMAP_SETTING_2 attribute flags", () => {
    const flags = (zone: VillageZone) =>
      ODEKAKE_ZONES.find((z) => z.zone === zone)!.flags;
    expect(flags("大衆浴場")).toEqual(["屋内", "風呂", "身体測定", "路人"]);
    expect(flags("情人用宿屋")).toEqual(["被窝", "屋内", "休憩"]);
    expect(flags("寺子屋")).toEqual(["屋内", "赏月", "休憩", "勉強", "路人"]);
  });

  it("each quick-move commandNo lands on its representative room", () => {
    // pins the @MAP_SEARCH_REPLACEMENT consistency: the rep room of every
    // zone must itself merge back into that zone.
    for (const z of ODEKAKE_ZONES) {
      expect(z.memberRooms).toContain(z.representativeLocation);
      expect(villageZoneOf(z.representativeLocation)).toBe(z.zone);
    }
  });

  it("uses the registered village-move commandNos (fixes 12009 mislabel + adds 呑屋小道)", () => {
    const cmd = (zone: VillageZone) =>
      ODEKAKE_ZONES.find((z) => z.zone === zone)!.quickMoveCommandNo;
    expect(cmd("広場")).toBe(12004); // 中央広場
    expect(cmd("商家町")).toBe(12037); // 鈴奈庵 (was wrongly 12009→西大街)
    expect(cmd("呑屋小道")).toBe(12025); // 酒屋 (newly surfaced 7th zone)
    expect(cmd("寺子屋")).toBe(12043);
    expect(cmd("大衆浴場")).toBe(12045);
    expect(cmd("情人用宿屋")).toBe(12075);
    expect(cmd("長屋街")).toBe(12029); // 長屋前
  });
});

describe("villageZoneOf — port of @MAP_SEARCH_REPLACEMENT_2 (ELSE base)", () => {
  it("merges the named-zone rooms", () => {
    expect(villageZoneOf("人間之里:鈴奈庵")).toBe("商家町");
    expect(villageZoneOf("人間之里:花屋")).toBe("商家町");
    expect(villageZoneOf("人間之里:八百屋")).toBe("商家町");
    expect(villageZoneOf("人間之里:酒屋")).toBe("呑屋小道");
    expect(villageZoneOf("人間之里:美宵的房間")).toBe("呑屋小道");
    expect(villageZoneOf("人間之里:寺子屋")).toBe("寺子屋");
    expect(villageZoneOf("人間之里:慧音宅")).toBe("寺子屋");
    expect(villageZoneOf("人間之里:銭湯")).toBe("大衆浴場");
    expect(villageZoneOf("人間之里:貸切浴場")).toBe("大衆浴場");
    expect(villageZoneOf("人間之里:情人用宿屋")).toBe("情人用宿屋");
  });

  it("merges P201..P207 + landmarks into 広場 (P206西大街 is RANGE, not 長屋街)", () => {
    expect(villageZoneOf("人間之里")).toBe("広場"); // P201 gate root
    expect(villageZoneOf("人間之里:中央広場")).toBe("広場");
    expect(villageZoneOf("人間之里:南大街")).toBe("広場");
    expect(villageZoneOf("人間之里:西大街")).toBe("広場"); // P206 — oracle fix
    expect(villageZoneOf("人間之里:龍神像")).toBe("広場");
    expect(villageZoneOf("人間之里:甜品店")).toBe("広場");
    expect(villageZoneOf("人間之里:警察署")).toBe("広場");
    expect(villageZoneOf("人間之里:小兎姫私室")).toBe("広場");
  });

  it("falls through to 長屋街 for any other village room (CASEELSE)", () => {
    expect(villageZoneOf("人間之里:長屋前")).toBe("長屋街");
    expect(villageZoneOf("人間之里:稗田邸")).toBe("長屋街");
    expect(villageZoneOf("人間之里:阿求私室")).toBe("長屋街");
    expect(villageZoneOf("人間之里:蓮子的房間")).toBe("長屋街");
    expect(villageZoneOf("人間之里:麟的房间")).toBe("長屋街");
    expect(villageZoneOf("人間之里:空的部屋(243)")).toBe("長屋街");
  });

  it("returns null for non-village locations", () => {
    expect(villageZoneOf("神社")).toBeNull();
    expect(villageZoneOf("神社:本堂")).toBeNull();
    expect(villageZoneOf("自宅")).toBeNull();
    expect(villageZoneOf("")).toBeNull();
  });
});
