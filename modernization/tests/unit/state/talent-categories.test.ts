/**
 * 素质6分类 — catalog load + GET_TALENTNAME value→name + per-id filters.
 */

import { describe, it, expect } from "vitest";
import {
  buildTalentCategories,
  talentDisplayName,
  setTalentCatalog,
} from "../../../runtime/state/talent-categories.js";
import { buildCharaSlot } from "../../../runtime/state/load-chara.js";

const CATALOG = {
  names: {
    "0": "处女",
    "1": "非男免",
    "2": "性别",
    "3": "恋慕",
    "73": "自律牣",
    "100": "体型",
    "105": "胸围",
  },
  categories: {
    RACE: [0],
    SEXUAL: [3, 73],
    PHYSICAL: [2, 100, 105],
    MENTAL: [],
    PRACTICAL: [],
  },
};

describe("buildTalentCategories", () => {
  it("returns empty when catalog is empty", () => {
    setTalentCatalog(null);
    const slot = buildCharaSlot(1, "テ");
    expect(buildTalentCategories(slot)).toEqual([]);
  });

  it("renders held talents into their category, drops zero-held", () => {
    setTalentCatalog(CATALOG);
    const slot = buildCharaSlot(1, "テ");
    slot.state.TALENT[3] = 1; // 恋慕
    slot.state.TALENT[100] = -2; // 体型
    slot.state.TALENT[105] = 2; // 爆乳
    slot.state.TALENT[73] = 0; // 自慰狂 unset — filtered out by TalentDisplayName returning ""
    const rows = buildTalentCategories(slot);
    expect(rows.find((r) => r.key === "SEXUAL")).toBeTruthy();
    expect(rows.find((r) => r.key === "PHYSICAL")).toBeTruthy();
    const physTags = rows.find((r) => r.key === "PHYSICAL")!.tags;
    expect(physTags.find((t) => t.id === 100)!.name).toBe("幼儿体型");
    expect(physTags.find((t) => t.id === 105)!.name).toBe("爆乳");
  });

  it("filters 処女 hidden for non-female (bit0)", () => {
    setTalentCatalog(CATALOG);
    // 男 (性別=2) with 処女 set ⇒ should NOT show (TALENT bit 0 missing)
    const male = buildCharaSlot(1, "男");
    male.state.TALENT[2] = 2;
    male.state.TALENT[0] = 1;
    const mRows = buildTalentCategories(male);
    const raceTags = mRows.find((r) => r.key === "RACE")?.tags ?? [];
    expect(raceTags.find((t) => t.id === 0)).toBeUndefined();
    // 女 (性別=1) with 処女=1 ⇒ should show
    const female = buildCharaSlot(2, "女");
    female.state.TALENT[2] = 1;
    female.state.TALENT[0] = 1;
    const fRows = buildTalentCategories(female);
    const fTags = fRows.find((r) => r.key === "RACE")?.tags ?? [];
    expect(fTags.some((t) => t.id === 0)).toBe(true);
  });
});

describe("talentDisplayName", () => {
  it("special-cases 胸围 ladder for nonzero values", () => {
    expect(talentDisplayName(105, -2)).toBe("绝壁");
    expect(talentDisplayName(105, -1)).toBe("贫乳");
    expect(talentDisplayName(105, 0)).toBe("纤乳");
    expect(talentDisplayName(105, 1)).toBe("巨乳");
    expect(talentDisplayName(105, 2)).toBe("爆乳");
  });

  it("renders caseless value→name from VALUE_NAMES table (恋慕=1 → 恋慕)", () => {
    expect(talentDisplayName(3, 1)).toBe("恋慕");
    expect(talentDisplayName(3, 2)).toBe("爱恋");
  });
});
