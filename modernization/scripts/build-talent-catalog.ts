/**
 * build-talent-catalog — extract the talent name table (`CSV/Talent.csv`,
 * translated via `plugins/tw_csv_chs.xml` like build-commands) plus the QoL
 * category membership lists (`ERB/ステータス表示関連/TALENT_MAP.ERH`:
 * TALENT_RACE/SEXUAL/PHYSICAL/MENTAL/PRACTICAL ordered name arrays) into
 * `web/app/game/talent-catalog.bundle.json`, consumed by
 * `runtime/state/talent-categories.ts` (PAGE 0 素质6分类).
 *
 * The OTHER category is NOT emitted — upstream `@MAKE_TALENT_MAP` derives it
 * at runtime as "every named talent not claimed by the five lists", and the
 * modern runtime does the same.
 *
 * Run via `pnpm build-talent-catalog -- --project-root "<eraTW root>"`.
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { readCsvText, splitLines } from "../importer/encoding/read-text.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(here, "../../web/app/game/talent-catalog.bundle.json");

function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) return path.resolve(process.argv[flagIdx + 1]);
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

async function loadTranslationMap(root: string): Promise<Map<string, string>> {
  const xmlPath = path.join(root, "plugins", "tw_csv_chs.xml");
  const map = new Map<string, string>();
  let text: string;
  try {
    text = await fs.readFile(xmlPath, "utf-8");
  } catch {
    // eslint-disable-next-line no-console
    console.warn(`build-talent-catalog: translation dict not found at ${xmlPath} — names stay raw`);
    return map;
  }
  const re = /<k>([\s\S]*?)<\/k>\s*<v>([\s\S]*?)<\/v>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const jp = m[1]!.trim();
    const cn = m[2]!.trim();
    if (jp && cn) map.set(jp, cn);
  }
  return map;
}

const CATEGORY_KEYS = ["RACE", "SEXUAL", "PHYSICAL", "MENTAL", "PRACTICAL"] as const;

/**
 * TALENT_MAP.ERH keeps the ORIGINAL Japanese talent names; this repo's
 * Talent.csv has localized/renamed a number of them. Alias: ERH name →
 * this repo's Talent.csv name. (ヤリマン/ルナシューター have no counterpart
 * in this repo's Talent.csv — logged as unresolved, land in OTHER.)
 */
const NAME_ALIAS: Record<string, string> = {
  人間: "人类",
  妄想の産物: "妄想的産物",
  自慰狂い: "自慰狂",
  尻穴狂い: "尻穴狂",
  キス魔: "接吻魔",
  ポルチオ性感: "子宮口性感",
  絶倫: "精力超群",
  バストサイズ: "胸围",
  不思議な根: "不可思議的根",
  健啖: "大胃王",
  おもらし癖: "漏尿癖",
  セフレ: "炮友",
  サド: "施虐狂",
  マゾ: "受虐狂",
  度胸: "胆量",
  プライド: "自尊心",
  ツンデレ: "傲嬌",
  ズボラ: "懒散",
  気分屋: "性情不定",
  妄信: "迷信",
  無関心: "冷漠",
  感情乏しい: "感情缺乏",
  性的興味: "性的兴趣",
  "陽気／陰気": "开朗／阴郁",
  中毒しやすい: "容易中毒",
  "謎の魅力": "謎之魅力",
  "禁断の知識": "禁断的知識",
  グレイズ上手: "熟悉擦弹",
  エクステンド: "Extend",
  針さばき: "擅長用針",
  即落ち: "容易高潮",
};

async function main(): Promise<void> {
  const root = resolveProjectRoot();
  const tr = await loadTranslationMap(root);

  // --- Talent.csv: id → raw name ---
  const talentCsv = await readCsvText(path.join(root, "CSV", "Talent.csv"));
  const rawNameById = new Map<number, string>();
  const idByRawName = new Map<string, number>();
  for (const line of splitLines(talentCsv)) {
    if (!line || line.startsWith(";") || line.startsWith("﻿;")) continue;
    const cols = line.replace(/^﻿/, "").split(",");
    const id = Number.parseInt(cols[0] ?? "", 10);
    const name = (cols[1] ?? "").trim();
    if (!Number.isFinite(id) || !name) continue;
    rawNameById.set(id, name);
    if (!idByRawName.has(name)) idByRawName.set(name, id);
  }

  // --- TALENT_MAP.ERH: ordered category name arrays ---
  const erhText = await readCsvText(
    path.join(root, "ERB", "ステータス表示関連", "TALENT_MAP.ERH"),
  );
  // Join continuation blocks `{ ... }` into single logical lines first.
  const joined = erhText.replace(/\{([\s\S]*?)\}/g, (_all, body: string) =>
    body.replace(/[\r\n\t]+/g, " "),
  );
  const categories: Record<string, number[]> = {};
  const unresolved: string[] = [];
  for (const key of CATEGORY_KEYS) {
    const re = new RegExp(`#DIMS\\s+TALENT_${key}\\s*=\\s*(.+)`);
    const m = re.exec(joined);
    if (!m) throw new Error(`build-talent-catalog: TALENT_${key} not found in TALENT_MAP.ERH`);
    const names = m[1]!
      .split(",")
      .map((s) => s.trim().replace(/^"|"$/g, ""))
      .filter((s) => s.length > 0);
    const ids: number[] = [];
    for (const name of names) {
      const id = idByRawName.get(NAME_ALIAS[name] ?? name);
      if (id === undefined) {
        unresolved.push(`${key}: ${name}`);
        continue;
      }
      ids.push(id);
    }
    categories[key] = ids;
  }

  const names: Record<string, string> = {};
  for (const [id, raw] of rawNameById) names[String(id)] = tr.get(raw) ?? raw;

  const bundle = { names, categories };
  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, JSON.stringify(bundle, null, 0) + "\n", "utf-8");
  // eslint-disable-next-line no-console
  console.log(
    `build-talent-catalog: ${rawNameById.size} names / categories ` +
      CATEGORY_KEYS.map((k) => `${k}=${categories[k]!.length}`).join(" ") +
      ` -> ${outFile}`,
  );
  if (unresolved.length) {
    // eslint-disable-next-line no-console
    console.log(`  unresolved names (${unresolved.length}): ` + unresolved.join(", "));
  }
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
