/**
 * COMF436 読書 — bespoke B9-picker handler. Pins:
 *   - execCheck: IS_LIBRARY gate (夢幻遺跡3房 yes / 居間 no), 気力<=0,
 *     時間停止, 诶嘿嘿, 陪睡中, 睡眠 blocks.
 *   - prompt: 文学/实用书/小黄书/中止 pickOne.
 *   - rollBookTier: RAND:10/9 → TFLAG:193 tier (deterministic with stub rng).
 *   - body: 中止→noop; DOWNBASE 体力50/気力200; TIME+60; EXP by tier
 *     (戦闘/学習/実用7种/小薄本精力勃起); SOURCE 歓楽+信頼 when TARGET present.
 */
import { describe, it, expect } from "vitest";
import type { CommandContext, Rng } from "../../../../runtime/command/index.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  FLAG_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import {
  readingHandlerEntry,
  rollBookTier,
  buildReadingSources,
} from "../../../../runtime/command/handlers/reading.js";
import { TFLAG_ID, getTflag } from "../../../../runtime/state/tflag.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";

/** rng.int(n) returns a fixed value (default 0). */
function fixedRng(v = 0): Rng {
  return { next: () => 0, int: () => v, pick: <T,>(a: readonly T[]) => a[0]! };
}

/** Master in 夢幻遺跡・第一資料室 (PLACE_STUDY) with 気力. */
function libraryState(tick = 480) {
  const state = buildSeededGameState();
  state.master.location = "神社:夢幻遺跡・第一資料室";
  state.time.tickValue = tick;
  // Ensure 気力 > 0 (buildSeededGameState seeds 88).
  state.master.state.BASE[BASE_ID.気力] = 1000;
  state.master.state.BASE[BASE_ID.体力] = 2000;
  return state;
}

function ctx(
  state: ReturnType<typeof buildSeededGameState>,
  opts: { rng?: Rng; target?: number; promptAnswer?: CommandContext["promptAnswer"] } = {},
): CommandContext {
  return {
    state,
    actor: 0,
    target: opts.target ?? 0,
    commandNo: 436,
    rng: opts.rng ?? fixedRng(),
    now: () => 0,
    promptAnswer: opts.promptAnswer,
  };
}

describe("command/handlers/reading (COMF436) — pure formulas", () => {
  describe("rollBookTier", () => {
    it("文学: r=0 → 忍者杀手(1)", () => {
      expect(rollBookTier(0, fixedRng(0))).toBe(1);
    });
    it("文学: r=2 → 失敗(2)", () => {
      expect(rollBookTier(0, fixedRng(2))).toBe(2);
    });
    it("文学: r=5 → 文学(3)", () => {
      expect(rollBookTier(0, fixedRng(5))).toBe(3);
    });
    it("実用: r=1 → 失敗(4)", () => {
      expect(rollBookTier(1, fixedRng(1))).toBe(4);
    });
    it("実用: r=5 → 実用(5)", () => {
      expect(rollBookTier(1, fixedRng(5))).toBe(5);
    });
    it("小黄书: r=1 → 小薄本(6)", () => {
      expect(rollBookTier(2, fixedRng(1))).toBe(6);
    });
    it("小黄书: r=4 → 保健体育(7)", () => {
      expect(rollBookTier(2, fixedRng(4))).toBe(7);
    });
    it("小黄书: r=7 → 印度爱经(8)", () => {
      expect(rollBookTier(2, fixedRng(7))).toBe(8);
    });
  });

  describe("buildReadingSources", () => {
    it("base 歓楽 = 200 + 従順/好感 ladders", () => {
      // 従順 0, 好感 0 → 200 + 0 + 0 = 200
      const s = buildReadingSources(0, 0);
      expect(s[SOURCE_ID.歓楽]).toBe(200);
    });
    it("従順 3, 好感 500 → 200 + (300+240) + 1000 = 1740", () => {
      const s = buildReadingSources(3, 500);
      expect(s[SOURCE_ID.歓楽]).toBe(200 + 540 + 1000);
    });
  });
});

