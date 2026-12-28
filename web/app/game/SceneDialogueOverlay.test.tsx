// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import SceneDialogueOverlay from "./SceneDialogueOverlay";
import { paintSceneDialogueFade, useSceneDialogueScroll } from "./use-scene-dialogue-scroll";
import { emptyCharaSlotState, type GameState } from "../../../modernization/runtime";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock";
import type { ObservationEvent } from "../../../modernization/schemas/types";
import type { InteractionBoxProps } from "./InteractionBox";

beforeEach(() => vi.useFakeTimers());
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
function makeState(): GameState {
  return { time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, callName: "你", location: "神社", state: emptyCharaSlotState() },
    charas: { 1: { charaNum: 1, callName: "灵梦", location: "神社", state: emptyCharaSlotState() } },
    money: 0, flagStore: {}, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot() };
}
const line = (text: string): Extract<ObservationEvent, { kind: "DIALOGUE_LINE" }> => ({ kind: "DIALOGUE_LINE", charaNum: 1, text, timestamp: 0 });
function live(state: GameState, events: ObservationEvent[], extra: Partial<InteractionBoxProps> = {}): InteractionBoxProps {
  return { state, events, sessionId: "command:1", onExit: vi.fn(), ...extra };
}
function play() { for (let i = 0; i < 80; i++) act(() => vi.advanceTimersByTime(100)); }

