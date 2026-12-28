/**
 * `@LOOK_AT` → `@ANOTHERTARGET_TALK`/`@情景描写` dynamic scene prose
 * (`MAP_UNIQUEMESSAGE` position prose + low-dependency `MESSAGE_TALK` arms).
 *
 * Pins: static position prose, the 河童索道 time-window arm, 广场嘈杂
 * (non-time-stop), 紅魔館倉庫 猫咪 (non-time-stop), 帕露西监视, 寺子屋
 * 充填率 (non-time-stop; time-stop stays empty per user decision), 映姫裁判,
 * 广场有人工作. `buildEmptyGameState` leaves 你起床 unset → NEMUKE irrelevant.
 */
import { describe, it, expect } from "vitest";
import type { CharaSlot, GameState } from "../../../runtime/state/game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { lookSceneProse } from "../../../runtime/world/scene-prose.js";
import { CFLAG_ID, EX_ID, FLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { getWeatherState } from "../../../runtime/state/weather-state.js";
import { COMMON_REGION, WEATHER_ID } from "../../../runtime/weather/constants.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function withMaster(tickValue: number): GameState {
  const s = buildEmptyGameState();
  s.time.tickValue = tickValue;
  return s;
}

/** A present chara at the given location; optionally working + 充填率 seeded.
 *  体型 0 → baseCapacity 1200 → bodyPart 3 capacity 2400;
 *  fill(3) = trunc(300*semen/(4800+semen)); semen≥2400→100, ≥960→50, ≥437→25. */
function chara(
  num: number,
  callName: string,
  location: string,
  opts: { working?: boolean; fillPct?: number } = {},
): CharaSlot {
  const slot: CharaSlot = { charaNum: num, location, callName, state: emptyCharaSlotState() };
  if (opts.working) slot.state.CFLAG[CFLAG_ID.行动] = 5;
  if (opts.fillPct !== undefined) {
    slot.state.TALENT[TALENT_ID.体型] = 0;
    const semen = opts.fillPct >= 100 ? 2400 : opts.fillPct >= 50 ? 960 : opts.fillPct >= 25 ? 437 : 166;
    slot.state.EX[EX_ID.精液残量] = semen;
  }
  return slot;
}

describe("lookSceneProse — MAP_UNIQUEMESSAGE 位置散文", () => {
  it("returns static position prose for 命蓮寺:講堂", () => {
    const s = withMaster(600);
    expect(lookSceneProse(s, [], "命蓮寺:講堂")).toBe("放置着大木鱼");
  });

  it("static multi-line prose for 魔法之森:香霖堂", () => {
    const s = withMaster(600);
    expect(lookSceneProse(s, [], "魔法之森:香霖堂")).toContain("「非卖品」的标签特别多……");
  });

  it("北大街 河童索道 day vs closed by time window", () => {
    const day = withMaster(700); // 540..1020
    expect(lookSceneProse(day, [], "人間之里:北大街")).toBe("能看到充满干劲的河童在接待索道的业务");
    const night = withMaster(1100);
    expect(lookSceneProse(night, [], "人間之里:北大街")).toBe("索道站关门了");
  });

  it("山頂 索道站 shares the same 河童 window", () => {
    expect(lookSceneProse(withMaster(700), [], "妖怪之山・山顶:索道站")).toContain("河童");
  });

  it("南大街/西大街 shows 广场嘈杂 when not time-stopped", () => {
    expect(lookSceneProse(withMaster(600), [], "人間之里:南大街")).toBe("广场的方向很嘈杂");
    const stopped = withMaster(600);
    stopped.flagStore[FLAG_ID.時間停止] = 1;
    expect(lookSceneProse(stopped, [], "人間之里:南大街")).toBeNull();
  });

  it("紅魔館倉庫 猫咪 only when not time-stopped", () => {
    expect(lookSceneProse(withMaster(600), [], "紅魔館:倉庫")).toBe("这里有猫咪");
    const stopped = withMaster(600);
    stopped.flagStore[FLAG_ID.時間停止] = 1;
    expect(lookSceneProse(stopped, [], "紅魔館:倉庫")).toBeNull();
  });

  it("帕露西 working at 旧都:街道 → 桥上监视", () => {
    const s = withMaster(600);
    const parusee = chara(60, "帕露西", "旧都:街道", { working: true });
    expect(lookSceneProse(s, [parusee], "旧都:街道")).toBe("听到了繁华街的喧闹声　在那对面能看到地灵殿\n帕露西在桥上监视着通行者");
  });

  it("帕露西 absent at 旧都:橋 → only the street prose", () => {
    const s = withMaster(600);
    expect(lookSceneProse(s, [], "旧都:橋")).toBe("听到了繁华街的喧闹声　在那对面能看到地灵殿");
  });

  it("no prose for a room without MAP_UNIQUEMESSAGE", () => {
    const s = withMaster(600);
    expect(lookSceneProse(s, [], "神社:自室")).toBeNull();
  });
});

