/**
 * 精液残留子系统 — 沉积 + 夜结算消费端（浓厚精液机制的执行端）。
 * 期望数值手算自上游：
 *   - 射精量  = SOURCE_射精確定後処理.ERB:28-33（SHOOTINGSTAR==0）
 *   - 沉积    = :264-272
 *   - 夜结算  = AFTERTRA.ERB:44-260（残留 JUEL 伤害 / 中毒升级 / 精愛味覚 / JYCL）
 */

import { describe, it, expect } from "vitest";
import {
  depositEjaculate,
  ejaculateAmount,
  runSemenResidueSettlement,
} from "../../../runtime/world/semen-residue.js";
import { juelOf } from "../../../runtime/state/juel.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EX_ID,
  PALAM_ID,
  TALENT_ID,
} from "../../../runtime/state/settlement.js";
import {
  emptyCharaSlotState,
  type GameState,
  type CharaSlot,
} from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function makeChara(charaNum: number, name = `角色${charaNum}`): CharaSlot {
  return {
    charaNum,
    callName: name,
    location: "人間之里:長屋前",
    homeLocation: "人間之里:長屋前",
    state: emptyCharaSlotState(),
  };
}

function makeState(npcs: CharaSlot[]): GameState {
  const charas: Record<number, CharaSlot> = {};
  for (const c of npcs) charas[c.charaNum] = c;
  return {
    time: { tickValue: 1440 + 480, dayIndex: 1, hourOfDay: 8, date: 2, season: 1 },
    master: {
      charaNum: 0,
      callName: "主人公",
      location: "神社:居間",
      homeLocation: "神社:居間",
      state: emptyCharaSlotState(),
    },
    charas,
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

const NOW = () => 1_700_000_000_000;

describe("ejaculateAmount (SOURCE_射精確定後処理.ERB:28-33)", () => {
  it("射精=1000, Ｃ感覚=10 → c=15, step1=trunc(666/100)=6, amount=trunc(60/15)=4", () => {
    const st = emptyCharaSlotState();
    st.BASE[BASE_ID.射精] = 1000;
    st.ABL[ABL_ID.Ｃ感覚] = 10;
    expect(ejaculateAmount(st)).toBe(4);
  });

  it("射精=0 → 0", () => {
    expect(ejaculateAmount(emptyCharaSlotState())).toBe(0);
  });
});

describe("depositEjaculate (SOURCE_射精確定後処理.ERB:264-272)", () => {
  it("膣内中出し: 写入 EX 残留/精液残量/累計/捐赠者标记/捐赠者累計", () => {
    const state = makeState([makeChara(1)]);
    state.master.state.BASE[BASE_ID.射精] = 1000;
    state.master.state.ABL[ABL_ID.Ｃ感覚] = 10; // amount = 4
    depositEjaculate(state, {
      sender: 0,
      receiver: 1,
      site: 1,
      amount: ejaculateAmount(state.master.state),
    });
    const recv = state.charas[1]!.state;
    expect(recv.EX[EX_ID.膣内精液]).toBe(4);
    expect(recv.EX[EX_ID.精液残量]).toBe(4);
    expect(recv.CFLAG[CFLAG_ID.累計膣内精液]).toBe(4);
    expect(recv.CFLAG[CFLAG_ID.累計精浴]).toBe(4);
    expect(recv.CFLAG[3000 + 0]).toBe(4); // 捐赠者=MASTER 残留标记
    expect(recv.CFLAG[2000 + 0]).toBe(4); // 妊娠判定用捐赠者 ledger
    expect(state.master.state.CFLAG[CFLAG_ID.累計膣内射精]).toBe(4);
  });

  it("肛門中出し: 走 肛門内精液/アナル精液残量/累計肛門/3500+ 段", () => {
    const state = makeState([makeChara(1)]);
    depositEjaculate(state, { sender: 0, receiver: 1, site: 2, amount: 7 });
    const recv = state.charas[1]!.state;
    expect(recv.EX[EX_ID.肛門内精液]).toBe(7);
    expect(recv.EX[EX_ID.アナル精液残量]).toBe(7);
    expect(recv.CFLAG[CFLAG_ID.累計肛門精液]).toBe(7);
    expect(recv.CFLAG[3500 + 0]).toBe(7);
    // 肛門 CASE 不写 累計膣内射精
    expect(state.master.state.CFLAG[CFLAG_ID.累計膣内射精]).toBeUndefined();
  });
});

describe("runSemenResidueSettlement (AFTERTRA.ERB:44-260)", () => {
  it("射精 flag 清理 + 心情清零 + EX 残留当夜清零", () => {
    const state = makeState([makeChara(1)]);
    const recv = state.charas[1]!.state;
    recv.CFLAG[CFLAG_ID.膣内射精] = 1;
    recv.CFLAG[CFLAG_ID.肛門射精] = 1;
    recv.CFLAG[CFLAG_ID.口内精液] = 1;
    recv.CFLAG[CFLAG_ID.脸上精液] = 1;
    recv.CFLAG[CFLAG_ID.手上精液] = 1;
    recv.CFLAG[CFLAG_ID.没穿内裤] = 1;
    recv.TALENT[TALENT_ID.心情] = 3;
    recv.EX[EX_ID.膣内精液] = 500;
    recv.EX[EX_ID.精液残量] = 500;

    runSemenResidueSettlement(state, { now: NOW });

    expect(recv.CFLAG[CFLAG_ID.膣内射精]).toBe(0);
    expect(recv.CFLAG[CFLAG_ID.肛門射精]).toBe(0);
    expect(recv.CFLAG[CFLAG_ID.口内精液]).toBe(0);
    expect(recv.CFLAG[CFLAG_ID.脸上精液]).toBe(0);
    expect(recv.CFLAG[CFLAG_ID.手上精液]).toBe(0);
    expect(recv.CFLAG[CFLAG_ID.没穿内裤]).toBe(0);
    expect(recv.TALENT[TALENT_ID.心情]).toBe(0);
    expect(recv.EX[EX_ID.膣内精液]).toBe(0);
    expect(recv.EX[EX_ID.精液残量]).toBe(0);
  });

  it("残留>200 → JUEL:屈服/欲情 = LOCAL:1*(膣射中毒+1)*残留 (中毒0 → LOCAL:1=5)", () => {
    const state = makeState([makeChara(1)]);
    const recv = state.charas[1]!.state;
    recv.EX[EX_ID.膣内精液] = 500; // 5*(0+1)*500 = 2500/珠
    runSemenResidueSettlement(state, { now: NOW });
    expect(juelOf(recv, PALAM_ID.屈服)).toBe(2500);
    expect(juelOf(recv, PALAM_ID.欲情)).toBe(2500);
  });

  it("残留≤200 不触发伤害（残留不>200 时 JUEL 不动）", () => {
    const state = makeState([makeChara(1)]);
    const recv = state.charas[1]!.state;
    recv.EX[EX_ID.膣内精液] = 200;
    runSemenResidueSettlement(state, { now: NOW });
    expect(juelOf(recv, PALAM_ID.屈服)).toBe(0);
    expect(juelOf(recv, PALAM_ID.欲情)).toBe(0);
  });

  it("SEMEN_POISON_PLUS: 捐赠者持濃厚精液 → 伤害翻倍", () => {
    const state = makeState([makeChara(1)]);
    state.master.state.TALENT[TALENT_ID.濃厚精液] = 1;
    const recv = state.charas[1]!.state;
    recv.CFLAG[3000 + 0] = 1; // MASTER 捐赠标记
    recv.EX[EX_ID.膣内精液] = 500; // 5*2*(0+1)*500 = 5000/珠
    runSemenResidueSettlement(state, { now: NOW });
    expect(juelOf(recv, PALAM_ID.屈服)).toBe(5000);
    expect(juelOf(recv, PALAM_ID.欲情)).toBe(5000);
  });

  it("精液中毒 1-5 级升级: 累計≥3000/5000/10000/15000/20000 ×(10-2*容易中毒)/10", () => {
    // 一级: 累計精浴=3000, 中毒=0
    const state1 = makeState([makeChara(1)]);
    const r1 = state1.charas[1]!.state;
    r1.CFLAG[CFLAG_ID.累計精浴] = 3000;
    runSemenResidueSettlement(state1, { now: NOW });
    expect(r1.ABL[ABL_ID.精液中毒]).toBe(1);

    // 二级: 中毒=1, 累計≥5000
    const state2 = makeState([makeChara(1)]);
    const r2 = state2.charas[1]!.state;
    r2.ABL[ABL_ID.精液中毒] = 1;
    r2.CFLAG[CFLAG_ID.累計精浴] = 5000;
    runSemenResidueSettlement(state2, { now: NOW });
    expect(r2.ABL[ABL_ID.精液中毒]).toBe(2);

    // 五级: 中毒=4, 累計≥20000
    const state5 = makeState([makeChara(1)]);
    const r5 = state5.charas[1]!.state;
    r5.ABL[ABL_ID.精液中毒] = 4;
    r5.CFLAG[CFLAG_ID.累計精浴] = 20000;
    runSemenResidueSettlement(state5, { now: NOW });
    expect(r5.ABL[ABL_ID.精液中毒]).toBe(5);
  });

  it("容易中毒=1 时阈值按 ×(10-2)/10 降低", () => {
    const state = makeState([makeChara(1)]);
    const recv = state.charas[1]!.state;
    recv.TALENT[TALENT_ID.容易中毒] = 1;
    recv.CFLAG[CFLAG_ID.累計精浴] = 2400; // trunc(3000*8/10)=2400 → 恰好达标一级
    runSemenResidueSettlement(state, { now: NOW });
    expect(recv.ABL[ABL_ID.精液中毒]).toBe(1);
  });

  it("精愛味覚: 累計精飲 > 10000×(10-2*容易中毒)/10 且未获得", () => {
    const state = makeState([makeChara(1)]);
    const recv = state.charas[1]!.state;
    recv.CFLAG[CFLAG_ID.累計精飲] = 10001;
    runSemenResidueSettlement(state, { now: NOW });
    expect(recv.TALENT[TALENT_ID.精愛味覚]).toBe(1);
  });

  it("膣射中毒升级: 精液中毒≥5 且 累計膣内精液>3000*膣射中毒×(10-2e)/10 且 残留>200", () => {
    const state = makeState([makeChara(1)]);
    const recv = state.charas[1]!.state;
    recv.ABL[ABL_ID.精液中毒] = 5;
    recv.CFLAG[CFLAG_ID.累計膣内精液] = 1; // > 3000*0 = 0
    recv.EX[EX_ID.膣内精液] = 300; // > 200
    runSemenResidueSettlement(state, { now: NOW });
    expect(recv.ABL[ABL_ID.膣射中毒]).toBe(1);
  });

  it("JYCL 未建模(默认0): 捐赠者残留标记与子宮内精子当夜清零", () => {
    const state = makeState([makeChara(1)]);
    const recv = state.charas[1]!.state;
    recv.CFLAG[3000 + 0] = 123;
    recv.CFLAG[3500 + 0] = 456;
    recv.CFLAG[CFLAG_ID.子宮内精子] = 999;
    runSemenResidueSettlement(state, { now: NOW });
    expect(recv.CFLAG[3000 + 0]).toBe(0);
    expect(recv.CFLAG[3500 + 0]).toBe(0);
    expect(recv.CFLAG[CFLAG_ID.子宮内精子]).toBe(0);
  });
});
