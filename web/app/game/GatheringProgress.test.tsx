import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, act, cleanup } from "@testing-library/react";
import GatheringProgress, { FRAME_COUNT, FRAME_MS } from "./GatheringProgress.js";

/**
 * The 采集中 overlay reproduces `COMF445.ERB:81-84` — `REPEAT 5` frames, one
 * dot appended per pass via `%"." * COUNT%`, on a single REUSELASTLINE row.
 * These tests pin the frame count, the dot progression, and that the command
 * is only issued after the last frame (the resolver is synchronous, so an
 * early `onDone` would settle the draw before the animation is seen).
 */
describe("game/GatheringProgress (COMF445 采集中 pre-phase)", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const text = (): string => screen.getByTestId("gathering-progress-text").textContent ?? "";

  it("starts on the first dot frame", () => {
    vi.useFakeTimers();
    render(<GatheringProgress onDone={() => {}} />);
    expect(text()).toBe("采集中.");
  });

  it("appends one dot per frame up to FRAME_COUNT, then stops growing", () => {
    vi.useFakeTimers();
    render(<GatheringProgress onDone={() => {}} />);
    const seen = [text()];
    for (let i = 1; i < FRAME_COUNT; i++) {
      act(() => void vi.advanceTimersByTime(FRAME_MS));
      seen.push(text());
    }
    expect(seen).toEqual(["采集中.", "采集中..", "采集中...", "采集中....", "采集中....."]);
  });

  it("calls onDone exactly once, only after the final frame's dwell", () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<GatheringProgress onDone={onDone} />);
    // Each frame's timer is only scheduled once React has re-rendered the
    // previous one, so the frames must be stepped individually — a single
    // bulk advance would not chain them.
    for (let i = 1; i < FRAME_COUNT; i++) {
      act(() => void vi.advanceTimersByTime(FRAME_MS));
      expect(onDone, `frame ${i + 1} of ${FRAME_COUNT}`).not.toHaveBeenCalled();
    }
    // The final frame's own dwell then completes the sequence.
    act(() => void vi.advanceTimersByTime(FRAME_MS));
    expect(onDone).toHaveBeenCalledTimes(1);
    // No further firing once settled.
    act(() => void vi.advanceTimersByTime(FRAME_MS * 10));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("prefixes 和<名字>一起 for a companion gather (ERB `CHARA ?` arm)", () => {
    vi.useFakeTimers();
    render(<GatheringProgress companionName="灵梦" onDone={() => {}} />);
    expect(text()).toBe("和灵梦一起采集中.");
  });

  it("omits the companion prefix for a solo gather", () => {
    vi.useFakeTimers();
    render(<GatheringProgress onDone={() => {}} />);
    expect(text()).not.toContain("一起");
  });

  it("exposes a polite live region so the phase is announced, not silent", () => {
    vi.useFakeTimers();
    render(<GatheringProgress onDone={() => {}} />);
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
  });
});
