/**
 * Phase 7.1b — calendar / season / festival, pinned to eraTW
 * `日時天候管理.ERB` + `祭日イベント.ERB::FESTIVAL` + `NEWGAME.ERB:16-17`.
 */

import { describe, it, expect } from "vitest";
import {
  SEASON_SPRING,
  SEASON_SUMMER,
  SEASON_AUTUMN,
  SEASON_WINTER,
  DAYS_PER_SEASON,
  seasonOf,
  dateOf,
  advanceCalendarDay,
  monthName,
  seasonName,
  festivalOf,
  festivalNow,
  weekdayName,
  weekdayLabelZh,
  isWeekday,
  isWeekend,
} from "../../../runtime/world/calendar.js";
import type { TimeSlot } from "../../../runtime/state/index.js";

function t(season: number | undefined, date: number | undefined, dayIndex = 0): TimeSlot {
  return { tickValue: 480, dayIndex, hourOfDay: 8, season, date };
}

describe("seasonOf / dateOf defaults (NEWGAME seed)", () => {
  it("unset → spring, date 1", () => {
    expect(seasonOf(t(undefined, undefined))).toBe(SEASON_SPRING);
    expect(dateOf(t(undefined, undefined))).toBe(1);
  });
});

describe("advanceCalendarDay (日時天候管理.ERB @CHANGE_MONTH)", () => {
  it("increments date within a season", () => {
    const time = t(SEASON_SPRING, 1);
    advanceCalendarDay(time);
    expect(time.date).toBe(2);
    expect(time.season).toBe(SEASON_SPRING);
  });

  it("wraps date 31 → 1 and bumps season (spring → summer)", () => {
    const time = t(SEASON_SPRING, DAYS_PER_SEASON); // 31
    advanceCalendarDay(time);
    expect(time.date).toBe(1);
    expect(time.season).toBe(SEASON_SUMMER);
  });

  it("wraps season winter → spring (year cycle)", () => {
    const time = t(SEASON_WINTER, DAYS_PER_SEASON); // winter 31 = 大晦日
    advanceCalendarDay(time);
    expect(time.date).toBe(1);
    expect(time.season).toBe(SEASON_SPRING);
  });

  it("full year: 4 seasons × 31 days = 124 advances return to start", () => {
    const time = t(SEASON_SPRING, 1);
    for (let i = 0; i < 4 * DAYS_PER_SEASON; i++) advanceCalendarDay(time);
    expect(time.season).toBe(SEASON_SPRING);
    expect(time.date).toBe(1);
  });

  it("initializes undefined fields from the NEWGAME seed", () => {
    const time = t(undefined, undefined);
    advanceCalendarDay(time);
    expect(time.season).toBe(SEASON_SPRING);
    expect(time.date).toBe(2);
  });
});

