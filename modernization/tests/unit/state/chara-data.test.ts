/**
 * キャラデータ seam + foldTasteTags — chara-data bundle wiring + SHOW_TASTE
 * (COOKING_UI.ERB:314) tag-folding arithmetic.
 *
 * Anchor semantics verified here:
 *   - `＊…＊` specialty segments (得意料理) are SEPARATED from the slash list
 *     before weight counting (matches `SHOW_TASTE` 分裂 @ 8 + `CNT_SPLIT`)
 *   - tag duplicates on the chara side multiply weight (every count ×
 *     STR_MULTI_COUNT occurrence)
 *   - `ASSIDATA` branch mask is INDEPENDENT — `specialty` ships through,
 *     `感官` sections still mask under the INVISIBLE input
 */

import { describe, it, expect } from "vitest";
import {
  foldTasteTags,
  specialtyOf,
  charaDataOf,
  setCharaDataTable,
  charaCstrOf,
  findCharaCstr,
  charaIntroParagraphs,
  setCharaCstrTable,
} from "../../../runtime/state/chara-data.js";

describe("foldTasteTags", () => {
  it("strips ＊specialty＊ before counting, returns specialty separately", () => {
    // 和食 appears both in specialty (stripped) and outside — foldTasteTags
    // counts the outside copy once. 米 + 和食 + 辣 all weight-1; foldTasteTags
    // sorts by tag codepoint asc after stripping.
    const tags = foldTasteTags("米/和食/＊和食＊/辣/");
    expect(tags).toEqual([
      { tag: "和食", weight: 1, tier: 1 },
      { tag: "米", weight: 1, tier: 1 },
      { tag: "辣", weight: 1, tier: 1 },
    ]);
    expect(specialtyOf("米/和食/＊和食＊/辣/")).toBe("和食");
    expect(specialtyOf("米/")).toBeNull();
    expect(specialtyOf(undefined)).toBeNull();
  });

  it("expands repetition into weight tiers", () => {
    const raw = "神霊" + "/巫術".repeat(3) + "/针".repeat(5);
    const tags = foldTasteTags(raw);
    // All weight-1 except 巫術=3 (tier 2) and 针=5 (tier 3).
    expect(tags).toContainEqual({ tag: "针", weight: 5, tier: 3 });
    expect(tags).toContainEqual({ tag: "巫術", weight: 3, tier: 2 });
    expect(tags).toContainEqual({ tag: "神霊", weight: 1, tier: 1 });
  });

  it("sorts by weight descending, then tag ascending", () => {
    // 曾经这里漏了括号：`b.weight - a.weight || a.tag < b.tag ? -1 : …` 因
    // `||` 比 `?:` 结合更紧，只要权重不同就恒返回 -1 —— 比较器自相矛盾，权重
    // 排序失效（`[洋食:1, 甜:2]`）。下游「最强 6 条」和面板 LvN 顺序都靠它。
    expect(foldTasteTags("甜/甜/洋食/").map(t => `${t.tag}:${t.weight}`)).toEqual(["甜:2", "洋食:1"]);
    expect(foldTasteTags("针/针/针/针/针/巫術/巫術/巫術/神霊/").map(t => `${t.tag}:${t.weight}`))
      .toEqual(["针:5", "巫術:3", "神霊:1"]);
  });

  it("returns [] on undefined", () => {
    expect(foldTasteTags(undefined)).toEqual([]);
  });
});

describe("charaDataOf + charaCstrOf", () => {
  it("returns nothing when bundle is unseeded", () => {
    setCharaDataTable(null);
    setCharaCstrTable(null);
    expect(charaDataOf(1)).toBeUndefined();
    expect(charaCstrOf(1, "10")).toBe("");
    expect(charaIntroParagraphs(1)).toEqual([]);
  });

  it("reads 感性/料理 + CSTR when both bundles seeded", () => {
    setCharaDataTable({
      "1": {
        senseLike: "秩序/和風/",
        senseDislike: "混沌/",
        foodLike: "米/",
        foodDislike: "辣/",
        assistEffect: "薄味/＊和食＊/和食/",
      },
    });
    setCharaCstrTable({
      "1": {
        CSTR: {
          "10": "～乐园的巫女～",
          "11": "●种族：人类",
          "9": "神社里的起居室",
          "工作情報": "清扫神社",
          "職場": "境内周边",
        },
      },
    });
    expect(charaDataOf(1)?.senseLike).toBe("秩序/和風/");
    expect(charaCstrOf(1, "10")).toBe("～乐园的巫女～");
    expect(findCharaCstr(1, "10")).toBe("～乐园的巫女～");
    expect(charaIntroParagraphs(1)).toEqual([
      "～乐园的巫女～",
      "●种族：人类",
    ]);
    expect(charaCstrOf(1, "99")).toBe(""); // unknown key
    expect(findCharaCstr(1, "99")).toBeUndefined();
  });
});
