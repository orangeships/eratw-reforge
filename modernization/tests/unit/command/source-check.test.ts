/**
 * Phase 5D — `applySourceCheck` unit tests (the SOURCE_CHECK 1-path in
 * isolation). Hand-traced from `SOURCE_1.ERB` + `TRACHECK_好感度上昇処理.ERB`.
 *
 * Inputs are the post-COMF300 SOURCE quanta for a clean master with
 * 話術技能 0 on the normal-success arm: 歓楽=40, 征服=20, 受動=20.
 *
 * The second case proves the **ABL modeling is really wired** (5D's
 * "full ABL/CUP" decision): a target with ABL:親密=4 gets a larger
 * 好意 PALAM and a larger 好感度 delta — not the clean numbers.
 */

import { describe, it, expect, vi } from "vitest";
import {
  applyAphrodisiacCupMul,
  addEquipContinuous,
  applySustainedContactCosts,
  applySourceCheck,
  sourceBujoku,
  sourceChouhatsu,
  sourceHoushi,
  sourceKyouyou,
  sourceYuwaku,
} from "../../../runtime/command/source-check.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  PALAM_ID,
  SOURCE_ID,
  TALENT_ID,
  TCVAR_ID,
  TEQUIP_ID,
  EQUIP_SLOT,
  FLAG_ID,
  flushCommandTimeBatch,
} from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import type { GameState } from "../../../runtime/state/index.js";
import { beginKojoExecutionFrame, beginTurnContext } from "../../../runtime/state/tflag.js";
import * as worldClock from "../../../runtime/world/clock.js";

function withTarget(ablOverrides: Record<number, number> = {}): GameState {
  const state = buildEmptyGameState();
  state.charas[1] = {
    charaNum: 1,
    location: "0",
    state: { ...emptyCharaSlotState(), ABL: { ...ablOverrides } },
  };
  return state;
}

const cleanSource = {
  [SOURCE_ID.歓楽]: 40,
  [SOURCE_ID.征服]: 20,
  [SOURCE_ID.受動]: 20,
};

describe("sustained contact SOURCE", () => {
  it("applies COM11/12 continuation only while their target TEQUIP is active", () => {
    const idle = withTarget();
    const active = withTarget();
    active.master.state.ABL[ABL_ID.舌] = 2;
    active.master.state.ABL[ABL_ID.指] = 3;
    active.charas[1]!.state.TEQUIP[TEQUIP_ID.吸乳头] = 1;
    active.charas[1]!.state.TEQUIP[TEQUIP_ID.揉胸] = 1;
    const idleSources: Record<number, number> = {};
    const activeSources: Record<number, number> = {};
    addEquipContinuous(idle, idle.charas[1]!, idle.master, idleSources);
    addEquipContinuous(active, active.charas[1]!, active.master, activeSources);
    expect(idleSources).toEqual({});
    expect(activeSources[SOURCE_ID.快Ｂ]).toBe(70);
    expect(activeSources[SOURCE_ID.反感]).toBe(30);
    active.charas[1]!.state.TEQUIP[TEQUIP_ID.吸乳头] = 0;
    active.charas[1]!.state.TEQUIP[TEQUIP_ID.揉胸] = 0;
    const afterRemoval: Record<number, number> = {};
    addEquipContinuous(active, active.charas[1]!, active.master, afterRemoval);
    expect(afterRemoval).toEqual({});
  });

  it("charges both participants and awards experience on a continued contact turn", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    target.state.TEQUIP[TEQUIP_ID.吸乳头] = 1;
    target.state.TEQUIP[TEQUIP_ID.揉胸] = 1;
    target.state.BASE[BASE_ID.体力] = 100;
    target.state.BASE[BASE_ID.気力] = 100;
    state.master.state.BASE[BASE_ID.体力] = 100;
    state.master.state.BASE[BASE_ID.気力] = 100;
    state.master.state.TALENT[TALENT_ID.猫舌] = 1;
    applySustainedContactCosts(state, target, state.master);
    expect([target.state.BASE[BASE_ID.体力], target.state.BASE[BASE_ID.気力]]).toEqual([90, 60]);
    expect([state.master.state.BASE[BASE_ID.体力], state.master.state.BASE[BASE_ID.気力]]).toEqual([80, 70]);
    expect(state.master.state.EXP[EXP_ID.口淫経験]).toBe(1);
    expect(state.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
    expect(state.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
    target.state.TEQUIP[TEQUIP_ID.吸乳头] = 0;
    target.state.TEQUIP[TEQUIP_ID.揉胸] = 0;
    applySustainedContactCosts(state, target, state.master);
    expect(target.state.BASE[BASE_ID.体力]).toBe(90);
  });

  it("uses only pleasure SOURCE and master TSP during time stop", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    target.state.TEQUIP[TEQUIP_ID.吸乳头] = 1;
    state.flagStore[FLAG_ID.時間停止] = 1;
    state.master.state.BASE[BASE_ID.TSP] = 100;
    const sources: Record<number, number> = {};
    addEquipContinuous(state, target, state.master, sources);
    applySustainedContactCosts(state, target, state.master);
    expect(sources).toEqual({ [SOURCE_ID.快Ｂ]: 10 });
    expect(state.master.state.BASE[BASE_ID.TSP]).toBe(80);
    expect(target.state.BASE[BASE_ID.体力]).toBeUndefined();
    expect(state.master.state.EXP[EXP_ID.口淫経験]).toBe(1);
  });
});

