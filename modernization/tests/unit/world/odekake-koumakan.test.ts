import { describe, expect, it } from "vitest";
import {
  ODEKAKE_ZONES_KOUMAKAN,
  koumakanZoneOf,
  type KoumakanZone,
} from "../../../runtime/world/odekake-koumakan.js";

describe("odekake-koumakan zone map (紅魔館 mapId=3, ELSE base branch)", () => {
  it("has the 8 zone points in @ODEKAKEMAP_SETTING_3 SELECTCASE order", () => {
    expect(ODEKAKE_ZONES_KOUMAKAN.map((z) => z.zone)).toEqual<KoumakanZone[]>([
      "霧之湖",
      "冰造的小雪屋",
      "廃洋館",
      "正門",
      "大廳",
      "食堂",
      "大図書館",
      "地下室",
    ]);
    expect(ODEKAKE_ZONES_KOUMAKAN.map((z) => z.region)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("decodes upstream 座標 (col*10+row) to 1-indexed grid cells", () => {
    const coord = (zone: KoumakanZone) =>
      ODEKAKE_ZONES_KOUMAKAN.find((z) => z.zone === zone)!.coord;
    expect(coord("霧之湖")).toEqual({ col: 4, row: 9 });
    expect(coord("冰造的小雪屋")).toEqual({ col: 6, row: 9 });
    expect(coord("廃洋館")).toEqual({ col: 2, row: 8 });
    expect(coord("正門")).toEqual({ col: 4, row: 7 });
    expect(coord("大廳")).toEqual({ col: 4, row: 6 });
    expect(coord("食堂")).toEqual({ col: 3, row: 5 });
    expect(coord("大図書館")).toEqual({ col: 5, row: 6 });
    expect(coord("地下室")).toEqual({ col: 7, row: 5 });
  });

  it("carries the @ODEKAKEMAP_SETTING_3 attribute flags", () => {
    const flags = (zone: KoumakanZone) =>
      ODEKAKE_ZONES_KOUMAKAN.find((z) => z.zone === zone)!.flags;
    expect(flags("霧之湖")).toEqual(["广阔", "訓練", "打水", "お弁当"]);
    expect(flags("冰造的小雪屋")).toEqual(["屋内", "洋室"]);
    expect(flags("廃洋館")).toEqual(["屋内", "洋室"]);
    expect(flags("正門")).toEqual([]);
    expect(flags("大廳")).toEqual(["屋内", "洋室", "赏月", "广阔", "路人"]);
    expect(flags("食堂")).toEqual([
      "屋内",
      "洋室",
      "赏月",
      "厨房",
      "广阔",
      "休憩",
      "路人",
    ]);
    expect(flags("大図書館")).toEqual(["屋内", "洋室", "休憩", "勉強"]);
    expect(flags("地下室")).toEqual(["屋内", "洋室"]);
  });

  it("each representative room is in the zone's memberRooms", () => {
    for (const z of ODEKAKE_ZONES_KOUMAKAN) {
      expect(z.memberRooms).toContain(z.representativeLocation);
    }
  });
});

describe("koumakanZoneOf — port of @MAP_SEARCH_REPLACEMENT_3 (ELSE base)", () => {
  it("merges 紅魔館 root + 守衛小屋 into the 正門 zone", () => {
    expect(koumakanZoneOf("紅魔館")).toBe("正門");
    expect(koumakanZoneOf("紅魔館:守衛小屋")).toBe("正門");
  });

  it("merges 霧之湖 outdoor rooms into the 霧之湖 zone", () => {
    expect(koumakanZoneOf("霧之湖:湖畔")).toBe("霧之湖");
    expect(koumakanZoneOf("霧之湖:霧之湖")).toBe("霧之湖");
    expect(koumakanZoneOf("霧之湖:大妖精の棲家")).toBe("霧之湖");
  });

  it("separates 冰造的小雪屋 (frozen huts) from 霧之湖", () => {
    expect(koumakanZoneOf("霧之湖:琪露諾的冰屋")).toBe("冰造的小雪屋");
    expect(koumakanZoneOf("霧之湖:蕾蒂的冰屋")).toBe("冰造的小雪屋");
  });

  it("merges 廃洋館:* into the 廃洋館 zone", () => {
    expect(koumakanZoneOf("廃洋館:廃洋館・入口")).toBe("廃洋館");
    expect(koumakanZoneOf("廃洋館:廃洋館・大廳")).toBe("廃洋館");
    expect(koumakanZoneOf("廃洋館:露娜薩私室")).toBe("廃洋館");
    expect(koumakanZoneOf("廃洋館:莉莉卡私室")).toBe("廃洋館");
  });

  it("merges 紅魔館 2F + 1F corridor into the 大廳 zone", () => {
    expect(koumakanZoneOf("紅魔館:大廳")).toBe("大廳");
    expect(koumakanZoneOf("紅魔館:東陽台")).toBe("大廳");
    expect(koumakanZoneOf("紅魔館:會客廳")).toBe("大廳");
    expect(koumakanZoneOf("紅魔館:咲夜私室")).toBe("大廳");
    expect(koumakanZoneOf("紅魔館:蕾米莉亜私室")).toBe("大廳");
    expect(koumakanZoneOf("紅魔館:一層廁所")).toBe("大廳");
  });

  it("merges 紅魔館 kitchen / library into the 食堂 zone", () => {
    expect(koumakanZoneOf("紅魔館:食堂")).toBe("食堂");
    expect(koumakanZoneOf("紅魔館:厨房")).toBe("食堂");
  });

  it("merges 図書館 + 帕秋莉 into the 大図書館 zone", () => {
    expect(koumakanZoneOf("紅魔館:図書館")).toBe("大図書館");
    expect(koumakanZoneOf("紅魔館:帕秋莉私室")).toBe("大図書館");
  });

  it("merges 紅魔館 地下 into the 地下室 zone", () => {
    expect(koumakanZoneOf("紅魔館:地下走廊")).toBe("地下室");
    expect(koumakanZoneOf("紅魔館:倉庫")).toBe("地下室");
    expect(koumakanZoneOf("紅魔館:地下室")).toBe("地下室");
    expect(koumakanZoneOf("紅魔館:使用人部屋")).toBe("地下室");
    expect(koumakanZoneOf("紅魔館:小悪魔私室")).toBe("地下室");
  });

  it("returns null for non-koumakan locations", () => {
    expect(koumakanZoneOf("神社:本堂")).toBeNull();
    expect(koumakanZoneOf("命蓮寺:境内")).toBeNull();
    expect(koumakanZoneOf("迷途竹林:斜角的竹林")).toBeNull();
    expect(koumakanZoneOf("")).toBeNull();
  });
});
