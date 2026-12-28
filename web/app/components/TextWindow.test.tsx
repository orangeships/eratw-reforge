// @vitest-environment jsdom

/**
 * Phase 4C — TextWindow test suite.
 *
 * Tests are pinned to the spec in `phase-4-plan.md` and the component's
 * own docstring. They cover the empty-state contract, every
 * ObservationEvent kind's line format, the truncation tail behavior,
 * and the no-reverse ordering rule.
 *
 * No IPC, no store. Events are constructed inline using the same shape
 * the applyIntent stub produces — that's why this file lives at the
 * jsdom layer with React Testing Library rather than as a pure unit
 * test on `formatEvent`.
 */

import { describe, it, expect, afterEach } from "vitest";
import { render, screen, within, cleanup } from "@testing-library/react";
import TextWindow, { formatEvent } from "./TextWindow.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";

// Phase 4C convention: @testing-library/react no longer auto-cleans
// up rendered DOM in Vitest unless `cleanup` is wired up explicitly.
// Without this, query helpers across tests see stale trees from
// previous renders and fail with "found multiple elements".
afterEach(() => {
  cleanup();
});

describe("TextWindow", () => {
  it("renders \"暂无事件\" for empty input", () => {
    render(<TextWindow events={[]} />);

    const root = screen.getByTestId("text-window");
    expect(root).toBeInTheDocument();

    // No event lines in the empty case.
    expect(screen.queryAllByTestId("event-line")).toEqual([]);

    // Empty-state line is present.
    expect(screen.getByTestId("text-window-empty")).toHaveTextContent("暂无事件");
  });

  it("renders STATUS_MESSAGE in \"[<source>] <text>\" format", () => {
    const events: ObservationEvent[] = [
      {
        kind: "STATUS_MESSAGE",
        timestamp: 1_700_000_000_000,
        source: "apply_intent",
        text: "no-op acknowledged",
      },
    ];

    render(<TextWindow events={events} />);

    const line = screen.getByTestId("event-line");
    expect(line).toHaveTextContent("[apply_intent] no-op acknowledged");
    expect(line.className).toContain("text-window__line--STATUS_MESSAGE");
  });

  it("renders COMMAND_ISSUED with actor + commandNo", () => {
    const events: ObservationEvent[] = [
      {
        kind: "COMMAND_ISSUED",
        timestamp: 1_700_000_000_000,
        actor: 0, // master
        commandNo: 300,
      },
    ];

    render(<TextWindow events={events} />);

    const line = screen.getByTestId("event-line");
    expect(line).toHaveTextContent("[command] actor=0 commandNo=300");
    expect(line.className).toContain("text-window__line--COMMAND_ISSUED");
  });

  it("renders DIALOGUE_DUE with chara + category + subId", () => {
    const events: ObservationEvent[] = [
      {
        kind: "DIALOGUE_DUE",
        timestamp: 1_700_000_000_000,
        charaNum: 7,
        eventCategory: "COMMAND",
        eventSubId: 300,
      },
    ];

    render(<TextWindow events={events} />);

    const line = screen.getByTestId("event-line");
    expect(line).toHaveTextContent("[dialogue] chara=7 category=COMMAND subId=300");
    expect(line.className).toContain("text-window__line--DIALOGUE_DUE");
  });

  it("truncates to maxEvents (keeps tail, drops older entries)", () => {
    // Build 5 events; max=2 should keep the last two.
    const events: ObservationEvent[] = [
      { kind: "TIME_TICK", timestamp: 1, tickValue: 1 },
      { kind: "TIME_TICK", timestamp: 2, tickValue: 2 },
      { kind: "TIME_TICK", timestamp: 3, tickValue: 3 },
      { kind: "TIME_TICK", timestamp: 4, tickValue: 4 },
      { kind: "TIME_TICK", timestamp: 5, tickValue: 5 },
    ];

    render(<TextWindow events={events} maxEvents={2} />);

    const lines = screen.getAllByTestId("event-line");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toHaveTextContent("[time] tick=4");
    expect(lines[1]).toHaveTextContent("[time] tick=5");
  });

  it("uses the default cap of 50 when maxEvents is omitted", () => {
    // 5 events is under the default cap; nothing should be dropped.
    const events: ObservationEvent[] = [
      { kind: "TIME_TICK", timestamp: 1, tickValue: 1 },
      { kind: "TIME_TICK", timestamp: 2, tickValue: 2 },
      { kind: "TIME_TICK", timestamp: 3, tickValue: 3 },
      { kind: "TIME_TICK", timestamp: 4, tickValue: 4 },
      { kind: "TIME_TICK", timestamp: 5, tickValue: 5 },
    ];

    render(<TextWindow events={events} />);

    expect(screen.getAllByTestId("event-line")).toHaveLength(5);
  });

  it("renders newest events last (no reverse)", () => {
    // Caller controls order. We assert that whatever index `i` came
    // in with is preserved at render index `i` — no auto-sort.
    const events: ObservationEvent[] = [
      {
        kind: "FLAG_CHANGED",
        timestamp: 10,
        flagId: 1,
        newValue: 100,
      },
      {
        kind: "STATE_DELTA",
        timestamp: 20,
        subject: 5,
        // Field namespaces are real per schemas/types.ts; the literals
        // appear in the runtime schema definition (modernization/
        // schemas/types.ts) — not here. We exercise the formatter
        // with empty fields in this test instead.
        fields: [],
      },
      {
        kind: "STATUS_MESSAGE",
        timestamp: 30,
        source: "system",
        text: "ready",
      },
    ];

    render(<TextWindow events={events} />);

    const lines = screen.getAllByTestId("event-line");
    expect(lines).toHaveLength(3);
    // Top-to-bottom order preserved — no reverse, no sort.
    expect(lines[0]).toHaveTextContent("[flag] id=1 value=100");
    expect(lines[1]).toHaveTextContent("[state] subject=5 fields=0");
    expect(lines[2]).toHaveTextContent("[system] ready");

    // And the per-line kind class is set so a CSS hook can color them.
    const root = screen.getByTestId("text-window");
    expect(within(root).getAllByTestId("event-line")[0].className).toContain(
      "text-window__line--FLAG_CHANGED",
    );
    expect(within(root).getAllByTestId("event-line")[1].className).toContain(
      "text-window__line--STATE_DELTA",
    );
    expect(within(root).getAllByTestId("event-line")[2].className).toContain(
      "text-window__line--STATUS_MESSAGE",
    );
  });

  it("formatEvent covers every ObservationEvent kind (pure formatter pin)", () => {
    // Pin the format strings. If anyone changes them, the snapshotted
    // strings here break — which is the point: format strings are part
    // of the public contract Phase 4D wires against.
    const samples: ObservationEvent[] = [
      { kind: "STATUS_MESSAGE", timestamp: 0, source: "validator", text: "x" },
      { kind: "COMMAND_ISSUED", timestamp: 0, actor: 1, commandNo: 2 },
      {
        kind: "STATE_DELTA",
        timestamp: 0,
        subject: 3,
        // Empty fields array — the field list is irrelevant to the
        // rendered line format; formatEvent only emits fields.length.
        fields: [],
      },
      { kind: "TIME_TICK", timestamp: 0, tickValue: 6 },
      { kind: "FLAG_CHANGED", timestamp: 0, flagId: 7, newValue: 8 },
      {
        kind: "DIALOGUE_DUE",
        timestamp: 0,
        charaNum: 9,
        eventCategory: "EVENT",
        eventSubId: 10,
      },
      { kind: "NARRATION", timestamp: 0, text: "晨雾未散。" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "何の用だ" },
    ];
    expect(formatEvent(samples[0])).toBe("[validator] x");
    expect(formatEvent(samples[1])).toBe("[command] actor=1 commandNo=2");
    expect(formatEvent(samples[2])).toBe("[state] subject=3 fields=0");
    expect(formatEvent(samples[3])).toBe("[time] tick=6");
    expect(formatEvent(samples[4])).toBe("[flag] id=7 value=8");
    expect(formatEvent(samples[5])).toBe("[dialogue] chara=9 category=EVENT subId=10");
    expect(formatEvent(samples[6])).toBe("晨雾未散。");
    expect(formatEvent(samples[7])).toBe("「何の用だ」");
  });

  it("formatEvent keeps ERB PRINTFORMD* kojo prose plain and does not double-wrap quoted text", () => {
    expect(
      formatEvent({
        kind: "DIALOGUE_LINE",
        timestamp: 0,
        charaNum: 1,
        form: "PRINTFORMDW",
        text: "灵梦露出了有点困惑的表情。",
      }),
    ).toBe("灵梦露出了有点困惑的表情。");

    expect(
      formatEvent({
        kind: "DIALOGUE_LINE",
        timestamp: 0,
        charaNum: 63,
        form: "PRINTDW",
        text: "影狼警惕地退后了一步。",
      }),
    ).toBe("影狼警惕地退后了一步。");

    expect(
      formatEvent({
        kind: "DIALOGUE_LINE",
        timestamp: 0,
        charaNum: 1,
        form: "PRINTFORMW",
        text: "「何の用だ」",
      }),
    ).toBe("「何の用だ」");
  });

  it("renders STATE_DELTA with real per-field deltas (Parity QA F-1c)", () => {
    // eraTW prints a command's state change as `気力-100 体力-50`; the modern
    // runtime logs a STATE_DELTA with per-field {namespace,id,delta}. The
    // formatter surfaces those deltas (via namespace-free describeStateDelta)
    // instead of just a field count. Zero deltas are dropped (eraTW doesn't
    // print no-op changes); unknown ids degrade to `NS[id]`.
    const event: ObservationEvent = {
      kind: "STATE_DELTA",
      timestamp: 0,
      subject: 5,
      fields: [
        { namespace: "BASE", id: 1, delta: -100 }, // 気力
        { namespace: "BASE", id: 0, delta: -50 }, // 体力
        { namespace: "BASE", id: 2, delta: 0 }, // 射精 — dropped (zero)
        { namespace: "PALAM", id: 10, delta: 852 }, // 恭顺
        { namespace: "CFLAG", id: 2, delta: 5 }, // 好感度
      ],
    };
    expect(formatEvent(event)).toBe(
      "[state] 気力-100 体力-50 恭顺+852 好感度+5 (subject=5)",
    );
  });

  it("renders STATE_DELTA unknown-namespace ids as NS[id] (no silent drop)", () => {
    const event: ObservationEvent = {
      kind: "STATE_DELTA",
      timestamp: 0,
      subject: 1,
      fields: [
        { namespace: "TALENT", id: 57, delta: 1 }, // not in name maps
        { namespace: "EXP", id: 0, delta: 2 }, // not in name maps
      ],
    };
    expect(formatEvent(event)).toBe("[state] TALENT[57]+1 EXP[0]+2 (subject=1)");
  });
});
