import { describe, expect, it } from "vitest";
import { applyOrgasmAdd } from "../../../runtime/command/orgasm-settlement.js";
import { applySourceCheck } from "../../../runtime/command/source-check.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { beginKojoExecutionFrame } from "../../../runtime/state/tflag.js";
import {
  BASE_ID,
  CFLAG_ID,
  EX_ID,
  EXP_ID,
  FLAG_ID,
  PALAM_ID,
  SOURCE_ID,
  TCVAR_ID,
  TEQUIP_ID,
  SAVEDATA_KEY,
  palamLv,
} from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function withTarget() {
  const state = buildEmptyGameState();
  state.charas[1] = {
    charaNum: 1,
    location: "神社",
    state: {
      ...emptyCharaSlotState(),
      BASE: {
        [BASE_ID.体力]: 1000,
        [BASE_ID.気力]: 1000,
      },
    },
  };
  return state;
}

describe("shared ORGASM_ADD window", () => {
  const singleChannelCases = [
    ["C", PALAM_ID.快Ｃ, EX_ID.Ｃ絶頂],
    ["V", PALAM_ID.快Ｖ, EX_ID.Ｖ絶頂],
    ["A", PALAM_ID.快Ａ, EX_ID.Ａ絶頂],
    ["B", PALAM_ID.快Ｂ, EX_ID.Ｂ絶頂],
    ["M", PALAM_ID.快Ｍ, EX_ID.Ｍ絶頂],
  ] as const;

  for (const [channel, palamId, orgasmExId] of singleChannelCases) {
    it(`settles a single ${channel} channel threshold crossing`, () => {
      const state = withTarget();
      const target = state.charas[1]!;
      target.state.PALAM[palamId] = palamLv(4);

      applySourceCheck(state, 1, {});

      expect(target.state.EX[orgasmExId]).toBe(1);
      expect(target.state.EXP[EXP_ID.絶頂経験]).toBe(1);
    });
  }

  it("does not trigger below the shared PALAM threshold", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    target.state.PALAM[PALAM_ID.快Ｃ] = palamLv(4) - 1;

    applySourceCheck(state, 1, {});

    expect(target.state.EX[EX_ID.Ｃ絶頂] ?? 0).toBe(0);
    expect(target.state.EXP[EXP_ID.絶頂経験] ?? 0).toBe(0);
    expect(target.state.PALAM[PALAM_ID.快Ｃ]).toBe(palamLv(4) - 1);
  });

  it("settles all five pleasure channels through ordinary SOURCE_CHECK", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    for (const id of [PALAM_ID.快Ｃ, PALAM_ID.快Ｖ, PALAM_ID.快Ａ, PALAM_ID.快Ｂ, PALAM_ID.快Ｍ]) {
      target.state.PALAM[id] = 10000;
    }
    const frame = beginKojoExecutionFrame(state, 0, 1, 60);

    applySourceCheck(state, 1, {});

    expect(target.state.EX[EX_ID.Ｃ絶頂]).toBe(16);
    expect(target.state.EX[EX_ID.Ｖ絶頂]).toBe(16);
    expect(target.state.EX[EX_ID.Ａ絶頂]).toBe(16);
    expect(target.state.EX[EX_ID.Ｂ絶頂]).toBe(16);
    expect(target.state.EX[EX_ID.Ｍ絶頂]).toBe(16);
    expect(target.state.EXP[EXP_ID.絶頂経験]).toBe(80);
    expect(frame.nowExByChara[1]?.[EX_ID.TotalEX]).toBe(80);
    expect(frame.nowExByChara[1]?.[EX_ID.五重絶頂]).toBe(1);
    expect(target.state.BASE[BASE_ID.Ｃ絶頂余韻]).toBeGreaterThan(0);
    expect(target.state.BASE[BASE_ID.Ｖ絶頂余韻]).toBeGreaterThan(0);
    expect(target.state.BASE[BASE_ID.絶頂余韻]).toBeGreaterThan(0);
    expect(target.state.PALAM[PALAM_ID.恭順]).toBeGreaterThan(0);
  });

  it("does not replay a settled channel orgasm on a repeated SOURCE_CHECK", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    target.state.PALAM[PALAM_ID.快Ｃ] = palamLv(4);
    const frame = beginKojoExecutionFrame(state, 0, 1, 60);

    applySourceCheck(state, 1, {});
    const settledEx = target.state.EX[EX_ID.Ｃ絶頂];
    const settledExp = target.state.EXP[EXP_ID.絶頂経験];
    const settledNowEx = frame.nowExByChara[1]?.[EX_ID.TotalEX];

    expect(settledEx).toBe(1);
    expect(settledExp).toBe(1);
    expect(target.state.PALAM[PALAM_ID.快Ｃ]).toBeLessThan(palamLv(4));

    applySourceCheck(state, 1, {});

    expect(target.state.EX[EX_ID.Ｃ絶頂]).toBe(settledEx);
    expect(target.state.EXP[EXP_ID.絶頂経験]).toBe(settledExp);
    expect(frame.nowExByChara[1]?.[EX_ID.TotalEX]).toBe(settledNowEx);
  });

  it("does not repeat the settled orgasm after the state is loaded", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    target.state.PALAM[PALAM_ID.快Ｃ] = palamLv(4);

    applySourceCheck(state, 1, {});
    const settledEx = target.state.EX[EX_ID.Ｃ絶頂];
    const settledExp = target.state.EXP[EXP_ID.絶頂経験];
    const loaded = migrateGameState(
      JSON.parse(JSON.stringify(state)),
      withTarget(),
    ).state;
    delete loaded.turnContext;

    expect(loaded.charas[1]!.state.EX[EX_ID.Ｃ絶頂]).toBe(settledEx);
    expect(loaded.charas[1]!.state.EXP[EXP_ID.絶頂経験]).toBe(settledExp);
    applySourceCheck(loaded, 1, {});

    expect(loaded.charas[1]!.state.EX[EX_ID.Ｃ絶頂]).toBe(settledEx);
    expect(loaded.charas[1]!.state.EXP[EXP_ID.絶頂経験]).toBe(settledExp);
  });

  it("banks an edging visibly and preserves it through an unrelated SOURCE", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    target.state.PALAM[PALAM_ID.快Ｃ] = 10000;
    target.state.TEQUIP[TEQUIP_ID.挑逗モード] = 1;

    const stored = applySourceCheck(state, 1, {});

    expect(target.state.EX[EX_ID.Ｃ絶頂] ?? 0).toBe(0);
    expect(target.state.EX[EX_ID.Ｃ寸止め]).toBe(1);
    expect(target.state.TCVAR[TCVAR_ID.挑逗回数]).toBe(1);
    expect(target.state.TEQUIP[TEQUIP_ID.挑逗モード]).toBe(1);
    expect(stored.events.some((event) => event.kind === "NARRATION" && event.text.includes("寸止积累已暂存"))).toBe(true);

    const unrelated = applySourceCheck(state, 1, { [SOURCE_ID.反感]: 10 });
    expect(target.state.EX[EX_ID.Ｃ寸止め]).toBe(1);
    expect(unrelated.events.some((event) => event.kind === "NARRATION" && event.text.includes("寸止积累"))).toBe(false);
  });

  it("applies SOURCE.ERB's teasing CUP ×0.90 before the orgasm threshold", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    target.state.PALAM[PALAM_ID.快Ｃ] = palamLv(4) - 1;
    // COMF826 teasing applies ×0.90 before the threshold, so 1 truncates to
    // 0 and does not reach ORGASM_ADD.
    target.state.CUP[PALAM_ID.快Ｃ] = 1;
    target.state.TEQUIP[TEQUIP_ID.挑逗モード] = 1;

    applySourceCheck(state, 1, {});

    expect(target.state.EX[EX_ID.Ｃ絶頂] ?? 0).toBe(0);
    expect(target.state.PALAM[PALAM_ID.快Ｃ]).toBe(palamLv(4) - 1);
  });

  it("absorbs an existing edging when the next pleasure CUP crosses the threshold", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    target.state.PALAM[PALAM_ID.快Ｃ] = 10000;
    target.state.TEQUIP[TEQUIP_ID.挑逗モード] = 1;
    applySourceCheck(state, 1, {});

    const loaded = migrateGameState(
      JSON.parse(JSON.stringify(state)),
      withTarget(),
    ).state;
    delete loaded.turnContext;
    const loadedTarget = loaded.charas[1]!;
    loadedTarget.state.PALAM[PALAM_ID.快Ｃ] = 10000;
    // ×0.90 turns 2 into 1, leaving enough CUP to exercise edge absorption.
    loadedTarget.state.CUP[PALAM_ID.快Ｃ] = 2;
    loadedTarget.state.TCVAR[TCVAR_ID.挑逗回数] = 4;
    const absorbed = applySourceCheck(loaded, 1, {});

    expect(loadedTarget.state.EX[EX_ID.Ｃ絶頂]).toBe(2);
    expect(loadedTarget.state.EX[EX_ID.Ｃ寸止め]).toBe(0);
    expect(loadedTarget.state.TCVAR[TCVAR_ID.挑逗回数]).toBe(0);
    expect(loadedTarget.state.TEQUIP[TEQUIP_ID.挑逗モード]).toBe(0);
    expect(absorbed.events.some((event) => event.kind === "NARRATION" && event.text.includes("吸收了此前暂存"))).toBe(true);

    const repeated = applySourceCheck(loaded, 1, {});
    expect(loadedTarget.state.EX[EX_ID.Ｃ絶頂]).toBe(2);
    expect(loadedTarget.state.EX[EX_ID.Ｃ寸止め]).toBe(0);
    expect(repeated.events.some((event) => event.kind === "NARRATION" && event.text.includes("寸止积累"))).toBe(false);
  });

  it("records unconscious channel EX/EXP while suppressing the physical reaction", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    target.state.PALAM[PALAM_ID.快Ｖ] = 10000;
    state.flagStore[FLAG_ID.時間停止] = 1;
    const beforeStamina = target.state.BASE[BASE_ID.体力];

    applySourceCheck(state, 1, {});

    expect(target.state.EX[EX_ID.Ｖ絶頂]).toBe(1);
    expect(target.state.EX[EX_ID.無自覚Ｖ絶頂]).toBe(1);
    expect(target.state.EXP[EXP_ID.無自覚Ｖ経験]).toBe(1);
    expect(target.state.EXP[EXP_ID.無自覚絶頂経験]).toBe(1);
    expect(target.state.EX[EX_ID.時間停止TotalEX_TRACKER]).toBe(1);
    expect(target.state.BASE[BASE_ID.体力]).toBe(beforeStamina);
  });

  it("records the source-backed V and A pose experience for the channels that climax", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    target.state.TEQUIP[TEQUIP_ID.体位] = 11;
    target.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 1;
    target.state.TEQUIP[TEQUIP_ID.Ａ性交] = 1;
    target.state.PALAM[PALAM_ID.快Ｖ] = 10000;
    target.state.PALAM[PALAM_ID.快Ａ] = 10000;

    applySourceCheck(state, 1, {});

    expect(target.state.EXP[EXP_ID.火车便当式Ｖ绝顶经验]).toBe(1);
    expect(target.state.EXP[EXP_ID.火车便当式Ａ绝顶经验]).toBe(1);

    const loaded = migrateGameState(
      JSON.parse(JSON.stringify(state)),
      withTarget(),
    ).state;
    delete loaded.turnContext;
    expect(loaded.charas[1]!.state.EXP[EXP_ID.火车便当式Ｖ绝顶经验]).toBe(1);
    expect(loaded.charas[1]!.state.EXP[EXP_ID.火车便当式Ａ绝顶经验]).toBe(1);
    applySourceCheck(loaded, 1, {});
    expect(loaded.charas[1]!.state.EXP[EXP_ID.火车便当式Ｖ绝顶经验]).toBe(1);
    expect(loaded.charas[1]!.state.EXP[EXP_ID.火车便当式Ａ绝顶经验]).toBe(1);
  });

  it("does not record a reserved pose slot or a channel without an active insertion link", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    target.state.TEQUIP[TEQUIP_ID.体位] = 10;
    target.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 1;
    target.state.PALAM[PALAM_ID.快Ｖ] = 10000;

    applySourceCheck(state, 1, {});

    expect(target.state.EX[EX_ID.Ｖ絶頂]).toBeGreaterThan(0);
    expect(target.state.EXP[115] ?? 0).toBe(0);

    target.state.PALAM[PALAM_ID.快Ａ] = 10000;
    delete target.state.TEQUIP[TEQUIP_ID.Ａ性交];
    applySourceCheck(state, 1, {});
    expect(target.state.EXP[EXP_ID.正常位Ａ絶頂経験] ?? 0).toBe(0);
  });

  it("does not grant V/A pose experience from an unrelated C orgasm", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    const participant = state.master;
    target.state.TEQUIP[TEQUIP_ID.体位] = 1;
    target.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 1;
    target.state.TEQUIP[TEQUIP_ID.Ａ性交] = 1;
    target.state.PALAM[PALAM_ID.快Ｃ] = 10000;

    const result = applyOrgasmAdd(state, target, participant, {});

    expect(result.strengths[0]).toBeGreaterThan(0);
    expect(result.strengths[1]).toBe(0);
    expect(result.strengths[2]).toBe(0);
    expect(target.state.EX[EX_ID.Ｃ絶頂]).toBeGreaterThan(0);
    expect(target.state.EXP[EXP_ID.正常位Ｖ絶頂経験] ?? 0).toBe(0);
    expect(target.state.EXP[EXP_ID.正常位Ａ絶頂経験] ?? 0).toBe(0);
  });

  it("keeps afterglow unchanged during the ten-minute buffer", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    state.time.tickValue = 104;
    target.state.BASE[BASE_ID.Ｃ絶頂余韻] = 300;
    target.state.BASE[BASE_ID.絶頂余韻] = 300;
    target.state.TCVAR[TCVAR_ID.絶頂余韻_BUFFER] = 100;
    const frame = beginKojoExecutionFrame(state, 0, 1, 60);
    frame.elapsedMinutes = 60;

    applySourceCheck(state, 1, {});

    expect(target.state.BASE[BASE_ID.Ｃ絶頂余韻]).toBe(300);
    expect(target.state.BASE[BASE_ID.絶頂余韻]).toBe(300);
    expect(target.state.TCVAR[TCVAR_ID.絶頂余韻_BUFFER]).toBe(100);
  });

  it("adds ordinary SOURCE_CHECK time once per command frame", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    target.state.BASE[BASE_ID.Ｃ絶頂余韻] = 300;
    target.state.BASE[BASE_ID.絶頂余韻] = 300;
    const frame = beginKojoExecutionFrame(state, 0, 1, 60);

    applySourceCheck(state, 1, {});
    applySourceCheck(state, 1, {});

    expect(state.time.tickValue).toBe(5);
    expect(frame.elapsedMinutes).toBe(5);
    expect(target.state.BASE[BASE_ID.Ｃ絶頂余韻]).toBe(285);
  });

  it("uses the One_Minute_Man savedata rate for ordinary H SOURCE_CHECK", () => {
    const state = withTarget();
    state.dlcSavedata = { [SAVEDATA_KEY.OneMinuteMan]: 1 };
    const frame = beginKojoExecutionFrame(state, 0, 1, 60);

    applySourceCheck(state, 1, {});
    applySourceCheck(state, 1, {});

    expect(state.time.tickValue).toBe(1);
    expect(frame.elapsedMinutes).toBe(1);
  });

  it("does not add SOURCE_CHECK time while time is stopped", () => {
    const state = withTarget();
    state.flagStore[FLAG_ID.時間停止] = 1;
    state.dlcSavedata = { [SAVEDATA_KEY.OneMinuteMan]: 1 };
    beginKojoExecutionFrame(state, 0, 1, 60);

    applySourceCheck(state, 1, {});

    expect(state.time.tickValue).toBe(0);
  });

  it("derives ADD_TIRED from the command-frame stamina and will drop", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    beginKojoExecutionFrame(state, 0, 1, 60);
    target.state.BASE[BASE_ID.体力] = 990;
    target.state.BASE[BASE_ID.気力] = 990;

    applySourceCheck(state, 1, {});
    applySourceCheck(state, 1, {});

    expect(target.state.TCVAR[TCVAR_ID.疲労度]).toBe(20);
  });

  it("does not add training fatigue to a sleeping target", () => {
    const state = withTarget();
    const target = state.charas[1]!;
    beginKojoExecutionFrame(state, 0, 1, 60);
    target.state.BASE[BASE_ID.体力] = 990;
    target.state.CFLAG[CFLAG_ID.睡眠] = 1;

    applySourceCheck(state, 1, {});

    expect(target.state.TCVAR[TCVAR_ID.疲労度] ?? 0).toBe(0);
  });
});
