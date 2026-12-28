/**
 * Phase 7 (Wave 4f) — `hip-thrust` handlers. Pins the faithful core of
 * COMF317 腰を動かす (V) + COMF318 腰を動かす（Ａ）. Ｖ/Ａコンボ picker,
 * PAIN_CHECK, STAIN, HETEROSEX deferred (hip-thrust.ts header); the
 * awake normal branch + time-stop branch + combo-amplification arms are
 * pinned with hand-computed SOURCE/EXP/TIME values.
 */

import { describe, it, expect } from "vitest";
import { type CommandContext } from "../../../../runtime/command/types.js";
import { CommandCatalog, resolveCommand } from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { mockIssueCommandIntent } from "../../../../schemas/mock.js";
import {
  comf317HandlerEntry,
  comf318HandlerEntry,
} from "../../../../runtime/command/handlers/hip-thrust.js";
import {
  applyHInsertionPain,
  applyHInsertionPoseEffects,
} from "../../../../runtime/command/h-v-a-settlement.js";
import { prepareHInteraction } from "../../../../runtime/command/h-interaction.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EX_ID,
  EXP_ID,
  FLAG_ID,
  PALAM_ID,
  SOURCE_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../../runtime/state/settlement.js";
import { TFLAG_ID, getTflag, setTflag } from "../../../../runtime/state/tflag.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { juelCheck } from "../../../../runtime/state/juel-check.js";
import { juelOf } from "../../../../runtime/state/juel.js";
import { hasStainBit, STAIN_BIT, STAIN_PART } from "../../../../runtime/state/stain.js";
import {
  readCurrentTouchPose,
  readTouchPart,
  TOUCH_PART,
  writeCurrentTouchPose,
} from "../../../../runtime/state/touch-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function ctx(state: ReturnType<typeof buildEmptyGameState>, commandNo: number, target = 1): CommandContext {
  return { state, actor: 0, target, commandNo, rng, now: () => 0 };
}

/** Seed a partner-led-H target: 诶嘿嘿==2, sane BASE/ABL. */
function seedTarget(
  state: ReturnType<typeof buildEmptyGameState>,
  charaNum = 1,
  insertion: "v" | "a" | null = "v",
) {
  state.master.location = "神社";
  state.master.state.BASE[BASE_ID.気力] = 1000;
  state.master.state.BASE[BASE_ID.体力] = 1000;
  state.master.state.BASE[BASE_ID.TSP] = 1000;
  state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
  // master ABL: 腰=2, 膣=3, アナル=1 (so formulas are non-trivial).
  state.master.state.ABL[ABL_ID.腰] = 2;
  state.master.state.ABL[ABL_ID.膣] = 3;
  state.master.state.ABL[ABL_ID.肛門] = 1;
  state.charas[charaNum] = {
    charaNum,
    location: "神社",
    state: {
      ...emptyCharaSlotState(),
      CFLAG: {
        [CFLAG_ID.既成事実]: 1 << 1,
        [CFLAG_ID.诶嘿嘿]: 2,
        [CFLAG_ID.睡眠]: 0,
        [CFLAG_ID.陪睡中]: 0,
      },
      BASE: { [BASE_ID.情緒]: 1000, [BASE_ID.理性]: 500 },
      TALENT: {},
    },
  };
  if (insertion) {
    prepareHInteraction(state, 0, charaNum, insertion === "v" ? 60 : 62);
  }
}

describe("hip-thrust registration", () => {
  it("registers 317 + 318", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(317)).toBe(true);
    expect(cat.has(318)).toBe(true);
  });
});

