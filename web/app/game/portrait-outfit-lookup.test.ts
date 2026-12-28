import { describe, expect, it } from "vitest";
import {
  portraitForOutfit,
  portraitForOutfitInPack,
  portraitOutfitTokens,
  type PortraitImageSource,
  type PortraitSource,
  type PortraitVariantPack,
} from "./portrait-expression.js";

/**
 * 换装选图的回归测试。
 *
 * 核心不变量只有一条，但它是「画错图」和「少画一张」的分界：
 * **绝不跨表示形式借图。** 上游只寻址一个 表示形式，找不到时的回退是
 * `%表示形式%_服_通常_NO`（`QOL_IMAGE.ERB:510`）——同包的普通立绘，
 * 而不是别的包的换装图。所以查不到必须返回 `undefined` 让上层退回普通立绘。
 */

const crop = (sprite: string): PortraitImageSource => ({
  sprite,
  src: "portraits/x.webp",
  rect: [0, 0, 10, 10],
});

const withVariants = (base: PortraitImageSource): PortraitImageSource => ({
  ...base,
  variants: { smile: crop(`${base.sprite}_笑顔`) },
});

const base: PortraitSource = {
  ...withVariants(crop("立絵_服_通常_1")),
  nude: withVariants(crop("立絵_裸_通常_1")),
  face: withVariants(crop("顔絵_服_通常_1")),
  outfits: {
    // 浴袍只有裸体版 —— 换装判定发生在 CHECK_NUDE 分支里
    浴袍: { standing: { naked: withVariants(crop("立絵_裸_浴袍_通常_1")) } },
    // 冬服两种都有，且是「服装在末尾」的命名形状
    冬服: {
      standing: {
        clothed: withVariants(crop("立絵_服_通常_1_冬服")),
        naked: withVariants(crop("立絵_裸_通常_1_冬服")),
      },
    },
  },
};

const pack1: PortraitVariantPack = {
  id: 1,
  label: "替换立绘包 1",
  standing: {
    ...withVariants(crop("別立ち_服_通常_10")),
    nude: withVariants(crop("別立ち_裸_通常_10")),
  },
  outfits: {
    バニー: { standing: { clothed: withVariants(crop("別立ち_服_バニー_通常_10")) } },
    下着: { standing: { clothed: withVariants(crop("別立ち_服_下着_通常_10")) } },
  },
};

const source: PortraitSource = { ...base, packs: [pack1] };

describe("portraitForOutfit —— 基包", () => {
  it("穿衣时取 clothed 栏", () => {
    expect(portraitForOutfit(source, "冬服", "standing", false)?.sprite)
      .toBe("立絵_服_通常_1_冬服");
  });

  it("裸体时取 naked 栏", () => {
    expect(portraitForOutfit(source, "冬服", "standing", true)?.sprite)
      .toBe("立絵_裸_通常_1_冬服");
  });

  it("只有裸体版的服装：穿衣时返回 undefined（不拿裸体冒充）", () => {
    // 这是 P0-B 那一类错的翻版：浴袍的图是裸体立绘，穿衣状态画上去就是裸体图
    expect(portraitForOutfit(source, "浴袍", "standing", false)).toBeUndefined();
    expect(portraitForOutfit(source, "浴袍", "standing", true)?.sprite)
      .toBe("立絵_裸_浴袍_通常_1");
  });

  it("不存在 / 未指定的 token 返回 undefined", () => {
    expect(portraitForOutfit(source, "セーラー服", "standing", false)).toBeUndefined();
    expect(portraitForOutfit(source, undefined, "standing", false)).toBeUndefined();
    expect(portraitForOutfit(undefined, "冬服", "standing", false)).toBeUndefined();
  });

  it("**不跨包借图**：基包没有 _バニー 就返回 undefined", () => {
    // 1 号包有 _バニー，基包没有。上游此时回退普通立绘，不会去翻别的包。
    expect(portraitForOutfit(source, "バニー", "standing", false)).toBeUndefined();
  });

  it("顔絵 维度独立取；没有顔絵换装时返回 undefined", () => {
    expect(portraitForOutfit(source, "冬服", "face", false)).toBeUndefined();
  });
});

describe("portraitForOutfitInPack —— 替换包", () => {
  it("取该包自己的换装图", () => {
    expect(portraitForOutfitInPack(source, pack1, "バニー", "standing", false)?.sprite)
      .toBe("別立ち_服_バニー_通常_10");
  });

  it("该包没有的 token 不回退去基包借", () => {
    // 冬服只在基包有。1 号包玩家不该看到基包的冬服图。
    expect(portraitForOutfitInPack(source, pack1, "冬服", "standing", false)).toBeUndefined();
  });

  it("pack 缺省时等价于查基包", () => {
    expect(portraitForOutfitInPack(source, undefined, "冬服", "standing", true)?.sprite)
      .toBe("立絵_裸_通常_1_冬服");
  });

  it("基包与 1 号包对同一 token 给出不同的图（证明没有串包）", () => {
    const fromBase = portraitForOutfitInPack(source, undefined, "下着", "standing", false);
    const fromPack = portraitForOutfitInPack(source, pack1, "下着", "standing", false);
    expect(fromBase).toBeUndefined();
    expect(fromPack?.sprite).toBe("別立ち_服_下着_通常_10");
  });
});

describe("portraitOutfitTokens", () => {
  it("基包与所有包的 token 合起来去重", () => {
    expect([...portraitOutfitTokens(source)].sort()).toEqual(["下着", "バニー", "冬服", "浴袍"].sort());
  });

  it("没有任何换装图时返回空数组", () => {
    expect(portraitOutfitTokens({ ...base, outfits: undefined, packs: undefined })).toEqual([]);
    expect(portraitOutfitTokens(undefined)).toEqual([]);
  });
});
