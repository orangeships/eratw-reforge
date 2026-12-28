// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { asciiHtml, rasterToAscii } from "./raster.js";
import { AsciiBar, AsciiNumber, AsciiText, StatMeter } from "./AsciiEffects.js";
import AsciiCommandLine from "./AsciiCommandLine.js";
import AsciiBackdrop from "./AsciiBackdrop.js";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });
function reduceMotion() {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
}

describe("ASCII presentation safety", () => {
  it("uses solid blocks for resource bars and clamps the displayed fill", () => {
    reduceMotion();
    const view = render(<AsciiBar fill01={0.5} cells={6} />);
    expect(view.container.textContent).toBe("[███...]");
    view.rerender(<AsciiBar fill01={2} cells={6} />);
    expect(view.container.textContent).toBe("[██████]");
    view.rerender(<AsciiBar fill01={-1} cells={6} />);
    expect(view.container.textContent).toBe("[......]");
  });
  it("fits segmented sidebar bars to their available width using the same stepped fill", () => {
    reduceMotion();
    const view = render(<AsciiBar fill01={.5} cells={16} segmented />);
    const fill = () => view.container.querySelector<HTMLElement>(".ascii-bar__filled")?.style.width;
    expect(fill()).toBe("50%");
    view.rerender(<AsciiBar fill01={2} cells={16} segmented />);
    expect(fill()).toBe("100%");
    view.rerender(<AsciiBar fill01={-1} cells={16} segmented />);
    expect(fill()).toBe("0%");
  });
  it("keeps tiny readings and shows the actual numbers even when the track is clamped", () => {
    reduceMotion();
    const view = render(<StatMeter label="気力" value={1} max={2000} />);
    const bar = screen.getByRole("progressbar", { name: "气力" });
    const fill = () => bar.querySelector<HTMLElement>(".ascii-bar__filled")?.style.width;
    expect(fill()).toBe("0.05%");
    view.rerender(<StatMeter label="気力" value={2100} max={2000} />);
    expect(fill()).toBe("100%");
    expect(bar.getAttribute("aria-valuenow")).toBe("2000");
    expect(bar.getAttribute("aria-valuetext")).toBe("2100/2000");
    expect(view.container.querySelector(".bar__num")?.textContent).toBe("2100/2000");
    view.rerender(<StatMeter label="気力" value={1} max={0} />);
    expect(fill()).toBe("0%");
  });
  it("finishes fractional steps and clears gain and loss feedback", () => {
    vi.useFakeTimers();
    const view = render(<AsciiBar fill01={1} cells={20} segmented />);
    for (const ratio of [.337, .941]) {
      view.rerender(<AsciiBar fill01={ratio} cells={20} segmented />);
      act(() => vi.advanceTimersByTime(180));
      expect(view.container.querySelector(ratio < .5 ? ".ascii-bar__loss" : ".ascii-bar__gain")).toBeTruthy();
      act(() => vi.advanceTimersByTime(1000));
      const fill = view.container.querySelector<HTMLElement>(".ascii-bar__filled")!;
      expect(parseFloat(fill.style.width)).toBeCloseTo(ratio * 100);
      expect(view.container.querySelector(".ascii-bar__gain, .ascii-bar__loss")).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
    }
  });
  it("keeps transparent raster cells blank and preserves dark/bright contrast", () => {
    expect(rasterToAscii(new Uint8ClampedArray([255, 255, 255, 0]), 1, 1)[0][0].glyph).toBe(" ");
    expect(rasterToAscii(new Uint8ClampedArray([0, 0, 0, 255]), 1, 1)[0][0].glyph).toBe(" ");
    expect(rasterToAscii(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1)[0][0].glyph).toBe("#");
  });
  it("escapes text and batches adjacent cells with the same tone", () => {
    expect(asciiHtml([[{ glyph: "<", tone: 1 }, { glyph: "&", tone: 1 }, { glyph: ">", tone: 2 }]]))
      .toBe('<span class="ascii-tone-1">&lt;&amp;</span><span class="ascii-tone-2">&gt;</span>');
  });
  it("always displays the current resource number without mixing its delta into text", () => {
    vi.useFakeTimers();
    const view = render(<AsciiNumber value={456} suffix="/1000" />);
    view.rerender(<AsciiNumber value={400} suffix="/1000" />);
    expect(view.container.textContent).toBe("400/1000");
    expect(view.container.querySelector("[data-delta]")?.getAttribute("data-delta")).toBe("-56");
    act(() => vi.advanceTimersByTime(1300));
    expect(view.container.querySelector("[data-delta]")).toBeNull();
  });
  it("does not invent resource gains on mount and respects reduced motion", () => {
    reduceMotion();
    const view = render(<AsciiNumber value={100} />);
    view.rerender(<AsciiNumber value={112} />);
    expect(view.container.textContent).toBe("112");
    expect(view.container.querySelector("[data-delta]")).toBeNull();
  });
  it("displays authored text literally and immediately with reduced motion", () => {
    reduceMotion();
    const text = "灵梦 <script>你好🌸</script>";
    const view = render(<AsciiText text={text} animate />);
    expect(view.container.textContent).toBe(text);
    expect(view.container.querySelector("script")).toBeNull();
  });
});

