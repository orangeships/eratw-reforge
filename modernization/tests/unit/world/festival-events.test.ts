import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { ABL_ID, CFLAG_ID, FLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import {
  applyNewYearEveSchedule,
  resolveFestivalEvent,
  runFestivalMorning,
} from "../../../runtime/world/festival-events.js";
import { applyOtoshidamaEncounterReward } from "../../../runtime/world/seasonal-events.js";

const now = () => 123;

function setDate(state: GameState, season: number, date: number, dayIndex = 1): void {
  state.time = {
    tickValue: dayIndex * 1440 + 480,
    dayIndex,
    hourOfDay: 8,
    season,
    date,
  };
}

function addChara(state: GameState, charaNum: number, callName: string): void {
  state.charas[charaNum] = {
    charaNum,
    callName,
    location: "神社:居间",
    state: emptyCharaSlotState(),
  };
}

describe("祭日事件 — BEFORETRAIN seasonal morning", () => {
  it("announces every festival and keeps the Valentine reminder", () => {
    const state = buildEmptyGameState();
    setDate(state, 4, 14);

    expect(runFestivalMorning(state, now).map((event) => event.text)).toEqual([
      "今天是情人節。",
      "会收到巧克力吗…",
    ]);
  });

  it("replays White Day's four upstream chocolate records", () => {
    const state = buildEmptyGameState();
    addChara(state, 1, "灵梦");
    addChara(state, 2, "魔理沙");
    state.charas[1]!.state.CFLAG[CFLAG_ID.バレンタイン] = 1;
    state.charas[2]!.state.CFLAG[CFLAG_ID.バレンタイン] = 4;
    setDate(state, 1, 14);

    expect(runFestivalMorning(state, now).map((event) => event.text)).toEqual([
      "今天是白色情人節。",
      "灵梦给了黑雷神巧克力……",
      "礼物还算合适吧",
      "魔理沙给了亲手做的巧克力……",
      "要准备充满真心的回礼",
    ]);
  });

  it("opens the resumable New Year resolution after the initial DAY=1 morning", () => {
    const state = buildEmptyGameState();
    state.master.callName = "主人公";
    addChara(state, 1, "灵梦");
    addChara(state, 2, "神社住民");
    state.charas[1]!.state.ABL[ABL_ID.親密] = 5;
    state.charas[2]!.state.ABL[ABL_ID.親密] = 5;
    state.charas[2]!.state.CFLAG[CFLAG_ID.神社在住] = 1;
    state.charas[1]!.state.CFLAG[CFLAG_ID.兒童人数] = 1;
    state.charas[1]!.state.CFLAG[CFLAG_ID.育児人数] = 0;
    state.children = {
      1: [{ id: 7, mother: 1, father: 0, sex: 1, name: "小灵梦", birthdayDay: 1, love: 0, independent: true }],
    };
    setDate(state, 1, 1, 1);

    const events = runFestivalMorning(state, now);
    expect(events.map((event) => event.kind === "NARRATION" ? event.text : event.kind)).toEqual([
      "今天是元旦。",
      "新年快乐！",
      "收到了来自灵梦的新年贺卡",
      "收到了来自灵梦的女儿小灵梦的新年贺卡",
      "总计2张！",
      "EVENT_PROMPT",
    ]);
    expect(state.festivalEventSession?.prompt.options.map((option) => option.id)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(events.at(-1)?.kind).toBe("EVENT_PROMPT");

    const resolved = resolveFestivalEvent(state, { kind: "pick_one", value: 4 }, now);
    expect(resolved?.state.flagStore[FLAG_ID.抱負]).toBe(4);
    expect(resolved?.state.festivalEventSession).toBeNull();
    expect(resolved?.state.charas[1]!.state.CFLAG[CFLAG_ID.全年]).toBe(0);
    expect(resolved?.event.text).toContain("肛交");
    expect(state.flagStore[FLAG_ID.抱負]).toBeUndefined();
  });

  it("does not open NEWYEAR on the initial DAY=1 boot morning", () => {
    const state = buildEmptyGameState();
    setDate(state, 1, 1, 0);
    expect(runFestivalMorning(state, now).map((event) => event.text)).toEqual(["今天是元旦。"]);
    expect(state.festivalEventSession).toBeUndefined();
  });

  it("applies and then restores the upstream 大晦日 late-night schedule", () => {
    const state = buildEmptyGameState();
    addChara(state, 1, "灵梦");
    state.charas[1]!.state.CFLAG[CFLAG_ID.帰宅時間] = 1000;
    state.charas[1]!.state.CFLAG[CFLAG_ID.就寝時間] = 900;
    setDate(state, 4, 31, 3);

    applyNewYearEveSchedule(state);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.帰宅時間]).toBe(60);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.就寝時間]).toBe(120);
    expect(state.festivalScheduleSnapshots?.[1]).toEqual({ returnTime: 1000, sleepTime: 900 });

    setDate(state, 1, 2, 4);
    runFestivalMorning(state, now);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.帰宅時間]).toBe(1000);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.就寝時間]).toBe(900);
    expect(state.festivalScheduleSnapshots).toBeUndefined();
  });
});

describe("祭日事件 — @OTOSHIDAMA", () => {
  it("charges the upstream amount and raises favor/trust by amount/200", () => {
    const state = buildEmptyGameState();
    addChara(state, 1, "灵梦");
    setDate(state, 1, 1, 1);
    state.money = 10000;
    state.charas[1]!.state.TALENT[TALENT_ID.幼稚] = 1;

    const events = applyOtoshidamaEncounterReward(state, 1, now);
    expect(state.money).toBe(9000);
    expect(state.charas[1]!.state.TALENT[TALENT_ID.心情]).toBe(1);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBe(5);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度]).toBe(5);
    expect(events.map((event) => event.text)).toContain("被灵梦拿走了1000…");
  });
});
