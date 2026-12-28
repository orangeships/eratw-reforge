import { describe, expect, it } from "vitest";
import {
  applyCardOverride,
  buildCardEditCompletion,
  diffCardOverride,
  EMPTY_CARD_OVERRIDE,
  mergeCardOverride,
  normalizeCardOverride,
  parseCardEdit,
} from "./character-card-ai.js";
import type { AiCharacterCard } from "./character-card.js";

function card(): AiCharacterCard {
  return {
    target: 2,
    name: "留琴",
    call_name: "留琴",
    player_name: "主人公",
    identity: { species: "机器人", group: "博丽神社" },
    intro: [],
    core_traits: ["正统女仆身份认同", "开朗可爱会害羞", "机器人自觉"],
    self_image: "我是博丽神社的女仆留琴。",
    voice: {
      tone: "可爱、撒娇、略带娇嗔",
      volume: "中等",
      sentence_endings: ["大人", "～", "♪"],
      exclamations: ["啊呜", "呼呼"],
    },
    interaction_habits: ["被摸头会变得开心"],
    never_say: ["不要说她'和人类完全一样'"],
    emphasize: ["女仆身份的内核"],
    avoid: ["不要让她像纯机器人那样冷冰冰"],
    mental_traits_weak: [],
    relationship_gradients: {},
    generated_persona: "",
    user_overrides: { lore: "", style_guide: "" },
    variant: "0",
  } as unknown as AiCharacterCard;
}

describe("parseCardEdit", () => {
  it("accepts a valid structured delta", () => {
    const proposal = parseCardEdit(
      JSON.stringify({
        set: { voice_tone: "更加爽朗" },
        append: { core_traits: ["做事一板一眼"], never_say: ["不谈薪水"] },
        remove: ["core_traits-3", "voice_exclamations-2"],
      }),
      card(),
      EMPTY_CARD_OVERRIDE,
    );
    expect(proposal.self_image).toBeUndefined();
    expect(proposal.voice_tone).toBe("更加爽朗");
    expect(proposal.append!.core_traits).toEqual(["做事一板一眼"]);
    expect(proposal.append!.never_say).toEqual(["不谈薪水"]);
    // remove resolves to the effective entry text
    expect(proposal.remove!.core_traits).toEqual(["机器人自觉"]);
    expect(proposal.remove!.voice_exclamations).toEqual(["呼呼"]);
  });

  it("rejects unknown fields, unknown ids, over-limit entries, and empty proposals", () => {
    const c = card();
    expect(() => parseCardEdit('{"extra":1}', c, EMPTY_CARD_OVERRIDE)).toThrow("未知字段");
    expect(() => parseCardEdit(JSON.stringify({ remove: ["core_traits-9"] }), c, EMPTY_CARD_OVERRIDE)).toThrow("不存在");
    expect(() => parseCardEdit(JSON.stringify({ remove: ["arbitrary-1"] }), c, EMPTY_CARD_OVERRIDE)).toThrow();
    expect(() => parseCardEdit(JSON.stringify({ append: { core_traits: ["a", "b", "c", "d"] } }), c, EMPTY_CARD_OVERRIDE)).toThrow();
    expect(() => parseCardEdit(JSON.stringify({ append: { core_traits: ["x".repeat(121)] } }), c, EMPTY_CARD_OVERRIDE)).toThrow();
    expect(() => parseCardEdit(JSON.stringify({ set: { self_image: "" } }), c, EMPTY_CARD_OVERRIDE)).toThrow();
    expect(() => parseCardEdit("not json", c, EMPTY_CARD_OVERRIDE)).toThrow("JSON");
    expect(() => parseCardEdit("{}", c, EMPTY_CARD_OVERRIDE)).toThrow("没有提出任何修改");
  });

  it("resolves removal ids against the effective (already overridden) list", () => {
    const overridden = { append: { core_traits: ["玩家加的特质"] } } as const;
    const proposal = parseCardEdit(JSON.stringify({ remove: ["core_traits-4"] }), card(), overridden);
    expect(proposal.remove!.core_traits).toEqual(["玩家加的特质"]);
  });
});

