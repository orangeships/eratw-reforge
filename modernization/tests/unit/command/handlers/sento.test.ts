/**
 * Phase 7.2 — COMF432 銭湯 (人里銭湯 branch), pinned hand-computed from
 * eraTW `COMF432 銭湯.ERB` (@COM432 人里 branch + @COM_ABLE432).
 *
 * Seeded master: 体力 72 / 気力 88, MAXBASE 100/100, money 99999.
 * BathType 1 recovery (魔改): 体力 400 / 気力 600 permille → +40/+60, capped
 *   100 (+28 / +12 actual). Fee 400円. TIME+30.
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
  type Rng,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { sentoHandlerEntry } from "../../../../runtime/command/handlers/sento.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import {
  CFLAG_ID,
  EX_ID,
  FLAG_ID,
  BASE_ID,
} from "../../../../runtime/state/settlement.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import { TFLAG_ID, getTflag, setTflag } from "../../../../runtime/state/tflag.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import type { GameState } from "../../../../runtime/state/index.js";

const zeroRng: Rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };

const SENTO_LOC = "人間之里:銭湯";
const FEE = 400;

function seededAt(loc: string, money?: number): GameState {
  const s = buildSeededGameState();
  s.master.location = loc;
  if (money !== undefined) s.money = money;
  // Pin a small 体力/気力 baseline + MAXBASE 100 so the recovery-cap math
  // (capped at 100) holds independent of the new-game seed (now 2000/2000,
  // Parity QA P-3).
  s.master.state.BASE[BASE_ID.体力] = 72;
  s.master.state.BASE[BASE_ID.気力] = 88;
  s.master.state.MAXBASE[BASE_ID.体力] = 100;
  s.master.state.MAXBASE[BASE_ID.気力] = 100;
  return s;
}

function ctx(
  state: GameState,
  opts: { target?: number; promptAnswer?: CommandContext["promptAnswer"] } = {},
): CommandContext {
  return {
    state,
    actor: 0,
    target: opts.target ?? 0,
    commandNo: 432,
    rng: zeroRng,
    now: () => 0,
    promptAnswer: opts.promptAnswer,
  };
}

describe("COMF432 execCheck (@COM_ABLE432)", () => {
  it("registered in the live catalog", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(432)).toBe(true);
  });

  it("at 人間之里:銭湯 → usable", () => {
    expect(sentoHandlerEntry.execCheck!(ctx(seededAt(SENTO_LOC))).ok).toBe(true);
  });
  it("at 神社:風呂 → blocked (not a 銭湯; PLACE_SENTO==0)", () => {
    expect(sentoHandlerEntry.execCheck!(ctx(seededAt("神社:風呂"))).ok).toBe(false);
  });
  it("睡眠中 → blocked", () => {
    const s = seededAt(SENTO_LOC);
    s.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(sentoHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("時間停止 → blocked", () => {
    const s = seededAt(SENTO_LOC);
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(sentoHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("潜伏中 (FLAG:潜伏 bit0) → blocked", () => {
    const s = seededAt(SENTO_LOC);
    s.flagStore[FLAG_ID.潜伏] = 1; // bit0 set
    expect(sentoHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("诶嘿嘿==2 → blocked", () => {
    const s = seededAt(SENTO_LOC);
    s.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    expect(sentoHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
});

describe("COMF432 prompt (人里 branch)", () => {
  it("番台 normal → pickOne [0 放棄, 1 入浴400]", () => {
    const spec = sentoHandlerEntry.prompt!(ctx(seededAt(SENTO_LOC)));
    expect(spec).not.toBeNull();
    expect(spec!.kind).toBe("pick_one");
    expect(spec!.options.map((o) => o.id)).toEqual([0, 1]);
  });
  it("番台 furious (TFLAG:209==4) → null (no menu, handler refuses)", () => {
    const s = seededAt(SENTO_LOC);
    setTflag(s, TFLAG_ID.大衆浴場FLAG, 4);
    expect(sentoHandlerEntry.prompt!(ctx(s))).toBeNull();
  });
});

describe("COMF432 handler — 入浴 (pick 1)", () => {
  it("pays 400, recovers master, TIME+30, stamps 入浴時ien, TFLAG 210++/209=1", () => {
    const s = seededAt(SENTO_LOC);
    s.time.tickValue = 480;
    const before = s.money;
    const res = sentoHandlerEntry.handler(ctx(s, { promptAnswer: pickOneAnswer(1) }));
    expect(res.outcome).toBe("ok");
    expect(res.state.money).toBe(before - FEE); // 99999 - 400
    expect(res.state.master.state.BASE[BASE_ID.体力]).toBe(100); // 72+40→cap
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(100); // 88+60→cap
    expect(res.state.master.state.CFLAG[CFLAG_ID.風呂]).toBe(0); // cleared by ODEKAKE_OFURO
    expect(res.state.time.tickValue).toBe(510); // 480+30
    // EX stamped pre-TIME+=30 (ODEKAKE_OFURO runs before TIME+=30 in ERB).
    expect(res.state.master.state.EX[EX_ID.上次的入浴時间]).toBe(480);
    expect(getTflag(res.state, TFLAG_ID.大衆浴場時限入湯回数)).toBe(1);
    expect(getTflag(res.state, TFLAG_ID.大衆浴場FLAG)).toBe(1);
  });

  it("money < 400 → blocked, no pay / no time advance", () => {
    const s = seededAt(SENTO_LOC, 100);
    const res = sentoHandlerEntry.handler(ctx(s, { promptAnswer: pickOneAnswer(1) }));
    expect(res.outcome).toBe("blocked");
    expect(res.state.money).toBe(100); // unchanged
    expect(res.state.time.tickValue).toBe(s.time.tickValue); // unchanged
  });

  it("recovers TARGET when 態度>0 && awake (TARGET bathed before master)", () => {
    const s = seededAt(SENTO_LOC);
    const st = emptyCharaSlotState();
    st.CFLAG[CFLAG_ID.好感度] = 60000; // → 合意判定 +300 → 態度 2 (>0), derived
    st.BASE[0] = 50; st.BASE[1] = 50;
    st.MAXBASE[0] = 100; st.MAXBASE[1] = 100;
    s.charas[1] = { charaNum: 1, callName: "灵梦", location: SENTO_LOC, state: st };
    const res = sentoHandlerEntry.handler(ctx(s, { target: 1, promptAnswer: pickOneAnswer(1) }));
    expect(res.outcome).toBe("ok");
    expect(res.state.charas[1]!.state.BASE[0]).toBe(90); // 50+40, under cap
  });

  it("skips TARGET recovery when sleeping", () => {
    const s = seededAt(SENTO_LOC);
    const st = emptyCharaSlotState();
    st.CFLAG[CFLAG_ID.好感度] = 60000; // → 合意判定 +300 → 態度 2 (>0), derived
    st.CFLAG[CFLAG_ID.睡眠] = 1;
    st.BASE[0] = 50; st.MAXBASE[0] = 100;
    s.charas[1] = { charaNum: 1, callName: "灵梦", location: SENTO_LOC, state: st };
    const res = sentoHandlerEntry.handler(ctx(s, { target: 1, promptAnswer: pickOneAnswer(1) }));
    expect(res.state.charas[1]!.state.BASE[0]).toBe(50); // unchanged
  });
});

describe("COMF432 handler — 放棄 (pick 0) + 番台 furious", () => {
  it("pick 0 放棄 → noop, no pay / no time advance", () => {
    const s = seededAt(SENTO_LOC);
    const before = s.money;
    const res = sentoHandlerEntry.handler(ctx(s, { promptAnswer: pickOneAnswer(0) }));
    expect(res.outcome).toBe("noop");
    expect(res.state.money).toBe(before);
    expect(res.state.time.tickValue).toBe(s.time.tickValue);
  });

  it("番台 furious (TFLAG:209==4) → noop refuse, no menu consumed", () => {
    const s = seededAt(SENTO_LOC);
    setTflag(s, TFLAG_ID.大衆浴場FLAG, 4);
    const before = s.money;
    const res = sentoHandlerEntry.handler(ctx(s, { promptAnswer: pickOneAnswer(1) }));
    expect(res.outcome).toBe("noop");
    expect(res.state.money).toBe(before); // no pay
  });
});
