/**
 * Phase 5.5 — build-charas.
 *
 * Parses the real `CSV/Chara/*.csv` for the characters the Game Client
 * instantiates and writes a small bundle to `web/app/game/charas.bundle.json`
 * that `buildInitialState` imports directly (resolveJsonModule) — same
 * pattern as `build-scenes` / `scenes.bundle.json`. Keeps real chara data
 * out of the browser's `node:fs` reach with no Rust/IPC change.
 *
 * Run via `pnpm build-charas -- --project-root "<eraTW root>"` (falls back
 * to ERA_TW_PROJECT_ROOT, then the in-repo `eratw-sub-modding-main`).
 *
 * The bundle is a `{ [id]: CharaStats }` map containing only the ids in
 * BUNDLED_IDS (霊夢=1, 留琴=2, 慧音=67, 阿求=80). Grow the list as the
 * prototype adds charas.
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { parseCharaStatsDir } from "../importer/csv/chara-stats.js";
import { CONFIGURED_ROSTER_IDS } from "../runtime/world/configured-roster.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(here, "../../web/app/game/charas.bundle.json");

/** Characters the Game Client instantiates today.
 *  - 1 霊夢 (shrine-resident), 2 留琴 (shrine-resident maid)
 *  - 67 慧音 (人間の里 teacher), 80 阿求 (人間の里 稗田家) — Phase 8.5
 *  - 10 more 人間の里 residents (70/73/81/82/94/95/96/134/145/160) —
 *    Phase 8.5 village batch: the village has 12 residents total;
 *    all bundled so the scheduler can drive them. */
const BUNDLED_IDS = CONFIGURED_ROSTER_IDS;
function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) {
    return path.resolve(process.argv[flagIdx + 1]);
  }
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

async function main(): Promise<void> {
  const csvDir = path.join(resolveProjectRoot(), "CSV");
  const manifest = await parseCharaStatsDir(csvDir);

  const bundle: Record<string, unknown> = {};
  for (const id of BUNDLED_IDS) {
    const entry = manifest.entries.find((e) => e.id === id);
    if (!entry) throw new Error(`build-charas: chara id ${id} not found in ${csvDir}`);
    // Drop parse-bookkeeping fields the runtime doesn't need.
    const { fileName: _f, unresolved: _u, ...keep } = entry;
    bundle[String(id)] = keep;
  }

  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, JSON.stringify(bundle, null, 2) + "\n", "utf-8");
  // eslint-disable-next-line no-console
  console.log(`build-charas: wrote ${BUNDLED_IDS.length} charas -> ${outFile}`);
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
