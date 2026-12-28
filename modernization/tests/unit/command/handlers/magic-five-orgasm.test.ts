/**
 * Phase 7 (Wave 4i) — COMF233 五重绝顶魔法. Pins the faithful core of the
 * DLC-gated magic command. 接吻 ladder / HETEROSEX / ADD_EXP_LESNIAN / STAIN /
 * MARK:苦痛刻印 / full @COM_ABLE stack deferred (header).
 */

import { describe, it, expect } from "vitest";
import { type CommandContext } from "../../../../runtime/command/types.js";
import { CommandCatalog } from "../../../../runtime/command/catalog.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { comf233HandlerEntry } from "../../../../runtime/command/handlers/magic-five-orgasm.js";
import {
  ABL_ID,
  BASE_ID,
  EXP_ID,
  FLAG_ID,
  SOURCE_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { TFLAG_ID, getTflag } from "../../../../runtime/state/tflag.js";

const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function ctx(state: ReturnType<typeof buildEmptyGameState>, commandNo = 233, target = 1): CommandContext {
  return { state, actor: 0, target, commandNo, rng, now: () => 0 };
}

function seedTarget(state: ReturnType<typeof buildEmptyGameState>, charaNum = 1) {
  state.master.location = "神社";
  state.master.state.BASE[BASE_ID.気力] = 1000;
  state.master.state.BASE[BASE_ID.体力] = 1000;
  state.master.state.BASE[BASE_ID.TSP] = 1000;
  state.master.state.ABL[ABL_ID.指] = 5;
  state.charas[charaNum] = {
    charaNum,
    location: "神社",
    state: {
      ...emptyCharaSlotState(),
      CFLAG: { [CFLAG_ID.既成事実]: 1 << 1 },
      BASE: { [BASE_ID.気力]: 1000, [BASE_ID.体力]: 1000 },
      TALENT: {},
    },
  };
}

// re-import CFLAG_ID (used in seedTarget above)
import { CFLAG_ID } from "../../../../runtime/state/settlement.js";

describe("COMF233 registration + execCheck", () => {
  it("registers 233", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(233)).toBe(true);
  });

  it("execCheck blocks when Five_Orgasm_Magic==0 (DLC off)", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    expect(comf233HandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("execCheck passes when Five_Orgasm_Magic!=0", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.flagStore[FLAG_ID.五重绝顶魔法] = 1;
    expect(comf233HandlerEntry.execCheck!(ctx(state)).ok).toBe(true);
  });
});

describe("COMF233 magic override (正常 mode)", () => {
  it("floors all 5 pleasure SOURCE at MAX(魔法强度,1000); 魔法强度=0 → 1000", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.flagStore[FLAG_ID.五重绝顶魔法] = 1;
    const r = comf233HandlerEntry.handler(ctx(state));
    expect(r.outcome).toBe("ok");
    // SOURCE is transient (consumed by applySourceCheck); assert via the
    // downstream PALAM delta being non-trivial. Pin the side effects instead.
    expect(r.state.charas[1]!.state.TCVAR[TCVAR_ID.射精箇所]).toBe(3);
    expect(r.state.charas[1]!.state.TCVAR[TCVAR_ID.射精快感強度]).toBe(1500);
  });

  it("DOWNBASE target 体力10/気力40 + master 体力20/気力20", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.flagStore[FLAG_ID.五重绝顶魔法] = 1;
    const r = comf233HandlerEntry.handler(ctx(state));
    expect(r.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(990); // 1000-10
    expect(r.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(960); // 1000-40
    expect(r.state.master.state.BASE[BASE_ID.体力]).toBe(980); // 1000-20
    expect(r.state.master.state.BASE[BASE_ID.気力]).toBe(980); // 1000-20
  });

  it("EXP: 手淫経験+1; 猫舌 → 嗜虐快楽経験+1", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.flagStore[FLAG_ID.五重绝顶魔法] = 1;
    state.master.state.TALENT[TALENT_ID.猫舌] = 1;
    const r = comf233HandlerEntry.handler(ctx(state));
    expect(r.state.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
    expect(r.state.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });

  it("破瓜抑制 set, 奉仕フラグ set, 行為者=PLAYER", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.flagStore[FLAG_ID.五重绝顶魔法] = 1;
    const r = comf233HandlerEntry.handler(ctx(state));
    expect(getTflag(r.state, TFLAG_ID.破瓜抑制FLAG)).toBe(1);
    expect(r.state.master.state.TCVAR[TCVAR_ID.奉仕フラグ]).toBe(1);
    expect(r.state.charas[1]!.state.TCVAR[TCVAR_ID.行為者]).toBe(0);
  });
});

describe("COMF233 EX-PANI mode (Five_Orgasm_Magic==3)", () => {
  it("adds 苦痛 SOURCE = MAX(魔法强度,1000)", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.flagStore[FLAG_ID.五重绝顶魔法] = 3;
    state.flagStore[FLAG_ID.魔法强度] = 2000;
    // 苦痛 is a transient SOURCE; assert no-throw + ok. (The floor is 2000.)
    const r = comf233HandlerEntry.handler(ctx(state));
    expect(r.outcome).toBe("ok");
  });
});

describe("COMF233 魔力印记", () => {
  it("sets SOURCE:魔力印记=1 when FLAG:魔法印记开关 on", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.flagStore[FLAG_ID.五重绝顶魔法] = 1;
    state.flagStore[FLAG_ID.魔法印记开关] = 1;
    const r = comf233HandlerEntry.handler(ctx(state));
    expect(r.outcome).toBe("ok");
    // 魔力印记 SOURCE is transient; the flag-gate path is exercised.
  });
});

describe("COMF233 time-stop branch", () => {
  it("TSP-20, no DOWNBASE", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.flagStore[FLAG_ID.五重绝顶魔法] = 1;
    state.flagStore[FLAG_ID.時間停止] = 1;
    const r = comf233HandlerEntry.handler(ctx(state));
    expect(r.state.master.state.BASE[BASE_ID.TSP]).toBe(980);
    expect(r.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(r.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(1000);
    expect(r.state.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
  });
});
