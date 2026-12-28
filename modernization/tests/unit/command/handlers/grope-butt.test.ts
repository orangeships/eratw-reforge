/**
 * Phase 7.5 (§3E) — `grope-butt` handler (`COMF310 尻を撫でる`), the
 * セクハラ族 root exemplar.
 *
 * Pins:
 *   1. execCheck gates (target / 睡眠 / 仕事 / 陪睡 / 甲斐性無 / 気力).
 *   2. `assembleGropeButtSources` — the 親密 5-tier bracket, exact hand-
 *      computed SOURCE numbers + TFLAG:193 override + favorBias (ERB 21-78).
 *   3. time-stop bypass arm (TSP -10, no settlement).
 *   4. main-path DOWNBASE 気力 -50 (target+master) + TIME +=10 (ERB 14-15,108).
 *   5. Negative trust blocks the original favor rise; 親密≤5 反感-heavy → 好感度 floored ≥0.
 *   6. no input mutation.
 *
 * Roll injection: a sequence rng yields `RAND:110` (roll) then, for tiers
 * 2-5, one `RAND:2` (the TFLAG:193 override).
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
  type Rng,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import {
  gropeButtHandlerEntry,
  assembleGropeButtSources,
} from "../../../../runtime/command/handlers/grope-butt.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
  MARK_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { getTflag } from "../../../../runtime/state/tflag.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

/** Sequence rng: successive int() calls pop the queue (clamped to [0,max-1]). */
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

/** Seed a target chara 1 co-present with master at 神社:境内. */
function seedTarget(
  state: ReturnType<typeof buildEmptyGameState>,
  opts: {
    shinmitsu?: number;
    yokubo?: number;
    juujun?: number;
    renbo?: boolean;
    sleeping?: boolean;
    working?: boolean;
    haishitsu?: boolean;
  } = {},
) {
  state.master.state.BASE[BASE_ID.気力] = 1500;
  state.master.location = "神社:境内";
  const s = emptyCharaSlotState();
  s.ABL[ABL_ID.親密] = opts.shinmitsu ?? 3;
  s.ABL[ABL_ID.欲望] = opts.yokubo ?? 0;
  s.ABL[ABL_ID.従順] = opts.juujun ?? 0;
  if (opts.renbo) s.TALENT[TALENT_ID.恋慕] = 1;
  if (opts.sleeping) s.CFLAG[CFLAG_ID.睡眠] = 1;
  if (opts.working) s.CFLAG[CFLAG_ID.行动] = 5;
  if (opts.haishitsu) s.CFLAG[CFLAG_ID.陪睡中] = 1;
  state.charas[1] = { charaNum: 1, location: "神社:境内", state: s };
}

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  rng: Rng,
): CommandContext {
  return {
    state,
    actor: 0,
    target: 1,
    commandNo: 310,
    rng,
    now: () => 0,
  };
}

describe("command/handlers/grope-butt (COMF310) — registration + execCheck", () => {
  it("registerDailyHandlers includes the 尻を撫でる handler", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(310)).toBe(true);
  });

  it("execCheck rejects no target", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    const r = gropeButtHandlerEntry.execCheck!({
      ...ctx(state, seqRng(0)),
      target: 0,
    });
    expect(r.ok).toBe(false);
  });

  it("execCheck rejects a sleeping target", () => {
    const state = buildEmptyGameState();
    seedTarget(state, { sleeping: true });
    expect(gropeButtHandlerEntry.execCheck!(ctx(state, seqRng(0))).ok).toBe(false);
  });

  it("execCheck rejects a working target (行動==5)", () => {
    const state = buildEmptyGameState();
    seedTarget(state, { working: true });
    expect(gropeButtHandlerEntry.execCheck!(ctx(state, seqRng(0))).ok).toBe(false);
  });

  it("execCheck rejects 陪睡中", () => {
    const state = buildEmptyGameState();
    seedTarget(state, { haishitsu: true });
    expect(gropeButtHandlerEntry.execCheck!(ctx(state, seqRng(0))).ok).toBe(false);
  });

  it("execCheck rejects 甲斐性無 without 诶嘿嘿", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.flagStore[FLAG_ID.甲斐性無] = 1;
    expect(gropeButtHandlerEntry.execCheck!(ctx(state, seqRng(0))).ok).toBe(false);
  });

  it("execCheck rejects master 気力 ≤ 0", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.master.state.BASE[BASE_ID.気力] = 0;
    expect(gropeButtHandlerEntry.execCheck!(ctx(state, seqRng(0))).ok).toBe(false);
  });

  it("execCheck accepts a valid awake target with 気力", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    expect(gropeButtHandlerEntry.execCheck!(ctx(state, seqRng(0))).ok).toBe(true);
  });

  it("execCheck passes in time-stop (sleep/work gates skipped, ERB 127)", () => {
    const state = buildEmptyGameState();
    seedTarget(state, { sleeping: true });
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(gropeButtHandlerEntry.execCheck!(ctx(state, seqRng(0))).ok).toBe(true);
  });
});

