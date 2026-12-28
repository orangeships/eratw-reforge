/**
 * Phase 6.2 — build-reimu-kojo.
 *
 * Parses 霊夢's main kojo file and emits a small bundle of dialogue
 * functions to `modernization/out/kojo-reimu-bundle.json`. The bundle
 * is what the runtime `StaticKojoRouter` (Phase 6.3) loads at startup
 * to dispatch `DIALOGUE_LINE` events.
 *
 * Why a build step (not direct runtime parse):
 *   - The parser is a small CPU cost per func; doing it once at build
 *     time keeps the player cold-start fast.
 *   - The bundle is committed alongside the player build (see
 *     `web/app/game/charas.bundle.json` precedent) — no Rust/IPC
 *     coupling.
 *
 * Scope (locked 2026-06-17, Reimu closed-loop slice):
 *   We bundle only the commands the Game Client wires up. The set is
 *   encoded in `TARGET_COMMAND_NOS` — the runtime needs only these to
 *   cover M4 (会話 reacts) and M5 (13 buttons react). Adding more
 *   commands to the bundle later is just adding ids here.
 *
 * Run via `pnpm build:kojo -- --project-root "<eraTW root>"` (falls
 * back to `ERA_TW_PROJECT_ROOT`, then the in-repo
 * `eratw-sub-modding-main`).
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { readCsvText as readErbText } from "../importer/encoding/read-text.js";
import { extractFuncs } from "../importer/kojo/extractor.js";
import { parseFile } from "../importer/kojo/parser.js";
import { DEFAULT_CONTEXT } from "../importer/kojo/substitute.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(here, "../out/kojo-reimu-bundle.json");
/** Mirror copy for the Vite/TS player build (resolveJsonModule
 *  only sees files under `web/app/`). Matches the
 *  `scenes.bundle.json` / `charas.bundle.json` precedent. */
const playerMirror = path.resolve(here, "../../web/app/game/kojo-reimu.bundle.json");

/** Command numbers whose `_1` (body) function we want in the bundle.
 *  Matched from 霊夢's `M_KOJO_K1_コマンド.ERB`. Adjust as M5 wires
 *  more commands; this list is the single source of truth.
 *
 *  Note: 霊夢's main kojo file does NOT define 332 (sake) or 336
 *  (lap pillow give) — those are present in the ERB dispatch but the
 *  per-chara @-funcs are absent. Dropping them here is cheaper than
 *  claiming false hits at build time. */
const TARGET_COMMAND_NOS = [300, 301, 305, 306, 309, 311, 312, 334, 350, 402] as const;

/** Chara num + variant we're bundling. Only K1 (default variant) for
 *  Phase 6.2; the variant picker is a 6.3 concern (the runtime chooses
 *  which bundle to load based on user/launcher config). */
const BUNDLED = {
  charaNum: 1,
  variantCode: "",
  sourceFile: "個人口上/001 Reimu [霊夢]/霊夢/M_KOJO_K1_コマンド.ERB",
} as const;

function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) {
    return path.resolve(process.argv[flagIdx + 1]);
  }
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

interface BundleEntry {
  /** The `_1` body function (or main function if no `_1` exists). */
  body: ReturnType<typeof parseFile>["funcs"][number] | null;
  /** The dispatch entry function (calls body via CALL ... RETURN RESULT). */
  dispatcher: ReturnType<typeof parseFile>["funcs"][number] | null;
  /** True iff we found a `_1` body for this command. */
  found: boolean;
}

async function main(): Promise<void> {
  const projectRoot = resolveProjectRoot();
  const erbPath = path.join(
    projectRoot,
    "ERB",
    "口上・メッセージ関連",
    ...BUNDLED.sourceFile.split("/"),
  );

  const text = await readErbText(erbPath);
  const allFuncs = extractFuncs(text);
  const { funcs: parsed, unparseable } = parseFile(BUNDLED.sourceFile, allFuncs);

  // Index by short name (the leading `@` is preserved by extractFuncs).
  const byName = new Map<string, typeof parsed[number]>();
  for (const fn of parsed) byName.set(fn.name, fn);

  const byCommand: Record<number, BundleEntry> = {};
  let hit = 0;
  for (const cmd of TARGET_COMMAND_NOS) {
    const bodyName = `@M_KOJO_MESSAGE_COM_K1_${cmd}_1`;
    const dispatchName = `@M_KOJO_MESSAGE_COM_K1_${cmd}`;
    const body = byName.get(bodyName) ?? null;
    const dispatcher = byName.get(dispatchName) ?? null;
    if (body) hit++;
    byCommand[cmd] = { body, dispatcher, found: body !== null };
  }

  const bundle = {
    generatedAt: new Date().toISOString(),
    sourceFile: BUNDLED.sourceFile,
    charaNum: BUNDLED.charaNum,
    variantCode: BUNDLED.variantCode,
    /** Display name of the speaking chara (substitute context). */
    display: {
      callerName: DEFAULT_CONTEXT.callerName,
      calleeName: DEFAULT_CONTEXT.calleeName,
      calleeCharaNum: DEFAULT_CONTEXT.calleeCharaNum,
    },
    byCommand,
    stats: {
      targetCommandNos: TARGET_COMMAND_NOS.slice(),
      parsed: parsed.length,
      hit,
      unparseable,
    },
  };

  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.mkdir(path.dirname(playerMirror), { recursive: true });
  const payload = JSON.stringify(bundle, null, 2) + "\n";
  await fs.writeFile(outFile, payload, "utf-8");
  await fs.writeFile(playerMirror, payload, "utf-8");
  // eslint-disable-next-line no-console
  console.log(
    `build-reimu-kojo: ${hit}/${TARGET_COMMAND_NOS.length} commands bundled -> ${outFile} (+ player mirror)`,
  );
  if (hit < TARGET_COMMAND_NOS.length) {
    const missing = TARGET_COMMAND_NOS.filter((c) => !byCommand[c]!.found);
    console.warn(`build-reimu-kojo: missing commands: ${missing.join(", ")}`);
  }
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
