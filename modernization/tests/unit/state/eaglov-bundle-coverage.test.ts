/**
 * 烘焙包覆盖率测试 —— 规则要的每一层，bundle 里都必须有图。
 *
 * 这条测试守的是最容易画错图的一类 bug：**运行时算出来的索引名 / sprite 名，
 * 与构建期枚举烘焙出来的名字对不上**。索引名只要差一个字符，运行时就会静默
 * 少画一层（fail-closed），肉眼很难发现是「规则错了」还是「本来就没有这套图」。
 *
 * 因此这里对每个已烘焙角色扫一遍「服装 × 肚 × 乳量 × 丁日 × 状态」的矩阵，
 * 把 `eaglovPortrait` 想要但 bundle 里没有的名字全部收集起来，要求为空。
 *
 * bundle 不存在（还没跑 `pnpm build-eaglov-portraits`）时整组跳过。
 */

import { existsSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { EagloVContext } from "../../../runtime/state/eaglov-context.js";
import { eaglovPortrait, type EagloVBundle } from "../../../runtime/state/eaglov-portrait.js";
import {
  EAGLOV_BELLIES,
  EAGLOV_BUSTS,
  EAGLOV_CLOTHINGS,
} from "../../../runtime/state/eaglov-layers.js";

const here = path.dirname(fileURLToPath(import.meta.url));
/** `EAGLOV_BUNDLE_FILE` 可以指向局部烘焙结果（`EAGLOV_ONLY=…` 的产物）。 */
const override = process.env.EAGLOV_BUNDLE_FILE;
const bundleFile = override
  ? path.resolve(override)
  : path.resolve(here, "../../../../web/app/game/eaglov-portraits.bundle.json");

const bundle: EagloVBundle = existsSync(bundleFile)
  ? (JSON.parse(readFileSync(bundleFile, "utf-8")) as EagloVBundle)
  : {};

const EMPTY: Readonly<Record<string, number>> = {};

function makeCtx(overrides: Partial<EagloVContext> = {}): EagloVContext {
  return {
    charaNum: 0,
    isTarget: true,
    clothing: "服",
    nudity: 20,
    bust: "普乳",
    belly: "",
    penis: "",
    fillRate: 0,
    fillRateV: 0,
    fillRateA: 0,
    selectCom: 0,
    prevCom: 0,
    timeStopped: false,
    asleep: false,
    sleepingTime: false,
    inSex: false,
    rage: false,
    isBunny: false,
    clothesSet: 0,
    checkNude: false,
    isLover: false,
    isAngry: false,
    isFallen: false,
    nowPeriod: 0,
    day: [3, 0, 0, 0],
    cflag: EMPTY,
    tflag: {},
    masterNowex: EMPTY,
    tcvar: EMPTY,
    talent: EMPTY,
    base: EMPTY,
    maxbase: EMPTY,
    ex: EMPTY,
    nowex: EMPTY,
    palam: EMPTY,
    abl: EMPTY,
    mark: EMPTY,
    equip: EMPTY,
    tequip: { Ａ性交: -1 },
    stain: {},
    flag: {},
    palamLv: () => 0,
    charismaTendency: () => 0,
    random: () => 0.5,
    ...overrides,
  };
}

/** 状态变体：覆盖表情判定与特效判定的主要分支。 */
const STATE_VARIANTS: readonly Partial<EagloVContext>[] = [
  {},
  { inSex: true, nowex: { TotalEX: 5 }, ex: { Ｃ絶頂: 10 } },
  { asleep: true },
  { timeStopped: true },
  { rage: true },
  { cflag: { 积攒度: 800, 诶嘿嘿: 1 }, tcvar: { 発情: 1 }, inSex: true },
  { fillRateV: 100, fillRateA: 90, tequip: { Ａ性交: 1, Ｖ性交: 1 } },
  { talent: { 恋慕: 1, 恋人: 1 }, base: { 情緒: 800 } },
  { cflag: { 睡眠: 0 }, tcvar: { 烂醉: 1 } },
  { mark: { 反発刻印: 1 } },
];

const characterIds = Object.keys(bundle);

describe.skipIf(characterIds.length === 0)("EagloV 烘焙包覆盖", () => {
  it.skipIf(Boolean(override))("bundle 至少包含 20 个角色", () => {
    expect(characterIds.length).toBeGreaterThanOrEqual(20);
  });

  for (const id of characterIds) {
    it(`角色 ${id}：规则想要的每一层都已烘焙`, () => {
      const entry = bundle[id]!;
      const charaNum = Number(id);
      const missing: string[] = [];
      for (const clothing of EAGLOV_CLOTHINGS) {
        // 上游 `EagloV_丁日判定`（`EagloV_ImgFunc.ERB:318-325`）只在「裸 / 胸罩」
        // 下返回丁日；其它服装下运行时永远拿不到丁日，矩阵必须跟着收窄。
        const penisOptions: readonly ("" | "丁日")[] =
          clothing === "裸" || clothing === "胸罩" ? ["", "丁日"] : [""];
        for (const belly of EAGLOV_BELLIES) {
          for (const bust of EAGLOV_BUSTS) {
            for (const penis of penisOptions) {
              for (const variant of STATE_VARIANTS) {
                const ctx = makeCtx({
                  charaNum,
                  clothing,
                  belly,
                  bust,
                  penis,
                  ...variant,
                });
                eaglovPortrait(entry, ctx, "standing", missing);
              }
            }
          }
        }
      }
      expect([...new Set(missing)].slice(0, 25)).toEqual([]);
    });
  }
});
