/**
 * Phase 7 — COMF403 休憩. Rest/self-care family exemplar test.
 *
 * Pins the new `recoverPermil` primitive + MAXBASE engine extension via
 * 403's body (master recovery + conditional target recovery), plus the
 * primitive's cap and no-op-on-unset-MAXBASE contract directly.
 */
import { describe, it, expect } from "vitest";
import { comf403Def, comf403HandlerEntry } from "../../../../runtime/command/comf/defs/comf403.js";
import {
  BASE_ID,
  CFLAG_ID,
  TALENT_ID,
  recoverPermil,
} from "../../../../runtime/state/settlement.js";
import { ITEM_ID } from "../../../../runtime/state/items.js";
import { makeComfCtx } from "./_ctx.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import type { CommandContext } from "../../../../runtime/command/index.js";

const zeroRng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

describe("recoverPermil primitive", () => {
  it("restores trunc(MAXBASE * ‰ / 1000), capped at MAXBASE", () => {
    const slot = { charaNum: 1, location: "x", state: { ...emptyState(), MAXBASE: { [BASE_ID.体力]: 1000 }, BASE: { [BASE_ID.体力]: 400 } } };
    recoverPermil(slot, BASE_ID.体力, 200); // +200
    expect(slot.state.BASE[BASE_ID.体力]).toBe(600);
    recoverPermil(slot, BASE_ID.体力, 700); // +700 → 1300, capped 1000
    expect(slot.state.BASE[BASE_ID.体力]).toBe(1000);
  });

  it("no-ops when MAXBASE is unset (never zeroes current)", () => {
    const slot = { charaNum: 1, location: "x", state: { ...emptyState(), BASE: { [BASE_ID.体力]: 400 } } };
    recoverPermil(slot, BASE_ID.体力, 200);
    expect(slot.state.BASE[BASE_ID.体力]).toBe(400); // untouched
  });
});

describe("COMF403 休憩 — ComfDef (rest exemplar)", () => {
  it("params: master-centric, TIME 60, no SOURCE, no downbase", () => {
    expect(comf403Def.commandNo).toBe(403);
    expect(comf403Def.requiresTarget).toBe(false);
    expect(comf403Def.timeCost).toBe(60);
    expect(comf403Def.downbase).toBeUndefined();
    expect(comf403Def.buildSources(makeComfCtx({}))).toEqual({});
  });

  it.each([[1, 125], [2, 150], [3, 175], [4, 175]])("shares sofa tier %i with a resting partner", (tier, amount) => {
    const rest = (home: boolean, ai: boolean, minute: number, sun = false) => {
      const c = makeComfCtx({
        cflag: { [CFLAG_ID.好感度]: 40000, [CFLAG_ID.信頼度]: 400 },
        talent: { [TALENT_ID.日光浴]: Number(sun) }, tickValue: minute,
      });
      c.ctx.state.items = { [ITEM_ID.栎木沙发]: tier };
      c.ctx.state.homeLocation = home ? c.master.location : "elsewhere";
      c.ctx.state.aiPresentationActive = ai;
      for (const slot of [c.master, c.t]) slot.state.MAXBASE[BASE_ID.体力] = 1000;
      comf403Def.body!(c);
      return [c.master.state.BASE[BASE_ID.体力], c.t.state.BASE[BASE_ID.体力]];
    };
    expect(rest(true, false, 600)).toEqual([amount, amount]);
    expect(rest(false, false, 600)).toEqual([100, 100]);
    expect(rest(true, true, 600, true)).toEqual([100, 100]);
    expect(rest(true, false, 360, true)).toEqual([amount, amount]);
    expect(rest(true, false, 361, true)).toEqual([amount, 200]);
  });

  it("body recovers master 体力 +100‰ / 気力 +200‰ of MAXBASE", () => {
    const c = makeComfCtx({});
    c.master.state.MAXBASE = { [BASE_ID.体力]: 1000, [BASE_ID.気力]: 2000 };
    c.master.state.BASE = { [BASE_ID.体力]: 400, [BASE_ID.気力]: 500 };
    comf403Def.body?.(c);
    expect(c.master.state.BASE[BASE_ID.体力]).toBe(500); // 400 + 100
    expect(c.master.state.BASE[BASE_ID.気力]).toBe(900); // 500 + 400
  });

  it("body recovers a present helper only when 態度 (CFLAG:6) > 0", () => {
    // 態度 0 → no target recovery.
    const c0 = makeComfCtx({});
    c0.t.state.MAXBASE = { [BASE_ID.体力]: 1000 };
    c0.t.state.BASE = { [BASE_ID.体力]: 300 };
    comf403Def.body?.(c0);
    expect(c0.t.state.BASE[BASE_ID.体力]).toBe(300); // unchanged

    // Derived 態度 1 → target recovers too.
    const c1 = makeComfCtx({
      cflag: {
        [CFLAG_ID.好感度]: 40000,
        [CFLAG_ID.信頼度]: 400,
      },
    });
    c1.t.state.MAXBASE = { [BASE_ID.体力]: 1000 };
    c1.t.state.BASE = { [BASE_ID.体力]: 300 };
    comf403Def.body?.(c1);
    expect(c1.t.state.BASE[BASE_ID.体力]).toBe(400); // 300 + 100
  });

  it("does not recover a helper from stale persisted 態度 alone", () => {
    const c = makeComfCtx({ cflag: { [CFLAG_ID.態度]: 3 } });
    c.t.state.MAXBASE = { [BASE_ID.体力]: 1000 };
    c.t.state.BASE = { [BASE_ID.体力]: 300 };
    comf403Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(300);
  });
});

describe("COMF403 休憩 — handler (resting alone)", () => {
  it("allows resting in the Hakurei shrine onsen (P24)", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:温泉";
    state.master.state.BASE[BASE_ID.気力] = 100;
    const check = comf403HandlerEntry.execCheck?.({
      state, actor: 0, target: 0, commandNo: 403, rng: zeroRng, now: () => 0,
    });
    expect(check?.ok).toBe(true);
  });

  it("no target: master recovers + time advances, no crash, one NARRATION", () => {
    const state = buildEmptyGameState();
    state.time.tickValue = 0;
    state.master.state.MAXBASE = { [BASE_ID.体力]: 1000, [BASE_ID.気力]: 1000 };
    state.master.state.BASE = { [BASE_ID.体力]: 200, [BASE_ID.気力]: 200 };
    const ctx: CommandContext = {
      state, actor: 0, target: 0, commandNo: 403, rng: zeroRng, now: () => 0,
    };
    const result = comf403HandlerEntry.handler(ctx);

    expect(result.outcome).toBe("ok");
    expect(result.state.time.tickValue).toBe(60);
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(300); // +100
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(400); // +200
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.kind).toBe("NARRATION");
    expect(result.events[0]?.text).toContain("稍作休息");
    // Input not mutated.
    expect(state.master.state.BASE[BASE_ID.体力]).toBe(200);
  });
});

// Local copy of the empty state shape for the primitive test (avoids
// importing emptyCharaSlotState into multiple describe scopes).
function emptyState() {
  return {
    CFLAG: {}, TALENT: {}, ABL: {}, EXP: {}, PALAM: {},
    BASE: {}, MAXBASE: {}, TCVAR: {}, EQUIP: {}, CUP: {}, CDOWN: {},
  };
}
