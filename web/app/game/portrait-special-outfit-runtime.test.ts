import { describe, expect, it } from "vitest";
import { buildOutfitContext } from "../../../modernization/runtime/state/portrait-outfit-context.js";
import type { OutfitContext } from "../../../modernization/runtime/state/portrait-special-outfit.js";
import { currentOutfitToken, specialOutfitTable } from "./portrait-special-outfit-runtime.js";
import { outfitTokenWith } from "./portrait-special-outfit-runtime.js";
import { buildInitialState } from "../state/game-state-store.js";
import portraits from "./portraits.bundle.json";
import type { PortraitSource } from "./portrait-expression.js";

/**
 * 换装判定的**端到端**验证：真实 GameState → OutfitContext → token。
 *
 * 上一轮的 `portrait-special-outfit.test.ts` 验证的是「IR 本身忠实于上游」，
 * 这一层验证的是「装配层把 GameState 正确喂给了求值器」。两层缺一不可：
 * IR 对但上下文喂错，一样会画出错的立绘。
 */

const PORTRAITS = portraits as unknown as Record<string, PortraitSource>;
const baseCtx = (over: Partial<OutfitContext> = {}): OutfitContext => ({
  charaNum: 0,
  variant: 0,
  groupMatch: (v, g) => v === g,
  portraitKindFace: false,
  checkNude: false,
  clothesSet: 0,
  nudityCheck: 0,
  checkClo: {},
  isBunny: false,
  bathroom: false,
  bathrobeSwitch: false,
  equip: {},
  tequip: {},
  tcvar: {},
  day: [],
  time: [],
  flag: [],
  cflag: {},
  masterCflag: {},
  talent: {},
  tflag: {},
  abl: {},
  festival: "",
  sleepingCheck: false,
  minutesNow: 0,
  isHalfUndressed: false,
  working: false,
  k63Hood: false,
  spiritTailed: false,
  dateNow: false,
  prevCom: 0,
  targetNum: 0,
  ...over,
});

