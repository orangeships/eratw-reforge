/**
 * Phase 7 (Wave 2c) — `date-meal.ts` (COMF610 食事デート / COMF615 お弁当) tests.
 *
 * Pins the pure settlement functions (success tier, SOURCE brackets, ladder)
 * with hand-computed numbers, and the handler orchestration (EXP, BASE
 * recovery, TIME, MONEY, 気力 drain, hunger clock, 1/day bit, flags). The
 * favorDelta flows through the shared `applySourceCheck` pipeline (pinned
 * in source-check tests); here we assert its direction (rose) rather than
 * re-tracing the scaler stack.
 */
import { describe, it, expect } from "vitest";
import { CommandCatalog, type CommandContext, type Rng } from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  FLAG_ID,
  SOURCE_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../../runtime/state/settlement.js";
import { TFLAG_ID, getTflag, setTflag } from "../../../../runtime/state/tflag.js";
import {
  dateMeal610HandlerEntry,
  bento615HandlerEntry,
  holdHands603HandlerEntry,
  detour605HandlerEntry,
  compute610Tier,
  compute610Sources,
  compute615Tier,
  compute615Ladder,
  compute615Sources,
  compute603Tier,
  compute603Sources,
  compute603FavorBias,
  compute605Tier,
  compute605Sources,
  datePartyAt,
  bentoAt,
} from "../../../../runtime/command/handlers/date-meal.js";

/** int() returns successive queued values (clamped to [0,max-1]). */
function seqRng(...vals: number[]): Rng {
  const q = [...vals];
  return {
    next: () => 0,
    int: (n: number) => {
      const v = q.length ? q.shift()! : 0;
      return n <= 0 ? 0 : Math.min(v, n - 1);
    },
    pick: <T,>(a: readonly T[]) => a[0]!,
  };
}

/** Target chara 1 co-present, dating, hungry, clean ABLs. */
function seedDateTarget(
  state: ReturnType<typeof buildSeededGameState>,
  opts: {
    cooking?: number;
    shinmitsu?: number;
    yokubo?: number;
    houshi?: number;
    juujun?: number;
    sadism?: number;
    favor?: number;
    renbo?: boolean;
    sleeping?: boolean;
    working?: boolean;
    notHungry?: boolean;
    notDating?: boolean;
  } = {},
) {
  // 商家町 is one of upstream DATE_PARTY's four valid date-meal zones.
  state.master.location = "人間之里:鈴奈庵";
  const s = emptyCharaSlotState();
  s.ABL[ABL_ID.料理技能] = opts.cooking ?? 0;
  s.ABL[ABL_ID.親密] = opts.shinmitsu ?? 0;
  s.ABL[ABL_ID.欲望] = opts.yokubo ?? 0;
  s.ABL[ABL_ID.奉仕精神] = opts.houshi ?? 0;
  s.ABL[ABL_ID.従順] = opts.juujun ?? 0;
  s.ABL[ABL_ID.施虐属性] = opts.sadism ?? 0;
  s.CFLAG[CFLAG_ID.好感度] = opts.favor ?? 0;
  if (opts.renbo) s.TALENT[TALENT_ID.恋慕] = 1;
  if (opts.sleeping) s.CFLAG[CFLAG_ID.睡眠] = 1;
  if (opts.working) s.CFLAG[CFLAG_ID.行动] = 5;
  if (!opts.notDating) s.CFLAG[CFLAG_ID.约会中] = 2; // dating (non-home MAPID)
  // hungry by default (clock 0 <= tickValue 0); notHungry sets clock forward.
  s.TCVAR[TCVAR_ID.空腹時刻] = opts.notHungry ? 1000 : 0;
  // MAXBASE so recovery is observable: 1000 → 150‰ = 150 etc.
  s.MAXBASE[BASE_ID.体力] = 1000;
  s.MAXBASE[BASE_ID.気力] = 1000;
  s.MAXBASE[BASE_ID.精力] = 1000;
  s.BASE[BASE_ID.体力] = 0;
  s.BASE[BASE_ID.気力] = 0;
  s.BASE[BASE_ID.精力] = 0;
  state.charas[1] = { charaNum: 1, location: state.master.location, state: s };
  // Pin the master's 体力/気力 to a small baseline + MAXBASE 100 so the
  // recovery-to-cap and DOWNBASE-delta math below holds independent of the
  // new-game seed (now 2000/2000 — Parity QA P-3). 88/100 = the old default.
  state.master.state.BASE[BASE_ID.体力] = 72;
  state.master.state.BASE[BASE_ID.気力] = 88;
  state.master.state.MAXBASE[BASE_ID.体力] = 100;
  state.master.state.MAXBASE[BASE_ID.気力] = 100;
}

