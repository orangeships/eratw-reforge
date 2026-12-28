/**
 * Parity QA P-25 — build-kojo-colors.
 *
 * Each character has a personal "name/dialogue color" defined in their kojo
 * pack as a `@M_KOJO{suffix}_COLOR_K{N}` function whose body does
 * `SETCOLOR 0xRRGGBB` (e.g. 灵梦 = `0xF9906F`). The original applies it via
 * `COMMON_KOJO.ERB` (`SIF !FLAG:口上色 RETURN` → per-chara color) so every
 * spoken line is tinted by who's speaking.
 *
 * This script scans the kojo index's per-chara variant files for that color
 * function, extracts the hex, and emits a small map:
 *
 *   kojo-colors.bundle.json = { "1": "#F9906F", "2": "#A0FF00", ... }
 *
 * consumed by the Game Client to color DIALOGUE_LINE text by `charaNum`.
 * A chara with no color function (or no SETCOLOR) is simply omitted — the
 * UI falls back to the default dialogue color.
 *
 * Run: `pnpm tsx modernization/scripts/build-kojo-colors.ts`
 * (also invoked from the kojo-bundle build).
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const KOJO_SUBDIR = ["ERB", "口上・メッセージ関連"];

const indexFile = path.resolve(here, "../out/kojo-index.json");
const charasFile = path.resolve(here, "../../web/app/game/charas.bundle.json");
const outFile = path.resolve(here, "../out/kojo-colors.bundle.json");
const playerMirror = path.resolve(here, "../../web/app/game/kojo-colors.bundle.json");

function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) return path.resolve(process.argv[flagIdx + 1]);
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

interface VariantEntry {
  resultsSuffix?: string;
  files?: string[];
}
interface KojoIndex {
  variants: Record<string, VariantEntry[]>;
}

async function readFileUtf8(full: string): Promise<string | null> {
  try {
    const buf = await fs.readFile(full);
    return buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
      ? buf.toString("utf-8", 3)
      : buf.toString("utf-8");
  } catch {
    return null;
  }
}

/**
 * Find the `@M_KOJO..._COLOR_K{charaNum}` function in `text` and return its
 * first `SETCOLOR 0xRRGGBB` as `#RRGGBB`. Returns null if absent.
 */
function extractColor(text: string, charaNum: number): string | null {
  const lines = text.split(/\r?\n/);
  const fnRe = new RegExp(`^@M_KOJO[^\\s(]*_COLOR_K${charaNum}\\b`);
  for (let i = 0; i < lines.length; i++) {
    if (!fnRe.test(lines[i]!.trim())) continue;
    // Scan the function body until the next @-function or EOF.
    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j]!.trim();
      if (line.startsWith("@")) break;
      // SETCOLOR 0xRRGGBB (ignore commented `;...` examples).
      if (line.startsWith(";")) continue;
      const m = /SETCOLOR\s+0x([0-9A-Fa-f]{6})/.exec(line);
      if (m) return `#${m[1]!.toUpperCase()}`;
    }
  }
  return null;
}

async function main(): Promise<void> {
  const projectRoot = resolveProjectRoot();
  const index = JSON.parse(await fs.readFile(indexFile, "utf-8")) as KojoIndex;
  const charas = JSON.parse(await fs.readFile(charasFile, "utf-8")) as Record<string, unknown>;
  const charaNums = Object.keys(charas).map(Number).sort((a, b) => a - b);

  const colors: Record<number, string> = {};
  for (const charaNum of charaNums) {
    const variants = index.variants[String(charaNum)];
    if (!variants || variants.length === 0) continue;
    // Use the first variant's files (the default kojo pack).
    const variant = variants[0]!;
    let found: string | null = null;
    for (const rel of variant.files ?? []) {
      const full = path.join(projectRoot, ...KOJO_SUBDIR, ...rel.split(/[\\/]/));
      const text = await readFileUtf8(full);
      if (!text) continue;
      found = extractColor(text, charaNum);
      if (found) break;
    }
    if (found) colors[charaNum] = found;
  }

  const json = JSON.stringify(colors, null, 0);
  await fs.writeFile(outFile, json);
  await fs.writeFile(playerMirror, json);
  const n = Object.keys(colors).length;
  console.log(`build-kojo-colors: wrote ${n}/${charaNums.length} chara colors → ${path.basename(playerMirror)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