describe("SOURCE counter channels — 誘惑/侮辱/挑発/奉仕/強要", () => {
  it("settles the partner-facing SOURCE channels into both target and master CUP/PALAM", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    state.master.state.ABL[ABL_ID.欲望] = 4;
    state.master.state.ABL[ABL_ID.従順] = 4;
    state.master.state.ABL[ABL_ID.受虐属性] = 4;
    state.master.state.ABL[ABL_ID.露出癖] = 4;
    state.master.state.ABL[ABL_ID.奉仕精神] = 4;
    target.state.ABL[ABL_ID.欲望] = 4;
    target.state.ABL[ABL_ID.施虐属性] = 4;
    target.state.ABL[ABL_ID.技巧] = 4;
    target.state.ABL[ABL_ID.奉仕精神] = 4;
    const source = {
      [SOURCE_ID.誘惑]: 100,
      [SOURCE_ID.侮辱]: 100,
      [SOURCE_ID.挑発]: 100,
      [SOURCE_ID.奉仕]: 100,
      [SOURCE_ID.強要]: 100,
    };

    applySourceCheck(state, 1, source);

    expect(target.state.PALAM[PALAM_ID.優越] ?? 0).toBeGreaterThan(0);
    expect(state.master.state.PALAM[PALAM_ID.恥情] ?? 0).toBeGreaterThan(0);
    expect(state.master.state.PALAM[PALAM_ID.欲情] ?? 0).toBeGreaterThan(0);
    expect(state.master.state.PALAM[PALAM_ID.屈服] ?? 0).toBeGreaterThan(0);
    expect(state.master.state.PALAM[PALAM_ID.恭順] ?? 0).toBeGreaterThan(0);
    expect(state.master.state.PALAM[PALAM_ID.恐怖] ?? 0).toBeGreaterThan(0);
  });

  it("keeps the direct converter formulas observable and doubles partner-led target pressure", () => {
    const normal = withTarget();
    const normalTarget = normal.charas[1]!;
    sourceYuwaku(normalTarget, normal.master, { [SOURCE_ID.誘惑]: 100 });
    const normalDominance = normalTarget.state.CUP[PALAM_ID.優越] ?? 0;

    const partner = withTarget();
    const partnerTarget = partner.charas[1]!;
    partner.master.state.ABL[ABL_ID.欲望] = 4;
    partner.master.state.ABL[ABL_ID.従順] = 4;
    partner.master.state.ABL[ABL_ID.受虐属性] = 4;
    partner.master.state.ABL[ABL_ID.露出癖] = 4;
    partner.master.state.ABL[ABL_ID.奉仕精神] = 4;
    partnerTarget.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    sourceYuwaku(partnerTarget, partner.master, { [SOURCE_ID.誘惑]: 100 });
    expect(partnerTarget.state.CUP[PALAM_ID.優越] ?? 0).toBe(normalDominance * 2);

    sourceBujoku(partnerTarget, partner.master, { [SOURCE_ID.侮辱]: 100 });
    sourceChouhatsu(partnerTarget, partner.master, { [SOURCE_ID.挑発]: 100 });
    sourceHoushi(partnerTarget, partner.master, { [SOURCE_ID.奉仕]: 100 });
    sourceKyouyou(partnerTarget, partner.master, { [SOURCE_ID.強要]: 100 });
    expect(partnerTarget.state.CUP[PALAM_ID.優越] ?? 0).toBeGreaterThan(normalDominance * 2);
    expect(partner.master.state.CUP[PALAM_ID.恐怖] ?? 0).toBeGreaterThan(0);
  });
});

