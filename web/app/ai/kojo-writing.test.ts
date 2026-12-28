import { describe, expect, it } from "vitest";
import { dailyExchangeFocus, dailyPresentation, H_KOJO_RHYTHMS, KOJO_RHYTHMS, PASSIVE_KOJO_RHYTHMS, matchHKojoStyleExamples, selectHKojoLengthTier, selectHKojoRhythm, selectKojoRhythm, selectKojoStyleExamples } from "./kojo-writing.js";

const motive = (input: Parameters<typeof dailyExchangeFocus>[0]) => dailyExchangeFocus(input).motive;

describe("daily conversation focus", () => {
  const empty = { interaction_habits: [], core_traits: [], self_image: "", intro: [] };
  const base = { card: empty, hasExchange: false, working: false, tense: false, hasBackground: false, seed: 0 };

  it("varies length and presentation independently of a fixed conversational motive", () => {
    const focus = dailyExchangeFocus({ ...base, playerSpeech: "你为什么觉得这场比赛还有必要继续下去？" });
    const draw = (lengthSeed: number, formSeed: number, maxTokens = 1024, hasMaterial = true, lastReply?: string) =>
      dailyPresentation(focus, { lengthSeed, formSeed, maxTokens, hasMaterial, lastReply });
    const turns = Array.from({ length: 10 }, (_, i) => draw(i, 0));
    expect(new Set(turns.map(t => t.motive))).toEqual(new Set([focus.motive]));
    expect(new Set(turns.map(t => t.expression)).size).toBe(1);
    expect(new Set(turns.map(t => t.rhythm)).size).toBe(5);
    expect(turns.filter(t => t.rhythm.includes("220"))).toHaveLength(2);
    expect(draw(8, 1).expression).not.toBe(draw(8, 0).expression);
    expect(draw(8, 1).rhythm).toBe(draw(8, 0).rhythm);
    expect(draw(8, 1)).toEqual(draw(8, 1));
    for (let i = 0; i < 10; i++) {
      expect(draw(i, 0, 511).rhythm).not.toMatch(/140|200|360/);
      expect(draw(i, 0, 1023).rhythm).not.toContain("360");
      expect(draw(i, 0, 1024, false).rhythm).not.toContain("360");
      expect(draw(i, 0, 1024, true, "字".repeat(200)).rhythm).not.toContain("360");
    }
  });

  it("keeps light exchanges free of a minimum length even with memories, while allowing substantive replies", () => {
    const turns = (playerSpeech?: string) => {
      const focus = dailyExchangeFocus({ ...base, hasBackground: true, hasExchange: true, playerSpeech });
      return Array.from({ length: 10 }, (_, lengthSeed) => dailyPresentation(focus, {
        lengthSeed, formSeed: 0, maxTokens: 4096, hasMaterial: focus.develop, lastReply: "昨天聊到了这里。",
      }).rhythm);
    };
    for (const text of ["谢谢。", "我知道了。", "我没带来。", "几点了？", "你猜！"]) {
      expect(turns(text).every(cue => !/\d/.test(cue))).toBe(true);
    }
    expect(turns().some(cue => /200|360/.test(cue))).toBe(false);
    for (const text of ["为什么？", "能详细讲讲吗？", "先拆哪边？线头要留吗？"]) {
      expect(turns(text).some(cue => cue.includes("360"))).toBe(true);
    }
  });

  it("respects silence, handoff limits and repeated staging before rotating forms", () => {
    const draw = (playerSpeech: string, nearbyTurns?: string[]) => dailyPresentation(
      dailyExchangeFocus({ ...base, playerSpeech, nearbyTurns }),
      { lengthSeed: 9, formSeed: 1, maxTokens: 2048, hasMaterial: true });
    expect(draw("先不说了，我想静静。")).toMatchObject({
      rhythm: expect.stringContaining("极短"), expression: expect.stringContaining("安静"),
    });
    expect(draw("先不说了，你能告诉我几点了吗？").motive).toContain("答案");
    expect(draw("先不说了，你能告诉我几点了吗？").expression).not.toContain("只有地文");
    expect(draw("只能看，别碰。").motive).toContain("不触碰");
    const answer = draw("几点了？", ["顿了顿", "她愣了一下"]);
    expect(answer.expression).toContain("直接接话");
    expect(answer.motive).toContain("答案");
    expect(answer.rhythm).not.toContain("360");
  });

  it("admits only available angles and never pastes untrusted material into the cue", () => {
    const plain = motive(base);
    expect(plain).not.toMatch(/习惯|脾性|经历|怎么看自己/);
    const card = { ...empty, interaction_habits: ["私有卡片内容"] };
    const turn = motive({ ...base, card, playerSpeech: "玩家自定义内容" });
    expect(turn).toContain("习惯");
    for (let seed = 0; seed < 8; seed++) {
      expect(motive({ ...base, card, seed, hasBackground: true, hasExchange: true })).toContain("习惯");
    }
    expect(turn).not.toMatch(/玩家自定义内容|私有卡片内容/);
    expect(motive({ ...base, hasBackground: true })).toContain("经历");
    expect(motive({ ...base, hasExchange: true })).toContain("上一回合");
  });

  it("keeps a pending inspection conditional and ignores earlier or negated requests", () => {
    const turn = { ...base, hasExchange: true, playerSpeech: "我好像什么事情都做不好。" };
    for (const lastReply of ["给我瞧瞧。", "「拿来让我看看吧！」"]) {
      const cue = motive({ ...turn, lastReply });
      expect(cue).toContain("怎样等");
      expect(cue).not.toContain(lastReply);
    }
    for (const lastReply of ["给我瞧瞧。已经看完了。", "不用给我看看。", undefined]) {
      expect(motive({ ...turn, lastReply })).not.toContain("怎样等");
    }
    const answer = motive({ ...turn, lastReply: "给我瞧瞧。", playerSpeech: "先拆哪边？线头要留吗？" });
    expect(answer).toContain("分别顾及");
    expect(answer).not.toContain("怎样等");
  });

  it("keeps requests answerable under tension without forcing a reconciliation", () => {
    const turn = motive({ ...base, tense: true, playerSpeech: "能不能教我拆线" });
    expect(turn).toContain("答案");
    expect(turn).toContain("不必在这一轮和解");
  });
});