describe("command/handlers/grope-butt — assembleGropeButtSources (親密 5-tier)", () => {
  // rate is passed in; failThreshold = MIN(109, 90 + rate/5).

  it("tier 1 (親密≤5): no override, 反感 -= 親密*5, favorBias -10", () => {
    // 親密=3, rate=15 → ft=93. roll=5 → 大成功(3); ≤5 branch keeps it.
    const t = {
      charaNum: 1,
      location: "神社:境内",
      state: emptyCharaSlotState(),
    };
    t.state.ABL[ABL_ID.親密] = 3;
    const r = assembleGropeButtSources(t, seqRng(5), 15);
    expect(r.tflag193).toBe(3);
    expect(r.favorBias).toBe(-10);
    expect(r.sources[SOURCE_ID.歓楽]).toBe(100);
    expect(r.sources[SOURCE_ID.情愛]).toBe(100);
    expect(r.sources[SOURCE_ID.露出]).toBe(200);
    expect(r.sources[SOURCE_ID.反感]).toBe(485); // 500 - 3*5
    expect(r.sources[SOURCE_ID.欲情]).toBe(100);
    expect(r.sources[SOURCE_ID.受動]).toBe(100);
  });

  it("tier 2 (親密≤7): override RAND:2+2, 歓楽/情愛 += , 反感 -= 親密*10, favorBias -5", () => {
    // 親密=7, rate=35 → ft=97. roll=5 → 3; override int(2)=0 → 2.
    const t = { charaNum: 1, location: "神社:境内", state: emptyCharaSlotState() };
    t.state.ABL[ABL_ID.親密] = 7;
    const r = assembleGropeButtSources(t, seqRng(5, 0), 35);
    expect(r.tflag193).toBe(2);
    expect(r.favorBias).toBe(-5);
    expect(r.sources[SOURCE_ID.歓楽]).toBe(535); // 100 + 400 + 7*5
    expect(r.sources[SOURCE_ID.情愛]).toBe(570); // 100 + 400 + 7*10
    expect(r.sources[SOURCE_ID.反感]).toBe(430); // 500 - 7*10
  });

  it("tier 3 (親密≤9): 欲情 += 200*欲望, 受動 += 200*従順, favorBias -3", () => {
    // 親密=9, 欲望=2, 従順=1, rate=45 → ft=99. roll=5→3; override 0→2.
    const t = { charaNum: 1, location: "神社:境内", state: emptyCharaSlotState() };
    t.state.ABL[ABL_ID.親密] = 9;
    t.state.ABL[ABL_ID.欲望] = 2;
    t.state.ABL[ABL_ID.従順] = 1;
    const r = assembleGropeButtSources(t, seqRng(5, 0), 45);
    expect(r.tflag193).toBe(2);
    expect(r.favorBias).toBe(-3);
    expect(r.sources[SOURCE_ID.歓楽]).toBe(890); // 100 + 700 + 9*10
    expect(r.sources[SOURCE_ID.情愛]).toBe(835); // 100 + 600 + 9*15
    expect(r.sources[SOURCE_ID.反感]).toBe(365); // 500 - 9*15
    expect(r.sources[SOURCE_ID.欲情]).toBe(500); // 100 + 200*2
    expect(r.sources[SOURCE_ID.受動]).toBe(300); // 100 + 200*1
  });

  it("tier 4 (!恋慕, 親密>9): favorBias 0 (no penalty)", () => {
    // 親密=10, rate=50 → ft=108. roll=5→3; override 0→2.
    const t = { charaNum: 1, location: "神社:境内", state: emptyCharaSlotState() };
    t.state.ABL[ABL_ID.親密] = 10;
    const r = assembleGropeButtSources(t, seqRng(5, 0), 50);
    expect(r.tflag193).toBe(2);
    expect(r.favorBias).toBe(0);
    expect(r.sources[SOURCE_ID.歓楽]).toBe(1500); // 100 + 1200 + 10*20
    expect(r.sources[SOURCE_ID.情愛]).toBe(1150); // 100 + 800 + 10*25
    expect(r.sources[SOURCE_ID.反感]).toBe(300); // 500 - 10*20
  });

  it("tier 5 (恋慕): override RAND:2+3, 反感 -= 親密*50→floored 0, favorBias -1", () => {
    // 親密=10, 恋慕, rate=90 → ft=108. roll=5→3; override 0→3.
    const t = { charaNum: 1, location: "神社:境内", state: emptyCharaSlotState() };
    t.state.ABL[ABL_ID.親密] = 10;
    t.state.ABL[ABL_ID.欲望] = 0;
    t.state.ABL[ABL_ID.従順] = 0;
    t.state.TALENT[TALENT_ID.恋慕] = 1;
    const r = assembleGropeButtSources(t, seqRng(5, 0), 90);
    expect(r.tflag193).toBe(3);
    expect(r.favorBias).toBe(-1);
    expect(r.sources[SOURCE_ID.歓楽]).toBe(2300); // 100 + 2000 + 10*20
    expect(r.sources[SOURCE_ID.情愛]).toBe(2200); // 100 + 1800 + 10*30
    expect(r.sources[SOURCE_ID.反感]).toBe(0); // 500 - 10*50 = 0, floored
    expect(r.sources[SOURCE_ID.欲情]).toBe(1100); // 100 + 1000 + 250*0
    expect(r.sources[SOURCE_ID.受動]).toBe(1100); // 100 + 1000 + 250*0
  });

  it("反感 floors at 0 when the bracket overshoots (親密≤5, 親密=200)", () => {
    const t = { charaNum: 1, location: "神社:境内", state: emptyCharaSlotState() };
    t.state.ABL[ABL_ID.親密] = 200; // >5 → ... but 親密≤5 branch only; 200>5
    // 200 > 9 and !恋慕 → tier 4 branch: 反感 -= 200*20 = 4000 → floored 0.
    const r = assembleGropeButtSources(t, seqRng(5, 0), 50);
    expect(r.sources[SOURCE_ID.反感]).toBe(0);
  });
});