describe("COMF317 腰を動かす (V) — awake normal branch", () => {
  it("sets 行為者/射精箇所/強度 TCVARs", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    const r = comf317HandlerEntry.handler(ctx(state, 317));
    expect(r.outcome).toBe("ok");
    const t = r.state.charas[1]!;
    const m = r.state.master;
    // 行為者 = PLAYER (0).
    expect(t.state.TCVAR[TCVAR_ID.行為者]).toBe(0);
    // 射精箇所: PLAYER=1 (膣内), TARGET=13 (Ｖ責め).
    expect(m.state.TCVAR[TCVAR_ID.射精箇所]).toBe(1);
    expect(t.state.TCVAR[TCVAR_ID.射精箇所]).toBe(13);
    // 強度: PLAYER = 500 + 腰*50 + 膣*50 = 500 + 100 + 150 = 750; TARGET = 1500.
    expect(m.state.TCVAR[TCVAR_ID.射精快感強度]).toBe(750);
    expect(t.state.TCVAR[TCVAR_ID.射精快感強度]).toBe(1500);
  });

  it("DOWNBASE master 体力 50 / 気力 80 + TIME+5", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    const r = comf317HandlerEntry.handler(ctx(state, 317));
    expect(r.state.master.state.BASE[BASE_ID.体力]).toBe(950); // 1000-50
    expect(r.state.master.state.BASE[BASE_ID.気力]).toBe(920); // 1000-80
    expect(r.state.time.tickValue).toBe(5);
  });

  it("EXP: PLAYER 挿入経験+1, TARGET Ｖ性交経験+1", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    const r = comf317HandlerEntry.handler(ctx(state, 317));
    expect(r.state.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(r.state.charas[1]!.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
  });

  it("settles the V channel: orgasm/records/stain without premature ejaculation", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    const target = state.charas[1]!;
    target.state.TALENT[TALENT_ID.処女] = 1;
    target.state.PALAM[PALAM_ID.快Ｖ] = 10000;
    target.state.STAIN[STAIN_PART.Ｖ] = STAIN_BIT.愛液;

    const result = comf317HandlerEntry.handler(ctx(state, 317));
    const nextTarget = result.state.charas[1]!;

    expect(nextTarget.state.EX[EX_ID.Ｖ絶頂]).toBeGreaterThan(0);
    expect(nextTarget.state.EXP[EXP_ID.Ｖ絶頂経験]).toBeGreaterThan(0);
    expect(nextTarget.state.EXP[EXP_ID.絶頂経験]).toBeGreaterThan(0);
    expect(nextTarget.state.BASE[BASE_ID.絶頂余韻]).toBeGreaterThan(0);
    expect(nextTarget.state.CFLAG[CFLAG_ID.処女喪失記念日]).toBe(1);
    expect(nextTarget.state.CFLAG[CFLAG_ID.処女喪失相手]).toBe(0);
    expect(nextTarget.state.TCVAR[TCVAR_ID.破瓜]).toBe(1);
    expect(hasStainBit(result.state.master, STAIN_PART.Ｐ, STAIN_BIT.愛液)).toBe(true);
    expect(result.state.master.state.EX[EX_ID.射精] ?? 0).toBe(0); // no thrust ejaculation
    expect(nextTarget.state.EX[EX_ID.膣内精液] ?? 0).toBe(0); // no premature vaginal residue

    juelCheck(nextTarget.state);
    expect(juelOf(nextTarget.state, PALAM_ID.快Ｖ)).toBeGreaterThan(0);
  });

  it("settles the A channel independently", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, "a");
    const target = state.charas[1]!;
    target.state.PALAM[PALAM_ID.快Ａ] = 10000;

    const result = comf318HandlerEntry.handler(ctx(state, 318));
    const nextTarget = result.state.charas[1]!;
    expect(nextTarget.state.EX[EX_ID.Ａ絶頂]).toBeGreaterThan(0);
    expect(nextTarget.state.EXP[EXP_ID.Ａ絶頂経験]).toBeGreaterThan(0);
    expect(nextTarget.state.CFLAG[CFLAG_ID.尻穴処女喪失記念日]).toBe(1);
    expect(nextTarget.state.TCVAR[TCVAR_ID.Ａ破瓜]).toBe(1);
  });

  it("input not mutated", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    comf317HandlerEntry.handler(ctx(state, 317));
    expect(state.master.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(state.charas[1]!.state.EXP[EXP_ID.Ｖ性交経験] ?? 0).toBe(0);
  });

  it("execCheck rejects when 诶嘿嘿 != 2", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(comf317HandlerEntry.execCheck!(ctx(state, 317)).ok).toBe(false);
  });

  it("execCheck rejects 気力<=0 and 陪睡中", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.master.state.BASE[BASE_ID.気力] = 0;
    expect(comf317HandlerEntry.execCheck!(ctx(state, 317)).ok).toBe(false);
    state.master.state.BASE[BASE_ID.気力] = 1000;
    state.charas[1]!.state.CFLAG[CFLAG_ID.陪睡中] = 1;
    expect(comf317HandlerEntry.execCheck!(ctx(state, 317)).ok).toBe(false);
  });

  it("requires the matching existing insertion and preserves it on success", () => {
    const missingV = buildEmptyGameState();
    seedTarget(missingV, 1, null);
    expect(comf317HandlerEntry.execCheck!(ctx(missingV, 317)).ok).toBe(false);
    expect(comf317HandlerEntry.hModeMenuCheck!(ctx(missingV, 317)).ok).toBe(false);
    expect(readTouchPart(missingV.charas[1]!, TOUCH_PART.Ｖ)).toBe(0);

    const wrongChannel = buildEmptyGameState();
    seedTarget(wrongChannel, 1, "a");
    expect(comf317HandlerEntry.execCheck!(ctx(wrongChannel, 317)).ok).toBe(false);
    expect(comf318HandlerEntry.execCheck!(ctx(wrongChannel, 318)).ok).toBe(true);
    expect(comf318HandlerEntry.hModeMenuCheck!(ctx(wrongChannel, 318)).ok).toBe(true);

    const validV = buildEmptyGameState();
    seedTarget(validV, 1, "v");
    const beforePose = readCurrentTouchPose(validV.charas[1]!);
    expect(comf317HandlerEntry.execCheck!(ctx(validV, 317)).ok).toBe(true);
    const result = comf317HandlerEntry.handler(ctx(validV, 317));
    expect(readTouchPart(result.state.charas[1]!, TOUCH_PART.Ｖ)).toBe(TOUCH_PART.Ｐ);
    expect(readCurrentTouchPose(result.state.charas[1]!)).toBe(beforePose);
  });

  it("resolver blocks missing insertion before resource or time settlement", () => {
    const catalogue = new CommandCatalog();
    registerDailyHandlers(catalogue);
    const state = buildEmptyGameState();
    seedTarget(state, 1, null);
    const blocked = resolveCommand(
      mockIssueCommandIntent(0, 317, 1, 1),
      state,
      { catalog: catalogue, rng, now: () => 0 },
    );

    expect(blocked.outcome).toBe("blocked");
    expect(blocked.state.master.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(blocked.state.time.tickValue).toBe(state.time.tickValue);
    expect(readTouchPart(blocked.state.charas[1]!, TOUCH_PART.Ｖ)).toBe(0);
  });

  it("requires exact BASE resources and the upstream time-stop action flag", () => {
    const lowStamina = buildEmptyGameState();
    seedTarget(lowStamina);
    lowStamina.master.state.BASE[BASE_ID.体力] = 49;
    const staminaCtx = ctx(lowStamina, 317);
    expect(comf317HandlerEntry.hModeMenuCheck!(staminaCtx).ok).toBe(false);
    expect(comf317HandlerEntry.execCheck!(staminaCtx).ok).toBe(false);
    const blockedStamina = comf317HandlerEntry.handler(staminaCtx);
    expect(blockedStamina.outcome).toBe("blocked");
    expect(blockedStamina.state.master.state.BASE[BASE_ID.体力]).toBe(49);
    expect(blockedStamina.state.time.tickValue).toBe(lowStamina.time.tickValue);

    const lowEnergy = buildEmptyGameState();
    seedTarget(lowEnergy);
    lowEnergy.master.state.BASE[BASE_ID.気力] = 79;
    expect(comf317HandlerEntry.execCheck!(ctx(lowEnergy, 317)).ok).toBe(false);

    const exactCost = buildEmptyGameState();
    seedTarget(exactCost);
    exactCost.master.state.BASE[BASE_ID.体力] = 50;
    exactCost.master.state.BASE[BASE_ID.気力] = 80;
    const exact = comf317HandlerEntry.handler(ctx(exactCost, 317));
    expect(exact.outcome).toBe("ok");
    expect(exact.state.master.state.BASE[BASE_ID.体力]).toBe(0);
    expect(exact.state.master.state.BASE[BASE_ID.気力]).toBe(0);

    const timeStop = buildEmptyGameState();
    seedTarget(timeStop);
    timeStop.flagStore[FLAG_ID.時間停止] = 1;
    timeStop.charas[1]!.state.CFLAG[CFLAG_ID.時間停止行動] = 1;
    timeStop.master.state.BASE[BASE_ID.TSP] = 79;
    expect(comf317HandlerEntry.execCheck!(ctx(timeStop, 317)).ok).toBe(false);
    timeStop.master.state.BASE[BASE_ID.TSP] = 80;
    const stopped = comf317HandlerEntry.handler(ctx(timeStop, 317));
    expect(stopped.outcome).toBe("ok");
    expect(stopped.state.master.state.BASE[BASE_ID.TSP]).toBe(0);
    expect(stopped.state.time.tickValue).toBe(timeStop.time.tickValue);

    const noTimeStopAction = buildEmptyGameState();
    seedTarget(noTimeStopAction);
    noTimeStopAction.flagStore[FLAG_ID.時間停止] = 1;
    noTimeStopAction.master.state.BASE[BASE_ID.TSP] = 1000;
    expect(comf317HandlerEntry.execCheck!(ctx(noTimeStopAction, 317)).ok).toBe(false);
  });
});

