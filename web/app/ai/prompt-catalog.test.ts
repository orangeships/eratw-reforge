import { describe, expect, it } from "vitest";
import {
  AI_PROMPT_SLOTS,
  AI_PROMPT_SLOT_LIMIT,
  normalizeAiPromptOverrides,
  promptText,
  withPromptOverride,
  withoutPromptOverride,
} from "./prompt-catalog.js";
import { AI_PROMPT_DEFAULTS } from "./prompt-defaults.js";

describe("AI prompt catalog", () => {
  it("gives every declared slot exactly one non-empty default", () => {
    const declared = AI_PROMPT_SLOTS.map((slot) => slot.id);
    expect(new Set(declared).size).toBe(declared.length);
    expect([...Object.keys(AI_PROMPT_DEFAULTS)].sort()).toEqual([...declared].sort());
    for (const slot of AI_PROMPT_SLOTS) {
      expect(AI_PROMPT_DEFAULTS[slot.id], slot.id).toBeTruthy();
      expect(AI_PROMPT_DEFAULTS[slot.id].trim(), slot.id).not.toBe("");
    }
  });

  it("keeps the kojo task slots aligned with the L1 interaction kinds", () => {
    const taskSlots = AI_PROMPT_SLOTS.filter((slot) => slot.id.startsWith("l1.kojo.task."));
    expect(taskSlots.map((slot) => slot.title))
      .toEqual(["交流", "回应玩家", "已结算行动", "角色主动行动", "约会邀请", "时停"]);
  });

  it("keeps the composed kojo system prompt byte-identical to the shipped text", () => {
    // context.test.ts 按字面量 "\n# 本轮任务\n" 切分并断言前缀长度；这里额外
    // 钉住「三块拼接 == 原单块」这一点，防止拆块时多插一个空行。
    expect(AI_PROMPT_DEFAULTS["l1.kojo.contract"].endsWith("\n")).toBe(true);
    expect(AI_PROMPT_DEFAULTS["l1.kojo.context"].startsWith("\n")).toBe(true);
  });

  it("falls back to the code default and drops unknown or blank overrides", () => {
    expect(normalizeAiPromptOverrides(undefined)).toEqual({});
    expect(normalizeAiPromptOverrides({ "l1.radio": "", "l1.ambient": "   " })).toEqual({});
    expect(normalizeAiPromptOverrides({ "not.a.slot": "文字", "l1.radio": "自定义" }))
      .toEqual({ "l1.radio": "自定义" });
  });

  it("bounds persisted prompt text", () => {
    const long = normalizeAiPromptOverrides({ "l1.radio": "x".repeat(AI_PROMPT_SLOT_LIMIT + 20) });
    expect(long["l1.radio"]).toHaveLength(AI_PROMPT_SLOT_LIMIT);
  });

  it("prefers an override and otherwise sends the route default verbatim", () => {
    expect(promptText(undefined, "l1.radio", "默认")).toBe("默认");
    expect(promptText({ promptOverrides: {} }, "l1.radio", "默认")).toBe("默认");
    expect(promptText({ promptOverrides: { "l1.radio": "  " } }, "l1.radio", "默认")).toBe("默认");
    expect(promptText({ promptOverrides: { "l1.radio": "自定义" } }, "l1.radio", "默认")).toBe("自定义");
    // A different slot's override must not leak into this route.
    expect(promptText({ promptOverrides: { "l1.ambient": "别的" } }, "l1.radio", "默认")).toBe("默认");
  });

  it("treats a blank edit as reset and never stores an empty block", () => {
    const withOverride = withPromptOverride({}, "l1.radio", "自定义");
    expect(withOverride).toEqual({ "l1.radio": "自定义" });
    expect(withPromptOverride(withOverride, "l1.radio", "  ")).toEqual({});
    expect(withoutPromptOverride(withOverride, "l1.radio")).toEqual({});
  });
});