describe("command/handlers/grope-butt — handler integration", () => {
  it("time-stop arm: TSP -10, no DOWNBASE / no 好感度 change (ERB 6-7)", () => {
    const state = buildEmptyGameState();
    seedTarget(state, { shinmitsu: 3 });
    state.flagStore[FLAG_ID.時間停止] = 1;
    state.master.state.BASE[BASE_ID.TSP] = 100;
    state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 500;
    const res = gropeButtHandlerEntry.handler(ctx(state, seqRng(0)));
    expect(res.outcome).toBe("ok");
    expect(res.state.master.state.BASE[BASE_ID.TSP]).toBe(90);
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(1500); // unchanged
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBe(500); // unchanged
  });

  it("main path: DOWNBASE target/master 気力 -50, TIME +=10 (ERB 14-15,108)", () => {
    const state = buildEmptyGameState();
    seedTarget(state, { shinmitsu: 3 });
    state.charas[1]!.state.BASE[BASE_ID.気力] = 1000;
    state.time.tickValue = 100;
    const res = gropeButtHandlerEntry.handler(ctx(state, seqRng(5)));
    expect(res.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(950);
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(1450);
    expect(res.state.time.tickValue).toBe(110);
  });

  it.each([false, true])("COM310 trust -3 suppresses positive favor only in original settlement, AI %s", (ai) => {
    const state = buildEmptyGameState();
    seedTarget(state, { shinmitsu: 10, renbo: true });
    state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 500;
    const before = state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]!;
    if (ai) state.aiPresentationActive = true;
    const res = gropeButtHandlerEntry.handler(ctx(state, seqRng(5, 0)));
    const after = res.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]!;
    if (ai) expect(after).toBeGreaterThan(before);
    else expect(after).toBe(before);
  });

  it("親密≤5 反感-heavy: earns 反発刻印 → 不機嫌/ブチギレ + 好感度 dips (Parity QA P-15)", () => {
    const state = buildEmptyGameState();
    seedTarget(state, { shinmitsu: 3 });
    state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 500;
    const before = state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]!;
    const res = gropeButtHandlerEntry.handler(ctx(state, seqRng(5)));
    const t = res.state.charas[1]!.state;
    // P-15: low-favor 性骚扰 produces enough CUP:反感 to brand the target with
    // 反発刻印 (rebellion mark) — which is exactly the missing behaviour the
    // user reported. The brand sets 不機嫌 (sulking) + ブチギレ (rage) and, via
    // FAVOR_CALC's `-=(難易度+1)*反発刻印` + the −1 floor, lets 好感度 dip by 1.
    expect(t.MARK[MARK_ID.反発刻印]).toBe(1);
    expect(t.CFLAG[CFLAG_ID.不機嫌]).toBe(1);
    expect(t.CFLAG[CFLAG_ID.勃然大怒]).toBe(1);
    const after = t.CFLAG[CFLAG_ID.好感度]!;
    // The brand-1 floor caps the drop at −1 (not an unbounded plunge).
    expect(after).toBe(before - 1);
  });

  it("does not mutate the input state", () => {
    const state = buildEmptyGameState();
    seedTarget(state, { shinmitsu: 3 });
    state.charas[1]!.state.BASE[BASE_ID.気力] = 1000;
    gropeButtHandlerEntry.handler(ctx(state, seqRng(5)));
    expect(state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(1000);
    expect(state.master.state.BASE[BASE_ID.気力]).toBe(1500);
  });
});

