import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  evalOutfitCond,
  resolveSpecialOutfit,
  type OutfitCond,
  type OutfitContext,
  type SpecialOutfitTable,
} from "../../../modernization/runtime/state/portrait-special-outfit.js";

/**
 * 特殊服装差分 IR 的**回归测试**。
 *
 * 这里每一条都对应一个**已经真实发生过、并会画错图**的抽取 bug。
 * 抽取器（`modernization/scripts/build-special-outfit.ts`）的产物是构建期
 * 生成的 JSON，本身没有单元测试入口；所以这里直接对着
 * `web/app/game/special-outfit.bundle.json` 断言 —— 抽取器重跑后测试就会
 * 立刻发现回归。
 *
 * 上游目录全程只读，测试也只读。
 */

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, "./special-outfit.bundle.json");

const tables: SpecialOutfitTable[] = JSON.parse(readFileSync(OUT, "utf-8"));
const byNum = new Map(tables.map((t) => [t.charaNum, t]));

const CTX_BASE: OutfitContext = {
  charaNum: 0,
  variant: 0,
  groupMatch: () => false,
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
};

const ctx = (over: Partial<OutfitContext> = {}): OutfitContext => ({ ...CTX_BASE, ...over });

/** 把条件树压成可断言的字符串，失败时能一眼看出结构差异。 */
function show(c: OutfitCond): string {
  switch (c.k) {
    case "always": return "T";
    case "flagFace": return "FACE";
    case "variantTruthy": return "VAR";
    case "variantEq": return `VAR==${c.v}`;
    case "checkNude": return "NUDE";
    case "bathrobeSwitch": return "ROBE";
    case "bathroom": return "BATH";
    case "isBunny": return "BUNNY";
    case "checkClo": return `CLO(${c.name})`;
    case "clothesSetEq": return `SET==${c.v}`;
    case "clothesSetIn": return `SET∈${c.ids.join("|")}`;
    case "cflagTruthy": return `CF${c.id}`;
    case "cflagEq": return `CF${c.id}==${c.v}`;
    case "cflagCmp": return `CF${c.id}${c.op}${c.v}`;
    case "equipTruthy": return `EQ(${c.slot})`;
    case "equipEq": return `EQ(${c.slot})==${c.v}`;
    case "equipNe": return `EQ(${c.slot})!=${c.v}`;
    case "dayEq": return `DAY${c.n}==${c.v}`;
    case "timeEq": return `TIME${c.n}==${c.v}`;
    case "dayIn": return `DAY${c.n}∈[${c.lo}..${c.hi}]`;
    case "cflagIn": return `CF${c.id}∈[${c.lo}..${c.hi}]`;
    case "nudityCheckCase": return `NUDE∈[${c.lo}..${c.hi}]`;
    case "nudityCheckIn": return `NUDE∈[${c.lo}..${c.hi}]`;
    case "talentTruthy": return `TAL(${c.name})`;
    case "talentCmp": return `TAL(${c.name})${c.op}${c.v}`;
    case "ablTruthy": return `ABL${c.id}`;
    case "tcvarTruthy": return `TC(${c.name})`;
    case "sleepingCheck": return "SLEEP";
    case "working": return "WORK";
    case "and": return `(${c.items.map(show).join("&")})`;
    case "or": return `(${c.items.map(show).join("|")})`;
    case "not": return `!${show(c.item)}`;
    case "unsupported": return `?${c.why}`;
    default: return `?${(c as { k: string }).k}`;
  }
}

describe("特殊服装 IR —— 抽取产物", () => {
  it("132 个角色全部抽到表", () => {
    expect(tables.length).toBe(132);
  });

  it("规则总数是 1287（golden 快照）", () => {
    // 1287 = 上游 1289 条带词 RESULTS，减去 小悪魔 `[SKIPSTART]` 块里的
    // `_Ｓ` / `_Ｍ` 两条（运行期不执行，见 build-special-outfit.ts 的注释）。
    // 抽取器少抽/多抽一条都会在这里暴露。
    expect(tables.reduce((n, t) => n + t.rules.length, 0)).toBe(1287);
  });

  it("7 个角色上游本来就没有任何 RESULTS（只有空 IF FLAG 骨架）", () => {
    // 不是抽取漏了：这 7 个的 `@IMAGE_I<n>_特殊服装` 函数体里 `RESULTS =`
    // 确实是 0 条，覆盖率自检 expected==0 放行。改动它们前先回查上游。
    const empty = tables.filter((t) => t.rules.length === 0).map((t) => t.charaNum).sort((a, b) => a - b);
    expect(empty).toEqual([69, 125, 143, 144, 153, 154, 157]);
  });

  it("没有无条件规则（上游 0 条无条件，两边必须一致）", () => {
    for (const t of tables) {
      for (const r of t.rules) {
        expect(r.when.k, `角色 ${t.charaNum} 出现无条件规则`).not.toBe("always");
      }
    }
  });

  it("token 不带前导下划线（拼名时由调用方补 `_`）", () => {
    const strTok = (r: SpecialOutfitTable["rules"][number]): string =>
      typeof r.token === "string" ? r.token : r.token.then;
    for (const t of tables) {
      for (const r of t.rules) {
        expect(strTok(r).startsWith("_"), `角色 ${t.charaNum} token=${strTok(r)}`).toBe(false);
      }
    }
  });
});

