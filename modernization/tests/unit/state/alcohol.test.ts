/**
 * Phase 7.5 (§3E follow-up) — `alcohol.ts` (酒/飲酒 subsystem), parallel to
 * `dish.test.ts`. Pins the @酒データ{N} registry values, @DRUNKEN (central
 * 酒耐性 mult + 一夜奇稻田 exemption + master 醒酒药 divisor + MAXBASE cap),
 * @ALCOHOL_TASTE, @EFFECT_酒データ (甜酒/药酒 flat RECOVER), and the
 * @COM332_1 SOURCE assembly. All numbers hand-computed against
 * `酒関連.ERB` + `COMF332.ERB` (zeroRng → RAND:max = 0).
 */

import { describe, it, expect } from "vitest";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
  SOURCE_ID,
  TCVAR_ID,
  TALENT_ID,
} from "../../../runtime/state/settlement.js";
import { TFLAG_ID, getTflag, setTflag } from "../../../runtime/state/tflag.js";
import {
  alcoholName,
  alcoholTaste,
  applyAlcoholEffect,
  canDrink,
  computeDrinkSources,
  drunken,
  drinkableAlcoholIds,
  firstDrinkableAlcohol,
  isAlcohol,
  sakeIncrease,
  syncDrunkenness,
  type AlcoholRng,
} from "../../../runtime/state/alcohol.js";
import { addItem } from "../../../runtime/state/items.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

const zeroRng: AlcoholRng = { int: () => 0 };

/** Seed an NPC slot at charaNum with optional TALENT/ABL/CFLAG overrides. */
function seedNpc(
  state: ReturnType<typeof buildEmptyGameState>,
  charaNum: number,
  opts: {
    酒耐性?: number;
    神霊?: number;
    調合知識?: number;
    薬毒耐性?: number;
    教養?: number;
    体型?: number;
    不會喝酒?: number;
  } = {},
) {
  const st = emptyCharaSlotState();
  if (opts.酒耐性 !== undefined) st.TALENT[TALENT_ID.酒耐性] = opts.酒耐性;
  if (opts.神霊) st.TALENT[TALENT_ID.神霊] = opts.神霊;
  if (opts.調合知識) st.TALENT[TALENT_ID.調合知識] = 1;
  if (opts.薬毒耐性) st.TALENT[TALENT_ID.薬毒耐性] = 1;
  if (opts.教養) st.ABL[ABL_ID.教養] = opts.教養;
  if (opts.体型 !== undefined) st.TALENT[TALENT_ID.体型] = opts.体型;
  if (opts.不會喝酒 !== undefined) st.CFLAG[CFLAG_ID.不會喝酒] = opts.不會喝酒;
  st.MAXBASE[BASE_ID.酒気] = 1000;
  state.charas[charaNum] = { charaNum, location: "神社:居間", state: st };
  return state;
}

