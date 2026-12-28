import { describe, expect, it } from "vitest";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { compileWeatherIncidentOptions, scheduleWeatherIncident } from "../../../runtime/weather/narrative-incident.js";
import { runWeatherSystemTick } from "../../../runtime/weather/weather-system.js";

describe("runtime-owned narrative weather incidents", () => {
  it("applies an opaque accepted option to real weather and expires it through the weather scheduler", () => {
    const state = buildSeededGameState();
    const option = compileWeatherIncidentOptions(state).find((entry) => entry.id.includes(":storm:"))!;
    const accepted = scheduleWeatherIncident(state, option, "story:test");
    expect(accepted.accepted).toBe(true);
    expect(state.scheduledWeatherIncidents?.[0]).toMatchObject({ status: "active", sourceEventId: "story:test" });
    expect(state.weather?.gensokyoWeatherSystem).toEqual(Array.from({ length: 10 }, () => option.weatherId));

    state.time.tickValue = option.endTick;
    state.time.hourOfDay = Math.floor((option.endTick % 1440) / 60);
    const events = runWeatherSystemTick(state, () => 123, state.time.hourOfDay);
    expect(state.scheduledWeatherIncidents?.[0]?.status).toBe("completed");
    expect(events.some((event) => event.kind === "NARRATION")).toBe(true);
  });
});