describe("回归：ELSE 分支的 not() 必须真的压栈", () => {
  // 上游 `Chara_data_61_妹紅.ERB:134-176`
  //   IF CFLAG:61:差し替え適用 == 3
  //     IF CHECK_NUDE(CHARA) … ELSE … SIF DAY:2 == 2 → RESULTS = _夏服
  //   ELSEIF CFLAG:61:差し替え適用 … ELSE … SIF BATHROBE… → _浴袍
  // 曾经 ELSE 里的 `_夏服` 挂着 `CHECK_NUDE`（没取反）——正好画反。
  it("妹紅的 _夏服 挂在 !CHECK_NUDE 上", () => {
    const t = byNum.get(61)!;
    const summer = t.rules.filter((r) => r.token === "夏服");
    expect(summer.length).toBe(2);
    // 第 1 条走 `差し替え適用 == 3` 分支（要 variant=3），第 2 条走 ELSE（要 variant=0）
    const variants = [3, 0];
    summer.forEach((r, i) => {
      expect(show(r.when)).toContain("!NUDE");
      const day = [0, 0, 2];
      const v = variants[i]!;
      expect(evalOutfitCond(r.when, ctx({ variant: v, checkNude: true, day })), `第 ${i + 1} 条 裸体时不该出夏服`).toBe(false);
      expect(evalOutfitCond(r.when, ctx({ variant: v, checkNude: false, day })), `第 ${i + 1} 条 穿衣服时应出夏服`).toBe(true);
    });
  });

  it("妹紅的 _夏服 条件是 DAY:2==2（不是占位 0）", () => {
    const t = byNum.get(61)!;
    const summer = t.rules.filter((r) => r.token === "夏服");
    // 第 1 条走 `差し替え適用 == 3` 分支，第 2 条走 ELSE 分支，variant 不同
    expect(summer.length).toBe(2);
    for (const r of summer) {
      expect(show(r.when)).toContain("DAY2==2");
    }
    const [v3, els] = summer as [(typeof summer)[number], (typeof summer)[number]];
    expect(evalOutfitCond(v3.when, ctx({ variant: 3, checkNude: false, day: [0, 0, 2] }))).toBe(true);
    expect(evalOutfitCond(v3.when, ctx({ variant: 3, checkNude: false, day: [0, 0, 0] }))).toBe(false);
    expect(evalOutfitCond(els.when, ctx({ variant: 0, checkNude: false, day: [0, 0, 2] }))).toBe(true);
    expect(evalOutfitCond(els.when, ctx({ variant: 0, checkNude: false, day: [0, 0, 0] }))).toBe(false);
  });
});

describe("回归：内层 IF 返回必须收条件栈（不能泄漏给兄弟分支）", () => {
  // `Chara_data_61_妹紅.ERB:138-142` 是一个**空分支**的 `IF FLAG:立絵種類`。
  // 曾经它的条件泄漏到外层，让 `_夏服` 多带一个 FACE。
  it("妹紅的规则里没有多出来的 FACE 条件", () => {
    const t = byNum.get(61)!;
    for (const r of t.rules) {
      expect(show(r.when), `角色 61 规则泄漏了条件栈`).not.toContain("FACE");
    }
  });

  it("萃香的脸绘/立绘分支各自只带一个 FACE", () => {
    const t = byNum.get(10)!;
    for (const r of t.rules) {
      const s = show(r.when);
      const faceCount = (s.match(/FACE/g) ?? []).length;
      expect(faceCount, `萃香规则 FACE 出现 ${faceCount} 次: ${s}`).toBeLessThanOrEqual(1);
    }
  });
});