describe("numbered commands", () => {
  const actions = [{ commandNo: 300, label: "会话", usable: true }, { commandNo: 301, label: "泡茶", usable: false, reason: "当前无法泡茶" }];
  it("dispatches exactly the existing usable command and clears the input", () => {
    const onAction = vi.fn();
    render(<AsciiCommandLine actions={actions} onAction={onAction} disabled={false} context="神社:灵梦" />);
    fireEvent.change(screen.getByLabelText("指令编号"), { target: { value: "300" } });
    fireEvent.submit(screen.getByTestId("ascii-command-line"));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith(300);
    expect(screen.getByLabelText("指令编号")).toHaveValue("");
  });
  it("rejects gated, absent and malformed command numbers", () => {
    const onAction = vi.fn();
    render(<AsciiCommandLine actions={actions} onAction={onAction} disabled={false} context="a" />);
    for (const value of ["301", "99999", "300x"]) {
      fireEvent.change(screen.getByLabelText("指令编号"), { target: { value } });
      fireEvent.submit(screen.getByTestId("ascii-command-line"));
      if (value === "301") expect(screen.getByText("当前无法泡茶")).toBeTruthy();
    }
    expect(onAction).not.toHaveBeenCalled();
  });
  it("cannot submit while a dialogue or navigation owner holds the surface", () => {
    const onAction = vi.fn();
    const view = render(<AsciiCommandLine actions={actions} onAction={onAction} disabled={false} context="a" />);
    fireEvent.change(screen.getByLabelText("指令编号"), { target: { value: "300" } });
    view.rerender(<AsciiCommandLine actions={actions} onAction={onAction} disabled context="a" />);
    fireEvent.submit(screen.getByTestId("ascii-command-line"));
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.getByLabelText("指令编号")).toBeDisabled();
    expect(screen.getByLabelText("指令编号")).toHaveValue("");
  });
  it("clears a pending command when its location or target changes", () => {
    const view = render(<AsciiCommandLine actions={actions} onAction={() => {}} disabled={false} context="a" />);
    fireEvent.change(screen.getByLabelText("指令编号"), { target: { value: "300" } });
    view.rerender(<AsciiCommandLine actions={actions} onAction={() => {}} disabled={false} context="b" />);
    expect(screen.getByLabelText("指令编号")).toHaveValue("");
  });
});

describe("ASCII scene lifecycle", () => {
  it.each(["shrine-ima", "shrine-sando", "shrine-storehouse", "shrine-hondou", "shrine-roka", "shrine-niwa", "shrine-onsen", "tikurin-eientei-gate", "shrine-fairy-hall", "shrine-sunny-room", "shrine-kitchen"])("displays approved artwork immediately for %s", (sceneId) => {
    reduceMotion();
    const request = vi.fn(); vi.stubGlobal("requestAnimationFrame", request);
    render(<AsciiBackdrop sceneId={sceneId} />);
    const backdrop = screen.getByTestId("ascii-backdrop");
    expect(backdrop.dataset.resourceState).toBe("authored-artwork");
    expect(backdrop.querySelector("img")?.getAttribute("src")).toContain(`${sceneId}/background.svg`);
    expect(backdrop.querySelector("pre")).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });
  it("shows no legacy backdrop or decode animation at unfinished locations", () => {
    const request = vi.fn(); vi.stubGlobal("requestAnimationFrame", request);
    render(<AsciiBackdrop sceneId="another-room" />);
    const backdrop = screen.getByTestId("ascii-backdrop");
    expect(backdrop.dataset.resourceState).toBe("empty");
    expect(backdrop.children).toHaveLength(0);
    expect(request).not.toHaveBeenCalled();
  });
  it("keeps the surface empty when approved artwork fails instead of showing a legacy conversion", () => {
    reduceMotion();
    render(<AsciiBackdrop sceneId="shrine-ima" />);
    fireEvent.error(screen.getByTestId("ascii-backdrop").querySelector("img")!);
    expect(screen.getByTestId("ascii-backdrop").children).toHaveLength(0);
    expect(screen.queryByTestId("ascii-scene-motion")).toBeNull();
  });
  it("switches approved artwork with the room and clears it at unfinished locations", () => {
    reduceMotion();
    const view = render(<AsciiBackdrop sceneId="shrine-ima" />);
    view.rerender(<AsciiBackdrop sceneId="shrine-hondou" />);
    expect(screen.getByTestId("ascii-backdrop").querySelector("img")?.getAttribute("src")).toContain("shrine-hondou/background.svg");
    view.rerender(<AsciiBackdrop sceneId="another-room" />);
    expect(screen.getByTestId("ascii-backdrop").children).toHaveLength(0);
  });
});
