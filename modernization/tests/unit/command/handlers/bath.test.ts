/**
 * Phase 7.2 — COMF431 お風呂でくつろぐ + bath subsystem, pinned hand-computed
 * from eraTW `COMF431.ERB` + `@ODEKAKE_OFURO` (`COMF432.ERB:408`).
 *
 * Master 体力/気力 are explicitly seeded to 72/88 with MAXBASE 100/100 here
 * (the recovery-cap math below depends on those exact numbers; the live
 * new-game default is now 2000/2000 — Parity QA P-3 — so the test sets its
 * own small baseline rather than inheriting the seed).
 * BathType 1 recovery perms (魔改): 体力 400 / 気力 600 permille.
 *   体力: 72 + trunc(100*400/1000)=40 → 112 → capped 100 (+28 actual).
 *   気力: 88 + trunc(100*600/1000)=60 → 148 → capped 100 (+12 actual).
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
  type Rng,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { bathRelaxHandlerEntry } from "../../../../runtime/command/handlers/bath.js";
import {
  CFLAG_ID,
  EX_ID,
  BASE_ID,
  FLAG_ID,
} from "../../../../runtime/state/settlement.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import {
  applyBath,
  BATH_TYPE_BATH,
  BATH_TYPE_POOL,
  minutesSinceLastBath,
} from "../../../../runtime/state/bath.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import type { GameState } from "../../../../runtime/state/index.js";

const zeroRng: Rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };

function seededAt(loc: string): GameState {
  const s = buildSeededGameState();
  s.master.location = loc;
  // Pin a small 体力/気力 baseline + MAXBASE 100 so the recovery-cap math
  // (capped at 100) holds independent of the new-game seed (now 2000/2000).
  s.master.state.BASE[BASE_ID.体力] = 72;
  s.master.state.BASE[BASE_ID.気力] = 88;
  s.master.state.MAXBASE[BASE_ID.体力] = 100;
  s.master.state.MAXBASE[BASE_ID.気力] = 100;
  return s;
}

function ctx(state: GameState, target = 0): CommandContext {
  return { state, actor: 0, target, commandNo: 431, rng: zeroRng, now: () => 0 };
}

describe("bath.ts — @ODEKAKE_OFURO", () => {
  it("BathType 1 recovers 体力/気力 by 400/600 permille (魔改), capped at MAXBASE", () => {
    const s = seededAt("神社:風呂");
    const r = applyBath(s, 0, BATH_TYPE_BATH);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(100); // 72+40→capped
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(100); // 88+60→capped
    expect(r.stamina).toBe(28);
    expect(r.will).toBe(12);
  });

  it("BathType 3 (pool) recovers the weaker 120/300 permille", () => {
    const s = seededAt("神社:風呂");
    applyBath(s, 0, BATH_TYPE_POOL);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(72 + 12); // trunc(100*120/1000)=12
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(100); // 88+30=118→capped 100
  });

  it("clears 風呂 CFLAG (max(風呂-1000, 0), floored at 0)", () => {
    const s = seededAt("神社:風呂");
    s.master.state.CFLAG[CFLAG_ID.風呂] = 2500;
    applyBath(s, 0, BATH_TYPE_BATH);
    expect(s.master.state.CFLAG[CFLAG_ID.風呂]).toBe(1500); // 2500-1000
    s.master.state.CFLAG[CFLAG_ID.風呂] = 500;
    applyBath(s, 0, BATH_TYPE_BATH);
    expect(s.master.state.CFLAG[CFLAG_ID.風呂]).toBe(0); // max(-500,0)=0
  });

  it("clears the five 射精/精液 CFLAG", () => {
    const s = seededAt("神社:風呂");
    for (const id of [CFLAG_ID.膣内射精, CFLAG_ID.肛門射精, CFLAG_ID.口内精液, CFLAG_ID.脸上精液, CFLAG_ID.手上精液]) {
      s.master.state.CFLAG[id] = 1;
    }
    applyBath(s, 0, BATH_TYPE_BATH);
    expect(s.master.state.CFLAG[CFLAG_ID.膣内射精]).toBe(0);
    expect(s.master.state.CFLAG[CFLAG_ID.手上精液]).toBe(0);
  });

  it("stamps EX:上次的入浴時间 = tickValue for master", () => {
    const s = seededAt("神社:風呂");
    s.time.tickValue = 480;
    applyBath(s, 0, BATH_TYPE_BATH);
    expect(s.master.state.EX[EX_ID.上次的入浴時间]).toBe(480);
  });
});

describe("COMF431 execCheck (@COM_ABLE431)", () => {
  it("registered in the live catalog", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(431)).toBe(true);
  });

  it("at 神社:風呂 → usable", () => {
    expect(bathRelaxHandlerEntry.execCheck!(ctx(seededAt("神社:風呂"))).ok).toBe(true);
  });
  it("at shrine side bath rooms (P30/P39) → usable", () => {
    expect(bathRelaxHandlerEntry.execCheck!(ctx(seededAt("神社:三妖精之家・風呂"))).ok).toBe(true);
    expect(bathRelaxHandlerEntry.execCheck!(ctx(seededAt("神社:夢幻遺跡・浴室"))).ok).toBe(true);
  });
  it("at 人間之里:貸切浴場 → usable (also 場所_風呂)", () => {
    expect(bathRelaxHandlerEntry.execCheck!(ctx(seededAt("人間之里:貸切浴場"))).ok).toBe(true);
  });
  it("at 白玉楼:風呂 → usable (generated ROOMSETTING map 6)", () => {
    expect(bathRelaxHandlerEntry.execCheck!(ctx(seededAt("白玉楼:風呂"))).ok).toBe(true);
  });
  it("at 人間之里:銭湯 → blocked (PLACE_SENTO, use COMF432)", () => {
    expect(bathRelaxHandlerEntry.execCheck!(ctx(seededAt("人間之里:銭湯"))).ok).toBe(false);
  });
  it("at non-bath room (神社:居間) → blocked (no 簡易泳池 pool arm)", () => {
    expect(bathRelaxHandlerEntry.execCheck!(ctx(seededAt("神社:居間"))).ok).toBe(false);
  });
  it("allows pool rest at a spacious outdoor base in summer or with a heater", () => {
    const s = seededAt("神社:境内");
    s.time.season = 2;
    expect(bathRelaxHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
    s.items = { 38: 1 };
    expect(bathRelaxHandlerEntry.execCheck!(ctx(s)).ok).toBe(true);
    expect(bathRelaxHandlerEntry.displayCheck!(ctx(s)).labelOverride).toBe("在泳池放松");
    const rested = bathRelaxHandlerEntry.handler(ctx(s));
    expect(rested.state.master.state.BASE[BASE_ID.体力]).toBe(84);
    expect(rested.state.time.tickValue).toBe(s.time.tickValue + 30);
    s.time.season = 4;
    expect(bathRelaxHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
    s.flagStore[FLAG_ID.泳池] = 2;
    expect(bathRelaxHandlerEntry.execCheck!(ctx(s)).ok).toBe(true);
    s.master.location = "神社:居間";
    expect(bathRelaxHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("睡眠中 → blocked", () => {
    const s = seededAt("神社:風呂");
    s.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(bathRelaxHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("時間停止 → blocked", () => {
    const s = seededAt("神社:風呂");
    s.flagStore[70] = 1;
    expect(bathRelaxHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
  it("诶嘿嘿==2 → blocked", () => {
    const s = seededAt("神社:風呂");
    s.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    expect(bathRelaxHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });
});

describe("COMF431 handler (@COM431)", () => {
  it("recovers master 体力/気力, clears 風呂, TIME+30, stamps 入浴時间", () => {
    const s = seededAt("神社:風呂");
    s.time.tickValue = 480;
    const res = bathRelaxHandlerEntry.handler(ctx(s, 0));
    expect(res.outcome).toBe("ok");
    expect(res.state.master.state.BASE[BASE_ID.体力]).toBe(100);
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(100);
    expect(res.state.master.state.CFLAG[CFLAG_ID.風呂]).toBe(0);
    expect(res.state.time.tickValue).toBe(510); // 480+30
    // EX:上次的入浴時间 is stamped inside ODEKAKE_OFURO, which runs BEFORE
    // `TIME += 30` (ERB @COM431 order: CALL ODEKAKE_OFURO → ... → TIME += 30).
    // So the stamp is the pre-advance tickValue (480), not 510.
    expect(res.state.master.state.EX[EX_ID.上次的入浴時间]).toBe(480);
  });

  it("recovers TARGET too when 態度>0 && awake", () => {
    const s = seededAt("神社:風呂");
    const st = emptyCharaSlotState();
    st.CFLAG[CFLAG_ID.好感度] = 60000; // → 合意判定 +300 → 態度 2 (>0), derived
    st.BASE[0] = 50; st.BASE[1] = 50;
    st.MAXBASE[0] = 100; st.MAXBASE[1] = 100;
    s.charas[1] = { charaNum: 1, callName: "灵梦", location: "神社:風呂", state: st };
    const res = bathRelaxHandlerEntry.handler(ctx(s, 1));
    expect(res.outcome).toBe("ok");
    expect(res.state.charas[1]!.state.BASE[0]).toBe(90); // 50+40, under cap
  });

  it("skips TARGET recovery when sleeping (態度 gate + !睡眠)", () => {
    const s = seededAt("神社:風呂");
    const st = emptyCharaSlotState();
    st.CFLAG[CFLAG_ID.好感度] = 60000; // → 合意判定 +300 → 態度 2 (>0), derived
    st.CFLAG[CFLAG_ID.睡眠] = 1;
    st.BASE[0] = 50; st.MAXBASE[0] = 100;
    s.charas[1] = { charaNum: 1, callName: "灵梦", location: "神社:風呂", state: st };
    const res = bathRelaxHandlerEntry.handler(ctx(s, 1));
    expect(res.state.charas[1]!.state.BASE[0]).toBe(50); // unchanged
  });
});

describe("minutesSinceLastBath (魔改 < 0 cooldown)", () => {
  it("is non-negative for monotonic tickValue → cooldown never trips", () => {
    const s = seededAt("神社:風呂");
    s.time.tickValue = 600;
    s.master.state.EX[EX_ID.上次的入浴時间] = 480;
    expect(minutesSinceLastBath(s)).toBe(120);
  });
});