describe("festivalOf (祭日イベント.ERB @FESTIVAL)", () => {
  it("contains all 21 upstream festival dates", () => {
    const festivals = [
      [SEASON_SPRING, 1, "元旦"], [SEASON_SPRING, 3, "女兒節"], [SEASON_SPRING, 11, "母親節"],
      [SEASON_SPRING, 13, "白色情人節前日"], [SEASON_SPRING, 14, "白色情人節"], [SEASON_SPRING, 25, "例大祭"],
      [SEASON_SPRING, 28, "兔子之日"], [SEASON_SUMMER, 7, "七夕"], [SEASON_SUMMER, 14, "盂蘭盆節"],
      [SEASON_SUMMER, 28, "兔子之日"], [SEASON_AUTUMN, 1, "風神「二百十日」"], [SEASON_AUTUMN, 15, "十五夜"],
      [SEASON_AUTUMN, 27, "収穫祭"], [SEASON_AUTUMN, 28, "兔子之日"], [SEASON_AUTUMN, 30, "萬聖節"],
      [SEASON_WINTER, 3, "節分"], [SEASON_WINTER, 14, "情人節"], [SEASON_WINTER, 24, "平安夜"],
      [SEASON_WINTER, 25, "聖誕節"], [SEASON_WINTER, 28, "兔子之日"], [SEASON_WINTER, 31, "大晦日"],
    ] as const;

    expect(festivals).toHaveLength(21);
    for (const [season, date, name] of festivals) {
      expect(festivalOf(season, date)).toBe(name);
    }
  });

  it("spring 1 = 元旦, spring 14 = 白色情人節", () => {
    expect(festivalOf(SEASON_SPRING, 1)).toBe("元旦");
    expect(festivalOf(SEASON_SPRING, 14)).toBe("白色情人節");
    expect(festivalOf(SEASON_SPRING, 13)).toBe("白色情人節前日");
  });
  it("winter 3 = 節分 (unlocks COMF364 豆まき), winter 14 = 情人節", () => {
    expect(festivalOf(SEASON_WINTER, 3)).toBe("節分");
    expect(festivalOf(SEASON_WINTER, 14)).toBe("情人節");
    expect(festivalOf(SEASON_WINTER, 25)).toBe("聖誕節");
    expect(festivalOf(SEASON_WINTER, 31)).toBe("大晦日");
  });
  it("summer 7 = 七夕, autumn 15 = 十五夜, autumn 30 = 萬聖節", () => {
    expect(festivalOf(SEASON_SUMMER, 7)).toBe("七夕");
    expect(festivalOf(SEASON_AUTUMN, 15)).toBe("十五夜");
    expect(festivalOf(SEASON_AUTUMN, 30)).toBe("萬聖節");
  });
  it("non-festival date → empty string", () => {
    expect(festivalOf(SEASON_SPRING, 5)).toBe("");
    expect(festivalOf(SEASON_SUMMER, 1)).toBe("");
  });
  it("festivalNow reads current time", () => {
    expect(festivalNow(t(SEASON_WINTER, 3))).toBe("節分");
    expect(festivalNow(t(SEASON_SPRING, 5))).toBe("");
  });
});

describe("monthName / seasonName (GET_MONTH)", () => {
  it("season → month name", () => {
    expect(monthName(SEASON_SPRING)).toBe("春之月");
    expect(monthName(SEASON_SUMMER)).toBe("夏之月");
    expect(monthName(SEASON_AUTUMN)).toBe("秋之月");
    expect(monthName(SEASON_WINTER)).toBe("冬之月");
  });
  it("season → short name", () => {
    expect(seasonName(SEASON_SPRING)).toBe("春");
    expect(seasonName(SEASON_WINTER)).toBe("冬");
  });
});

describe("weekday (GET_DAY / IS_WEEKDAY)", () => {
  // eraTW DAY is 1-based; modern dayIndex is 0-based (= DAY-1).
  // dayIndex 0 → DAY 1 → 月(Mon).
  it("dayIndex 0 → 月, 5 → 土, 6 → 日", () => {
    expect(weekdayName(0)).toBe("月");
    expect(weekdayName(5)).toBe("土");
    expect(weekdayName(6)).toBe("日");
    expect(weekdayName(7)).toBe("月"); // wraps
  });
  it("provides Simplified Chinese weekday labels for display", () => {
    expect(weekdayLabelZh(0)).toBe("周一");
    expect(weekdayLabelZh(5)).toBe("周六");
    expect(weekdayLabelZh(6)).toBe("周日");
    expect(weekdayLabelZh(7)).toBe("周一");
  });
  it("isWeekday: 月-金 true, 土日 false", () => {
    expect(isWeekday(0)).toBe(true); // 月
    expect(isWeekday(4)).toBe(true); // 金
    expect(isWeekday(5)).toBe(false); // 土
    expect(isWeekday(6)).toBe(false); // 日
  });
  it("isWeekend is the complement", () => {
    expect(isWeekend(5)).toBe(true);
    expect(isWeekend(0)).toBe(false);
  });
});
