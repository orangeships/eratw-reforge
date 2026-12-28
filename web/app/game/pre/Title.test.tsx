// @vitest-environment jsdom

import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import Title from "./Title";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

afterEach(cleanup);

describe("Title", () => {
  it("allows a first import, rejects malformed saves and confirms before replacing a slot", async () => {
    const onRefreshSlots = vi.fn();
    const props = { saveKey: "import-test", onStart: vi.fn(), onContinue: vi.fn(), onLoadSlot: vi.fn(), onRefreshSlots };
    const view = render(<Title {...props} saveSlots={[]} />);
    fireEvent.click(screen.getByTestId("title-continue"));
    const text = vi.fn(async () => '{"state":{}}');
    fireEvent.change(screen.getByLabelText("导入存档"), { target: { files: [{ text }] } });
    view.rerender(<Title {...props} saveSlots={[{ slot: 1, exists: true, savedAt: 1, summary: null }]} />);
    fireEvent.click(screen.getByTestId("title-load-slot-1"));
    expect(screen.getByRole("alert")).toHaveTextContent("覆盖");
    expect(text).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("title-load-slot-1"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("导入失败"));
    expect(props.onLoadSlot).not.toHaveBeenCalled();
    expect(onRefreshSlots).toHaveBeenCalledTimes(1);
  });

  it("softens only the scenery behind the title and menu", () => {
    const openingCss = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "opening.css"), "utf8");
    render(<Title onStart={() => {}} />);
    const layer = screen.getByTestId("ascii-backdrop").closest(".title-landscape");
    expect(layer).toBeInTheDocument();
    expect(layer).not.toContainElement(screen.getByTestId("title-ascii"));
    expect(layer).not.toContainElement(screen.getByTestId("title-start"));
    expect(openingCss).toMatch(/\.title-landscape\s*\{[^}]*filter:\s*brightness\(0?\.95\) blur\(clamp\(0?\.45px,\s*0?\.09vw,\s*1\.6px\)\)/);
  });

  it("renders an accessible ASCII title", () => {
    render(<Title onStart={() => {}} onDev={() => {}} />);
    const title = screen.getByTestId("title-ascii");
    expect(title.tagName).toBe("PRE");
    expect(title.getAttribute("aria-label")).toBe("eraTW");
    expect(title.textContent).toContain("幻 想 乡");
    expect(screen.getByTestId("ascii-backdrop")).toHaveAttribute("data-scene-id", "title-moonlit-approach");
    expect(screen.getByTestId("ascii-backdrop")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByTestId("title-start").textContent).toBe("[ 开始游戏 ]");
  });

  it("renders the start / continue menu without the demo entry", () => {
    render(<Title onStart={() => {}} onDev={() => {}} />);
    expect(screen.getByTestId("title-start")).toBeTruthy();
    expect(screen.getByTestId("title-continue")).toBeTruthy();
    expect(screen.queryByTestId("title-demo")).toBeNull();
    expect(screen.queryByText("幻想乡，正等待着你的造访。")).toBeNull();
  });

  it("读取存档 is disabled when onContinue is omitted", () => {
    render(<Title onStart={() => {}} onDev={() => {}} />);
    expect(screen.getByTestId("title-continue")).toBeDisabled();
  });

  it("opens the three-slot picker and loads the selected non-empty slot", async () => {
    const onLoadSlot = vi.fn(async () => true);
    const onContinue = vi.fn();
    const onRefreshSlots = vi.fn(async () => undefined);
    render(
      <Title
        onStart={() => {}}
        onContinue={onContinue}
        onLoadSlot={onLoadSlot}
        onRefreshSlots={onRefreshSlots}
        saveSlots={[
          { slot: 1, exists: true, savedAt: 100, summary: { day: 316, place: "妖怪之山·顶", name: "伊川" } },
          { slot: 2, exists: false, savedAt: null, summary: null },
          { slot: 3, exists: false, savedAt: null, summary: null },
        ]}
      />,
    );

    fireEvent.click(screen.getByTestId("title-continue"));
    expect(await screen.findByTestId("title-load-panel")).toBeTruthy();
    expect(screen.getByTestId("title-load-slot-1")).toHaveTextContent("第316日 · 妖怪之山·顶 · 伊川");
    expect(screen.getByTestId("title-load-slot-2")).toBeDisabled();
    fireEvent.click(screen.getByTestId("title-load-slot-1"));
    await waitFor(() => expect(onLoadSlot).toHaveBeenCalledWith(1));
    await waitFor(() => expect(onContinue).toHaveBeenCalledTimes(1));
    expect(onRefreshSlots).toHaveBeenCalledTimes(1);
  });

  it("marks only the newest occupied record, locks during loading and keeps the slot order", async () => {
    let finish!: (loaded: boolean) => void;
    const load = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
    const enter = vi.fn();
    render(<Title onStart={() => {}} onContinue={enter} onLoadSlot={load} saveSlots={[
      { slot: 3, exists: true, savedAt: 200, summary: null },
      { slot: 2, exists: false, savedAt: 400, summary: null },
      { slot: 1, exists: true, savedAt: 0, summary: null },
    ]} />);
    fireEvent.click(screen.getByTestId("title-continue"));
    expect(screen.queryByTestId("title-start")).toBeNull();
    expect(screen.getAllByTestId(/title-load-slot-/).map(s => s.dataset.testid))
      .toEqual(["title-load-slot-1", "title-load-slot-2", "title-load-slot-3"]);
    expect(screen.getByTestId("title-load-slot-3")).toHaveTextContent("最近存档");
    expect(screen.getByTestId("title-load-slot-1")).toHaveTextContent("时间未记录");
    fireEvent.click(screen.getByTestId("title-load-slot-1"));
    expect(screen.getByText("[返回]")).toBeDisabled();
    fireEvent.click(screen.getByTestId("title-load-slot-3"));
    expect(load).toHaveBeenCalledTimes(1);
    finish(true);
    await waitFor(() => expect(enter).toHaveBeenCalledTimes(1));
  });

  it("keeps the picker open and reports a failed slot load", async () => {
    render(
      <Title
        onStart={() => {}}
        onContinue={() => {}}
        onLoadSlot={async () => false}
        saveSlots={[{ slot: 1, exists: true, savedAt: 100, summary: null }]}
      />,
    );
    fireEvent.click(screen.getByTestId("title-continue"));
    fireEvent.click(await screen.findByTestId("title-load-slot-1"));
    expect(await screen.findByRole("alert")).toHaveTextContent("槽位 1 读取失败");
  });

  it("fires onStart when 开始游戏 is clicked", () => {
    const onStart = vi.fn();
    render(<Title onStart={onStart} onDev={() => {}} />);
    fireEvent.click(screen.getByTestId("title-start"));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("shows the developer-tools entry when onDev is provided", () => {
    render(<Title onStart={() => {}} onDev={() => {}} />);
    expect(screen.getByTestId("title-dev")).toBeTruthy();
  });

  it("hides the developer-tools entry in a PLAYER_BUILD (onDev omitted)", () => {
    render(<Title onStart={() => {}} />);
    expect(screen.queryByTestId("title-dev")).toBeNull();
  });
});