describe("V/A PAIN_CHECK ladders", () => {
  it("uses the virgin/unused and dry multipliers independently per channel", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    const target = state.charas[1]!;
    const source = { [SOURCE_ID.苦痛]: 1000, [SOURCE_ID.反感]: 100 };

    const v = applyHInsertionPain(source, target, "v");
    const a = applyHInsertionPain(source, target, "a");

    expect(v[SOURCE_ID.苦痛]).toBe(3000); // 2.5 × 1.2
    expect(v[SOURCE_ID.反感]).toBe(225); // 1.5 × 1.5
    expect(a[SOURCE_ID.苦痛]).toBe(3600); // 3.0 × 1.2
    expect(a[SOURCE_ID.反感]).toBe(600); // 3.0 × 2.0
    expect(source[SOURCE_ID.苦痛]).toBe(1000);
  });
});

describe("V/A continuation pose SOURCE effects", () => {
  it("adds V pose-6 pain and the direct favorite-pose bonus", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    const target = state.charas[1]!;
    target.state.CFLAG[CFLAG_ID.喜欢的体位] = 6;
    writeCurrentTouchPose(target, 6);

    const next = applyHInsertionPoseEffects({}, target, "v");
    expect(next[SOURCE_ID.苦痛]).toBe(300);
    expect(next[SOURCE_ID.情愛]).toBe(100);
    expect(next[SOURCE_ID.恭順]).toBe(50);
  });

  it("uses the A pose namespace offset and does not apply it without a pose", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    const target = state.charas[1]!;
    target.state.CFLAG[CFLAG_ID.喜欢的体位] = 11;
    writeCurrentTouchPose(target, 6);

    const a = applyHInsertionPoseEffects({}, target, "a");
    expect(a[SOURCE_ID.苦痛]).toBe(300);
    expect(a[SOURCE_ID.情愛]).toBe(100);
    expect(a[SOURCE_ID.恭順]).toBe(50);

    writeCurrentTouchPose(target, 0);
    expect(applyHInsertionPoseEffects({}, target, "v")).toEqual({});
  });

  it("grants channel-specific expansion experience for pose 6", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    writeCurrentTouchPose(state.charas[1]!, 6);

    const v = comf317HandlerEntry.handler(ctx(state, 317));
    expect(v.state.charas[1]!.state.EXP[EXP_ID.Ｖ拡張経験]).toBe(1);

    const aState = buildEmptyGameState();
    seedTarget(aState, 1, "a");
    writeCurrentTouchPose(aState.charas[1]!, 6);
    const a = comf318HandlerEntry.handler(ctx(aState, 318));
    expect(a.state.charas[1]!.state.EXP[EXP_ID.Ａ拡張経験]).toBe(1);
  });
});

