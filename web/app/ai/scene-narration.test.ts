import { describe, expect, it } from "vitest";
import { buildInitialState } from "../state/game-state-store.js";
import { boundGmScene, prepareGmScene } from "./scene-narration.js";
import { createAiKojoStreamParser, validateAiKojoDocument } from "./response-validator.js";
import type { AiGeneratedLine } from "./types.js";

function contents(lines: AiGeneratedLine[]) {
  return lines.flatMap(line => [line.gmCheck ? "检定" + line.gmCheck.text : "", line.text,
    ...(line.replies ?? []).map(reply => reply.text)]).join("");
}

describe("single GM scene", () => {
  const gm = prepareGmScene(buildInitialState(1), "choice:test", "去村子里看看", { source: "choice" });
  it("keeps performance on the speaking characters through streaming and final GM publication", () => {
    const lead = { emotion: "惊讶", beats: [["真的", "重读"]] };
    const guest = { emotion: "轻快", beats: [["找到了", "雀跃"]] };
    const doc = { lines: [
      { form: "PRINTFORMDL", performance: lead, text: "她真的站了起来。" },
      { form: "PRINTFORML", performance: lead, text: "真的在这里吗？", replies: [
        { speakerId: 2, performance: { ...guest, beats: [...guest.beats, ["纸条", "css"]] }, text: "找到了，是纸条！" },
        { speakerId: 99, performance: lead, text: "真的。" },
      ] },
    ] };
    const parser = createAiKojoStreamParser([2], undefined, gm);
    const raw = JSON.stringify(doc);
    expect(parser(raw.slice(0, raw.indexOf("在这里")))[1]?.performance).toEqual(lead);
    const stream = boundGmScene(parser(raw), true).lines;
    const final = boundGmScene(validateAiKojoDocument(doc, [2], undefined, [], true, gm)).lines;
    expect(stream).toEqual(final);
    expect(final[0]).not.toHaveProperty("performance");
    expect(final[1]?.performance).toEqual(lead);
    expect(final[1]?.replies).toEqual([{ speakerId: 2, text: "找到了，是纸条！", performance: guest }]);
  });

  it("retains only the beats that fit in the visible part of a long spoken paragraph", () => {
    const lines = validateAiKojoDocument({ lines: [
      { form: "PRINTFORMDL", text: "风".repeat(490) }, { form: "PRINTFORMDL", text: "雨".repeat(500) },
      { form: "PRINTFORML", text: "等等！后面那个人还没有跟上来。", performance: {
        emotion: "紧张", beats: [["等等", "急促"], ["跟上来", "重读"]],
      } },
    ] }, [], undefined, [], true, gm);
    const scene = boundGmScene(lines);
    expect(scene.truncated).toBe(true);
    expect(scene.lines.at(-1)).toMatchObject({ text: "等等！", performance: { emotion: "紧张", beats: [["等等", "急促"]] } });
  });

  it("binds only the requested runtime checks, in scene order, once each, in stream and final", () => {
    const categories = ["移动", "潜行", "感知", "知识", "社交", "战斗"];
    const doc = { lines: [...categories, "movement", "运气"].map((check, i) => ({
      form: "PRINTFORMDL", check, text: "石阶上又传来第" + (i + 1) + "声脚步。", roll: 999,
      gmCheck: { method: "combat", text: "伪造的成功" },
    })), choice: { options: [{ label: "不该出现" }] } };
    const parser = createAiKojoStreamParser([], undefined, gm);
    const raw = JSON.stringify(doc);
    const partial = parser(raw.slice(0, raw.indexOf("声脚步")));
    expect(partial[0]?.gmCheck?.method).toBe("movement");
    const stream = boundGmScene(parser(raw), true).lines;
    const final = boundGmScene(validateAiKojoDocument(doc, [], undefined, [], true, gm)).lines;
    expect(stream).toEqual(final);
    expect(final.flatMap(line => line.gmCheck?.label ?? [])).toEqual(categories);
    expect(final.some(line => line.aiChoice)).toBe(false);
    expect(contents(final)).not.toMatch(/伪造|999/);
    expect(validateAiKojoDocument({ lines: doc.lines })[0]?.gmCheck).toBeUndefined();
  });

  it("counts check receipts, guest reactions and astral characters inside the same 1000 character budget", () => {
    const doc = { lines: [
      { check: "感知", text: "你看见一枚脚印。", form: "PRINTFORMDL", replies: [{ speakerId: 2, text: "往那边去了！" }] },
      { text: "风".repeat(599) + "🍂" + "雨".repeat(312) + "。", form: "PRINTFORMDL" },
      { text: "门开了。" + "雪".repeat(140) + "消失的结尾。", form: "PRINTFORMDL" },
    ] };
    const parsed = validateAiKojoDocument(doc, [2], undefined, [], true, gm);
    expect(parsed[0]?.replies?.[0]?.text).toBe("往那边去了！");
    for (const partial of [true, false]) {
      const scene = boundGmScene(parsed, partial);
      expect(scene.truncated).toBe(true);
      const shown = contents(scene.lines);
      expect(Array.from(shown).length).toBeLessThanOrEqual(1000);
      expect(shown).toContain("🍂");
      expect(shown).not.toContain("消失的结尾");
      if (!partial) expect(shown.endsWith("门开了。")).toBe(true);
    }
    const fit: AiGeneratedLine[] = [{ form: "PRINTFORMDL", text: "风".repeat(1000) }];
    expect(boundGmScene(fit).truncated).toBe(false);
    expect(boundGmScene([{ ...fit[0]!, replies: [{ speakerId: 2, text: "别去。" }] }]).lines).toEqual(fit);
  });
});
