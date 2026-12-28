/**
 * Phase 5.5 — real character stat loading (parser + name tables + loader).
 *
 * Runs against the in-repo upstream `eratw-sub-modding-main/CSV`. Pins the
 * real 霊夢 (id 1) values so a future CSV edit / importer regression is
 * caught. No fabricated data — every assertion traces to a Chara CSV row.
 */

import { describe, it, expect, beforeAll } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveProjectPaths } from "./_helpers/manifest-coverage.js";
import {
  parseCharaStatsDir,
  loadNameTables,
  type CharaStatsManifest,
  type NameTables,
} from "../../importer/csv/index.js";
import { charaStatsToSlotState } from "../../runtime/state/index.js";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const { projectRoot } = resolveProjectPaths(testDir);
const csvDir = path.join(projectRoot, "CSV");

let manifest: CharaStatsManifest;
let tables: NameTables;
beforeAll(async () => {
  tables = await loadNameTables(csvDir);
  manifest = await parseCharaStatsDir(csvDir, tables);
});

describe("name-table (.csv canonical + .als alias union)", () => {
  it("resolves the Japanese .csv name AND the Chinese .als alias to one id", () => {
    expect(tables.ABL.get("話術技能")).toBe(41); // Abl.csv (Japanese)
    expect(tables.ABL.get("话术技能")).toBe(41); // Abl.als (Chinese alias)
    expect(tables.BASE.get("情緒")).toBe(10);
    expect(tables.CFLAG.get("地位")).toBe(310);
  });
});

describe("chara-stats parser (real CSV/Chara)", () => {
  it("parses all 168 charas with zero failures", () => {
    expect(manifest.count).toBe(168);
    expect(manifest.failures).toEqual([]);
  });

  it("pins real 霊夢 (id 1) stats", () => {
    const r = manifest.entries.find((e) => e.id === 1)!;
    expect(r.name).toBe("博丽 灵梦");
    expect(r.callName).toBe("灵梦");
    expect(r.BASE[0]).toBe(2000); //  体力
    expect(r.BASE[10]).toBe(1500); // 情緒
    expect(r.BASE[11]).toBe(1000); // 理性
    expect(r.ABL[41]).toBe(1); //     話術技能
    expect(r.ABL[43]).toBe(2); //     教養
    expect(r.CFLAG[310]).toBe(5000); // 地位
    expect(r.TALENT[0]).toBe(1); //   処女
    expect(r.unresolved).toEqual([]); // every row resolved
    // Relationship ABLs are unset (fresh) — settlement reads them as 0.
    expect(r.ABL[9]).toBeUndefined(); // 親密
  });
});

describe("charaStatsToSlotState loader", () => {
  it("fills the namespaces, resets gauges to 0, keeps caps, leaves CUP/CDOWN empty", () => {
    const r = manifest.entries.find((e) => e.id === 1)!;
    const slot = charaStatsToSlotState(r);
    // 情緒 (BASE:10/ムード) is a @RESET_CHARA gauge: the CSV 基礎 (1500) is the
    // CAP (MAXBASE), and the new-game runtime value is 0 (calm).
    expect(slot.BASE[10]).toBe(0); // 情緒 — reset to 0 at load
    expect(slot.MAXBASE[10]).toBe(1500); // cap preserved
    // 理性 (BASE:11) is NOT a reset gauge — it loads at its cap (full).
    expect(slot.BASE[11]).toBe(1000);
    expect(slot.MAXBASE[11]).toBe(1000);
    // Other reset gauges start empty too (勃起/酒気), caps preserved.
    expect(slot.BASE[5]).toBe(0); // 勃起 (CSV 基礎 1500 → cap)
    expect(slot.BASE[15]).toBe(0); // 酒気 (CSV 基礎 1900 → cap)
    // A non-gauge vital still loads at full.
    expect(slot.BASE[0]).toBe(2000); // 体力
    expect(slot.ABL[41]).toBe(1);
    expect(slot.CFLAG[310]).toBe(5000);
    expect(slot.CUP).toEqual({});
    expect(slot.CDOWN).toEqual({});
  });

  it("P-11: seeds the 性骚扰 filter OFF (CFLAG:597=1) by default", () => {
    // Parity QA P-11 — the sekuhara filter is a deliberate special case:
    // default OFF (hidden) for every freshly-loaded chara, diverging from
    // upstream's "all filters on". The filter is "on" (shown) at 0, so
    // OFF = 1. 霊夢's CSV doesn't set 597, so the loader seeds 1.
    const r = manifest.entries.find((e) => e.id === 1)!;
    const slot = charaStatsToSlotState(r);
    expect(slot.CFLAG[597]).toBe(1); // 性騷擾過濾器 — OFF by default
  });

  it("P-11: an explicit CSV value for the 性骚扰 filter wins over the default", () => {
    const r = manifest.entries.find((e) => e.id === 1)!;
    // Simulate a CSV that explicitly turns the filter ON (0 = shown).
    const explicit = { ...r, CFLAG: { ...r.CFLAG, 597: 0 } };
    const slot = charaStatsToSlotState(explicit);
    expect(slot.CFLAG[597]).toBe(0); // CSV value preserved, not overwritten
  });
});