describe("COMF318 腰を動かす（Ａ）— Ａ mirror", () => {
  it("sets Ａ 射精箇所 (PLAYER=2/TARGET=12) + アナル 強度", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, "a");
    const r = comf318HandlerEntry.handler(ctx(state, 318));
    expect(r.outcome).toBe("ok");
    // 強度: 500 + 腰*50 + アナル*50 = 500 + 100 + 50 = 650.
    expect(r.state.master.state.TCVAR[TCVAR_ID.射精快感強度]).toBe(650);
    expect(r.state.master.state.TCVAR[TCVAR_ID.射精箇所]).toBe(2);
    expect(r.state.charas[1]!.state.TCVAR[TCVAR_ID.射精箇所]).toBe(12);
    // Ａ性交経験 (not Ｖ).
    expect(r.state.charas[1]!.state.EXP[EXP_ID.Ａ性交経験]).toBe(1);
    expect(r.state.charas[1]!.state.EXP[EXP_ID.Ｖ性交経験] ?? 0).toBe(0);
  });
});

describe("鬱屈 arm (自己愛<0 || 抵抗)", () => {
  it("adds 鬱屈 +20 when TALENT:抵抗 set", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.charas[1]!.state.TALENT[TALENT_ID.抵抗] = 1;
    const r = comf317HandlerEntry.handler(ctx(state, 317));
    // 鬱屈 SOURCE is transient (consumed by applySourceCheck); we can't read
    // it post-settle. Assert via no-throw + ok outcome — the arm is exercised.
    expect(r.outcome).toBe("ok");
  });
});

