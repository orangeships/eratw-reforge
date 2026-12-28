// @vitest-environment node
import { describe, it, expect } from "vitest";
import { RESIDENCE_OPTIONS } from "./newgame-draft.js";
import {
  RESIDENCE_REGIONS,
  regionByMapName,
  type RegionMapKey,
} from "./residence-data.js";

const ALL_MAP_KEYS: readonly RegionMapKey[] = [
  "HAKUREI",
  "TEMPLE",
  "SATO",
  "KOUMAKAN",
  "TIKURIN",
  "FOREST",
  "MEIKAI",
  "SANROKU",
  "SUMMIT",
  "CHIREIDEN",
  "TUKI",
];

/** Maps `ResidenceOption.mapName` → expected `RegionMapKey`. */
const EXPECTED_REGION_BY_NAME: Readonly<Record<string, RegionMapKey>> = {
  博麗神社: "HAKUREI",
  命蓮寺: "TEMPLE",
  人間の里: "SATO",
  "霧之湖〜紅魔館": "KOUMAKAN",
  迷途竹林: "TIKURIN",
  魔法之森: "FOREST",
  冥界: "MEIKAI",
  "妖怪之山(山麓)": "SANROKU",
  "妖怪之山(山頂)": "SUMMIT",
  地底: "CHIREIDEN",
  月: "TUKI",
};

const EXPECTED_RESIDENTS_AND_GATHERING: Readonly<Record<string, {
  residentCharas: readonly number[];
  gathering: readonly string[] | null;
}>> = {
  博麗神社: { residentCharas: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 57, 71, 120, 158, 159, 166], gathering: ["镇守之森"] },
  命蓮寺: { residentCharas: [39, 40, 41, 55, 56, 69, 85, 86, 87, 88, 89, 90, 91, 92, 125], gathering: ["墓地"] },
  "人間の里": { residentCharas: [67, 70, 73, 80, 81, 82, 94, 95, 96, 134, 145, 160], gathering: null },
  "霧之湖〜紅魔館": { residentCharas: [13, 14, 15, 16, 20, 21, 22, 50, 54, 58, 59, 74, 93], gathering: ["湖畔(红魔馆)"] },
  迷途竹林: { residentCharas: [28, 52, 53, 61, 62, 63, 68, 72, 75, 114, 115, 116, 117, 118], gathering: ["斜角的竹林", "无名之丘", "太阳花田"] },
  魔法之森: { residentCharas: [11, 12, 17, 27, 44, 101, 121, 154], gathering: ["无缘冢", "菌菇群生地", "再思之道", "古木的大树"] },
  冥界: { residentCharas: [23, 24, 25, 26, 30, 66, 76, 127, 128, 130, 131, 132, 133, 143, 156, 157], gathering: ["彼岸", "八云邸玄关"] },
  "妖怪之山(山麓)": { residentCharas: [18, 19, 43, 51, 77, 78, 79, 97, 119, 135, 136, 153, 161, 162, 163, 164, 165], gathering: ["山道·通往沼泽之道", "玄武之泽", "山道·中腹", "大蛤蟆之池", "间歇泉地下中枢"] },
  "妖怪之山(山頂)": { residentCharas: [29, 31, 32, 33, 34, 35, 42, 65, 126, 129, 137, 138, 139, 140, 142], gathering: ["顶上", "瀑布背面", "湖畔（妖怪之山山顶）", "桃园", "虹龙洞"] },
  地底: { residentCharas: [36, 37, 38, 49, 60, 64, 83, 84, 152, 155], gathering: ["灼热地狱遗迹", "河岸（地底）", "竖井底部"] },
  月: { residentCharas: [98, 99, 100, 107, 108, 109, 110, 111, 112, 113], gathering: ["桃林～沙滩", "静海"] },
};

describe("RESIDENCE_REGIONS — player-selectable maps", () => {
  it("covers all 11 player-selectable main maps", () => {
    expect(RESIDENCE_REGIONS).toHaveLength(11);
    for (const key of ALL_MAP_KEYS) {
      expect(RESIDENCE_REGIONS.find((r) => r.mapKey === key), `missing mapKey ${key}`).toBeTruthy();
    }
  });

  it("each region's mapName matches a RESIDENCE_OPTIONS.mapName", () => {
    const optionMapNames = new Set(RESIDENCE_OPTIONS.map((o) => o.mapName));
    for (const region of RESIDENCE_REGIONS) {
      expect(
        optionMapNames.has(region.mapName),
        `${region.mapName} has no RESIDENCE_OPTIONS entry`,
      ).toBe(true);
    }
  });

  it("每个区域至少有 ≥1 个可住房间 (default 或 大家候補)", () => {
    // 上游 命蓮寺/紅魔館/冥界 的 `@DEFAULT_OWNER_{N}` 默认行 = 大家候補 同房
    // (例: 命蓮寺 default 119 = 白蓮 大家候補 119), 这种情况下 picker 只列 1 行,
    // ownerChara = 家主. 不强制要求 ownerChara=0 行.
    for (const region of RESIDENCE_REGIONS) {
      const candidates = RESIDENCE_OPTIONS.filter((o) => o.mapName === region.mapName);
      expect(
        candidates.length,
        `${region.mapName} should have ≥1 livable room option`,
      ).toBeGreaterThanOrEqual(1);
    }
  });

  it("regionByMapName returns the matching region", () => {
    for (const [mapName, expectedKey] of Object.entries(EXPECTED_REGION_BY_NAME)) {
      const r = regionByMapName(mapName);
      expect(r?.mapKey, `mapName ${mapName} → wrong region`).toBe(expectedKey);
    }
  });

  it("matches upstream MAP_住人 and GATHERING_SPOT data", () => {
    for (const [mapName, expected] of Object.entries(EXPECTED_RESIDENTS_AND_GATHERING)) {
      const region = regionByMapName(mapName);
      expect(region?.residentCharas, `${mapName} residents`).toEqual(expected.residentCharas);
      expect(region?.gathering, `${mapName} gathering`).toEqual(expected.gathering);
    }
  });
});

describe("RESIDENCE_OPTIONS — 大家候補 与 默认 全枚举", () => {
  it("每个选项都映射到 RESIDENCE_REGIONS 已存在的 mapName", () => {
    const regionNames = new Set(RESIDENCE_REGIONS.map((r) => r.mapName));
    for (const opt of RESIDENCE_OPTIONS) {
      expect(
        regionNames.has(opt.mapName),
        `${opt.value} → mapName ${opt.mapName} 不在 RESIDENCE_REGIONS 中`,
      ).toBe(true);
    }
  });

  it("chara 102 (神绮) 跳过 — charas.bundle 暂未收录", () => {
    const hasShinki = RESIDENCE_OPTIONS.some((o) => o.ownerChara === 102);
    expect(hasShinki, "chara 102 (神绮) 大家候補 跳过本批, 等 charas bundle 扩").toBe(false);
  });

  it("requiredTrust > 0 必须有对应 ownerChara (否则是漏写 居住必要信赖度)", () => {
    for (const o of RESIDENCE_OPTIONS) {
      if (o.requiredTrust > 0) {
        expect(
          o.ownerChara,
          `${o.value} has requiredTrust=${o.requiredTrust} but no ownerChara`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it("value 唯一", () => {
    const seen = new Set<string>();
    for (const o of RESIDENCE_OPTIONS) {
      expect(seen.has(o.value), `duplicate value: ${o.value}`).toBe(false);
      seen.add(o.value);
    }
  });
});
