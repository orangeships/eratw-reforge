import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import NodeInspector from "./NodeInspector.js";
import { exampleDocument } from "./model.js";

afterEach(cleanup);
function setup(kind: "dialogue" | "condition" | "entry" | "choice" = "dialogue") {
  const document = exampleDocument(); const node = document.nodes.find(item => item.kind === kind)!;
  const onChange = vi.fn(); const onDocumentChange = vi.fn();
  render(<NodeInspector document={document} node={node} onChange={onChange} onDocumentChange={onDocumentChange} onDuplicate={vi.fn()} onDelete={vi.fn()} onClose={vi.fn()} />);
  return { document, node, onChange, onDocumentChange };
}
describe("中文节点编辑", () => {
  it("edits authored text without requiring a code editor", () => {
    const { onChange } = setup();
    fireEvent.change(screen.getByLabelText("台词"), { target: { value: "「再坐一会吧。」" } });
    expect(onChange).toHaveBeenCalledWith({ text: "「再坐一会吧。」" });
    expect(screen.queryByText("PRINTFORML")).not.toBeInTheDocument();
  });
  it("configures numeric conditions through named fields", () => {
    const { onChange } = setup("condition");
    fireEvent.change(screen.getByLabelText("条件1数值"), { target: { value: "200" } });
    expect(onChange).toHaveBeenCalledWith({ conditions: [{ field: "trust", operator: "gte", value: "200" }] });
  });
  it("uses an explicit static preview rather than pretending to run the game", () => {
    setup(); fireEvent.click(screen.getByRole("tab", { name: "排版预览" }));
    expect(screen.getByText("静态预览")).toBeInTheDocument();
    expect(screen.getByText(/茶还热着呢，你/)).toBeInTheDocument();
  });
  it("preserves the command choice when switching the entry type", () => {
    const { onDocumentChange } = setup("entry");
    fireEvent.change(screen.getByLabelText("什么时候触发"), { target: { value: "encounter" } });
    expect(onDocumentChange).toHaveBeenCalledWith({ trigger: "encounter" });
  });
  it("prevents deleting the final two choice options", () => {
    setup("choice");
    expect(screen.getByRole("button", { name: "删除分支1" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "删除分支2" })).toBeDisabled();
  });
});