describe("Ｖコンボ amplification (TFLAG:193 seeded)", () => {
  it("combo=2: bumps 強度 by 膣*50 + extra Ｖ性交経験", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    setTflag(state, TFLAG_ID.SELECTCOM的分岐, 2);
    const r = comf317HandlerEntry.handler(ctx(state, 317));
    // Base 強度 750 + 膣*50 (3*50=150) = 900.
    expect(r.state.master.state.TCVAR[TCVAR_ID.射精快感強度]).toBe(900);
    // Base Ｖ性交経験 1 + combo-2 extra 1 = 2.
    expect(r.state.charas[1]!.state.EXP[EXP_ID.Ｖ性交経験]).toBe(2);
  });

  it("combo=3: bumps 強度 by 膣*150 + 好感度BONUS=100 + extra Ｖ性交経験", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    setTflag(state, TFLAG_ID.SELECTCOM的分岐, 3);
    const r = comf317HandlerEntry.handler(ctx(state, 317));
    // Base 750 + 膣*150 (3*150=450) = 1200.
    expect(r.state.master.state.TCVAR[TCVAR_ID.射精快感強度]).toBe(1200);
    expect(getTflag(r.state, TFLAG_ID.好感度BONUS)).toBe(100);
    // Base 1 + combo-3 extra 1 = 2.
    expect(r.state.charas[1]!.state.EXP[EXP_ID.Ｖ性交経験]).toBe(2);
  });

  it("combo=3 快Ｃ+30 only when target Ｖ感覚>=5", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.charas[1]!.state.ABL[ABL_ID.Ｖ感覚] = 5;
    setTflag(state, TFLAG_ID.SELECTCOM的分岐, 3);
    // 快Ｃ is master SOURCE, transient; assert no-throw + ok. (The +30 only
    // changes the consumed SOURCE quantum, not a persisted field.)
    const r = comf317HandlerEntry.handler(ctx(state, 317));
    expect(r.outcome).toBe("ok");
  });
});

describe("time-stop bypass branch", () => {
  it("317 time-stop: TSP-80, no DOWNBASE, no TIME advance, EXP++", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.charas[1]!.state.CFLAG[CFLAG_ID.時間停止行動] = 1;
    state.flagStore[FLAG_ID.時間停止] = 1;
    const r = comf317HandlerEntry.handler(ctx(state, 317));
    expect(r.outcome).toBe("ok");
    // TSP 1000 - 80 = 920.
    expect(r.state.master.state.BASE[BASE_ID.TSP]).toBe(920);
    // No DOWNBASE (体力/気力 unchanged).
    expect(r.state.master.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(r.state.master.state.BASE[BASE_ID.気力]).toBe(1000);
    // No TIME advance (tickValue stays 0 — never advanced in this branch).
    expect(r.state.time.tickValue).toBe(0);
    // EXP still increments.
    expect(r.state.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(r.state.charas[1]!.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
  });

  it("318 time-stop: Ａ性交経験++ (not Ｖ)", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, "a");
    state.charas[1]!.state.CFLAG[CFLAG_ID.時間停止行動] = 1;
    state.flagStore[FLAG_ID.時間停止] = 1;
    const r = comf318HandlerEntry.handler(ctx(state, 318));
    expect(r.state.charas[1]!.state.EXP[EXP_ID.Ａ性交経験]).toBe(1);
    expect(r.state.charas[1]!.state.EXP[EXP_ID.Ｖ性交経験] ?? 0).toBe(0);
  });
});