function ctx(
  state: ReturnType<typeof buildSeededGameState>,
  rng: Rng,
  commandNo: number,
): CommandContext {
  return { state, actor: 0, target: 1, commandNo, rng, now: () => 0 };
}

const slot = (state: ReturnType<typeof buildSeededGameState>) => state.charas[1]!.state;

describe("date meal location projections", () => {
  it("maps all four upstream DATE_PARTY zones plus the two explicit room arms", () => {
    for (const location of [
      "人間之里:鈴奈庵", // 商家町
      "迷途竹林", // 竹林入口
      "彼岸", // 中有之道 (modern root)
      "旧都:大街", // 旧地獄街道
      "人間之里:小料理屋", // P218 explicit arm
      "旧都:酒場", // P933 explicit arm
    ]) {
      expect(datePartyAt(location), location).toBe(true);
    }
    expect(datePartyAt("人間之里:中央広場")).toBe(false);
    expect(datePartyAt("迷途竹林:無名之丘")).toBe(false);
  });

  it("maps every upstream ROOMSETTING zone marked お弁当", () => {
    for (const location of [
      "魔界都市",
      "月之世界:桃林",
      "迷途竹林:無名之丘",
      "迷途竹林:太陽花田",
      "命蓮寺:地蔵小路",
      "霊廟:邪仙楼",
      "彼岸:彼岸",
      "妖怪之山・山顶:頂上",
      "守矢神社:湖畔",
      "天界:玄雲海",
      "霧之湖:湖畔",
      "神社:鳥居",
      "妖怪之山・山麓:玄武之澤",
      "妖怪之山・山麓:大蛤蟆之池",
      "圣域:猿猴通路",
      "魔法之森:古木的大樹",
    ]) {
      expect(bentoAt(location), location).toBe(true);
    }
    expect(bentoAt("神社:倉庫")).toBe(false);
    expect(bentoAt("彼岸")).toBe(false); // 中有之道, not the 彼岸 zone.
  });
});

// ===========================================================================
// COMF610 pure functions
// ===========================================================================

describe("COMF610 — compute610Tier (sr=0 → fail@90, great@9)", () => {
  it("roll ≤9 → 大成功 (1)", () => {
    expect(compute610Tier(seqRng(0), 0)).toBe(1);
    expect(compute610Tier(seqRng(9), 0)).toBe(1);
  });
  it("10 ≤ roll < 90 → 成功 (0)", () => {
    expect(compute610Tier(seqRng(10), 0)).toBe(0);
    expect(compute610Tier(seqRng(89), 0)).toBe(0);
  });
  it("roll ≥ 90 → 失敗 (-1)", () => {
    expect(compute610Tier(seqRng(90), 0)).toBe(-1);
    expect(compute610Tier(seqRng(99), 0)).toBe(-1);
  });
  it("sr>0 raises the fail threshold (capped 99)", () => {
    // sr=45 → failThreshold = min(90+9, 99) = 99 → only 99 fails.
    expect(compute610Tier(seqRng(90), 45)).toBe(0);
    expect(compute610Tier(seqRng(99), 45)).toBe(-1);
  });
});

describe("COMF610 — compute610Sources", () => {
  it("clean target → base 800/300, 受動/征服 200 each", () => {
    const state = buildSeededGameState();
    seedDateTarget(state);
    const s = compute610Sources(state.charas[1]!);
    expect(s).toEqual({
      [SOURCE_ID.歓楽]: 800,
      [SOURCE_ID.情愛]: 300,
      [SOURCE_ID.受動]: 200,
      [SOURCE_ID.征服]: 200,
    });
  });
  it("ABL ladders: 欲望5 / 奉仕5 / 好感600 / 従順3 / 施虐2", () => {
    const state = buildSeededGameState();
    seedDateTarget(state, { yokubo: 5, houshi: 5, favor: 600, juujun: 3, sadism: 2 });
    const s = compute610Sources(state.charas[1]!);
    // 歓楽: 800 + (欲望5: 600+5*60=900) + (好感600: 750+(100/3=33)) = 2483
    // 情愛: 300 + (奉仕5: 500+5*30=650) = 950
    // 受動: 200 + 100*3 = 500 ; 征服: 200 + 100*2 = 400
    expect(s[SOURCE_ID.歓楽]).toBe(2483);
    expect(s[SOURCE_ID.情愛]).toBe(950);
    expect(s[SOURCE_ID.受動]).toBe(500);
    expect(s[SOURCE_ID.征服]).toBe(400);
  });
});