function seedAngerFormula(state: GameState): void {
  const target = state.charas[1]!.state;
  target.BASE[BASE_ID.理性] = 1000;
  target.MAXBASE[BASE_ID.理性] = 1000;
  target.MAXBASE[BASE_ID.憤怒] = 1000;
}

describe("runtime/command/source-check (会話 path)", () => {
  it("applies TRACHECK_TIME once across repeated SOURCE_CHECKs in one H command frame", () => {
    const initial = withTarget();
    const state = beginTurnContext(initial, 60);
    beginKojoExecutionFrame(state, 0, 1, 60).batchCommandTime = true;
    const target = state.charas[1]!;
    const targetPalamBefore = { ...target.state.PALAM };
    const masterPalamBefore = { ...state.master.state.PALAM };
    const start = state.time.tickValue;
    const advanceSpy = vi.spyOn(worldClock, "advanceClock");

    const first = applySourceCheck(state, 1, {});
    const second = applySourceCheck(state, 1, {});

    // The upstream FAVOR_CALC formula gives an empty SOURCE its fixed +4
    // baseline from the zero-valued 歓楽 term; each explicit pass settles it.
    expect(first.favorDelta).toBe(4);
    expect(second.favorDelta).toBe(4);
    expect(target.state.PALAM).toEqual(targetPalamBefore);
    expect(state.master.state.PALAM).toEqual(masterPalamBefore);
    expect(target.state.CFLAG[CFLAG_ID.好感度]).toBe(8);
    expect(first.events).toEqual([
      expect.objectContaining({ kind: "STATUS_MESSAGE", text: "好感度 +4" }),
    ]);
    expect(second.events).toEqual([
      expect.objectContaining({ kind: "STATUS_MESSAGE", text: "好感度 +4" }),
    ]);
    expect(state.time.tickValue).toBe(start + 5);
    expect(advanceSpy).not.toHaveBeenCalled();
    expect(flushCommandTimeBatch(state, () => 0)).toHaveLength(0);
    expect(advanceSpy).toHaveBeenCalledTimes(1);
    expect(state.time.tickValue).toBe(start + 5);
    advanceSpy.mockRestore();
  });

  it("applies object fatigue once across repeated SOURCE_CHECKs in one H command frame", () => {
    const initial = withTarget();
    const target = initial.charas[1]!;
    target.state.BASE[BASE_ID.体力] = 100;
    target.state.BASE[BASE_ID.気力] = 100;
    const state = beginTurnContext(initial, 60);
    beginKojoExecutionFrame(state, 0, 1, 60);
    target.state.BASE[BASE_ID.体力] = 80;
    target.state.BASE[BASE_ID.気力] = 70;

    applySourceCheck(state, 1, {});
    const afterFirst = target.state.TCVAR[TCVAR_ID.疲労度];
    applySourceCheck(state, 1, {});

    // 20 stamina + 30 will use upstream ADD_TIRED's bounded formula once.
    expect(afterFirst).toBe(64);
    expect(target.state.TCVAR[TCVAR_ID.疲労度]).toBe(afterFirst);
  });

  it("clean target: PALAM + 好感度 from 歓楽/征服/受動", () => {
    const next = withTarget();
    const { favorDelta } = applySourceCheck(next, 1, cleanSource);

    expect(favorDelta).toBe(4);
    expect(next.charas[1]?.state.PALAM[20]).toBe(34); // 好意 = 歓楽20 + 受動14
    expect(next.charas[1]?.state.PALAM[21]).toBe(14); // 優越
    expect(next.charas[1]?.state.PALAM[14]).toBe(1); //  恥情
    expect(next.charas[1]?.state.PALAM[10]).toBe(3); //  恭順
    expect(next.master.state.PALAM[11]).toBe(2); //       欲情 (PLAYER)
    expect(next.charas[1]?.state.CFLAG[2]).toBe(4); //    好感度
    // transient accumulators cleared
    expect(next.charas[1]?.state.CUP).toEqual({});
    expect(next.master.state.CUP).toEqual({});
  });

  it("ABL:親密=4 raises both 好意 PALAM and 好感度 (ABL is really read)", () => {
    const next = withTarget({ [ABL_ID.親密]: 4 });
    const { favorDelta } = applySourceCheck(next, 1, cleanSource);

    // 歓楽: ablScale(40, 4*5+100=120)=48 → ×0.5 = 24
    // 受動: ablScale(20, 4*10+70=110)=22
    expect(next.charas[1]?.state.PALAM[20]).toBe(46); // 24 + 22
    // FAVOR base = trunc((従順0 + 親密4)/2) = 2; + LOCAL/10 (48/10=4) = 6
    expect(favorDelta).toBe(6);
    expect(next.charas[1]?.state.CFLAG[2]).toBe(6);
  });

  it("favorBias offsets the 好感度 delta (5E generalization)", () => {
    const next = withTarget();
    // Clean 会話 sources give LOCAL/10 = 4; a +10 bias → 14.
    const { favorDelta } = applySourceCheck(next, 1, cleanSource, 10);
    expect(favorDelta).toBe(14);
    expect(next.charas[1]?.state.CFLAG[2]).toBe(14);
  });

  it("settles 苦痛 and 鬱屈 SOURCE into their authored PALAM rows", () => {
    const next = withTarget();
    applySourceCheck(next, 1, {
      [SOURCE_ID.苦痛]: 350,
      [SOURCE_ID.鬱屈]: 200,
    });

    expect(next.charas[1]?.state.PALAM[15]).toBe(350); // 苦痛
    expect(next.charas[1]?.state.PALAM[16]).toBe(17); // 苦痛/20 → 恐怖
    // Existing SOURCE pre-scaling first reduces 鬱屈 200→150, then
    // @SOURCE_鬱屈 applies ×1.5 (従順0) ×2 (欲望0).
    expect(next.charas[1]?.state.PALAM[32]).toBe(450);
  });

  it("throws on an absent target", () => {
    const next = buildEmptyGameState();
    expect(() => applySourceCheck(next, 1, cleanSource)).toThrow(/unknown target/);
  });

  it("fresh 路人 gets the upstream fast-growth multiplier and PALAM-driven ability promotions", () => {
    const normal = withTarget();
    normal.charas[1]!.state.PALAM[PALAM_ID.好意] = 500;
    normal.charas[1]!.state.PALAM[PALAM_ID.習得] = 3000;
    normal.charas[1]!.state.PALAM[PALAM_ID.恭順] = 3000;
    normal.charas[1]!.state.PALAM[PALAM_ID.屈服] = 0;
    const normalResult = applySourceCheck(normal, 1, {});

    const mob = withTarget();
    mob.charas[1]!.state.TALENT[TALENT_ID.路人] = 1;
    mob.charas[1]!.state.PALAM[PALAM_ID.好意] = 500;
    mob.charas[1]!.state.PALAM[PALAM_ID.習得] = 3000;
    mob.charas[1]!.state.PALAM[PALAM_ID.恭順] = 3000;
    mob.charas[1]!.state.PALAM[PALAM_ID.屈服] = 0;
    const mobResult = applySourceCheck(mob, 1, {});

    expect(mobResult.favorDelta).toBe(normalResult.favorDelta * 10);
    expect(mob.charas[1]!.state.ABL[ABL_ID.親密]).toBe(1);
    expect(mob.charas[1]!.state.ABL[ABL_ID.技巧]).toBe(3);
    expect(mob.charas[1]!.state.ABL[ABL_ID.従順]).toBe(3);
    expect(mob.charas[1]!.state.ABL[ABL_ID.奉仕精神]).toBe(2);
  });

  it("路人 情愛/欲情 source branches are 1.5x before ability correction", () => {
    const normal = withTarget();
    applySourceCheck(normal, 1, { [SOURCE_ID.情愛]: 100, [SOURCE_ID.欲情]: 100 });
    const mob = withTarget();
    mob.charas[1]!.state.TALENT[TALENT_ID.路人] = 1;
    applySourceCheck(mob, 1, { [SOURCE_ID.情愛]: 100, [SOURCE_ID.欲情]: 100 });
    expect(mob.charas[1]!.state.PALAM[PALAM_ID.欲情]).toBeGreaterThan(
      normal.charas[1]!.state.PALAM[PALAM_ID.欲情] ?? 0,
    );
  });

  it("uses the same deterministic 憤怒 source formula at low and high favor", () => {
    const low = withTarget();
    seedAngerFormula(low);
    low.charas[1]!.state.BASE[BASE_ID.憤怒] = 100;
    low.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 1;
    const lowResult = applySourceCheck(low, 1, { [SOURCE_ID.反感]: 50 });

    const high = withTarget();
    seedAngerFormula(high);
    high.charas[1]!.state.BASE[BASE_ID.憤怒] = 100;
    high.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 9000;
    // SOURCE_CHECK's upstream pre-scaler reduces this id at high favor; use
    // the corresponding input (91 -> 50) to hold the post-scaled source
    // constant and verify FAVOR_CALC itself has no hidden favor term.
    const highResult = applySourceCheck(high, 1, { [SOURCE_ID.反感]: 91 });

    expect(lowResult.angerDiagnostics?.rawIncrement).toBe(180);
    expect(highResult.angerDiagnostics?.rawIncrement).toBe(180);
    expect(lowResult.angerDiagnostics?.angerAfter).toBe(280);
    expect(highResult.angerDiagnostics?.angerAfter).toBe(280);
  });

  it("reports underwear, sleep-drug, rebellion, hypnosis, and deferred charm modifiers", () => {
    const noAnger = withTarget();
    seedAngerFormula(noAnger);
    noAnger.charas[1]!.state.BASE[BASE_ID.憤怒] = 100;
    noAnger.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 28;
    const noAngerResult = applySourceCheck(noAnger, 1, { [SOURCE_ID.反感]: 84 });
    expect(noAngerResult.angerDiagnostics?.underwear).toBe("no-anger");
    expect(noAngerResult.angerDiagnostics?.angerIncrement).toBe(0);

    const belt = withTarget();
    seedAngerFormula(belt);
    belt.charas[1]!.state.BASE[BASE_ID.憤怒] = 100;
    belt.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 27;
    belt.charas[1]!.state.TALENT[TALENT_ID.反発抑制] = 1;
    belt.charas[1]!.state.TCVAR[TCVAR_ID.睡眠薬強度] = 2;
    belt.charas[1]!.state.CFLAG[CFLAG_ID.恶作剧] = 1;
    belt.flagStore[FLAG_ID.催眠強度] = 51;
    belt.charas[1]!.state.TALENT[TALENT_ID.魅惑] = 1;
    const beltResult = applySourceCheck(belt, 1, { [SOURCE_ID.反感]: 84 });
    // raw 300 -> belt 400 -> sleep /5 = 80 -> rebellion /3 = 26 ->
    // hypnosis ×50/100 = 13; charm remains explicitly deferred.
    expect(beltResult.angerDiagnostics?.angerIncrement).toBe(13);
    expect(beltResult.angerDiagnostics?.hypnosisStrength).toBe(51);
    expect(beltResult.angerDiagnostics?.charmDeferred).toBe(true);
    expect(beltResult.angerDiagnostics?.prankSleepDrugSuppression).toBe(true);
  });
});

