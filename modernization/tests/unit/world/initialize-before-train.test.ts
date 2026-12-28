import { describe, expect, it } from "vitest";
import type { GameState, CharaSlot } from "../../../runtime/state/index.js";
import { BASE_ID, CFLAG_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import {
  initializeBeforeTrain,
  runInitializeBeforeTrain,
} from "../../../runtime/world/initialize-before-train.js";

function makeBaseState(): GameState {
  return {
    time: { tickValue: 1440, hourOfDay: 8, dayIndex: 1 },
    master: {
      charaNum: 0,
      callName: "主人公",
      location: "神社:自室",
      homeLocation: "神社:自室",
      state: {
        CFLAG: { 700: 1, [CFLAG_ID.约会中]: 99, [CFLAG_ID.清醒劑]: 5, [CFLAG_ID.今日の運勢]: 555 },
        BASE: { [BASE_ID.射精]: 100, [BASE_ID.勃起]: 50, [BASE_ID.情緒]: 200, [BASE_ID.理性]: 200, [BASE_ID.憤怒]: 99, [BASE_ID.酒気]: 33, [BASE_ID.深度]: 5 },
        MAXBASE: { [BASE_ID.理性]: 1000 },
        TCVAR: { [TCVAR_ID.疲労度]: 50 },
        PALAM: {},
        ABL: {},
        EXP: {},
        TALENT: {},
        EQUIP: {},
        TEQUIP: {},
        STAIN: {},
        CSTR: {},
        MARK: {},
        JUEL: {},
        EX: {},
        喝彩: 0,
        傷心: 0,
        恐怖: 0,
        愤怒: 0,
        反感: 0,
        好感: 0,
        優越: 0,
        恭順: 0,
        欲情: 0,
        屈服: 0,
        習得: 0,
        恥情: 0,
        苦痛: 0,
        否定: 0,
      } as CharaSlot["state"],
    },
    charas: {
      1: {
        charaNum: 1,
        callName: "魔理沙",
        location: "神社:自室",
        homeLocation: "魔理沙私室",
        state: {
          CFLAG: { [CFLAG_ID.夜這い]: 0x100, [CFLAG_ID.今日的運勢]: 999 },
          BASE: { [BASE_ID.射精]: 50, [BASE_ID.理性]: 800 },
          MAXBASE: { [BASE_ID.理性]: 1000 },
          TCVAR: { [TCVAR_ID.V挿入管理]: 1, [TCVAR_ID.A挿入管理]: 1, [TCVAR_ID.睡眠薬茶使用]: 1 },
          PALAM: {},
          ABL: {},
          EXP: {},
          TALENT: {},
          EQUIP: {},
          TEQUIP: {},
          STAIN: {},
          CSTR: {},
          MARK: {},
          JUEL: {},
          EX: {},
          喝彩: 0, 傷心: 0, 恐怖: 0, 愤怒: 0, 反感: 0, 好感: 0, 優越: 0, 恭順: 0, 欲情: 0, 屈服: 0, 習得: 0, 恥情: 0, 苦痛: 0, 否定: 0,
        } as CharaSlot["state"],
      } as CharaSlot,
    },
    // `restoreTemporaryStayovers` writes FLAG:一時滞在 here. The fixture used
    // to omit the field and hide it behind `as GameState`, which turned a
    // missing namespace into a crash instead of a test failure.
    flagStore: {},
  } as GameState;
}

describe("@InitializeBeforeTrain port (P1-#5 Slice E)", () => {
  it("clears master CFLAG counters (前一次的位置, 约会中, 清醒劑, 勃起度, 行动)", () => {
    const state = makeBaseState();
    initializeBeforeTrain(state, 0);
    expect(state.master.state.CFLAG[CFLAG_ID.前一次的位置]).toBe(0);
    expect(state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(0);
    expect(state.master.state.CFLAG[CFLAG_ID.清醒劑]).toBe(0);
    expect(state.master.state.CFLAG[CFLAG_ID.勃起度]).toBe(0);
    expect(state.master.state.CFLAG[CFLAG_ID.行动]).toBe(0);
  });

  it("sets 今日の運勢 to a deterministic per-day value (RAND:1000 stand-in)", () => {
    const state = makeBaseState();
    initializeBeforeTrain(state, 0);
    const expected = (1 * 31 + 0 * 17 + 7) % 1000; // dayIndex=1, charaNum=0
    expect(state.master.state.CFLAG[CFLAG_ID.今日の運勢]).toBe(expected);
  });

  it("zeroes master BASE counters (射精, 勃起, 情緒, 憤怒, 深度, 酒気)", () => {
    const state = makeBaseState();
    initializeBeforeTrain(state, 0);
    expect(state.master.state.BASE[BASE_ID.射精]).toBe(0);
    expect(state.master.state.BASE[BASE_ID.勃起]).toBe(0);
    expect(state.master.state.BASE[BASE_ID.情緒]).toBe(0);
    expect(state.master.state.BASE[BASE_ID.憤怒]).toBe(0);
    expect(state.master.state.BASE[BASE_ID.深度]).toBe(0);
    expect(state.master.state.BASE[BASE_ID.酒気]).toBe(0);
  });

  it("resets 理性 to MAXBASE:理性 (BEFORETRAIN.ERB:850)", () => {
    const state = makeBaseState();
    initializeBeforeTrain(state, 0);
    expect(state.master.state.BASE[BASE_ID.理性]).toBe(1000);
  });

  it("does NOT touch 着替え実行 (CFLAG:700) — clothing bits are SET_SLEEP's job", () => {
    const state = makeBaseState();
    initializeBeforeTrain(state, 0);
    expect(state.master.state.CFLAG[700]).toBe(1);
  });

  it("resets TCVAR:100/101/103/105 to -1 (insertion + naka-dashi flags)", () => {
    const state = makeBaseState();
    state.master.state.TCVAR[TCVAR_ID.V挿入管理] = 5;
    state.master.state.TCVAR[TCVAR_ID.A挿入管理] = 5;
    initializeBeforeTrain(state, 0);
    expect(state.master.state.TCVAR[TCVAR_ID.V挿入管理]).toBe(-1);
    expect(state.master.state.TCVAR[TCVAR_ID.A挿入管理]).toBe(-1);
  });

  it("resets TCVAR:睡眠薬茶使用 to 0", () => {
    const state = makeBaseState();
    state.master.state.TCVAR[TCVAR_ID.睡眠薬茶使用] = 1;
    initializeBeforeTrain(state, 0);
    expect(state.master.state.TCVAR[TCVAR_ID.睡眠薬茶使用]).toBe(0);
  });

  it("clears bit 8 of CFLAG:夜這い on a non-master slot (BEFORETRAIN.ERB:859)", () => {
    const state = makeBaseState();
    const before = state.charas[1]!.state.CFLAG[CFLAG_ID.夜這い];
    expect(before & (1 << 8)).not.toBe(0);
    initializeBeforeTrain(state, 1);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.夜這い] & (1 << 8)).toBe(0);
  });

  it("resets non-master TCVAR insertion flags to -1", () => {
    const state = makeBaseState();
    initializeBeforeTrain(state, 1);
    expect(state.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理]).toBe(-1);
    expect(state.charas[1]!.state.TCVAR[TCVAR_ID.A挿入管理]).toBe(-1);
    expect(state.charas[1]!.state.TCVAR[TCVAR_ID.睡眠薬茶使用]).toBe(0);
  });

  it("zeroes non-master BASE counters", () => {
    const state = makeBaseState();
    initializeBeforeTrain(state, 1);
    expect(state.charas[1]!.state.BASE[BASE_ID.射精]).toBe(0);
    expect(state.charas[1]!.state.BASE[BASE_ID.理性]).toBe(1000); // MAXBASE:理性
  });
});

