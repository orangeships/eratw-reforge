/**
 * Source mode smoke test.
 *
 * Drives the whole read-only pipeline the way the browser does:
 *   catalog → file bytes → decode → scan → pack model → outline → inspector.
 * `fetch` is stubbed, so no dev server or upstream checkout is required.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SourceWorkspace from "./SourceWorkspace.js";

const FIXTURE = [
  "; 一个最小的口上片段",
  "@M_KOJO_K1_2(ARG)",
  "\tRETURN 1",
  "",
  "@M_KOJO_MESSAGE_COM_K1_300",
  "\tIF FLAG:時間停止",
  "\t\tRETURN 0",
  "\tENDIF",
  "\tPRINTFORMD 她抬起头",
  "\tIF TALENT:恋人",
  "\t\tPRINTFORMDW 、笑了一下。",
  "\tELSE",
  "\t\tPRINTFORMDW 、点了点头。",
  "\tENDIF",
  "\tDATAFORM 第一行数据",
  "\tDATAFORM 第二行数据",
  "\tDATAFORM 第三行数据",
  "\tDATAFORM 第四行数据",
  "\tRETURN 1",
  "",
].join("\r\n");

const CATALOG = {
  sources: [{ id: "upstream", label: "上游 個人口上", available: true }],
  characters: [
    { dir: "001 Reimu [霊夢]", id: 1, enName: "Reimu", jpName: "霊夢", editions: [{ name: "霊夢", files: ["fixture.ERB"] }] },
  ],
};

function stubFetch() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/kojo/catalog")) {
      return new Response(JSON.stringify(CATALOG), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("/api/kojo/file")) {
      return new Response(new TextEncoder().encode(FIXTURE), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  });
}

async function openOutline() {
  render(<SourceWorkspace onSwitchMode={vi.fn()} />);
  const outline = await screen.findByRole("tab", { name: "结构与原文" });
  expect(screen.getByRole("tab", { name: "流程图画布" })).toHaveAttribute("aria-selected", "true");
  fireEvent.click(outline);
}

describe("原版口上模式", () => {
  beforeEach(() => {
    localStorage.clear(); vi.stubGlobal("fetch", stubFetch());
    // jsdom has no layout; real node dragging/rendering is checked in Browser.
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("loads a catalog, parses the edition and lists classified entries", async () => {
    await openOutline();
    expect(await screen.findByText(/上游 個人口上/)).toBeInTheDocument();
    // The command entry is labelled through the authoritative command bundle
    // (`commands.bundle.json` says 会话 for 300 — the old studio's hand-written
    // list said 交谈, which is exactly why the catalogue replaced it).
    expect(await within(screen.getByRole("complementary", { name: "口上目录" })).findByRole("button", { name: "会话" })).toBeInTheDocument();
    expect(await screen.findByTitle("M_KOJO_MESSAGE_COM_K1_300")).toBeInTheDocument();
    expect(await screen.findByText(/K1 · 版本 2 · 签名/)).toBeInTheDocument();
  });

  it("shows the structural outline and collapses runs of opaque data rows", async () => {
    await openOutline();
    const entry = await screen.findByTitle("M_KOJO_MESSAGE_COM_K1_300");
    fireEvent.click(entry);
    // Two IF blocks in the fixture → the kind label appears more than once.
    expect((await screen.findAllByText("条件")).length).toBeGreaterThanOrEqual(2);
    expect(await screen.findByText("否则")).toBeInTheDocument();
    // Four consecutive DATAFORM rows collapse into one summary row.
    expect(await screen.findByText(/连续 4 行数据/)).toBeInTheDocument();
    expect(screen.queryByText(/第一行数据/)).not.toBeInTheDocument();
  });

  it("reports the exact file:line of the selected node", async () => {
    await openOutline();
    fireEvent.click(await screen.findByTitle("M_KOJO_MESSAGE_COM_K1_300"));
    const textRows = await screen.findAllByText(/她抬起头/);
    fireEvent.click(textRows[0]!.closest("button")!);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /fixture\.ERB:9/ })).toBeInTheDocument();
    });
    expect(screen.getByText(/PRINTFORMD 她抬起头/)).toBeInTheDocument();
  });
  it("keeps the editor usable across successive edits and undo", async () => {
    await openOutline();
    fireEvent.click(await screen.findByTitle("M_KOJO_MESSAGE_COM_K1_300"));
    fireEvent.change(screen.getByLabelText("文本"), { target: { value: "第一版" } });
    fireEvent.click(screen.getByRole("button", { name: "采用这条编辑" }));
    expect(await screen.findByDisplayValue("第一版")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("文本"), { target: { value: "第二版" } });
    fireEvent.click(screen.getByRole("button", { name: "采用这条编辑" }));
    expect(await screen.findByDisplayValue("第二版")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "撤销第 2 条" }));
    expect(screen.getByLabelText("文本")).toHaveValue("第一版");
    fireEvent.click(screen.getByRole("button", { name: "全部撤销" }));
    expect(screen.getByLabelText("文本")).toHaveValue("她抬起头");
  });
  it("shows conditions and follows a uniquely resolved local call", async () => {
    const source = "@M_KOJO_MESSAGE_COM_K1_300\nCALL TEA_HELPER\nRETURN 1\n@TEA_HELPER\nIF CFLAG:TARGET:4 >= 100\nPRINTFORML 茶泡好了。\nENDIF\n";
    const fallback = stubFetch();
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => String(input).includes("/file") ? new Response(new TextEncoder().encode(source)) : fallback(input)));
    await openOutline();
    fireEvent.click(await screen.findByRole("button", { name: "会话" }));
    expect(screen.getByLabelText("文本")).toHaveValue("茶泡好了。");
    fireEvent.click(screen.getByRole("button", { name: "查看入口结构" }));
    fireEvent.click(screen.getByText("TEA_HELPER").closest("button")!);
    fireEvent.click(screen.getByRole("button", { name: "打开被调用函数：TEA_HELPER" }));
    expect(screen.getByText("信赖度 至少 100")).toBeInTheDocument();
    expect(screen.getByLabelText("文本")).toHaveValue("茶泡好了。");
  });
  it("does not save one edition's ledger under another edition", async () => {
    const both = structuredClone(CATALOG);
    both.characters[0]!.editions.push({ name: "另一个版本", files: ["other.ERB"] });
    const fallback = stubFetch();
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => String(input).includes("/catalog") ? new Response(JSON.stringify(both), { status: 200 }) : fallback(input)));
    await openOutline();
    fireEvent.click(await screen.findByTitle("M_KOJO_MESSAGE_COM_K1_300"));
    fireEvent.change(screen.getByLabelText("文本"), { target: { value: "只在第一个版本" } });
    fireEvent.click(screen.getByRole("button", { name: "采用这条编辑" }));
    fireEvent.change(screen.getByLabelText("版本"), { target: { value: "另一个版本" } });
    fireEvent.click(await screen.findByTitle("M_KOJO_MESSAGE_COM_K1_300"));
    expect(screen.getByLabelText("文本")).toHaveValue("她抬起头");
    fireEvent.change(screen.getByLabelText("版本"), { target: { value: "霊夢" } });
    fireEvent.click(await screen.findByTitle("M_KOJO_MESSAGE_COM_K1_300"));
    expect(screen.getByLabelText("文本")).toHaveValue("只在第一个版本");
  });
  it("filters real empty templates separately from authored dialogue without editing source", async () => {
    const source = `${FIXTURE}@M_KOJO_MESSAGE_COM_K1_301\r\nRETURN 1\r\n`;
    const fallback = stubFetch();
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => String(input).includes("/file") ? new Response(new TextEncoder().encode(source)) : fallback(input)));
    await openOutline();
    fireEvent.click(screen.getByRole("button", { name: /^展开.+的函数$/ }));
    expect(await screen.findByTitle("M_KOJO_MESSAGE_COM_K1_301")).toHaveTextContent("空白模板");
    fireEvent.change(screen.getByLabelText("筛选口上内容"), { target: { value: "text" } });
    expect(screen.queryByTitle("M_KOJO_MESSAGE_COM_K1_301")).not.toBeInTheDocument();
    expect(screen.getByTitle("M_KOJO_MESSAGE_COM_K1_300")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("筛选口上内容"), { target: { value: "empty" } });
    fireEvent.click(screen.getByTitle("M_KOJO_MESSAGE_COM_K1_301"));
    expect(screen.getByText(/当前函数只有返回语句/)).toBeInTheDocument();
    expect(screen.queryByText("编辑台账")).not.toBeInTheDocument();
  });
  it("routes a reviewed AI suggestion through the ledger, undo and complete export", async () => {
    const fallback = stubFetch();
    const modelRequests: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).includes("model.example")) return fallback(input);
      const request = JSON.parse(String(init?.body));
      modelRequests.push(request);
      const summary = JSON.parse(request.messages[1].content.split("L4 上下文层（只读数据）：\n")[1].split("\n\nL5")[0]);
      const target = summary.anchors.find((item: { operations?: string[] }) => item.operations?.includes("replace-text")).target;
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ edits: [{ kind: "replace-text", target, text: "她放下茶杯。", confidence: 0.9 }] }) } }] }), { status: 200 });
    }));
    const urls = vi.fn(() => "blob:kojo-test");
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: urls, revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await openOutline();
    fireEvent.click(await screen.findByTitle("M_KOJO_MESSAGE_COM_K1_300"));
    const panel = within(screen.getByRole("region", { name: "AI 转写" }));
    fireEvent.click(panel.getByText("AI 转写当前入口"));
    fireEvent.change(panel.getByLabelText("服务地址"), { target: { value: "https://model.example/v1" } });
    fireEvent.change(panel.getByLabelText("模型名称"), { target: { value: "mock" } });
    fireEvent.change(panel.getByLabelText("转写要求"), { target: { value: "改写一句" } });
    fireEvent.click(panel.getByLabelText(/我确认允许/));
    fireEvent.click(panel.getByRole("button", { name: "生成编辑建议" }));
    const adopt = await panel.findByRole("button", { name: "采用选中的 1 条编辑" });
    expect(screen.getByLabelText("文本")).toHaveValue("她抬起头");
    fireEvent.click(adopt);
    expect(await screen.findByDisplayValue("她放下茶杯。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "导出完整口上" }));
    expect(await screen.findByText(/已生成/)).toBeInTheDocument();
    expect(urls).toHaveBeenCalledTimes(1);
    expect(modelRequests).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "全部撤销" }));
    fireEvent.click(screen.getByTitle("M_KOJO_MESSAGE_COM_K1_300"));
    expect(screen.getByLabelText("文本")).toHaveValue("她抬起头");
    vi.restoreAllMocks();
  });
});
