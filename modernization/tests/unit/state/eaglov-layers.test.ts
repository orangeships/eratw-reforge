import { describe, expect, it } from "vitest";
import {
  eaglovBodyIndex,
  eaglovBodySprites,
  eaglovFaceIndex,
  eaglovFaceParts,
  eaglovFaceSprites,
  eaglovFullIndex,
  type EagloVBodyInput,
} from "../../../runtime/state/eaglov-layers.js";

/**
 * 11 雾雨魔理沙的 sprite 名（取自 `resources/EagloV/EagloV_11.xml`），
 * 用来做 `RM_RESOURCECHECK` 的替身。
 */
const SPRITES_11 = new Set<string>([
  "EagloV11_裸躯_躯干",
  "EagloV11_裸胸_普乳",
  "EagloV11_裸胸_巨乳",
  "EagloV11_裸胸_爆乳",
  "EagloV11_裸腹_妊肚",
  "EagloV11_裸腹_爆乳_妊肚",
  "EagloV11_丁日_丁日",
  "EagloV11_胸罩",
  "EagloV11_胸罩_膨腹",
  "EagloV11_胸罩_普乳",
  "EagloV11_胸罩_巨乳",
  "EagloV11_胸罩_膨腹_巨乳",
  "EagloV11_胖次",
  "EagloV11_胖次_膨腹",
  "EagloV11_胖次_普乳",
  "EagloV11_胖次_巨乳",
  "EagloV11_胖次_膨腹_巨乳",
  "EagloV11_连体内衣_爆乳",
  "EagloV11_连体内衣_膨腹_爆乳",
  "EagloV11_连体内衣_兔女郎",
  "EagloV11_连体内衣_兔女郎_膨腹",
  "EagloV11_服躯_常服",
  "EagloV11_服躯_水手服",
  "EagloV11_服胸_常服_普乳",
  "EagloV11_服胸_常服_巨乳",
  "EagloV11_服胸_常服_爆乳",
  "EagloV11_服腹_常服_妊肚",
  "EagloV11_服腹_常服_爆乳_妊肚",
  "EagloV11_眉_常眉",
  "EagloV11_眉_皱眉",
  "EagloV11_眉_挑眉",
  "EagloV11_目_笑目",
  "EagloV11_目_单目",
  "EagloV11_目_白目",
  "EagloV11_目_暗目",
  "EagloV11_目_常目",
  "EagloV11_目_闭目",
  "EagloV11_口_闭口",
  "EagloV11_口_笑口",
  "EagloV11_口_撇口",
  "EagloV11_口_小口",
  "EagloV11_口_大口",
  "EagloV11_鼻_鼻",
]);

const has = (name: string): boolean => SPRITES_11.has(name);

function body(overrides: Partial<EagloVBodyInput> = {}): EagloVBodyInput {
  return {
    charaNum: 11,
    clothing: "裸",
    belly: "",
    bust: "普乳",
    penis: "",
    special: "",
    specialKind: 0,
    bareTorsoEffect: "",
    v2: false,
    has,
    ...overrides,
  };
}

describe("eaglov 体图合成顺序", () => {
  it("裸体：裸躯 → 裸胸 → 裸腹 → 丁日 → 裸躯特效", () => {
    expect(eaglovBodySprites(body())).toEqual(["EagloV11_裸躯_躯干", "EagloV11_裸胸_普乳"]);
    expect(
      eaglovBodySprites(body({ belly: "妊肚", penis: "丁日", bareTorsoEffect: "EagloV11_特效_X" })),
    ).toEqual([
      "EagloV11_裸躯_躯干",
      "EagloV11_裸胸_普乳",
      "EagloV11_裸腹_妊肚",
      "EagloV11_丁日_丁日",
      "EagloV11_特效_X",
    ]);
  });

  it("裸胸缺失时回退到无胸层（绝壁/贫乳）", () => {
    expect(eaglovBodySprites(body({ bust: "绝壁" }))).toEqual(["EagloV11_裸躯_躯干"]);
  });

  it("服：裸躯 → 裸躯特效 → 服躯 → 服胸 → 服腹（不画裸胸/裸腹/丁日）", () => {
    expect(eaglovBodySprites(body({ clothing: "服" }))).toEqual([
      "EagloV11_裸躯_躯干",
      "EagloV11_服躯_常服",
      "EagloV11_服胸_常服_普乳",
    ]);
  });

  it("服 + 妊肚：服腹回退链命中 服腹_常服_妊肚", () => {
    expect(eaglovBodySprites(body({ clothing: "服", belly: "妊肚" }))).toEqual([
      "EagloV11_裸躯_躯干",
      "EagloV11_服躯_常服",
      "EagloV11_服胸_常服_普乳",
      "EagloV11_服腹_常服_妊肚",
    ]);
  });

  it("内衣：胖次在前、胸罩在后；服装=胸罩 时丢掉胖次", () => {
    expect(eaglovBodySprites(body({ clothing: "内衣" }))).toEqual([
      "EagloV11_裸躯_躯干",
      "EagloV11_裸胸_普乳",
      "EagloV11_胖次_普乳",
      "EagloV11_胸罩_普乳",
    ]);
    expect(eaglovBodySprites(body({ clothing: "胸罩" }))).toEqual([
      "EagloV11_裸躯_躯干",
      "EagloV11_裸胸_普乳",
      "EagloV11_胸罩_普乳",
    ]);
    expect(eaglovBodySprites(body({ clothing: "胖次" }))).toEqual([
      "EagloV11_裸躯_躯干",
      "EagloV11_裸胸_普乳",
      "EagloV11_胖次_普乳",
    ]);
  });

  it("特殊内衣不支持膨腹时清空妊肚，后续裸躯/裸腹按无妊肚合成", () => {
    // 连体内衣_兔女郎 只有 `_膨腹` 与无后缀版本；两条路径都命中 `_膨腹`，
    // 而裸腹在缺少 `_膨腹` 专属图时按上游回退链落到 `裸腹_妊肚`。
    expect(
      eaglovBodySprites(
        body({ clothing: "内衣", belly: "膨腹", special: "兔女郎", specialKind: 2 }),
      ),
    ).toEqual([
      "EagloV11_裸躯_躯干",
      "EagloV11_裸胸_普乳",
      "EagloV11_裸腹_妊肚",
      "EagloV11_连体内衣_兔女郎_膨腹",
    ]);
    expect(
      eaglovBodySprites(
        body({ clothing: "内衣", belly: "妊肚", special: "兔女郎", specialKind: 2 }),
      ),
    ).toEqual([
      "EagloV11_裸躯_躯干",
      "EagloV11_裸胸_普乳",
      "EagloV11_裸腹_妊肚",
      "EagloV11_连体内衣_兔女郎_膨腹",
    ]);
  });

  it("EagloV2 下着：没有胸罩层时补裸胸，且裸躯特效排在最后", () => {
    expect(
      eaglovBodySprites(
        body({
          clothing: "胖次",
          v2: true,
          bareTorsoEffect: "EagloV11_特效_Y",
        }),
      ),
    ).toEqual([
      "EagloV11_裸躯_躯干",
      "EagloV11_胖次_普乳",
      "EagloV11_裸胸_普乳",
      "EagloV11_特效_Y",
    ]);
  });
});

