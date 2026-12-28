/**
 * Build the state-name catalogue the editor's "写状态" vocabulary reads.
 *
 * Source of truth is upstream `CSV/{CFLAG,TFLAG,FLAG,TCVAR}.csv`, so an author
 * picks a name instead of guessing a number. Names are copied verbatim (the
 * upstream corpus mixes Japanese and Chinese) — this script never renames.
 *
 *   build-state-catalog            → write web/app/game/state-catalog.bundle.json
 *   build-state-catalog --check    → verify the committed bundle is current
 *
 * Read-only over upstream.
 *
 * Run: cd web && npx tsx --tsconfig tsconfig.node.json ../modernization/scripts/build-state-catalog.ts [--check]
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { readCsvText } from "../importer/encoding/read-text.js";

const REPO = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const CSV_DIR = path.join(REPO, "eratw-sub-modding-main/CSV");
const OUT_FILE = path.join(REPO, "web/app/game/state-catalog.bundle.json");

const SOURCES = [
  { key: "cflag", file: "CFLAG.csv", label: "CFLAG（对象状态）" },
  { key: "tflag", file: "TFLAG.csv", label: "TFLAG（回合/指令标记）" },
  { key: "flag", file: "FLAG.csv", label: "FLAG（全局开关）" },
  { key: "tcvar", file: "TCVAR.csv", label: "TCVAR（角色临时变量）" },
  // Condition-side namespaces: upstream predicates address these by *name*
  // (`TALENT:恋慕`, `MARK:不埒刻印`), so the vocabulary needs the same table.
  { key: "talent", file: "Talent.csv", label: "TALENT（素质）" },
  { key: "mark", file: "Mark.csv", label: "MARK（刻印）" },
  { key: "exp", file: "Exp.csv", label: "EXP（经验）" },
  { key: "palam", file: "Palam.csv", label: "PALAM（快感）" },
  { key: "base", file: "Base.csv", label: "BASE（基础值）" },
  { key: "abl", file: "Abl.csv", label: "ABL（能力）" },
] as const;

interface Entry { id: number; name: string }

function parseCsv(text: string): Entry[] {
  const entries: Entry[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(";")) continue;
    const fields = trimmed.split(",");
    const id = Number(fields[0]);
    const name = (fields[1] ?? "").trim();
    if (!Number.isInteger(id) || !name) continue;
    if (name.startsWith(";")) continue;
    entries.push({ id, name });
  }
  return entries.sort((a, b) => a.id - b.id);
}

async function build(): Promise<Record<string, Entry[]>> {
  const bundle: Record<string, Entry[]> = {};
  for (const source of SOURCES) {
    bundle[source.key] = parseCsv(await readCsvText(path.join(CSV_DIR, source.file)));
  }
  return bundle;
}

async function main(): Promise<void> {
  const check = process.argv.includes("--check");
  const bundle = await build();
  const serialized = `${JSON.stringify(bundle, null, 2)}\n`;

  if (check) {
    let current = "";
    try { current = await fs.readFile(OUT_FILE, "utf8"); } catch { /* missing */ }
    if (current !== serialized) {
      console.error("build-state-catalog: bundle 与上游 CSV 不一致，请重新生成。");
      process.exitCode = 1;
      return;
    }
  } else {
    await fs.writeFile(OUT_FILE, serialized, "utf8");
  }

  const counts = Object.entries(bundle).map(([key, list]) => `${key}=${list.length}`).join(" ");
  console.log(`build-state-catalog: ${counts}${check ? "（已是最新）" : ` → ${path.relative(REPO, OUT_FILE)}`}`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
