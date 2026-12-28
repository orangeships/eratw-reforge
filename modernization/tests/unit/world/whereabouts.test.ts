import { describe, expect, it } from "vitest";
import { emptyCharaSlotState, type CharaSlot, type GameState } from "../../../runtime/state/index.js";
import { CFLAG_ID, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { canOpenWhereabouts, resolveWhereabouts } from "../../../runtime/world/whereabouts.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function chara(charaNum: number, name: string, location: string): CharaSlot {
  return { charaNum, callName: name, location, state: emptyCharaSlotState() };
}

function stateAt(location = "神社:本堂"): GameState {
  return {
    time: { tickValue: 8 * 60, dayIndex: 0, hourOfDay: 8 },
    master: chara(0, "主角", location),
    charas: {},
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("EXCOM 811 所在地察觉", () => {
  it("is available without a talent, including during intimate state", () => {
    const state = stateAt();
    expect(canOpenWhereabouts(state).ok).toBe(true);
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(canOpenWhereabouts(state).ok).toBe(true);
  });

  it("lists only the current map and projects relationship, safety, activity, and schedules", () => {
    const state = stateAt();
    const resident = chara(2, "魔理沙", "神社:境内");
    resident.state.CFLAG[CFLAG_ID.神社在住] = 1;
    resident.state.CFLAG[CFLAG_ID.睡眠] = 1;
    resident.state.CFLAG[CFLAG_ID.起床時間] = 600;
    resident.state.CFLAG[CFLAG_ID.就寝時間] = 120;
    resident.state.CFLAG[CFLAG_ID.生理周期] = 7;
    resident.state.TCVAR[TCVAR_ID.睡眠深度] = 432;
    resident.state.TALENT[TALENT_ID.恋人] = 1;
    const visitor = chara(1, "灵梦", "神社:本堂");
    visitor.state.CFLAG[CFLAG_ID.行动] = 5;
    visitor.state.CFLAG[CFLAG_ID.帰宅時間] = 720;
    const elsewhere = chara(3, "咲夜", "紅魔館:大厅");
    state.charas = { 1: visitor, 2: resident, 3: elsewhere };
    state.freeActions = { 1: { type: 2, remainingMinutes: 25 } };

    const result = resolveWhereabouts(state);
    expect(result.ok).toBe(true);
    expect(result.rows.map((row) => row.name)).toEqual(["魔理沙", "灵梦"]);
    expect(result.rows[0]).toMatchObject({
      relation: "恋人",
      relationTone: "lover",
      safety: "danger",
      activity: "sleep",
      activityValue: 432,
      remainingMinutes: 120,
    });
    expect(result.rows[1]).toMatchObject({ activity: "work", freeActionMinutes: 25, remainingMinutes: 240 });
  });

  it("fails closed at an unresolved map instead of leaking every unknown-location NPC", () => {
    const state = stateAt("测试区域:无编号房间");
    state.charas[1] = chara(1, "灵梦", "测试区域:另一房间");
    expect(resolveWhereabouts(state)).toMatchObject({ ok: false, mapId: null, rows: [] });
  });
});
