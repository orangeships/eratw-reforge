#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { GameState } from "../runtime/state/game-state.js";
import { parseEraSave } from "../importer/save/era-save-parser.js";
import { importLegacyProgress, saveSummaryForState } from "../importer/save/relationship-converter.js";

interface CliOptions {
  legacy: string;
  base: string;
  out: string;
  report: string;
}

interface StateEnvelope {
  version: 1;
  savedAt: number;
  summary?: unknown;
  state: GameState;
}

function usage(): never {
  throw new Error(
    "用法: pnpm.cmd run convert-legacy-relationships -- " +
    "--legacy <save35.sav> --base <现代存档.json> --out <新存档.json> [--report <报告.json>]",
  );
}

function parseArgs(args: string[]): CliOptions {
  const values = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index];
    const value = args[index + 1];
    if (!key?.startsWith("--") || !value) usage();
    values.set(key.slice(2), value);
  }
  const legacy = values.get("legacy");
  const base = values.get("base");
  const out = values.get("out");
  if (!legacy || !base || !out) usage();
  return { legacy, base, out, report: values.get("report") ?? `${out}.report.json` };
}

function isGameState(value: unknown): value is GameState {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<GameState>;
  return Boolean(state.master && state.charas && state.time && state.flagStore && Array.isArray(state.eventLog));
}

function unwrapBase(value: unknown): { state: GameState; envelope?: StateEnvelope } {
  if (isGameState(value)) return { state: value };
  if (value && typeof value === "object" && isGameState((value as { state?: unknown }).state)) {
    return { state: (value as StateEnvelope).state, envelope: value as StateEnvelope };
  }
  throw new Error("--base 不是可识别的现代 GameState 或 StateEnvelope JSON");
}

async function assertOutputDoesNotExist(path: string): Promise<void> {
  try {
    await readFile(path);
    throw new Error(`拒绝覆盖已有文件: ${path}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const legacyPath = resolve(options.legacy);
  const basePath = resolve(options.base);
  const outPath = resolve(options.out);
  const reportPath = resolve(options.report);
  if (new Set([legacyPath, basePath, outPath, reportPath]).size !== 4) {
    throw new Error("旧档、基础档、输出档和报告必须使用四个不同路径");
  }
  await Promise.all([assertOutputDoesNotExist(outPath), assertOutputDoesNotExist(reportPath)]);

  const [legacyBytes, baseText] = await Promise.all([readFile(legacyPath), readFile(basePath, "utf8")]);
  const snapshot = parseEraSave(legacyBytes);
  const base = unwrapBase(JSON.parse(baseText) as unknown);
  const result = importLegacyProgress(base.state, snapshot);
  const output: GameState | StateEnvelope = base.envelope
    ? { ...base.envelope, savedAt: Date.now(), summary: saveSummaryForState(result.state), state: result.state }
    : result.state;

  await writeFile(outPath, `${JSON.stringify(output, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  try {
    await writeFile(reportPath, `${JSON.stringify(result.report, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  } catch (error) {
    throw new Error(`新存档已写入 ${outPath}，但报告写入失败: ${error instanceof Error ? error.message : String(error)}`);
  }

  process.stdout.write(
    `转换完成：${result.report.importedCharacterCount}/${result.report.sourceCharacterCount} 名旧档角色已导入关系，` +
    `${result.report.progress.migratedCharacterCount} 名角色已导入完整持久状态；` +
    `新存档 ${outPath}；报告 ${reportPath}\n`,
  );
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
