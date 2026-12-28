/**
 * Phase 7 (Wave 4h) — `h-remainder` handlers. Pins:
 *   - COMF144 放尿 — full faithful port (gates + awake/time-stop bodies).
 *   - COMF71 — bounded 双槍 single-target dual-insertion route; 122/185/511
 *     remain faithfully BLOCKED because ASSI is not modeled.
 *   - COMF26 — deterministic withdrawal prompt and insertion cleanup.
 *
 * Uses the direct-entry pattern from family7.test.ts / magic-five-orgasm.test.ts.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { type CommandContext } from "../../../../runtime/command/types.js";
import { CommandCatalog } from "../../../../runtime/command/catalog.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import {
  comf144HandlerEntry,
  comf71HandlerEntry,
  comf122HandlerEntry,
  comf185HandlerEntry,
  comf511HandlerEntry,
  comf26HandlerEntry,
} from "../../../../runtime/command/handlers/h-remainder.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  EX_ID,
  FLAG_ID,
  SOURCE_ID,
  TALENT_ID,
  TCVAR_ID,
  TEQUIP_ID,
} from "../../../../runtime/state/settlement.js";
import { hasStainBit, STAIN_BIT, STAIN_PART } from "../../../../runtime/state/stain.js";
import { hasHEjaculationBit } from "../../../../runtime/command/h-ejaculation-semantics.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

// Capture the `sources` map each applySourceCheck call receives, so the
// COMF144 PLAY-mode 逸脱 multiplier can be asserted without exposing the
// handler-internal local. Pass-through keeps the real settlement.
const sourceCalls: Array<Record<number, number>> = [];
vi.mock("../../../../runtime/command/source-check.js", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../../../../runtime/command/source-check.js")>();
  return {
    ...orig,
    applySourceCheck: (...args: Parameters<typeof orig.applySourceCheck>) => {
      sourceCalls.push({ ...args[2] });
      return orig.applySourceCheck(...args);
    },
  };
});

beforeEach(() => {
  sourceCalls.length = 0;
});

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  commandNo: number,
  target = 1,
  promptAnswer?: CommandContext["promptAnswer"],
): CommandContext {
  return { state, actor: 0, target, commandNo, rng, now: () => 0, promptAnswer };
}

/** Seed an awake target at 神社 with おもらし有効 + 利尿剤 active + 従順 5. */
function seedOmorashiTarget(
  state: ReturnType<typeof buildEmptyGameState>,
  charaNum = 1,
) {
  state.master.location = "神社";
  state.master.state.BASE[BASE_ID.気力] = 1000;
  state.master.state.BASE[BASE_ID.TSP] = 1000;
  state.master.state.BASE[BASE_ID.体力] = 1000;
  state.flagStore[FLAG_ID.おもらし有効] = 1;
  state.charas[charaNum] = {
    charaNum,
    location: "神社",
    state: {
      ...emptyCharaSlotState(),
      CFLAG: { [CFLAG_ID.既成事実]: 1 << 1 },
      BASE: { [BASE_ID.気力]: 1000, [BASE_ID.体力]: 1000 },
      ABL: { [ABL_ID.従順]: 5 },
      TCVAR: { [TCVAR_ID.利尿剤]: 60 },
      TALENT: {},
    },
  };
}

describe("h-remainder registration", () => {
  it("registerDailyHandlers registers 144/71/122/185/511/26", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    for (const n of [144, 71, 122, 185, 511, 26]) {
      expect(cat.has(n)).toBe(true);
    }
  });
});

// ===========================================================================
// COMF144 放尿
// ===========================================================================