// ===========================================================================
// COMF610 handler
// ===========================================================================

describe("COMF610 — execCheck gates", () => {
  it("blocks without a target", () => {
    const state = buildSeededGameState();
    const r = dateMeal610HandlerEntry.execCheck!({ ...ctx(state, seqRng(0), 610), target: 0 });
    expect(r.ok).toBe(false);
  });
  it("blocks when not dating", () => {
    const state = buildSeededGameState();
    seedDateTarget(state, { notDating: true });
    expect(dateMeal610HandlerEntry.execCheck!(ctx(state, seqRng(0), 610)).ok).toBe(false);
  });
  it("blocks a working target (行動==5)", () => {
    const state = buildSeededGameState();
    seedDateTarget(state, { working: true });
    expect(dateMeal610HandlerEntry.execCheck!(ctx(state, seqRng(0), 610)).ok).toBe(false);
  });
  it("blocks a dating pair outside DATE_PARTY locations", () => {
    const state = buildSeededGameState();
    seedDateTarget(state);
    state.master.location = "神社:倉庫";
    state.charas[1]!.location = state.master.location;
    expect(dateMeal610HandlerEntry.execCheck!(ctx(state, seqRng(0), 610)).ok).toBe(false);
  });
  it("blocks when target just ate (not hungry)", () => {
    const state = buildSeededGameState();
    seedDateTarget(state, { notHungry: true });
    expect(dateMeal610HandlerEntry.execCheck!(ctx(state, seqRng(0), 610)).ok).toBe(false);
  });
  it("blocks when MONEY < 3000", () => {
    const state = buildSeededGameState();
    state.money = 2999;
    seedDateTarget(state);
    expect(dateMeal610HandlerEntry.execCheck!(ctx(state, seqRng(0), 610)).ok).toBe(false);
  });
  it("blocks a sleeping target", () => {
    const state = buildSeededGameState();
    seedDateTarget(state, { sleeping: true });
    expect(dateMeal610HandlerEntry.execCheck!(ctx(state, seqRng(0), 610)).ok).toBe(false);
  });
  it("blocks under time-stop", () => {
    const state = buildSeededGameState();
    seedDateTarget(state);
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(dateMeal610HandlerEntry.execCheck!(ctx(state, seqRng(0), 610)).ok).toBe(false);
  });
  it("ok when dating + hungry + money", () => {
    const state = buildSeededGameState();
    seedDateTarget(state);
    expect(dateMeal610HandlerEntry.execCheck!(ctx(state, seqRng(0), 610)).ok).toBe(true);
  });
});

