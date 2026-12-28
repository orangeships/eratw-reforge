import { describe, it, expect } from "vitest";
import type { DialogueRouter, KojoLine } from "../../../runtime/kojo/types.js";
import type { GameState } from "../../../runtime/state/game-state.js";
import { cloneGameState, emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import {
  runCharaDiaryAfterTrain,
  runCharaDiaryBeforeCheck,
  setDiaryMaxPage,
} from "../../../runtime/world/chara-diary.js";
import {
  readDiaryFlag,
  readMaxDiaryPage,
  findFirstUnreadAutoPage,
} from "../../../runtime/state/diary.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

const rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };

function seedChara(
  s: GameState,
  charaNum: number,
  callName: string,
): void {
  s.charas[charaNum] = {
    charaNum,
    callName,
    location: "神社:居間",
    state: emptyCharaSlotState(),
  };
}

function narration(r: { events: ReadonlyArray<{ kind: string; text: string }> }): string {
  return r.events
    .filter((e) => e.kind === "NARRATION")
    .map((e) => e.text)
    .join("\n");
}

/** Stub router: every chara has diary; HAPPEN always fires; TEXT returns
 *  a fixed line keyed by page. Tests below assert the state-machine
 *  transitions independent of any specific author body. */
function stubRouter(
  textByPage: Record<number, string> = { 1: "今天是个安静的日子。", 2: "她遇到了他。" },
): DialogueRouter {
  return {
    hasDiaryKojo: () => true,
    resolveDiaryHappen: (_c, _p) => ({ fired: true, resultSlot1: 2 as const, resultSlot2: 0 as const }),
    resolveDiaryKojo: (_c, page) => {
      const text = textByPage[page];
      if (!text) return [];
      return [{ kind: "PRINTFORMW", form: "PRINTFORMW", text, line: 0 } as KojoLine];
    },
  };
}