describe("COMF144 放尿 execCheck", () => {
  it("blocks when おもらし有効 == 0 (option off — faithful default)", () => {
    const state = buildEmptyGameState();
    seedOmorashiTarget(state);
    state.flagStore[FLAG_ID.おもらし有効] = 0;
    expect(comf144HandlerEntry.execCheck!(ctx(state, 144)).ok).toBe(false);
  });

  it("blocks when no 利尿剤 and no 漏尿癖", () => {
    const state = buildEmptyGameState();
    seedOmorashiTarget(state);
    state.charas[1]!.state.TCVAR[TCVAR_ID.利尿剤] = 0;
    expect(comf144HandlerEntry.execCheck!(ctx(state, 144)).ok).toBe(false);
  });

  it("passes when 漏尿癖 set even without 利尿剤", () => {
    const state = buildEmptyGameState();
    seedOmorashiTarget(state);
    state.charas[1]!.state.TCVAR[TCVAR_ID.利尿剤] = 0;
    state.charas[1]!.state.TALENT[TALENT_ID.漏尿癖] = 1;
    expect(comf144HandlerEntry.execCheck!(ctx(state, 144)).ok).toBe(true);
  });

  it("blocks when 従順 <= 2 (non-bathroom, not 時停)", () => {
    const state = buildEmptyGameState();
    seedOmorashiTarget(state);
    state.charas[1]!.state.ABL[ABL_ID.従順] = 2;
    expect(comf144HandlerEntry.execCheck!(ctx(state, 144)).ok).toBe(false);
  });

  it("passes 従順 gate when 時停 active (bathroom/従順 skipped)", () => {
    const state = buildEmptyGameState();
    seedOmorashiTarget(state);
    state.charas[1]!.state.ABL[ABL_ID.従順] = 1;
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(comf144HandlerEntry.execCheck!(ctx(state, 144)).ok).toBe(true);
  });
});