describe("COMF610 — handler settlement", () => {
  it("大成功 (roll 0): SOURCE ×2/×1.5/×2/×2, EXP +2/+2, recovery, MONEY-3000", () => {
    const state = buildSeededGameState();
    seedDateTarget(state);
    const res = dateMeal610HandlerEntry.handler(ctx(state, seqRng(0), 610));
    // SOURCE fed (great): 歓楽 800*2=1600, 情愛 300*1.5=450, 征服 200*2=400, 受動 200*2=400.
    // (favorDelta asserted directionally below.)
    // EXP: master 会話+1, master 約會+2, target 約會+2.
    expect(res.state.master.state.EXP[EXP_ID.会話経験]).toBe(1);
    expect(res.state.master.state.EXP[EXP_ID.約會経験]).toBe(2);
    expect(slot(res.state).EXP[EXP_ID.約會経験]).toBe(2);
    // master 気力: NO DOWNBASE (bare = TARGET). Only RECOVER_PERMIL_BOTH 気力
    // 300‰ of MAXBASE 100 = +30 → min(100, 88+30) = 100.
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(100);
    // target: DOWNBASE 気力 -10 (bare = TARGET) then recovery (MAXBASE 1000,
    // BASE 0): 体力 +150, 気力 -10+300=290, 精力 +100.
    expect(slot(res.state).BASE[BASE_ID.体力]).toBe(150);
    expect(slot(res.state).BASE[BASE_ID.気力]).toBe(290);
    expect(slot(res.state).BASE[BASE_ID.精力]).toBe(100);
    // TIME +60.
    expect(res.state.time.tickValue).toBe(60);
    // MONEY -3000 (seeded 99999).
    expect(res.state.money).toBe(96999);
    // 授乳コマンド = 1.
    expect(getTflag(res.state, TFLAG_ID.授乳コマンド)).toBe(1);
    // hunger clock advanced by 主食 360 → tickValue(60)+360 = 420 (both).
    expect(slot(res.state).TCVAR[TCVAR_ID.空腹時刻]).toBe(420);
    expect(res.state.master.state.TCVAR[TCVAR_ID.空腹時刻]).toBe(420);
    // 好感度 rose (favorDelta > 0).
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBeGreaterThan(0);
    expect(res.outcome).toBe("ok");
  });

  it("成功 (roll 10): ×1.00, EXP +1/+1, no 会話経験", () => {
    const state = buildSeededGameState();
    seedDateTarget(state);
    const res = dateMeal610HandlerEntry.handler(ctx(state, seqRng(10), 610));
    expect(res.state.master.state.EXP[EXP_ID.会話経験] ?? 0).toBe(0);
    expect(res.state.master.state.EXP[EXP_ID.約會経験]).toBe(1);
    expect(slot(res.state).EXP[EXP_ID.約會経験]).toBe(1);
    expect(res.state.money).toBe(96999);
  });

  it("失敗 (roll 90): 歓楽 ×0.10 → 80 still settles; EXP +1/+1", () => {
    const state = buildSeededGameState();
    seedDateTarget(state);
    const res = dateMeal610HandlerEntry.handler(ctx(state, seqRng(90), 610));
    expect(res.state.master.state.EXP[EXP_ID.約會経験]).toBe(1);
    expect(slot(res.state).EXP[EXP_ID.約會経験]).toBe(1);
    expect(res.state.money).toBe(96999);
  });
});

// ===========================================================================
// COMF615 pure functions
// ===========================================================================

describe("COMF615 — compute615Tier (cookingSkill gates)", () => {
  it("skill 0: local 0 → 成功; local 1/2 → 失敗", () => {
    expect(compute615Tier(seqRng(0, 0), 0)).toBe(0);
    expect(compute615Tier(seqRng(1, 0), 0)).toBe(-1);
    expect(compute615Tier(seqRng(2, 0), 0)).toBe(-1);
  });
  it("skill 5: local1 ≤3 → 大成功; else 成功", () => {
    expect(compute615Tier(seqRng(0, 0), 5)).toBe(1); // 0<=3
    expect(compute615Tier(seqRng(0, 3), 5)).toBe(1); // 3<=3
    expect(compute615Tier(seqRng(0, 4), 5)).toBe(0); // 4<=3 false
  });
  it("skill 1: 大成功 unreachable (need local1 ≤ -1); local 0/1 → 成功, local 2 → 失敗", () => {
    expect(compute615Tier(seqRng(0, 0), 1)).toBe(0); // local 0 ≤ 1, local1 0 ≤ -1 false → 成功
    expect(compute615Tier(seqRng(1, 0), 1)).toBe(0); // local 1 not > 1 → 成功
    expect(compute615Tier(seqRng(2, 0), 1)).toBe(-1); // local 2 > 1 → 失敗
  });
});

describe("COMF615 — compute615Ladder (親密+奉仕精神)", () => {
  it("brackets <10/<15/<25/else → 1/2/3/5", () => {
    expect(compute615Ladder(0, 0)).toBe(1);
    expect(compute615Ladder(5, 4)).toBe(1); // 9
    expect(compute615Ladder(8, 2)).toBe(2); // 10
    expect(compute615Ladder(10, 4)).toBe(2); // 14
    expect(compute615Ladder(10, 5)).toBe(3); // 15
    expect(compute615Ladder(20, 4)).toBe(3); // 24
    expect(compute615Ladder(20, 5)).toBe(5); // 25
  });
});