describe("H length and references", () => {
  it("rotates three compatible lengths within a normal budget", () => {
    expect(Array.from({ length: 9 }, (_, seed) => selectHKojoLengthTier(seed, 1024)))
      .toEqual(["short", "medium", "long", "short", "medium", "long", "short", "medium", "long"]);
    expect(selectHKojoLengthTier(2, 320)).toBe("short");
    expect(selectHKojoLengthTier(2, 800)).toBe("short");
    expect(selectHKojoRhythm("long", false)).toBe(H_KOJO_RHYTHMS.long);
    expect(selectHKojoRhythm("short", true)).toContain("无法主动回应");
  });

  it("omits examples that would teach the wrong output length", () => {
    const examples = [40, 170, 300, 600].map((length) => ({
      purpose: "voice" as const, source: "kojo_card" as const, text: "甲".repeat(length),
    }));
    expect(matchHKojoStyleExamples(examples, "short").map((entry) => entry.text.length)).toEqual([40, 170]);
    expect(matchHKojoStyleExamples(examples, "medium").map((entry) => entry.text.length)).toEqual([170, 300]);
    expect(matchHKojoStyleExamples(examples, "long").map((entry) => entry.text.length)).toEqual([300, 600]);
  });
});

describe("L1 complete rhythms", () => {
  it("selects whole templates reproducibly, including unsigned seeds", () => {
    const selected = Array.from({ length: 10 }, (_, seed) => selectKojoRhythm(seed, 1024, false));
    expect(selected).toEqual(KOJO_RHYTHMS.map((entry) => entry.text));
    expect(selectKojoRhythm(-1, 1024, false)).toBe(selectKojoRhythm(0xffffffff, 1024, false));
    expect(selectKojoRhythm(8, 1024, false)).toBe(selectKojoRhythm(8, 1024, false));
  });

  it("filters complete templates by budget and passive context", () => {
    for (const passive of [false, true]) {
      const source = passive ? PASSIVE_KOJO_RHYTHMS : KOJO_RHYTHMS;
      for (const budget of [0, 320, 511, 512, 1023, 1024, 8192]) {
        const expected = source.filter((entry) => entry.minTokens <= budget).map((entry) => entry.text);
        const selected = Array.from({ length: 30 }, (_, seed) => selectKojoRhythm(seed, budget, passive));
        expect([...new Set(selected)].sort()).toEqual([...expected].sort());
      }
    }
  });
});

describe("L1 writing material selection", () => {
  it("keeps the whole current interaction before state-ranked voice samples", () => {
    const currentAuthored = ["她抬起头。", "你刚才说什么？", "话音落下，她仍朝这边看着。"];
    const result = selectKojoStyleExamples({
      currentAuthored,
      liveSamples: ["同类命令的完整片段。", "当前关系下的另一个片段。"],
      cardSamples: ["反复使用的固定人物卡句子。"],
    });
    // Card samples are appended unconditionally now; the caller trims to the
    // three it actually sends (`context.ts` `.slice(0, 3)`), so this selector
    // returns a ranked pool rather than exactly three.
    expect(result.map((entry) => entry.source)).toEqual([
      "authored", "authored_sample", "authored_sample", "kojo_card",
    ]);
    expect(result[0]).toEqual({ purpose: "interaction_shape", source: "authored", text: currentAuthored.join("\n") });
  });

  it("deduplicates before filling slots and uses card references when live material runs out", () => {
    const result = selectKojoStyleExamples({
      currentAuthored: [],
      liveSamples: [" ", "同一句。", "  同一句。  "],
      cardSamples: ["同一句。", "卡片补充一。", "卡片补充二。"],
    });
    expect(result.map((entry) => entry.text)).toEqual(["同一句。", "卡片补充一。", "卡片补充二。"]);
  });

  it("bounds characters without clipping samples and skips over-long candidates", () => {
    const result = selectKojoStyleExamples({
      currentAuthored: ["甲".repeat(900)],
      liveSamples: ["乙".repeat(1001), "丙".repeat(800), "丁".repeat(500)],
      cardSamples: ["补充句。"],
    });
    // 乙 is rejected outright (>1000) rather than clipped, so 丙 fits inside the
    // 2400-char budget. The total is the selector's own budget; the caller
    // still trims to three before sending.
    expect(result.map((entry) => entry.text)).toEqual([
      "甲".repeat(900), "丙".repeat(800), "丁".repeat(500), "补充句。",
    ]);
    expect(result.every((entry) => entry.text.length <= 1000)).toBe(true);
    expect(result.reduce((sum, entry) => sum + entry.text.length, 0)).toBeLessThanOrEqual(2400);
    expect(selectKojoStyleExamples({ currentAuthored: [], liveSamples: [], cardSamples: [] })).toEqual([]);
  });
});
