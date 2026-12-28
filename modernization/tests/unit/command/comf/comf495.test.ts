/**
 * Phase 7.5 — COMF495 空を眺める. Trivial free-glance test.
 *
 * Pins the whole command: TIME += 1 + TFLAG:102 (COMABLE管理) = 0.
 * ERB: `ERB/コマンド関連/COMF/日常系/COMF495 空を眺める.ERB`.
 */
import { describe, it, expect } from "vitest";
import { comf495Def, comf495HandlerEntry } from "../../../../runtime/command/comf/defs/comf495.js";
import { makeComfCtx } from "./_ctx.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import type { CommandContext } from "../../../../runtime/command/index.js";
import { TFLAG_ID, getTflag, setTflag } from "../../../../runtime/state/tflag.js";

const zeroRng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

describe("COMF495 空を眺める — ComfDef params", () => {
  it("master-centric, TIME 1, no SOURCE, no downbase", () => {
    expect(comf495Def.commandNo).toBe(495);
    expect(comf495Def.requiresTarget).toBe(false);
    expect(comf495Def.timeCost).toBe(1);
    expect(comf495Def.downbase).toBeUndefined();
    expect(comf495Def.buildSources(makeComfCtx({}))).toEqual({});
  });
});

describe("COMF495 空を眺める — body (clears COMABLE管理)", () => {
  it("clears TFLAG:102 (COMABLE管理) to 0 regardless of prior value", () => {
    const c = makeComfCtx({});
    setTflag(c.next, TFLAG_ID.COMABLE管理, 7);
    comf495Def.body?.(c);
    expect(getTflag(c.next, TFLAG_ID.COMABLE管理)).toBe(0);
  });
});

describe("COMF495 空を眺める — handler (glancing)", () => {
  it("advances TIME by 1 and clears COMABLE管理, one NARRATION", () => {
    const state = buildEmptyGameState();
    state.time.tickValue = 100;
    setTflag(state, TFLAG_ID.COMABLE管理, 7);
    const ctx: CommandContext = {
      state, actor: 0, target: 0, commandNo: 495, rng: zeroRng, now: () => 0,
    };
    const result = comf495HandlerEntry.handler(ctx);

    expect(result.outcome).toBe("ok");
    expect(result.state.time.tickValue).toBe(101); // 100 + 1
    expect(getTflag(result.state, TFLAG_ID.COMABLE管理)).toBe(0);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.kind).toBe("NARRATION");
    // Input not mutated.
    expect(state.time.tickValue).toBe(100);
    expect(getTflag(state, TFLAG_ID.COMABLE管理)).toBe(7);
  });
});

describe("COMF495 空を眺める — weather-aware feedback", () => {
  it("reads the simulated weather instead of showing stars through rain", () => {
    const c = makeComfCtx({ hourOfDay: 23 });
    c.ctx.state.weather = {
      gensokyoWeatherSystem: [4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
      gensokyoWindVeSystem: new Array(10).fill(0),
      gensokyoRainbowSystem: new Array(10).fill(0),
    };
    expect(comf495Def.narration(c, 0)).toContain("雨淅淅沥沥地下着");
    expect(comf495Def.narration(c, 0)).not.toContain("星星");
  });

  it("also describes clear daytime weather", () => {
    const c = makeComfCtx({ hourOfDay: 12 });
    c.ctx.state.weather = {
      gensokyoWeatherSystem: new Array(10).fill(1),
      gensokyoWindVeSystem: new Array(10).fill(0),
      gensokyoRainbowSystem: new Array(10).fill(0),
    };
    expect(comf495Def.narration(c, 0)).toContain("晴空万里");
  });
});