describe("COMF615 — compute615Sources", () => {
  it("ladder 1 (shinmitsu 0): 歓楽 1300 / 達成 500 / 情愛 300 / 露出 100 / 反感 50", () => {
    const state = buildSeededGameState();
    seedDateTarget(state);
    const s = compute615Sources(state.charas[1]!, 1);
    expect(s).toEqual({
      [SOURCE_ID.歓楽]: 1300,
      [SOURCE_ID.達成]: 500,
      [SOURCE_ID.情愛]: 300,
      [SOURCE_ID.露出]: 100,
      [SOURCE_ID.反感]: 50,
    });
  });
  it("ladder 2 (shinmitsu 0): 歓楽 2300 / 達成 1500 / 情愛 700", () => {
    const state = buildSeededGameState();
    seedDateTarget(state);
    const s = compute615Sources(state.charas[1]!, 2);
    expect(s[SOURCE_ID.歓楽]).toBe(2300);
    expect(s[SOURCE_ID.達成]).toBe(1500);
    expect(s[SOURCE_ID.情愛]).toBe(700);
  });
  it("ladder 5 (shinmitsu 10): 歓楽 300+5000+2500=7800 / 達成 3000+1500=4500 / 情愛 300+1800+300=2400", () => {
    const state = buildSeededGameState();
    seedDateTarget(state, { shinmitsu: 10 });
    const s = compute615Sources(state.charas[1]!, 5);
    expect(s[SOURCE_ID.歓楽]).toBe(7800);
    expect(s[SOURCE_ID.達成]).toBe(4500);
    expect(s[SOURCE_ID.情愛]).toBe(2400);
  });
});

// ===========================================================================
// COMF615 handler
// ===========================================================================

describe("COMF615 — execCheck gates", () => {
  it("blocks the 1/day bit (一日一回 bit1)", () => {
    const state = buildSeededGameState();
    seedDateTarget(state);
    state.master.location = "迷途竹林:無名之丘";
    setTflag(state, TFLAG_ID.一日一回, 1 << 1);
    expect(bento615HandlerEntry.execCheck!(ctx(state, seqRng(0, 0), 615)).ok).toBe(false);
  });
  it("blocks when not dating", () => {
    const state = buildSeededGameState();
    seedDateTarget(state, { notDating: true });
    state.master.location = "迷途竹林:無名之丘";
    expect(bento615HandlerEntry.execCheck!(ctx(state, seqRng(0, 0), 615)).ok).toBe(false);
  });
  it("blocks during date travel and outside OBENTO locations", () => {
    const traveling = buildSeededGameState();
    seedDateTarget(traveling);
    traveling.master.location = "迷途竹林:無名之丘";
    setTflag(traveling, TFLAG_ID.约会道中, 15);
    expect(bento615HandlerEntry.execCheck!(ctx(traveling, seqRng(0, 0), 615)).ok).toBe(false);

    const indoors = buildSeededGameState();
    seedDateTarget(indoors);
    indoors.master.location = "人間之里:鈴奈庵";
    expect(bento615HandlerEntry.execCheck!(ctx(indoors, seqRng(0, 0), 615)).ok).toBe(false);
  });
  it("ok when dating + hungry + not-yet-eaten", () => {
    const state = buildSeededGameState();
    seedDateTarget(state, { cooking: 5 });
    state.master.location = "迷途竹林:無名之丘";
    expect(bento615HandlerEntry.execCheck!(ctx(state, seqRng(0, 0), 615)).ok).toBe(true);
  });
});

