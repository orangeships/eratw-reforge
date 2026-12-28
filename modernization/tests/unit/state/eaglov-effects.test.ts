/**
 * EagloV 特效层判定 —— 上游 `EagloV_ImgFunc.ERB:1461-2522` 移植测试。
 *
 * 构造最小 `EagloVContext`：默认所有表为空 / 所有判定条件不满足；
 * `tequip["Ａ性交"] = -1` 表示「未插入」（上游 `SOURCE_POSE.ERB:208` 的初值）。
 */

import { describe, expect, it } from "vitest";
import type { EagloVContext } from "../../../runtime/state/eaglov-context.js";
import {
  EAGLOV_BUBBLE_NAMES,
  EAGLOV_EFFECT_SPRITE_NAMES,
  eaglovEffectLayers,
  type EagloVEffectLayer,
} from "../../../runtime/state/eaglov-effects.js";

function makeCtx(overrides: Partial<EagloVContext> = {}): EagloVContext {
  const empty: Readonly<Record<string, number>> = {};
  return {
    charaNum: 11,
    isTarget: false,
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
    day: [0, 0, 0, 0],
    cflag: empty,
    tflag: {},
    masterNowex: empty,
    tcvar: empty,
    talent: empty,
    base: empty,
    maxbase: empty,
    ex: empty,
    nowex: empty,
    palam: empty,
    abl: empty,
    mark: empty,
    equip: empty,
    tequip: { Ａ性交: -1 },
    stain: {},
    flag: {},
    palamLv: () => 0,
    charismaTendency: () => 0,
    random: () => 0.5,
    ...overrides,
  };
}

const hasOnly =
  (...names: string[]) =>
  (name: string): boolean =>
    names.includes(name);

const hasAll = (): boolean => true;

function layersOf(
  ctx: EagloVContext,
  has: (name: string) => boolean,
  expressions: readonly [string, string] = ["通常", ""],
  special: readonly EagloVEffectLayer[] = [],
): EagloVEffectLayer[] {
  return eaglovEffectLayers(ctx, expressions, special, has);
}