describe("state/alcohol — registry (@酒データ{N})", () => {
  it("isAlcohol / alcoholName for the encoded subset", () => {
    for (const id of [51, 52, 53, 54, 55, 56, 58, 59, 513]) {
      expect(isAlcohol(id)).toBe(true);
    }
    expect(isAlcohol(404)).toBe(false);
    expect(alcoholName(51)).toBe("浊酒");
    expect(alcoholName(513)).toBe("一夜奇稻田");
  });

  it("FARM-BREW B4: the brewed terminals (560-592) are all drinkable", () => {
    const brewed: [number, string][] = [
      [560, "烧酒"], [561, "蜂蜜酒"], [563, "莓子酒"], [566, "黑朗姆酒"],
      [573, "白兰地XO"], [578, "吟酿酒"], [580, "古酒"], [585, "贵酿古酒"],
      [586, "三增酒"], [589, "木通果酒"], [592, "苦艾酒"],
    ];
    for (const [id, name] of brewed) {
      expect(isAlcohol(id), `${id}`).toBe(true);
      expect(alcoholName(id)).toBe(name);
    }
  });

  it("brewed 酒気/TASTE hand-checks (酒耐性=0, zeroRng)", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    // 烧酒 560: 700+RAND:300=700; TASTE 酒耐性<2 → 8.
    expect(sakeIncrease(s, 1, 560, zeroRng)).toBe(700);
    expect(alcoholTaste(s, 1, 560)).toBe(8);
    // 苦艾酒 592: 1100+RAND:200=1100; TASTE 酒耐性<2 → 1.
    expect(sakeIncrease(s, 1, 592, zeroRng)).toBe(1100);
    expect(alcoholTaste(s, 1, 592)).toBe(1);
    // 黑朗姆酒 566: 900; TASTE 酒耐性<1 → 1.
    expect(alcoholTaste(s, 1, 566)).toBe(1);
    // 贵酿古酒 585 with 教養>=3: base(酒耐性=0 → <1 arm → 20) +10 = 30.
    const edu = seedNpc(buildEmptyGameState(), 1, { 教養: 3 });
    expect(alcoholTaste(edu, 1, 585)).toBe(30);
    // 木通果酒 589 with 採集Lv>=3 → 25.
    const forager = seedNpc(buildEmptyGameState(), 1);
    forager.charas[1]!.state.TALENT[TALENT_ID.採集Lv] = 3;
    expect(alcoholTaste(forager, 1, 589)).toBe(25);
  });

  it("sakeIncrease + alcoholTaste for 酒耐性=0 (zeroRng)", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    // @酒データ51 浊酒: 300+RAND:100=300; TASTE 酒耐性>0? no → 10.
    expect(sakeIncrease(s, 1, 51, zeroRng)).toBe(300);
    expect(alcoholTaste(s, 1, 51)).toBe(10);
    // @酒データ52 清酒: 400+RAND:300=400; TASTE 酒耐性<0? no → 15.
    expect(sakeIncrease(s, 1, 52, zeroRng)).toBe(400);
    expect(alcoholTaste(s, 1, 52)).toBe(15);
    // @酒データ53 鬼杀酒 (non-鬼): 300; TASTE 酒耐性<=0 → 5.
    expect(sakeIncrease(s, 1, 53, zeroRng)).toBe(300);
    expect(alcoholTaste(s, 1, 53)).toBe(5);
    // @酒データ54 红酒: 200+RAND:300=200; TASTE 10.
    expect(sakeIncrease(s, 1, 54, zeroRng)).toBe(200);
    expect(alcoholTaste(s, 1, 54)).toBe(10);
    // @酒データ55 神酒: 300+RAND:600=300; TASTE (no 神霊, 酒耐性=0) → 10.
    expect(sakeIncrease(s, 1, 55, zeroRng)).toBe(300);
    expect(alcoholTaste(s, 1, 55)).toBe(10);
    // @酒データ56 甜酒 (酒耐性=0): sake=1; TASTE 10.
    expect(sakeIncrease(s, 1, 56, zeroRng)).toBe(1);
    expect(alcoholTaste(s, 1, 56)).toBe(10);
    // @酒データ58 蒸馏酒 (酒耐性=0): 700; TASTE <2 → 9.
    expect(sakeIncrease(s, 1, 58, zeroRng)).toBe(700);
    expect(alcoholTaste(s, 1, 58)).toBe(9);
    // @酒データ59 药酒 (酒耐性=0, no special): 200; TASTE 9.
    expect(sakeIncrease(s, 1, 59, zeroRng)).toBe(200);
    expect(alcoholTaste(s, 1, 59)).toBe(9);
    // @酒データ50 一夜奇稻田 (item 513, 酒耐性=0 target): 500; TASTE 25.
    expect(sakeIncrease(s, 1, 513, zeroRng)).toBe(500);
    expect(alcoholTaste(s, 1, 513)).toBe(25);
  });

  it("TASTE ladders branch on TALENT (神酒 神霊=30, 药酒 調合知識=20)", () => {
    const s = seedNpc(buildEmptyGameState(), 1, { 神霊: 1 });
    expect(alcoholTaste(s, 1, 55)).toBe(30); // 神酒 神霊 → 30
    const s2 = seedNpc(buildEmptyGameState(), 1, { 調合知識: 1 });
    expect(alcoholTaste(s2, 1, 59)).toBe(20); // 药酒 調合知識 → 20
    const s3 = seedNpc(buildEmptyGameState(), 1, { 教養: 3 });
    expect(alcoholTaste(s3, 1, 59)).toBe(20); // 药酒 教養>=3 → 20
  });

  it("ALCOHOL_TASTE adds TFLAG:口上特殊補正", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    setTflag(s, TFLAG_ID.口上特殊補正, 5);
    expect(alcoholTaste(s, 1, 51)).toBe(15); // 10 + 5
  });

  it("甜酒 酒耐性<=-1 → sake = 20+RAND:30 = 20 (zeroRng)", () => {
    const s = seedNpc(buildEmptyGameState(), 1, { 酒耐性: -1 });
    expect(sakeIncrease(s, 1, 56, zeroRng)).toBe(20);
    expect(alcoholTaste(s, 1, 56)).toBe(10); // 酒耐性>0? no → 10
  });
});