describe("COMF615 — handler settlement", () => {
  it("大成功 (skill 5, local1 0): EXP +料理経験(ladder), recovery tier, 1/day bit set", () => {
    const state = buildSeededGameState();
    // shinmitsu 0+houshi 0 → ladder 1; cooking 5 → recovery tier 300/400/200.
    seedDateTarget(state, { cooking: 5 });
    const res = bento615HandlerEntry.handler(ctx(state, seqRng(0, 0), 615));
    // EXP: great → master 会話+1, master 約會+2, target 約會+2.
    expect(res.state.master.state.EXP[EXP_ID.会話経験]).toBe(1);
    expect(res.state.master.state.EXP[EXP_ID.約會経験]).toBe(2);
    expect(slot(res.state).EXP[EXP_ID.約會経験]).toBe(2);
    // 料理経験 += ladder(1).
    expect(slot(res.state).EXP[EXP_ID.料理経験]).toBe(1);
    // master 気力: NO DOWNBASE (bare = TARGET). Recovery 400‰ of 100 = +40 →
    // min(100, 88+40) = 100.
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(100);
    // target: DOWNBASE 気力 -50 then recovery tier (skill≥4): 300/400/200 of
    // MAXBASE 1000 → 体力 +300, 気力 -50+400=350, 精力 +200.
    expect(slot(res.state).BASE[BASE_ID.体力]).toBe(300);
    expect(slot(res.state).BASE[BASE_ID.気力]).toBe(350);
    expect(slot(res.state).BASE[BASE_ID.精力]).toBe(200);
    // TIME +60.
    expect(res.state.time.tickValue).toBe(60);
    // 1/day bit1 set.
    expect((getTflag(res.state, TFLAG_ID.一日一回) >> 1) & 1).toBe(1);
    // 授乳コマンド = 1.
    expect(getTflag(res.state, TFLAG_ID.授乳コマンド)).toBe(1);
    // no MONEY cost (bento).
    expect(res.state.money).toBe(99999);
    expect(res.outcome).toBe("ok");
  });

  it("恋慕 → 愛情経験 += ladder", () => {
    const state = buildSeededGameState();
    seedDateTarget(state, { cooking: 5, renbo: true, shinmitsu: 0, houshi: 0 });
    const res = bento615HandlerEntry.handler(ctx(state, seqRng(0, 0), 615));
    expect(slot(res.state).EXP[EXP_ID.愛情経験]).toBe(1); // ladder 1
  });

  it("失敗 (skill 0, local 1): tier -1 → 歓楽/達成/情愛 ×0.50; no 会話経験", () => {
    const state = buildSeededGameState();
    seedDateTarget(state, { cooking: 0 });
    const res = bento615HandlerEntry.handler(ctx(state, seqRng(1, 0), 615));
    expect(res.state.master.state.EXP[EXP_ID.会話経験] ?? 0).toBe(0);
    expect(res.state.master.state.EXP[EXP_ID.約會経験]).toBe(1);
    expect(slot(res.state).EXP[EXP_ID.約會経験]).toBe(1);
    // target: DOWNBASE 気力 -50 then recovery tier (skill<2): 200/300/100 →
    // 体力 +200, 気力 -50+300=250, 精力 +100.
    expect(slot(res.state).BASE[BASE_ID.体力]).toBe(200);
    expect(slot(res.state).BASE[BASE_ID.気力]).toBe(250);
    expect(slot(res.state).BASE[BASE_ID.精力]).toBe(100);
  });
});

// ===========================================================================
// COMF603 手を繋ぐ — Wave 3
// ===========================================================================

describe("COMF603 — compute603Tier (RAND:110)", () => {
  it("roll ≤9 → 大成功; 10..failThreshold → 成功; ≥failThreshold → 失敗", () => {
    expect(compute603Tier(seqRng(0), 0)).toBe(1);
    expect(compute603Tier(seqRng(9), 0)).toBe(1);
    expect(compute603Tier(seqRng(10), 0)).toBe(0);
    expect(compute603Tier(seqRng(89), 0)).toBe(0); // failThreshold=90
    expect(compute603Tier(seqRng(90), 0)).toBe(-1);
    expect(compute603Tier(seqRng(109), 0)).toBe(-1);
  });
  it("fail threshold caps at 109", () => {
    // sr=200 → 90+40=130 capped 109 → only 109 fails.
    expect(compute603Tier(seqRng(108), 200)).toBe(0);
    expect(compute603Tier(seqRng(109), 200)).toBe(-1);
  });
});

describe("COMF603 — compute603FavorBias", () => {
  it("clean target (all 0): 親密0 -3, 従順0 -5, 好感0 -3 → -11", () => {
    const state = buildSeededGameState();
    seedDateTarget(state);
    expect(compute603FavorBias(state.charas[1]!)).toBe(-11);
  });
  it("no penalty at 親密≥3 / 従順≥3 / 好感>250", () => {
    const state = buildSeededGameState();
    seedDateTarget(state, { shinmitsu: 3, juujun: 3, favor: 300 });
    expect(compute603FavorBias(state.charas[1]!)).toBe(0);
  });
});

describe("COMF603 — compute603Sources (clean target)", () => {
  it("base + 親密0/従順0 ladders + 好感0", () => {
    const state = buildSeededGameState();
    seedDateTarget(state);
    const s = compute603Sources(state.charas[1]!);
    // 歓楽 150 + (親密≤3: 150+0) = 300
    // 情愛 150 + (親密≤3: 180+0) + (好感≤500: 0) = 330
    // 恭順 100 + (従順≤3: 100+0) = 200
    // 反感 100 (fixed) ; 受動 100 + (従順≤3: 170+0) = 270
    // 欲情 50 + 150*0 = 50 ; 屈従 100 + 200*0 = 100
    expect(s[SOURCE_ID.歓楽]).toBe(300);
    expect(s[SOURCE_ID.情愛]).toBe(330);
    expect(s[SOURCE_ID.恭順]).toBe(200);
    expect(s[SOURCE_ID.反感]).toBe(100);
    expect(s[SOURCE_ID.受動]).toBe(270);
    expect(s[SOURCE_ID.欲情]).toBe(50);
    expect(s[SOURCE_ID.屈従]).toBe(100);
  });
});