describe("command/handlers/reading (COMF436) — execCheck", () => {
  it("passes in a library (夢幻遺跡・第一資料室)", () => {
    expect(readingHandlerEntry.execCheck!(ctx(libraryState())).ok).toBe(true);
  });
  it("passes in 夢幻遺跡・研究室", () => {
    const s = libraryState();
    s.master.location = "神社:夢幻遺跡・研究室";
    expect(readingHandlerEntry.execCheck!(ctx(s)).ok).toBe(true);
  });
  it("blocks in a non-library room (居間)", () => {
    const s = libraryState();
    s.master.location = "神社:居間";
    expect(readingHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("blocks when 気力 <= 0", () => {
    const s = libraryState();
    s.master.state.BASE[BASE_ID.気力] = 0;
    expect(readingHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("blocks during time-stop", () => {
    const s = libraryState();
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(readingHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("blocks while 诶嘿嘿", () => {
    const s = libraryState();
    s.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(readingHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("blocks while 陪睡中", () => {
    const s = libraryState();
    s.master.state.CFLAG[CFLAG_ID.陪睡中] = 1;
    expect(readingHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("blocks while sleeping", () => {
    const s = libraryState();
    s.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(readingHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
});

describe("command/handlers/reading (COMF436) — handler body", () => {
  it("中止 (pick 3) → noop, no state change", () => {
    const s = libraryState();
    const r = readingHandlerEntry.handler(ctx(s, { promptAnswer: pickOneAnswer(3) }));
    expect(r.outcome).toBe("noop");
    expect(r.state.time.tickValue).toBe(480); // no TIME advance
  });

  it("no promptAnswer → noop", () => {
    const s = libraryState();
    const r = readingHandlerEntry.handler(ctx(s));
    expect(r.outcome).toBe("noop");
  });

  it.each([[false, 100, 45], [false, 101, 60], [true, 100, 60]] as const)(
    "uses the depleted-energy 45 minute branch only offline (AI=%s, energy=%d)", (ai, energy, delta) => {
      const s = libraryState();
      s.aiPresentationActive = ai;
      s.master.state.TALENT[TALENT_ID.性別] = 2;
      s.master.state.MAXBASE[BASE_ID.精力] = 1000;
      s.master.state.BASE[BASE_ID.精力] = energy;
      const r = readingHandlerEntry.handler(ctx(s, { promptAnswer: pickOneAnswer(0) }));
      expect(r.state.time.tickValue).toBe(480 + delta);
    });
  it("文学 (pick 0): DOWNBASE 体力50/気力200, TIME+60", () => {
    const s = libraryState();
    const r = readingHandlerEntry.handler(ctx(s, { promptAnswer: pickOneAnswer(0) }));
    expect(r.outcome).toBe("ok");
    expect(r.state.time.tickValue).toBe(540); // 480 + 60
    expect(r.state.master.state.BASE[BASE_ID.体力]).toBe(1950); // 2000 - 50
    expect(r.state.master.state.BASE[BASE_ID.気力]).toBe(800); // 1000 - 200
  });

  it("忍者杀手 (tier 1, r=0): EXP:戦闘経験 +5", () => {
    const s = libraryState();
    const r = readingHandlerEntry.handler(
      ctx(s, { rng: fixedRng(0), promptAnswer: pickOneAnswer(0) }),
    );
    expect(r.state.master.state.EXP[EXP_ID.戦闘経験]).toBe(5);
    expect(getTflag(r.state, TFLAG_ID.SELECTCOM的分岐)).toBe(1);
  });

  it("文学 (tier 3, r=5): EXP:学習経験 +1", () => {
    const s = libraryState();
    const r = readingHandlerEntry.handler(
      ctx(s, { rng: fixedRng(5), promptAnswer: pickOneAnswer(0) }),
    );
    expect(r.state.master.state.EXP[EXP_ID.学習経験]).toBe(1);
    expect(getTflag(r.state, TFLAG_ID.SELECTCOM的分岐)).toBe(3);
  });

  it("実用 (tier 5): grants one of 7 practical EXP", () => {
    const s = libraryState();
    const r = readingHandlerEntry.handler(
      ctx(s, { rng: fixedRng(5), promptAnswer: pickOneAnswer(1) }),
    );
    expect(getTflag(r.state, TFLAG_ID.SELECTCOM的分岐)).toBe(5);
    // r=5 → 調合経験 (case 5)
    expect(r.state.master.state.EXP[EXP_ID.調合経験]).toBe(1);
  });

  it("小薄本 (tier 6): 精力+100 / 勃起+100", () => {
    const s = libraryState();
    const beforeSeikei = s.master.state.BASE[BASE_ID.精力] ?? 0;
    const beforeBoki = s.master.state.BASE[BASE_ID.勃起] ?? 0;
    const r = readingHandlerEntry.handler(
      ctx(s, { rng: fixedRng(1), promptAnswer: pickOneAnswer(2) }),
    );
    expect(getTflag(r.state, TFLAG_ID.SELECTCOM的分岐)).toBe(6);
    expect(r.state.master.state.BASE[BASE_ID.精力]).toBe(beforeSeikei + 100);
    expect(r.state.master.state.BASE[BASE_ID.勃起]).toBe(beforeBoki + 100);
  });

  it("narration includes the book title", () => {
    const s = libraryState();
    const r = readingHandlerEntry.handler(
      ctx(s, { rng: fixedRng(0), promptAnswer: pickOneAnswer(0) }),
    );
    const narr = r.events.find((e) => e.kind === "NARRATION");
    expect(narr).toBeDefined();
    expect(narr!.text).toContain("忍者杀手");
  });

  it("does not mutate input state (pure clone)", () => {
    const s = libraryState();
    readingHandlerEntry.handler(ctx(s, { promptAnswer: pickOneAnswer(0) }));
    expect(s.time.tickValue).toBe(480); // unchanged
  });
});

describe("command/handlers/reading (COMF436) — TARGET SOURCE 歓楽", () => {
  it("settles SOURCE:歓楽 into 好感度 when a target is present", () => {
    const s = libraryState();
    s.charas[2] = {
      charaNum: 2,
      callName: "留琴",
      location: "神社:夢幻遺跡・第一資料室",
      homeLocation: "神社:土間",
      state: emptyCharaSlotState(),
    };
    s.charas[2].state.CFLAG[CFLAG_ID.好感度] = 0;
    const before = s.charas[2].state.CFLAG[CFLAG_ID.好感度] ?? 0;
    const r = readingHandlerEntry.handler(
      ctx(s, { target: 2, rng: fixedRng(5), promptAnswer: pickOneAnswer(0) }),
    );
    const after = r.state.charas[2]!.state.CFLAG[CFLAG_ID.好感度] ?? 0;
    // 好感度 should have grown (SOURCE 歓楽 settled). 従順/親密 0, 好感 0
    // → 歓楽 200 → some positive favorDelta.
    expect(after).toBeGreaterThan(before);
    // 信頼度管理 TFLAG set to 3 (non-DLC seed).
    expect(getTflag(r.state, TFLAG_ID.信頼度管理)).toBe(3);
  });

  it("no SOURCE settlement when no target (master alone)", () => {
    const s = libraryState();
    const r = readingHandlerEntry.handler(
      ctx(s, { rng: fixedRng(5), promptAnswer: pickOneAnswer(0) }),
    );
    // No target → no 好感度 write; TFLAG:信頼度管理(98) is set only inside
    // the TARGET>0 block (ERB 322-326) → not set when alone.
    expect(r.outcome).toBe("ok");
    expect(getTflag(r.state, TFLAG_ID.信頼度管理)).toBe(0);
  });
});