describe("mergeCardOverride", () => {
  it("removes an appended entry from append instead of recording it against the base card", () => {
    const current = { append: { core_traits: ["玩家加的特质"] }, remove: {} } as const;
    const delta = { remove: { core_traits: ["玩家加的特质"] } } as const;
    const merged = mergeCardOverride(current, delta, card());
    expect(merged.append!.core_traits).toBeUndefined();
    expect(merged.remove!.core_traits).toBeUndefined();
  });

  it("keeps scalars from the current override and records base removals", () => {
    const current = { voice_tone: "爽朗", append: {}, remove: {} } as const;
    const delta = { remove: { never_say: ["不要说她'和人类完全一样'"] } } as const;
    const merged = mergeCardOverride(current, delta, card());
    expect(merged.voice_tone).toBe("爽朗");
    expect(merged.remove!.never_say).toEqual(["不要说她'和人类完全一样'"]);
  });
});

describe("applyCardOverride and diff", () => {
  it("applies scalars and list deltas without touching other card fields", () => {
    const override = {
      voice_tone: "更加爽朗",
      append: { core_traits: ["做事一板一眼"] },
      remove: { core_traits: ["机器人自觉"] },
    } as const;
    const applied = applyCardOverride(card(), override);
    expect(applied.voice.tone).toBe("更加爽朗");
    expect(applied.voice.volume).toBe("中等");
    expect(applied.core_traits).toEqual(["正统女仆身份认同", "开朗可爱会害羞", "做事一板一眼"]);
    expect(applied.never_say).toEqual(["不要说她'和人类完全一样'"]);
    expect(applied.self_image).toBe("我是博丽神社的女仆留琴。");
  });

  it("diffs two overrides field by field", () => {
    const before = { voice_tone: "可爱" } as const;
    const after = mergeCardOverride(before, {
      voice_tone: "爽朗",
      append: { never_say: ["不谈薪水"] },
    }, card());
    const diff = diffCardOverride(card(), before, after);
    expect(diff.find((entry) => entry.key === "voice_tone")).toMatchObject({ scalarBefore: "可爱", scalarAfter: "爽朗" });
    expect(diff.find((entry) => entry.key === "never_say")!.added).toEqual(["不谈薪水"]);
    expect(diff.find((entry) => entry.key === "core_traits")).toBeUndefined();
  });
});

describe("normalizeCardOverride", () => {
  it("drops malformed parts and clamps lengths", () => {
    const normalized = normalizeCardOverride({
      voice_tone: "x".repeat(300),
      append: { core_traits: ["有效", 42, ""], never_say: "not-an-array" },
      remove: { avoid: ["ok"] },
    });
    expect(normalized.voice_tone).toBeUndefined();
    expect(normalized.append!.core_traits).toEqual(["有效"]);
    expect(normalized.append!.never_say).toBeUndefined();
    expect(normalized.remove!.avoid).toEqual(["ok"]);
  });

  it("returns an empty override for garbage input", () => {
    expect(normalizeCardOverride(null)).toEqual({ append: {}, remove: {} });
    expect(normalizeCardOverride("junk")).toEqual({ append: {}, remove: {} });
  });
});

describe("buildCardEditCompletion", () => {
  it("numbers the effective entries and bounds the response budget", () => {
    const completion = buildCardEditCompletion({
      card: card(),
      override: EMPTY_CARD_OVERRIDE,
      playerIntent: "让她说话更毒舌一点",
      settings: { temperature: 0.7, maxTokens: 4096 } as never,
    });
    expect(completion.user).toContain("core_traits-2: 开朗可爱会害羞");
    expect(completion.user).toContain("玩家意图：让她说话更毒舌一点");
    expect(completion.maxTokens).toBe(3000);
    expect(completion.jsonMode).toBe(true);
  });
});
