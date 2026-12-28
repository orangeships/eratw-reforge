import { describe, expect, it } from "vitest";
import { compileKojoVoiceSlice, getKojoVoiceCard } from "./character-voice.js";

const baseInput = {
  target: 1,
  relationship: null,
  masterName: "灵梦的主人",
  targetName: "灵梦",
};

describe("kojo character brief variants", () => {
  it.each(["0", "1"])("keeps Kaguya's ordinary voice independent of romance in variant %s", selectedVariant => {
    const card = getKojoVoiceCard(62, selectedVariant)!;
    expect(card.stableVoice.tone).toContain("『我』自称");
    expect(card.stableVoice.selfImage).not.toMatch(/夫君|夫人/);
    expect(JSON.stringify([card.relationshipGradients.stranger, card.relationshipGradients.friendly, card.relationshipGradients.crush, card.guidance.referenceLines, card.guidance.emphasize]))
      .not.toMatch(/妾身|夫君/);
    expect(card.guidance.avoid[0]).toContain("未确立恋人关系");
    const slice = compileKojoVoiceSlice({ ...baseInput, target: 62, targetName: "辉夜", selectedVariant })!;
    expect(slice.lines.join("\n")).toContain("未确立恋人关系时避免妾身、夫君");
  });
  it("uses the selected non-default brief instead of the default brief", () => {
    const defaultSlice = compileKojoVoiceSlice({
      ...baseInput,
      selectedVariant: "0",
      variantLabel: "初始",
    });
    const variantSlice = compileKojoVoiceSlice({
      ...baseInput,
      selectedVariant: "1",
      variantLabel: "无个性版",
    });

    expect(defaultSlice).not.toBeNull();
    expect(variantSlice).not.toBeNull();
    expect(defaultSlice?.lines.join("\n")).toContain("博丽神社巫女（幻想乡的城管 / 管理者）");
    expect(variantSlice?.lines.join("\n")).toContain("博丽神社巫女（幻想乡的管理者与妖怪退治者）");
    expect(variantSlice?.lines.join("\n")).toContain("「无个性版」变体");
    expect(variantSlice?.lines.join("\n")).not.toContain("默认变体");
  });

  it("supports sparse variant ids and fails closed when no brief exists", () => {
    const sparseVariant = compileKojoVoiceSlice({
      ...baseInput,
      target: 125,
      selectedVariant: "2",
    });
    const missingVariant = compileKojoVoiceSlice({
      ...baseInput,
      selectedVariant: "99",
    });

    expect(sparseVariant?.lines.join("\n")).toContain("变体编号：2");
    expect(missingVariant).toBeNull();
  });
});
