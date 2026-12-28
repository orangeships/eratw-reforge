import { describe, expect, it } from "vitest";
import {
  ODEKAKE_ZONES_TIKURIN,
  tikurinZoneOf,
  type TikurinZone,
} from "../../../runtime/world/odekake-tikurin.js";

describe("odekake-tikurin zone map (永遠亭 mapId=4, ELSE base branch)", () => {
  it("has the 9 zone points in @ODEKAKEMAP_SETTING_4 SELECTCASE order", () => {
    expect(ODEKAKE_ZONES_TIKURIN.map((z) => z.zone)).toEqual<TikurinZone[]>([
      "竹林入口",
      "迷失的小道",
      "斜角的竹林",
      "兎的洞穴",
      "永遠亭",
      "無名之丘",
      "太陽花田",
      "永遠亭的内院",
      "夢幻館",
    ]);
    expect(ODEKAKE_ZONES_TIKURIN.map((z) => z.region)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("decodes upstream 座標 (col*10+row) to 1-indexed grid cells", () => {
    const coord = (zone: TikurinZone) =>
      ODEKAKE_ZONES_TIKURIN.find((z) => z.zone === zone)!.coord;
    expect(coord("竹林入口")).toEqual({ col: 3, row: 9 });
    expect(coord("迷失的小道")).toEqual({ col: 4, row: 8 });
    expect(coord("斜角的竹林")).toEqual({ col: 2, row: 7 });
    expect(coord("兎的洞穴")).toEqual({ col: 1, row: 7 });
    expect(coord("永遠亭")).toEqual({ col: 3, row: 4 });
    expect(coord("無名之丘")).toEqual({ col: 6, row: 9 });
    expect(coord("太陽花田")).toEqual({ col: 6, row: 7 });
    expect(coord("永遠亭的内院")).toEqual({ col: 3, row: 3 });
    expect(coord("夢幻館")).toEqual({ col: 6, row: 4 });
  });

  it("carries the @ODEKAKEMAP_SETTING_4 attribute flags", () => {
    const flags = (zone: TikurinZone) =>
      ODEKAKE_ZONES_TIKURIN.find((z) => z.zone === zone)!.flags;
    expect(flags("竹林入口")).toEqual([]);
    expect(flags("迷失的小道")).toEqual([]);
    expect(flags("斜角的竹林")).toEqual([]);
    expect(flags("兎的洞穴")).toEqual(["屋根"]);
    expect(flags("永遠亭")).toEqual(["身体測定", "屋内", "赏月", "休憩", "路人"]);
    expect(flags("無名之丘")).toEqual(["广阔", "お弁当"]);
    expect(flags("太陽花田")).toEqual(["广阔", "お弁当"]);
    expect(flags("永遠亭的内院")).toEqual(["屋内", "赏月"]);
    expect(flags("夢幻館")).toEqual(["屋内", "洋室"]);
  });

  it("each representative room is in the zone's memberRooms", () => {
    for (const z of ODEKAKE_ZONES_TIKURIN) {
      expect(z.memberRooms).toContain(z.representativeLocation);
    }
  });
});

describe("tikurinZoneOf — port of @MAP_SEARCH_REPLACEMENT_4 (ELSE base)", () => {
  it("merges 迷途竹林 (root) into 迷失的小道", () => {
    expect(tikurinZoneOf("迷途竹林")).toBe("迷失的小道");
    expect(tikurinZoneOf("迷途竹林:迷失的小道")).toBe("迷失的小道");
  });

  it("separates bamboo single-room zones", () => {
    expect(tikurinZoneOf("迷途竹林:斜角的竹林")).toBe("斜角的竹林");
    expect(tikurinZoneOf("迷途竹林:兎的洞穴")).toBe("兎的洞穴");
    expect(tikurinZoneOf("迷途竹林:無名之丘")).toBe("無名之丘");
    expect(tikurinZoneOf("迷途竹林:太陽花田")).toBe("太陽花田");
  });

  it("merges 竹林入口 into its single-room zone", () => {
    expect(tikurinZoneOf("永遠亭:永遠亭入口")).toBe("竹林入口");
  });

  it("merges all 永遠亭 main-body rooms into 永遠亭 zone", () => {
    expect(tikurinZoneOf("永遠亭:廊下")).toBe("永遠亭");
    expect(tikurinZoneOf("永遠亭:診察室")).toBe("永遠亭");
    expect(tikurinZoneOf("永遠亭:配药室")).toBe("永遠亭");
    expect(tikurinZoneOf("永遠亭:待合室")).toBe("永遠亭");
    expect(tikurinZoneOf("永遠亭:厠")).toBe("永遠亭");
    expect(tikurinZoneOf("永遠亭:風呂")).toBe("永遠亭");
    expect(tikurinZoneOf("永遠亭:廚房")).toBe("永遠亭");
    expect(tikurinZoneOf("永遠亭:居間")).toBe("永遠亭");
    expect(tikurinZoneOf("永遠亭:大廳")).toBe("永遠亭");
    expect(tikurinZoneOf("永遠亭:走廊")).toBe("永遠亭");
  });

  it("separates 永遠亭 内院 from the main 永遠亭 zone", () => {
    expect(tikurinZoneOf("永遠亭:内院")).toBe("永遠亭的内院");
  });

  it("merges 夢幻館 all rooms into the 夢幻館 zone", () => {
    expect(tikurinZoneOf("夢幻館:玄関")).toBe("夢幻館");
    expect(tikurinZoneOf("夢幻館:大堂")).toBe("夢幻館");
    expect(tikurinZoneOf("夢幻館:幽香私室")).toBe("夢幻館");
    expect(tikurinZoneOf("夢幻館:夢月私室")).toBe("夢幻館");
    expect(tikurinZoneOf("夢幻館:幻月私室")).toBe("夢幻館");
    expect(tikurinZoneOf("夢幻館:艾麗私室")).toBe("夢幻館");
    expect(tikurinZoneOf("夢幻館:胡桃私室")).toBe("夢幻館");
  });

  it("returns null for non-tikurin locations", () => {
    expect(tikurinZoneOf("神社:本堂")).toBeNull();
    expect(tikurinZoneOf("命蓮寺:境内")).toBeNull();
    expect(tikurinZoneOf("人間之里:鈴奈庵")).toBeNull();
    expect(tikurinZoneOf("")).toBeNull();
  });
});
