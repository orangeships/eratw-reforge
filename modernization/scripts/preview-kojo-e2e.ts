/**
 * 端到端勘察:对恋慕状态的灵梦,真实 resolve 一组命令,打印对话框最终会
 * 显示的全部文本事件(公共地文 ambient NARRATION + 个人口上 DIALOGUE_LINE)。
 * 回答"这些地文现在都会显示在对话框中吗"。
 * 用法: cd web && NODE_OPTIONS=--max-old-space-size=8192 pnpm exec tsx ../modernization/scripts/preview-kojo-e2e.ts
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { CommandCatalog } from "../runtime/command/catalog.js";
import { registerDailyHandlers } from "../runtime/command/handlers/index.js";
import { resolveCommand } from "../runtime/command/index.js";
import { emptyCharaSlotState } from "../runtime/state/index.js";
import { CFLAG_ID, TALENT_ID } from "../runtime/state/settlement.js";
import { mockEmptyWorldSnapshot } from "../schemas/mock.js";
import { mockIssueCommandIntent } from "../schemas/mock.js";

function buildEmptyGameState() {
  const master = emptyCharaSlotState();
  master.BASE[1] = 100; // 気力 — @COM_ABLE gates block every command at 0.
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 12 },
    master: { charaNum: 0, location: "", state: master },
    charas: {},
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}
import { createTrainMessageRouter } from "../runtime/command/train-message.js";
import { createBrowserKojoRouter } from "../../web/app/game/kojo-router.js";
import sharedCounterBundle from "../../web/app/game/shared-counter.native-dialogue.json";
import type { SharedCounterDialogueAssets } from "../runtime/kojo/counter-dispatch.js";
import type { Rng } from "../runtime/command/types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");

const rng: Rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };

const trainBundle = JSON.parse(readFileSync(path.join(root, "web/app/game/train-message.bundle.json"), "utf8"));
const trainRouter = createTrainMessageRouter(trainBundle, { callNames: { 1: "灵梦" }, masterName: "主人公" });

let kojoRouter: ReturnType<typeof createBrowserKojoRouter> | null = null;
try {
  const kojoBundle = JSON.parse(readFileSync(path.join(root, "web/app/game/kojo.bundle.json"), "utf8"));
  kojoRouter = createBrowserKojoRouter(kojoBundle);
  console.log("已加载真实个人口上 bundle(kojo.bundle.json)\n");
} catch (e) {
  console.log(`个人口上 bundle 加载失败(仅公共地文可用): ${String(e)}\n`);
}

const catalog = new CommandCatalog();
registerDailyHandlers(catalog);

function stateForLover(): ReturnType<typeof buildEmptyGameState> {
  const state = buildEmptyGameState();
  state.master.location = "神社:居間"; // 膝枕等需要室内
  state.charas[1] = { charaNum: 1, callName: "灵梦", location: "神社:居間", state: emptyCharaSlotState() };
  const slot = state.charas[1]!.state;
  slot.TALENT[TALENT_ID.恋慕] = 1; // 恋人关系
  slot.CFLAG[CFLAG_ID.好感度] = 50000;
  slot.CFLAG[CFLAG_ID.信頼度] = 1000;
  slot.ABL[9] = 9; // ABL_ID.親密 — 305 的「看着脸温柔抚摸」分支门槛是親密>5
  return state;
}

const probes: Array<{ no: number; name: string; promptAnswer?: number }> = [
  { no: 311, name: "抱き付く(恋慕→回抱?)" },
  { no: 300, name: "会話(恋人→十指相交?)" },
  { no: 306, name: "お腹を撫でる" },
  { no: 309, name: "頭を撫でる" },
  { no: 305, name: "膝枕" },
  { no: 312, name: "キス" },
  { no: 313, name: "胸愛撫" },
  { no: 352, name: "告白(ASK_YN=是)", promptAnswer: { kind: "ask_yn", value: true } as never },
];

for (const { no, name, promptAnswer } of probes) {
  const state = stateForLover();
  let result;
  try {
    result = resolveCommand(
      { ...mockIssueCommandIntent(0, no, undefined, 1), ...(promptAnswer !== undefined ? { promptAnswer } : {}) }, state, {
      catalog,
      rng,
      now: () => 0,
      dialogueRouter: kojoRouter ?? undefined,
      trainMessageRouter: trainRouter,
      counterSharedAssets: sharedCounterBundle as SharedCounterDialogueAssets,
    });
  } catch (e) {
    console.log(`COM${no} ${name}: ⚠ crash ${String(e).slice(0, 80)}\n`);
    continue;
  }
  console.log(`=== COM${no} ${name} — outcome=${result.outcome} ===`);
  if (result.outcome !== "ok") {
    console.log(`   (未通过: ${JSON.stringify(result.failReason ?? null)})\n`);
    continue;
  }
  for (const e of result.events) {
    const tag =
      e.kind === "DIALOGUE_LINE" ? "个人口上→InteractionBox+历史"
      : e.kind === "NARRATION" && "presentation" in e && (e as { presentation?: string }).presentation === "ambient" ? "公共地文→历史/场景栏"
      : `${e.kind}→历史`;
    const text = "text" in e ? (e as { text: string }).text : "";
    if (!text) continue;
    console.log(`  [${tag}] ${text.slice(0, 110)}`);
  }
  console.log();
  const trainDetail = trainRouter.collectDetailed(no, 1, state, rng);
  if (trainDetail.diagnostics.length) console.log('  [train diagnostics]', JSON.stringify(trainDetail.diagnostics));
}
