/**
 * Phase 7.5 (§3F) — `runtime/state/dish.ts` pure-mechanics tests (B7-eat).
 *
 * Pins the non-DLC `@吃飯` / `@REVIEW_DISH` / `@COM414_実食` / `@満腹度上昇`
 * / `@KIGEN_CHANGE` port of `COMF414 食事を取る.ERB`:
 *   - accessors (`getDish`/`setDish`/`clearDish`/`seedDish`)
 *   - `tasteCount` (ERA `STRCOUNT`)
 *   - hunger clock (`isHungryFor` / `riseFullness`)
 *   - `kigenChange` (mood nudge + clamp)
 *   - `reviewDish` (評価値 formula, race differential)
 *   - `eatMeal` (recovery, 評価値補正 tier, 跳蛋 EXP, 満腹度, なるべく動かない)
 *   - `computeMealSources` (SOURCE formula, BONUS ×1.5, TFLAG:193 tier, 不潔/反感)
 *
 * Numbers hand-computed from the ERB. MAGIC_DLC / BUFF_BASE / DISHDATA /
 * COOKING_UI / 仕込み / non-人类 races / KOJO TFLAG:192 are deferred (see
 * dish.ts header) — not tested here.
 */

import { describe, it, expect, afterEach } from "vitest";
import {
  getDish,
  setDish,
  clearDish,
  seedDish,
  tasteCount,
  isHungryFor,
  riseFullness,
  kigenChange,
  reviewDish,
  mealTrustSeed,
  eatMeal,
  canEatMeal,
  computeMealSources,
  type DishRng,
} from "../../../runtime/state/dish.js";
import { TFLAG_ID, getTflag } from "../../../runtime/state/tflag.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  EQUIP_SLOT,
  SOURCE_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { setCharaDataTable } from "../../../runtime/state/chara-data.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

/** rng whose `int(n)` always returns 0 — models `RAND:n == 0`. */
const zeroRng: DishRng = { int: () => 0 };

/** rng that replays a fixed `int()` sequence (clamped to [0,max-1]). */
function seqRng(values: number[]): DishRng {
  let i = 0;
  return {
    int: (n: number) => {
      const v = values[Math.min(i++, values.length - 1)] ?? 0;
      return n <= 0 ? 0 : Math.min(v, n - 1);
    },
  };
}

/** Seed a 人类 NPC `charaNum` co-present at the master's location. */
function seedHuman(
  state: ReturnType<typeof buildEmptyGameState>,
  charaNum: number,
  opts: { shinmitsu?: number; juujun?: number; favor?: number; sadism?: number; sleeping?: boolean; decay?: boolean } = {},
) {
  const loc = state.master.location || "神社:居間";
  state.master.location = loc;
  const s = emptyCharaSlotState();
  s.TALENT[TALENT_ID.人类] = 1;
  s.ABL[ABL_ID.親密] = opts.shinmitsu ?? 0;
  s.ABL[ABL_ID.従順] = opts.juujun ?? 0;
  s.ABL[ABL_ID.施虐属性] = opts.sadism ?? 0;
  s.CFLAG[CFLAG_ID.好感度] = opts.favor ?? 0;
  if (opts.sleeping) s.CFLAG[CFLAG_ID.睡眠] = 1;
  if (opts.decay) s.CFLAG[CFLAG_ID.衰弱] = 1;
  // MAXBASE so recoverPermil is non-no-op.
  s.MAXBASE[BASE_ID.体力] = 1000;
  s.MAXBASE[BASE_ID.気力] = 1000;
  s.MAXBASE[BASE_ID.精力] = 1000;
  s.BASE[BASE_ID.体力] = 100;
  s.BASE[BASE_ID.気力] = 100;
  s.BASE[BASE_ID.精力] = 100;
  state.charas[charaNum] = { charaNum, location: loc, state: s };
  return state;
}

/** Seed the master with MAXBASE so recovery is observable. */
function seedMaster(state: ReturnType<typeof buildEmptyGameState>) {
  state.master.state.MAXBASE[BASE_ID.体力] = 1000;
  state.master.state.MAXBASE[BASE_ID.気力] = 1000;
  state.master.state.MAXBASE[BASE_ID.精力] = 1000;
  state.master.state.BASE[BASE_ID.体力] = 100;
  state.master.state.BASE[BASE_ID.気力] = 100;
  state.master.state.BASE[BASE_ID.精力] = 100;
  return state;
}

// ---------------------------------------------------------------------------
// accessors
// ---------------------------------------------------------------------------

