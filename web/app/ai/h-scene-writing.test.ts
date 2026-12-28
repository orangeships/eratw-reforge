import { describe, expect, it } from "vitest";
import {
  H_SCENE_WRITING_CORE,
  H_SCENE_WRITING_TECHNIQUES,
  formatHSceneWriting,
  selectHSceneWritingEntries,
} from "./h-scene-writing.js";

const SEEDS = Array.from({ length: 2000 }, (_, index) => index);
const idsOf = (seed: number, maxTokens = 1024) =>
  selectHSceneWritingEntries(seed, maxTokens).map((entry) => entry.id);

describe("H scene writing rotation", () => {
  it("selects reproducibly, including unsigned seeds", () => {
    expect(idsOf(-1)).toEqual(idsOf(0xffffffff));
    expect(idsOf(42)).toEqual(idsOf(42));
    expect(formatHSceneWriting(selectHSceneWritingEntries(42, 1024)))
      .toBe(formatHSceneWriting(selectHSceneWritingEntries(42, 1024)));
  });

  it("never repeats a technique inside one turn", () => {
    for (const seed of SEEDS) {
      const ids = idsOf(seed);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("draws two or three, and a short budget pins it to two", () => {
    // 两个值都必须出现过，否则条数位是死代码。
    const sizes = new Set(SEEDS.map((seed) => idsOf(seed).length));
    expect([...sizes].sort()).toEqual([2, 3]);

    for (const seed of SEEDS) {
      expect(idsOf(seed, 0)).toHaveLength(2);
      expect(idsOf(seed, 511)).toHaveLength(2);
      expect(idsOf(seed, 512).length).toBeGreaterThanOrEqual(2);
    }
  });

  it("returns only pool members and covers the pool over a wide sweep", () => {
    const poolIds = new Set<string>(H_SCENE_WRITING_TECHNIQUES.map((entry) => entry.id));
    const seen = new Set<string>();
    for (const seed of SEEDS) {
      for (const entry of selectHSceneWritingEntries(seed, 1024)) {
        expect(poolIds.has(entry.id)).toBe(true);
        seen.add(entry.id);
      }
    }
    expect([...seen].sort()).toEqual([...poolIds].sort());
  });

  it("keeps the header even when no technique is selected", () => {
    // 标题是 context.test.ts 的存在与排序锚点，池子空了也不能消失。
    expect(formatHSceneWriting([])).toBe(H_SCENE_WRITING_CORE);
    expect(formatHSceneWriting([])).toContain("# H 场景写法");

    const first = H_SCENE_WRITING_TECHNIQUES[0];
    const one = formatHSceneWriting([first]);
    expect(one).toContain(H_SCENE_WRITING_CORE);
    expect(one).toContain(first.directive);
    expect(one).toContain(`反：${first.bad}`);
    expect(one).toContain(`正：${first.good}`);
  });
});