describe("state/alcohol — @DRUNKEN", () => {
  it("raises BASE:酒気 by sakeIncrease, capped at MAXBASE (浊酒 酒耐性=0)", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    drunken(s, 1, 51, zeroRng);
    expect(s.charas[1]!.state.BASE[BASE_ID.酒気]).toBe(300);
  });
  it("central 酒耐性=2 mult ×0.75 (浊酒)", () => {
    const s = seedNpc(buildEmptyGameState(), 1, { 酒耐性: 2 });
    drunken(s, 1, 51, zeroRng);
    expect(s.charas[1]!.state.BASE[BASE_ID.酒気]).toBe(225); // 300*0.75
  });
  it("central 酒耐性=-1 mult ×1.2 (浊酒)", () => {
    const s = seedNpc(buildEmptyGameState(), 1, { 酒耐性: -1 });
    drunken(s, 1, 51, zeroRng);
    expect(s.charas[1]!.state.BASE[BASE_ID.酒気]).toBe(360); // times(300,1.2)
  });
  it("central 酒耐性=-2 不會喝酒>=2 mult ×1.5", () => {
    const s = seedNpc(buildEmptyGameState(), 1, { 酒耐性: -2, 不會喝酒: 3 });
    drunken(s, 1, 51, zeroRng);
    expect(s.charas[1]!.state.BASE[BASE_ID.酒気]).toBe(450); // 300*1.5
  });
  it("一夜奇稻田 SKIPS the central mult (酒耐性=2 → no ×0.75)", () => {
    // data-fn gives 500 for 酒耐性=0; central mult skipped → 500.
    const s = seedNpc(buildEmptyGameState(), 1, { 酒耐性: 2 });
    // 酒耐性=2 in the data fn → ×1.7 → 850; central skipped → 850.
    drunken(s, 1, 513, zeroRng);
    expect(s.charas[1]!.state.BASE[BASE_ID.酒気]).toBe(850); // times(500,1.7)
  });
  it("MASTER divides by (1 + TFLAG:醒酒药)", () => {
    const s = buildEmptyGameState();
    s.master.state.MAXBASE[BASE_ID.酒気] = 1000;
    setTflag(s, TFLAG_ID.醒酒药, 1);
    drunken(s, 0, 51, zeroRng); // 300 / (1+1) = 150
    expect(s.master.state.BASE[BASE_ID.酒気]).toBe(150);
  });
  it("醒酒药 does NOT apply to non-master", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    setTflag(s, TFLAG_ID.醒酒药, 1);
    drunken(s, 1, 51, zeroRng); // 300 (no divisor for non-master)
    expect(s.charas[1]!.state.BASE[BASE_ID.酒気]).toBe(300);
  });
  it("caps at MAXBASE:酒気", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    s.charas[1]!.state.MAXBASE[BASE_ID.酒気] = 200;
    s.charas[1]!.state.BASE[BASE_ID.酒気] = 150;
    drunken(s, 1, 51, zeroRng); // 150 + 300 → capped 200
    expect(s.charas[1]!.state.BASE[BASE_ID.酒気]).toBe(200);
  });
  it("sets the gameplay drunk flag after crossing 80%", () => {
    const s = seedNpc(buildEmptyGameState(), 1, { 酒耐性: -2, 不會喝酒: 0 });
    s.charas[1]!.state.BASE[BASE_ID.酒気] = 801;
    const transitions = syncDrunkenness(s);
    expect(transitions).toEqual([{ charaNum: 1, kind: "became-drunk" }]);
    expect(s.charas[1]!.state.TCVAR[TCVAR_ID.泥酔]).toBe(1);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.不會喝酒]).toBe(-3);
  });
  it("clears the gameplay drunk flag below 40% when not in the intimate state", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    s.charas[1]!.state.TCVAR[TCVAR_ID.泥酔] = 1;
    s.charas[1]!.state.BASE[BASE_ID.酒気] = 399;
    expect(syncDrunkenness(s)).toEqual([{ charaNum: 1, kind: "recovered" }]);
    expect(s.charas[1]!.state.TCVAR[TCVAR_ID.泥酔]).toBe(0);
  });
});

