/**
 * Phase 7 (Wave 0) — sentinel / dummy COMF handlers (201 / 999 / 270).
 *
 * These are engine sentinels, not gameplay commands. Pins the faithful
 * trivial behavior lifted verbatim from each `@COM<NNN>` body:
 *   - 201 `RETURN 0`  → blocked, no state change.
 *   - 999 `RETURN 1`  → noop, no state change.
 *   - 270 `JUMP KOJO_MESSAGE_SEND("COM", 2, TARGET, 0)` → kojo dispatch
 *     shell; with no router attached, emits a fallback narration and
 *     changes no state. With a stub router, emits the router's lines.
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import {
  comf201HandlerEntry,
  comf270HandlerEntry,
  comf999HandlerEntry,
  comf650HandlerEntry,
} from "../../../../runtime/command/handlers/sentinels.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { TFLAG_ID, getTflag, setTflag } from "../../../../runtime/state/tflag.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { CFLAG_ID, FLAG_ID, PALAM_ID } from "../../../../runtime/state/settlement.js";
import type { GameState } from "../../../../runtime/state/index.js";
import { enterHMode } from "../../../../runtime/command/h-mode.js";
import { TCVAR_ID, TEQUIP_ID } from "../../../../runtime/state/settlement.js";

function ctx(state: GameState, commandNo: number, target = 0): CommandContext {
  return {
    state,
    actor: 0,
    target,
    commandNo,
    rng: { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! },
    now: () => 0,
  };
}

describe("command/handlers/sentinels (201 / 999 / 270)", () => {
  it("registerDailyHandlers registers all four", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(201)).toBe(true);
    expect(cat.has(999)).toBe(true);
    expect(cat.has(270)).toBe(true);
    expect(cat.has(650)).toBe(true);
  });

  // -- COMF201 (RETURN 0 → blocked, no effect) --

  it("COMF201 returns blocked with no state change", () => {
    const state = buildEmptyGameState();
    const before = JSON.stringify(state);
    const res = comf201HandlerEntry.handler(ctx(state, 201));
    expect(res.outcome).toBe("blocked");
    expect(res.failReason).toBeDefined();
    // No state mutation.
    expect(JSON.stringify(res.state)).toBe(before);
    // Emits a narration noting the disabled command.
    expect(res.events.some((e) => e.kind === "NARRATION")).toBe(true);
  });

  // -- COMF999 (RETURN 1 → noop when NOT time-stopped; release when stopped) --

  it("COMF999 returns noop with no state change when time is NOT stopped", () => {
    const state = buildEmptyGameState();
    const before = JSON.stringify(state);
    const res = comf999HandlerEntry.handler(ctx(state, 999));
    expect(res.outcome).toBe("noop");
    expect(JSON.stringify(res.state)).toBe(before);
    expect(res.events.some((e) => e.kind === "NARRATION")).toBe(true);
  });

  // -- COMF999 as time-stop RELEASE (P-16) --

  it("COMF999 releases time-stop when active (FLAG:時間停止→0, 運搬→0, 時間停止行動→0)", () => {
    const state = buildEmptyGameState();
    state.flagStore[FLAG_ID.時間停止] = 1;
    setTflag(state, TFLAG_ID.運搬, 1);
    const npc = emptyCharaSlotState();
    npc.CFLAG[CFLAG_ID.時間停止行動] = 1;
    state.charas[1] = { charaNum: 1, location: "", state: npc };
    const res = comf999HandlerEntry.handler(ctx(state, 999));
    expect(res.outcome).toBe("ok");
    expect(res.state.flagStore[FLAG_ID.時間停止]).toBe(0);
    expect(getTflag(res.state, TFLAG_ID.運搬)).toBe(0);
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.時間停止行動]).toBe(0);
    expect(res.events.some((e) => e.kind === "NARRATION")).toBe(true);
    // release does NOT advance the clock
    expect(res.state.time.tickValue).toBe(state.time.tickValue);
  });

  it("COMF999 stays dummy (does NOT release) during 诶嘿嘿 even when stopped", () => {
    const state = buildEmptyGameState();
    state.flagStore[FLAG_ID.時間停止] = 1;
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    const res = comf999HandlerEntry.handler(ctx(state, 999));
    expect(res.outcome).toBe("noop");
    expect(res.state.flagStore[FLAG_ID.時間停止]).toBe(1); // still stopped
  });

  it("COMF999 reports the upstream panty discovery reaction on release", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:自室";
    state.flagStore[FLAG_ID.時間停止] = 1;
    const npc = emptyCharaSlotState();
    npc.CFLAG[CFLAG_ID.没穿内裤] = 1;
    state.charas[1] = { charaNum: 1, callName: "灵梦", location: "神社:自室", state: npc };
    const res = comf999HandlerEntry.handler(ctx(state, 999));
    expect(res.outcome).toBe("ok");
    const reaction = res.events.find((event) =>
      event.kind === "NARRATION" && event.text.includes("灵梦") && event.text.includes("内裤被脱掉"),
    );
    expect(reaction).toBeDefined();
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.没穿内裤]).toBe(3);
  });

  it("COMF999 closes an active H interaction and clears insertion links", () => {
    const state = buildEmptyGameState();
    state.master.location = "test-room";
    state.charas[1] = {
      charaNum: 1,
      location: "test-room",
      state: emptyCharaSlotState(),
    };
    enterHMode(state, 1);
    state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 0;
    state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 1;
    state.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理] = 0;

    const res = comf999HandlerEntry.handler(ctx(state, 999, 1));

    expect(res.outcome).toBe("ok");
    expect(res.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    expect(res.state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBeUndefined();
    expect(res.state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBeUndefined();
    expect(res.state.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理]).toBe(-1);
    expect(res.events.some((event) => event.kind === "NARRATION" && event.text.includes("结束"))).toBe(true);
  });

  it("COMF999 interleaves the exact EVENT15 after-affair arms before cleanup", () => {
    const state = buildEmptyGameState();
    state.master.location = "test-room";
    state.charas[1] = { charaNum: 1, callName: "灵梦", location: "test-room", state: emptyCharaSlotState() };
    enterHMode(state, 1);
    state.charas[1]!.state.PALAM[PALAM_ID.潤滑] = 100;
    const calls: number[][] = [];
    const router = {
      resolveEventKojoDetailed: (_chara: number, _arm: number, _state: GameState, _rng: unknown, args: number[] = []) => {
        calls.push(args);
        return {
          status: "resolved" as const,
          lines: [{ text: `EVENT15 ${args.join(",")}`, form: "PRINTFORMW" as const, line: 1 }],
          effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
        };
      },
    };
    const res = comf999HandlerEntry.handler({ ...ctx(state, 999, 1), dialogueRouter: router as never });
    expect(calls).toEqual([[3, 2], [3, 3], [3, 4], [2, 0]]);
    const text = res.events.map((event) => event.kind === "DIALOGUE_LINE" || event.kind === "NARRATION" ? event.text : "");
    expect(text.indexOf("EVENT15 3,2")).toBeLessThan(text.indexOf("EVENT15 3,3"));
    expect(text.indexOf("EVENT15 3,3")).toBeLessThan(text.indexOf("EVENT15 3,4"));
    expect(text.indexOf("EVENT15 3,4")).toBeLessThan(text.indexOf("EVENT15 2,0"));
    expect(res.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
  });

  it("COMF999 routes EVENT 17 arm 3 only when the authored path resolves", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社:自室";
    state.flagStore[FLAG_ID.時間停止] = 1;
    const npc = emptyCharaSlotState();
    npc.CFLAG[CFLAG_ID.没穿内裤] = 1;
    state.charas[1] = { charaNum: 1, callName: "灵梦", location: "神社:自室", state: npc };
    const calls: number[][] = [];
    const router = {
      resolveEventKojoDetailed: (_chara: number, _arm: number, _s: GameState, _rng: unknown, args?: number[]) => {
        calls.push(args ?? []);
        return {
          status: "resolved" as const,
          lines: [{ text: "发现了。", form: "PRINTFORMW" as const }],
          effects: [],
          unsupportedPredicates: [],
          unsupportedEffects: [],
          diagnostics: [],
        };
      },
    };
    const res = comf999HandlerEntry.handler({ ...ctx(state, 999), dialogueRouter: router as never });
    expect(calls).toEqual([[3, 0]]);
    expect(res.events.some((event) => event.kind === "DIALOGUE_LINE" && event.text === "发现了。")).toBe(true);
  });

  // -- COMF270 (JUMP KOJO_MESSAGE_SEND → kojo dispatch shell) --

  it("COMF270 without a router emits a fallback narration, no state change", () => {
    const state = buildEmptyGameState();
    const before = JSON.stringify(state);
    const res = comf270HandlerEntry.handler(ctx(state, 270, 1));
    expect(res.outcome).toBe("ok");
    expect(JSON.stringify(res.state)).toBe(before);
    expect(res.events.some((e) => e.kind === "NARRATION")).toBe(true);
  });

  it("COMF270 with a stub router emits the router's dialogue lines", () => {
    const state = buildEmptyGameState();
    const stubRouter = {
      collect: () => [{ text: "「……」", form: "PRINTFORMW" as const, line: 1 }],
    };
    const res = comf270HandlerEntry.handler({
      ...ctx(state, 270, 1),
      dialogueRouter: stubRouter as never,
    });
    expect(res.outcome).toBe("ok");
    const line = res.events.find((e) => e.kind === "DIALOGUE_LINE");
    expect(line).toBeDefined();
    expect((line as { text: string }).text).toBe("「……」");
  });

  // -- COMF650 (git joke, RETURN -1 → noop) --

  it("COMF650 returns noop with the joke narration, no state change", () => {
    const state = buildEmptyGameState();
    const before = JSON.stringify(state);
    const res = comf650HandlerEntry.handler(ctx(state, 650));
    expect(res.outcome).toBe("noop");
    expect(JSON.stringify(res.state)).toBe(before);
    expect(res.events.some((e) => e.kind === "NARRATION")).toBe(true);
  });
});
