import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import CommandNavigation, { commandFamilies } from "./CommandNavigation.js";
import { buildPack, loadFile } from "./model.js";
import { entryContentIndex } from "./entry-content.js";

const labels = { "300": { label: "会话" }, "301": { label: "泡茶" } };
function fixture() {
  return buildPack([loadFile("a.ERB", "@M_KOJO_MESSAGE_COM_K1_300\nCALL M_KOJO_MESSAGE_COM_K1_300_1\nRETURN RESULT\n@M_KOJO_MESSAGE_COM_K1_300_1\nPRINTFORML 你好\nRETURN 1\n@M_KOJO_MESSAGE_COM_K1_300_2\nPRINTFORML 另一段\nRETURN 1\n@M_KOJO_MESSAGE_COM_K1_301\nRETURN 1\n", "utf-8")]);
}
afterEach(cleanup);
describe("command navigation hierarchy", () => {
  it("shows one named command and opens its individual functions as child options", () => {
    const { entries } = fixture();
    const choose = vi.fn();
    render(<CommandNavigation entries={entries} allEntries={entries} labels={labels} contents={entryContentIndex(entries)} selectedKey={null} onChoose={choose} />);
    expect(screen.getByRole("button", { name: "会话" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "泡茶" })).toBeInTheDocument();
    expect(screen.queryByTitle("M_KOJO_MESSAGE_COM_K1_300")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "会话" }));
    expect(choose).toHaveBeenLastCalledWith(entries[0], true);
    const functions = within(screen.getByRole("group", { name: "会话的函数" }));
    expect(functions.getAllByRole("button")).toHaveLength(3);
    expect(functions.getByTitle("M_KOJO_MESSAGE_COM_K1_300")).toHaveTextContent("调用函数（入口）");
    fireEvent.click(functions.getByTitle("M_KOJO_MESSAGE_COM_K1_300_1"));
    expect(choose).toHaveBeenLastCalledWith(entries[1], false);
    fireEvent.click(screen.getByRole("button", { name: "收起会话的函数" }));
    expect(screen.queryByRole("group", { name: "会话的函数" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "会话" })).toBeInTheDocument();
  });
  it("retains the command parent when a search matches only its body function", () => {
    const { entries } = fixture();
    const choose = vi.fn();
    render(<CommandNavigation entries={[entries[1]!]} allEntries={entries} labels={labels} contents={entryContentIndex(entries)} selectedKey={`a.ERB:${entries[1]!.name}`} onChoose={choose} />);
    expect(screen.getAllByRole("group")).toHaveLength(1);
    expect(screen.getByTitle(entries[1]!.name)).toHaveTextContent("执行函数 1");
    expect(screen.queryByTitle(entries[0]!.name)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "会话" }));
    expect(choose).toHaveBeenLastCalledWith(entries[1], true);
  });
  it("keeps dispatch signatures separate and groups nested suffixes even without a root", () => {
    const { entries } = fixture();
    const other = buildPack([loadFile("b.ERB", "@M_KOJO_CUSTOM_MESSAGE_COM_K1_300_1_2\nRETURN 1\n", "utf-8")]);
    const families = commandFamilies([...entries, ...other.entries], labels);
    expect(families.map(family => family.entries.length)).toEqual([3, 1, 1]);
    expect(families[2]!.name).toBe("会话");
    expect(families[2]!.id).toBe("M_KOJO_CUSTOM_MESSAGE_COM_K1_300");
  });
});
