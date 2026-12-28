import { describe, expect, it } from "vitest";
import type { CharaSlot, GameState } from "../../../runtime/state/index.js";
import { BASE_ID, CFLAG_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import {
  setSleep,
  SET_SLEEP_OFF,
  SET_SLEEP_ON,
} from "../../../runtime/world/set-sleep.js";
import { buffBase, resetBuff } from "../../../runtime/state/buff.js";

function makeBaseState(): GameState {
  return {
    time: { tickValue: 1440, hourOfDay: 8, dayIndex: 1 },
    master: {
      charaNum: 0,
      callName: "主人公",
      location: "神社:自室",
      homeLocation: "神社:自室",
      state: {
        CFLAG: {},
        BASE: { [BASE_ID.射精]: 100, [BASE_ID.理性]: 500 },
        MAXBASE: { [BASE_ID.理性]: 1000, [BASE_ID.法力]: 1000 },
        TCVAR: { [TCVAR_ID.睡眠薬強度]: 0, [TCVAR_ID.疲労度]: 60 },
        BUFF: {},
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
    },
    charas: {},
  } as GameState;
}

describe("SET_SLEEP (P1-#5 Slice A) — port of SET_CMN.ERB:111-161", () => {
  it("uses the actual clock for ordinary and overnight sleep windows", () => {
    const state = makeBaseState();
    state.charas[1] = { ...state.master, charaNum: 1, state: structuredClone(state.master.state) };
    const flags = state.charas[1]!.state.CFLAG;
    flags[CFLAG_ID.起床時間] = 600;
    flags[CFLAG_ID.就寝時間] = 180;
    for (const [minute, sleepingClothes] of [[450, true], [600, false], [1200, false], [180, true]] as const) {
      state.time.tickValue = 1440 + minute;
      setSleep(state, SET_SLEEP_ON, 1);
      expect(!!((flags[CFLAG_ID.着替え実行] ?? 0) & 2)).toBe(sleepingClothes);
    }
    flags[CFLAG_ID.起床時間] = 480;
    flags[CFLAG_ID.就寝時間] = 1320;
    flags[CFLAG_ID.清醒劑] = 180;
    state.time.tickValue = 1440 + 30;
    setSleep(state, SET_SLEEP_ON, 1);
    expect((flags[CFLAG_ID.着替え実行] ?? 0) & 2).toBe(0);
  });

  it("does not put a delayed NPC to sleep unless weakened", () => {
    const state = makeBaseState();
    state.charas[1] = { ...state.master, charaNum: 1, state: structuredClone(state.master.state) };
    const flags = state.charas[1]!.state.CFLAG;
    flags[CFLAG_ID.延迟] = 1;
    setSleep(state, SET_SLEEP_ON, 1);
    expect(flags[CFLAG_ID.睡眠] ?? 0).toBe(0);
    flags[CFLAG_ID.衰弱] = 1;
    setSleep(state, SET_SLEEP_ON, 1);
    expect(flags[CFLAG_ID.睡眠]).toBe(1);
  });

  describe("CASE 0 (FLAG_OFF)", () => {
    it("clears CFLAG:睡眠 on master", () => {
      const state = makeBaseState();
      state.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
      setSleep(state, SET_SLEEP_OFF, 0);
      expect(state.master.state.CFLAG[CFLAG_ID.睡眠]).toBe(0);
    });

    it("sets CFLAG:着替え実行 bit 0 + clears bit 1", () => {
      const state = makeBaseState();
      state.master.state.CFLAG[CFLAG_ID.着替え実行] = 0b11; // both bits
      setSleep(state, SET_SLEEP_OFF, 0);
      const v = state.master.state.CFLAG[CFLAG_ID.着替え実行] ?? 0;
      expect(v & (1 << 0)).not.toBe(0);
      expect(v & (1 << 1)).toBe(0);
    });

    it("resets TCVAR:疲労度 and TCVAR:睡眠深度 to 0", () => {
      const state = makeBaseState();
      state.master.state.TCVAR[TCVAR_ID.疲労度] = 50;
      state.master.state.TCVAR[TCVAR_ID.睡眠深度] = 3600;
      setSleep(state, SET_SLEEP_OFF, 0);
      expect(state.master.state.TCVAR[TCVAR_ID.疲労度]).toBe(0);
      expect(state.master.state.TCVAR[TCVAR_ID.睡眠深度]).toBe(0);
    });

    it("masterLink=1 forces CFLAG:MASTER:睡眠 = 0 even if not in same room", () => {
      const state = makeBaseState();
      state.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
      state.master.location = "神社:自室";
      // Create a target elsewhere
      state.charas[2] = {
        charaNum: 2,
        callName: "留琴",
        location: "神社:留琴私室",
        homeLocation: "神社:留琴私室",
        state: {
          CFLAG: { [CFLAG_ID.睡眠]: 1 },
          BASE: {}, MAXBASE: {}, TCVAR: {}, BUFF: {}, PALAM: {}, ABL: {}, EXP: {}, TALENT: {}, EQUIP: {}, TEQUIP: {}, STAIN: {}, CSTR: {}, MARK: {}, JUEL: {}, EX: {},
          喝彩: 0, 傷心: 0, 恐怖: 0, 愤怒: 0, 反感: 0, 好感: 0, 優越: 0, 恭順: 0, 欲情: 0, 屈服: 0, 習得: 0, 恥情: 0, 苦痛: 0, 否定: 0,
        } as CharaSlot["state"],
      } as CharaSlot;
      setSleep(state, SET_SLEEP_OFF, 2, 1);
      expect(state.charas[2]!.state.CFLAG[CFLAG_ID.睡眠]).toBe(0);
      expect(state.master.state.CFLAG[CFLAG_ID.睡眠]).toBe(0);
    });

    it("masterLink=2 only wakes master if same room", () => {
      const state = makeBaseState();
      state.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
      state.master.location = "神社:自室";
      state.charas[2] = {
        charaNum: 2,
        callName: "留琴",
        location: "神社:留琴私室", // different
        homeLocation: "神社:留琴私室",
        state: {
          CFLAG: { [CFLAG_ID.睡眠]: 1 },
          BASE: {}, MAXBASE: {}, TCVAR: {}, BUFF: {}, PALAM: {}, ABL: {}, EXP: {}, TALENT: {}, EQUIP: {}, TEQUIP: {}, STAIN: {}, CSTR: {}, MARK: {}, JUEL: {}, EX: {},
          喝彩: 0, 傷心: 0, 恐怖: 0, 愤怒: 0, 反感: 0, 好感: 0, 優越: 0, 恭順: 0, 欲情: 0, 屈服: 0, 習得: 0, 恥情: 0, 苦痛: 0, 否定: 0,
        } as CharaSlot["state"],
      } as CharaSlot;
      setSleep(state, SET_SLEEP_OFF, 2, 2);
      expect(state.charas[2]!.state.CFLAG[CFLAG_ID.睡眠]).toBe(0);
      expect(state.master.state.CFLAG[CFLAG_ID.睡眠]).toBe(1); // NOT woken
    });
  });

  describe("CASE 1 (FLAG_ON)", () => {
    it("sets CFLAG:睡眠 = 1 + CFLAG:约会中 = MAIN_MAP (0)", () => {
      const state = makeBaseState();
      state.master.state.CFLAG[CFLAG_ID.约会中] = 99;
      setSleep(state, SET_SLEEP_ON, 0);
      expect(state.master.state.CFLAG[CFLAG_ID.睡眠]).toBe(1);
      expect(state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(0);
    });

    it("sets CFLAG:着替え実行 bit 1 + clears bit 0", () => {
      const state = makeBaseState();
      state.master.state.CFLAG[CFLAG_ID.着替え実行] = 0b01;
      setSleep(state, SET_SLEEP_ON, 0);
      const v = state.master.state.CFLAG[CFLAG_ID.着替え実行] ?? 0;
      expect(v & (1 << 1)).not.toBe(0);
      expect(v & (1 << 0)).toBe(0);
    });

    it("computes TCVAR:睡眠深度 = 1200 × (睡眠薬強度+1) + 疲労度/3", () => {
      const state = makeBaseState();
      state.master.state.CFLAG[CFLAG_ID.着替え実行] = 1 << 0; // bit 0 = sleep
      state.master.state.TCVAR[TCVAR_ID.睡眠薬強度] = 2;
      state.master.state.TCVAR[TCVAR_ID.疲労度] = 60;
      setSleep(state, SET_SLEEP_ON, 0);
      expect(state.master.state.TCVAR[TCVAR_ID.睡眠深度]).toBe(1200 * 3 + 20);
    });

    it("skips the sleep-depth formula when 着替え実行 bit 0 is NOT set", () => {
      const state = makeBaseState();
      state.master.state.TCVAR[TCVAR_ID.疲労度] = 60;
      setSleep(state, SET_SLEEP_ON, 0);
      // Formula requires bit 0 of 着替え実行, which FLAG_ON does NOT set
      // (CASE 1 SETS bit 1, CLEARs bit 0, then re-evaluates). The formula
      // was for the *previous* day's wake state, not the new sleep state.
      // After SET_SLEEP ON, the bit is 1 (sleep), so the depth formula
      // was for the previous day. The post-call depth is left as-is
      // when bit 0 was 0 going in.
      expect(state.master.state.TCVAR[TCVAR_ID.睡眠深度] ?? 0).toBe(0);
    });

    it("fires BUFF_RESET on master SET_SLEEP ON (SET_CMN.ERB:160)", () => {
      const state = makeBaseState();
      // Plant a BUFF on master (e.g. magic-DLC raised 法力 +200)
      state.master.state.BUFF[BASE_ID.法力] = 200;
      state.master.state.MAXBASE[BASE_ID.法力] = 1000 + 200;
      state.master.state.BASE[BASE_ID.法力] = 100 + 200;
      setSleep(state, SET_SLEEP_ON, 0);
      // SET_CMN.ERB:159-160 — `SIF ARG:1 == MASTER CALL BUFF_RESET` runs
      // at the tail of CASE 1. So even FLAG_ON (going to sleep) fires
      // BUFF_RESET on master (the upstream behavior, faithful).
      expect(state.master.state.BUFF[BASE_ID.法力]).toBeUndefined();
      expect(state.master.state.MAXBASE[BASE_ID.法力]).toBe(1000);
      expect(state.master.state.BASE[BASE_ID.法力]).toBe(100);
    });
  });
});

describe("BUFF_RESET / BUFF_BASE (P1-#5 Slice A) — port of COMMON.ERB:765", () => {
  it("resetBuff is a no-op when BUFF map is empty", () => {
    const state = makeBaseState();
    resetBuff(state);
    expect(state.master.state.BUFF).toEqual({});
  });

  it("resetBuff subtracts BUFF delta from MAXBASE + BASE and zeros slot", () => {
    const state = makeBaseState();
    state.master.state.BUFF[BASE_ID.法力] = 200;
    state.master.state.MAXBASE[BASE_ID.法力] = 1000 + 200;
    state.master.state.BASE[BASE_ID.法力] = 100 + 200;
    resetBuff(state);
    expect(state.master.state.MAXBASE[BASE_ID.法力]).toBe(1000);
    expect(state.master.state.BASE[BASE_ID.法力]).toBe(100);
    expect(state.master.state.BUFF[BASE_ID.法力]).toBeUndefined();
  });

  it("resetBuff handles multiple slots across multiple charas", () => {
    const state = makeBaseState();
    state.master.state.BUFF[BASE_ID.法力] = 200;
    state.charas[1] = {
      charaNum: 1,
      callName: "魔理沙",
      location: "魔理沙私室",
      homeLocation: "魔理沙私室",
      state: {
        CFLAG: {}, BASE: {}, MAXBASE: {}, TCVAR: {},
        BUFF: { [BASE_ID.法力]: 50, [BASE_ID.体力]: 100 },
        PALAM: {}, ABL: {}, EXP: {}, TALENT: {}, EQUIP: {}, TEQUIP: {}, STAIN: {}, CSTR: {}, MARK: {}, JUEL: {}, EX: {},
        喝彩: 0, 傷心: 0, 恐怖: 0, 愤怒: 0, 反感: 0, 好感: 0, 優越: 0, 恭順: 0, 欲情: 0, 屈服: 0, 習得: 0, 恥情: 0, 苦痛: 0, 否定: 0,
      } as CharaSlot["state"],
    } as CharaSlot;
    resetBuff(state);
    expect(state.master.state.BUFF[BASE_ID.法力]).toBeUndefined();
    expect(state.charas[1]!.state.BUFF[BASE_ID.法力]).toBeUndefined();
    expect(state.charas[1]!.state.BUFF[BASE_ID.体力]).toBeUndefined();
  });

  it("resetBuff clamps at 0 (negative BUFF delta floor)", () => {
    const state = makeBaseState();
    state.master.state.BUFF[BASE_ID.体力] = 5000;
    state.master.state.MAXBASE[BASE_ID.体力] = 100;
    state.master.state.BASE[BASE_ID.体力] = 50;
    resetBuff(state);
    expect(state.master.state.MAXBASE[BASE_ID.体力]).toBe(0);
    expect(state.master.state.BASE[BASE_ID.体力]).toBe(0);
  });

  it("buffBase adds delta to BUFF + MAXBASE + BASE", () => {
    const state = makeBaseState();
    buffBase(state.master, BASE_ID.法力, 200);
    expect(state.master.state.BUFF[BASE_ID.法力]).toBe(200);
    expect(state.master.state.MAXBASE[BASE_ID.法力]).toBe(1000 + 200);
    expect(state.master.state.BASE[BASE_ID.法力]).toBe(0 + 200);
  });

  it("buffBase is idempotent in delta but accumulates BUFF counter", () => {
    const state = makeBaseState();
    buffBase(state.master, BASE_ID.法力, 100);
    buffBase(state.master, BASE_ID.法力, 50);
    expect(state.master.state.BUFF[BASE_ID.法力]).toBe(150);
    expect(state.master.state.MAXBASE[BASE_ID.法力]).toBe(1150);
  });
});
