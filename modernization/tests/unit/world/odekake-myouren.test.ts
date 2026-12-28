import { describe, expect, it } from "vitest";
import {
  ODEKAKE_ZONES_MYOUREN,
  myourenZoneOf,
  type MyourenZone,
} from "../../../runtime/world/odekake-myouren.js";

describe("odekake-myouren zone map (命蓮寺 mapId=1, ELSE base branch)", () => {
  it("has the 7 zone points in @ODEKAKEMAP_SETTING_1 SELECTCASE order", () => {
    expect(ODEKAKE_ZONES_MYOUREN.map((z) => z.zone)).toEqual<MyourenZone[]>([
      "地蔵小路",
      "倒垂的柳樹下",
      "命蓮寺境内",
      "命蓮寺方丈",
      "墓地",
      "神霊廟広場",
      "神霊廟道場",
    ]);
    expect(ODEKAKE_ZONES_MYOUREN.map((z) => z.region)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("decodes upstream 座標 (col*10+row) to 1-indexed grid cells", () => {
    const coord = (zone: MyourenZone) =>
      ODEKAKE_ZONES_MYOUREN.find((z) => z.zone === zone)!.coord;
    expect(coord("地蔵小路")).toEqual({ col: 5, row: 9 });
    expect(coord("倒垂的柳樹下")).toEqual({ col: 5, row: 8 });
    expect(coord("命蓮寺境内")).toEqual({ col: 2, row: 7 });
    expect(coord("命蓮寺方丈")).toEqual({ col: 3, row: 6 });
    expect(coord("墓地")).toEqual({ col: 1, row: 6 });
    expect(coord("神霊廟広場")).toEqual({ col: 8, row: 7 });
    expect(coord("神霊廟道場")).toEqual({ col: 8, row: 5 });
  });

  it("carries the @ODEKAKEMAP_SETTING_1 attribute flags", () => {
    const flags = (zone: MyourenZone) =>
      ODEKAKE_ZONES_MYOUREN.find((z) => z.zone === zone)!.flags;
    expect(flags("地蔵小路")).toEqual(["广阔", "お弁当", "路人"]);
    expect(flags("倒垂的柳樹下")).toEqual(["お弁当", "路人"]);
    expect(flags("命蓮寺境内")).toEqual(["广阔", "訓練", "路人"]);
    expect(flags("命蓮寺方丈")).toEqual(["屋内", "赏月"]);
    expect(flags("墓地")).toEqual([]);
    expect(flags("神霊廟広場")).toEqual(["广阔", "訓練", "路人"]);
    expect(flags("神霊廟道場")).toEqual(["屋内", "赏月"]);
  });

  it("each representative room is in the zone's memberRooms", () => {
    for (const z of ODEKAKE_ZONES_MYOUREN) {
      expect(z.memberRooms).toContain(z.representativeLocation);
    }
  });

  it("each non-DLC zone has a registered quick-move commandNo", () => {
    for (const z of ODEKAKE_ZONES_MYOUREN) {
      expect(z.quickMoveCommandNo).not.toBeNull();
    }
  });
});

describe("myourenZoneOf — port of @MAP_SEARCH_REPLACEMENT_1 (ELSE base)", () => {
  it("merges 命蓮寺 (root) + 境内 into the 命蓮寺境内 zone", () => {
    expect(myourenZoneOf("命蓮寺")).toBe("命蓮寺境内");
    expect(myourenZoneOf("命蓮寺:境内")).toBe("命蓮寺境内");
    expect(myourenZoneOf("命蓮寺:経蔵")).toBe("命蓮寺境内");
    expect(myourenZoneOf("命蓮寺:講堂")).toBe("命蓮寺境内");
    expect(myourenZoneOf("命蓮寺:梵鐘楼")).toBe("命蓮寺境内");
  });

  it("merges the 方丈 zone (本堂)", () => {
    expect(myourenZoneOf("命蓮寺:本堂")).toBe("命蓮寺方丈");
  });

  it("merges 墓地 and 地蔵小路 into their single-room zones", () => {
    expect(myourenZoneOf("命蓮寺:墓地")).toBe("墓地");
    expect(myourenZoneOf("命蓮寺:地蔵小路")).toBe("地蔵小路");
  });

  it("merges 霊廟:* rooms into the 神霊廟広場 zone", () => {
    expect(myourenZoneOf("霊廟:霊廟大門")).toBe("神霊廟広場");
    expect(myourenZoneOf("霊廟:霊廟広場")).toBe("神霊廟広場");
    expect(myourenZoneOf("霊廟:屠自古私室")).toBe("神霊廟広場");
    expect(myourenZoneOf("霊廟:布都私室")).toBe("神霊廟広場");
    expect(myourenZoneOf("霊廟:神子私室")).toBe("神霊廟広場");
    expect(myourenZoneOf("霊廟:鐘楼")).toBe("神霊廟広場");
  });

  it("merges 霊廟:道場 / 霊廟:客間 into the 神霊廟道場 zone", () => {
    expect(myourenZoneOf("霊廟:道場")).toBe("神霊廟道場");
    expect(myourenZoneOf("霊廟:客間")).toBe("神霊廟道場");
  });

  it("merges 霊廟:邪仙楼 into the 倒垂的柳樹下 zone", () => {
    expect(myourenZoneOf("霊廟:邪仙楼")).toBe("倒垂的柳樹下");
  });

  it("returns null for non-myouren locations", () => {
    expect(myourenZoneOf("神社:本堂")).toBeNull();
    expect(myourenZoneOf("人間之里:鈴奈庵")).toBeNull();
    expect(myourenZoneOf("")).toBeNull();
  });
});
