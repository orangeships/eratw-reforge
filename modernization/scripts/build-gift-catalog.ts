/**
 * build-gift-catalog — extract the order-made gift catalog from
 * `ERB/イベント関連/贈り物関連/贈り物データ_本体.ERB` (`@GIFTDATA_MAIN`) and
 * `贈り物データ_形容詞.ERB` (`@GIFTDATA_ADJECT`) into
 * `web/app/game/gift-catalog.bundle.json`, consumed by
 * `runtime/state/gifts.ts` (COMF626 土産屋 + PAGE 3 礼物历史).
 *
 * Upstream shape (per CASE):
 *
 *   CASE 11                          CASE 101
 *     NAME_MAIN = 蝴蝶结               NAME_ADJECT = シンプルな
 *     BASIC_PRICE = 600                MAGNIF_PRICE = 100
 *     SENSE = 握住/布製/装飾/           SENSE = シンプル/シンプル/別緻/
 *     SELL_AREA = AREA_SETBIT("全て")   SELL_AREA = AREA_SETBIT("里湖森…")
 *
 * SENSE repetition IS the weight (counted by REVIEW_GIFT). SELL_AREA area
 * bits mirror `@AREA_SETBIT` (贈り物.ERB:647): 神社0 寺1 里2 湖3 竹4 森5
 * 冥界6 山麓7 山頂8 地底9 月10 魔11; "全て"=all12; "以外"=complement.
 *
 * Run via `pnpm build-gift-catalog -- --project-root "<eraTW root>"`.
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { readCsvText, splitLines } from "../importer/encoding/read-text.js";
import { localizeGiftDisplayName } from "../runtime/state/gift-name.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(here, "../../web/app/game/gift-catalog.bundle.json");

function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) return path.resolve(process.argv[flagIdx + 1]);
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

const ALL_AREAS_MASK = (1 << 12) - 1;

/** Mirror of `@AREA_SETBIT` (贈り物.ERB:647). Order matters: 山麓/山頂 before 山. */
export function areaSetBit(args: string): number {
  if (args.includes("全て")) return ALL_AREAS_MASK;
  let result = 0;
  const bits: Array<[string, number]> = [
    ["神社", 0], ["寺", 1], ["里", 2], ["湖", 3], ["竹", 4], ["森", 5],
    ["冥界", 6], ["山麓", 7], ["山頂", 8], ["地底", 9], ["月", 10], ["魔", 11],
  ];
  for (const [token, bit] of bits) {
    if (args.includes(token)) result |= 1 << bit;
  }
  if (args.includes("以外")) result ^= ALL_AREAS_MASK;
  return result;
}

export interface GiftCatalogItem {
  id: number;
  name: string;
  /** 本体: BASIC_PRICE (yen). 形容詞: MAGNIF_PRICE (percent, 100 = ×1). */
  price: number;
  /** Slash-delimited weighted sense tags (repetition = weight). */
  sense: string;
  /** AREA bitmask (12 bits, see areaSetBit). */
  sellArea: number;
}

interface ParseResult {
  items: GiftCatalogItem[];
  irregular: string[];
}

const CASE_RE = /^\s*CASE\s+([\d,\s]+)\s*$/;
const ASSIGN_RE = /^\s*(NAME_MAIN|NAME_ADJECT|BASIC_PRICE|MAGNIF_PRICE|SENSE|SELL_AREA)\s*=\s*(.*)$/;
const AREA_RE = /AREA_SETBIT\("(.+?)"\)/;

function parseCatalog(text: string, fnName: string): ParseResult {
  const lines = splitLines(text);
  const items: GiftCatalogItem[] = [];
  const irregular: string[] = [];
  let inFn = false;
  let currentIds: number[] = [];
  let cur: Partial<GiftCatalogItem> = {};

  const flush = () => {
    if (currentIds.length === 0) return;
    if (cur.name !== undefined) {
      for (const id of currentIds) {
        items.push({
          id,
          name: cur.name,
          price: cur.price ?? 100,
          sense: cur.sense ?? "",
          sellArea: cur.sellArea ?? 0,
        });
      }
    } else {
      irregular.push(`${fnName} CASE ${currentIds.join(",")}: no NAME`);
    }
    currentIds = [];
    cur = {};
  };

  for (const raw of lines) {
    const line = raw.replace(/\r$/, "");
    if (/^@/.test(line.trim())) {
      flush();
      inFn = line.trim().startsWith(`@${fnName}`);
      continue;
    }
    if (!inFn) continue;
    const t = line.trim();
    if (!t || t.startsWith(";")) continue;
    const caseM = CASE_RE.exec(line);
    if (caseM) {
      flush();
      currentIds = caseM[1]!.split(",").map((s) => Number(s.trim())).filter((n) => Number.isFinite(n));
      continue;
    }
    if (/^\s*(CASEELSE|ENDSELECT)\b/.test(line)) {
      flush();
      continue;
    }
    if (currentIds.length === 0) continue;
    const asgM = ASSIGN_RE.exec(line);
    if (!asgM) {
      // Conditional logic inside a case (rare) — keep the plain assignments,
      // note the irregularity.
      if (/^(IF|SIF|ELSE|SELECTCASE)\b/.test(t)) irregular.push(`${fnName} CASE ${currentIds.join(",")}: logic line "${t.slice(0, 50)}"`);
      continue;
    }
    const key = asgM[1]!;
    const value = asgM[2]!.trim();
    switch (key) {
      case "NAME_MAIN":
      case "NAME_ADJECT":
        cur.name = localizeGiftDisplayName(value.replace(/\s*;.*$/, "").trim());
        break;
      case "BASIC_PRICE":
      case "MAGNIF_PRICE": {
        const n = Number.parseInt(value, 10);
        if (Number.isFinite(n)) cur.price = n;
        break;
      }
      case "SENSE":
        cur.sense = value;
        break;
      case "SELL_AREA": {
        const m = AREA_RE.exec(value);
        if (m) cur.sellArea = areaSetBit(m[1]!);
        else irregular.push(`${fnName} CASE ${currentIds.join(",")}: SELL_AREA "${value.slice(0, 40)}"`);
        break;
      }
    }
  }
  flush();
  return { items, irregular };
}

async function main(): Promise<void> {
  const root = resolveProjectRoot();
  const dir = path.join(root, "ERB", "イベント関連", "贈り物関連");
  const mainText = await readCsvText(path.join(dir, "贈り物データ_本体.ERB"));
  const adjText = await readCsvText(path.join(dir, "贈り物データ_形容詞.ERB"));

  const mains = parseCatalog(mainText, "GIFTDATA_MAIN");
  const adjects = parseCatalog(adjText, "GIFTDATA_ADJECT");

  const bundle = {
    mains: Object.fromEntries(mains.items.map((i) => [String(i.id), i])),
    adjects: Object.fromEntries(adjects.items.map((i) => [String(i.id), i])),
  };

  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, JSON.stringify(bundle, null, 0) + "\n", "utf-8");
  // eslint-disable-next-line no-console
  console.log(
    `build-gift-catalog: ${mains.items.length} mains + ${adjects.items.length} adjectives -> ${outFile}`,
  );
  const irr = [...mains.irregular, ...adjects.irregular];
  if (irr.length) {
    // eslint-disable-next-line no-console
    console.log(`  irregular cases (${irr.length}):\n  ` + irr.join("\n  "));
  }
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
