/**
 * calcExpressionCore — @CALC_EXPRESSION_CORE (QOL_IMAGE.ERB:1392-1530) L0-L4
 * deterministic port.
 */

import { describe, it, expect } from "vitest";
import { calcExpressionCore } from "../../../runtime/state/portrait-expression-core.js";
import {
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
  MARK_ID,
  PALAM_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";

function stateWithChara(seed: (c: ReturnType<typeof emptyCharaSlotState>) => void) {
  const s = buildEmptyGameState();
  s.charas[1] = { charaNum: 1, callName: "灵梦", location: "神社:境内", state: emptyCharaSlotState() };
  seed(s.charas[1]!.state);
  return s;
}

describe("calcExpressionCore L0 — base emotion", () => {
  it("default normal", () => {
    const s = stateWithChara(() => {});
    expect(calcExpressionCore(s, 1).base).toBe("normal");
  });

  it("心情 == -1 → angry", () => {
    const s = stateWithChara((c) => { c.TALENT[TALENT_ID.心情] = -1; });
    expect(calcExpressionCore(s, 1).base).toBe("angry");
  });

  it("ブチギレ → angry", () => {
    const s = stateWithChara((c) => { c.CFLAG[CFLAG_ID.勃然大怒] = 1; });
    expect(calcExpressionCore(s, 1).base).toBe("angry");
  });

  it("心情 == 1 → smile", () => {
    const s = stateWithChara((c) => { c.TALENT[TALENT_ID.心情] = 1; });
    expect(calcExpressionCore(s, 1).base).toBe("smile");
  });

  it("爛醉 (TCVAR:泥酔) → smile", () => {
    const s = stateWithChara((c) => { c.TCVAR[TCVAR_ID.泥酔] = 1; });
    expect(calcExpressionCore(s, 1).base).toBe("smile");
  });

  it("情緒 >= MAXBASE*7/10 → smile", () => {
    const s = stateWithChara((c) => {
      c.MAXBASE[BASE_ID.情緒] = 1000;
      c.BASE[BASE_ID.情緒] = 700;
    });
    expect(calcExpressionCore(s, 1).base).toBe("smile");
  });
});

describe("calcExpressionCore L1 — adjustments", () => {
  it("反発刻印 → emotion-level drop (angry on hover)", () => {
    const s = stateWithChara((c) => { c.MARK[MARK_ID.反発刻印] = 1; });
    const r = calcExpressionCore(s, 1);
    // base stays normal, hover becomes angry (emotionLv -1).
    expect(r.base).toBe("normal");
    expect(r.hover).toBe("angry");
  });

  it("憤怒 >= 500 → angry", () => {
    const s = stateWithChara((c) => { c.BASE[BASE_ID.憤怒] = 500; });
    const r = calcExpressionCore(s, 1);
    expect(r.base).toBe("normal");
    expect(r.hover).toBe("angry");
  });

  it("嫉妬 + デート相手==chara + TARGET!=chara → forced angry", () => {
    const s = stateWithChara((c) => { c.TALENT[TALENT_ID.嫉妬] = 1; });
    s.flagStore[FLAG_ID.デート相手] = 1; // date partner IS chara 1
    s.turnContext = { tflags: {}, result: [], locals: [], frame: { actor: 0, target: 2, participants: [], commandNo: 300, sourceByChara: {}, nowExByChara: {}, args: [], results: [], roleAliases: {}, doubleMessageBlockedByChara: {} } };
    expect(calcExpressionCore(s, 1).base).toBe("angry");
  });
});

describe("calcExpressionCore L4 — special overrides", () => {
  it("TCVAR:発情 → lust", () => {
    const s = stateWithChara((c) => { c.TCVAR[TCVAR_ID.発情] = 1; });
    expect(calcExpressionCore(s, 1).base).toBe("lust");
  });

  it("睡眠 → sleep", () => {
    const s = stateWithChara((c) => { c.CFLAG[CFLAG_ID.睡眠] = 1; });
    expect(calcExpressionCore(s, 1).base).toBe("sleep");
  });

  it("诶嘿嘿 + 欲情>=7 → トロ顔 unavailable → normal (degraded)", () => {
    const s = stateWithChara((c) => {
      c.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
      c.PALAM[PALAM_ID.欲情] = 10000; // level >= 7
    });
    expect(calcExpressionCore(s, 1).base).toBe("normal");
  });
});
