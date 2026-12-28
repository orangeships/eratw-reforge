import { describe, expect, it } from "vitest";
import { collectCommandPalamCng } from "../../../runtime/kojo/palam-dispatch.js";
import type { DialogueRouter } from "../../../runtime/kojo/types.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { addHEjaculationBit } from "../../../runtime/command/h-ejaculation-semantics.js";
import { CFLAG_ID, EX_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

const rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };

function emptyRouter(): DialogueRouter {
  return {
    collect: () => [],
    resolveEventKojo: () => [],
    resolveSpEventKojo: () => [],
  };
}

function emptyCtx(state = buildEmptyGameState()) {
  state.charas[1] = {
    charaNum: 1,
    location: state.master.location,
    state: emptyCharaSlotState(),
  };
  return {
    state,
    actor: 0,
    target: 1,
    commandNo: 300,
    rng,
    now: () => 7,
    dialogueRouter: emptyRouter() as DialogueRouter,
  };
}

describe("collectCommandPalamCng (PALAMCNG phase C)", () => {
  it("emits authored DIALOGUE_LINE events for a resolved route", () => {
    const ctx = emptyCtx();
    ctx.dialogueRouter = {
      ...emptyRouter(),
      resolvePalamKojoDetailed: (_chara, kind, detail) => ({
        status: "resolved" as const,
        lines: [
          { text: `phase ${kind}:${detail}`, form: "PRINTFORMW", line: 1 },
        ],
        effects: [],
        unsupportedPredicates: [],
        unsupportedEffects: [],
        diagnostics: [],
      }),
    };
    const result = collectCommandPalamCng(ctx as never);
    expect(result.events).toEqual([
      { kind: "DIALOGUE_LINE", timestamp: 7, charaNum: 1, text: "phase C:undefined", form: "PRINTFORMW" },
    ]);
    expect(result.effects).toEqual([]);
  });

  it("returns committed effects so FIRSTTIME/memory markers advance once", () => {
    const ctx = emptyCtx();
    ctx.dialogueRouter = {
      ...emptyRouter(),
      resolvePalamKojoDetailed: () => ({
        status: "resolved" as const,
        lines: [],
        effects: [
          { kind: "memory", charaNum: 1, memory: "FIRSTTIME" as const, key: '"破瓜V1"' },
        ],
        unsupportedPredicates: [],
        unsupportedEffects: [],
        diagnostics: [],
      }),
    };
    const result = collectCommandPalamCng(ctx as never);
    expect(result.events).toEqual([]);
    expect(result.effects).toEqual([
      { kind: "memory", charaNum: 1, memory: "FIRSTTIME", key: '"破瓜V1"' },
    ]);
  });

  it("stays silent for not-authored / gated / unsupported routes", () => {
    for (const status of ["not-authored", "gated", "unsupported"] as const) {
      const ctx = emptyCtx();
      ctx.dialogueRouter = {
        ...emptyRouter(),
        resolvePalamKojoDetailed: () => ({
          status,
          lines: [],
          effects: [],
          unsupportedPredicates: status === "unsupported" ? ["UP:好意"] : [],
          unsupportedEffects: [],
          diagnostics: [],
        }),
      };
      expect(collectCommandPalamCng(ctx as never)).toEqual({ events: [], effects: [] });
    }
  });

  it("falls back to plain resolvePalamKojo when Detailed is absent", () => {
    const ctx = emptyCtx();
    ctx.dialogueRouter = {
      ...emptyRouter(),
      resolvePalamKojo: (_chara, kind) => [
        { text: `plain ${kind}`, form: "PRINTFORMW", line: 1 },
      ],
    };
    const result = collectCommandPalamCng(ctx as never);
    expect(result.events).toEqual([
      { kind: "DIALOGUE_LINE", timestamp: 7, charaNum: 1, text: "plain C", form: "PRINTFORMW" },
    ]);
  });

  it("tries the source-ordered ejaculation marker routes and stops at the first authored one", () => {
    const ctx = emptyCtx();
    const target = ctx.state.charas[1]!;
    target.state.TCVAR[TCVAR_ID.口上出力用射精部位] = [0, 1, 23]
      .reduce(addHEjaculationBit, 0);
    ctx.state.master.state.TCVAR[TCVAR_ID.已射精部位FLAG] = 1;
    ctx.state.turnContext = {
      tflags: {},
      result: [],
      locals: [],
      frame: {
        actor: 0,
        target: 1,
        participants: [1],
        commandNo: 60,
        sourceByChara: {},
        nowExByChara: { 0: { [EX_ID.射精]: 1 } },
        args: [],
        results: [],
        roleAliases: {},
        doubleMessageBlockedByChara: {},
      },
    };
    const seen: string[] = [];
    ctx.dialogueRouter = {
      ...emptyRouter(),
      resolvePalamKojoDetailed: (_chara, kind, detail) => {
        seen.push(`${kind}:${detail}`);
        return {
          status: detail === "0" ? "not-authored" : "resolved",
          lines: detail === "23" || kind === "C"
            ? [{ text: `phase ${kind}:${detail}`, form: "PRINTFORMW", line: 1 }]
            : [],
          effects: [],
          unsupportedPredicates: [],
          unsupportedEffects: [],
          diagnostics: [],
        };
      },
    };

    const result = collectCommandPalamCng(ctx as never);
    expect(seen).toEqual(["A:0", "A:23", "C:undefined"]);
    expect(result.events.map((event) => event.kind === "DIALOGUE_LINE" ? event.text : "")).toEqual([
      "phase A:23",
      "phase C:undefined",
    ]);
    expect(target.state.CFLAG[CFLAG_ID.恶作剧] ?? 0).toBe(0);
  });

  it("does nothing without a router or with a non-character target", () => {
    const noRouter = emptyCtx();
    delete (noRouter as { dialogueRouter?: unknown }).dialogueRouter;
    expect(collectCommandPalamCng(noRouter as never)).toEqual({ events: [], effects: [] });

    const masterTarget = emptyCtx();
    masterTarget.target = 0;
    expect(collectCommandPalamCng(masterTarget as never)).toEqual({ events: [], effects: [] });
  });
});