describe("COMF603 — execCheck + handler", () => {
  function seed603(state: ReturnType<typeof buildSeededGameState>) {
    seedDateTarget(state);
    // Upstream gates 603 on `TFLAG:约会道中` (road-only). The road stage is
    // retired, so the modern gate is "a date is running with this partner".
    state.dateSession = {
      partner: 1, source: "player-405", initialFavor: 0, startedAtTick: 0, mapId: 2, phase: "active",
    };
    state.master.state.CFLAG[CFLAG_ID.约会中] = 2; // on a date map
  }
  it("blocks when no date is running with the target", () => {
    const state = buildSeededGameState();
    seedDateTarget(state);
    state.master.state.CFLAG[CFLAG_ID.约会中] = 2;
    expect(holdHands603HandlerEntry.execCheck!(ctx(state, seqRng(0), 603)).ok).toBe(false);
  });
  it("ok when mid-date + on a date map", () => {
    const state = buildSeededGameState();
    seed603(state);
    expect(holdHands603HandlerEntry.execCheck!(ctx(state, seqRng(0), 603)).ok).toBe(true);
  });
  it.each([false, true])("大成功: master+target 約會経験 +1 (great) +1 (always) = 2; both 気力 -50 (AI %s)", (ai) => {
    const state = buildSeededGameState();
    if (ai) state.aiPresentationActive = true;
    seed603(state);
    const res = holdHands603HandlerEntry.handler(ctx(state, seqRng(0), 603));
    expect(res.state.master.state.EXP[EXP_ID.約會経験]).toBe(2);
    expect(slot(res.state).EXP[EXP_ID.約會経験]).toBe(2);
    // SOURCE_DOWNBASE clamps the offline target to zero.
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(38);
    expect(slot(res.state).BASE[BASE_ID.気力]).toBe(ai ? -50 : 0);
    expect(res.state.time.tickValue).toBe(10);
    expect(getTflag(res.state, TFLAG_ID.情緒BONUS)).toBe(100);
    expect(res.outcome).toBe("ok");
  });
  it.each([false, true])("COM603 routes the shared bonus once while preserving the time cost, AI %s", (ai) => {
    const state = buildSeededGameState();
    seed603(state);
    if (ai) state.aiPresentationActive = true;
    state.flagStore[FLAG_ID.デート相手] = 1;
    slot(state).ABL[ABL_ID.親密] = 4;
    slot(state).MAXBASE[BASE_ID.情緒] = 1000;
    slot(state).BASE[BASE_ID.理性] = 1000;
    slot(state).MAXBASE[BASE_ID.理性] = 1000;
    const result = holdHands603HandlerEntry.handler(ctx(state, seqRng(10), 603));
    expect(slot(result.state).BASE[BASE_ID.情緒]).toBe(ai ? 68 : 133);
    expect(getTflag(result.state, TFLAG_ID.情緒BONUS)).toBe(50);
    expect(result.state.time.tickValue).toBe(10);
  });
  it("成功: 情緒BONUS=50, EXP +1 each (no great bump)", () => {
    const state = buildSeededGameState();
    seed603(state);
    const res = holdHands603HandlerEntry.handler(ctx(state, seqRng(10), 603));
    expect(res.state.master.state.EXP[EXP_ID.約會経験]).toBe(1);
    expect(slot(res.state).EXP[EXP_ID.約會経験]).toBe(1);
    expect(getTflag(res.state, TFLAG_ID.情緒BONUS)).toBe(50);
  });
});

// ===========================================================================
// COMF605 寄り道する — Wave 3
// ===========================================================================

describe("COMF605 — compute605Tier (same as 610)", () => {
  it("delegates to the 610 formula", () => {
    expect(compute605Tier(seqRng(0), 0)).toBe(1);
    expect(compute605Tier(seqRng(10), 0)).toBe(0);
    expect(compute605Tier(seqRng(90), 0)).toBe(-1);
  });
});

