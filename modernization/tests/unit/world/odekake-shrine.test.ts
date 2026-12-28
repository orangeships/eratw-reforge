import { describe, expect, it } from "vitest";
import {
  ODEKAKE_ZONES_SHRINE,
  shrineZoneOf,
  type ShrineZone,
} from "../../../runtime/world/odekake-shrine.js";

describe("odekake-shrine zone map (博麗神社 mapId=0, ELSE base branch)", () => {
  it("has the 7 zone points in @ODEKAKEMAP_SETTING_0 SELECTCASE order", () => {
    expect(ODEKAKE_ZONES_SHRINE.map((z) => z.zone)).toEqual<ShrineZone[]>([
      "桜花道的鳥居",
      "神社境内",
      "神社本堂",
      "神社走廊",
      "妖精的大樹",
      "夢幻遺跡",
      "大别墅",
    ]);
    expect(ODEKAKE_ZONES_SHRINE.map((z) => z.region)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("decodes upstream 座標 (col*10+row) to 1-indexed grid cells", () => {
    const coord = (zone: ShrineZone) =>
      ODEKAKE_ZONES_SHRINE.find((z) => z.zone === zone)!.coord;
    expect(coord("桜花道的鳥居")).toEqual({ col: 4, row: 9 });
    expect(coord("神社境内")).toEqual({ col: 4, row: 8 });
    expect(coord("神社本堂")).toEqual({ col: 4, row: 7 });
    expect(coord("神社走廊")).toEqual({ col: 4, row: 5 });
    expect(coord("妖精的大樹")).toEqual({ col: 1, row: 6 });
    expect(coord("夢幻遺跡")).toEqual({ col: 8, row: 8 });
    expect(coord("大别墅")).toEqual({ col: 9, row: 9 });
  });

  it("carries the @ODEKAKEMAP_SETTING_0 attribute flags", () => {
    const flags = (zone: ShrineZone) =>
      ODEKAKE_ZONES_SHRINE.find((z) => z.zone === zone)!.flags;
    expect(flags("桜花道的鳥居")).toEqual(["お弁当"]);
    expect(flags("神社境内")).toEqual(["广阔", "訓練"]);
    expect(flags("神社本堂")).toEqual(["屋内"]);
    expect(flags("神社走廊")).toEqual(["屋内", "赏月", "休憩"]);
    expect(flags("妖精的大樹")).toEqual(["屋内", "洋室", "赏月"]);
    expect(flags("夢幻遺跡")).toEqual(["屋内", "洋室", "勉強"]);
    expect(flags("大别墅")).toEqual(["屋内", "勉強", "休憩"]);
  });

  it("each representative room is in the zone's memberRooms (DLC除外)", () => {
    for (const z of ODEKAKE_ZONES_SHRINE) {
      if (z.zone === "大别墅") continue; // DLC content, memberRooms empty
      expect(z.memberRooms).toContain(z.representativeLocation);
    }
  });

  it("the 大别墅 zone is preserved with empty memberRooms (DLC content)", () => {
    const villa = ODEKAKE_ZONES_SHRINE.find((z) => z.zone === "大别墅")!;
    expect(villa.memberRooms).toEqual([]);
    expect(villa.quickMoveCommandNo).toBeNull();
  });

  it("each non-DLC zone has a registered quick-move commandNo", () => {
    for (const z of ODEKAKE_ZONES_SHRINE) {
      if (z.zone === "大别墅") continue;
      expect(z.quickMoveCommandNo).not.toBeNull();
    }
  });
});

describe("shrineZoneOf — port of @MAP_SEARCH_REPLACEMENT_0 (ELSE base)", () => {
  it("merges the 桜花道的鳥居 zone (outdoor entry)", () => {
    expect(shrineZoneOf("神社:鳥居")).toBe("桜花道的鳥居");
    expect(shrineZoneOf("神社:参道")).toBe("桜花道的鳥居");
    expect(shrineZoneOf("神社:鎮守之森")).toBe("桜花道的鳥居");
  });

  it("merges the 神社境内 zone (broad + training outdoor)", () => {
    expect(shrineZoneOf("神社:境内")).toBe("神社境内");
    expect(shrineZoneOf("神社:庭")).toBe("神社境内");
    expect(shrineZoneOf("神社:賽銭箱")).toBe("神社境内");
    expect(shrineZoneOf("神社:大广场")).toBe("神社境内");
  });

  it("merges the 神社本堂 zone (indoor hondou)", () => {
    expect(shrineZoneOf("神社:本堂")).toBe("神社本堂");
    expect(shrineZoneOf("神社:庫房")).toBe("神社本堂");
  });

  it("merges the 神社走廊 zone (corridor + indoor resting)", () => {
    expect(shrineZoneOf("神社:走廊")).toBe("神社走廊");
    expect(shrineZoneOf("神社:居間")).toBe("神社走廊");
    expect(shrineZoneOf("神社:土間")).toBe("神社走廊");
    expect(shrineZoneOf("神社:脱衣所")).toBe("神社走廊");
  });

  it("merges the 妖精的大樹 zone (fairy western rooms)", () => {
    expect(shrineZoneOf("神社:三妖精之家・大廳")).toBe("妖精的大樹");
    expect(shrineZoneOf("神社:三妖精之家・廚房")).toBe("妖精的大樹");
    expect(shrineZoneOf("神社:三妖精之家・風呂")).toBe("妖精的大樹");
    expect(shrineZoneOf("神社:三妖精之家・二階廊下")).toBe("妖精的大樹");
    expect(shrineZoneOf("神社:桑尼私室")).toBe("妖精的大樹");
    expect(shrineZoneOf("神社:露娜私室")).toBe("妖精的大樹");
    expect(shrineZoneOf("神社:斯塔私室")).toBe("妖精的大樹");
    expect(shrineZoneOf("神社:三妖精之家・地下室")).toBe("妖精的大樹");
  });

  it("merges the 夢幻遺跡 zone (mugen-iseki all rooms)", () => {
    expect(shrineZoneOf("神社:夢幻遺跡前")).toBe("夢幻遺跡");
    expect(shrineZoneOf("神社:夢幻遺跡・一階通路")).toBe("夢幻遺跡");
    expect(shrineZoneOf("神社:夢幻遺跡・食堂兼談話室")).toBe("夢幻遺跡");
    expect(shrineZoneOf("神社:夢幻遺跡・艦橋")).toBe("夢幻遺跡");
    expect(shrineZoneOf("神社:夢美私室")).toBe("夢幻遺跡");
    expect(shrineZoneOf("神社:千百合私室")).toBe("夢幻遺跡");
  });

  it("returns null for the 大别墅 zone (DLC content, no built rooms)", () => {
    // No modern location maps to 大别墅 — the function correctly returns null
    // for any non-zone input, but the zone object itself is preserved.
    const villa = ODEKAKE_ZONES_SHRINE.find((z) => z.zone === "大别墅")!;
    expect(villa.zone).toBe("大别墅");
    expect(shrineZoneOf("神社:大别墅")).toBeNull();
  });

  it("returns null for non-shrine locations", () => {
    expect(shrineZoneOf("人間之里:鈴奈庵")).toBeNull();
    expect(shrineZoneOf("命蓮寺:境内")).toBeNull();
    expect(shrineZoneOf("")).toBeNull();
  });
});
