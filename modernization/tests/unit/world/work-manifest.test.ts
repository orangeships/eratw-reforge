/**
 * Work manifest — pins transcribed `JOB_仕事内容.ERB` entries, including
 * public-room jobs that must resolve through `room-id-location`.
 */
import { describe, it, expect } from "vitest";
import {
  activeWorkEntry,
  activeWorkRoom,
  JOB_ID,
  JOB_LABEL,
  localizeWorkInfoText,
  WORK_MANIFEST,
  workEntriesForDay,
} from "../../../runtime/world/work/work-manifest.js";
import {
  emptyCharaSlotState,
  type GameState,
} from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import { setTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";

function state(opts: {
  dayIndex?: number;
  season?: number;
  date?: number;
  money?: number;
  yogore?: Record<string, number>;
}): GameState {
  return {
    time: {
      tickValue: 0,
      dayIndex: opts.dayIndex ?? 0,
      hourOfDay: 0,
      date: opts.date ?? 2,
      season: opts.season ?? 1,
    },
    master: { charaNum: 0, location: "神社:居間", state: emptyCharaSlotState() },
    charas: {},
    flagStore: {},
    money: opts.money ?? 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
    yogore: opts.yogore ?? {},
  };
}

describe("player-facing work labels", () => {
  it("uses Chinese job labels and translates Japanese CSTR schedule notation", () => {
    expect(JOB_LABEL[JOB_ID.お酒]).toBe("饮酒");
    expect(localizeWorkInfoText("巡逻　毎朝　6時～10時")).toBe("巡逻　每天早晨　6时～10时");
    expect(localizeWorkInfoText("训练　月·水　16～19时")).toBe("训练　周一·周三　16～19时");
    expect(localizeWorkInfoText("女子会　毎月６日　18時～21時")).toBe("女生聚会　每月6日　18时～21时");
  });
});

describe("work manifest — activeWorkRoom", () => {
  it("covers every character case in the upstream 仕事内容設定 switch", () => {
    const expectedOwners = [
      1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
      20, 21, 22, 23, 25, 26, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37,
      40, 41, 42, 43, 44, 50, 52, 54, 55, 56, 57, 58, 59, 60, 62, 64,
      65, 66, 67, 68, 70, 72, 75, 76, 79, 80, 81, 82, 85, 87, 89, 90,
      91, 92, 94, 95, 96, 97, 102, 103, 124, 129, 134, 143, 145, 159, 160,
    ];
    expect([...new Set(WORK_MANIFEST.map((entry) => entry.charaNum))].sort((a, b) => a - b))
      .toEqual(expectedOwners);
  });

  it("cancels forecast-sensitive outdoor work on a storm-warning day", () => {
    const calm = state({ dayIndex: 0 });
    expect(activeWorkRoom(calm, 4, 1000)).toBe("神社:庭");
    setTflag(calm, TFLAG_ID.大荒れ予報の日, 1);
    expect(activeWorkRoom(calm, 4, 1000)).toBeNull();
  });

  it("霊夢(1): 清掃 6-8 chooses dirty 参道 first, else dirtiest shrine room", () => {
    expect(
      activeWorkRoom(state({ yogore: { "神社:参道": 1500 } }), 1, 420),
    ).toBe("神社:参道");

    expect(
      activeWorkRoom(state({ yogore: { "神社:境内": 1600 } }), 1, 420),
    ).toBe("神社:境内");

    expect(activeWorkRoom(state({ yogore: { "神社:参道": 500 } }), 1, 420)).toBeNull();
    expect(activeWorkRoom(state({ yogore: { "神社:参道": 1500 } }), 1, 500)).toBeNull();
  });

  it("留琴(2): 料理 平日 18-21 厨房", () => {
    expect(activeWorkRoom(state({ dayIndex: 0 }), 2, 1200)).toBe("神社:厨房");
    expect(activeWorkRoom(state({ dayIndex: 5 }), 2, 1200)).toBeNull();
    expect(activeWorkRoom(state({ dayIndex: 0 }), 2, 1260)).toBeNull();
  });

  it("魅魔(4): 戦闘 月水 16-19 庭", () => {
    expect(activeWorkRoom(state({ dayIndex: 0 }), 4, 1000)).toBe("神社:庭");
    expect(activeWorkRoom(state({ dayIndex: 2 }), 4, 1000)).toBe("神社:庭");
    expect(activeWorkRoom(state({ dayIndex: 1 }), 4, 1000)).toBeNull();
    expect(activeWorkRoom(state({ dayIndex: 0 }), 4, 1140)).toBeNull();
  });

  it("萃香(10): 月お酒 uses JOB_お酒(52), 水 training stays JOB_戦闘(42)", () => {
    const monday = activeWorkEntry(state({ dayIndex: 0 }), 10, 1000);
    expect(monday?.location).toBe("神社:走廊");
    expect(monday?.jobType).toBe(52);

    const wednesday = activeWorkEntry(state({ dayIndex: 2 }), 10, 1000);
    expect(wednesday?.location).toBe("神社:庭");
    expect(wednesday?.jobType).toBe(42);
  });

  it("lists only today's enabled Suika branch for information views", () => {
    const monday = workEntriesForDay(state({ dayIndex: 0 }), 10);
    expect(monday).toHaveLength(1);
    expect(monday[0]).toMatchObject({ jobType: 52, location: "神社:走廊", startMin: 960, endMin: 1260 });

    const wednesday = workEntriesForDay(state({ dayIndex: 2 }), 10);
    expect(wednesday).toHaveLength(1);
    expect(wednesday[0]).toMatchObject({ jobType: 42, location: "神社:庭", startMin: 960, endMin: 1140 });
  });

  it("紫(26): 冬30日 13-24 本堂", () => {
    expect(activeWorkRoom(state({ season: 4, date: 30 }), 26, 800)).toBe("神社:本堂");
    expect(activeWorkRoom(state({ season: 1, date: 30 }), 26, 800)).toBeNull();
    expect(activeWorkRoom(state({ season: 4, date: 30 }), 26, 600)).toBeNull();
  });

  it("諏訪子(33): 料理 11-13 厨房 when MONEY < 500", () => {
    expect(activeWorkRoom(state({ money: 300 }), 33, 700)).toBe("神社:厨房");
    expect(activeWorkRoom(state({ money: 99999 }), 33, 700)).toBeNull();
    expect(activeWorkRoom(state({ money: 300 }), 33, 780)).toBeNull();
  });

  it("慧音(67) and 麟(160): 平日 8-14:30 寺子屋 outside festivals", () => {
    expect(activeWorkRoom(state({ dayIndex: 0, date: 2 }), 67, 510)).toBe("人間之里:寺子屋");
    expect(activeWorkRoom(state({ dayIndex: 0, date: 2 }), 160, 510)).toBe("人間之里:寺子屋");
    expect(activeWorkRoom(state({ dayIndex: 5, date: 2 }), 67, 510)).toBeNull();
    expect(activeWorkRoom(state({ dayIndex: 0, season: 1, date: 25 }), 67, 510)).toBeNull();
  });

  it("阿求(80): date 15-20 10-13 稗田邸", () => {
    expect(activeWorkRoom(state({ date: 15 }), 80, 610)).toBe("人間之里:稗田邸");
    expect(activeWorkRoom(state({ date: 14 }), 80, 610)).toBeNull();
    expect(activeWorkRoom(state({ date: 15 }), 80, 780)).toBeNull();
  });

  it("小傘(40): Tuesday 命蓮寺講堂, Friday 人里寺子屋", () => {
    expect(activeWorkRoom(state({ dayIndex: 1 }), 40, 1260)).toBe("命蓮寺:講堂");
    expect(activeWorkRoom(state({ dayIndex: 4 }), 40, 1260)).toBe("人間之里:寺子屋");
  });

  it("咲夜(15): 月水金 cleans 大廳 in morning and cooks in 厨房 evening", () => {
    expect(activeWorkRoom(state({ dayIndex: 0 }), 15, 540)).toBe("紅魔館:大廳");
    expect(activeWorkRoom(state({ dayIndex: 0 }), 15, 1080)).toBe("紅魔館:厨房");
    expect(activeWorkRoom(state({ dayIndex: 0 }), 15, 780)).toBeNull();
  });

  it("鈴仙(52): Tuesday sells at 中央広場, Thursday compounds at 配药室", () => {
    expect(activeWorkRoom(state({ dayIndex: 1 }), 52, 660)).toBe("人間之里:中央広場");
    expect(activeWorkRoom(state({ dayIndex: 3 }), 52, 660)).toBe("永遠亭:配药室");
  });

  it("girls' gathering helper resolves to 人里酒屋 on Sunday second week", () => {
    expect(activeWorkRoom(state({ dayIndex: 6, date: 10 }), 55, 1140)).toBe("人間之里:酒屋");
    expect(activeWorkRoom(state({ dayIndex: 6, date: 15 }), 55, 1140)).toBeNull();
  });

  it("蓮子(81) and 梅莉(82): date 25-28 19-21 resolve P232", () => {
    expect(activeWorkRoom(state({ date: 25 }), 81, 1200)).toBe("人間之里:蓮子的房間");
    expect(activeWorkRoom(state({ date: 28 }), 82, 1200)).toBe("人間之里:蓮子的房間");
    expect(activeWorkRoom(state({ date: 24 }), 81, 1200)).toBeNull();
  });

  it("先代(159): 清掃 6-11 参道 when 参道 dirt > 1000", () => {
    expect(activeWorkRoom(state({ yogore: { "神社:参道": 1500 } }), 159, 400)).toBe("神社:参道");
    expect(activeWorkRoom(state({ yogore: { "神社:参道": 0 } }), 159, 400)).toBeNull();
    expect(activeWorkRoom(state({ yogore: { "神社:参道": 1500 } }), 159, 660)).toBeNull();
  });

  it("chars without a work entry resolve to null", () => {
    expect(activeWorkRoom(state({}), 999, 900)).toBeNull();
  });
});
