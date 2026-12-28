import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OutputForm } from "./SourceCanvas.js";

afterEach(cleanup);

it("edits waiting independently for each dialogue or narration row", () => {
  const rows = [
    { id: "a", text: "旁白", kind: "narration" as const, line: 1, wait: true },
    { id: "b", text: "台词", kind: "dialogue" as const, line: 2, wait: false },
  ];
  const onSubmit = vi.fn();
  render(<OutputForm rows={rows} onSubmit={onSubmit} onCancel={vi.fn()} />);
  const first = screen.getByRole("checkbox", { name: "第 1 段后等待玩家点击" }) as HTMLInputElement;
  const second = screen.getByRole("checkbox", { name: "第 2 段后等待玩家点击" }) as HTMLInputElement;
  expect([first.checked, second.checked]).toEqual([true, false]);
  fireEvent.click(first);
  fireEvent.click(second);
  fireEvent.click(screen.getByRole("button", { name: "保存文本块" }));
  expect(onSubmit).toHaveBeenCalledWith([{ ...rows[0], wait: false }, { ...rows[1], wait: true }]);
  expect(rows.map(row => row.wait)).toEqual([true, false]);
});
