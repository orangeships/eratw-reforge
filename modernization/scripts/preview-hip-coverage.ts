/**
 * 一次性勘察脚本:遍历 train-message.bundle 全部命令,统计地文渲染覆盖与
 * 剩余 unsupported formatter 分布。回答「指令的地文都出来了吗」。
 * 用法: cd web && pnpm exec tsx ../modernization/scripts/preview-hip-coverage.ts
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { createTrainMessageRouter } from "../runtime/command/train-message.js";
import { emptyCharaSlotState, type GameState } from "../runtime/state/index.js";
import type { Rng } from "../runtime/command/types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const bundle = JSON.parse(
  readFileSync(path.resolve(here, "../../web/app/game/train-message.bundle.json"), "utf8"),
);

const rng: Rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };
const state: GameState = {
  time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
  master: { charaNum: 0, callName: "主人公", location: "神社", state: emptyCharaSlotState() },
  charas: {
    1: { charaNum: 1, callName: "灵梦", location: "神社", state: emptyCharaSlotState() },
  },
  flagStore: {},
  money: 0,
  eventLog: [],
  readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
};
state.charas[1]!.state.TALENT[108] = 1;
state.charas[1]!.state.TALENT[100] = 0;

const router = createTrainMessageRouter(bundle, { callNames: { 1: "灵梦" }, masterName: "主人公" });

const all = Object.keys(bundle.byCommand).map(Number).sort((a, b) => a - b);
let prose = 0;
let clean = 0;
let unsupportedCmds: number[] = [];
const formatterCount = new Map<string, number>();
const crashed: number[] = [];
for (const no of all) {
  let detail: ReturnType<ReturnType<typeof createTrainMessageRouter>["collectDetailed"]> | null = null;
  try {
    detail = router.collectDetailed(no, 1, state, rng);
  } catch {
    crashed.push(no);
    continue;
  }
  const hasText = detail.lines.some((l) => l.text.trim());
  if (hasText) prose++;
  const bad = detail.diagnostics.filter((d) => !d.approximate);
  if (bad.length) unsupportedCmds.push(no);
  else if (hasText) clean++;
  for (const d of bad) formatterCount.set(d.formatter, (formatterCount.get(d.formatter) ?? 0) + 1);
}
if (crashed.length) console.log(`collectDetailed 崩溃(需单独排查): ${crashed.join(", ")}\n`);

console.log(`bundle 命令总数: ${all.length}`);
console.log(`有地文输出: ${prose}`);
console.log(`渲染干净(无 unsupported): ${clean}`);
console.log(`带 unsupported 诊断: ${unsupportedCmds.length} → ${unsupportedCmds.join(", ")}`);
console.log("\nunsupported formatter 分布:");
for (const [name, n] of [...formatterCount.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${name} × ${n}`);
}
