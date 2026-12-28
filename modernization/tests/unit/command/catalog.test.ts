/**
 * Phase 5A — `CommandCatalog` contract tests.
 *
 * Pins the four public methods (`register` / `get` / `has` / `list`)
 * plus the duplicate-registration guard. 5B `move.ts` is the first
 * real consumer; this file is its safety net.
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandHandler,
  type HandlerEntry,
} from "../../../runtime/command/index.js";
import type { GameState } from "../../../runtime/state/index.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

// ---------------------------------------------------------------------------
// Stub helpers
// ---------------------------------------------------------------------------

const stubHandler: CommandHandler = (ctx) => ({
  state: ctx.state as GameState,
  events: [],
  outcome: "ok",
});

function entry(commandNo: number, label: string): HandlerEntry {
  return {
    commandNo,
    handler: stubHandler,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("command/catalog — register / get / has", () => {
  it("register then get round-trips the entry", () => {
    const cat = new CommandCatalog();
    const e = entry(300, "会話");
    cat.register(e);
    expect(cat.get(300)).toBe(e);
  });

  it("has returns true after register, false before", () => {
    const cat = new CommandCatalog();
    expect(cat.has(300)).toBe(false);
    cat.register(entry(300, "会話"));
    expect(cat.has(300)).toBe(true);
  });

  it("get on missing commandNo returns undefined", () => {
    const cat = new CommandCatalog();
    expect(cat.get(999)).toBeUndefined();
  });
});

describe("command/catalog — list ordering", () => {
  it("list returns entries sorted ascending by commandNo", () => {
    const cat = new CommandCatalog();
    // Register out of numeric order — list() must still sort.
    cat.register(entry(700, "B"));
    cat.register(entry(300, "A"));
    cat.register(entry(500, "C"));
    const listed = cat.list();
    expect(listed.map((e) => e.commandNo)).toEqual([300, 500, 700]);
  });

  it("list on empty catalog returns []", () => {
    const cat = new CommandCatalog();
    expect(cat.list()).toEqual([]);
  });

  it("size reflects entry count", () => {
    const cat = new CommandCatalog();
    expect(cat.size).toBe(0);
    cat.register(entry(300, "A"));
    cat.register(entry(301, "B"));
    expect(cat.size).toBe(2);
  });
});

describe("command/catalog — duplicate registration", () => {
  it("throws on duplicate commandNo", () => {
    const cat = new CommandCatalog();
    cat.register(entry(300, "first"));
    expect(() => cat.register(entry(300, "second"))).toThrow(
      /duplicate commandNo: 300/,
    );
  });

  it("a thrown duplicate does not partially overwrite the original", () => {
    const cat = new CommandCatalog();
    const first = entry(300, "first");
    cat.register(first);
    try {
      cat.register(entry(300, "second"));
    } catch {
      // expected
    }
    // Original is preserved — failed registration does not clobber state.
    expect(cat.get(300)).toBe(first);
  });
});

describe("command/catalog — runtime sanity", () => {
  it("registered handlers can be invoked with a real GameState", () => {
    const cat = new CommandCatalog();
    let invokedWith: number | null = null;
    cat.register({
      commandNo: 300,
      handler: (ctx) => {
        invokedWith = ctx.commandNo;
        return { state: ctx.state as GameState, events: [], outcome: "ok" };
      },
    });
    const state = buildEmptyGameState();
    const entry = cat.get(300)!;
    const result = entry.handler({
      state,
      actor: 0,
      target: 0,
      commandNo: 300,
      rng: { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! },
    });
    expect(invokedWith).toBe(300);
    expect(result.outcome).toBe("ok");
    expect(result.state).toBe(state);
  });
});