/**
 * Parity QA P-15 — SOURCE_CHECK pipeline completion: the three subsystems
 * that were missing when low-favor 性骚扰 (e.g. 掀裙子[330]) settled only
 * "halfway":
 *   ① 反感 → 憤怒 (BASE:憤怒 accrual + GET_ANGRY overflow → 不機嫌/勃然大怒).
 *   ② MARK_GOT_CHECK 反発刻印 (brand earned from CUP:反感 → 心情/従順 drop).
 *   ③ TRUST_CALC (信頼度 delta, gated on a non-zero trust seed).
 *
 * Driven through `applySourceCheck` (the FAVOR/MARK/TRUST authority) with
 * hand-computed SOURCE quanta. A clean target's 反感 converter:
 *   sourceHankan: local = trunc(反感 * (10 - 3*心情)/10), 心情=0 → ×1;
 *   then × hankanJujunMul(従順+親密) — at 0 that's ×2.0 — so CUP:反感 = 反感×2.
 */
import { describe, it, expect } from "vitest";
import { applySourceCheck } from "../../../runtime/command/source-check.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
  MARK_ID,
  PALAM_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import type { GameState } from "../../../runtime/state/index.js";

/** A target with seeded MAXBASE (so the 憤怒 arm is active) + ABL/TALENT. */
function withTarget(opts: {
  abl?: Record<number, number>;
  talent?: Record<number, number>;
  base?: Record<number, number>;
  maxbase?: Record<number, number>;
  cflag?: Record<number, number>;
} = {}): GameState {
  const state = buildEmptyGameState();
  state.charas[1] = {
    charaNum: 1,
    location: "0",
    state: {
      ...emptyCharaSlotState(),
      ABL: { ...opts.abl },
      TALENT: { ...opts.talent },
      BASE: { ...opts.base },
      MAXBASE: { [BASE_ID.憤怒]: 1000, [BASE_ID.理性]: 1000, [BASE_ID.情緒]: 1000, ...opts.maxbase },
      CFLAG: { ...opts.cflag },
    },
  };
  return state;
}

describe("P-15 ① 反感 → 憤怒", () => {
  it("a small 反感 quantum accrues BASE:憤怒 without overflowing the cap", () => {
    // SOURCE:反感=100 → CUP:反感=200 (brands nothing, <500). S-1 情緒上昇 runs
    // FIRST and the 憤怒上昇値 formula reads the freshly-raised BASE:情緒 (ERB
    // 224 sets it, 247 reads it). FAVOR_CALC local = +45 (歓楽 baseline at src 0)
    // − 17 (反感) = 28 → 情緒上昇 = trunc(MIN(親密+1,10)*28/3) = trunc(28/3) = 9
    // → BASE:情緒 = 9. Then 憤怒上昇値 =
    // 100*3*(2000-9)*(500+0) / ((2000+9)*(500+1000)) = trunc(298650000/3013500) = 99.
    const s = withTarget();
    applySourceCheck(s, 1, { [SOURCE_ID.反感]: 100 });
    const t = s.charas[1]!.state;
    expect(t.BASE[BASE_ID.情緒]).toBe(9); // S-1 情緒上昇 ran first
    expect(t.BASE[BASE_ID.憤怒]).toBe(99);
    expect(t.CFLAG[CFLAG_ID.勃然大怒] ?? 0).toBe(0); // not yet at cap
  });

  it("a large 反感 quantum overflows 憤怒 → GET_ANGRY (cap + 不機嫌 + 勃然大怒)", () => {
    // SOURCE:反感=2000 → 憤怒上昇値 way over the 1000 cap → GET_ANGRY pins it.
    const s = withTarget();
    const result = applySourceCheck(s, 1, { [SOURCE_ID.反感]: 2000 });
    const t = s.charas[1]!.state;
    expect(t.BASE[BASE_ID.憤怒]).toBe(1000); // clamped to MAXBASE
    expect(t.CFLAG[CFLAG_ID.勃然大怒]).toBe(1);
    expect(t.CFLAG[CFLAG_ID.不機嫌]).toBe(1);
    expect(t.TALENT[TALENT_ID.心情]).toBe(-1);
    expect(result.transitions).toContainEqual({
      kind: "anger-entered",
      charaNum: 1,
    });
  });

  it("no MAXBASE:憤怒 → the anger arm no-ops (never zeroes seeded 憤怒)", () => {
    const s = withTarget({ base: { [BASE_ID.憤怒]: 300 }, maxbase: { [BASE_ID.憤怒]: 0 } });
    applySourceCheck(s, 1, { [SOURCE_ID.反感]: 2000 });
    expect(s.charas[1]!.state.BASE[BASE_ID.憤怒]).toBe(300); // untouched
  });
});

