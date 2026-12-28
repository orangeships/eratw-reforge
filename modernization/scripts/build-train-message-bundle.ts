/**
 * Build the original TRAIN_MESSAGE / MESSAGE_COMxxx common action-prose
 * bundle for browser runtime.
 *
 * Personal kojo stays lazy (KojoCache) or in the capped browser kojo bundle.
 * This artifact only contains generic EVENT_MESSAGE_COM*.ERB command bodies,
 * parsed with `%CALLNAME:*%` tokens preserved so runtime state can substitute
 * the current master/target names.
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { extractFuncs } from "../importer/kojo/extractor.js";
import { parseFunc } from "../importer/kojo/parser.js";
import { DEFAULT_CONTEXT } from "../importer/kojo/substitute.js";
import type { FuncLocation, KojoCommandIndex } from "../runtime/kojo/types.js";
import type { KojoNode } from "../importer/kojo/parser-types.js";
import { commonMessageCommandNo } from "../importer/kojo/common-message-index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const KOJO_SUBDIR = ["ERB", "口上・メッセージ関連"];

const indexFile = path.resolve(here, "../out/kojo-index.json");
const outFile = path.resolve(here, "../out/train-message.bundle.json");
const playerMirror = path.resolve(here, "../../web/app/game/train-message.bundle.json");

function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) return path.resolve(process.argv[flagIdx + 1]!);
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

async function parseLoc(projectRoot: string, loc: FuncLocation): Promise<KojoNode | null> {
  try {
    const full = path.join(projectRoot, ...KOJO_SUBDIR, ...loc.filePath.split(/[\\/]/));
    const buf = await fs.readFile(full);
    const text =
      buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
        ? buf.toString("utf-8", 3)
        : buf.toString("utf-8");
    const lines = text.split("\n");
    const start = loc.lineStart - 1;
    const end = Math.min(loc.lineEnd, lines.length);
    const slice = lines.slice(start, end).join("\n");
    const funcs = extractFuncs(slice);
    if (funcs.length === 0) return null;
    const targetName = loc.funcName.startsWith("@") ? loc.funcName : `@${loc.funcName}`;
    const fn = funcs.find((f) => f.name === targetName);
    if (!fn) return null;
    return parseFunc(fn, DEFAULT_CONTEXT, { substitute: false }).body;
  } catch (error) {
    console.warn(`[train-message] skip ${loc.filePath} ${loc.funcName}: ${String(error)}`);
    return null;
  }
}

async function main(): Promise<void> {
  const projectRoot = resolveProjectRoot();
  const index = JSON.parse(await fs.readFile(indexFile, "utf-8")) as KojoCommandIndex;
  const byCommand: Record<string, KojoNode> = {};
  let parsed = 0;

  for (const [commandNo, loc] of Object.entries(index.eventMessages)) {
    if (commonMessageCommandNo(loc.funcName) !== Number(commandNo)) {
      throw new Error(`TRAIN_MESSAGE COM${commandNo} has invalid source ${loc.funcName}; rebuild the common-message index`);
    }
    const node = await parseLoc(projectRoot, loc);
    if (!node) continue;
    byCommand[commandNo] = node;
    parsed++;
  }

  const bundle = {
    generatedAt: new Date().toISOString(),
    source: "TRAIN_MESSAGE/MESSAGE_COMxxx from EVENT_MESSAGE_COM*.ERB",
    commandCount: parsed,
    byCommand,
  };
  const json = JSON.stringify(bundle);
  await fs.writeFile(outFile, json, "utf-8");
  await fs.writeFile(playerMirror, json, "utf-8");
  console.log(
    `[train-message] wrote ${parsed} MESSAGE_COM entries -> ${path.relative(process.cwd(), playerMirror)}`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

