import { describe, expect, it } from "vitest";
import { emptyCharaSlotState, type CharaSlot, type GameState } from "../../../runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID, TALENT_ID, TEQUIP_ID } from "../../../runtime/state/settlement.js";
import { writeTequip } from "../../../runtime/state/tequip.js";
import { resolveCommandDisplayName } from "../../../runtime/command/display-name.js";

interface SlotOpts {
  talent?: Record<number, number>;
  cflag?: Record<number, number>;
  base?: Record<number, number>;
  tequip?: Record<number, number>;
}

function slot(charaNum: number, opts: SlotOpts = {}): CharaSlot {
  return {
    charaNum,
    location: "x",
    state: {
      ...emptyCharaSlotState(),
      TALENT: { ...opts.talent },
      CFLAG: { ...opts.cflag },
      BASE: { ...opts.base },
      TEQUIP: { ...opts.tequip },
    },
  };
}

/** A target + master pair; the room is the master's default (no futon/bath),
 *  which is the "standing sex is the only option" case. */
function state(opts: { target?: SlotOpts; master?: SlotOpts; lastCommandNo?: number } = {}): GameState {
  const master = slot(0, opts.master);
  const target = slot(1, opts.target);
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 0 },
    master,
    charas: { 1: target },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: {} as GameState["readOnlyMetadata"],
    ...(opts.lastCommandNo !== undefined
      ? { training: { lastCommandNo: opts.lastCommandNo } as unknown as GameState["training"] }
      : {}),
  } as GameState;
}

describe("resolveCommandDisplayName — H-state variants", () => {
  it("falls through to the static name when upstream has no dynamic branch", () => {
    expect(resolveCommandDisplayName(6, state(), 1)).toBeUndefined();
    expect(resolveCommandDisplayName(5, state(), 1)).toBeUndefined();
    expect(resolveCommandDisplayName(0, state(), 1)).toBeUndefined();
  });

  it("asks the standing-sex predicate for the position commands", () => {
    // No futon/bath/open place → upstream's IS_STANDING_SEX is true.
    expect(resolveCommandDisplayName(60, state(), 1)).toBe("对面立位");
    expect(resolveCommandDisplayName(62, state(), 1)).toBe("对面立位肛交");
    expect(resolveCommandDisplayName(67, state(), 1)).toBe("火车便当式");
    expect(resolveCommandDisplayName(130, state(), 1)).toBe("被对面立位");
  });

  it("keeps the plain name during sleep sex (CFLAG:イタズラ == 2)", () => {
    const s = state({ master: { cflag: { [CFLAG_ID.恶作剧]: 2 } } });
    expect(resolveCommandDisplayName(60, s, 1)).toBeUndefined();
  });

  it("names the toy commands 解除 while the toy is equipped", () => {
    const bare = state();
    expect(resolveCommandDisplayName(42, bare, 1)).toBeUndefined();
    const equipped = state({ target: { tequip: { [TEQUIP_ID.陰蒂夾]: 1 } } });
    expect(resolveCommandDisplayName(42, equipped, 1)).toBe("解除阴蒂夹");
    const vibrator = state({ target: { tequip: { [TEQUIP_ID.振動棒]: 1 } } });
    expect(resolveCommandDisplayName(44, vibrator, 1)).toBe("解除振动棒");
  });

  it("switches 抜く to the Ｖ/Ａ branch that is actually inserted", () => {
    const v = state({ target: { tequip: { [TEQUIP_ID.Ｖ接触部位]: 1 } } });
    expect(resolveCommandDisplayName(26, v, 1)).toBe("拔出");
    const a = state({ target: { tequip: { [TEQUIP_ID.Ａ接触部位]: 1 } } });
    expect(resolveCommandDisplayName(26, a, 1)).toBe("拔出Ａ");
  });

  it("reflects kiss / shame / childish / bust states", () => {
    expect(
      resolveCommandDisplayName(19, state({ master: { tequip: { [TEQUIP_ID.継続接吻]: 1 } } }), 1),
    ).toBe("结束接吻");
    expect(
      resolveCommandDisplayName(186, state({ target: { tequip: { [TEQUIP_ID.羞耻PLAY]: 1 } } }), 1),
    ).toBe("结束羞耻PLAY");
    expect(
      resolveCommandDisplayName(100, state({ target: { talent: { [TALENT_ID.幼稚]: 1 } } }), 1),
    ).toBe("打屁屁");
    expect(
      resolveCommandDisplayName(82, state({ target: { talent: { [TALENT_ID.胸围]: -1 } } }), 1),
    ).toBe("贫乳侍奉");
    expect(resolveCommandDisplayName(82, state({ target: { talent: { [TALENT_ID.胸围]: 1 } } }), 1)).toBeUndefined();
  });

  it("names the condom removal and the prank-time 秘所愛撫 variant", () => {
    expect(
      resolveCommandDisplayName(50, state({ master: { tequip: { [TEQUIP_ID.避孕套]: 1 } } }), 1),
    ).toBe("摘掉避孕套");
    expect(resolveCommandDisplayName(15, state({ master: { cflag: { [CFLAG_ID.恶作剧]: 1 } } }), 1)).toBe(
      "私处爱抚",
    );
    expect(resolveCommandDisplayName(315, state({ master: { cflag: { [CFLAG_ID.恶作剧]: 1 } } }), 1)).toBe(
      "私处爱抚",
    );
  });

  it("shows COM315's clitoral caress name for female targets and shaft caress for male targets", () => {
    const female = state({ target: { talent: { [TALENT_ID.性別]: 1 } } });
    const male = state({ target: { talent: { [TALENT_ID.性別]: 2 } } });
    // Undefined selects the static TRAINNAME_TR label, クリ愛撫 → 阴蒂爱抚.
    expect(resolveCommandDisplayName(315, female, 1)).toBeUndefined();
    expect(resolveCommandDisplayName(315, male, 1)).toBe("肉棒爱抚");
  });

  it("handles the continuous-mode toggles from the target's equipment", () => {
    const sucking = state({ target: { tequip: { [TEQUIP_ID.吸乳头]: 1 } } });
    expect(resolveCommandDisplayName(11, sucking, 1)).toBe("停止持续吸乳头");
    expect(resolveCommandDisplayName(11, state(), 1)).toBeUndefined();
    const teasing = state({ target: { tequip: { [TEQUIP_ID.挑逗モード]: 1 } } });
    expect(resolveCommandDisplayName(826, teasing, 1)).toBe("结束挑逗");
  });

  it("uses the previous command only inside a session, and reads BASE:気力 for 360", () => {
    expect(resolveCommandDisplayName(302, state({ lastCommandNo: 305 }), 1)).toBe("掏耳朵");
    expect(resolveCommandDisplayName(302, state({ lastCommandNo: 300 }), 1)).toBeUndefined();
    expect(resolveCommandDisplayName(302, state(), 1)).toBeUndefined();
    expect(
      resolveCommandDisplayName(360, state({ master: { base: { [BASE_ID.気力]: 0 } } }), 1),
    ).toBe("任凭摆布");
  });

  it("stays safe with no state at all", () => {
    for (const no of [0, 11, 26, 42, 60, 82, 100, 186, 302, 360]) {
      expect(() => resolveCommandDisplayName(no)).not.toThrow();
      expect(resolveCommandDisplayName(no)).toBeUndefined();
    }
  });

  it("writes through the same accessor the handlers use", () => {
    const s = state();
    writeTequip(s.charas[1]!, TEQUIP_ID.陰蒂夾, 1);
    expect(resolveCommandDisplayName(42, s, 1)).toBe("解除阴蒂夹");
  });
});
