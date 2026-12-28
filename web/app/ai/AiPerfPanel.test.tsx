// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AiPerfPanel } from "./AiPerfPanel.js";
import { beginCommandTiming, resetCommandTimingsForTests } from "./command-perf.js";
import { useAiStore } from "./store.js";
import type { AiDebugEntry } from "./types.js";
import { recordKojoPerformance } from "../../../modernization/runtime/kojo/performance.js";

function seedDebugEntry(feature: AiDebugEntry["feature"], requestId: string, timings: Record<string, number>): void {
  const entry = {
    requestId,
    createdAt: 0,
    feature,
    status: "success",
    timings,
  } as AiDebugEntry;
  useAiStore.setState((state) => ({ debugEntries: [entry, ...state.debugEntries] }));
}

describe("AiPerfPanel", () => {
  beforeEach(() => {
    resetCommandTimingsForTests();
    useAiStore.setState({ debugEntries: [] });
  });
  afterEach(cleanup);

  it("shows runtime subcosts and the local/worker timing sections", () => {
    const timing = beginCommandTiming(300, 1);
    timing.markRuntimeStarted();
    recordKojoPerformance("clone", 5);
    recordKojoPerformance("resolve", 10);
    timing.markRuntimeFinished();
    timing.markSettled();
    timing.finish("authored");
    render(<AiPerfPanel />);
    expect(screen.getByTestId("runtime-command-timings").textContent).toContain("状态复制 5ms");
    expect(screen.getByTestId("local-command-timings")).toBeTruthy();
    expect(screen.getByTestId("kojo-worker-timings")).toBeTruthy();
  });

  it("shows empty hints before any command or request", () => {
    render(<AiPerfPanel />);
    expect(screen.getByTestId("ai-perf-panel")).toBeTruthy();
    expect(screen.getByText("暂无命令记录。")).toBeTruthy();
    expect(screen.getByText("暂无 AI 请求记录。")).toBeTruthy();
  });

  it("shows each command as its own record and renders the selected record's donut", () => {
    const first = beginCommandTiming(302, 14);
    first.markSettled();
    first.markPrepared();
    first.finish("ai", {
      preparationMs: 2, stateContextMs: 1, firstTokenMs: 7600, providerMs: 7657, parseMs: 1, providerCalls: 1,
    });
    const second = beginCommandTiming(301);
    second.markSettled();
    second.finish("authored");

    render(<AiPerfPanel />);
    // Newest record is selected by default (the authored one).
    const donut = screen.getByTestId("ai-perf-command-donut");
    expect(within(donut).getByText("结算与公共地文（出现）")).toBeTruthy();
    // Selecting the older AI record switches the donut to its segments.
    fireEvent.click(within(screen.getByTestId("ai-perf-command-list")).getByText("身体接触 → #14"));
    const switched = screen.getByTestId("ai-perf-command-donut");
    expect(within(switched).getByText("网络等待（首 token 前）")).toBeTruthy();
    expect(within(switched).getByText("7600ms")).toBeTruthy();
  });

  it("renders per-request selection for each AI layer group", () => {
    seedDebugEntry("command-kojo", "req-1", { preparationMs: 0, stateContextMs: 0.5, firstTokenMs: 7600, providerMs: 7657, parseMs: 0.6, providerCalls: 1 });
    seedDebugEntry("narrative-director", "req-2", { preparationMs: 0, stateContextMs: 0, firstTokenMs: 900, providerMs: 1200, parseMs: 2, providerCalls: 1 });

    render(<AiPerfPanel />);
    expect(screen.getByTestId("ai-perf-route-l1").textContent).toContain("L1 口上 · 1 次");
    expect(screen.getByTestId("ai-perf-route-l3")).toBeTruthy();
    expect(screen.queryByTestId("ai-perf-route-l2")).toBeNull();
    // Default selection = first entry of the first group (L1).
    const donut = screen.getByTestId("ai-perf-request-donut");
    expect(within(donut).getByText("7600ms")).toBeTruthy();
    fireEvent.click(within(screen.getByTestId("ai-perf-route-l3")).getByText("首 token 900ms"));
    expect(within(screen.getByTestId("ai-perf-request-donut")).getByText("900ms")).toBeTruthy();
  });
});