describe("eaglovEffectLayers — 追加顺序", () => {
  it("所有条件都不满足 → 空数组（即使所有 sprite 都存在）", () => {
    expect(layersOf(makeCtx(), hasAll)).toEqual([]);
    expect(layersOf(makeCtx(), () => false)).toEqual([]);
  });

  it("面红 + 泪 → 顺序正确", () => {
    const ctx = makeCtx({
      base: { 酒気: 100 },
      maxbase: { 酒気: 500 },
      talent: { 心情: -1 },
    });
    const has = hasOnly("EagloV11_颜效_面红", "EagloV11_颜效_睁目眼泪");
    expect(layersOf(ctx, has)).toEqual([
      { primary: "EagloV11_颜效_面红", secondary: "" },
      { primary: "EagloV11_颜效_睁目眼泪", secondary: "" },
    ]);
  });

  it("特殊效果 hook 最先，且全部特效按上游顺序追加", () => {
    const ctx = makeCtx({
      isTarget: true,
      penis: "丁日",
      belly: "",
      cflag: { 积攒度: 700, 累計精飲: 5000, 口内精液: 2 },
      tcvar: { 発情: 1, 心情气泡: 1 },
      talent: { 心情: -1 },
      base: { 酒気: 100, 勃起: 800 },
      maxbase: { 酒気: 500 },
      nowex: { 射精: 1, 放尿: 2 },
      tequip: { 振動棒: 1, Ａ性交: -1 },
      random: () => 0, // RAND:3 == 0 → 跳蛋塞入
      palamLv: (name, div) => (name === "欲情" && div === 5 ? 4 : 0),
    });
    const has = hasOnly(
      "EagloV11_特殊",
      "EagloV11_颜效_面红",
      "EagloV11_颜效_睁目眼泪",
      "EagloV11_颜效_颊红",
      "EagloV11_颜效_心眼",
      "EagloV11_颜效_喘息",
      "EagloV_颜效_喘息",
      "EagloV11_丁液_射精",
      "EagloV11_特效_精胃",
      "EagloV11_气泡_睡眠",
      "EagloV_左断_跳蛋塞入",
      "EagloV_右断_放尿",
    );
    const special: EagloVEffectLayer[] = [{ primary: "EagloV11_特殊", secondary: "" }];
    expect(layersOf(ctx, has, ["通常", "通常1"], special)).toEqual([
      { primary: "EagloV11_特殊", secondary: "" },
      { primary: "EagloV11_颜效_面红", secondary: "" },
      { primary: "EagloV11_颜效_睁目眼泪", secondary: "EagloV11_颜效_睁目眼泪" },
      { primary: "EagloV11_颜效_颊红", secondary: "" },
      { primary: "EagloV11_颜效_心眼", secondary: "EagloV11_颜效_心眼" },
      { primary: "EagloV11_颜效_喘息", secondary: "EagloV_颜效_喘息" },
      { primary: "EagloV11_丁液_射精", secondary: "" },
      { primary: "ダミー", secondary: "EagloV11_特效_精胃" },
      { primary: "EagloV11_气泡_睡眠", secondary: "EagloV11_气泡_睡眠" },
      { primary: "ダミー", secondary: "EagloV_左断_跳蛋塞入" },
      { primary: "ダミー", secondary: "EagloV_右断_放尿" },
    ]);
  });

  it("颊红成功时不出现目黑线", () => {
    const ctx = makeCtx({
      palamLv: (name, div) => (name === "好意" && div === 6 ? 6 : 0),
    });
    const result = layersOf(ctx, hasAll);
    expect(result).toEqual([{ primary: "EagloV11_颜效_颊红", secondary: "" }]);
    expect(result.some((layer) => layer.primary.includes("黑线"))).toBe(false);
  });

  it("颊红失败且不满足指令失败判定 → 不追加目黑线", () => {
    const ctx = makeCtx({ isTarget: true });
    expect(layersOf(ctx, hasAll).some((layer) => layer.primary.includes("黑线"))).toBe(false);
  });

  it("指令失败判定：诶嘿嘿 + TFLAG:153==0 → 目黑线触发", () => {
    const ctx = makeCtx({ cflag: { 诶嘿嘿: 1 }, tflag: { 103: 11, 153: 0 } });
    expect(layersOf(ctx, hasOnly("EagloV11_颜效_睁目黑线"))).toEqual([
      { primary: "EagloV11_颜效_睁目黑线", secondary: "" },
    ]);
  });

  it("指令失败判定：TFLAG:153 < 0 → 目黑线；PREVCOM=400 移动不判失败", () => {
    const failed = makeCtx({ isTarget: true, tflag: { 153: -1 } });
    expect(layersOf(failed, hasAll)).toEqual([
      { primary: "EagloV11_颜效_睁目黑线", secondary: "" },
    ]);
    const movement = makeCtx({ isTarget: true, prevCom: 400 });
    expect(layersOf(movement, hasAll)).toEqual([]);
  });

  it("吐息：口2 小口/大口 + 発情判定 → 主角色/次全局", () => {
    const ctx = makeCtx({
      cflag: { 积攒度: 700 },
      tcvar: { 発情: 1 },
    });
    const has = hasOnly("EagloV11_颜效_喘息", "EagloV_颜效_喘息");
    expect(layersOf(ctx, has, ["通常", "通常1"])).toEqual([
      { primary: "EagloV11_颜效_喘息", secondary: "EagloV_颜效_喘息" },
    ]);
  });
});