describe("time-stop gate — @FAVOR_CALC:13-14 (FLAG:70 && CFLAG:344==0 → RETURN)", () => {
  it("a frozen (time-stopped, unaware) target gains NO 憤怒 / 好感度 from 反感", () => {
    const s = withTarget();
    s.flagStore[FLAG_ID.時間停止] = 1; // world time stopped
    // Chara #1 has NOT been consciously acted-on during time-stop (344 unset).
    const t = s.charas[1]!.state;
    const angerBefore = t.BASE[BASE_ID.憤怒] ?? 0;
    const favorBefore = t.CFLAG[CFLAG_ID.好感度] ?? 0;
    const rebellionBefore = t.MARK[MARK_ID.反発刻印] ?? 0;
    const aversionBefore = t.PALAM[PALAM_ID.反感] ?? 0;
    const r = applySourceCheck(s, 1, { [SOURCE_ID.反感]: 2000 });
    expect(t.BASE[BASE_ID.憤怒] ?? 0).toBe(angerBefore); // no anger accrued
    expect(t.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(favorBefore); // no affection change
    expect(t.MARK[MARK_ID.反発刻印] ?? 0).toBe(rebellionBefore);
    expect(t.PALAM[PALAM_ID.反感] ?? 0).toBe(aversionBefore);
    expect(r.favorDelta).toBe(0);
  });

  it("once the target is consciously acted-on (CFLAG:344!=0), settlement resumes", () => {
    const s = withTarget({ cflag: { [CFLAG_ID.時間停止行動]: 2 } });
    s.flagStore[FLAG_ID.時間停止] = 1;
    applySourceCheck(s, 1, { [SOURCE_ID.反感]: 2000 });
    // Any nonzero 344 value lets settlement resume → 憤怒 clamps to cap.
    expect(s.charas[1]!.state.BASE[BASE_ID.憤怒]).toBe(1000);
  });
});

describe("P-15 ② MARK_GOT_CHECK 反発刻印", () => {
  it("CUP:反感 in [500,1000] → 反発刻印 = 1 + 不機嫌/勃然大怒", () => {
    // SOURCE:反感=300 → CUP:反感=600 → band [500,1000] → brand 1.
    const s = withTarget();
    const result = applySourceCheck(s, 1, { [SOURCE_ID.反感]: 300 });
    const t = s.charas[1]!.state;
    expect(t.MARK[MARK_ID.反発刻印]).toBe(1);
    expect(t.MARK[MARK_ID.反発取得履歴]).toBe(1);
    expect(t.CFLAG[CFLAG_ID.不機嫌]).toBe(1);
    expect(result.transitions).toEqual([
      { kind: "rebellion-mark-acquired", charaNum: 1, level: 1 },
      { kind: "anger-entered", charaNum: 1 },
    ]);
  });

  it("CUP:反感 > 2000 → 反発刻印 = 3 + ABL:従順/親密 drop", () => {
    // SOURCE:反感=2000 → CUP:反感=4000 (>2000) → brand 3; 従順=4 → -2 = 2.
    const s = withTarget({ abl: { [ABL_ID.従順]: 4, [ABL_ID.親密]: 4 } });
    // 従順+親密=8 → hankanJujunMul(8)=0.75, so CUP:反感 = trunc(2000)*0.75=1500
    // → band [1001,2000] → brand 2 (not 3). 従順 4→3, 親密 4→3.
    applySourceCheck(s, 1, { [SOURCE_ID.反感]: 2000 });
    const t = s.charas[1]!.state;
    expect(t.MARK[MARK_ID.反発刻印]).toBe(2);
    expect(t.ABL[ABL_ID.従順]).toBe(3);
    expect(t.ABL[ABL_ID.親密]).toBe(3);
  });

  it("反発抑制 talent → MARK_GOT_CHECK skips branding entirely", () => {
    const s = withTarget({ talent: { [TALENT_ID.反発抑制]: 1 } });
    applySourceCheck(s, 1, { [SOURCE_ID.反感]: 2000 });
    expect(s.charas[1]!.state.MARK[MARK_ID.反発刻印] ?? 0).toBe(0);
  });
});

describe("P-15 ③ TRUST_CALC", () => {
  it("does NOT run when the trust seed is 0 (faithful gate)", () => {
    const s = withTarget();
    applySourceCheck(s, 1, { [SOURCE_ID.歓楽]: 5000 }, 0, 0);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] ?? 0).toBe(0);
  });

  it("a positive trust seed + trust-sources raises CFLAG:信頼度", () => {
    // 歓楽 source feeds the trust LOCAL (hasUpper) so trust is written.
    const s = withTarget({ abl: { [ABL_ID.親密]: 10 } });
    applySourceCheck(s, 1, { [SOURCE_ID.歓楽]: 5000, [SOURCE_ID.恭順]: 2000 }, 0, 5);
    expect((s.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] ?? 0)).toBeGreaterThan(0);
  });

  it("fresh 路人 receives the upstream +10 trust head-start", () => {
    const normal = withTarget();
    applySourceCheck(normal, 1, { [SOURCE_ID.歓楽]: 5000 }, 0, 5);
    const mob = withTarget({ talent: { [TALENT_ID.路人]: 1 } });
    applySourceCheck(mob, 1, { [SOURCE_ID.歓楽]: 5000 }, 0, 5);
    expect(
      (mob.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] ?? 0) -
        (normal.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] ?? 0),
    ).toBe(10);
  });

  it("trust does not run while the target is in 诶嘿嘿 (gate)", () => {
    const s = withTarget({ abl: { [ABL_ID.親密]: 10 }, cflag: { [CFLAG_ID.诶嘿嘿]: 1 } });
    applySourceCheck(s, 1, { [SOURCE_ID.歓楽]: 5000 }, 0, 5);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] ?? 0).toBe(0);
  });
});
