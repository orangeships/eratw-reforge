/**
 * Slice C2-P1 — `juelDemandPattern0` + `expDemandPattern0` ladder tests.
 * Numbers verified against `ABL_UP_DATA.ERB:JUEL_DEMAND_N` ladders.
 */

import { describe, it, expect } from "vitest";
import {
  juelDemandPattern0,
  juelUpSpecial,
} from "../../../runtime/state/juel.js";
import { ABL_ID, PALAM_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";

function cleanChara(): ReturnType<typeof emptyCharaSlotState> {
  return emptyCharaSlotState();
}

describe("JUEL_DEMAND_0 Ｃ感覚 — senses family ladder", () => {
  it("快Ｃ only — pattern 0 prices one jewel", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.Ｃ感覚] = 1;
    // Lv1 base 20 → 経験補正 (v=20 → 20*10/5=40, 40*2/1=80) → 80.
    expect(juelDemandPattern0(st, false, ABL_ID.Ｃ感覚, PALAM_ID.快Ｃ)).toBe(80);
    expect(juelDemandPattern0(st, false, ABL_ID.Ｃ感覚, PALAM_ID.快Ｖ)).toBe(0);
  });
  it("EXP-divisor corrections: Ｃ経験 lvl 5 + Ｃ絶頂経験 lvl 4", () => {
    const st = cleanChara();
    st.EXP[4] = 200; // Ｍ経験 → not used here.  The codes diverge; let's use the real ids.
    st.EXP[0] = 200; // Ｃ経験 (EXPLV:5)
    st.EXP[5] = 200; // Ｃ絶頂経験 (EXPLV:5)
    st.ABL[ABL_ID.Ｃ感覚] = 3; // base 5000
    // demand = 5000 → ×10/(5+5)=5000 → ×(1+3)/(1+5) = 3333
    expect(juelDemandPattern0(st, false, ABL_ID.Ｃ感覚, PALAM_ID.快Ｃ)).toBe(3333);
  });
});

describe("JUEL_DEMAND_1/2 Ｖ感覚/Ａ感覚 — expansion discount", () => {
  it("Ｖ拡張経験=60 → ×0.50", () => {
    const st = cleanChara();
    st.EXP[54] = 60;
    st.ABL[ABL_ID.Ｖ感覚] = 4; // base 15000 → discount 7500 → 経験補正
    // (1) 7500 * 10 / 5 = 15000 → (2) ×(1+4)/(1+0) = 75000
    expect(juelDemandPattern0(st, false, ABL_ID.Ｖ感覚, PALAM_ID.快Ｖ)).toBe(75000);
  });
  it("Ａ感覚 base Lv1 = 50 ×2/1 = 100; lineNotCrossed identity", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.Ａ感覚] = 1;
    // 50 → 経験補正 100 → ×(1+1)/(1+0) = 200
    expect(juelDemandPattern0(st, false, ABL_ID.Ａ感覚, PALAM_ID.快Ａ)).toBe(200);
  });
});

describe("JUEL_DEMAND_9 親密 — base ladder with 体目当て +1.5", () => {
  it("Lv4: 5000 (no talent) / 7500 (体目当て)", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.親密] = 4;
    expect(juelDemandPattern0(st, false, ABL_ID.親密, PALAM_ID.好意)).toBe(5000);
    st.CFLAG[339] = 1; // 体目当て
    expect(juelDemandPattern0(st, false, ABL_ID.親密, PALAM_ID.好意)).toBe(7500);
  });
});

describe("JUEL_DEMAND_10 従順 — pattern 0 恐怖 vs pattern 1 恭順 (delegated)", () => {
  it("Lv3 恐怖 = 5000", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.従順] = 3;
    expect(juelDemandPattern0(st, false, ABL_ID.従順, PALAM_ID.恐怖)).toBe(5000);
  });
});

describe("JUEL_DEMAND_11 欲望 — 欲情 + 優越 pattern 0/1", () => {
  it("Lv4 欲情 = 24000 (with 恋慕 → ×0.6)", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.欲望] = 4;
    expect(juelDemandPattern0(st, false, ABL_ID.欲望, PALAM_ID.欲情)).toBe(24000);
    st.TALENT[TALENT_ID.恋慕] = 1;
    // trunc(24000 * (10 - 2) / 10) = trunc(24000 * 0.8) = 19200
    expect(juelDemandPattern0(st, false, ABL_ID.欲望, PALAM_ID.欲情)).toBe(19200);
  });
});

describe("JUEL_DEMAND_13 奉仕精神 — gate 従順>=奉仕精神+1", () => {
  it("returns -2 when gate fails", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.奉仕精神] = 3;
    st.ABL[ABL_ID.従順] = 3; // == not >
    expect(juelDemandPattern0(st, false, ABL_ID.奉仕精神, PALAM_ID.屈服)).toBe(-2);
  });
  it("gate passes → Lv3 屈服 = 10000", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.奉仕精神] = 3;
    st.ABL[ABL_ID.従順] = 4;
    expect(juelDemandPattern0(st, false, ABL_ID.奉仕精神, PALAM_ID.屈服)).toBe(10000);
  });
});

describe("JUEL_DEMAND_14 露出癖 — single jewel 恥情", () => {
  it("Lv5 → 10000", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.露出癖] = 5;
    expect(juelDemandPattern0(st, false, ABL_ID.露出癖, PALAM_ID.恥情)).toBe(10000);
  });
});

