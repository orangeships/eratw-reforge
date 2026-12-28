// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ExComPanel, { CalendarDetails } from "./ExComPanel.js";
import { buildInitialState } from "../state/game-state-store.js";
import { buildSeededGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../modernization/runtime/state/game-state.js";

afterEach(cleanup);

it("shows life clues and the recent outcome in the calendar without changing the save", () => {
  const state = buildInitialState(1);
  state.lifeHistory = [{ day: 3, outcome: "tea", partner: 1 }];
  const before = JSON.stringify(state);
  render(<CalendarDetails state={state} />);
  fireEvent.click(screen.getByText(/乡间见闻/));
  const panel = screen.getByTestId("calendar-life");
  expect(panel.hasAttribute("open")).toBe(true);
  expect(panel.textContent).toContain("喝茶");
  expect(panel.textContent).toContain("针雨");
  expect(JSON.stringify(state)).toBe(before);
});

it("opens L3 diagnostics from EXCOM and closes without changing saved state", () => {
  const state = buildInitialState(1);
  const before = JSON.stringify(state);
  const close = vi.fn();
  render(<ExComPanel state={state} tool="l3-status" onClose={close} />);
  expect(screen.getByRole("dialog", { name: "故事手记" })).toBeTruthy();
  expect(screen.getByTestId("l3-status-panel")).toBeTruthy();
  fireEvent.click(screen.getByTestId("excom-panel-close"));
  expect(close).toHaveBeenCalledOnce();
  expect(JSON.stringify(state)).toBe(before);
});

describe("所在地察觉", () => {
  it("hands a clicked character to the route tracker", () => {
    const state = buildInitialState(1);
    const onTrackChara = vi.fn();
    render(
      <ExComPanel
        state={state}
        tool="whereabouts"
        onClose={() => {}}
        onTrackChara={onTrackChara}
      />,
    );

    const row = screen.getAllByTestId("whereabouts-track")[0]!;
    const face = row.querySelector(".whereabouts__face")!;
    expect(face).toBe(row.firstElementChild);
    expect(face.firstElementChild).toBeTruthy();
    fireEvent.click(face);
    expect(onTrackChara).toHaveBeenCalledWith(Number(row.getAttribute("data-chara")));
  });
});

describe("CalendarDetails", () => {
  it("uses the wide calendar modal layout when opened through Ex_COM", () => {
    render(<ExComPanel state={buildSeededGameState()} tool="calendar" onClose={() => {}} />);
    expect(screen.getByTestId("excom-panel").className).toContain("excom-panel--calendar");
    expect(screen.getByTestId("excom-calendar-upcoming").textContent).not.toContain("#103");
  });

  it("uses the compact two-column era calendar and renders unified event details", () => {
    const state = buildSeededGameState();
    state.time = { tickValue: 24 * 1440 + 480, dayIndex: 24, hourOfDay: 8, season: 4, date: 25 };
    state.charas[1] = {
      charaNum: 1,
      callName: "灵梦",
      location: "博丽神社",
      state: emptyCharaSlotState(),
    };
    state.worldEvents = [{
      kind: "date-plan",
      id: "date-ui",
      partner: 1,
      seed: 1,
      phase: "scheduled",
      createdAtTick: state.time.tickValue,
      scheduledStartTick: 24 * 1440 + 600,
      location: "人间之里",
    }];
    const onCancel = vi.fn();

    render(<CalendarDetails state={state} onCancelAppointment={onCancel} />);

    expect(screen.getByRole("columnheader", { name: "日期" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: /活动安排.*参与角色/ })).toBeTruthy();
    expect(screen.getByTestId("excom-calendar-upcoming").textContent).toContain("聖誕節");
    expect(screen.getByTestId("excom-calendar-upcoming").textContent).toContain("灵梦");
    fireEvent.click(screen.getByTestId("cancel-date-date-ui"));
    expect(onCancel).toHaveBeenCalledWith("date-ui");
  });

  it("keeps the original seven-row table and surfaces a banquet announced beyond it", () => {
    const state = buildSeededGameState();
    state.time = { tickValue: 326 * 1440 + 540, dayIndex: 326, hourOfDay: 9, season: 3, date: 17 };
    state.worldEvents = [{
      kind: "banquet", id: "banquet-336-4", templateId: 4, seed: 1,
      venue: "人間之里:中央広場", scheduledStartTick: 336 * 1440 + 540,
      forcedEndTick: 336 * 1440 + 900, phase: "scheduled", participants: [], hosts: [], guests: [], excluded: [],
      workRemaining: {}, cleanupRemaining: {}, initialScale: 2000, finalScale: 2000,
    }];
    render(<CalendarDetails state={state} />);
    expect(screen.getByText("未来七日")).toBeTruthy();
    expect(screen.getByTestId("excom-calendar-upcoming").querySelectorAll("tbody tr")).toHaveLength(7);
    expect(screen.getByTestId("excom-calendar-distant-banquet").textContent).toContain("中央広場");
    expect(screen.getByTestId("excom-calendar-distant-banquet").textContent).toContain("09:00");
  });
});