describe("lookSceneProse — 寺子屋 充填率 (非时停)", () => {
  it("time-stop keeps the room empty (user decision: 时停描写留空)", () => {
    const s = withMaster(700);
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(lookSceneProse(s, [], "人間之里:寺子屋")).toBeNull();
  });

  it("class time with 慧音 fill ≥100 → 妖媚讲课 lines", () => {
    const s = withMaster(600); // 480..720 class
    const keine = chara(67, "慧音", "人間之里:寺子屋", { fillPct: 100 });
    const prose = lookSceneProse(s, [keine], "人間之里:寺子屋")!;
    expect(prose).toContain("寺子屋的孩子们在上课…");
    expect(prose).toContain("慧音讲课的声音娇媚…走路晃晃悠悠…");
  });

  it("class time with no filled teacher → base 上课 line only", () => {
    const s = withMaster(600);
    const keine = chara(67, "慧音", "人間之里:寺子屋");
    expect(lookSceneProse(s, [keine], "人間之里:寺子屋")).toBe("寺子屋的孩子们在上课…");
  });

  it("lunch time (720-780) uses 午休 base + fill lines", () => {
    const s = withMaster(750);
    const rin = chara(160, "麟", "人間之里:寺子屋", { fillPct: 100 });
    const prose = lookSceneProse(s, [rin], "人間之里:寺子屋")!;
    expect(prose).toContain("现在是寺子屋的午休时间，孩子们在吃饭……");
    expect(prose).toContain("麟体内正在被无数精子横冲直撞…");
  });
});

describe("lookSceneProse — MESSAGE_TALK 低依赖分支", () => {
  it("映姫 judgement at 是非曲直厅:法廷 during 540-719", () => {
    const s = withMaster(600);
    const eiki = chara(30, "映姫", "是非曲直厅:法廷", { working: true, fillPct: 100 });
    const prose = lookSceneProse(s, [eiki], "是非曲直厅:法廷")!;
    expect(prose).toContain("映姫坚持着审判…");
  });

  it("映姫 not working → no judgement prose", () => {
    const s = withMaster(600);
    const eiki = chara(30, "映姫", "是非曲直厅:法廷", { working: false, fillPct: 100 });
    expect(lookSceneProse(s, [eiki], "是非曲直厅:法廷")).toBeNull();
  });

  it("中央広場 with a working NPC → 周围站满人群", () => {
    const s = withMaster(600);
    const worker = chara(5, "桑尼", "人間之里:中央広場", { working: true });
    expect(lookSceneProse(s, [worker], "人間之里:中央広場")).toBe("桑尼的周围站满了人群");
  });

  it("中央広場 with nobody working → no prose", () => {
    const s = withMaster(600);
    expect(lookSceneProse(s, [], "人間之里:中央広場")).toBeNull();
  });
});

describe("lookSceneProse — MESSAGE_TALK(17/18/19) 活动分支", () => {
  it("shows the pitfall activity at its armed room", () => {
    const s = withMaster(600);
    const location = "神社:境内";
    s.freeActionMeta = {
      pitfall: { dayIndex: s.time.dayIndex, initiator: 5, location, records: { 5: 2 } },
    };
    s.freeActions = { 5: { type: 16, remainingMinutes: 10 } };
    s.charas[5] = chara(5, "桑妮", location, { working: false });
    expect(lookSceneProse(s, [], location)).toContain("恶作剧的妖精们在做些什么");
  });

  it("shows the old-capital sento sign in week one and the rotating follow-up sign", () => {
    const firstWeek = withMaster(600);
    firstWeek.time.date = 3;
    expect(lookSceneProse(firstWeek, [], "旧都:温泉")).toContain("New-Plan 盛大开幕");

    const later = withMaster(600);
    later.time.date = 8;
    expect(lookSceneProse(later, [], "旧都:温泉")).toMatch(/90分钟|有新人的哦|绝不欺诈/);
  });

  it("shows an unfinished snow object, then the identified finished maker", () => {
    const s = withMaster(600);
    const location = "神社:境内";
    s.time.season = 4;
    s.freeActionMeta = {
      snow: {
        dayIndex: s.time.dayIndex,
        objects: { [location]: { creator: 2, name: "雪人", suffix: "站立着" } },
      },
    };
    expect(lookSceneProse(s, [], location)).toContain("还未完成的雪人");

    s.freeActionMeta.snow!.objects[location]!.completed = true;
    s.freeActionMeta.snow!.objects[location]!.visibilityUnits = 10;
    s.charas[2] = chara(2, "留琴", location);
    expect(lookSceneProse(s, [], location)).toContain("留琴制作的雪人站立着");
  });
});

