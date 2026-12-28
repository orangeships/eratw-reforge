/**
 * build-relation — extract the 相性 (RELATION) table from
 * `fromEN/Addition/Add_Relation.ERB` (`@ADD_SET_RELATION_PROC`) into
 * `web/app/game/relation.bundle.json`, consumed by the 拠点来訪 来訪連鎖
 * (visit-chain, `runtime/world/visit-flags.ts`).
 *
 * `RELATION:A:B` is A's compatibility toward B (directional, default 0). The
 * upstream seeds it per-chara with `CASE [[name]] / RELATION:ARG:[[other]] = N`.
 * We resolve each `[[name]]` → charaNum via the chara CSV 名前 table and emit
 * `{ [idA]: { [idB]: value } }`. Same extract→manifest pattern as build-charas.
 *
 * Run via `pnpm build-relation -- --project-root "<eraTW root>"` (falls back to
 * ERA_TW_PROJECT_ROOT, then the in-repo `eratw-sub-modding-main`).
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { readCsvText, splitLines } from "../importer/encoding/read-text.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(here, "../../web/app/game/relation.bundle.json");

function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) return path.resolve(process.argv[flagIdx + 1]);
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

const CASE_RE = /^CASE\s+\[\[(.+?)\]\]/;
const REL_ARG_RE = /^RELATION:ARG:\[\[(.+?)\]\]\s*=\s*(-?\d+)/;
const FUNC_RE = /^@/;

async function main(): Promise<void> {
  const root = resolveProjectRoot();
  const charaDir = path.join(root, "CSV", "Chara");
  const erbFile = path.join(root, "ERB", "fromEN", "Addition", "Add_Relation.ERB");

  // Japanese name → charaNum. The CSV `名前` field is the Chinese translation
  // ("博丽 灵梦"), but `Add_Relation.ERB` uses the original Japanese `[[霊夢]]`.
  // The chara CSV FILENAMES (`Chara1 霊夢.csv`) carry the original Japanese name
  // — the correct resolution source for the `[[X]]` tokens.
  const nameToId = new Map<string, number>();
  const FILE_RE = /^Chara(\d+)\s+(.+)\.csv$/;
  for (const file of await fs.readdir(charaDir)) {
    const m = FILE_RE.exec(file);
    if (m) nameToId.set(m[2]!, Number(m[1]));
  }

  const text = await readCsvText(erbFile); // ERB files in this repo are UTF-8
  const lines = splitLines(text);

  const table: Record<number, Record<number, number>> = {};
  let inProc = false;
  let current: number | null = null;
  let currentName = "";
  const unresolved = new Set<string>();
  let pairs = 0;

  for (const raw of lines) {
    const line = raw.trim();
    if (FUNC_RE.test(line)) {
      // Only `@ADD_SET_RELATION_PROC` carries the data; stop at the next @func.
      inProc = line.startsWith("@ADD_SET_RELATION_PROC");
      current = null;
      continue;
    }
    if (!inProc || line.startsWith(";")) continue;

    const caseM = CASE_RE.exec(line);
    if (caseM) {
      currentName = caseM[1]!;
      const id = nameToId.get(currentName);
      if (id === undefined) {
        unresolved.add(currentName);
        current = null;
      } else {
        current = id;
      }
      continue;
    }

    const relM = REL_ARG_RE.exec(line);
    if (relM && current !== null) {
      const otherName = relM[1]!;
      const otherId = nameToId.get(otherName);
      if (otherId === undefined) {
        unresolved.add(otherName);
        continue;
      }
      (table[current] ??= {})[otherId] = Number(relM[2]);
      pairs++;
    }
  }

  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, JSON.stringify(table, null, 0) + "\n", "utf-8");
  // eslint-disable-next-line no-console
  console.log(
    `build-relation: ${pairs} pairs / ${Object.keys(table).length} charas -> ${outFile}` +
      (unresolved.size ? ` (${unresolved.size} unresolved names skipped)` : ""),
  );
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