describe("runInitializeBeforeTrain — batch over all slots", () => {
  it("runs the per-chara reset for master + every chara", () => {
    const state = makeBaseState();
    // Add a second chara with dirty state
    state.charas[2] = {
      charaNum: 2,
      callName: "留琴",
      location: "神社:留琴私室",
      homeLocation: "神社:留琴私室",
      state: {
        CFLAG: { [CFLAG_ID.行動]: 5 },
        BASE: { [BASE_ID.射精]: 33, [BASE_ID.理性]: 500 },
        MAXBASE: { [BASE_ID.理性]: 1000 },
        TCVAR: { [TCVAR_ID.V挿入管理]: 1 },
        PALAM: {}, ABL: {}, EXP: {}, TALENT: {}, EQUIP: {}, TEQUIP: {}, STAIN: {}, CSTR: {}, MARK: {}, JUEL: {}, EX: {},
        喝彩: 0, 傷心: 0, 恐怖: 0, 愤怒: 0, 反感: 0, 好感: 0, 優越: 0, 恭順: 0, 欲情: 0, 屈服: 0, 習得: 0, 恥情: 0, 苦痛: 0, 否定: 0,
      } as CharaSlot["state"],
    } as CharaSlot;
    runInitializeBeforeTrain(state);
    expect(state.master.state.BASE[BASE_ID.射精]).toBe(0);
    expect(state.charas[1]!.state.BASE[BASE_ID.射精]).toBe(0);
    expect(state.charas[2]!.state.BASE[BASE_ID.射精]).toBe(0);
    expect(state.charas[2]!.state.BASE[BASE_ID.理性]).toBe(1000);
    expect(state.charas[2]!.state.TCVAR[TCVAR_ID.V挿入管理]).toBe(-1);
  });
});