describe("kuchiku-mark-rescue (2026-07-09)", () => {
  // kuchiku-mark-rescue (2026-07-09): bespoke C-tier gropeButtHandlerEntry
  // was emitting zero character dialogue before this fix. Pin wiring.
  it("emits DIALOGUE_LINE when a router is wired (was: zero before fix)", () => {
    const state = buildEmptyGameState();
    seedTarget(state, { shinmitsu: 3 });
    const router = {
      collect: (_c: number, _cmdNo: number, _st: typeof state, _rng: Rng) => [
        { form: "PRINTFORML" as const, text: "kuri", line: 1 },
      ],
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
    };
    const res = gropeButtHandlerEntry.handler({
      ...ctx(state, seqRng(5)),
      dialogueRouter: router,
    });
    const lines = res.events.filter((e) => e.kind === "DIALOGUE_LINE");
    expect(lines.length).toBeGreaterThanOrEqual(1);
  });

  it("exposes its intimacy-adjusted outcome as TFLAG:193 to KOJO", () => {
    const state = buildEmptyGameState();
    seedTarget(state, { shinmitsu: 7 });
    let observed: number | undefined;
    const router = {
      collect: (_c: number, _cmdNo: number, resolvedState: typeof state) => {
        observed = getTflag(resolvedState, 193);
        return [];
      },
      resolveEventKojo: () => [],
      resolveSpEventKojo: () => [],
    };

    gropeButtHandlerEntry.handler({
      ...ctx(state, seqRng(5, 1)),
      dialogueRouter: router,
    });

    expect(observed).toBe(3);
    expect(getTflag(state, 193)).toBe(0);
  });

  it("back-compat: zero dialogue lines when no router is set", () => {
    const state = buildEmptyGameState();
    seedTarget(state, { shinmitsu: 3 });
    const res = gropeButtHandlerEntry.handler(ctx(state, seqRng(5)));
    const lines = res.events.filter((e) => e.kind === "DIALOGUE_LINE");
    expect(lines.length).toBe(0);
    expect(res.events.some((e) => e.kind === "NARRATION")).toBe(true);
  });
});
