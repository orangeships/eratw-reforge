// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import DiaryBook, { formatDiaryCalendarDate } from "./DiaryBook.js";

afterEach(cleanup);

function diaryEvent(
  id: string,
  body: string,
  dayIndex?: number,
): ObservationEvent {
  return {
    kind: "NARRATION",
    timestamp: 0,
    surface: "diary",
    text: body,
    diary: {
      bookTitle: "灵梦的日记",
      pageId: id,
      body,
      kind: dayIndex === undefined ? "record" : "dated",
      ...(dayIndex === undefined ? { sequence: Number(id) } : { dayIndex }),
    },
  };
}

describe("DiaryBook", () => {
  it("formats monotonic game days as year, season month, and date", () => {
    expect(formatDiaryCalendarDate(0).full).toBe("第一年 · 春之月 · 一日");
    expect(formatDiaryCalendarDate(77).full).toBe("第一年 · 秋之月 · 十六日");
    expect(formatDiaryCalendarDate(124).full).toBe("第二年 · 春之月 · 一日");
  });

  it("opens only the requested authored slot and waits for the authoritative text", () => {
    const turn = vi.fn();
    const events = (slot: number): ObservationEvent[] => [{
      kind: "NARRATION", timestamp: 0, surface: "diary", text: "日记", diary: {
        bookTitle: "灵梦的日记", kind: "authored", body: "页码" + slot, authorId: 1,
        pageId: "authored:" + slot, authoredSlot: slot,
        contents: [{ slot: 2, unread: false }, { slot: 7, unread: slot !== 7 }],
      },
    }];
    const view = render(<DiaryBook events={events(2)} onClose={vi.fn()} onTurnPage={turn} />);
    expect(screen.getByLabelText("新解锁")).toBeTruthy();
    const page = screen.getByRole("article", { name: "特别篇 · 第二页" });
    fireEvent.click(screen.getByTestId("diary-book-index-0"));
    fireEvent.keyDown(page, { key: "ArrowLeft" });
    fireEvent.keyDown(page, { key: "ArrowRight", repeat: true });
    fireEvent.keyDown(page, { key: "ArrowRight", altKey: true });
    expect(turn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /下一篇/ }));
    expect(turn).toHaveBeenCalledWith(7);
    expect(screen.getByText("页码2")).toBeTruthy();
    view.rerender(<DiaryBook events={[...events(2), ...events(7)]} onClose={vi.fn()} onTurnPage={turn} />);
    expect(screen.queryByLabelText("新解锁")).toBeNull();
    expect(screen.getByText("页码7")).toBeTruthy();
    expect(screen.getByTestId("diary-book-index-1").getAttribute("aria-current")).toBe("page");
    const last = screen.getByRole("article", { name: "特别篇 · 第七页" });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: "ArrowRight" });
    expect(turn).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(last, { key: "ArrowLeft" });
    expect(turn).toHaveBeenNthCalledWith(2, 2);
    fireEvent.click(screen.getByTestId("diary-book-index-0"));
    expect(turn).toHaveBeenLastCalledWith(2);
  });

  it("keeps a blocked chapter unread without showing the first-read stamp", () => {
    render(<DiaryBook events={[{
      kind: "NARRATION", timestamp: 0, surface: "diary", text: "日记", diary: {
        bookTitle: "灵梦的日记", kind: "authored", body: "这一页暂时无法阅读。", authorId: 1,
        pageId: "authored:7", authoredSlot: 7, unread: true,
        contents: [{ slot: 2, unread: false }, { slot: 7, unread: true }],
      },
    }]} onClose={vi.fn()} onTurnPage={vi.fn()} />);
    expect(screen.getByText("未读")).toBeTruthy();
    expect(screen.getByLabelText("新解锁").closest("button")?.getAttribute("aria-current")).toBe("page");
    expect(screen.queryByText("初读")).toBeNull();
    expect(screen.getByText("这一页暂时无法阅读。")).toBeTruthy();
  });

  it("keeps keyboard reading inside the book and returns focus on close", () => {
    const close = vi.fn();
    const trigger = render(<button>阅读日记</button>).getByRole("button");
    trigger.focus();
    const view = render(<DiaryBook events={[diaryEvent("1", "开篇"), diaryEvent("2", "正文\n\n尾声")]} onClose={close} />);
    const first = screen.getByRole("article");
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "ArrowRight" });
    const second = screen.getByRole("article");
    expect(document.activeElement).toBe(second);
    expect(second.querySelectorAll("p")).toHaveLength(3);
    expect(second.textContent).toContain("尾声");
    const shut = screen.getByRole("button", { name: "合上日记" });
    const head = screen.getByRole("button", { name: "关闭日记本" });
    shut.focus();
    fireEvent.keyDown(shut, { key: "Tab" });
    expect(document.activeElement).toBe(head);
    fireEvent.keyDown(head, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(shut);
    fireEvent.keyDown(shut, { key: "Escape", isComposing: true });
    expect(close).not.toHaveBeenCalled();
    fireEvent.keyDown(shut, { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(document.activeElement).toBe(trigger);
  });

  it("renders a two-column index and navigates without dumping every entry", () => {
    const onClose = vi.fn();
    render(<DiaryBook events={[diaryEvent("a", "秋天的第一篇。", 77), diaryEvent("b", "冬天的第二篇。", 100)]} onClose={onClose} />);

    expect(screen.getByRole("dialog", { name: "灵梦的日记" })).toBeTruthy();
    expect(screen.getAllByText("第一年 · 秋之月").length).toBeGreaterThan(0);
    expect(screen.getByTestId("diary-book-page").textContent).toContain("秋天的第一篇");
    expect(screen.getByTestId("diary-book-page").textContent).not.toContain("冬天的第二篇");

    fireEvent.click(screen.getByRole("button", { name: "下一篇 →" }));
    expect(screen.getByTestId("diary-book-page").textContent).toContain("冬天的第二篇");
    fireEvent.click(screen.getByRole("button", { name: "合上日记" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("labels undated content honestly instead of inventing a calendar date", () => {
    render(<DiaryBook events={[diaryEvent("3", "没有日期的旧记录。")]} onClose={() => {}} />);
    expect(screen.getAllByText("无日期记录").length).toBeGreaterThan(0);
    expect(screen.getAllByText("第三篇").length).toBeGreaterThan(0);
  });
});
