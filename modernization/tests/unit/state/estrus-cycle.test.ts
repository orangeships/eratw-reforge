/**
 * 生理周期判別 + 推进 + H 身体状态 accessor。
 * 判別期望手算自 `CYCLE.ERB:34-59 @ESTRUS_CATEGORY`，推进自 `BEFORETRAIN.ERB:135-157`。
 */

import { describe, it, expect } from "vitest";
import { estrusCategory } from "../../../runtime/state/estrus-cycle.js";
import { getHBodyStats } from "../../../runtime/state/h-body-stats.js";
import { MORNING_PHASES } from "../../../runtime/world/day-cycle.js";
import {
  emptyCharaSlotState,
  type GameState,
  type CharaSlot,
} from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import {
  BASE_ID,
  CFLAG_ID,
  EX_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../runtime/state/settlement.js";
import type { Rng } from "../../../runtime/command/rng.js";

function makeChara(charaNum: number, name = `角色${charaNum}`): CharaSlot {
  return {
    charaNum,
    callName: name,
    location: "人間之里:長屋前",
    homeLocation: "人間之里:長屋前",
    state: emptyCharaSlotState(),
  };
}

function makeState(npcs: CharaSlot[]): GameState {
  const charas: Record<number, CharaSlot> = {};
  for (const c of npcs) charas[c.charaNum] = c;
  return {
    time: { tickValue: 1440 + 480, dayIndex: 1, hourOfDay: 8, date: 2, season: 1 },
    master: {
      charaNum: 0,
      callName: "主人公",
      location: "神社:居間",
      homeLocation: "神社:居間",
      state: emptyCharaSlotState(),
    },
    charas,
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

const NOW = () => 1_700_000_000_000;

/** Scripted rng — pops values per int() call. */
function scriptedRng(values: number[]): Rng {
  const queue = [...values];
  return {
    int: (max: number) => {
      const v = queue.shift() ?? 0;
      return v % max;
    },
    pick: <T,>(arr: readonly T[]): T => arr[0]!,
    shuffle: <T,>(arr: readonly T[]): T[] => [...arr],
  } as unknown as Rng;
}

const estrusPhase = MORNING_PHASES.find((p) => p.id === "estrus-cycle")!;

describe("estrusCategory (CYCLE.ERB:34-59)", () => {
  it("1-2 安全日 / 6 危险日前日 / 7 危险日 / 8 排卵 / else 非危险日", () => {
    expect(estrusCategory(1)).toBe("安全日");
    expect(estrusCategory(2)).toBe("安全日");
    expect(estrusCategory(6)).toBe("危险日前日");
    expect(estrusCategory(7)).toBe("危险日");
    expect(estrusCategory(8)).toBe("排卵");
    expect(estrusCategory(3)).toBe("非危险日");
    expect(estrusCategory(4)).toBe("非危险日");
    expect(estrusCategory(5)).toBe("非危险日");
    expect(estrusCategory(9)).toBe("非危险日");
    expect(estrusCategory(10)).toBe("非危险日");
  });

  it("0 → 判为 10（CHECK_DAY 0→10）→ 非危险日", () => {
    expect(estrusCategory(0)).toBe("非危险日");
  });

  it("addDay 偏移（参照翌日/前日）", () => {
    // 今天 7（危险日），+1 天 → 8 排卵
    expect(estrusCategory(7, 1)).toBe("排卵");
    // 今天 1（安全日），-1 天 → 10 → 非危险日（CYCLE.ERB:39-40 负日取模）
    expect(estrusCategory(1, -1)).toBe("非危险日");
  });
});

describe("estrus-cycle MORNING_PHASE (BEFORETRAIN.ERB:135-157)", () => {
  it("每天 +1，10 日周期回绕", () => {
    const state = makeState([makeChara(1)]);
    const st = state.charas[1]!.state;
    st.TALENT[TALENT_ID.性別] = 1; // 有女性器官
    st.CFLAG[CFLAG_ID.生理周期] = 9;
    // 9 → 10
    estrusPhase.run(state, { now: NOW });
    expect(st.CFLAG[CFLAG_ID.生理周期]).toBe(10);
    // 10 → 11 → %10 = 1
    estrusPhase.run(state, { now: NOW });
    expect(st.CFLAG[CFLAG_ID.生理周期]).toBe(1);
  });

  it("周期未设定（0）→ 首设 RAND:10 再 +1", () => {
    const state = makeState([makeChara(1)]);
    state.charas[1]!.state.TALENT[TALENT_ID.性別] = 1;
    // rng 先吐 3 → 首设 3，再 +1 → 4
    estrusPhase.run(state, { now: NOW, rng: scriptedRng([3]) });
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.生理周期]).toBe(4);
  });

  it("无 rng 时确定性兜底：首设 1 → +1 → 2", () => {
    const state = makeState([makeChara(1)]);
    state.charas[1]!.state.TALENT[TALENT_ID.性別] = 1;
    estrusPhase.run(state, { now: NOW });
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.生理周期]).toBe(2);
  });

  it("无女性器官（性別 bit0=0）→ 周期清零不推进", () => {
    const state = makeState([makeChara(1)]);
    const st = state.charas[1]!.state;
    st.CFLAG[CFLAG_ID.生理周期] = 5;
    estrusPhase.run(state, { now: NOW });
    expect(st.CFLAG[CFLAG_ID.生理周期]).toBe(0);
  });

  it("幼女未初潮 → 周期清零不推进", () => {
    const state = makeState([makeChara(1)]);
    const st = state.charas[1]!.state;
    st.TALENT[TALENT_ID.性別] = 1; // 有女性器官
    st.TALENT[TALENT_ID.幼稚] = 1;
    st.CFLAG[CFLAG_ID.生理周期] = 5;
    estrusPhase.run(state, { now: NOW });
    expect(st.CFLAG[CFLAG_ID.生理周期]).toBe(0);
  });
});