describe("scene dialogue streaming and afterimage", () => {
  it("auto-reads artwork as one page and preserves its spacing on the completed scene", () => {
    const state = makeState();
    const rows = Array.from({ length: 10 }, (_, i) => ({
      ...line("　".repeat(i + 1) + " /,::||===#---.   "), form: "PRINTL",
    }));
    const current = live(state, [...rows, line("花开了。")]);
    const view = render(<SceneDialogueOverlay state={state} live={current} canComplete />);
    const text = rows.map(row => row.text).join("\n");
    expect(screen.getByLabelText("字符画").textContent).toBe(text);
    play();
    expect(current.onExit).toHaveBeenCalledTimes(1);
    view.rerender(<SceneDialogueOverlay state={state} live={null} canComplete />);
    expect(screen.getByLabelText("字符画").textContent).toBe(text);
    expect(screen.getByTestId("scene-dialogue-afterimage").textContent).toContain("花开了。");
  });
  it("keeps the AI scene narrator distinct from the speaker after a command finishes", () => {
    const state = makeState();
    const current = live(state, [
      { ...line("门又开了一条缝。"), form: "PRINTFORMDL", origin: "ai" },
      { ...line("谁呀？"), form: "PRINTFORML", origin: "ai" },
    ]);
    const view = render(<SceneDialogueOverlay state={state} live={current} canComplete />);
    expect(screen.getByTestId("interaction-stream").textContent).toContain("旁白");
    play();
    view.rerender(<SceneDialogueOverlay state={state} live={null} canComplete />);
    const names = screen.getByTestId("scene-dialogue-afterimage").querySelectorAll(".scene-dialogue__name");
    expect(Array.from(names, n => n.textContent)).toEqual(["旁白", "灵梦"]);
  });

  it("retains the right-aligned roll receipt when the scene falls quiet", () => {
    const state = makeState();
    const check = "D20 14 潜行 / 13 · 成功";
    const current = live(state, [{ kind: "NARRATION", text: check, tableCheck: true, timestamp: 0 }, line("嘘。")]);
    const view = render(<SceneDialogueOverlay state={state} live={current} canComplete />);
    expect(screen.getByTestId("interaction-stream").querySelector("[data-table-check]")?.textContent).toBe("检定" + check);
    play();
    view.rerender(<SceneDialogueOverlay state={state} live={null} canComplete />);
    expect(screen.getByTestId("scene-dialogue-afterimage").querySelector("[data-table-check]")?.textContent).toBe("检定" + check);
  });
  it("retains the aside in the final transcript without reanimating the text", () => {
    const state = makeState();
    const current = live(state, [line("等等！（还有我呢）")]);
    const view = render(<SceneDialogueOverlay state={state} live={current} canComplete />);
    play();
    expect(current.onExit).toHaveBeenCalledTimes(1);
    view.rerender(<SceneDialogueOverlay state={state} live={null} canComplete />);
    const after = screen.getByTestId("scene-dialogue-afterimage");
    expect(after.querySelector(".kojo-aside")?.textContent).toBe("（还有我呢）」");
    expect(after.querySelector(".kojo-lead")?.textContent).toBe("「等等！");
    expect(after.querySelector("[data-typing], .kojo-letter")).toBeNull();
  });
  it("lets the player close an empty completed surface without auto-acknowledging it", () => {
    const state = makeState();
    const before = JSON.stringify(state);
    const current = live(state, []);
    render(<SceneDialogueOverlay state={state} live={current} canComplete />);
    play();
    expect(current.onExit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "[关闭]" }));
    expect(current.onExit).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(state)).toBe(before);
  });
  it("does not close an empty surface while an input, request, or command prompt owns it", () => {
    const state = makeState();
    const current = live(state, []);
    const view = render(<SceneDialogueOverlay state={state} live={current} canComplete={false} />);
    expect(screen.queryByRole("button", { name: "[关闭]" })).toBeNull();
    for (const extra of [
      { aiPending: true },
      { aiChatInput: true },
      { pendingChoice: { options: [{ label: "继续" }] } },
      { pendingChoice: { options: [], inputMode: "number" as const } },
    ]) {
      view.rerender(<SceneDialogueOverlay state={state} live={{ ...current, ...extra }} canComplete />);
      expect(screen.queryByRole("button", { name: "[关闭]" })).toBeNull();
      play();
    }
    expect(current.onExit).not.toHaveBeenCalled();
  });
  it("types authored lines in order, makes older lines dimmer, and releases once", () => {
    const state = makeState();
    const before = JSON.stringify(state);
    const current = live(state, [line("第一句。"), line("第二句。"), line("第三句。")]);
    render(<SceneDialogueOverlay state={state} live={current} canComplete />);
    expect(screen.getByTestId("interaction-stream").textContent).not.toContain("第二句");
    expect(screen.getByTestId("interaction-stream").querySelector('[data-stream-state="typing"]')).toBeTruthy();
    expect(screen.queryByTestId("interaction-more-button")).toBeNull();
    expect(screen.queryByTestId("interaction-exit-button")).toBeNull();
    play();
    fireEvent.scroll(screen.getByTestId("scene-dialogue-scroll"));
    const rows = screen.getByTestId("interaction-stream").querySelectorAll<HTMLElement>("p");
    expect(rows.length).toBe(3);
    expect(Number(rows[0]!.style.opacity)).toBeLessThan(Number(rows[2]!.style.opacity));
    expect(current.onExit).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(state)).toBe(before);
  });
  it("keeps finished text indefinitely until clicked, without retaining a session", () => {
    const state = makeState();
    const current = live(state, [line("回复结束。")]);
    const view = render(<SceneDialogueOverlay state={state} live={current} canComplete />);
    play();
    view.rerender(<SceneDialogueOverlay state={state} live={null} canComplete />);
    expect(screen.getByTestId("scene-dialogue").getAttribute("data-phase")).toBe("holding");
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByTestId("scene-dialogue").getAttribute("data-phase")).toBe("holding");
    fireEvent.click(screen.getByRole("button", { name: "收起对话" }));
    expect(screen.queryByTestId("scene-dialogue")).toBeNull();
  });
  it("keeps the previous transcript while the next owner waits", () => {
    const state = makeState();
    const current = live(state, [line("上一句。")]);
    const view = render(<SceneDialogueOverlay state={state} live={current} canComplete />);
    play();
    view.rerender(<SceneDialogueOverlay state={state} live={null} canComplete />);
    const next = live(state, [], { sessionId: "command:2", aiPending: true, aiCharaNum: 1 });
    view.rerender(<SceneDialogueOverlay state={state} live={next} canComplete />);
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByTestId("scene-dialogue-afterimage").textContent).toContain("上一句");
    expect(screen.getByTestId("interaction-ai-pending").textContent).toContain("正在回应");
    expect(next.onExit).not.toHaveBeenCalled();
  });
  it("never releases authored choices or an AI input draft", () => {
    const state = makeState();
    const onPickChoice = vi.fn();
    const current = live(state, [line("喝茶吗？")], { pendingChoice: { options: [{ label: "喝茶" }] }, onPickChoice });
    const view = render(<SceneDialogueOverlay state={state} live={current} canComplete />);
    play();
    expect(current.onExit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("interaction-choice-0"));
    expect(onPickChoice).toHaveBeenCalledWith(0);
    view.rerender(<SceneDialogueOverlay state={state} live={{ ...current, pendingChoice: null, aiChatInput: true }} canComplete />);
    play();
    expect(current.onExit).not.toHaveBeenCalled();
  });
  it("streams text without a show-all button while retaining an active AI request", () => {
    const state = makeState();
    const current = live(state, [line("还没有读完。"), line("接下来的一句。")], { aiPending: true });
    render(<SceneDialogueOverlay state={state} live={current} canComplete />);
    expect(screen.queryByTestId("interaction-show-all")).toBeNull();
    play();
    expect(screen.getByTestId("interaction-stream").textContent).toContain("接下来的一句");
    expect(screen.getByTestId("interaction-stream").querySelector('[data-stream-state="typing"]')).toBeNull();
    play();
    expect(current.onExit).not.toHaveBeenCalled();
  });
  it("keeps reduced motion text until keyboard dismissal", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    const state = makeState();
    const current = live(state, [line("完整回复。")]);
    const view = render(<SceneDialogueOverlay state={state} live={current} canComplete />);
    act(() => vi.advanceTimersByTime(1));
    expect(current.onExit).toHaveBeenCalledTimes(1);
    view.rerender(<SceneDialogueOverlay state={state} live={null} canComplete />);
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByTestId("scene-dialogue")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "收起对话" }), { key: "Enter" });
    expect(screen.queryByTestId("scene-dialogue")).toBeNull();
  });
  it("retains the entire transcript for wheel review instead of truncating to six lines", () => {
    const state = makeState();
    const current = live(state, Array.from({ length: 15 }, (_, index) => line(`台词${index}`)));
    const view = render(<SceneDialogueOverlay state={state} live={current} canComplete />);
    play();
    act(() => vi.advanceTimersByTime(1));
    view.rerender(<SceneDialogueOverlay state={state} live={null} canComplete />);
    expect(screen.getByTestId("scene-dialogue-scroll").querySelectorAll("[data-scene-dialogue-line]")).toHaveLength(15);
    expect(screen.getByTestId("scene-dialogue-afterimage").textContent).toContain("台词0");
  });
  it("keeps the visible tail of a very long single paragraph fully readable", () => {
    const viewport = document.createElement("div");
    viewport.getBoundingClientRect = () => ({ top: 0, bottom: 90, height: 90 }) as DOMRect;
    const row = document.createElement("p");
    row.dataset.sceneDialogueLine = "true";
    row.getBoundingClientRect = () => ({ top: -360, bottom: 90 }) as DOMRect;
    viewport.append(row);
    paintSceneDialogueFade(viewport);
    expect(row.style.opacity).toBe("1");
  });
  it("recomputes the fade from the lowest visible row when scrolling backwards", () => {
    const viewport = document.createElement("div");
    viewport.getBoundingClientRect = () => ({ top: 0, bottom: 90, height: 90 }) as DOMRect;
    let scrollTop = 0;
    const rows = Array.from({ length: 8 }, (_, index) => {
      const row = document.createElement("p");
      row.dataset.sceneDialogueLine = "true";
      row.getBoundingClientRect = () => ({ top: index * 30 - scrollTop, bottom: (index + 1) * 30 - scrollTop }) as DOMRect;
      viewport.append(row);
      return row;
    });
    paintSceneDialogueFade(viewport);
    expect(rows[2]!.style.opacity).toBe("1");
    expect(Number(rows[0]!.style.opacity)).toBeLessThan(Number(rows[1]!.style.opacity));
    scrollTop = 90;
    paintSceneDialogueFade(viewport);
    expect(rows[5]!.style.opacity).toBe("1");
    expect(Number(rows[3]!.style.opacity)).toBeLessThan(Number(rows[4]!.style.opacity));
    scrollTop = 0;
    paintSceneDialogueFade(viewport);
    expect(rows[2]!.style.opacity).toBe("1");
  });
  it("keeps the middle readable at every viewport height regardless of row count", () => {
    for (const height of [180, 480, 960]) {
      for (const count of [8, 48]) {
        const viewport = document.createElement("div");
        viewport.getBoundingClientRect = () => ({ top: 0, bottom: height, height }) as DOMRect;
        const rows = Array.from({ length: count }, (_, index) => {
          const row = document.createElement("p");
          row.dataset.sceneDialogueLine = "true";
          row.getBoundingClientRect = () => ({ top: index * height / count, bottom: (index + 1) * height / count }) as DOMRect;
          viewport.append(row);
          return row;
        });
        paintSceneDialogueFade(viewport);
        const opacity = rows.map(row => Number(row.style.opacity));
        expect(opacity.at(-1)).toBe(1);
        expect(opacity[0]).toBeGreaterThanOrEqual(.22);
        expect(opacity[Math.floor(count / 2)]).toBeGreaterThan(.6);
        expect(opacity.every((value, index) => index === 0 || value > opacity[index - 1]!)).toBe(true);
      }
    }
  });
  it("does not pull a reader back to the newest line while new text arrives", () => {
    function View({ version }: { version: number }) {
      const scroll = useSceneDialogueScroll(version, "command:1");
      return <div ref={scroll.ref} onScroll={scroll.onScroll} data-testid="scroll-reader" />;
    }
    const view = render(<View version={1} />);
    const viewport = screen.getByTestId("scroll-reader");
    Object.defineProperties(viewport, { scrollHeight: { value: 500, configurable: true }, clientHeight: { value: 100 } });
    viewport.scrollTop = 200;
    fireEvent.scroll(viewport);
    view.rerender(<View version={2} />);
    expect(viewport.scrollTop).toBe(200);
    viewport.scrollTop = 400;
    fireEvent.scroll(viewport);
    Object.defineProperty(viewport, "scrollHeight", { value: 600 });
    view.rerender(<View version={3} />);
    expect(viewport.scrollTop).toBe(600);
  });
  it("keeps following new text when a delayed automatic scroll event arrives", () => {
    function View({ version }: { version: number }) {
      const scroll = useSceneDialogueScroll(version, "command:1");
      return <div ref={scroll.ref} onScroll={scroll.onScroll} data-testid="automatic-scroll" />;
    }
    const view = render(<View version={1} />);
    const viewport = screen.getByTestId("automatic-scroll");
    Object.defineProperties(viewport, { scrollHeight: { value: 500, configurable: true }, clientHeight: { value: 100 } });
    view.rerender(<View version={2} />);
    Object.defineProperty(viewport, "scrollHeight", { value: 700 });
    fireEvent.scroll(viewport);
    view.rerender(<View version={3} />);
    expect(viewport.scrollTop).toBe(700);
  });
});