describe("EQUIP_CONTINUOUS — 调教道具持续 SOURCE (Slice C)", () => {
  it("equipping 後庭拉珠 (TEQUIP 15) adds 快Ａ +75 to the settlement source", () => {
    const bare = withTarget();
    const bareR = applySourceCheck(bare, 1, { [SOURCE_ID.快Ａ]: 100 });

    const equipped = withTarget();
    equipped.charas[1]!.state.TEQUIP[TEQUIP_ID.後庭拉珠] = 1;
    const equippedR = applySourceCheck(equipped, 1, { [SOURCE_ID.快Ａ]: 100 });

    // 快Ａ feeds favorCalc's 快感 term; +75 raises the favor delta. (The
    // 快Ａ→快感 PALAM converter is unmodeled — only 快Ｃ/快Ｖ have one — so
    // the continuous source shows up in favor, not in PALAM.)
    expect(equippedR.favorDelta).toBeGreaterThan(bareR.favorDelta);
  });
});

describe("EQUIP_INCERT_V/A — 挿入継続 target-side SOURCE (Slice 11)", () => {
  function withVInsertion(): GameState {
    const state = withTarget();
    state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 1;
    state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 0;
    return state;
  }

  it("adds the upstream V continuation pulse and pain ladder when no V SOURCE exists", () => {
    const inserted = withVInsertion();
    applySourceCheck(inserted, 1, {});

    const target = inserted.charas[1]!.state;
    expect(target.PALAM[PALAM_ID.快Ｖ] ?? 0).toBeGreaterThan(0);
    expect(target.PALAM[PALAM_ID.苦痛] ?? 0).toBeGreaterThan(0);
    expect(target.PALAM[PALAM_ID.反感] ?? 0).toBeGreaterThan(0);
  });

  it("does not double-add continuation when the command already supplies 快Ｖ", () => {
    const continuation = withVInsertion();
    applySourceCheck(continuation, 1, {});

    const commandPulse = withVInsertion();
    applySourceCheck(commandPulse, 1, { [SOURCE_ID.快Ｖ]: 1000 });

    const control = withTarget();
    applySourceCheck(control, 1, { [SOURCE_ID.快Ｖ]: 1000 });

    expect(commandPulse.charas[1]!.state.PALAM[PALAM_ID.快Ｖ] ?? 0).toBe(
      control.charas[1]!.state.PALAM[PALAM_ID.快Ｖ] ?? 0,
    );
    expect(commandPulse.charas[1]!.state.PALAM[PALAM_ID.苦痛] ?? 0).toBe(
      control.charas[1]!.state.PALAM[PALAM_ID.苦痛] ?? 0,
    );
    expect(commandPulse.charas[1]!.state.PALAM[PALAM_ID.快Ｖ] ?? 0).toBeGreaterThan(
      continuation.charas[1]!.state.PALAM[PALAM_ID.快Ｖ] ?? 0,
    );
  });

  it("keeps the time-stop continuation branch free of awake emotion/aversion additions", () => {
    const state = withVInsertion();
    state.flagStore[FLAG_ID.時間停止] = 1;
    applySourceCheck(state, 1, {});

    const target = state.charas[1]!.state;
    expect(target.PALAM[PALAM_ID.快Ｖ] ?? 0).toBeGreaterThan(0);
    expect(target.PALAM[PALAM_ID.苦痛] ?? 0).toBeGreaterThan(0);
    expect(target.PALAM[PALAM_ID.露出] ?? 0).toBe(0);
    expect(target.PALAM[PALAM_ID.反感] ?? 0).toBe(0);
  });

  it("uses the V experience/lubrication ladder to suppress pain for an experienced target", () => {
    const state = withVInsertion();
    state.charas[1]!.state.EXP[EXP_ID.Ｖ経験] = 20;
    state.charas[1]!.state.PALAM[PALAM_ID.潤滑] = 100_000;
    applySourceCheck(state, 1, {});

    expect(state.charas[1]!.state.PALAM[PALAM_ID.苦痛] ?? 0).toBe(0);
  });
});

