import { describe, expect, it } from "vitest";
import { DEFAULT_AI_SETTINGS } from "./store.js";
import { buildAiRadioCompletion, cleanAiRadioScript } from "./radio-runtime.js";
import { parseRadioBroadcast } from "./RadioBroadcast.js";

const broadcast = [
  "主人公摆弄起收音机的旋钮，断断续续地听到天气播报。",
  "现在通用的天气是多云。",
  "气温5.3。",
  "当前没有发布气象警报。",
  "天候倾向：1。",
].join("\n");

describe("AI radio broadcast", () => {
  it.each([
    ["news", "赤羽"], ["notice", "阿纸"], ["letters", "灯里"],
  ] as const)("generates %s from an isolated public brief", (channel, host) => {
    const request = buildAiRadioCompletion(broadcast, {
      ...DEFAULT_AI_SETTINGS, promptOverrides: { "l1.radio": "仅气象", "l1.radio.program": "节目风格" },
    }, {
      channel, brief: "今日公开素材", title: "本地标题", lead: "个人目标", script: "本地备用稿",
    }, "春之月1日");
    expect(request.system).toContain(host);
    expect(request.system).toContain("节目风格");
    expect(request.system).not.toContain("仅气象");
    expect(request.user).toContain("今日公开素材");
    expect(request.user).toContain("春之月1日");
    expect(request.user).not.toMatch(/本地标题|个人目标|本地备用稿|气温/);
  });

  it("rejects malformed or reward-bearing programs instead of inventing a lead", () => {
    for (const text of ["<think>private", "今天参加活动就可以领取奖励一份！", "前往神社，时间是12:30。", "信".repeat(321)]) {
      expect(cleanAiRadioScript(text, true)).toBe("");
    }
  });

  it("preserves expressive pauses, quotations and sound cues", () => {
    const lines = "——嘘。\n\n嗒，嗒。\n「你听见了吗？」";
    expect(cleanAiRadioScript(lines, true)).toBe(lines);
  });
  it("keeps deterministic forecast facts outside the AI prompt output", () => {
    const completion = buildAiRadioCompletion(broadcast, DEFAULT_AI_SETTINGS);
    expect(completion.user).toContain("气温5.3");
    expect(completion.system).toContain("不得添加、猜测、修改");
    expect(cleanAiRadioScript("<think>reasoning</think>  滋... 云层缓慢掠过山口。 ")).toBe("滋... 云层缓慢掠过山口。");
  });

  it("extracts weather facts for independently colored rendering", () => {
    expect(parseRadioBroadcast(broadcast)).toMatchObject({
      weather: "现在通用的天气是多云。",
      temperature: "气温5.3。",
      warning: "当前没有发布气象警报。",
      tendency: "天候倾向：1。",
    });
  });
});