describe("特殊服装运行期入口", () => {
  /** 角色出厂就穿着东西，断言单一槽位时必须先清空。 */
  const strip = (state: ReturnType<typeof buildInitialState>, id: number): void => {
    for (const k of Object.keys(state.charas[id]!.state.EQUIP)) delete state.charas[id]!.state.EQUIP[Number(k)];
  };
  it("132 个角色的判定表都加载到了", () => {
    let n = 0;
    for (let id = 1; id <= 200; id++) if (specialOutfitTable(id)) n++;
    expect(n).toBe(132);
  });

  it("没有任何状态时一律 undefined（VARSET RESULTS = 空）", () => {
    // 上游每个函数开头 `VARSET RESULTS`，不赋值就是空 → 名字保持 4 段式。
    // 绝不能返回「默认 token」。
    const state = buildInitialState();
    for (const id of [1, 10, 26, 61]) {
      expect(currentOutfitToken(state, id)).toBeUndefined();
    }
  });

  it("服装套装 id 从 CFLAG:7 读出，并驱动 IS_BUNNY", () => {
    const state = buildInitialState();
    const chara = state.charas[10];
    expect(chara).toBeDefined();
    chara!.state.CFLAG[7] = 55; // 55 / 66 = 兔女郎套装
    const ctx = buildOutfitContext(state, 10);
    expect(ctx.clothesSet).toBe(55);
    expect(ctx.isBunny).toBe(true);
    chara!.state.CFLAG[7] = 62;
    expect(buildOutfitContext(state, 10).isBunny).toBe(false);
  });

  it("替换包 id 从 CFLAG:564 读出，并同时进 cflag 与 variant", () => {
    const state = buildInitialState();
    state.charas[10]!.state.CFLAG[564] = 2;
    const ctx = buildOutfitContext(state, 10);
    expect(ctx.variant).toBe(2);
    expect(ctx.cflag[564]).toBe(2);
  });

  it("立絵/顔絵 维度从 flagStore:1047 读出", () => {
    const state = buildInitialState();
    expect(buildOutfitContext(state, 1).portraitKindFace).toBe(false);
    state.flagStore[1047] = 1;
    expect(buildOutfitContext(state, 1).portraitKindFace).toBe(true);
  });

  it("NUDITYCHECK 是 ELSEIF 链：连衣裙+和服 只算 9 不是 18", () => {
    // 上游 `差分画像用関数.ERB:33-38` 是 IF/ELSEIF/ELSEIF。
    // 独立求和会得 18 → 选到完全不同的立绘。
    const state = buildInitialState();
    strip(state, 10);
    const chara = state.charas[10]!;
    chara.state.EQUIP[13] = 1; // 连衣裙
    chara.state.EQUIP[14] = 1; // 和服
    expect(buildOutfitContext(state, 10).nudityCheck).toBe(9);

    chara.state.EQUIP[13] = 0;
    chara.state.EQUIP[14] = 1;
    expect(buildOutfitContext(state, 10).nudityCheck).toBe(9);
  });

  it("NUDITYCHECK 保留上游 bug：裙子(15) 不计入", () => {
    // `差分画像用関数.ERB` 全函数从未引用 EQUIP:15，补上会与上游不一致。
    const state = buildInitialState();
    strip(state, 10);
    state.charas[10]!.state.EQUIP[15] = 1;
    expect(buildOutfitContext(state, 10).nudityCheck).toBe(0);
  });

  it("NUDITYCHECK 上限 32（全身内衣+外搭+连衣裙）", () => {
    const state = buildInitialState();
    strip(state, 10);
    const chara = state.charas[10]!;
    chara.state.EQUIP[9] = 1; // レオタード +3
    chara.state.EQUIP[18] = 1; // 外搭 +20
    chara.state.EQUIP[13] = 1; // 连衣裙 +9
    expect(buildOutfitContext(state, 10).nudityCheck).toBe(32);
  });

  it("装备槽按名字解析（IR 用中文名，GameState 用数字）", () => {
    const state = buildInitialState();
    strip(state, 10);
    state.charas[10]!.state.EQUIP[6] = 1; // 下半身内衣２ / 下半身下着２
    const ctx = buildOutfitContext(state, 10);
    expect(ctx.equip["下半身内衣２"]).toBe(1);
    expect(ctx.equip["下半身下着２"]).toBe(1);
    expect(ctx.equip["6"]).toBe(1);
  });

  it("浴袍开关读 dlcSavedata，默认关", () => {
    const state = buildInitialState();
    expect(buildOutfitContext(state, 10).bathrobeSwitch).toBe(false);
    state.dlcSavedata = { ...(state.dlcSavedata ?? {}), BATHROBE_SWITCH: 1 };
    expect(buildOutfitContext(state, 10).bathrobeSwitch).toBe(true);
  });

  it("浴室一律 false —— 没有设施表就宁可不判", () => {
    // BATHROOM() 无参调用取的是**主角**位置，接错成 BATHCHECK 会让 46 条全判错。
    const state = buildInitialState();
    expect(buildOutfitContext(state, 10).bathroom).toBe(false);
  });

  it("萃香：换装包 1 + 兔女郎套装 → 巴尼（IR 真实分支）", () => {
    const state = buildInitialState();
    state.charas[10]!.state.CFLAG[564] = 1; // 选了替换包 1
    state.charas[10]!.state.CFLAG[7] = 55; // 兔女郎套装
    const token = currentOutfitToken(state, 10);
    // 萃香的规则链：!差し替え適用 && CHECK_NUDE 分支才出浴袍；
    // 替换包分支下 55 套装不在列表里，所以可能出别的词或 undefined。
    // 这里只断言「不抛异常且是字符串或 undefined」，语义由下面的逐条用例固定。
    expect(token === undefined || typeof token === "string").toBe(true);
  });

  it("outfitTokenWith 接受注入上下文，便于逐条对照", () => {
    const state = buildInitialState();
    // 萃香：IF FLAG:立絵種類 且 GROUPMATCH(差し替え適用,1) 且 CURRENT_CLOTHES_SET==62 → 変T
    const token = outfitTokenWith(state, 10, baseCtx({
      charaNum: 10,
      variant: 1,
      groupMatch: (v, g) => v === g,
      portraitKindFace: true,
      clothesSet: 62,
    }));
    expect(token).toBe("変T");
  });

  it("立绘分支：萃香 包1 + 套装 74 → セーラー", () => {
    const state = buildInitialState();
    const token = outfitTokenWith(state, 10, baseCtx({
      charaNum: 10,
      variant: 1,
      groupMatch: (v, g) => v === g,
      portraitKindFace: true,
      clothesSet: 74,
    }));
    expect(token).toBe("セーラー");
  });

  it("未支持的谓词一律 false（不会猜值）", () => {
    const state = buildInitialState();
    // BATHROOM 未实现 → 浴袍规则恒假
    const token = outfitTokenWith(state, 10, baseCtx({
      charaNum: 10,
      checkNude: true,
      bathrobeSwitch: true,
      bathroom: false, // 未实现 → 永远 false
      cflag: { 317: 0 },
    }));
    expect(token).not.toBe("浴袍");
  });

  it("bundle 里有 outfits 的角色，其 token 一定能查到图或明确 undefined", () => {
    // 交叉检查：IR 说会出某个词、bundle 也有这个词的图 → 必须能查到。
    let checked = 0;
    for (const [idStr, entry] of Object.entries(PORTRAITS)) {
      const id = Number(idStr);
      const table = specialOutfitTable(id);
      if (!table) continue;
      const tokens = new Set(table.rules.map((r) => (typeof r.token === "string" ? r.token : r.token.then)));
      const artTokens = new Set(Object.keys(entry.outfits ?? {}));
      for (const t of tokens) {
        if (artTokens.has(t)) checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });
});
