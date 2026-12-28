import { describe, expect, it } from "vitest";
import { buildPack, loadFile } from "./model.js";
import { entryLabel } from "./entries.js";
import { entryContentIndex } from "./entry-content.js";

function fixture(text: string) {
  const pack = buildPack([loadFile("fixture.ERB", text, "utf-8")]);
  const index = entryContentIndex(pack.entries);
  return { entries: pack.entries, info: (name: string) => index.get(`fixture.ERB:${name}`)! };
}
describe("kojo content navigation", () => {
  it("labels numbered body functions with the original command name", () => {
    const { entries } = fixture("@M_KOJO_MESSAGE_COM_K1_300_1\nPRINTFORML 正文\n");
    expect(entryLabel(entries[0]!, { "300": { label: "会话" } })).toBe("会话 · 正文分支 1（COMMAND 300:1）");
  });
  it("distinguishes a call wrapper, its body and a genuinely empty template", () => {
    const { info } = fixture("@M_KOJO_MESSAGE_COM_K1_300\nCALL M_KOJO_MESSAGE_COM_K1_300_1\nRETURN RESULT\n@M_KOJO_MESSAGE_COM_K1_300_1\nIF LOCAL\nPRINTFORML 台词\nDATAFORM 差分\nENDIF\nRETURN 1\n@M_KOJO_MESSAGE_COM_K1_301\nRETURN 1\n");
    const root = info("M_KOJO_MESSAGE_COM_K1_300");
    expect(root).toMatchObject({ directText: 0, textCount: 2, label: "调用正文 2 处", empty: false });
    expect(root.body?.name).toBe("M_KOJO_MESSAGE_COM_K1_300_1");
    expect(info("M_KOJO_MESSAGE_COM_K1_300_1")).toMatchObject({ directText: 2, label: "正文 2 处" });
    expect(info("M_KOJO_MESSAGE_COM_K1_301")).toMatchObject({ textCount: 0, empty: true, label: "空白模板" });
  });
  it("keeps guarded calls and settings visible instead of silently following them", () => {
    const { info } = fixture("@A\nIF LOCAL\nCALL B\nENDIF\nRETURN 1\n@B\nPRINTFORML 台词\n@C\nLOCAL = 1\nRETURN 1\n@D\nCALLFORM DYNAMIC\nRETURN 1\n");
    expect(info("A")).toMatchObject({ body: null, textCount: 1 });
    expect(info("C")).toMatchObject({ body: null, empty: false, label: "逻辑 / 设置" });
    expect(info("D")).toMatchObject({ body: null, empty: false, label: "调用其他函数" });
  });
  it("stops at ambiguous calls and cycles, without double-counting shared text", () => {
    const { info } = fixture("@A\nCALL B\nRETURN RESULT\n@B\nCALL A\nRETURN RESULT\n@C\nCALL E\nCALL E\n@D\nCALL F\nRETURN 1\n@E\nPRINTFORML 正文\n@F\nPRINTFORML 一\n@F\nPRINTFORML 二\n");
    expect(info("A")).toMatchObject({ body: null, textCount: 0 });
    expect(info("C").textCount).toBe(1);
    expect(info("D")).toMatchObject({ body: null, textCount: 0 });
  });
});