describe("lookSceneProse — MESSAGE_TALK 宴会(1)", () => {
  function banquet(attendees: number, scale = 2000): GameState {
    const s = withMaster(600);
    // Mirror-only legacy save shape: FLAG 30 is a template id and FLAG 32
    // identifies the actual venue. A banquet must not appear at arbitrary
    // locations merely because a global flag is set.
    s.flagStore[FLAG_ID.宴会開催フラグ] = 1;
    s.flagStore[FLAG_ID.宴会会場] = 2; // 神社:境内
    s.flagStore[FLAG_ID.宴会开始日] = 0;
    s.flagStore[FLAG_ID.宴会会場開始時刻] = 0;
    s.flagStore[FLAG_ID.宴会参加者数] = attendees;
    s.flagStore[FLAG_ID.宴会规模] = scale;
    return s;
  }

  it("banquet active with attendees → N人参加…宴会", () => {
    expect(lookSceneProse(banquet(5), [], "神社:境内")).toContain("大约有5人正在参加");
    expect(lookSceneProse(banquet(5), [], "神社:境内")).toContain("举行的宴会");
  });

  it("small party (参加者数<=3) → 小型宴会", () => {
    expect(lookSceneProse(banquet(2), [], "神社:境内")).toContain("小型宴会");
  });

  it("banquet active with no attendees → 盛席华筵终散场", () => {
    expect(lookSceneProse(banquet(0), [], "神社:境内")).toContain("盛席华筵终散场");
  });

  it("banquet is not shown in a distant unrelated room", () => {
    expect(lookSceneProse(banquet(5), [], "人間之里:中央広場")).toBeNull();
  });

  it("no banquet → no banquet prose", () => {
    expect(lookSceneProse(withMaster(600), [], "神社:境内")).toBeNull();
  });
});

describe("lookSceneProse — MESSAGE_TALK 天气(4) fallback", () => {
  function rainState(weather: number, tick = 600): GameState {
    const s = withMaster(tick);
    s.time.season = 1;
    s.time.date = 1;
    const w = getWeatherState(s);
    w.gensokyoWeatherSystem[COMMON_REGION] = weather;
    s.weather = w;
    return s;
  }

  it("outdoor + visible weather (雨) → sky scenery when nothing else matched", () => {
    const s = rainState(WEATHER_ID.雨);
    expect(lookSceneProse(s, [], "神社:境内")).toContain("雨淅淅沥沥地下着");
  });

  it("indoor + 雨 → no weather line", () => {
    const s = rainState(WEATHER_ID.雨);
    expect(lookSceneProse(s, [], "紅魔館:大廳")).toBeNull();
  });

  it("outdoor + 阴 → no weather line (not a visible type)", () => {
    const s = rainState(WEATHER_ID.阴);
    expect(lookSceneProse(s, [], "神社:境内")).toBeNull();
  });

  it("outdoor + 雨 but a position prose exists → weather suppressed (fallback)", () => {
    const s = rainState(WEATHER_ID.雨);
    const prose = lookSceneProse(s, [], "命蓮寺:講堂")!;
    expect(prose).toContain("大木鱼");
    expect(prose).not.toContain("雨");
  });

  it("uses the rendered scene location's weather region, not the master's room", () => {
    const s = rainState(WEATHER_ID.雨);
    s.master.location = "紅魔館:大廳";
    const weather = getWeatherState(s);
    weather.gensokyoWeatherSystem[COMMON_REGION] = WEATHER_ID.阴;
    weather.gensokyoWeatherSystem[3] = WEATHER_ID.雨;
    s.weather = weather;
    expect(lookSceneProse(s, [], "紅魔館:庭院")).toContain("雨淅淅沥沥地下着");
  });
});