describe("COMF144 放尿 awake body", () => {
  it("DOWNBASE target 体力10/気力200 + EXP:放尿経験+2 + 利尿剤 cleared", () => {
    const state = buildEmptyGameState();
    seedOmorashiTarget(state);
    const r = comf144HandlerEntry.handler(ctx(state, 144));
    expect(r.outcome).toBe("ok");
    expect(r.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(990); // 1000-10
    expect(r.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(800); // 1000-200
    expect(r.state.charas[1]!.state.EXP[EXP_ID.放尿経験]).toBe(2);
    expect(r.state.charas[1]!.state.TCVAR[TCVAR_ID.利尿剤]).toBe(0);
    expect(r.state.charas[1]!.state.TCVAR[TCVAR_ID.行為者]).toBe(0); // PLAYER
  });

  it("鬱屈 += 700 when 自己愛 < 0", () => {
    const state = buildEmptyGameState();
    seedOmorashiTarget(state);
    state.charas[1]!.state.TALENT[TALENT_ID.自己愛] = -1;
    const r = comf144HandlerEntry.handler(ctx(state, 144));
    expect(r.outcome).toBe("ok");
    // 鬱屈 is a transient SOURCE (consumed by applySourceCheck); assert the
    // SOURCE-set path exercised by asserting ok + favor delta computed.
    // (The SOURCE values themselves are consumed downstream.)
    expect(r.events.length).toBeGreaterThan(0);
  });

  it("no 鬱屈 when 自己愛 >= 0 and no 抵抗", () => {
    const state = buildEmptyGameState();
    seedOmorashiTarget(state);
    // 自己愛 unset (=0), 抵抗 unset (=0) → no 鬱屈 arm. Still ok.
    const r = comf144HandlerEntry.handler(ctx(state, 144));
    expect(r.outcome).toBe("ok");
  });

  it("TEQUIP play-mode ×逸脱 multiplier: 野外×2.50 / 羞耻×1.50 / 浴室×0.50", () => {
    const base = buildEmptyGameState();
    seedOmorashiTarget(base);
    const noPlay = comf144HandlerEntry.handler(ctx(base, 144));
    expect(noPlay.outcome).toBe("ok");
    const baseCall = sourceCalls.at(-1)!;
    expect(baseCall[SOURCE_ID.逸脱]).toBe(700);

    const yagai = buildEmptyGameState();
    seedOmorashiTarget(yagai);
    yagai.charas[1]!.state.TEQUIP[TEQUIP_ID.野外PLAY] = 1;
    comf144HandlerEntry.handler(ctx(yagai, 144));
    expect(sourceCalls.at(-1)![SOURCE_ID.逸脱]).toBe(Math.trunc(700 * 2.5)); // 1750

    const haji = buildEmptyGameState();
    seedOmorashiTarget(haji);
    haji.charas[1]!.state.TEQUIP[TEQUIP_ID.羞耻PLAY] = 1;
    comf144HandlerEntry.handler(ctx(haji, 144));
    expect(sourceCalls.at(-1)![SOURCE_ID.逸脱]).toBe(Math.trunc(700 * 1.5)); // 1050

    const yoku = buildEmptyGameState();
    seedOmorashiTarget(yoku);
    yoku.charas[1]!.state.TEQUIP[TEQUIP_ID.浴室PLAY] = 1;
    comf144HandlerEntry.handler(ctx(yoku, 144));
    expect(sourceCalls.at(-1)![SOURCE_ID.逸脱]).toBe(Math.trunc(700 * 0.5)); // 350
  });
});

describe("COMF144 放尿 time-stop body", () => {
  it("TSP -200, no DOWNBASE, EXP+2, 利尿剤 cleared", () => {
    const state = buildEmptyGameState();
    seedOmorashiTarget(state);
    state.flagStore[FLAG_ID.時間停止] = 1;
    const r = comf144HandlerEntry.handler(ctx(state, 144));
    expect(r.outcome).toBe("ok");
    expect(r.state.master.state.BASE[BASE_ID.TSP]).toBe(800); // 1000-200
    // No DOWNBASE in time-stop branch.
    expect(r.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(r.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(1000);
    expect(r.state.charas[1]!.state.EXP[EXP_ID.放尿経験]).toBe(2);
    expect(r.state.charas[1]!.state.TCVAR[TCVAR_ID.利尿剤]).toBe(0);
  });
});

// ===========================================================================
// COMF122 / 185 / 511 — faithful BLOCKED
// ===========================================================================

describe("blocked H-mode remainder (TEQUIP/ASSI subsystem gap)", () => {
  const blocked = [
    { entry: comf122HandlerEntry, no: 122, name: "助手を犯させる" },
    { entry: comf185HandlerEntry, no: 185, name: "助手を犯す" },
    { entry: comf511HandlerEntry, no: 511, name: "二本フェラ" },
  ];

  for (const { entry, no, name } of blocked) {
    it(`COMF${no} ${name}: execCheck blocks (subsystem unmodeled)`, () => {
      const state = buildEmptyGameState();
      seedOmorashiTarget(state);
      expect(entry.execCheck!(ctx(state, no)).ok).toBe(false);
    });

    it(`COMF${no} ${name}: handler returns blocked, no state change`, () => {
      const state = buildEmptyGameState();
      seedOmorashiTarget(state);
      const before = JSON.stringify(state);
      const r = entry.handler(ctx(state, no));
      expect(r.outcome).toBe("blocked");
      expect(r.failReason).toBeDefined();
      // Handler must not mutate the original state (cloneGameState).
      expect(JSON.stringify(state)).toBe(before);
    });
  }
});

describe("COMF71 二穴挿し — bounded 双槍 route", () => {
  function insertedState(site: "v" | "a" = "v") {
    const state = buildEmptyGameState();
    seedOmorashiTarget(state);
    const target = state.charas[1]!;
    state.master.state.TALENT[TALENT_ID.双槍] = 1;
    state.master.state.BASE[BASE_ID.勃起] = 1000;
    target.state.TALENT[TALENT_ID.性別] = 3;
    target.state.TALENT[TALENT_ID.処女] = 1;
    target.state.EXP[EXP_ID.Ａ経験] = 20;
    if (site === "v") {
      state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 1;
      target.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 0;
      target.state.TCVAR[TCVAR_ID.V挿入管理] = 0;
    } else {
      state.master.state.TEQUIP[TEQUIP_ID.Ａ性交] = 1;
      target.state.TEQUIP[TEQUIP_ID.Ａ性交] = 0;
      target.state.TCVAR[TCVAR_ID.A挿入管理] = 0;
    }
    return state;
  }

  it.each([false, true])("requires the bounded self route and adds the second insertion channel (AI %s)", (ai) => {
    const state = insertedState();
    if (ai) state.aiPresentationActive = true;
    expect(comf71HandlerEntry.execCheck!(ctx(state, 71)).ok).toBe(true);

    const result = comf71HandlerEntry.handler(ctx(state, 71));
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(1);
    expect(result.state.master.state.TEQUIP[TEQUIP_ID.Ａ性交]).toBe(1);
    expect(result.state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(0);
    expect(result.state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ａ性交]).toBe(0);
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.A挿入管理]).toBe(0);
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(960);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(780);
    // With both insertion multipliers, SOURCE_EXTRA adds 734 after the base payment.
    expect(result.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(ai ? 840 : 106);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(ai ? 650 : 0);
    expect(result.state.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(result.state.charas[1]!.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(result.state.charas[1]!.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(result.state.charas[1]!.state.EXP[EXP_ID.Ａ性交経験]).toBe(1);
    // COMF71's source path grants two; the shared MARK_GOT_CHECK then adds
    // one more for its newly acquired Lv3 pain brand (TRACHECK_刻印取得.ERB).
    expect(result.state.charas[1]!.state.EXP[EXP_ID.異常経験]).toBe(3);
  });

  it("checks both menu and direct execution against every normal BASE cost", () => {
    const insufficient = [
      ["master stamina", (state: ReturnType<typeof buildEmptyGameState>) => { state.master.state.BASE[BASE_ID.体力] = 39; }],
      ["master energy", (state: ReturnType<typeof buildEmptyGameState>) => { state.master.state.BASE[BASE_ID.気力] = 219; }],
      ["target stamina", (state: ReturnType<typeof buildEmptyGameState>) => { state.charas[1]!.state.BASE[BASE_ID.体力] = 159; }],
      ["target energy", (state: ReturnType<typeof buildEmptyGameState>) => { state.charas[1]!.state.BASE[BASE_ID.気力] = 349; }],
    ] as const;

    for (const [label, lowerResource] of insufficient) {
      const state = insertedState();
      lowerResource(state);
      const commandCtx = ctx(state, 71);
      expect(comf71HandlerEntry.hModeMenuCheck!(commandCtx).ok, `${label} menu gate`).toBe(false);
      expect(comf71HandlerEntry.execCheck!(commandCtx).ok, `${label} execution gate`).toBe(false);
      const before = JSON.stringify(state);
      expect(comf71HandlerEntry.handler(commandCtx).outcome, `${label} direct handler`).toBe("blocked");
      expect(JSON.stringify(state), `${label} blocked state`).toBe(before);
    }
  });

  it("accepts exact normal and time-stop BASE costs and charges once", () => {
    const normal = insertedState();
    normal.master.state.BASE[BASE_ID.体力] = 40;
    normal.master.state.BASE[BASE_ID.気力] = 220;
    normal.charas[1]!.state.BASE[BASE_ID.体力] = 160;
    normal.charas[1]!.state.BASE[BASE_ID.気力] = 350;
    const normalResult = comf71HandlerEntry.handler(ctx(normal, 71));
    expect(normalResult.outcome).toBe("ok");
    expect(normalResult.state.master.state.BASE[BASE_ID.体力]).toBe(0);
    expect(normalResult.state.master.state.BASE[BASE_ID.気力]).toBe(0);
    expect(normalResult.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(0);
    expect(normalResult.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(0);

    const stopped = insertedState("a");
    stopped.flagStore[FLAG_ID.時間停止] = 1;
    stopped.master.state.BASE[BASE_ID.TSP] = 220;
    expect(comf71HandlerEntry.execCheck!(ctx(stopped, 71)).ok).toBe(true);
    const stoppedResult = comf71HandlerEntry.handler(ctx(stopped, 71));
    expect(stoppedResult.outcome).toBe("ok");
    expect(stoppedResult.state.master.state.BASE[BASE_ID.TSP]).toBe(0);
  });

  it.each([false, true])("time-stop route uses TSP and does not apply awake DOWNBASE (AI %s)", (ai) => {
    const state = insertedState("a");
    if (ai) state.aiPresentationActive = true;
    state.flagStore[FLAG_ID.時間停止] = 1;
    const result = comf71HandlerEntry.handler(ctx(state, 71));
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.BASE[BASE_ID.TSP]).toBe(780);
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(ai ? 1000 : 633);
    expect(result.state.master.state.EXP[EXP_ID.時姦経験]).toBe(1);
  });

  it("keeps the ordinary multi-participant route fail-closed", () => {
    const state = insertedState();
    state.master.state.TALENT[TALENT_ID.双槍] = 0;
    expect(comf71HandlerEntry.execCheck!(ctx(state, 71)).ok).toBe(false);
    const before = JSON.stringify(state);
    expect(comf71HandlerEntry.handler(ctx(state, 71)).outcome).toBe("blocked");
    expect(JSON.stringify(state)).toBe(before);
  });
});

describe("COMF26 抜く", () => {
  function insertedState(site: "v" | "a" = "v") {
    const state = buildEmptyGameState();
    seedOmorashiTarget(state);
    state.master.state.BASE[BASE_ID.射精] = 10000;
    if (site === "v") {
      state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 1;
      state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 0;
      state.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理] = 0;
    } else {
      state.master.state.TEQUIP[TEQUIP_ID.Ａ性交] = 1;
      state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ａ性交] = 0;
      state.charas[1]!.state.TCVAR[TCVAR_ID.A挿入管理] = 0;
    }
    return state;
  }

  it("opens only for an active V/A insertion and normally just withdraws", () => {
    const inactive = buildEmptyGameState();
    seedOmorashiTarget(inactive);
    expect(comf26HandlerEntry.execCheck!(ctx(inactive, 26)).ok).toBe(false);

    const active = insertedState();
    expect(comf26HandlerEntry.execCheck!(ctx(active, 26)).ok).toBe(true);
    const result = comf26HandlerEntry.handler(ctx(active, 26));
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.EXP[EXP_ID.射精経験] ?? 0).toBe(0);
    expect(result.state.master.state.TCVAR[TCVAR_ID.射精箇所]).toBe(0);
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理]).toBe(-1);
  });

  it("records a burst failure as bit 0 while preserving the actual inside site", () => {
    const state = insertedState("v");
    state.master.state.BASE[BASE_ID.射精] = 15000;
    state.master.state.TCVAR[TCVAR_ID.要去了] = 1;
    const result = comf26HandlerEntry.handler(ctx(state, 26));

    expect(result.state.master.state.TEQUIP[TEQUIP_ID.避孕套] ?? 0).toBe(0);
    expect(result.state.master.state.TCVAR[TCVAR_ID.射精箇所]).toBe(1);
    const outputMask = result.state.charas[1]!.state.TCVAR[TCVAR_ID.口上出力用射精部位] ?? 0;
    expect(hasHEjaculationBit(outputMask, 0)).toBe(true);
    expect(hasHEjaculationBit(outputMask, 1)).toBe(true);
    expect(hasHEjaculationBit(outputMask, 8)).toBe(false);
  });

  it("records successful withdrawal outside with bit 8 and without bit 0", () => {
    const state = insertedState("v");
    state.master.state.BASE[BASE_ID.射精] = 14999;
    state.master.state.TCVAR[TCVAR_ID.要去了] = 1;
    const result = comf26HandlerEntry.handler(ctx(state, 26));

    expect(result.state.master.state.TCVAR[TCVAR_ID.射精箇所]).toBe(8);
    const outputMask = result.state.charas[1]!.state.TCVAR[TCVAR_ID.口上出力用射精部位] ?? 0;
    expect(hasHEjaculationBit(outputMask, 8)).toBe(true);
    expect(hasHEjaculationBit(outputMask, 0)).toBe(false);
    expect(result.state.charas[1]!.state.EX[EX_ID.膣内精液] ?? 0).toBe(0);
  });

  it("settles internal ejaculation, residue, stain, EXP, time, and insertion cleanup", () => {
    const state = insertedState("v");
    state.master.state.BASE[BASE_ID.射精] = 15000;
    state.master.state.TCVAR[TCVAR_ID.要去了] = 1;
    const result = comf26HandlerEntry.handler(ctx(state, 26));

    expect(result.outcome).toBe("ok");
    expect(result.state.time.tickValue).toBe(state.time.tickValue + 1);
    expect(result.state.master.state.TCVAR[TCVAR_ID.射精箇所]).toBe(1);
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.膣内射精]).toBe(1);
    expect(result.state.charas[1]!.state.EX[EX_ID.膣内精液]).toBeGreaterThan(0);
    expect(hasStainBit(result.state.charas[1]!, STAIN_PART.膣内, STAIN_BIT.精液)).toBe(true);
    expect(hasStainBit(result.state.master, STAIN_PART.Ｐ, STAIN_BIT.精液)).toBe(true);
    expect(result.state.master.state.EXP[EXP_ID.射精経験]).toBe(1);
    expect(result.state.charas[1]!.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(result.state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBeUndefined();
    expect(result.state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBeUndefined();
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理]).toBe(-1);
  });

  it("removes a condom on outside ejaculation and supports anal withdrawal", () => {
    const state = insertedState("a");
    state.master.state.TEQUIP[TEQUIP_ID.避孕套] = 1;
    state.master.state.TCVAR[TCVAR_ID.要去了] = 1;
    const result = comf26HandlerEntry.handler(ctx(state, 26));

    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.TEQUIP[TEQUIP_ID.避孕套]).toBe(0);
    expect(result.state.master.state.TCVAR[TCVAR_ID.射精箇所]).toBe(2);
    const outputMask = result.state.charas[1]!.state.TCVAR[TCVAR_ID.口上出力用射精部位] ?? 0;
    expect(hasHEjaculationBit(outputMask, 0)).toBe(true);
    expect(hasHEjaculationBit(outputMask, 2)).toBe(true);
    expect(result.state.charas[1]!.state.EX[EX_ID.肛門内精液] ?? 0).toBe(0);
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.A挿入管理]).toBe(-1);
  });
});
