/**
 * CLOTHES Phase 1 (P1-d) — ComfDef.datui auto-undress hook tests.
 *
 * Pins that the factory correctly strips the target's clothing after
 * the `body` hook when a ComfDef declares `datui`. Uses a minimal
 * synthetic ComfDef so nothing depends on real command coefficients.
 */

import { describe, it, expect } from "vitest";
import { makeComfHandler } from "../../../../runtime/command/comf/make-comf-handler.js";
import type { ComfDef } from "../../../../runtime/command/comf/comf-def.js";
import type { CommandContext } from "../../../../runtime/command/types.js";
import {
  EQUIP_SLOT,
  TEQUIP_ID,
} from "../../../../runtime/state/settlement.js";
import { charaStatsToSlotState } from "../../../../runtime/state/load-chara.js";
import { setEquip, recomputeExposure } from "../../../../runtime/state/clothing-write.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function mkDef(datui?: ComfDef["datui"]): ComfDef {
  return {
    commandNo: 7777,
    label: "datui-test",
    timeCost: 0,
    buildSources: () => ({}),
    narration: () => "test",
    datui,
  };
}

function ctx(state: ReturnType<typeof buildEmptyGameState>): CommandContext {
  return { state, actor: 0, target: 1, commandNo: 7777, rng, now: () => 0 };
}

/** Build a state with a clothed target (霊夢) at the same location. */
function stateWithClothedTarget() {
  const s = buildEmptyGameState();
  s.master.location = "神社:居間";
  // Seed target from real chara data
  const t = charaStatsToSlotState({
    id: 1, name: "霊夢", callName: "霊夢",
    BASE: {}, ABL: {}, TALENT: {}, CFLAG: {}, EXP: {},
  });
  s.charas[1] = { charaNum: 1, callName: "霊夢", location: "神社:居間", state: t };
  return s;
}

describe("ComfDef datui hook", () => {
  it("datui: 'bottom' strips target's lower body EQUIP", () => {
    const state = stateWithClothedTarget();
    const preSkirt = state.charas[1]!.state.EQUIP[EQUIP_SLOT.裙子];
    expect(preSkirt).toBeGreaterThan(0); // 霊夢 wears 红白绯袴

    const entry = makeComfHandler(mkDef("bottom"));
    const result = entry.handler(ctx(state));
    expect(result.outcome).toBe("ok");

    const t = result.state.charas[1]!.state;
    // Bottom slots zeroed
    expect(t.EQUIP[EQUIP_SLOT.裙子] ?? 0).toBe(0);
    expect(t.EQUIP[EQUIP_SLOT.下半身内衣１] ?? 0).toBe(0);
    // Top slots preserved
    expect(t.EQUIP[EQUIP_SLOT.上身衣服１]).toBeGreaterThan(0);
  });

  it("datui: 'top' strips target's upper body EQUIP + sets TEQUIP:5", () => {
    const state = stateWithClothedTarget();
    const preUpper = state.charas[1]!.state.EQUIP[EQUIP_SLOT.上身衣服１];
    expect(preUpper).toBeGreaterThan(0);

    const entry = makeComfHandler(mkDef("top"));
    const result = entry.handler(ctx(state));
    expect(result.outcome).toBe("ok");

    const t = result.state.charas[1]!.state;
    // Top slots zeroed
    expect(t.EQUIP[EQUIP_SLOT.上身衣服１] ?? 0).toBe(0);
    expect(t.EQUIP[EQUIP_SLOT.上半身内衣１] ?? 0).toBe(0);
    // TEQUIP:5 set (target-side marker)
    expect(t.TEQUIP[TEQUIP_ID.上衣脱衣完毕]).toBe(1);
    // Bottom slots preserved
    expect(t.EQUIP[EQUIP_SLOT.裙子]).toBeGreaterThan(0);
  });

  it("datui: 'both' strips top AND bottom", () => {
    const state = stateWithClothedTarget();

    const entry = makeComfHandler(mkDef("both"));
    const result = entry.handler(ctx(state));
    expect(result.outcome).toBe("ok");

    const t = result.state.charas[1]!.state;
    expect(t.EQUIP[EQUIP_SLOT.上身衣服１] ?? 0).toBe(0);
    expect(t.EQUIP[EQUIP_SLOT.裙子] ?? 0).toBe(0);
    expect(t.TEQUIP[TEQUIP_ID.上衣脱衣完毕]).toBe(1);
  });

  it("datui: undefined leaves clothes unchanged (backward compat)", () => {
    const state = stateWithClothedTarget();
    const preUpper = state.charas[1]!.state.EQUIP[EQUIP_SLOT.上身衣服１];

    const entry = makeComfHandler(mkDef(undefined));
    const result = entry.handler(ctx(state));
    expect(result.outcome).toBe("ok");

    // Clothes unchanged
    expect(result.state.charas[1]!.state.EQUIP[EQUIP_SLOT.上身衣服１]).toBe(preUpper);
  });

  it("datui with no target (target=0) does not crash", () => {
    const state = stateWithClothedTarget();
    // Command has no target present
    const noTargetCtx: CommandContext = {
      state, actor: 0, target: 0, commandNo: 7777, rng, now: () => 0,
    };
    const entry = makeComfHandler(mkDef("both"));
    // Factory's built-in "requires target" guard returns blocked
    const result = entry.handler(noTargetCtx);
    expect(result.outcome).toBe("blocked");
  });

  it("datui after body: body writes are still on the correct chara", () => {
    // Use a ComfDef that both sets a TCVAR in body AND strips.
    const def: ComfDef = {
      commandNo: 7778,
      label: "datui-body-test",
      timeCost: 0,
      buildSources: () => ({}),
      narration: () => "test",
      datui: "bottom",
      body: (c) => {
        // Write a marker on the target BEFORE strip
        c.t.state.CFLAG[999] = 42;
      },
    };
    const state = stateWithClothedTarget();
    const entry = makeComfHandler(def);
    const result = entry.handler({
      state, actor: 0, target: 1, commandNo: 7778, rng, now: () => 0,
    });
    expect(result.outcome).toBe("ok");

    const t = result.state.charas[1]!.state;
    // Body marker preserved
    expect(t.CFLAG[999]).toBe(42);
    // Bottom stripped (datui ran after body)
    expect(t.EQUIP[EQUIP_SLOT.裙子] ?? 0).toBe(0);
  });
});
