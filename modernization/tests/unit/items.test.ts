/**
 * Phase 7 (P1) — `importer/csv/items.ts` (`CSV/Item.csv` parser).
 *
 * Pins the parser against the real-file edge cases observed in
 * `eratw-sub-modding-main/CSV/Item.csv`: `;`-disabled items, tab-indented
 * section comments, 3-field rows (trailing comma omitted), 5-field rows
 * (extra note), 2-field rows (no price → 0), inline `;` comments in col 4.
 */

import { describe, it, expect } from "vitest";
import { parseItemsText } from "../../importer/csv/items.js";

const SAMPLE = [
  "0,跳蛋,3000,",
  ";6,後庭拉珠,4500,",
  "19,测定仪,30000,;女子力を計る機械",
  "30,電子琴,30000",
  "38,簡易泳池,5000,人魚可以入住,FLAG:管理泳池",
  "47,新鲜精液",
  "\t;40～59番までは複数購入できる道具用の枠に",
  "530,奇跡之石, 980000",
  "",
].join("\n");

describe("csv/items parseItemsText", () => {
  it("skips commented-out items and section comments", () => {
    const out = parseItemsText(SAMPLE);
    const ids = out.map((e) => e.id);
    expect(ids).not.toContain(6); // ;6 disabled
    expect(ids).not.toContain(40); // tab-indented section comment
  });

  it("parses id / name / price / comment for a normal row", () => {
    const out = parseItemsText(SAMPLE);
    const roto = out.find((e) => e.id === 0);
    expect(roto).toEqual({ id: 0, name: "跳蛋", price: 3000, comment: "" });
  });

  it("strips a leading ; from the col-4 comment", () => {
    const out = parseItemsText(SAMPLE);
    const sokutei = out.find((e) => e.id === 19);
    expect(sokutei?.price).toBe(30000);
    expect(sokutei?.comment).toBe("女子力を計る機械");
  });

  it("tolerates a 3-field row (trailing comma omitted)", () => {
    const out = parseItemsText(SAMPLE);
    const piano = out.find((e) => e.id === 30);
    expect(piano).toEqual({ id: 30, name: "電子琴", price: 30000, comment: "" });
  });

  it("rejoins col 4+ as the comment when there are extra fields", () => {
    const out = parseItemsText(SAMPLE);
    const pool = out.find((e) => e.id === 38);
    expect(pool?.price).toBe(5000);
    expect(pool?.comment).toBe("人魚可以入住,FLAG:管理泳池");
  });

  it("treats a missing price column as price 0 (non-purchasable item)", () => {
    const out = parseItemsText(SAMPLE);
    const seieki = out.find((e) => e.id === 47);
    expect(seieki).toEqual({ id: 47, name: "新鲜精液", price: 0, comment: "" });
  });

  it("trims whitespace around the price", () => {
    const out = parseItemsText(SAMPLE);
    const kiseki = out.find((e) => e.id === 530);
    expect(kiseki?.price).toBe(980000);
  });

  it("counts 7 surviving items from the sample", () => {
    // ids 0, 19, 30, 38, 47, 530 = 6 (id 6 and the section comment dropped).
    expect(parseItemsText(SAMPLE)).toHaveLength(6);
  });

  it("throws on a present-but-non-integer price", () => {
    const bad = "10,鋸,ABC";
    expect(() => parseItemsText(bad)).toThrow(/invalid price/);
  });

  it("skips a non-numeric first column (stray header without ;)", () => {
    const out = parseItemsText("name,price\n1,跳蛋,3000,");
    expect(out).toHaveLength(1);
    expect(out[0]?.id).toBe(1);
  });
});