describe("state/dish — accessors", () => {
  it("getDish returns null when no dish is set", () => {
    expect(getDish(buildEmptyGameState())).toBeNull();
  });
  it("getDish returns null for a dish with an empty name (DISH_NAME == '')", () => {
    const s = buildEmptyGameState();
    setDish(s, seedDish({ name: "", type: "主食" }));
    expect(getDish(s)).toBeNull();
  });
  it("setDish / getDish round-trip a real dish", () => {
    const s = buildEmptyGameState();
    const d = seedDish({ name: "白米飯", type: "主食", taste: "神力/", basepoint: 500 });
    setDish(s, d);
    expect(getDish(s)?.name).toBe("白米飯");
  });
  it("clearDish removes the dish", () => {
    const s = buildEmptyGameState();
    setDish(s, seedDish({ name: "白米飯", type: "主食" }));
    clearDish(s);
    expect(getDish(s)).toBeNull();
  });
  it("seedDish defaults cooking-only fields to 0 (仕込み/添加物/assistant inert)", () => {
    const d = seedDish({ name: "x", type: "軽食" });
    expect(d.taste).toBe("");
    expect(d.basepoint).toBe(0);
    expect(d.drg).toBe(0);
    expect(d.drg2).toBe(0);
    expect(d.assi).toBe(0);
    expect(d.limit).toBe(0);
    expect(d.maxLimit).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// tasteCount (ERA STRCOUNT)
// ---------------------------------------------------------------------------

describe("state/dish — tasteCount (STRCOUNT)", () => {
  it("counts non-overlapping tag/ occurrences", () => {
    expect(tasteCount("劣化/劣化/軽食/", "劣化")).toBe(2);
    expect(tasteCount("神力/神力/神力/", "神力")).toBe(3);
    expect(tasteCount("跳蛋/", "跳蛋")).toBe(1);
  });
  it("returns 0 for an empty taste or absent tag", () => {
    expect(tasteCount("", "神力")).toBe(0);
    expect(tasteCount("神力/", "劣化")).toBe(0);
    expect(tasteCount("神力/", "")).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// hunger clock
// ---------------------------------------------------------------------------

describe("state/dish — hunger clock (TIME_PROGRESS)", () => {
  it("a fresh chara (clock unset) is hungry", () => {
    const s = buildEmptyGameState();
    expect(isHungryFor(s, 0, false)).toBe(true);
  });
  it("riseFullness sets the clock forward by 満腹度 minutes", () => {
    const s = buildEmptyGameState();
    s.time.tickValue = 100;
    riseFullness(s, 0, "主食", 360);
    // 空腹時刻 (312) = 100 + 360 = 460 → not hungry until tick 460.
    expect(isHungryFor(s, 0, false)).toBe(false);
    s.time.tickValue = 460;
    expect(isHungryFor(s, 0, false)).toBe(true);
  });
  it("甜点 writes 甜点空腹時刻 (313), not 空腹時刻 (312)", () => {
    const s = buildEmptyGameState();
    s.time.tickValue = 0;
    riseFullness(s, 0, "甜点", 180);
    expect(s.master.state.TCVAR[TCVAR_ID.甜点空腹時刻]).toBe(180);
    expect(s.master.state.TCVAR[TCVAR_ID.空腹時刻] ?? 0).toBe(0);
    // 主食 clock still 0 → still hungry for a 主食.
    expect(isHungryFor(s, 0, false)).toBe(true);
    expect(isHungryFor(s, 0, true)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// kigenChange (@KIGEN_CHANGE)
// ---------------------------------------------------------------------------

describe("state/dish — kigenChange (mood nudge + clamp)", () => {
  it("prob 100 + tendency 1 always shifts +1", () => {
    const s = buildEmptyGameState();
    kigenChange(s.master, 100, 1, zeroRng);
    expect(s.master.state.TALENT[TALENT_ID.心情]).toBe(1);
  });
  it("prob 0 never shifts (RAND:100 >= 0 always)", () => {
    const s = buildEmptyGameState();
    s.master.state.TALENT[TALENT_ID.心情] = 0;
    kigenChange(s.master, 0, 1, zeroRng);
    expect(s.master.state.TALENT[TALENT_ID.心情]).toBe(0);
  });
  it("tendency 0 uses RAND:2 (0 → +1, 1 → -1)", () => {
    const s1 = buildEmptyGameState();
    kigenChange(s1.master, 100, 0, zeroRng); // int(2)=0 → +1
    expect(s1.master.state.TALENT[TALENT_ID.心情]).toBe(1);
    const s2 = buildEmptyGameState();
    kigenChange(s2.master, 100, 0, seqRng([1])); // int(2)=1 → -1
    expect(s2.master.state.TALENT[TALENT_ID.心情]).toBe(-1);
  });
  it("clamps to [-1, 1]", () => {
    const s = buildEmptyGameState();
    s.master.state.TALENT[TALENT_ID.心情] = 1;
    kigenChange(s.master, 100, 1, zeroRng); // 1 + 1 = 2 → clamp 1
    expect(s.master.state.TALENT[TALENT_ID.心情]).toBe(1);
    s.master.state.TALENT[TALENT_ID.心情] = -1;
    kigenChange(s.master, 100, -1, zeroRng); // -1 - 1 = -2 → clamp -1
    expect(s.master.state.TALENT[TALENT_ID.心情]).toBe(-1);
  });
});

// ---------------------------------------------------------------------------
// reviewDish (@REVIEW_DISH — 評価値 formula)
// ---------------------------------------------------------------------------

describe("state/dish — reviewDish (評価値 formula, ERB 840-845)", () => {
  it("empty taste, basepoint 500 → 500 (300:300 ratio → basepoint)", () => {
    const s = buildEmptyGameState();
    seedHuman(s, 1);
    setDish(s, seedDish({ name: "x", type: "主食", basepoint: 500 }));
    expect(reviewDish(s, 1, zeroRng)).toBe(500);
  });
  it("人类 likes 神力 → 評価値 rises (380:300 → 558)", () => {
    // TASTE_GOOD = 300 + (80+0)*1 = 380; TASTE_BAD = 300; value = 380*500*2/680 = 558.
    const s = buildEmptyGameState();
    seedHuman(s, 1);
    setDish(s, seedDish({ name: "x", type: "主食", taste: "神力/", basepoint: 500 }));
    expect(reviewDish(s, 1, zeroRng)).toBe(558);
  });
  it("non-人类 does NOT like 神力 → 評価値 stays 500 (race differential)", () => {
    // No 神力 in good (isHuman false) and no 神力 in bad → 300:300 → 500.
    const s = buildEmptyGameState();
    const loc = "神社:居間";
    s.master.location = loc;
    const st = emptyCharaSlotState(); // no TALENT:人类
    s.charas[1] = { charaNum: 1, location: loc, state: st };
    setDish(s, seedDish({ name: "x", type: "主食", taste: "神力/", basepoint: 500 }));
    expect(reviewDish(s, 1, zeroRng)).toBe(500);
  });
  it("劣化 taste drags 評価値 down (300:750 → 285)", () => {
    // bad 劣化×3 → TASTE_BAD = 300 + 150*3 = 750; value = 300*500*2/1050 = 285.
    const s = buildEmptyGameState();
    seedHuman(s, 1);
    setDish(s, seedDish({ name: "x", type: "主食", taste: "劣化/", basepoint: 500 }));
    expect(reviewDish(s, 1, zeroRng)).toBe(285);
  });
  it("writes 料理評価値 (306) and snapshots 前回料理評価値 (308)", () => {
    const s = buildEmptyGameState();
    seedHuman(s, 1);
    setDish(s, seedDish({ name: "x", type: "主食", basepoint: 500 }));
    s.charas[1]!.state.TCVAR[TCVAR_ID.料理評価値] = 333; // prior value
    reviewDish(s, 1, zeroRng);
    expect(s.charas[1]!.state.TCVAR[TCVAR_ID.前回料理評価値]).toBe(500);
    s.aiPresentationActive = true;
    s.charas[1]!.state.TCVAR[TCVAR_ID.料理評価値] = 333;
    reviewDish(s, 1, zeroRng);
    expect(s.charas[1]!.state.TCVAR[TCVAR_ID.前回料理評価値]).toBe(333);
    expect(s.charas[1]!.state.TCVAR[TCVAR_ID.料理評価値]).toBe(500);
  });
});

// ---------------------------------------------------------------------------
// eatMeal (@吃飯 — non-DLC recovery)
// ---------------------------------------------------------------------------

describe("4.980 meal modifiers and AI separation", () => {
  it.each([false, true])("applies appetite, mood, and temporary cap changes once (AI %s)", ai => {
    const state = seedHuman(buildEmptyGameState(), 1);
    if (ai) state.aiPresentationActive = true;
    const guest = state.charas[1]!;
    guest.state.TALENT[TALENT_ID.大胃王] = 1;
    guest.state.TALENT[TALENT_ID.感情缺乏] = 1;
    kigenChange(guest, 51, 1, seqRng([25]), state);
    expect(guest.state.TALENT[TALENT_ID.心情] ?? 0).toBe(ai ? 1 : 0);
    setDish(state, seedDish({ name: "白米飯", type: "主食", basepoint: 500 }));
    eatMeal(state, 1, zeroRng);
    expect(guest.state.TCVAR[TCVAR_ID.空腹時刻]).toBe(state.time.tickValue + (ai ? 360 : 252));
    const { sources } = computeMealSources(state, 1, 40, true, 0, zeroRng);
    expect(sources[SOURCE_ID.歓楽]).toBe(ai ? 3600 : 5400);
    expect(sources[SOURCE_ID.受動]).toBe(720);

    guest.state.MAXBASE[BASE_ID.精力] = 3100;
    setDish(state, seedDish({ name: "汤", type: "軽食", taste: "薬膳/薬膳/強精/", basepoint: 500 }));
    eatMeal(state, 1, zeroRng);
    expect(guest.state.MAXBASE[BASE_ID.気力]).toBe(ai ? 1000 : 1100);
    expect(guest.state.MAXBASE[BASE_ID.精力]).toBe(ai ? 3100 : 3300);
  });
});

describe("state/dish — eatMeal (recovery, ERB 378-743)", () => {
  it("master 主食: 体力/気力/精力 recover by base ‰ (400/400/200)", () => {
    const s = seedMaster(buildEmptyGameState());
    setDish(s, seedDish({ name: "白米飯", type: "主食" }));
    const ret = eatMeal(s, 0, zeroRng);
    expect(ret).toBe(0); // master is not evaluated
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(100 + 400); // 500
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(100 + 400); // 500
    expect(s.master.state.BASE[BASE_ID.精力]).toBe(100 + 200); // 300
  });
  it("master 主食 sets 空腹時刻 forward by 満腹度 360 + なるべく動かない", () => {
    const s = seedMaster(buildEmptyGameState());
    s.time.tickValue = 0;
    setDish(s, seedDish({ name: "白米飯", type: "主食" }));
    eatMeal(s, 0, zeroRng);
    expect(s.master.state.TCVAR[TCVAR_ID.空腹時刻]).toBe(360);
    expect(s.master.state.TCVAR[TCVAR_ID.なるべく動かない]).toBe(1);
  });
  it("甜点 base recovery: 体力 100/気力 500/精力 100, 満腹度 180 → 甜点空腹時刻", () => {
    const s = seedMaster(buildEmptyGameState());
    setDish(s, seedDish({ name: "ケーキ", type: "甜点" }));
    eatMeal(s, 0, zeroRng);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(100 + 100); // 200
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(100 + 500); // 600
    expect(s.master.state.BASE[BASE_ID.精力]).toBe(100 + 100); // 200
    expect(s.master.state.TCVAR[TCVAR_ID.甜点空腹時刻]).toBe(180);
  });
  it("跳蛋 taste grants EXP:Ｃ経験 +30 (ERB 722-723)", () => {
    const s = seedMaster(buildEmptyGameState());
    setDish(s, seedDish({ name: "x", type: "主食", taste: "跳蛋/" }));
    eatMeal(s, 0, zeroRng);
    expect(s.master.state.EXP[EXP_ID.Ｃ経験]).toBe(30);
  });
  it("神力 taste multiplies 気力 recovery ×1.2 (420 ‰ for 主食)", () => {
    // 主食 気力 400 ‰ * 1.2 = trunc(480) = 480 → 100 + 480 = 580.
    const s = seedMaster(buildEmptyGameState());
    setDish(s, seedDish({ name: "x", type: "主食", taste: "神力/" }));
    eatMeal(s, 0, zeroRng);
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(100 + 480); // 580
  });
  it("non-master runs REVIEW_DISH + 評価値補正 ×0.8 (評価値 500 → 320 ‰ 体力)", () => {
    // 評価値 500 (empty taste, bp 500) → tier <600 → ×0.8.
    // 体力 400 ‰ * 0.8 = 320 → 100 + 320 = 420. 気力 same. 精力 200 (no tier scale).
    const s = buildEmptyGameState();
    seedHuman(s, 1);
    setDish(s, seedDish({ name: "x", type: "主食", basepoint: 500 }));
    const ret = eatMeal(s, 1, zeroRng);
    expect(ret).toBe(500);
    expect(s.charas[1]!.state.BASE[BASE_ID.体力]).toBe(100 + 320); // 420
    expect(s.charas[1]!.state.BASE[BASE_ID.気力]).toBe(100 + 320); // 420
    expect(s.charas[1]!.state.BASE[BASE_ID.精力]).toBe(100 + 200); // 300
    expect(s.charas[1]!.state.TCVAR[TCVAR_ID.料理評価値]).toBe(500);
  });
  it("奇跡 taste sets FLAG:幸運補正 = 5 (ERB 649)", () => {
    const s = seedMaster(buildEmptyGameState());
    setDish(s, seedDish({ name: "x", type: "主食", taste: "奇跡/" }));
    eatMeal(s, 0, zeroRng);
    expect(getTflag(s, TFLAG_ID.幸運補正)).toBe(5);
  });

  // --- P4 仕込み(下药) / 添加物 (ERB 657-697) ---
  it("添加物 栄養強化剤 → ×1.1 回復率 (主食 体力 400 → 440)", () => {
    const s = seedMaster(buildEmptyGameState());
    setDish(s, seedDish({ name: "x", type: "主食", drg2: 518 })); // 栄養強化剤
    eatMeal(s, 0, zeroRng);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(100 + 440); // 400 ‰ ×1.1
  });
  it("仕込み 媚薬 → TCVAR:媚薬 = 210 on a non-master eater", () => {
    const s = buildEmptyGameState();
    seedHuman(s, 1);
    setDish(s, seedDish({ name: "x", type: "主食", basepoint: 500, drg: 41 })); // 媚薬
    eatMeal(s, 1, zeroRng);
    expect(s.charas[1]!.state.TCVAR[TCVAR_ID.媚薬]).toBe(210);
  });
  it("仕込み 睡眠薬 → 睡眠薬強度 = 2 + 睡眠薬茶使用 = 1", () => {
    const s = buildEmptyGameState();
    seedHuman(s, 1);
    setDish(s, seedDish({ name: "x", type: "主食", basepoint: 500, drg: 252 })); // 睡眠薬
    eatMeal(s, 1, zeroRng);
    expect(s.charas[1]!.state.TCVAR[TCVAR_ID.睡眠薬強度]).toBe(2);
    expect(s.charas[1]!.state.TCVAR[TCVAR_ID.睡眠薬茶使用]).toBe(1);
  });
  it("仕込み does NOT stamp the MASTER (ERB: ARG != MASTER)", () => {
    const s = seedMaster(buildEmptyGameState());
    setDish(s, seedDish({ name: "x", type: "主食", drg: 41 }));
    eatMeal(s, 0, zeroRng);
    expect(s.master.state.TCVAR[TCVAR_ID.媚薬] ?? 0).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// canEatMeal (@COM414_実食 gate)
// ---------------------------------------------------------------------------

describe("state/dish — canEatMeal (ERB 174-187)", () => {
  it("a fresh 人类 chara can eat", () => {
    const s = buildEmptyGameState();
    seedHuman(s, 1);
    expect(canEatMeal(s, 1, false)).toBe(true);
  });
  it("rejects a sleeping chara", () => {
    const s = buildEmptyGameState();
    seedHuman(s, 1, { sleeping: true });
    expect(canEatMeal(s, 1, false)).toBe(false);
  });
  it("rejects a 衰弱 chara", () => {
    const s = buildEmptyGameState();
    seedHuman(s, 1, { decay: true });
    expect(canEatMeal(s, 1, false)).toBe(false);
  });
  it("rejects a chara not yet hungry (clock forward)", () => {
    const s = buildEmptyGameState();
    seedHuman(s, 1);
    s.time.tickValue = 100;
    riseFullness(s, 1, "主食", 360); // clock → 460
    expect(canEatMeal(s, 1, false)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// computeMealSources (@COM414_実食 SOURCE)
// ---------------------------------------------------------------------------

describe("state/dish — computeMealSources (ERB 191-289)", () => {
  it("plain dish (評価値 500): 歓楽 2400→3600 / 受動 480→720, tflag193=0", () => {
    // eatMeal first (sets 評価値=500). eCoef=12, timeCoef=2, BONUS ×1.5.
    const s = buildEmptyGameState();
    seedHuman(s, 1);
    setDish(s, seedDish({ name: "x", type: "主食", basepoint: 500 }));
    eatMeal(s, 1, zeroRng);
    const r = computeMealSources(s, 1, 40, true, 0, zeroRng);
    expect(r.sources[SOURCE_ID.歓楽]).toBe(3600);
    expect(r.sources[SOURCE_ID.受動]).toBe(720);
    expect(r.sources[SOURCE_ID.征服]).toBeUndefined();
    expect(r.sources[SOURCE_ID.不潔]).toBeUndefined();
    expect(r.tflag193).toBe(0);
    // 評価値 500 → KIGEN_CHANGE(30,1) → 心情 +1.
    expect(s.charas[1]!.state.TALENT[TALENT_ID.心情]).toBe(1);
  });
  it("tflag194=1 grants 露出 1000 only to an eater who is themselves uncovered (ERB 264-265)", () => {
    // @COM414 sets 194=1 when ANY present character lacks 下半身内衣２, but the
    // 1000 露出 source is gated per eater on their own EQUIP slot.
    const uncovered = buildEmptyGameState();
    seedHuman(uncovered, 1);
    setDish(uncovered, seedDish({ name: "涮涮锅", type: "主食", basepoint: 500 }));
    eatMeal(uncovered, 1, zeroRng);
    expect(computeMealSources(uncovered, 1, 40, true, 1, zeroRng).sources[SOURCE_ID.露出]).toBe(1000);

    const dressed = buildEmptyGameState();
    seedHuman(dressed, 1);
    dressed.charas[1]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 101;
    setDish(dressed, seedDish({ name: "涮涮锅", type: "主食", basepoint: 500 }));
    eatMeal(dressed, 1, zeroRng);
    expect(computeMealSources(dressed, 1, 40, true, 1, zeroRng).sources[SOURCE_ID.露出]).toBeUndefined();

    // tflag194 = 0 (any other dish) never grants it.
    const plain = buildEmptyGameState();
    seedHuman(plain, 1);
    setDish(plain, seedDish({ name: "x", type: "主食", basepoint: 500 }));
    eatMeal(plain, 1, zeroRng);
    expect(computeMealSources(plain, 1, 40, true, 0, zeroRng).sources[SOURCE_ID.露出]).toBeUndefined();
  });
  it("good dish (評価値 1005): tflag193=1, eCoef 45 → 歓楽 13500", () => {
    // bp 900 + 神力 + 人类 → 評価値 1005 (≥750). eCoef 45, BONUS ×1.5.
    const s = buildEmptyGameState();
    seedHuman(s, 1);
    setDish(s, seedDish({ name: "x", type: "主食", taste: "神力/", basepoint: 900 }));
    eatMeal(s, 1, zeroRng);
    expect(s.charas[1]!.state.TCVAR[TCVAR_ID.料理評価値]).toBe(1005);
    const r = computeMealSources(s, 1, 40, true, 0, zeroRng);
    expect(r.sources[SOURCE_ID.歓楽]).toBe(13500);
    expect(r.sources[SOURCE_ID.受動]).toBe(2700);
    expect(r.tflag193).toBe(1);
  });
  it("bad dish (評価値 285): tflag193=-1, 不潔/反感 = 144, 歓楽 0", () => {
    // bp 500 + 劣化 → 評価値 285 (<400). eCoef 0. degradation=1.
    // dirty = 1 * (100 - trunc(285/10)) * 2 = 1 * 72 * 2 = 144.
    const s = buildEmptyGameState();
    seedHuman(s, 1);
    setDish(s, seedDish({ name: "x", type: "主食", taste: "劣化/", basepoint: 500 }));
    eatMeal(s, 1, zeroRng);
    const r = computeMealSources(s, 1, 40, true, 0, zeroRng);
    expect(r.sources[SOURCE_ID.歓楽]).toBe(0);
    expect(r.sources[SOURCE_ID.受動]).toBe(0);
    expect(r.sources[SOURCE_ID.不潔]).toBe(144);
    expect(r.sources[SOURCE_ID.反感]).toBe(144);
    expect(r.tflag193).toBe(-1);
    // 評価値 <400, mood 0 ≥0 → KIGEN_CHANGE(100,-1) → 心情 -1.
    expect(s.charas[1]!.state.TALENT[TALENT_ID.心情]).toBe(-1);
  });
  it("tflag194=1 (涮涮锅) adds 露出 1000 (ERB 264-265, EQUIP deferred)", () => {
    const s = buildEmptyGameState();
    seedHuman(s, 1);
    setDish(s, seedDish({ name: "x", type: "主食", basepoint: 500 }));
    eatMeal(s, 1, zeroRng);
    const r = computeMealSources(s, 1, 40, false, 1, zeroRng);
    expect(r.sources[SOURCE_ID.露出]).toBe(1000);
  });
  it("no BONUS: 歓楽 stays 2400 (no ×1.5)", () => {
    const s = buildEmptyGameState();
    seedHuman(s, 1);
    setDish(s, seedDish({ name: "x", type: "主食", basepoint: 500 }));
    eatMeal(s, 1, zeroRng);
    const r = computeMealSources(s, 1, 40, false, 0, zeroRng);
    expect(r.sources[SOURCE_ID.歓楽]).toBe(2400);
    expect(r.sources[SOURCE_ID.受動]).toBe(480);
  });
  it("advances the eater's 同行 by EAT_TIME (ERB 292-293)", () => {
    const s = buildEmptyGameState();
    seedHuman(s, 1);
    s.charas[1]!.state.CFLAG[CFLAG_ID.同行] = 10;
    setDish(s, seedDish({ name: "x", type: "主食", basepoint: 500 }));
    eatMeal(s, 1, zeroRng);
    computeMealSources(s, 1, 40, true, 0, zeroRng);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.同行]).toBe(10 + 40);
  });
});

// ---------------------------------------------------------------------------
// reviewDish — per-chara taste (GETMETH_STR キャラデータ + TALENT arms + season)
// ---------------------------------------------------------------------------

describe("state/dish — reviewDish per-chara taste (ERB 758-807, 826-834)", () => {
  afterEach(() => {
    setCharaDataTable(null);
  });

  /** Seed a NON-人类 NPC (race arms inert → only the personal/talent/season
   *  arms move the number) co-present with the master. */
  function seedPlain(state: ReturnType<typeof buildEmptyGameState>, charaNum: number) {
    const loc = state.master.location || "神社:居間";
    state.master.location = loc;
    state.charas[charaNum] = { charaNum, location: loc, state: emptyCharaSlotState() };
    return state;
  }

  it("foodLike hit raises 評価値 (non-人类 would score 500 without it)", () => {
    // good: personal 神力×1 → TASTE_GOOD 380; bad 0 → value = 380*500*2/680 = 558.
    const s = buildEmptyGameState();
    seedPlain(s, 1);
    setCharaDataTable({ 1: { foodLike: "神力/" } });
    setDish(s, seedDish({ name: "x", type: "主食", taste: "神力/", basepoint: 500 }));
    expect(reviewDish(s, 1, zeroRng)).toBe(558);
  });

  it("personal weight counts multiplicities (foodLike ×2 → 605)", () => {
    // TASTE_GOOD = 300 + 80*2 = 460; value = 460*1000/760 = 605.
    const s = buildEmptyGameState();
    seedPlain(s, 1);
    setCharaDataTable({ 1: { foodLike: "神力/神力/" } });
    setDish(s, seedDish({ name: "x", type: "主食", taste: "神力/", basepoint: 500 }));
    expect(reviewDish(s, 1, zeroRng)).toBe(605);
  });

  it("foodDislike hit lowers 評価値 (減点 is 1.5× weight)", () => {
    // bad: personal 妖力×1 matches the taste → b=1 → TASTE_BAD 450;
    // TASTE_GOOD 300 → value = 300*1000/750 = 400 (500 without the dislike).
    const s = buildEmptyGameState();
    seedPlain(s, 1);
    setCharaDataTable({ 1: { foodDislike: "妖力/" } });
    setDish(s, seedDish({ name: "x", type: "主食", taste: "妖力/", basepoint: 500 }));
    expect(reviewDish(s, 1, zeroRng)).toBe(400);
  });

  it("幼稚 likes 母亲的味道 + 儿童午餐×5 (ERB 788-792)", () => {
    // good: 母亲的味道×1 + 儿童午餐×5 = 6 → TASTE_GOOD 780;
    // value = 780*1000/1080 = 722.
    const s = buildEmptyGameState();
    seedPlain(s, 1);
    s.charas[1]!.state.TALENT[TALENT_ID.幼稚] = 1;
    setDish(s, seedDish({ name: "x", type: "主食", taste: "母亲的味道/儿童午餐/", basepoint: 500 }));
    expect(reviewDish(s, 1, zeroRng)).toBe(722);
  });

  it("動物耳 likes まんま×3 (ERB 800)", () => {
    // TASTE_GOOD = 300 + 80*3 = 540; value = 540*1000/840 = 642.
    const s = buildEmptyGameState();
    seedPlain(s, 1);
    s.charas[1]!.state.TALENT[TALENT_ID.動物耳] = 1;
    setDish(s, seedDish({ name: "x", type: "主食", taste: "まんま/", basepoint: 500 }));
    expect(reviewDish(s, 1, zeroRng)).toBe(642);
  });

  it("夏 likes 冷, 冬 likes 温暖, and a personal dislike suppresses the arm (803-807)", () => {
    const summer = buildEmptyGameState();
    summer.time.season = 2; // SEASON_SUMMER
    seedPlain(summer, 1);
    setDish(summer, seedDish({ name: "x", type: "主食", taste: "冷/", basepoint: 500 }));
    expect(reviewDish(summer, 1, zeroRng)).toBe(558); // good ×1 → 380:300

    const winter = buildEmptyGameState();
    winter.time.season = 4; // SEASON_WINTER
    seedPlain(winter, 1);
    setDish(winter, seedDish({ name: "x", type: "主食", taste: "温暖/", basepoint: 500 }));
    expect(reviewDish(winter, 1, zeroRng)).toBe(558);

    // personal foodDislike 冷 → the seasonal arm is suppressed → 400
    // (good 0, bad 冷×1 → 300:450).
    const suppressed = buildEmptyGameState();
    suppressed.time.season = 2;
    seedPlain(suppressed, 1);
    setCharaDataTable({ 1: { foodDislike: "冷/" } });
    setDish(suppressed, seedDish({ name: "x", type: "主食", taste: "冷/", basepoint: 500 }));
    expect(reviewDish(suppressed, 1, zeroRng)).toBe(400);
  });

  it("恋慕 adds 嫉妬×3 to the dislike list; the DISH_ASSI gets 嫉妬×3 liked (826-834)", () => {
    const admirer = buildEmptyGameState();
    seedPlain(admirer, 1);
    admirer.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 1;
    // bad: 嫉妬×3 matches the taste → b=3 → TASTE_BAD 750 → value = 285.
    setDish(admirer, seedDish({ name: "x", type: "主食", taste: "嫉妬/", basepoint: 500 }));
    expect(reviewDish(admirer, 1, zeroRng)).toBe(285);

    // Same dish but the chara IS the assistant → 嫉妬×3 liked → 642.
    const assistant = buildEmptyGameState();
    seedPlain(assistant, 1);
    setDish(assistant, seedDish({ name: "x", type: "主食", taste: "嫉妬/", basepoint: 500, assi: 1 }));
    expect(reviewDish(assistant, 1, zeroRng)).toBe(642);
  });
});


// ---------------------------------------------------------------------------
// reviewDish — race arms (CHECK_CHARA: ERB 770-786, 816-824)
// ---------------------------------------------------------------------------

describe("state/dish — reviewDish race arms (ERB 770-786, 816-824)", () => {
  /** Chara 1 carries exactly one race talent, optionally also 人类 (半人类). */
  function withRace(
    race: keyof typeof TALENT_ID,
    opts: { human?: boolean; addRace?: number } = {},
  ) {
    const s = buildEmptyGameState();
    const loc = "神社:居間";
    s.master.location = loc;
    const st = emptyCharaSlotState();
    if (opts.human) st.TALENT[TALENT_ID.人类] = 1;
    st.TALENT[TALENT_ID[race]] = opts.addRace ?? 1;
    s.charas[1] = { charaNum: 1, location: loc, state: st };
    return s;
  }
  const dish = (taste: string) => seedDish({ name: "x", type: "主食", taste, basepoint: 500 });

  it("妖怪 (not 半人类) likes 妖力 (770-771)", () => {
    const s = withRace("妖怪");
    setDish(s, dish("妖力/"));
    // good 妖力×1 → 380:300 → 380*500*2/680 = 558.
    expect(reviewDish(s, 1, zeroRng)).toBe(558);
  });
  it("半人类 loses the 妖怪 like and picks up the 人类 dislike of 妖力 (770 + 819-821)", () => {
    // 人类 + 妖怪 → 半人类. Upstream gates the 妖怪 like on `!半人类` (770) and
    // the human dislike on `!STRCOUNT(good,"妖力")` (820), so the two net out
    // to a pure penalty: good 300, bad 450 → 300*500*2/750 = 400.
    const s = withRace("妖怪", { human: true });
    setDish(s, dish("妖力/"));
    expect(reviewDish(s, 1, zeroRng)).toBe(400);
  });
  it("妖精 likes 生命力 (775-777)", () => {
    const s = withRace("妖精");
    setDish(s, dish("生命力/"));
    expect(reviewDish(s, 1, zeroRng)).toBe(558);
  });
  it("魔法使 is 追加種族 == 2 and likes 魔力 (778-780)", () => {
    const magician = withRace("追加種族", { addRace: 2 });
    setDish(magician, dish("魔力/"));
    expect(reviewDish(magician, 1, zeroRng)).toBe(558);
    // …but 追加種族 1 (巫女) is not a 魔法使 and takes no such like.
    const miko = withRace("追加種族", { addRace: 1 });
    setDish(miko, dish("魔力/"));
    expect(reviewDish(miko, 1, zeroRng)).toBe(500);
  });
  it("付喪神 likes 鬼の魔力 ×3 (784-786)", () => {
    const s = withRace("付喪神");
    setDish(s, dish("鬼の魔力/"));
    // good 鬼の魔力×3 → 300 + 80*3 = 540; bad 300 → 540*500*2/840 = 642.
    expect(reviewDish(s, 1, zeroRng)).toBe(642);
  });
  it("幽霊 dislikes 神力, 神霊 dislikes 妖力 (816-821)", () => {
    const ghost = withRace("幽霊");
    setDish(ghost, dish("神力/"));
    // bad 神力×1 → 450; good 300 → 300*500*2/750 = 400.
    expect(reviewDish(ghost, 1, zeroRng)).toBe(400);

    const divine = withRace("神霊");
    setDish(divine, dish("妖力/"));
    expect(reviewDish(divine, 1, zeroRng)).toBe(400);
  });
  it("幽霊 likes 霊障 unless their own dislike list already carries it (781-783)", () => {
    const s = withRace("幽霊");
    setDish(s, dish("霊障/"));
    expect(reviewDish(s, 1, zeroRng)).toBe(558); // 霊障 counts as a like

    // A personal 霊障 dislike suppresses the race like, leaving the dislike.
    const disliking = withRace("幽霊");
    setCharaDataTable({ 1: { foodDislike: "霊障/" } });
    setDish(disliking, dish("霊障/"));
    expect(reviewDish(disliking, 1, zeroRng)).toBe(400);
    setCharaDataTable(null);
  });
});

// ---------------------------------------------------------------------------
// mealTrustSeed — TFLAG:信頼度管理 (`@COM414` ERB 139 / `@COM415` ERB 93)
// ---------------------------------------------------------------------------

describe("state/dish — mealTrustSeed (TFLAG:信頼度管理)", () => {
  function seeded() {
    const s = buildEmptyGameState();
    const st = emptyCharaSlotState();
    s.charas[1] = { charaNum: 1, location: s.master.location, state: st };
    return { s, st };
  }
  it("maps the TARGET's 評価値 to 1..5 by `(評価値/100)/2 + 1` (ERA integer division)", () => {
    const { s, st } = seeded();
    const at = (v: number) => { st.TCVAR[TCVAR_ID.料理評価値] = v; return mealTrustSeed(s, 1); };
    expect(at(0)).toBe(1);    // 0/100 = 0 → 0/2 = 0 → 1
    expect(at(99)).toBe(1);
    expect(at(200)).toBe(2);  // 2/2 = 1 → 2
    expect(at(500)).toBe(3);  // 5/2 = 2 → 3
    expect(at(800)).toBe(5);  // 8/2 = 4 → 5
    expect(at(999)).toBe(5);
  });
  it("returns 0 — no TRUST_CALC — once 诶嘿嘿 or 睡眠 closes the upstream gate", () => {
    const { s, st } = seeded();
    st.TCVAR[TCVAR_ID.料理評価値] = 900;
    expect(mealTrustSeed(s, 1)).toBe(5);

    st.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(mealTrustSeed(s, 1)).toBe(0);
    st.CFLAG[CFLAG_ID.诶嘿嘿] = 0;
    st.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(mealTrustSeed(s, 1)).toBe(0);
  });
});