describe("丁液 / 精胃 / 气泡 命中分支", () => {
  it("丁液：NOWEX:射精 → 射精层", () => {
    const ctx = makeCtx({ penis: "丁日", nowex: { 射精: 1 } });
    expect(layersOf(ctx, hasOnly("EagloV11_丁液_射精"))).toEqual([
      { primary: "EagloV11_丁液_射精", secondary: "" },
    ]);
  });

  it("丁液：妊肚时优先膨腹层，缺 sprite 时回退普通层", () => {
    const ctx = makeCtx({ penis: "丁日", belly: "膨腹", nowex: { 射精: 1 } });
    expect(layersOf(ctx, hasAll)).toEqual([
      { primary: "EagloV11_丁液_膨腹_射精", secondary: "" },
    ]);
    expect(
      layersOf(ctx, hasOnly("EagloV11_丁液_射精", "EagloV11_占位不存在的膨腹层")),
    ).toEqual([{ primary: "EagloV11_丁液_射精", secondary: "" }]);
  });

  it("丁液：EX:射精 > 5 → 垂精；BASE:勃起 >= 800 → 先汁", () => {
    const ejaculated = makeCtx({ penis: "丁日", ex: { 射精: 6 } });
    expect(layersOf(ejaculated, hasOnly("EagloV11_丁液_垂精"))).toEqual([
      { primary: "EagloV11_丁液_垂精", secondary: "" },
    ]);

    const erected = makeCtx({ penis: "丁日", base: { 勃起: 800 } });
    expect(layersOf(erected, hasOnly("EagloV11_丁液_先汁"))).toEqual([
      { primary: "EagloV11_丁液_先汁", secondary: "" },
    ]);
  });

  it("丁液：时停不追加", () => {
    const ctx = makeCtx({ penis: "丁日", nowex: { 射精: 1 }, timeStopped: true });
    expect(layersOf(ctx, hasAll)).toEqual([]);
  });

  it("精胃：累計精飲 >= 5000 且 口内精液 == 2 → 主ダミー/次精胃", () => {
    const ctx = makeCtx({ cflag: { 累計精飲: 5000, 口内精液: 2 } });
    expect(layersOf(ctx, hasOnly("EagloV11_特效_精胃"))).toEqual([
      { primary: "ダミー", secondary: "EagloV11_特效_精胃" },
    ]);
    const below = makeCtx({ cflag: { 累計精飲: 4999, 口内精液: 2 } });
    expect(layersOf(below, hasAll)).toEqual([]);
  });

  it("气泡：TFLAG:103 == CHARA 满足前置（isTarget=false 也可）", () => {
    const fromTflag = makeCtx({
      isTarget: false,
      tflag: { 103: 11 },
      tcvar: { 心情气泡: 1 },
    });
    expect(layersOf(fromTflag, hasOnly("EagloV11_气泡_睡眠"))).toEqual([
      { primary: "EagloV11_气泡_睡眠", secondary: "EagloV11_气泡_睡眠" },
    ]);
    const other = makeCtx({
      isTarget: false,
      tflag: { 103: 12 },
      tcvar: { 心情气泡: 1 },
    });
    expect(layersOf(other, hasAll)).toEqual([]);
  });

  it("气泡：指令失败 → 流汗权重生效", () => {
    const ctx = makeCtx({
      isTarget: true,
      cflag: { 诶嘿嘿: 1 },
      random: () => 0.9,
    });
    expect(layersOf(ctx, hasOnly("EagloV11_气泡_流汗"))).toEqual([
      { primary: "EagloV11_气泡_流汗", secondary: "EagloV11_气泡_流汗" },
    ]);
  });

  it("气泡：TCVAR:心情气泡 缓存分支（角色专属优先，回退全局）", () => {
    const ctx = makeCtx({ isTarget: true, tcvar: { 心情气泡: 1 } });
    expect(layersOf(ctx, hasOnly("EagloV11_气泡_睡眠"))).toEqual([
      { primary: "EagloV11_气泡_睡眠", secondary: "EagloV11_气泡_睡眠" },
    ]);
    expect(layersOf(ctx, hasOnly("EagloV_气泡_睡眠"))).toEqual([
      { primary: "EagloV_气泡_睡眠", secondary: "EagloV_气泡_睡眠" },
    ]);
  });

  it("气泡：加权抽取命中「沉默」（random=0.9）而不命中无气泡", () => {
    const ctx = makeCtx({ isTarget: true, random: () => 0.9 });
    expect(layersOf(ctx, hasOnly("EagloV11_气泡_沉默"))).toEqual([
      { primary: "EagloV11_气泡_沉默", secondary: "EagloV11_气泡_沉默" },
    ]);
    const noBubble = makeCtx({ isTarget: true, random: () => 0.5 });
    expect(layersOf(noBubble, hasAll)).toEqual([]);
  });

  it("气泡：ブチギレ（现代键 勃然大怒）重置为全负面权重", () => {
    const ctx = makeCtx({
      isTarget: true,
      cflag: { 勃然大怒: 1 },
      random: () => 0.99,
    });
    expect(layersOf(ctx, hasOnly("EagloV11_气泡_愤怒"))).toEqual([
      { primary: "EagloV11_气泡_愤怒", secondary: "EagloV11_气泡_愤怒" },
    ]);
  });

  it("气泡：非目标 / 时停不追加", () => {
    const cached = { 心情气泡: 1 };
    expect(layersOf(makeCtx({ isTarget: false, tcvar: cached }), hasAll)).toEqual([]);
    expect(
      layersOf(makeCtx({ isTarget: true, timeStopped: true, tcvar: cached }), hasAll),
    ).toEqual([]);
  });
});