describe("state/alcohol — @CAN_DRINK", () => {
  it("下戸 (酒耐性==-2) cannot drink", () => {
    const s = seedNpc(buildEmptyGameState(), 1, { 酒耐性: -2 });
    expect(canDrink(s, 1)).toBe(false);
  });
  it("too drunk (>= 2/3 MAXBASE) cannot drink", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    s.charas[1]!.state.BASE[BASE_ID.酒気] = 700; // 700 >= 666
    expect(canDrink(s, 1)).toBe(false);
  });
  it("sober non-下戸 can drink", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    expect(canDrink(s, 1)).toBe(true);
  });
});

describe("state/alcohol — @EFFECT_酒データ (flat RECOVER)", () => {
  it("甜酒 (56) recovers master+target 体力50/気力80", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    for (const slot of [s.master, s.charas[1]!]) {
      slot.state.MAXBASE[BASE_ID.体力] = 1000;
      slot.state.MAXBASE[BASE_ID.気力] = 1000;
      slot.state.BASE[BASE_ID.体力] = 50;
      slot.state.BASE[BASE_ID.気力] = 20;
    }
    applyAlcoholEffect(s, 1, 56);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(100); // 50+50
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(100); // 20+80
    expect(s.charas[1]!.state.BASE[BASE_ID.体力]).toBe(100);
    expect(s.charas[1]!.state.BASE[BASE_ID.気力]).toBe(100);
  });
  it("药酒 (59) recovers master+target 体力150/気力200", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    for (const slot of [s.master, s.charas[1]!]) {
      slot.state.MAXBASE[BASE_ID.体力] = 1000;
      slot.state.MAXBASE[BASE_ID.気力] = 1000;
      slot.state.BASE[BASE_ID.体力] = 0;
      slot.state.BASE[BASE_ID.気力] = 0;
    }
    applyAlcoholEffect(s, 1, 59);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(150);
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(200);
    expect(s.charas[1]!.state.BASE[BASE_ID.体力]).toBe(150);
    expect(s.charas[1]!.state.BASE[BASE_ID.気力]).toBe(200);
  });
  it("non-EFFECT alcohol (浊酒) recovers nothing", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    s.master.state.MAXBASE[BASE_ID.体力] = 1000;
    s.master.state.BASE[BASE_ID.体力] = 50;
    applyAlcoholEffect(s, 1, 51);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(50);
  });
});

describe("state/alcohol — firstDrinkableAlcohol (酒一覧表示 auto-pick)", () => {
  it("returns the lowest item id that is an alcohol with count>=1", () => {
    const s = buildEmptyGameState();
    addItem(s, 513, 1);
    addItem(s, 51, 2);
    addItem(s, 592, 1);
    expect(drinkableAlcoholIds(s)).toEqual([51, 513, 592]);
    expect(firstDrinkableAlcohol(s)).toBe(51);
  });
  it("returns null when no alcohol in inventory", () => {
    const s = buildEmptyGameState();
    addItem(s, 404, 1); // not an alcohol
    expect(firstDrinkableAlcohol(s)).toBe(null);
  });
});

