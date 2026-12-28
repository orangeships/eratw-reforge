import { describe, it, expect, afterEach } from "vitest";
import { setRelationTable, relationOf } from "../../../runtime/world/relation.js";
import relationBundle from "../../../../web/app/game/relation.bundle.json";

describe("relation (相性 table)", () => {
  afterEach(() => setRelationTable({}));

  it("relationOf is directional and defaults to 0 for unset pairs", () => {
    setRelationTable({ 1: { 2: 130 } });
    expect(relationOf(1, 2)).toBe(130);
    expect(relationOf(2, 1)).toBe(0); // directional — B's feeling toward A is separate
    expect(relationOf(1, 999)).toBe(0);
    expect(relationOf(99, 1)).toBe(0);
  });

  it("an empty / reset / null table returns 0 (chain disabled)", () => {
    setRelationTable({});
    expect(relationOf(1, 2)).toBe(0);
    setRelationTable(null);
    expect(relationOf(1, 2)).toBe(0);
  });

  it("the built bundle carries the bundled-chara 相性 (→ 小鈴/阿求)", () => {
    const t = relationBundle as Record<string, Record<string, number>>;
    expect(t["1"]?.["70"]).toBe(150); // 霊夢(1) → 小鈴(70)
    expect(t["67"]?.["80"]).toBe(150); // 慧音(67) → 阿求(80)
    expect(t["80"]?.["70"]).toBe(180); // 阿求(80) → 小鈴(70)
    expect(t["1"]?.["2"]).toBe(130); // 霊夢(1) → 留琴(2, る～こと)
  });
});