describe("world/chara-diary (CHARA_DIARY_AFTERTRAIN)", () => {
  // ── runCharaDiaryBeforeCheck: HAPPEN 推进 DIARY ──

  it("BEFORE_CHECK queues auto-fire pages without reserving PAGESET early", () => {
    const s = buildEmptyGameState();
    seedChara(s, 1, "灵梦");
    let next = setDiaryMaxPage(s, 1, 3);
    const result = runCharaDiaryBeforeCheck(next, stubRouter(), rng, [1]);
    next = result;
    // Pages 1, 2, 3 all fired → DIARY flags == 2
    expect(readDiaryFlag(next, 1, 1)).toBe(2);
    expect(readDiaryFlag(next, 1, 2)).toBe(2);
    expect(readDiaryFlag(next, 1, 3)).toBe(2);
    expect(next.diaryPageSet?.[1]).toBeUndefined();
  });

  it("BEFORE_CHECK reserves PAGESET immediately for player-only pages", () => {
    const s = buildEmptyGameState();
    seedChara(s, 1, "灵梦");
    let next = setDiaryMaxPage(s, 1, 1);
    const router: DialogueRouter = {
      hasDiaryKojo: () => true,
      resolveDiaryHappen: () => ({
        fired: true,
        resultSlot1: 3,
        resultSlot2: 0,
      }),
      resolveDiaryKojo: () => [],
    };
    next = runCharaDiaryBeforeCheck(next, router, rng, [1]);
    expect(readDiaryFlag(next, 1, 1)).toBe(3);
    expect(next.diaryPageSet?.[1]?.[1]).toBe(1);
  });

  it("does not overwrite an existing page unless RESULT:2 enables repeat", () => {
    const s = buildEmptyGameState();
    seedChara(s, 1, "灵梦");
    let next = setDiaryMaxPage(s, 1, 1);
    next.diaryFlags = { 1: { 1: 1 } };
    next = runCharaDiaryBeforeCheck(next, stubRouter(), rng, [1]);
    expect(readDiaryFlag(next, 1, 1)).toBe(1);

    const repeating: DialogueRouter = {
      ...stubRouter(),
      resolveDiaryHappen: () => ({
        fired: true,
        resultSlot1: 2,
        resultSlot2: 1,
      }),
    };
    next = runCharaDiaryBeforeCheck(next, repeating, rng, [1]);
    expect(readDiaryFlag(next, 1, 1)).toBe(2);
  });

  it("commits supported HAPPEN effects before updating the diary flag", () => {
    const s = buildEmptyGameState();
    seedChara(s, 1, "灵梦");
    let next = setDiaryMaxPage(s, 1, 1);
    const router: DialogueRouter = {
      ...stubRouter(),
      resolveDiaryHappen: () => ({
        fired: true,
        resultSlot1: 3,
        resultSlot2: 0,
        effects: [{
          kind: "set",
          target: { ns: "CFLAG", scope: 1, id: 1054 },
          value: 7,
          line: 1,
        }],
      }),
    };
    next = runCharaDiaryBeforeCheck(next, router, rng, [1]);
    expect(next.charas[1]!.state.CFLAG[1054]).toBe(7);
    expect(readDiaryFlag(next, 1, 1)).toBe(3);
  });

  it("BEFORE_CHECK skips charas with no DIARY kojo (hasDiaryKojo false)", () => {
    const s = buildEmptyGameState();
    seedChara(s, 1, "灵梦");
    let next = setDiaryMaxPage(s, 1, 3);
    const router: DialogueRouter = {
      hasDiaryKojo: () => false,
      resolveDiaryHappen: () => ({ fired: false, resultSlot1: 0 as const, resultSlot2: 0 as const }),
      resolveDiaryKojo: () => [],
    };
    next = runCharaDiaryBeforeCheck(next, router, rng, [1]);
    expect(readDiaryFlag(next, 1, 1)).toBe(0);
    expect(next.diaryPageSet?.[1]).toBeUndefined();
  });

  // ── runCharaDiaryAfterTrain: TEXT 渲染 + 状态复位 ──

  it("AFTERTRAIN renders the FIRST auto-fire page and marks it read", () => {
    const s = buildEmptyGameState();
    seedChara(s, 1, "灵梦");
    let next = setDiaryMaxPage(s, 1, 3);
    next = runCharaDiaryBeforeCheck(next, stubRouter(), rng, [1]);
    const { state: after, events } = runCharaDiaryAfterTrain(next, stubRouter(), rng, [1], () => 0);
    const text = narration({ events });
    // Header + page 1 TEXT + divider
    expect(text).toContain("▼灵梦的日记");
    expect(text).toContain("PAGE.1");
    expect(text).toContain("今天是个安静的日子。");
    // Page 1 marked read (1); pages 2/3 reset to 0 (other queued cleared)
    expect(readDiaryFlag(after, 1, 1)).toBe(1);
    expect(readDiaryFlag(after, 1, 2)).toBe(0);
    expect(readDiaryFlag(after, 1, 3)).toBe(0);
  });

  it("keeps the queued page intact if the text is empty, gated, waiting or unsupported", () => {
    const state = setDiaryMaxPage(buildEmptyGameState(), 1, 6);
    seedChara(state, 1, "灵梦");
    state.diaryFlags = { 1: { 4: 2, 6: 2 } };
    for (const status of ["empty", "gated", "waiting", "unsupported"] as const) {
      const router = stubRouter({});
      if (status !== "empty") router.resolveDiaryKojoInteractive = () => ({
        status: status === "waiting" ? "resolved" : status, diagnostics: [], unsupportedEffects: [], unsupportedPredicates: [],
        pending: status === "waiting" ? { line: 2, options: [{ label: "继续" }] } : null,
        effects: [{ kind: "memory", memory: "ONCE", key: "test", charaNum: 1 }],
        lines: [{ text: "前文", line: 1, form: "PRINTFORML" }],
      });
      const result = runCharaDiaryAfterTrain(state, router, rng, [1], () => 0);
      expect(result.state).toBe(state);
      expect(result.state.diaryPageSet).toBeUndefined();
      expect(result.state.kojoMemory).toBeUndefined();
      expect(result.events.map(e => e.kind)).toEqual(status === "waiting" ? ["DIALOGUE_LINE"] : []);
    }
  });

  it("uses the slot of a noncontiguous page and runs AFTER_CHECK even on a quiet night", () => {
    const state = setDiaryMaxPage(buildEmptyGameState(), 1, 8);
    seedChara(state, 1, "灵梦");
    state.diaryFlags = { 1: { 4: 2 } };
    state.diaryPageSet = { 1: { 2: 4 } };
    const router = stubRouter({});
    const calls: unknown[] = [];
    router.resolveDiaryHook = (_n, kind) => {
      calls.push(kind);
      return { status: "resolved", effects: [], returnValue: 0, resultSlots: [], lines: [],
        diagnostics: [], unsupportedEffects: [], unsupportedPredicates: [] };
    };
    router.resolveDiaryKojo = (_n, page, _s, _rng, args, mode) => {
      calls.push([page, args, mode]);
      return [{ form: "PRINTFORML", text: "今天", line: 1 }];
    };
    const result = runCharaDiaryAfterTrain(state, router, rng, [1], () => 0);
    expect(result.state.diaryPageSet).toEqual({ 1: { 2: 4 } });
    expect(readDiaryFlag(result.state, 1, 4)).toBe(1);
    runCharaDiaryAfterTrain(result.state, router, rng, [1], () => 0);
    expect(calls).toEqual([[4, [4, 2], "デイリー"], "after-check", "after-check"]);
  });

  it("AFTERTRAIN emits no events when no page is queued", () => {
    const s = buildEmptyGameState();
    seedChara(s, 1, "灵梦");
    let next = setDiaryMaxPage(s, 1, 3);
    // No BEFORE_CHECK run → all flags 0
    const { events } = runCharaDiaryAfterTrain(next, stubRouter(), rng, [1], () => 0);
    expect(events).toHaveLength(0);
    expect(findFirstUnreadAutoPage(next, 1)).toBe(0);
  });

  it("AFTERTRAIN iterates multiple charas (per-chara block)", () => {
    const s = buildEmptyGameState();
    seedChara(s, 1, "灵梦");
    seedChara(s, 2, "魔理沙");
    let next = setDiaryMaxPage(s, 1, 2);
    next = setDiaryMaxPage(next, 2, 2);
    next = runCharaDiaryBeforeCheck(next, stubRouter(), rng, [1, 2]);
    const { events } = runCharaDiaryAfterTrain(next, stubRouter(), rng, [1, 2], () => 0);
    const text = narration({ events });
    expect(text).toContain("▼灵梦的日记");
    expect(text).toContain("▼魔理沙的日记");
  });

  // ── 状态机助手 ──

  it("findFirstUnreadAutoPage returns the lowest-numbered 2-flagged page", () => {
    const s = buildEmptyGameState();
    seedChara(s, 1, "灵梦");
    let next = setDiaryMaxPage(s, 1, 5);
    next.diaryFlags = { 1: { 1: 1, 2: 0, 3: 2, 4: 2, 5: 0 } };
    expect(findFirstUnreadAutoPage(next, 1)).toBe(3);
  });

  it("readMaxDiaryPage returns 0 when not seeded", () => {
    const s = buildEmptyGameState();
    seedChara(s, 1, "灵梦");
    expect(readMaxDiaryPage(s, 1)).toBe(0);
  });

  // ── 守门 ──

  it("doesn't crash on charaNum with no chara slot", () => {
    const s = buildEmptyGameState();
    let next = setDiaryMaxPage(s, 1, 3);
    // chara 1 not seeded — use the production-faithful gate: a real
    // KojoCache hasDiaryKojo returns false when findVariant misses, so
    // the production loop bails. The stub router always returns true,
    // but the orchestrator also checks the slot via the index; we
    // model the production branch via a noFire router + BEFORE_CHECK
    // short-circuit on no charas slot.
    const noCharaRouter: DialogueRouter = {
      hasDiaryKojo: () => false,
      resolveDiaryHappen: () => ({ fired: false, resultSlot1: 0 as const, resultSlot2: 0 as const }),
      resolveDiaryKojo: () => [],
    };
    next = runCharaDiaryBeforeCheck(next, noCharaRouter, rng, [1]);
    expect(readDiaryFlag(next, 1, 1)).toBe(0);
  });

  it("respects no-fired pages (HAPPEN false)", () => {
    const s = buildEmptyGameState();
    seedChara(s, 1, "灵梦");
    let next = setDiaryMaxPage(s, 1, 3);
    const noFireRouter: DialogueRouter = {
      hasDiaryKojo: () => true,
      resolveDiaryHappen: () => ({ fired: false, resultSlot1: 0 as const, resultSlot2: 0 as const }),
      resolveDiaryKojo: () => [],
    };
    next = runCharaDiaryBeforeCheck(next, noFireRouter, rng, [1]);
    expect(readDiaryFlag(next, 1, 1)).toBe(0);
    const { events } = runCharaDiaryAfterTrain(next, noFireRouter, rng, [1], () => 0);
    expect(events).toHaveLength(0);
  });
});

// suppress unused
void cloneGameState;