describe("getHBodyStats (H 阶段 accessor)", () => {
  it("体内精液量/充填率/生理状态字段", () => {
    const st = emptyCharaSlotState();
    st.EX[EX_ID.精液残量] = 500;
    st.EX[EX_ID.アナル精液残量] = 120;
    st.EX[EX_ID.子宮内精液] = 80;
    st.TALENT[TALENT_ID.性別] = 1; // 有女性器官（无阴茎 → hasPenis=false）
    st.CFLAG[CFLAG_ID.生理周期] = 7; // 危险日
    st.CFLAG[CFLAG_ID.溜まってる度] = 800;
    st.BASE[BASE_ID.絶頂余韻] = 300;
    const info = getHBodyStats(st);
    expect(info.vaginalSemen).toBe(500);
    expect(info.analSemen).toBe(120);
    expect(info.uterineSemen).toBe(80);
    expect(info.frustration).toBe(800);
    expect(info.afterglow).toBe(300);
    expect(info.estrusLabel).toBe("危险日");
    expect(info.inHeat).toBe(false);
    expect(info.hasPenis).toBe(false);
    // 体型=0 → 容量 1200：fill = trunc(3*100*500/(2*1200+500)) = trunc(150000/2900) = 51
    expect(info.fillV).toBe(51);
  });

  it("勃起标签 + 射精槽 + hasPenis + 发情", () => {
    const st = emptyCharaSlotState();
    st.TALENT[TALENT_ID.性別] = 3; // bit0(女器)+bit2(阴茎)
    st.BASE[BASE_ID.勃起] = 1200;
    st.BASE[BASE_ID.射精] = 800;
    st.MAXBASE![BASE_ID.射精] = 1000;
    st.TCVAR[TCVAR_ID.発情] = 1;
    const info = getHBodyStats(st);
    expect(info.erectionLabel).toBe("梆硬"); // ≥1000
    expect(info.hasPenis).toBe(true);
    expect(info.ejaculate).toBe(800);
    expect(info.ejaculateMax).toBe(1000);
    expect(info.inHeat).toBe(true);
    expect(info.estrusLabel).toBe("发情中");
  });

  it("勃起==MAXBASE → Erection!!", () => {
    const st = emptyCharaSlotState();
    st.BASE[BASE_ID.勃起] = 500;
    st.MAXBASE![BASE_ID.勃起] = 500;
    expect(getHBodyStats(st).erectionLabel).toBe("Erection!!");
  });
});
