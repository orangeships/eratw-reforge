// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { BANQUET_TEMPLATES, buildBanquetProgram } from "../../../modernization/runtime/world/banquet.js";
import { banquetView } from "../../../modernization/runtime/world/banquet-view.js";
import { buildSeededGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import { BanquetPanel } from "./BanquetScene.js";

afterEach(cleanup);

it("marks the year-end banquet's overnight close in the invitation, programme and next cue", () => {
  const state = buildSeededGameState();
  const template = BANQUET_TEMPLATES.find(t => t.id === 2)!;
  if (typeof template.scale !== "number") throw new Error("expected the fixed year-end banquet scale");
  const program = buildBanquetProgram(template, [], [], [], template.scale);
  const start = template.startHour * 60;
  state.worldEvents = [{ kind: "banquet", id: "year-end", templateId: template.id, seed: 1, venue: template.venue,
    scheduledStartTick: start, forcedEndTick: start + program.activeDurationMinutes + 60, phase: "scheduled",
    participants: [], hosts: [], guests: [], excluded: [], workRemaining: {}, cleanupRemaining: {},
    initialScale: template.scale, finalScale: template.scale, program }];
  const { rerender } = render(<BanquetPanel view={banquetView(state)!} available={[]} />);
  fireEvent.click(screen.getByText("查看请帖"));
  expect(screen.getByText(/预计散席/)).toHaveTextContent("次日 01:00");
  const schedule = within(screen.getByRole("list", { name: "宴会日程" }));
  expect(schedule.getByText("14:45")).toBeVisible();
  expect(schedule.getByText("次日 01:00")).toBeVisible();
  const event = state.worldEvents[0]!;
  if (event.kind !== "banquet") throw new Error("missing event");
  event.phase = "active";
  state.master.location = event.venue;
  state.time.tickValue = 23 * 60 + 30;
  program.cursor = program.beats.length - 1;
  rerender(<BanquetPanel view={banquetView(state)!} available={[]} />);
  expect(screen.getByText(/接下来/)).toHaveTextContent("次日 01:00");
});
