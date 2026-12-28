/**
 * 一次性勘察:渲染 bundle 里 300-399 触摸/日常命令的 TRAIN_MESSAGE 地文,
 * 看用户在意的场景(十指相交/小腹/欲求不满/胸部/扫除等)有没有输出。
 * 用法: cd web && pnpm exec tsx ../modernization/scripts/preview-command-prose.ts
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

const probes = [300, 301, 302, 303, 304, 305, 306, 307, 308, 309, 310, 311, 312, 313,
  314, 315, 316, 317, 318, 320, 321, 322, 323, 330, 331, 333, 334, 335, 336, 337,
  350, 352, 353, 354, 355, 360, 361, 363, 364, 368];
for (const no of probes) {
  if (!bundle.byCommand[String(no)]) { console.log(`COM${no}: (bundle 无 TRAIN_MESSAGE)`); continue; }
  const detail = router.collectDetailed(no, 1, state, rng);
  const text = detail.lines.map((l) => l.text).join("");
  const bad = detail.diagnostics.filter((d) => !d.approximate);
  console.log(`COM${no}${bad.length ? " [unsupported:" + bad.map((d) => d.formatter).join(",") + "]" : ""}: ${text.slice(0, 90) || "(gate 挡住无输出)"}`);
}
