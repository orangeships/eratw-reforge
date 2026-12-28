/**
 * 一次性勘察脚本:列出 train-message.bundle 里所有含 %HIP% 的命令,
 * 用真实 router 渲染,打印输出地文与 formatter diagnostics。
 * 用法: cd web && pnpm exec tsx ../modernization/scripts/preview-hip-prose.ts
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { createTrainMessageRouter } from "../runtime/command/train-message.js";
import { emptyCharaSlotState, type GameState } from "../runtime/state/index.js";
import type { Rng } from "../runtime/command/types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const bundlePath = path.resolve(here, "../../web/app/game/train-message.bundle.json");
const bundle = JSON.parse(readFileSync(bundlePath, "utf8"));

// 含 %HIP% 的命令号
const commandsWithHip = Object.entries(bundle.byCommand)
  .filter(([, node]) => JSON.stringify(node).includes("%HIP("))
  .map(([no]) => Number(no))
  .sort((a, b) => a - b);
console.log("bundle 中含 %HIP% 的命令:", commandsWithHip.join(", "), "\n");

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
// 模拟角色身材:ヒップサイズ=1(潤臀),体型=0
state.charas[1]!.state.TALENT[108] = 1;
state.charas[1]!.state.TALENT[100] = 0;

const router = createTrainMessageRouter(bundle, {
  callNames: { 1: "灵梦" },
  masterName: "主人公",
});

for (const no of commandsWithHip) {
  const detail = router.collectDetailed(no, 1, state, rng);
  const text = detail.lines.map((l) => l.text).join("");
  console.log(`=== COM${no} ===`);
  console.log("  地文:", text || "(空 — 被 gate 或条件挡住)");
  if (detail.diagnostics.length) {
    const grouped = new Map<string, number>();
    for (const d of detail.diagnostics) grouped.set(d.formatter, (grouped.get(d.formatter) ?? 0) + 1);
    console.log("  diagnostics:", [...grouped.entries()].map(([k, n]) => `${k}×${n}`).join(", "));
  } else {
    console.log("  diagnostics: (无 — 全部 formatter 已渲染)");
  }
  console.log();
}