describe("state/alcohol — @COM332_1 SOURCE assembly", () => {
  it("浊酒 酒耐性=0 従順=0 好感度=0 → 歓楽500 受動200 征服200, taste=10 no counter", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    const r = computeDrinkSources(s, 1, 51, zeroRng);
    expect(r.sources[SOURCE_ID.歓楽]).toBe(500);
    expect(r.sources[SOURCE_ID.受動]).toBe(200);
    expect(r.sources[SOURCE_ID.征服]).toBe(200);
    expect(r.taste).toBe(10);
    expect(r.trust).toBe(1); // 10/10
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.不會喝酒] ?? 0).toBe(0); // no change
    // DOWNBASE 気力 += 10 applied.
    expect(s.charas[1]!.state.BASE[BASE_ID.気力]).toBe(0); // was 0 → max(0,-10)=0
  });

  it("清酒 従順=5 好感度=1000 施虐=3 → 歓楽3174 受動1050 征服750 (taste=15)", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    const t = s.charas[1]!.state;
    t.ABL[ABL_ID.従順] = 5;
    t.ABL[ABL_ID.施虐属性] = 3;
    t.CFLAG[CFLAG_ID.好感度] = 1000;
    t.TALENT[TALENT_ID.心情] = 0;
    const r = computeDrinkSources(s, 1, 52, zeroRng);
    expect(r.sources[SOURCE_ID.歓楽]).toBe(3174); // (500+750+866)*15/10
    expect(r.sources[SOURCE_ID.受動]).toBe(1050); // 700*15/10
    expect(r.sources[SOURCE_ID.征服]).toBe(750); // 500*15/10
    expect(r.taste).toBe(15);
    // taste>=15 → 不會喝酒++ (0→1) + KIGEN_CHANGE(40,1) (zeroRng: 0<40 fires).
    expect(t.CFLAG[CFLAG_ID.不會喝酒]).toBe(1);
    expect(t.TALENT[TALENT_ID.心情]).toBe(1);
    expect(r.trust).toBe(1); // 15/10
  });

  it("一夜奇稻田 酒耐性=0 従順=0 → 歓楽1250 受動500 征服500 (taste=25)", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    const r = computeDrinkSources(s, 1, 513, zeroRng);
    expect(r.sources[SOURCE_ID.歓楽]).toBe(1250); // 500*25/10
    expect(r.sources[SOURCE_ID.受動]).toBe(500); // 200*25/10
    expect(r.sources[SOURCE_ID.征服]).toBe(500);
    expect(r.taste).toBe(25);
    expect(r.trust).toBe(2); // 25/10
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.不會喝酒]).toBe(1); // taste>=15
  });

  it("鬼杀酒 non-鬼 酒耐性=0 → taste=5<10, no counter change (non-下戸)", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    const r = computeDrinkSources(s, 1, 53, zeroRng);
    expect(r.sources[SOURCE_ID.歓楽]).toBe(250); // 500*5/10
    expect(r.sources[SOURCE_ID.受動]).toBe(100); // 200*5/10
    expect(r.sources[SOURCE_ID.征服]).toBe(100);
    expect(r.taste).toBe(5); // non-下戸 keeps the raw taste
    expect(r.trust).toBe(0); // 5/10
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.不會喝酒] ?? 0).toBe(0); // no change
    expect(r.favorBias).toBe(0);
  });

  it("下戸 (酒耐性==-2) taste<15 applies the upstream small-sip correction", () => {
    const s = seedNpc(buildEmptyGameState(), 1, { 酒耐性: -2, 不會喝酒: 0 });
    const r = computeDrinkSources(s, 1, 53, zeroRng); // 鬼杀酒 taste=5
    expect(r.taste).toBe(2); // ALCOHOL_TASTE 5, then /2 for a recent 下戸 refusal
    expect(r.sources[SOURCE_ID.歓楽]).toBe(100); // 500 * (5/2) / 10
    expect(r.sources[SOURCE_ID.受動]).toBe(40);
    expect(r.sources[SOURCE_ID.征服]).toBe(40);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.不會喝酒]).toBe(-1); // 0 - 1
    expect(getTflag(s, TFLAG_ID.好感度减少)).toBe(1);
    expect(r.trust).toBe(-1);
    expect(r.favorBias).toBe(1);
  });

  it("TFLAG:193==-1 → 歓楽×0.10, 征服/受動×0.50 (浊酒)", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    setTflag(s, TFLAG_ID.SELECTCOM的分岐, -1);
    const r = computeDrinkSources(s, 1, 51, zeroRng);
    expect(r.sources[SOURCE_ID.歓楽]).toBe(50); // 500*0.1*10/10
    expect(r.sources[SOURCE_ID.受動]).toBe(100); // 200*0.5*10/10
    expect(r.sources[SOURCE_ID.征服]).toBe(100);
  });

  it("TFLAG:193==1 → ×2 (浊酒)", () => {
    const s = seedNpc(buildEmptyGameState(), 1);
    setTflag(s, TFLAG_ID.SELECTCOM的分岐, 1);
    const r = computeDrinkSources(s, 1, 51, zeroRng);
    expect(r.sources[SOURCE_ID.歓楽]).toBe(1000); // 500*2*10/10
    expect(r.sources[SOURCE_ID.受動]).toBe(400); // 200*2*10/10
    expect(r.sources[SOURCE_ID.征服]).toBe(400);
  });
});
