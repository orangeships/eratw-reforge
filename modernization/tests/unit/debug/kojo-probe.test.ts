/**
 * kojo-probe — the 角色数值调试面板 backing harness (gate read/patch).
 */
import { describe, it, expect } from "vitest";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { ABL_ID, CFLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import {
  readCharaGates,
  patchCharaGates,
  readMasterDebugAbilities,
  patchMasterDebugAbilities,
} from "../../../runtime/debug/kojo-probe.js";

function withChara(charaNum = 1) {
  const state = buildSeededGameState();
  state.charas[charaNum] = {
    charaNum,
    location: "神社",
    callName: "灵梦",
    state: {
      CFLAG: {}, TALENT: {}, ABL: {}, EXP: {}, BASE: {}, MAXBASE: {},
      TCVAR: {}, EQUIP: {}, TEQUIP: {}, SOURCE: {}, JUEL: {}, PALAM: {},
      STAIN: {}, MARK: {}, ITEMSLOT: {}, NOWEX: {},
    } as never,
  };
  return state;
}

describe("kojo-probe — gate read/patch (5 relationship stats)", () => {
  it("readCharaGates reflects patchCharaGates (信頼度/好感度/親密/従順/欲望)", () => {
    const s = withChara(1);
    patchCharaGates(s, 1, { 信頼度: 900, 好感度: 5000, 親密: 7, 従順: 3, 欲望: 4 });
    expect(readCharaGates(s, 1)).toEqual({ 信頼度: 900, 好感度: 5000, 親密: 7, 従順: 3, 欲望: 4 });
  });
  it("partial patch keeps the rest; maps to the real CFLAG/ABL ids", () => {
    const s = withChara(1);
    patchCharaGates(s, 1, { 信頼度: 900, 好感度: 5000, 親密: 7, 従順: 3, 欲望: 4 });
    patchCharaGates(s, 1, { 好感度: 100 });
    expect(readCharaGates(s, 1).好感度).toBe(100);
    expect(readCharaGates(s, 1).親密).toBe(7);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.信頼度]).toBe(900);
    expect(s.charas[1]!.state.ABL[ABL_ID.欲望]).toBe(4);
  });
});

describe("kojo-probe — master daily ability debug", () => {
  it("reads and patches only the supported master abilities and gathering talent", () => {
    const s = withChara(1);
    patchMasterDebugAbilities(s, { 教养: 4, 战斗能力: 5, 料理技能: 2, 采集Lv: 3 });
    expect(readMasterDebugAbilities(s)).toMatchObject({ 教养: 4, 战斗能力: 5, 料理技能: 2, 采集Lv: 3 });
    expect(s.charas[1]!.state.ABL[ABL_ID.教養] ?? 0).toBe(0);
    expect(s.charas[1]!.state.TALENT[TALENT_ID.採集Lv] ?? 0).toBe(0);
  });

  it("clamps debug values to the supported 0..5 range", () => {
    const s = withChara(1);
    patchMasterDebugAbilities(s, { 清扫技能: -4, 音乐技能: 99, 采集Lv: 99 });
    expect(readMasterDebugAbilities(s)).toMatchObject({ 清扫技能: 0, 音乐技能: 5, 采集Lv: 5 });
  });
});