describe("COMF605 — compute605Sources (clean target)", () => {
  it("base 500/300 + 従順0/親密0 + 好感0 + 受動/征服", () => {
    const state = buildSeededGameState();
    seedDateTarget(state);
    const s = compute605Sources(state.charas[1]!);
    // 歓楽 500 + (従順≤1: 0) + (好感≤500: 0) = 500
    // 情愛 300 + (従順≤1: 親密0→0) + (好感≤500: 0) = 300
    // 受動 200 + 100*0 = 200 ; 征服 200 + 100*0 = 200
    expect(s[SOURCE_ID.歓楽]).toBe(500);
    expect(s[SOURCE_ID.情愛]).toBe(300);
    expect(s[SOURCE_ID.受動]).toBe(200);
    expect(s[SOURCE_ID.征服]).toBe(200);
  });
});

describe("COMF605 — execCheck + handler", () => {
  it.each([false, true])("keeps the actual 605 branch after a counter invitation (AI %s)", ai => {
    const state = buildSeededGameState();
    seed605(state);
    if (ai) state.aiPresentationActive = true;
    slot(state).TCVAR[TCVAR_ID.Counter行動] = 1;
    const res = detour605HandlerEntry.handler(ctx(state, seqRng(99), 605)).state;
    expect(getTflag(res, TFLAG_ID.SELECTCOM的分岐)).toBe(ai ? -1 : 0);
  });
  function seed605(state: ReturnType<typeof buildSeededGameState>) {
    seedDateTarget(state); // CFLAG:约会中 = 2 (isOnDate true)
    state.dateSession = {
      partner: 1, source: "player-405", initialFavor: 0, startedAtTick: 0, mapId: 2, phase: "active",
    };
  }
  it("blocks when no date is running with the target", () => {
    const state = buildSeededGameState();
    seedDateTarget(state);
    expect(detour605HandlerEntry.execCheck!(ctx(state, seqRng(0), 605)).ok).toBe(false);
  });
  it("blocks within the 30-min cooldown", () => {
    const state = buildSeededGameState();
    seed605(state);
    state.time.tickValue = 100;
    state.master.state.TCVAR[TCVAR_ID.寄り道日時] = 80; // 20 min ago < 30
    expect(detour605HandlerEntry.execCheck!(ctx(state, seqRng(0), 605)).ok).toBe(false);
  });
  it("ok mid-date + cooldown elapsed", () => {
    const state = buildSeededGameState();
    seed605(state);
    expect(detour605HandlerEntry.execCheck!(ctx(state, seqRng(0), 605)).ok).toBe(true);
  });
  it.each([false, true])("大成功: 会話経験+1, 約會経験+2 each; MASTER 気力-50/体力-30, TARGET 気力-30/体力-20 (AI %s)", (ai) => {
    const state = buildSeededGameState();
    if (ai) state.aiPresentationActive = true;
    seed605(state);
    const res = detour605HandlerEntry.handler(ctx(state, seqRng(0), 605));
    expect(res.state.master.state.EXP[EXP_ID.会話経験]).toBe(1);
    expect(res.state.master.state.EXP[EXP_ID.約會経験]).toBe(2);
    expect(slot(res.state).EXP[EXP_ID.約會経験]).toBe(2);
    // Master has funds. The depleted target is clamped by SOURCE_DOWNBASE only offline.
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(38);
    expect(res.state.master.state.BASE[BASE_ID.体力]).toBe(42);
    expect(slot(res.state).BASE[BASE_ID.気力]).toBe(ai ? -30 : 0);
    expect(slot(res.state).BASE[BASE_ID.体力]).toBe(ai ? -20 : 0);
    // TIME +10 ; 寄り道日時 stamped ; 约会道中 stays 0 (road retired).
    expect(res.state.time.tickValue).toBe(10);
    expect(res.state.master.state.TCVAR[TCVAR_ID.寄り道日時]).toBe(0); // stamped at pre-advance tickValue 0
    expect(getTflag(res.state, TFLAG_ID.约会道中)).toBe(0);
    expect(res.outcome).toBe("ok");
  });
});

// ===========================================================================
// registration
// ===========================================================================

describe("date-meal — registration", () => {
  it("registers 603 + 605 + 610 + 615", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(603)).toBe(true);
    expect(cat.has(605)).toBe(true);
    expect(cat.has(610)).toBe(true);
    expect(cat.has(615)).toBe(true);
  });
});
