/**
 * COMF419 水汲み — bespoke free-action handler. Pins:
 *   - execCheck: PLACE_WATER gate (手水舎 yes / 居間 no), 時間停止 block,
 *     诶嘿嘿==2 block.
 *   - body: clears 精液 CFLAG (288/289/290) on MASTER + TARGET, VAR_WATER
 *     by location (普通的水 default), TIME += 3.
 *   - time-stop TSP arm (TSP -= 9) — exercised via direct handler call
 *     (execCheck blocks it live in the non-DLC trial).
 */
import { describe, it, expect } from "vitest";
import { waterDrawingHandlerEntry } from "../../../../runtime/command/handlers/water-drawing.js";
import type { CommandContext } from "../../../../runtime/command/types.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID, FLAG_ID } from "../../../../runtime/state/settlement.js";

const STUB_RNG = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]): T => a[0]! };

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  target: number,
  rng = STUB_RNG,
): CommandContext {
  return { state, actor: 0, target, commandNo: 419, rng, now: () => 0 };
}

/** Master at 手水舎 (PLACE_WATER) at 08:00. */
function waterState(tick = 480): ReturnType<typeof buildEmptyGameState> {
  const s = buildEmptyGameState();
  s.master.location = "神社:手水舎";
  s.time.tickValue = tick;
  return s;
}

describe("command/handlers/water-drawing (COMF419)", () => {
  describe("execCheck — @COM_ABLE419 gates", () => {
    it("passes at a water spot (手水舎)", () => {
      expect(waterDrawingHandlerEntry.execCheck!(ctx(waterState(), 0)).ok).toBe(true);
    });

    it("passes at 人間之里:公用水井", () => {
      const s = waterState();
      s.master.location = "人間之里:公用水井";
      expect(waterDrawingHandlerEntry.execCheck!(ctx(s, 0)).ok).toBe(true);
    });

    it("blocks at a non-water room (居間)", () => {
      const s = waterState();
      s.master.location = "神社:居間";
      expect(waterDrawingHandlerEntry.execCheck!(ctx(s, 0)).ok).toBe(false);
    });

    it("blocks during time-stop (non-DLC trial)", () => {
      const s = waterState();
      s.flagStore[FLAG_ID.時間停止] = 1;
      expect(waterDrawingHandlerEntry.execCheck!(ctx(s, 0)).ok).toBe(false);
    });

    it("blocks while partner-led H (诶嘿嘿 == 2)", () => {
      const s = waterState();
      s.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
      expect(waterDrawingHandlerEntry.execCheck!(ctx(s, 0)).ok).toBe(false);
    });
  });

  describe("handler — body side-effects", () => {
    it("advances time by 3 and reports ok", () => {
      const s = waterState();
      const r = waterDrawingHandlerEntry.handler(ctx(s, 0));
      expect(r.outcome).toBe("ok");
      expect(r.state.time.tickValue).toBe(483); // 480 + 3
    });

    it("draws 普通的水 at 手水舎 (default arm)", () => {
      const s = waterState();
      const r = waterDrawingHandlerEntry.handler(ctx(s, 0));
      const narr = r.events.find((e) => e.kind === "NARRATION");
      expect(narr).toBeDefined();
      expect(narr!.text).toContain("普通的水");
    });

    it("clears MASTER 精液 CFLAG (288/289/290)", () => {
      const s = waterState();
      s.master.state.CFLAG[CFLAG_ID.口内精液] = 1;
      s.master.state.CFLAG[CFLAG_ID.脸上精液] = 1;
      s.master.state.CFLAG[CFLAG_ID.手上精液] = 1;
      const r = waterDrawingHandlerEntry.handler(ctx(s, 0));
      expect(r.state.master.state.CFLAG[CFLAG_ID.口内精液]).toBe(0);
      expect(r.state.master.state.CFLAG[CFLAG_ID.脸上精液]).toBe(0);
      expect(r.state.master.state.CFLAG[CFLAG_ID.手上精液]).toBe(0);
    });

    it("clears TARGET 精液 CFLAG when a target is present", () => {
      const s = waterState();
      s.charas[2] = {
        charaNum: 2,
        callName: "留琴",
        location: "神社:手水舎",
        homeLocation: "神社:土間",
        state: emptyCharaSlotState(),
      };
      s.charas[2].state.CFLAG[CFLAG_ID.口内精液] = 1;
      s.charas[2].state.CFLAG[CFLAG_ID.手上精液] = 1;
      const r = waterDrawingHandlerEntry.handler(ctx(s, 2));
      expect(r.state.charas[2]!.state.CFLAG[CFLAG_ID.口内精液]).toBe(0);
      expect(r.state.charas[2]!.state.CFLAG[CFLAG_ID.手上精液]).toBe(0);
    });

    it("does not mutate the input state (pure clone)", () => {
      const s = waterState();
      s.master.state.CFLAG[CFLAG_ID.手上精液] = 1;
      waterDrawingHandlerEntry.handler(ctx(s, 0));
      expect(s.master.state.CFLAG[CFLAG_ID.手上精液]).toBe(1); // unchanged
    });
  });

  describe("handler — time-stop TSP arm (direct call)", () => {
    it("costs 9 TSP instead of advancing time when time-stopped", () => {
      // execCheck blocks time-stop live; call the handler directly to
      // exercise the TSP arm (ERB 85-89, MAGIC_DLC_時間因子 posture).
      const s = waterState();
      s.flagStore[FLAG_ID.時間停止] = 1;
      s.master.state.BASE[BASE_ID.TSP] = 100;
      const r = waterDrawingHandlerEntry.handler(ctx(s, 0));
      expect(r.state.time.tickValue).toBe(480); // no TIME advance
      expect(r.state.master.state.BASE[BASE_ID.TSP]).toBe(91); // 100 - 9
    });
  });

  describe("VAR_WATER by location", () => {
    it("recognizes the simplified-Chinese shrine plaza alias as a special source", () => {
      const s = waterState();
      s.master.location = "神社:大广场";
      const r = waterDrawingHandlerEntry.handler(ctx(s, 0));
      expect(r.state.varWater).toBe("奇迹之水");
      expect(r.events.find((e) => e.kind === "NARRATION")!.text).not.toContain("普通的水");
    });

    it("does not claim an unimplemented forced return outside the shrine", () => {
      const s = waterState();
      s.master.location = "霧之湖:岸辺";
      const r = waterDrawingHandlerEntry.handler(ctx(s, 0));
      expect(r.events.find((e) => e.kind === "NARRATION")!.text).not.toContain("先回去了");
      expect(r.state.master.location).toBe("霧之湖:岸辺");
    });

    it("draws 雾之湖的水 at a 霧之湖 room (and persists it to state.varWater)", () => {
      const s = waterState();
      s.master.location = "霧之湖:岸辺";
      const r = waterDrawingHandlerEntry.handler(ctx(s, 0));
      expect(r.events.find((e) => e.kind === "NARRATION")!.text).toContain("雾之湖的水");
      // FARM-BREW B4: 419 now persists the drawn water for 418/450 to consume.
      expect(r.state.varWater).toBe("雾之湖的水");
      expect(s.varWater).toBeUndefined(); // input not mutated
    });

    it("draws 地狱温泉的水 at 旧地獄温泉", () => {
      const s = waterState();
      s.master.location = "旧地獄温泉:脱衣所";
      const r = waterDrawingHandlerEntry.handler(ctx(s, 0));
      expect(r.events.find((e) => e.kind === "NARRATION")!.text).toContain("地狱温泉的水");
    });
  });
});
