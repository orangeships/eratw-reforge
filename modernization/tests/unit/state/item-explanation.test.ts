import { describe, it, expect, afterEach } from "vitest";
import {
  setItemExplanations,
  itemExplanation,
  itemExplanationsLoaded,
} from "../../../runtime/state/item-explanation.js";
import { parseItemExplanations, playerExplanations } from "../../../scripts/build-item-explanations.js";
import { ABL_ID } from "../../../runtime/state/settlement.js";
import type { GameState } from "../../../runtime/state/game-state.js";
import explanationsBundle from "../../../../web/app/game/item-explanations.bundle.json" with { type: "json" };
import { GATHERING_SPOT_1_ITEMS } from "../../../runtime/state/gathering.js";

/** Minimal state: master 教養 + one chara's 親密, the only inputs read. */
function seedState(opts: { kyo?: number; charaNum?: number; intimacy?: number } = {}): GameState {
  const charas: Record<number, unknown> = {};
  if (opts.charaNum !== undefined) {
    charas[opts.charaNum] = {
      id: opts.charaNum,
      state: { ABL: { [ABL_ID.親密]: opts.intimacy ?? 0 }, BASE: {}, TALENT: {}, CFLAG: {}, EXP: {} },
    };
  }
  return {
    master: {
      state: { ABL: { [ABL_ID.教養]: opts.kyo ?? 0 }, BASE: {}, TALENT: {}, CFLAG: {}, EXP: {} },
    },
    charas,
  } as unknown as GameState;
}