describe("回归：ELSEIF 链必须显式带上前面分支的取反", () => {
  // 上游 `Chara_data_10_萃香.ERB:196-219`
  //   IF (bra_visible && 下着２ != 0)      → _下着
  //   ELSEIF (bra_visible && 下着２ == 0) → _ノーパン下着
  //   ELSEIF (没穿上衣 && 下半身内衣２ != 0) → IF CF651==18 _固有下着 ELSE _ノーブラ下着
  //   ELSEIF IS_BUNNY → _バニー
  // 曾经第 3~6 条完全没带前几条的取反：穿了内衣的萃香也会命中 _バニー。
  it("萃香的 _バニー 需要先排除 _下着 / _ノーパン下着 / 固有下着 / _ノーブラ下着", () => {
    const t = byNum.get(10)!;
    const bunny = t.rules.filter((r) => r.token === "バニー" && show(r.when).includes("BUNNY"));
    expect(bunny.length).toBeGreaterThan(0);
    for (const r of bunny) {
      const s = show(r.when);
      // 立绘分支（!FACE）那条必须排除前 4 个分支。
      // 取反是**整体**对 or 取的，所以长这样：!((A)|(B)|(C))
      if (s.includes("!FACE")) {
        expect(s).toContain("!((CLO(bra_visible)&EQ(下半身下着２)!=0)");
        expect(s).toContain("|((!EQ(上半身上着１)");
        expect(s).toContain("&EQ(下半身内衣２)!=0))");
      }
    }
  });

  it("萃香立绘穿下着时不会命中 _バニー", () => {
    const t = byNum.get(10)!;
    const standingBunny = t.rules.find(
      (r) => r.token === "バニー" && show(r.when).includes("!FACE"),
    )!;
    expect(standingBunny).toBeDefined();
    // 穿着下装 + 内衣（非半脱）→ 上游选 _下着，绝不能是 _バニー
    const wearing = ctx({
      variant: 1,
      groupMatch: () => true,
      checkNude: false,
      equip: { 下半身下着２: 1, 下半身内衣２: 1 },
      checkClo: { bra_visible: true },
      isBunny: true,
    });
    expect(evalOutfitCond(standingBunny.when, wearing)).toBe(false);
  });

  it("萃香立绘无下装但有内衣时命中 _固有下着（CF651==18）", () => {
    const t = byNum.get(10)!;
    const kokoro = t.rules.find((r) => r.token === "固有下着")!;
    const c = ctx({
      variant: 1,
      groupMatch: () => true,
      checkNude: false,
      equip: { 下半身下着２: 0, 下半身内衣２: 1 },
      checkClo: { bra_visible: false },
      cflag: { 651: 18 },
    });
    expect(evalOutfitCond(kokoro.when, c)).toBe(true);
  });
});

describe("fail-closed：无法求值的条件一律 false，绝不猜值", () => {
  it("unsupported 节点求值为 false", () => {
    expect(evalOutfitCond({ k: "unsupported", why: "测试" }, ctx())).toBe(false);
  });

  it("整条链里有一项 unsupported 时该规则不生效", () => {
    const c: OutfitCond = {
      k: "and",
      items: [{ k: "always" }, { k: "unsupported", why: "缺状态" }],
    };
    expect(evalOutfitCond(c, ctx())).toBe(false);
  });

  it("unsupported 不参与命名空间猜测（unknown 节点不会退化成 0）", () => {
    // `BETWEENTIME` 的端点如果被填 0/0，会恒等于「恰好 0 点」——那是猜值。
    // 抽取器解析不出端点时必须给 unsupported，不是 0。
    for (const t of tables) {
      const walk = (c: OutfitCond): void => {
        if (c.k === "betweenTime") {
          // 端点是 CFLAG 槽位号；0 号槽不是任何已知时段槽
          expect(c.lo === 0 && c.hi === 0, `角色 ${t.charaNum} BETWEEN TIME 端点被猜成 0/0`).toBe(false);
        }
        if (c.k === "and" || c.k === "or") c.items.forEach(walk);
        if (c.k === "not") walk(c.item);
      };
      t.rules.forEach((r) => walk(r.when));
    }
  });
});

describe("resolution：strategy 与胜出规则", () => {
  it("all-table 的 strategy 都是 last（同分支内后写覆盖 = 上游 RESULTS 覆盖）", () => {
    for (const t of tables) expect(t.strategy).toBe("last");
  });

  it("妹紅裸体+浴袍开关 → 浴袍", () => {
    const t = byNum.get(61)!;
    const got = resolveSpecialOutfit(t, ctx({
      checkNude: true,
      bathrobeSwitch: true,
      bathroom: true,
      cflag: { 317: 0 },
    }));
    expect(got).toBe("浴袍");
  });

  it("浴袍 DLC 开关关着时不产出浴袍", () => {
    const t = byNum.get(61)!;
    const got = resolveSpecialOutfit(t, ctx({
      checkNude: true,
      bathrobeSwitch: false,
      bathroom: true,
    }));
    expect(got).toBeUndefined();
  });
});