describe("媚薬 (TCVAR:140) SOURCE 消费方 (Slice 6)", () => {
  it("快感 SOURCE ×1.30 raises the settled 快Ｃ PALAM", () => {
    const bare = withTarget();
    applySourceCheck(bare, 1, { [SOURCE_ID.快Ｃ]: 400 });
    const bareKa = bare.charas[1]!.state.PALAM[PALAM_ID.快Ｃ] ?? 0;

    const drugged = withTarget();
    drugged.charas[1]!.state.TCVAR[TCVAR_ID.媚薬] = 60;
    applySourceCheck(drugged, 1, { [SOURCE_ID.快Ｃ]: 400 });
    const druggedKa = drugged.charas[1]!.state.PALAM[PALAM_ID.快Ｃ] ?? 0;

    expect(druggedKa).toBeGreaterThan(bareKa);
  });

  it("applyAphrodisiacCupMul: CUP 快感×1.30 / 恭順·屈服×1.20 / 欲情×1.50 / 不快×0.75", () => {
    const t = {
      state: {
        ...emptyCharaSlotState(),
        TCVAR: { [TCVAR_ID.媚薬]: 60 },
        CUP: {
          [PALAM_ID.快Ｃ]: 100,
          [PALAM_ID.快Ｖ]: 100,
          [PALAM_ID.快Ａ]: 100,
          [PALAM_ID.快Ｂ]: 100,
          [PALAM_ID.快Ｍ]: 100,
          [PALAM_ID.恭順]: 100,
          [PALAM_ID.欲情]: 100,
          [PALAM_ID.屈服]: 100,
          [PALAM_ID.不快]: 100,
        },
      },
    };
    applyAphrodisiacCupMul(t as never);
    expect(t.state.CUP[PALAM_ID.快Ｃ]).toBe(Math.trunc(100 * 1.3));
    expect(t.state.CUP[PALAM_ID.快Ｖ]).toBe(Math.trunc(100 * 1.3));
    expect(t.state.CUP[PALAM_ID.快Ａ]).toBe(Math.trunc(100 * 1.3));
    expect(t.state.CUP[PALAM_ID.快Ｂ]).toBe(Math.trunc(100 * 1.3));
    expect(t.state.CUP[PALAM_ID.快Ｍ]).toBe(Math.trunc(100 * 1.3));
    expect(t.state.CUP[PALAM_ID.恭順]).toBe(Math.trunc(100 * 1.2));
    expect(t.state.CUP[PALAM_ID.欲情]).toBe(Math.trunc(100 * 1.5));
    expect(t.state.CUP[PALAM_ID.屈服]).toBe(Math.trunc(100 * 1.2));
    expect(t.state.CUP[PALAM_ID.不快]).toBe(Math.trunc(100 * 0.75));
  });

  it("applyAphrodisiacCupMul: no-op without 媚薬", () => {
    const t = {
      state: {
        ...emptyCharaSlotState(),
        TCVAR: {},
        CUP: { [PALAM_ID.快Ｃ]: 100, [PALAM_ID.恭順]: 100 },
      },
    };
    applyAphrodisiacCupMul(t as never);
    expect(t.state.CUP[PALAM_ID.快Ｃ]).toBe(100);
    expect(t.state.CUP[PALAM_ID.恭順]).toBe(100);
  });

  it("无媚薬时结算不变 (回归)", () => {
    const next = withTarget();
    const { favorDelta } = applySourceCheck(next, 1, cleanSource);
    expect(favorDelta).toBe(4);
    expect(next.charas[1]?.state.PALAM[20]).toBe(34);
  });
});