describe("state/item-explanation (@ITEM_EXPLANATION)", () => {
  afterEach(() => setItemExplanations(null));

  // -- parser (build-item-explanations) --

  it("parses a plain single-RETURNF block", () => {
    const entries = parseItemExplanations(
      [
        "@ITEM_EXPLANATION_600",
        "#LOCALSIZE 1",
        "#FUNCTIONS",
        'RETURNF "看起来可以食用的蘑菇"',
        "",
        "@SOMETHING_ELSE",
        'RETURNF "not an explanation"',
      ].join("\n"),
    );
    expect(entries).toEqual([{ id: 600, text: "看起来可以食用的蘑菇" }]);
  });

  it("parses an IF/ELSE block into both arms + a typed condition", () => {
    const entries = parseItemExplanations(
      [
        "@ITEM_EXPLANATION_666",
        "#FUNCTIONS",
        "IF ABL:MASTER:教養 >= 3",
        'RETURNF "贵腐红酒的原料"',
        "ELSE",
        'RETURNF "发霉的葡萄"',
        "ENDIF",
      ].join("\n"),
    );
    // The ELSE arm is the default; the IF arm is the gated one.
    expect(entries).toEqual([
      {
        id: 666,
        text: "发霉的葡萄",
        conditionalText: "贵腐红酒的原料",
        condition: { kind: "education-at-least", threshold: 3 },
      },
    ]);
  });

  it("resolves an [[chara]] intimacy predicate to a charaNum", () => {
    const entries = parseItemExplanations(
      [
        "@ITEM_EXPLANATION_854",
        "#FUNCTIONS",
        "IF ABL:[[帕秋莉]]:親密 < 5",
        'RETURNF "向知识丰富的魔法使打听一下吧"',
        "ELSE",
        'RETURNF "从帕秋莉那学的触媒"',
        "ENDIF",
      ].join("\n"),
    );
    // 帕秋莉 = 54 in the CHARA symbol namespace.
    expect(entries[0]?.condition).toEqual({
      kind: "intimacy-below",
      charaNum: 54,
      threshold: 5,
    });
  });

  it("throws on an unresolvable [[chara]] token rather than dropping it", () => {
    expect(() =>
      parseItemExplanations(
        [
          "@ITEM_EXPLANATION_999",
          "IF ABL:[[不存在的角色]]:親密 < 5",
          'RETURNF "a"',
          "ELSE",
          'RETURNF "b"',
          "ENDIF",
        ].join("\n"),
      ),
    ).toThrow(/unresolved chara token/);
  });

  it("throws on an unrecognized body shape rather than half-transcribing it", () => {
    expect(() =>
      parseItemExplanations(
        ["@ITEM_EXPLANATION_998", "SOMETHING_NEW_UPSTREAM", 'RETURNF "a"'].join("\n"),
      ),
    ).toThrow(/unsupported body shape/);
  });

  // -- accessor --

  it("returns null for every id when the table is not injected", () => {
    setItemExplanations(null);
    expect(itemExplanationsLoaded()).toBe(false);
    expect(itemExplanation(seedState(), 600)).toBeNull();
  });

  it("returns null for an id with no authored explanation (upstream ??????)", () => {
    setItemExplanations({ byId: { "600": { id: 600, text: "菌菇" } } });
    expect(itemExplanation(seedState(), 601)).toBeNull();
  });

  it("returns the plain text for an unconditional entry", () => {
    setItemExplanations({ byId: { "600": { id: 600, text: "菌菇" } } });
    expect(itemExplanation(seedState(), 600)).toBe("菌菇");
  });

  it("education-at-least: below threshold → default arm, at/above → conditional", () => {
    setItemExplanations({
      byId: {
        "666": {
          id: 666,
          text: "发霉的葡萄",
          conditionalText: "贵腐红酒的原料",
          condition: { kind: "education-at-least", threshold: 3 },
        },
      },
    });
    expect(itemExplanation(seedState({ kyo: 2 }), 666)).toBe("发霉的葡萄");
    expect(itemExplanation(seedState({ kyo: 3 }), 666)).toBe("贵腐红酒的原料");
  });

  it("intimacy-below: under threshold → mystery arm, at/above → learned arm", () => {
    setItemExplanations({
      byId: {
        "854": {
          id: 854,
          text: "从帕秋莉那学的触媒",
          conditionalText: "打听一下吧",
          condition: { kind: "intimacy-below", charaNum: 54, threshold: 5 },
        },
      },
    });
    expect(itemExplanation(seedState({ charaNum: 54, intimacy: 4 }), 854)).toBe("打听一下吧");
    expect(itemExplanation(seedState({ charaNum: 54, intimacy: 5 }), 854)).toBe("从帕秋莉那学的触媒");
  });

  it("an absent chara reads as 親密 0 → the mystery arm", () => {
    setItemExplanations({
      byId: {
        "854": {
          id: 854,
          text: "learned",
          conditionalText: "mystery",
          condition: { kind: "intimacy-below", charaNum: 54, threshold: 5 },
        },
      },
    });
    // No chara 54 in the roster at all.
    expect(itemExplanation(seedState(), 854)).toBe("mystery");
  });

  // -- bundle integrity --

  it("keeps the 186 ERB entries ahead of translated comments and supplements", () => {
    const rows = Object.values(explanationsBundle.byId);
    expect(rows).toHaveLength(explanationsBundle.count);
    expect(rows.filter(r => r.origin === "erb")).toHaveLength(186);
    expect(rows.filter(r => r.origin === "csv")).toHaveLength(50);
    expect(rows.filter(r => r.origin === "supplement")).toHaveLength(116);
    expect(explanationsBundle.byId[0].text).toContain("会震动的东西");
    expect(explanationsBundle.byId[21].text).toBe("可以进行羞耻游戏");
    expect(explanationsBundle.byId[497].text).toContain("雏人形");
    expect(explanationsBundle.byId[651].text).toContain("旺○仙贝");
    expect(explanationsBundle.byId[39].text).toBe("搅拌搅拌");
    expect(playerExplanations([{ id: 21, text: "落地镜" }])[21]?.text).toBe("落地镜");
  });

  it("switches all original conditional entries at the exact threshold", () => {
    const table = explanationsBundle as unknown as NonNullable<Parameters<typeof setItemExplanations>[0]>;
    setItemExplanations(table);
    const rows = Object.values(table.byId).filter(e => e.condition);
    expect(rows).toHaveLength(15);
    for (const { id, condition, conditionalText, text } of rows) {
      expect(conditionalText).toBeTruthy();
      if (condition?.kind === "intimacy-below") {
        const { charaNum, threshold } = condition;
        expect(itemExplanation(seedState({ charaNum, intimacy: threshold - 1 }), id)).toBe(conditionalText);
        expect(itemExplanation(seedState({ charaNum, intimacy: threshold }), id)).toBe(text);
      } else {
        expect(itemExplanation(seedState({ kyo: 2 }), id)).toBe(text);
        expect(itemExplanation(seedState({ kyo: 3 }), id)).toBe(conditionalText);
      }
    }
  });

  it("every spot-1 采集 material has an explanation (the 445 result card)", () => {
    setItemExplanations(explanationsBundle as unknown as Parameters<typeof setItemExplanations>[0]);
    const state = seedState();
    for (const item of GATHERING_SPOT_1_ITEMS) {
      expect(itemExplanation(state, item.id), `item ${item.id} ${item.name}`).not.toBeNull();
    }
  });
});