describe("断面（左断 / 右断）活分支", () => {
  it("缺失的关系槽不等于玩家 0，也不消耗随机数", () => {
    const ctx = makeCtx({ tequip: {}, random: () => { throw new Error("inactive relation rolled"); } });
    expect(layersOf(ctx, hasOnly("EagloV_左断_肠插入"))).toEqual([]);
  });

  it("左断：振動棒 + RAND:3 == 0 → 跳蛋塞入", () => {
    const ctx = makeCtx({ tequip: { 振動棒: 1, Ａ性交: -1 }, random: () => 0 });
    expect(layersOf(ctx, hasOnly("EagloV_左断_跳蛋塞入"))).toEqual([
      { primary: "ダミー", secondary: "EagloV_左断_跳蛋塞入" },
    ]);
  });

  it("左断：肛用振動棒 + RAND:2 真 → 肠振动棒", () => {
    const ctx = makeCtx({ tequip: { 肛用振動棒: 1, Ａ性交: -1 }, random: () => 0.9 });
    expect(layersOf(ctx, hasOnly("EagloV_左断_肠振动棒"))).toEqual([
      { primary: "ダミー", secondary: "EagloV_左断_肠振动棒" },
    ]);
  });

  it("左断：Ａ性交 > -1 + RAND:2 真 → 肠插入", () => {
    const ctx = makeCtx({ tequip: { Ａ性交: 0 }, random: () => 0.9 });
    expect(layersOf(ctx, hasOnly("EagloV_左断_肠插入"))).toEqual([
      { primary: "ダミー", secondary: "EagloV_左断_肠插入" },
    ]);
  });

  it("右断：NOWEX:放尿 >= 2 → 主ダミー / 次放尿；潤滑 >= 4 优先湿穴放尿", () => {
    const ctx = makeCtx({ nowex: { 放尿: 2 } });
    expect(layersOf(ctx, hasOnly("EagloV_右断_放尿"))).toEqual([
      { primary: "ダミー", secondary: "EagloV_右断_放尿" },
    ]);
    const wet = makeCtx({
      nowex: { 放尿: 2 },
      palamLv: (name, div) => (name === "潤滑" && div === 5 ? 4 : 0),
    });
    expect(layersOf(wet, hasOnly("EagloV_右断_湿穴放尿", "EagloV_右断_放尿"))).toEqual([
      { primary: "ダミー", secondary: "EagloV_右断_湿穴放尿" },
    ]);
  });

  it("右断：NOWEX:放尿 < 2 不追加", () => {
    const ctx = makeCtx({ nowex: { 放尿: 1 } });
    expect(layersOf(ctx, hasAll)).toEqual([]);
  });

  it("左断：诶嘿嘿 + fillRateV 分档（内射后1 / 精液羊水）", () => {
    const low = makeCtx({ cflag: { 诶嘿嘿: 1 }, fillRateV: 20 });
    expect(layersOf(low, hasOnly("EagloV_左断_内射后1"))).toEqual([
      { primary: "ダミー", secondary: "EagloV_左断_内射后1" },
    ]);
    const pregnant = makeCtx({
      cflag: { 诶嘿嘿: 1, 妊娠経過日数: 40 },
      fillRateV: 100,
    });
    expect(layersOf(pregnant, hasOnly("EagloV11_左断_精液羊水"))).toEqual([
      { primary: "ダミー", secondary: "EagloV11_左断_精液羊水" },
    ]);
  });

  it("右断：NOWEX:放尿 >= 2 + fillRateV >= 30 → 溢精放尿 优先", () => {
    const ctx = makeCtx({ nowex: { 放尿: 2 }, fillRateV: 30 });
    expect(
      layersOf(
        ctx,
        hasOnly("EagloV_右断_溢精放尿", "EagloV_右断_湿穴放尿", "EagloV_右断_放尿"),
      ),
    ).toEqual([{ primary: "ダミー", secondary: "EagloV_右断_溢精放尿" }]);
  });

  it("指令判定：撫腹（PREVCOM=306 + TFLAG:103）→ 足月胎儿", () => {
    const ctx = makeCtx({
      prevCom: 306,
      tflag: { 103: 11 },
      cflag: { 妊娠経過日数: 40 },
    });
    expect(layersOf(ctx, hasOnly("EagloV_左断_足月胎儿"))).toEqual([
      { primary: "EagloV_左断_足月胎儿", secondary: "" },
    ]);
  });

  it("指令判定：子宫口（TFLAG:103 + TFLAG:151=7）+ 主人射精 → 子宫内射2", () => {
    const ctx = makeCtx({
      tflag: { 103: 11, 151: 7 },
      masterNowex: { 射精: 1 },
      fillRateV: 20,
    });
    expect(layersOf(ctx, hasOnly("EagloV_左断_子宫内射2"))).toEqual([
      { primary: "EagloV_左断_子宫内射2", secondary: "" },
    ]);
  });

  it("指令判定：Ａ展示（PREVCOM=4 + TFLAG:103）→ 左断肠储精罐 / 右断肛門展示", () => {
    const left = makeCtx({ prevCom: 4, tflag: { 103: 11 }, fillRateA: 80 });
    expect(layersOf(left, hasOnly("EagloV_左断_肠储精罐"))).toEqual([
      { primary: "ダミー", secondary: "EagloV_左断_肠储精罐" },
    ]);
    const right = makeCtx({ prevCom: 4, tflag: { 103: 11 } });
    expect(layersOf(right, hasOnly("EagloV_右断_肛門展示"))).toEqual([
      { primary: "EagloV_右断_肛門展示", secondary: "" },
    ]);
  });

  it("指令判定：Ｖ展示（PREVCOM=1 + TFLAG:103）+ 潤滑 >= 4 → 湿穴展示", () => {
    const ctx = makeCtx({
      prevCom: 1,
      tflag: { 103: 11 },
      palamLv: (name, div) => (name === "潤滑" && div === 5 ? 4 : 0),
    });
    expect(layersOf(ctx, hasOnly("EagloV_右断_湿穴展示", "EagloV_右断_穴展示"))).toEqual([
      { primary: "EagloV_右断_湿穴展示", secondary: "" },
    ]);
  });

  it("指令判定：放尿（PREVCOM=144 + TFLAG:103）→ 右断放尿", () => {
    const ctx = makeCtx({ prevCom: 144, tflag: { 103: 11 } });
    expect(layersOf(ctx, hasOnly("EagloV_右断_放尿"))).toEqual([
      { primary: "EagloV_右断_放尿", secondary: "" },
    ]);
  });

  it("指令判定：飲精（TFLAG:103 + 主人射精 + PREVCOM=120）→ 精胃主层", () => {
    const ctx = makeCtx({
      prevCom: 120,
      tflag: { 103: 11 },
      masterNowex: { 射精: 1 },
      cflag: { 累計精飲: 5000 },
    });
    expect(layersOf(ctx, hasOnly("EagloV11_特效_精胃"))).toEqual([
      { primary: "EagloV11_特效_精胃", secondary: "" },
    ]);
  });
});

