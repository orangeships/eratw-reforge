import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SourceAiPanel from "./SourceAiPanel.js";
import { buildPack, loadFile } from "./model.js";
import type { SourceCompletion } from "./ai.js";

function fixture() {
  const file = loadFile("a.ERB", "@A\nPRINTFORML 早上好\nPRINTFORML 晚上好\n", "utf-8");
  return { file, entry: buildPack([file]).entries[0]! };
}
function connect() {
  fireEvent.click(screen.getByText("AI 转写当前入口"));
  fireEvent.change(screen.getByLabelText("服务地址"), { target: { value: "https://model.example/v1" } });
  fireEvent.change(screen.getByLabelText("模型名称"), { target: { value: "mock" } });
  fireEvent.change(screen.getByLabelText("API 密钥"), { target: { value: "secret" } });
  fireEvent.change(screen.getByLabelText("转写要求"), { target: { value: "改得含蓄" } });
}
const output = JSON.stringify({ edits: [
  { kind: "replace-text", target: "a1", text: "你来了。", confidence: 0.95 },
  { kind: "replace-text", target: "a2", text: "天色晚了。", confidence: 0.4 },
] });
describe("AI 编辑审阅", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => { cleanup(); vi.useRealTimers(); });
  it("shows elapsed waiting and a useful timeout without leaving generation stuck", async () => {
    vi.useFakeTimers();
    const onAccept = vi.fn();
    render(<SourceAiPanel {...fixture()} onAccept={onAccept} complete={() => new Promise<string>(() => {})} />);
    connect(); fireEvent.click(screen.getByLabelText(/我确认允许/));
    fireEvent.click(screen.getByRole("button", { name: "生成编辑建议" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(95000); });
    expect(screen.getByText(/本次已等待 95 秒/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "正在生成…" })).toBeDisabled();
    await act(async () => { await vi.advanceTimersByTimeAsync(85000); });
    expect(screen.getByRole("alert").textContent).toContain("180 秒");
    expect(screen.getByRole("alert").textContent).not.toContain("signal is aborted");
    expect(screen.getByRole("button", { name: "生成编辑建议" })).toBeEnabled();
    expect(onAccept).not.toHaveBeenCalled();
  });
  it("requires source-sharing consent and changes nothing until explicit adoption", async () => {
    const complete = vi.fn<SourceCompletion>(async () => output);
    const onAccept = vi.fn();
    render(<SourceAiPanel {...fixture()} onAccept={onAccept} complete={complete} />);
    connect();
    expect(screen.getByRole("button", { name: "生成编辑建议" })).toBeDisabled();
    expect(complete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText(/我确认允许/));
    fireEvent.click(screen.getByRole("button", { name: "生成编辑建议" }));
    const adopt = await screen.findByRole("button", { name: "采用选中的 1 条编辑" });
    expect(onAccept).not.toHaveBeenCalled();
    expect(screen.getByText(/\+ PRINTFORML 你来了/)).toBeInTheDocument();
    expect(screen.getByLabelText(/置信度 40/)).not.toBeChecked();
    fireEvent.click(adopt);
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onAccept.mock.calls[0]![0]).toHaveLength(1);
    expect(localStorage.getItem("eratw:kojo-studio:connection:v1")).not.toContain("secret");
  });
  it("clears reviews and permission when the source changes", async () => {
    const complete = vi.fn<SourceCompletion>(async () => output);
    const initial = fixture();
    const view = render(<SourceAiPanel {...initial} onAccept={vi.fn()} complete={complete} />);
    connect(); fireEvent.click(screen.getByLabelText(/我确认允许/));
    fireEvent.click(screen.getByRole("button", { name: "生成编辑建议" }));
    await screen.findByRole("button", { name: "采用选中的 1 条编辑" });
    const file = loadFile("b.ERB", "@B\nPRINTFORML 新入口\n", "utf-8");
    view.rerender(<SourceAiPanel file={file} entry={buildPack([file]).entries[0]!} onAccept={vi.fn()} complete={complete} />);
    expect(screen.queryByRole("button", { name: /采用选中的/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/我确认允许/)).not.toBeChecked();
  });
  it("ignores responses after cancellation", async () => {
    let resolve!: (value: string) => void;
    const complete = vi.fn<SourceCompletion>(() => new Promise(done => { resolve = done; }));
    render(<SourceAiPanel {...fixture()} onAccept={vi.fn()} complete={complete} />);
    connect(); fireEvent.click(screen.getByLabelText(/我确认允许/));
    fireEvent.click(screen.getByRole("button", { name: "生成编辑建议" }));
    fireEvent.click(screen.getByRole("button", { name: "取消生成" }));
    resolve(output);
    await waitFor(() => expect(screen.getByText("已取消生成。")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /采用选中的/ })).not.toBeInTheDocument();
  });
});
