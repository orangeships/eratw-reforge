import { describe, expect, it } from "vitest";
import type { CharaSlot, GameState } from "../../../runtime/state/index.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";
import {
  planCharaAwake,
  applyCharaAwake,
  CHARA_AWAKE_BRANCH,
} from "../../../runtime/world/chara-awake.js";

function makeChara(
  charaNum: number,
  callName: string,
  location: string,
  homeLocation: string,
  initialId: number,
): CharaSlot {
  return {
    charaNum,
    callName,
    location,
    homeLocation,
    state: {
      CFLAG: { [CFLAG_ID.初期位置]: initialId },
      BASE: {},
      MAXBASE: {},
      TCVAR: {},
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
  };
}

function makeState(masterLocation: string, charas: CharaSlot[] = []): GameState {
  return {
    time: { tickValue: 1440, hourOfDay: 8, dayIndex: 1 },
    master: {
      charaNum: 0,
      callName: "主人公",
      location: masterLocation,
      homeLocation: masterLocation,
      state: {
        CFLAG: { [CFLAG_ID.初期位置]: 1 },
        BASE: {}, MAXBASE: {}, TCVAR: {}, BUFF: {},
        PALAM: {}, ABL: {}, EXP: {}, TALENT: {}, EQUIP: {}, TEQUIP: {}, STAIN: {}, CSTR: {}, MARK: {}, JUEL: {}, EX: {},
        喝彩: 0, 傷心: 0, 恐怖: 0, 愤怒: 0, 反感: 0, 好感: 0, 優越: 0, 恭順: 0, 欲情: 0, 屈服: 0, 習得: 0, 恥情: 0, 苦痛: 0, 否定: 0,
      } as CharaSlot["state"],
    },
    charas: Object.fromEntries(charas.map((c) => [c.charaNum, c])),
  } as GameState;
}

describe("@CHARA_AWAKE (P1-#5 Slice F) — port of SLEEP.ERB:217-296", () => {
  it("returns null for master", () => {
    const state = makeState("神社:自室");
    const plan = planCharaAwake(state, 0, true);
    expect(plan).toBeNull();
  });

  it("classifies a chara whose initial = master's initial (in master room)", () => {
    const c = makeChara(1, "魔理沙", "神社:自室", "神社:自室", 1);
    const state = makeState("神社:自室", [c]);
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 1;
    const plan = planCharaAwake(state, 1, true);
    expect(plan).not.toBeNull();
    expect(plan!.起床場所).toBe(1);
  });

  it("classifies a chara with 着替え bit 1 → wake_and_change", () => {
    // Chara's 初期位置 != master's (different base), so branch 2 doesn't fire.
    const c = makeChara(1, "魔理沙", "魔理沙私室", "魔理沙私室", 100);
    c.state.CFLAG[CFLAG_ID.着替え実行] = 1 << 1; // bit 1
    const state = makeState("神社:自室", [c]);
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 1;
    const plan = planCharaAwake(state, 1, true);
    expect(plan!.branch).toBe(CHARA_AWAKE_BRANCH.WAKE_AND_CHANGE);
    expect(plan!.wakeAndChange).toBe(true);
  });

  it("classifies a chara with no flags → post_tail", () => {
    // Chara's 初期位置 != master's (different base), so branch 2 doesn't fire.
    const c = makeChara(1, "魔理沙", "魔理沙私室", "魔理沙私室", 100);
    const state = makeState("神社:自室", [c]);
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 1;
    const plan = planCharaAwake(state, 1, true);
    expect(plan!.branch).toBe(CHARA_AWAKE_BRANCH.POST_TAIL);
  });

  it("uses the bedroom permission gate for a real save with global flags", () => {
    const c = makeChara(1, "魔理沙", "魔法の森:私室", "魔法の森:私室", 100);
    const state = makeState("神社:自宅", [c]);
    state.flagStore = {};
    state.master.state.CFLAG[CFLAG_ID.初期位置] = 1;
    expect(planCharaAwake(state, 1, true)!.branch).toBe(CHARA_AWAKE_BRANCH.KICKED_OUT);
  });

  describe("applyCharaAwake", () => {
    it("clears 睡眠 + 恶作剧 + 潜伏状態", () => {
      const c = makeChara(1, "魔理沙", "魔理沙私室", "魔理沙私室", 1);
      c.state.CFLAG[CFLAG_ID.睡眠] = 1;
      c.state.CFLAG[CFLAG_ID.恶作剧] = 1;
      c.state.CFLAG[CFLAG_ID.潜伏状態] = 1;
      const state = makeState("神社:自室", [c]);
      const plan = planCharaAwake(state, 1, true)!;
      applyCharaAwake(state, 1, plan);
      expect(c.state.CFLAG[CFLAG_ID.睡眠]).toBe(0);
      expect(c.state.CFLAG[CFLAG_ID.恶作剧]).toBe(0);
      expect(c.state.CFLAG[CFLAG_ID.潜伏状態]).toBe(0);
    });

    it("clears a stale master co-sleep link even after the target moved", () => {
      const c = makeChara(1, "魔理沙", "魔法の森:私室", "魔法の森:私室", 100);
      c.state.CFLAG[CFLAG_ID.睡眠] = 1;
      c.state.CFLAG[CFLAG_ID.陪睡中] = 1;
      const state = makeState("神社:自宅", [c]);
      state.master.state.CFLAG[CFLAG_ID.陪睡中] = 1;
      const plan = planCharaAwake(state, 1, true)!;
      applyCharaAwake(state, 1, plan);
      expect(state.master.state.CFLAG[CFLAG_ID.陪睡中]).toBe(0);
      expect(c.state.CFLAG[CFLAG_ID.陪睡中]).toBe(0);
    });
  });
});