describe("静态全表", () => {
  it("EAGLOV_EFFECT_SPRITE_NAMES 非空且包含断面与气泡族", () => {
    expect(EAGLOV_EFFECT_SPRITE_NAMES.length).toBeGreaterThan(0);
    const names = new Set(EAGLOV_EFFECT_SPRITE_NAMES);
    expect(names.has("EagloV_颜效_喘息")).toBe(true);
    expect(names.has("EagloV_左断_跳蛋塞入")).toBe(true);
    expect(names.has("EagloV_左断_精液羊水")).toBe(true);
    expect(names.has("EagloV_右断_放尿")).toBe(true);
    expect(names.has("EagloV_气泡_愤怒")).toBe(true);
    expect(names.has("EagloV11_颜效_面红")).toBe(true);
    expect(names.has("EagloV11_丁液_膨腹_射精")).toBe(true);
    expect(names.has("EagloV11_气泡_睡眠")).toBe(true);
    expect(names.has("EagloV72_特效_精胃")).toBe(true);
    expect(names.has("ダミー")).toBe(false);
  });

  it("EAGLOV_BUBBLE_NAMES 是下标 1..13 的 13 个名字", () => {
    expect([...EAGLOV_BUBBLE_NAMES]).toEqual([
      "睡眠",
      "醉酒",
      "欲求",
      "不悦",
      "疑惑",
      "沉默",
      "愉悦",
      "羞涩",
      "绝顶",
      "悲伤",
      "惊讶",
      "流汗",
      "愤怒",
    ]);
  });
});
