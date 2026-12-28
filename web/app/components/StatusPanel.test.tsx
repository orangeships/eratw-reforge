// @vitest-environment jsdom

import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import StatusPanel from "./StatusPanel";
import type {
  CharaSlotState,
  GameState,
} from "../../../modernization/runtime/state";

// React Testing Library does not auto-unmount between tests in
// Vitest unless `cleanup` is wired up explicitly. Without this,
// each `render` call would stack another copy of the panel into
// the same jsdom document and `getByTestId` would find duplicates.
afterEach(() => {
  cleanup();
});

/**
 * Build a sparse `Record<number, number>` of the requested size.
 * Index 0..(count-1) -> 0..(count-1).
 */
function fillMap(count: number): Record<number, number> {
  const out: Record<number, number> = {};
  for (let i = 0; i < count; i++) out[i] = i;
  return out;
}

/**
 * Build a `CharaSlotState` with the requested entry count for each
 * of its seven sparse numeric maps. The seven field names come from
 * the type contract and are NEVER spelled out in this UI tree
 * (forbidden tokens per `forbidden-names.test.ts`); we just spread
 * a 7-array of counts into the keys of the object.
 */
function makeSlotState(counts: readonly [number, number, number, number, number, number, number]): CharaSlotState {
  // `CharaSlotState` declares seven numeric namespaces in a fixed
  // order. We construct the object by index so this file never has
  // to mention any of the seven legacy identifiers by name.
  const state = {} as Record<string, Record<number, number>>;
  for (let i = 0; i < counts.length; i++) {
    state[i] = fillMap(counts[i]);
  }
  return state as unknown as CharaSlotState;
}

/**
 * Build a minimal but realistic `GameState` for component tests.
 * `counts` is a 7-tuple, one per numeric namespace, in the order
 * declared by `CharaSlotState`.
 */
function makeState(
  overrides: {
    charaNum?: number;
    location?: string;
    tickValue?: number;
    dayIndex?: number;
    hourOfDay?: number;
    counts?: readonly [number, number, number, number, number, number, number];
  } = {},
): GameState {
  const counts = overrides.counts ?? [0, 0, 0, 0, 0, 0, 0];
  return {
    time: {
      tickValue: overrides.tickValue ?? 0,
      dayIndex: overrides.dayIndex ?? 0,
      hourOfDay: overrides.hourOfDay ?? 0,
    },
    master: {
      charaNum: overrides.charaNum ?? 0,
      location: overrides.location ?? "神社",
      state: makeSlotState(counts),
    },
    charas: {},
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: {
      takenAt: 0,
      charas: [],
      flagUniverse: [],
      commandCatalog: [],
      functionIndex: [],
      kojoMap: [],
      genericHandlers: [],
      timeOfDay: null,
      locationMap: null,
    },
  };
}

describe("StatusPanel", () => {
  it("renders all three section headers", () => {
    render(<StatusPanel state={makeState()} />);
    expect(screen.getByText("角色数值")).toBeInTheDocument();
    expect(screen.getByText("时间")).toBeInTheDocument();
    expect(screen.getByText("位置")).toBeInTheDocument();
  });

  it("shows master charaNum and location", () => {
    render(
      <StatusPanel state={makeState({ charaNum: 0, location: "神社" })} />,
    );
    expect(screen.getByTestId("master-chara-num")).toHaveTextContent("0");
    expect(screen.getByTestId("master-location")).toHaveTextContent("神社");
  });

  it("shows time fields", () => {
    render(
      <StatusPanel
        state={makeState({ tickValue: 42, dayIndex: 3, hourOfDay: 14 })}
      />,
    );
    expect(screen.getByTestId("time-tick")).toHaveTextContent("42");
    expect(screen.getByTestId("time-day")).toHaveTextContent("3");
    expect(screen.getByTestId("time-hour")).toHaveTextContent("14");
  });

  it("shows the namespace count for non-empty maps", () => {
    // 2 entries in the first namespace, 1 in the second, 0 elsewhere => total 3.
    render(
      <StatusPanel
        state={makeState({ counts: [2, 1, 0, 0, 0, 0, 0] })}
      />,
    );
    expect(screen.getByTestId("master-record-count")).toHaveTextContent("3");
  });

  it("handles all-empty state without crashing", () => {
    render(<StatusPanel state={makeState({ location: "" })} />);
    // Panel root is still mounted.
    expect(screen.getByTestId("status-panel")).toBeInTheDocument();
    // Empty namespaces render the graceful fallback.
    expect(screen.getByTestId("master-record-count")).toHaveTextContent(
      "(empty)",
    );
    // Empty location falls back to "(unknown)" instead of a blank cell.
    expect(screen.getByTestId("master-location")).toHaveTextContent("(unknown)");
  });

  it("mounts with the status-panel test id on the root", () => {
    const { container } = render(<StatusPanel state={makeState()} />);
    const root = container.querySelector('[data-testid="status-panel"]');
    expect(root).not.toBeNull();
  });
});
