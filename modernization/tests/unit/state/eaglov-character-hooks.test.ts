import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { buildEagloVContext } from "../../../runtime/state/eaglov-context.js";
import type { EagloVContext } from "../../../runtime/state/eaglov-context.js";
import {
  EAGLOV_CHARACTER_NAMES,
  EAGLOV_DERIVED_SPRITES,
  eaglovBareTorsoEffect,
  eaglovSpecialClothing,
  eaglovSpecialEffects,
  eaglovSpecialExpressions,
  eaglovSpecialUnderwear,
} from "../../../runtime/state/eaglov-character-hooks.js";

/** 生效分派角色（EagloV_ImgChara.ERB + GRAPH系_ImgChara.ERB）。 */
const DISPATCHED = [
  1, 11, 17, 22, 23, 25, 26, 28, 30, 31, 32, 33, 49, 51, 55, 61, 62, 72, 98, 99,
  124, 130, 139,
] as const;

function minimalCtx(charaNum: number): EagloVContext {
  return buildEagloVContext(buildEmptyGameState(), charaNum);
}

function ctxOf(
  charaNum: number,
  overrides: Partial<EagloVContext> = {},
): EagloVContext {
  return { ...minimalCtx(charaNum), ...overrides };
}

describe("state/eaglov-character-hooks (EagloV_ImgChara.ERB)", () => {
  it("covers exactly the 23 dispatched characters", () => {
    const keys = Object.keys(EAGLOV_CHARACTER_NAMES)
      .map(Number)
      .sort((a, b) => a - b);
    expect(keys).toEqual([...DISPATCHED]);
  });

  it("returns only registered names on a minimal context for every character", () => {
    for (const charaNum of DISPATCHED) {
      const ctx = minimalCtx(charaNum);
      const names = EAGLOV_CHARACTER_NAMES[charaNum]!;

      const clothes = eaglovSpecialClothing(ctx);
      if (clothes !== "") expect(names.clothes).toContain(clothes);

      const underwear = eaglovSpecialUnderwear(ctx);
      if (underwear.name !== "") expect(names.underwear).toContain(underwear.name);
      expect([0, 1, 2]).toContain(underwear.kind);

      for (const effect of eaglovSpecialEffects(ctx)) {
        expect(names.effects).toContain(effect.primary);
        if (effect.secondary !== "") expect(names.effects).toContain(effect.secondary);
      }

      const bare = eaglovBareTorsoEffect(ctx);
      if (bare !== "") expect(names.bareTorsoEffects).toContain(bare);

      for (const expression of eaglovSpecialExpressions(ctx)) {
        expect(names.expressions).toContain(expression);
      }
    }
  });

  it("keeps every static table entry and derived layer non-empty", () => {
    for (const charaNum of DISPATCHED) {
      const names = EAGLOV_CHARACTER_NAMES[charaNum]!;
      for (const list of [
        names.clothes,
        names.underwear,
        names.effects,
        names.bareTorsoEffects,
        names.expressions,
      ]) {
        for (const entry of list) expect(entry.length).toBeGreaterThan(0);
      }
    }

    for (const entries of Object.values(EAGLOV_DERIVED_SPRITES)) {
      for (const entry of entries) {
        expect(entry.name.length).toBeGreaterThan(0);
        expect(entry.layers.length).toBeGreaterThan(0);
        for (const layer of entry.layers) {
          expect(layer.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it("bunny branch: 兔女郎 for clothing + kind=2 for underwear", () => {
    const c1 = ctxOf(1, { isBunny: true });
    expect(eaglovSpecialClothing(c1)).toBe("兔女郎");
    expect(eaglovSpecialUnderwear(c1)).toEqual({ name: "兔女郎", kind: 2 });

    const c22 = ctxOf(22, { isBunny: true });
    expect(eaglovSpecialUnderwear(c22)).toEqual({ name: "兔女郎", kind: 2 });

    const c98 = ctxOf(98, { isBunny: true });
    expect(eaglovSpecialClothing(c98)).toBe("逆兔女郎");
    expect(eaglovSpecialUnderwear(c98)).toEqual({ name: "逆兔女郎", kind: 2 });
  });

  it("sleep branch: 17 黑纱睡衣 / 55 薄纱睡衣 / 130 情趣内衣", () => {
    expect(eaglovSpecialClothing(ctxOf(17, { asleep: true }))).toBe("黑纱睡衣");
    expect(eaglovSpecialClothing(ctxOf(55, { asleep: true }))).toBe("薄纱睡衣");
    expect(eaglovSpecialClothing(ctxOf(130, { asleep: true }))).toBe("情趣内衣");
  });

  it("诶嘿嘿 branch: blocks 17's 人偶师 and 1/49's special expressions", () => {
    const c17 = ctxOf(17, {
      cflag: { 诶嘿嘿: 1 },
      talent: { 心情: 1 },
      random: () => 0,
    });
    expect(eaglovSpecialClothing(c17)).toBe("");

    const c1 = ctxOf(1, {
      cflag: { 诶嘿嘿: 1 },
      talent: { 心情: 1 },
      random: () => 0,
    });
    expect(eaglovSpecialExpressions(c1)).toEqual([]);

    const c49 = ctxOf(49, {
      cflag: { 诶嘿嘿: 1 },
      talent: { 心情: 1 },
      random: () => 0,
    });
    expect(eaglovSpecialExpressions(c49)).toEqual([]);
  });

  it("time-stop branch: blocks 1's 得意颜 and drives 17's eye effect", () => {
    const c1 = ctxOf(1, {
      timeStopped: true,
      talent: { 心情: 1 },
      random: () => 0,
    });
    expect(eaglovSpecialExpressions(c1)).toEqual([]);

    const c17 = ctxOf(17, {
      clothing: "服",
      timeStopped: true,
      talent: { 心情: 1 },
    });
    expect(eaglovSpecialEffects(c17).map((e) => e.primary)).toEqual([
      "EagloV17_特效_人偶人偶师",
      "EagloV17_特效_人偶颊红",
      "EagloV17_特效_人偶常目",
    ]);
  });

  it("1's 得意颜 branch follows ctx.random() and is deterministic", () => {
    const c1 = ctxOf(1, {
      talent: { 心情: 1 },
      random: () => 0, // RAND:6 → 0
    });
    expect(eaglovSpecialExpressions(c1)).toEqual(["得意颜", "好心情"]);

    const other = ctxOf(1, {
      talent: { 心情: 1 },
      random: () => 0.999, // RAND:6 → 5
    });
    expect(eaglovSpecialExpressions(other)).toEqual([]);
  });

  it("23's STAINNAME mapping and 裸躯特效", () => {
    const c = ctxOf(23, {
      stain: { 0: 4, 5: 4 }, // bit2 (精液) 置位：口 / Ｂ
      mark: { 反発刻印: 1 },
    });
    expect(eaglovSpecialEffects(c).map((e) => e.primary)).toEqual([
      "EagloV23_特效_前发",
      "EagloV23_特效_通常刀",
      "EagloV23_特效_口精渍",
      "EagloV23_特效_Ｂ精渍",
    ]);
    expect(eaglovBareTorsoEffect(c)).toBe("EagloV23_特效_通常手");
    expect(eaglovBareTorsoEffect({ ...c, belly: "妊肚" })).toBe("");
  });

  it("49's half-undressed clothing branch", () => {
    const base = ctxOf(49, {
      tequip: { 上半身裸露状態: 1, 上衣脱衣完毕: 0 },
      talent: { 胸围: 0 },
      equip: { 下半身内衣２: 1 },
    });
    expect(eaglovSpecialClothing(base)).toBe("有pan半脱");
    expect(eaglovSpecialClothing({ ...base, equip: {} })).toBe("半脱");
  });

  it("28 / 30 derived expression branches", () => {
    // 28: 醉酒 → 口=笑口 目=笑目；每回合随机数缺省 0 → 0 % 3 === 0
    const c28 = ctxOf(28, { tcvar: { 烂醉: 1 } });
    expect(eaglovSpecialExpressions(c28)).toEqual(["醉酒2"]);

    // 30: 常服 T 恤套装 + 通常(常目) → 怪T 变体
    const c30 = ctxOf(30, { clothesSet: 62 });
    expect(eaglovSpecialClothing(c30)).toBe("怪T");
    expect(eaglovSpecialExpressions(c30)).toEqual(["通常怪T"]);
  });

  it("bakes the runtime SPRITECREATE composites listed upstream", () => {
    const byName = (charaNum: number, name: string) =>
      EAGLOV_DERIVED_SPRITES[charaNum]?.find((e) => e.name === name);

    expect(byName(1, "EagloV表情_得意颜_1")?.layers).toEqual([
      "EagloV1_眉_挑眉",
      "EagloV1_目_半目",
      "EagloV1_鼻_鼻",
      "EagloV1_口_大笑",
    ]);
    expect(byName(17, "EagloV17_服躯_黑纱睡衣")?.layers).toEqual([
      "EagloV17_胖次",
      "EagloV17_胸罩_黑纱睡衣",
    ]);
    expect(byName(49, "EagloV49_服躯_有pan半脱")?.layers).toEqual([
      "EagloV49_胖次",
      "EagloV49_服躯_半脱",
    ]);

    const names28 = EAGLOV_DERIVED_SPRITES[28]!.map((e) => e.name);
    expect(names28).toContain("EagloV表情_醉酒2_28");
    expect(names28).toContain("EagloV表情_通常喜爱12_28");
    expect(names28).toContain("EagloV表情_笑顔2_28");

    const names30 = EAGLOV_DERIVED_SPRITES[30]!.map((e) => e.name);
    expect(names30).toHaveLength(5 + 17);
    expect(names30).toContain("EagloV表情_不悦12_30");
    expect(names30).toContain("EagloV表情_通常怪T_30");

    expect(EAGLOV_DERIVED_SPRITES[98]).toHaveLength(44);
  });
});