describe("eaglov 表情差分", () => {
  it("通常 = 常眉/常目/闭口/鼻", () => {
    expect(eaglovFaceParts("通常")).toEqual({
      brow: "常眉",
      eye: "常目",
      mouth: "闭口",
      nose: "鼻",
    });
    expect(eaglovFaceSprites({ charaNum: 11, expression: "通常", has })).toEqual([
      "EagloV11_眉_常眉",
      "EagloV11_目_常目",
      "EagloV11_口_闭口",
      "EagloV11_鼻_鼻",
    ]);
  });

  it("未知表情不画任何部件（上游 CASEELSE）", () => {
    expect(eaglovFaceParts("不存在的表情")).toBeNull();
    expect(eaglovFaceSprites({ charaNum: 11, expression: "不存在的表情", has })).toEqual([]);
  });

  it("怒眉缺失回退皱眉；笑目/小口存在时不回退", () => {
    expect(eaglovFaceParts("坏心情")).toEqual({
      brow: "怒眉",
      eye: "暗目",
      mouth: "撇口",
      nose: "鼻",
    });
    expect(eaglovFaceSprites({ charaNum: 11, expression: "坏心情", has })).toEqual([
      "EagloV11_眉_皱眉",
      "EagloV11_目_暗目",
      "EagloV11_口_撇口",
      "EagloV11_鼻_鼻",
    ]);
  });

  it("睡眠口型固定取第一支（上游 RAND:2 的确定性替代）", () => {
    expect(eaglovFaceParts("睡眠")?.mouth).toBe("闭口");
  });
});

describe("eaglov 索引名", () => {
  it("体图 / 表情 / 全图索引与上游拼接规则一致", () => {
    expect(
      eaglovBodyIndex({
        charaNum: 11,
        belly: "",
        bust: "普乳",
        penis: "",
        clothing: "裸",
        special: "",
      }),
    ).toBe("EagloV体图__普乳__裸_11");
    expect(eaglovFaceIndex({ charaNum: 11, expression: "通常" })).toBe("EagloV表情_通常_11");
    expect(
      eaglovFullIndex({
        charaNum: 11,
        belly: "妊肚",
        bust: "巨乳",
        penis: "",
        clothing: "服",
        special: "水手服",
        expression: "笑顔",
      }),
    ).toBe("EagloV_妊肚_巨乳__服水手服_笑顔_11");
  });

  it("裸躯特效进索引名，避免上游的缓存碰撞", () => {
    expect(
      eaglovBodyIndex({
        charaNum: 23,
        belly: "",
        bust: "普乳",
        penis: "",
        clothing: "裸",
        special: "",
        bareTorsoEffect: "EagloV23_特效_通常手",
      }),
    ).toBe("EagloV体图__普乳__裸_23~EagloV23_特效_通常手");
  });

  it("特殊内衣的 kind 进索引名：两种 kind 画的是两套 sprite，不能共用一个名字", () => {
    const base = {
      charaNum: 11,
      belly: "",
      bust: "普乳",
      penis: "",
      clothing: "内衣" as const,
      special: "兔女郎",
    };
    expect(eaglovBodyIndex({ ...base, specialKind: 0 })).toBe("EagloV体图__普乳__内衣兔女郎_11");
    expect(eaglovBodyIndex({ ...base, specialKind: 1 })).toBe(
      "EagloV体图__普乳__内衣兔女郎_11~k1",
    );
    expect(eaglovBodyIndex({ ...base, specialKind: 2 })).toBe(
      "EagloV体图__普乳__内衣兔女郎_11~k2",
    );
  });
});
