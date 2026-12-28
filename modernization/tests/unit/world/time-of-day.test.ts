/**
 * Phase 8 (Slice 5) — time-of-day band + ambient narration tests.
 *
 * Pins:
 *   - timeZoneOf buckets minute-of-day into the 7 upstream TIME:2 bands
 *     (日時天候管理.ERB:115-137), including the wrap-around 深夜 band.
 *   - crossedTimeZone fires only on a band change.
 *   - runSchedulerTick emits exactly one ambient NARRATION when the band
 *     crosses, with the destination-band text.
 */

import { describe, it, expect } from "vitest";
import {
  timeZoneOf,
  crossedTimeZone,
  TIME_ZONE_NARRATION,
  type TimeZone,
} from "../../../runtime/world/time-of-day.js";
import { runSchedulerTick } from "../../../runtime/world/scheduler.js";
import { MS_PER_TICK } from "../../../runtime/world/clock.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";

const NOW = () => 0;

function makeState(tickValue: number): GameState {
  return {
    time: { tickValue, dayIndex: Math.floor(tickValue / 1440), hourOfDay: 0 },
    master: { charaNum: 0, location: "神社", state: emptyCharaSlotState() },
    charas: {}, // no scheduled charas → isolate the time-of-day narration
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

describe("timeZoneOf — 7-band TIME:2 table", () => {
  const cases: ReadonlyArray<[number, TimeZone, string]> = [
    [240, 1, "早朝 start"],
    [359, 1, "早朝 end"],
    [360, 2, "正午前 start"],
    [719, 2, "正午前 end"],
    [720, 3, "昼 start"],
    [899, 3, "昼 end"],
    [900, 4, "昼下がり start"],
    [1079, 4, "昼下がり end"],
    [1080, 5, "夕 start"],
    [1199, 5, "夕 end"],
    [1200, 6, "夜 start"],
    [1379, 6, "夜 end"],
    [1380, 7, "深夜 (late)"],
    [0, 7, "深夜 (midnight)"],
    [239, 7, "深夜 (pre-dawn end)"],
  ];
  for (const [min, zone, label] of cases) {
    it(`${label}: min ${min} → band ${zone}`, () => {
      expect(timeZoneOf(min)).toBe(zone);
    });
  }

  it("wraps across days (tickValue mod 1440)", () => {
    expect(timeZoneOf(1440 + 720)).toBe(3); // day 2, 昼
    expect(timeZoneOf(1440 * 3 + 100)).toBe(7); // 深夜
  });

  it("normalizes negative tickValue defensively", () => {
    expect(timeZoneOf(-1)).toBe(7); // -1 → 1439 → 深夜
  });
});

describe("crossedTimeZone", () => {
  it("returns null within the same band", () => {
    expect(crossedTimeZone(360, 400)).toBeNull(); // both 正午前
  });

  it("returns the destination band on a crossing", () => {
    expect(crossedTimeZone(710, 730)).toBe(3); // 正午前 → 昼
    expect(crossedTimeZone(1070, 1090)).toBe(5); // 昼下がり → 夕
  });

  it("detects the midnight wrap into 深夜", () => {
    expect(crossedTimeZone(1370, 1390)).toBe(7); // 夜 → 深夜
  });
});

describe("runSchedulerTick — ambient time-of-day NARRATION", () => {
  it("emits one band NARRATION on a crossing (no scheduled charas)", () => {
    const s = makeState(710); // 正午前
    // Advance 20 in-game minutes (710 → 730) crossing into 昼 (band 3).
    const out = runSchedulerTick(s, MS_PER_TICK * 20, NOW);
    const narrs = out.events.filter((e) => e.kind === "NARRATION");
    expect(narrs).toHaveLength(1);
    expect((narrs[0] as { text: string }).text).toBe(TIME_ZONE_NARRATION[3]);
    expect(narrs[0]).toMatchObject({ presentation: "ambient" });
  });

  it("emits NO band NARRATION when staying within a band", () => {
    const s = makeState(360); // 正午前
    const out = runSchedulerTick(s, MS_PER_TICK * 20, NOW); // 360 → 380, still 正午前
    const narrs = out.events.filter((e) => e.kind === "NARRATION");
    expect(narrs).toHaveLength(0);
  });

  it("still advances the clock + emits TIME_TICK on a crossing", () => {
    const s = makeState(1070);
    const out = runSchedulerTick(s, MS_PER_TICK * 20, NOW); // → 1090, 夕
    expect(out.state.time.tickValue).toBe(1090);
    expect(out.events.some((e) => e.kind === "TIME_TICK")).toBe(true);
  });
});
