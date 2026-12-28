/**
 * Extract the complete base 幻存神签 catalog from the upstream DLC source.
 *
 * The gameplay rules remain in the deterministic runtime; this generator only
 * carries the 129 visible slip texts and the 神签TOID mapping into the Web
 * bundle.  Upstream resources are read-only.
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { readCsvText, splitLines } from "../importer/encoding/read-text.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(here, "../../web/app/game/fortune-catalog.bundle.json");

function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) return path.resolve(process.argv[flagIdx + 1]);
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

function parseToCharacterIds(text: string): number[] {
  const lines = splitLines(text);
  const start = lines.findIndex((line) => line.trim() === "#DIM CONST 神签TOID =");
  if (start < 0) throw new Error("神签TOID declaration not found");
  const ids: number[] = [];
  for (const raw of lines.slice(start + 1)) {
    const line = raw.trim();
    if (line === "}") break;
    const match = /^(\d+),?$/.exec(line);
    if (match) ids.push(Number(match[1]));
  }
  if (ids.length !== 130) throw new Error(`神签TOID expected 130 entries, got ${ids.length}`);
  return ids;
}

function parseSlips(text: string, toCharacterId: readonly number[]) {
  const lines = splitLines(text);
  const start = lines.findIndex((line) => line.trim() === "@神签INFO(ARG)");
  if (start < 0) throw new Error("@神签INFO(ARG) not found");

  const slips: Record<string, { id: number; characterId: number; lines: string[] }> = {};
  let currentId: number | null = null;
  let collecting = false;
  let currentLines: string[] = [];

  const flush = () => {
    if (currentId === null) return;
    if (currentLines.length === 0) throw new Error(`神签 ${currentId} has no LOCALS content`);
    slips[String(currentId)] = {
      id: currentId,
      characterId: toCharacterId[currentId] ?? 0,
      lines: currentLines,
    };
    currentId = null;
    collecting = false;
    currentLines = [];
  };

  for (const raw of lines.slice(start + 1)) {
    const line = raw.trim();
    if (line.startsWith("@") && !line.startsWith("@神签INFO")) break;
    const caseMatch = /^CASE\s+(\d+)$/i.exec(line);
    if (caseMatch) {
      flush();
      currentId = Number(caseMatch[1]);
      continue;
    }
    if (line === "CASEELSE") {
      flush();
      currentId = 129;
      continue;
    }
    if (line === "LOCALS =") {
      collecting = true;
      continue;
    }
    if (collecting && line === "}") {
      flush();
      continue;
    }
    if (collecting && line.length > 0 && !line.startsWith(";")) currentLines.push(line);
  }
  flush();

  const ids = Object.keys(slips).map(Number).sort((a, b) => a - b);
  if (ids.length !== 129 || ids[0] !== 1 || ids.at(-1) !== 129) {
    throw new Error(`神签INFO expected cases 1..129, got ${ids.length} cases`);
  }
  return slips;
}

async function main(): Promise<void> {
  const root = resolveProjectRoot();
  const dir = path.join(root, "ERB", "DLC", "神签");
  const [erb, erh] = await Promise.all([
    readCsvText(path.join(dir, "神签.ERB")),
    readCsvText(path.join(dir, "神签.ERH")),
  ]);
  const toCharacterId = parseToCharacterIds(erh);
  const slips = parseSlips(erb, toCharacterId);
  const bundle = { maxNum: 129, toCharacterId, slips };
  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, JSON.stringify(bundle, null, 0) + "\n", "utf-8");
  // eslint-disable-next-line no-console
  console.log(`build-fortune-catalog: ${Object.keys(slips).length} slips -> ${outFile}`);
}

main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exit(1);
});
