import { describe, expect, it } from "vitest";
import { compileCondition, compileDocument, exportIssues } from "./compiler.js";
import { exampleDocument } from "./model.js";

describe("原版口上文件导出", () => {
  it("uses the additional-template naming and message-check contracts", () => {
    const output = compileDocument(exampleDocument());
    expect(output).toContain("@M_KOJO_K1_99(ARG)");
    expect(output).toContain("RESULTS = _KOJO_STUDIO");
    expect(output).toContain("@M_KOJO_KOJO_STUDIO_MESSAGE_MESSAGECHECK_COM_K1_301\r\nRETURN 0");
    expect(output).toContain("TFLAG:192 = 0");
  });
  it("exports placeholder names, default-color narration and intentional pauses", () => {
    const output = compileDocument(exampleDocument());
    expect(output).toContain("%CALLNAME:MASTER%");
    expect(output).toContain("PRINTFORMDL 春风");
    expect(output).toContain("PRINTFORMW 「茶");
    expect(output).toContain("IF FLAG:1031\r\n\tSETCOLOR");
  });
  it("retains collapsed branches and produces valid targets for every jump", () => {
    const document = exampleDocument();
    const original = compileDocument(document); document.nodes[2].collapsed = true;
    const folded = compileDocument(document);
    expect(folded).toBe(original);
    const labels = new Set([...folded.matchAll(/^\$(KS_\d+)\r?$/gm)].map(match => match[1]));
    for (const match of folded.matchAll(/GOTO (KS_\d+)/g)) expect(labels.has(match[1])).toBe(true);
  });
  it("keeps choice input and random alternatives distinct", () => {
    expect(compileDocument(exampleDocument())).toContain("INPUT\r\nSELECTCASE RESULT");
    const output = compileDocument(exampleDocument("random"));
    expect(output).toContain("SELECTCASE RAND:2");
    expect(output).toContain("CASEELSE");
  });
  it("corrects the tutorial winter example and considers talent levels as presence", () => {
    expect(compileCondition({ field: "season", operator: "eq", value: "4" })).toBe("DAY:2 == 4");
    expect(compileCondition({ field: "admiration", operator: "eq", value: "1" })).toBe("(TALENT:TARGET:3 != 0) == 1");
    expect(compileCondition({ field: "time", operator: "ne", value: "night" })).toBe("!GROUPMATCH(TIME:2, 5, 6, 7)");
  });
  it("fails closed on unresolved text formatting and incomplete branches", () => {
    const document = exampleDocument(); document.nodes[3].text = "%unknown%";
    expect(() => compileDocument(document)).toThrow("格式符号");
    const incomplete = exampleDocument(); incomplete.edges.pop();
    expect(exportIssues(incomplete).some(issue => issue.message.includes("还没有连接"))).toBe(true);
    expect(() => compileDocument(incomplete)).toThrow("还没有连接");
  });
  it("exports the initial encounter as its own route", () => {
    const output = compileDocument(exampleDocument("greeting"));
    expect(output).toContain("@M_KOJO_KOJO_STUDIO_ENCOUNTER_K1");
    expect(output).not.toContain("SUCCESS_COM");
  });
  it("rejects unsafe resource names instead of emitting a partial file", () => {
    const document = exampleDocument(); const image = document.nodes[1]; image.kind = "image"; image.resource = 'x"), 99';
    expect(() => compileDocument(document)).toThrow("资源名称");
    image.resource = "tea_image";
    expect(compileDocument(document)).toContain('CALL PRINT_IMAGE("tea_image", 600, "left")');
  });
});