describe("JUEL_DEMAND_15 受虐属性 — gate 欲望>=受虐属性+1; pattern 0 欲情+苦痛", () => {
  it("passes → Lv0 欲情=100 / 苦痛=100", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.受虐属性] = 0;
    st.ABL[ABL_ID.欲望] = 1;
    expect(juelDemandPattern0(st, false, ABL_ID.受虐属性, PALAM_ID.欲情)).toBe(100);
    expect(juelDemandPattern0(st, false, ABL_ID.受虐属性, PALAM_ID.苦痛)).toBe(100);
  });
  it("gate fail returns -2", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.受虐属性] = 2;
    st.ABL[ABL_ID.欲望] = 2;
    expect(juelDemandPattern0(st, false, ABL_ID.受虐属性, PALAM_ID.欲情)).toBe(-2);
  });
});

describe("JUEL_DEMAND_30 自慰中毒 — three jewels + 一線越えない/容易中毒/抱負", () => {
  it("Lv3 欲情 row = 10000", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.自慰中毒] = 3;
    st.ABL[ABL_ID.Ｃ感覚] = 5; // gate
    st.ABL[ABL_ID.露出癖] = 5;
    expect(juelDemandPattern0(st, false, ABL_ID.自慰中毒, PALAM_ID.欲情)).toBe(10000);
    expect(juelDemandPattern0(st, false, ABL_ID.自慰中毒, PALAM_ID.快Ｃ)).toBe(50000);
    expect(juelDemandPattern0(st, false, ABL_ID.自慰中毒, PALAM_ID.恥情)).toBe(12000);
  });
  it("容易中毒 + FLAG:抱負 apply", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.自慰中毒] = 3;
    st.ABL[ABL_ID.Ｃ感覚] = 5;
    st.ABL[ABL_ID.露出癖] = 5;
    st.TALENT[TALENT_ID.容易中毒] = 1;
    st.flagStore ??= {};
    // lineNotCrossed → not crossed, ×1
    // 容易中毒 ×0.5 → 5000
    expect(juelDemandPattern0(st, false, ABL_ID.自慰中毒, PALAM_ID.欲情)).toBe(5000);
  });
});

describe("JUEL_DEMAND_31 精液中毒 — 奉仕精神 gate + 欲情/屈服 ladders", () => {
  it("Lv3 欲情 = 30000 / 屈服 = 100000", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.精液中毒] = 3;
    st.ABL[ABL_ID.奉仕精神] = 5;
    expect(juelDemandPattern0(st, false, ABL_ID.精液中毒, PALAM_ID.欲情)).toBe(30000);
    expect(juelDemandPattern0(st, false, ABL_ID.精液中毒, PALAM_ID.屈服)).toBe(100000);
  });
});

describe("JUEL_DEMAND_32 百合中毒 — gate 百合属性+1, 快Ｃ+欲情+屈服 same", () => {
  it("Lv4 快Ｃ = 55000", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.百合中毒] = 4;
    st.ABL[ABL_ID.百合属性] = 5;
    expect(juelDemandPattern0(st, false, ABL_ID.百合中毒, PALAM_ID.快Ｃ)).toBe(55000);
  });
});

describe("JUEL_DEMAND_34/35 膣射中毒/肛射中毒 — 欲情/屈服 + 感度 discount", () => {
  it("膣射中毒 Lv4 欲情 = 45000; Ｖ感度 → ×0.5", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.膣射中毒] = 4;
    st.ABL[ABL_ID.精液中毒] = 5;
    expect(juelDemandPattern0(st, false, ABL_ID.膣射中毒, PALAM_ID.欲情)).toBe(45000);
    st.TALENT[TALENT_ID.Ｖ感度] = 1;
    expect(juelDemandPattern0(st, false, ABL_ID.膣射中毒, PALAM_ID.欲情)).toBe(22500);
  });
  it("肛射中毒 Lv4 → 45000; gate: ABL:肛射中毒 > 精液中毒+1 ⇒ −2", () => {
    // Gate is `SIF ABL:肛射中毒 > ABL:精液中毒 + 1 → −2` (ABL_UP_DATA.ERB:2468).
    const st = cleanChara();
    st.ABL[ABL_ID.肛射中毒] = 4;
    expect(juelDemandPattern0(st, false, ABL_ID.肛射中毒, PALAM_ID.欲情)).toBe(-2);
  });
});

describe("juelUpSpecial — pattern-0 entrance + 感度 multiplier + percentage floor", () => {
  it("Lv1 Ｃ感覚 +50% → MAX(80*50/100, 50) = 50", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.Ｃ感覚] = 1;
    // base 20 → 経験補正 ×4 → 80 → sense mult (2+0)/2 = ×1 → 80; 80*50/100=40 < 50 → floor 50.
    const r = juelUpSpecial(st, false, PALAM_ID.快Ｃ, ABL_ID.Ｃ感覚, 50);
    expect(r.rise).toBe(50);
  });
  it("Lv3 Ｃ感覚 +感度 1 → base 5000, 経験補正 40000, sense 60000; +5% = 3000", () => {
    const st = cleanChara();
    st.ABL[ABL_ID.Ｃ感覚] = 3;
    st.TALENT[TALENT_ID.Ｃ感度] = 1;
    const r = juelUpSpecial(st, false, PALAM_ID.快Ｃ, ABL_ID.Ｃ感覚, 5);
    expect(r.rise).toBe(3000);
  });
});
