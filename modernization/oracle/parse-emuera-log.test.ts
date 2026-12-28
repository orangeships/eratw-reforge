/**
 * parse-emuera-log — 前端输出 oracle 的分类器测试。
 * Pins that each screen-element kind classifies from its emuera.log shape.
 */
import { describe, it, expect } from "vitest";
import { parseEmueraLog, summarizeScreen } from "./parse-emuera-log.js";

describe("parseEmueraLog classification", () => {
  it("classifies the core screen elements from a turn screen", () => {
    const log = [
      "伊川的仓库 清洁度:最高",
      "<shape type='rect' param='0,0,1,1' color='#fff'>伊川 体▅▅▅▅( 3100)气▅▅▅▅( 3200)",
      "伊川：<今日运势：377>",
      "◆将不怎么用的储物间收拾出来，虽然并不逼仄",
      "====== Act_COM ==【★】[性骚扰]=[家务]==========",
      "休憩[403]日记本[406]学习[412]",
      "▼[－] Ex_COM == [CONFIG]========",
      "移动[400]外出[405]幻想乡之主[777]",
      "＜上回指令:移动＞",
      "<img src='TW_title000'>",
    ].join("\n");

    const els = parseEmueraLog(log);
    const kinds = els.map((e) => e.kind);

    expect(kinds).toContain("sceneTitle");
    expect(kinds).toContain("statusBar");
    expect(kinds).toContain("fortune");
    expect(kinds).toContain("sceneDesc");
    expect(kinds).toContain("lastCommand");
    expect(kinds).toContain("image");

    // Act_COM list line → actCom; Ex_COM list line → exCom (refined by divider).
    const cmdLines = els.filter((e) => e.kind === "actCom" || e.kind === "exCom");
    expect(cmdLines.some((e) => e.kind === "actCom" && e.text.includes("休憩"))).toBe(true);
    expect(cmdLines.some((e) => e.kind === "exCom" && e.text.includes("移动"))).toBe(true);
  });

  it("strips inline <shape>/<img> tags from the recovered text", () => {
    const log = "<shape type='rect' param='0,0,1,1' color='#7070C0'>体力▅▅( 3100/ 3100)";
    const els = parseEmueraLog(log);
    expect(els[0]!.kind).toBe("statusBar");
    expect(els[0]!.text).not.toContain("<shape");
    expect(els[0]!.text).toContain("体力");
  });

  it("extracts the image src, not the raw tag", () => {
    const els = parseEmueraLog("<img src='TW_title042'>");
    expect(els[0]!.kind).toBe("image");
    expect(els[0]!.text).toBe("TW_title042");
  });

  it("summarizeScreen counts kinds and collects samples", () => {
    const els = parseEmueraLog("伊川：<今日运势：377>\n伊川：<今日运势：500>");
    const s = summarizeScreen(els);
    expect(s.fortune!.count).toBe(2);
    expect(s.fortune!.samples.length).toBeGreaterThan(0);
  });
});
