// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { netWindow, type NpcNetReplay } from "../../../modernization/runtime/state/bug-catching.js";
import { buildEmptyGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import { BugNet, BugNetReplay } from "./BugNet.js";

afterEach(() => { cleanup(); vi.useRealTimers(); });

it("keeps the player's insect on the actual net cursor until the cast", () => {
  vi.useFakeTimers({ toFake: ["performance", "requestAnimationFrame", "cancelAnimationFrame"] });
  const onCast = vi.fn();
  const { container } = render(<BugNet state={buildEmptyGameState()} onCast={onCast} onBack={vi.fn()} />);
  fireEvent.click(screen.getByText("靠近虫影"));
  const pointer = container.querySelector<HTMLElement>(".bug-net__line i")!;
  expect(pointer.querySelector("svg[data-flying=true]")).toBeTruthy();
  const start = pointer.style.left;
  act(() => vi.advanceTimersByTime(480));
  expect(pointer.style.left).not.toBe(start);
  fireEvent.click(screen.getByText("挥网"));
  expect(parseFloat(pointer.style.left)).toBeCloseTo(netWindow(onCast.mock.calls[0]![0]).cursor);
});

describe("automatic net cast", () => {
  const cast = { spot: 1, elapsedMs: 550 } as const;
  it("plays through the actual timing, reveals the species even when released and finishes once", () => {
    vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
    const replay: NpcNetReplay = { name: "萃香", cast, catch: { bugNum: 1, kept: false } };
    const finish = vi.fn();
    const { container } = render(<BugNetReplay replay={replay} reducedMotion={false} onFinish={finish} />);
    expect(screen.queryByText(/菜粉蝶/)).toBeNull();
    act(() => vi.advanceTimersByTime(650));
    act(() => vi.advanceTimersByTime(250));
    const pointer = () => parseFloat(container.querySelector("i")!.style.left);
    expect(pointer()).toBeGreaterThan(0);
    expect(pointer()).toBeLessThan(netWindow(cast).cursor);
    act(() => vi.advanceTimersByTime(330));
    expect(pointer()).toBeCloseTo(netWindow(cast).cursor);
    expect(screen.getByRole("status").textContent).toMatch(/菜粉蝶.*放生/);
    expect(finish).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(3000));
    expect(finish).toHaveBeenCalledOnce();
  });

  it.each([[0, "挥空"], [550, "逃走"]] as const)("distinguishes mistiming and empty draws at %s ms", (elapsedMs, label) => {
    vi.useFakeTimers();
    const finish = vi.fn();
    const { unmount } = render(<BugNetReplay reducedMotion replay={{ name: "萃香", cast: { ...cast, elapsedMs } }} onFinish={finish} />);
    expect(screen.getByRole("status").textContent).toContain(label);
    fireEvent.click(screen.getByText("继续"));
    unmount();
    act(() => vi.advanceTimersByTime(3000));
    expect(finish).toHaveBeenCalledOnce();
  });
});
