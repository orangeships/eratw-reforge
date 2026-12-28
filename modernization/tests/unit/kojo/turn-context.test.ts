import { describe, expect, it } from "vitest";
import { extractFuncs } from "../../../importer/kojo/extractor.js";
import { parseFunc, parsePredicate } from "../../../importer/kojo/parser.js";
import { CommandCatalog, resolveCommand } from "../../../runtime/command/index.js";
import { makeComfHandler } from "../../../runtime/command/comf/make-comf-handler.js";
import { resolveKojoNodeDetailed } from "../../../runtime/kojo/static-router.js";
import {
  emptyCharaSlotState,
  type GameState,
} from "../../../runtime/state/game-state.js";
import { beginKojoExecutionFrame, TFLAG_ID, getTflag, setTflag } from "../../../runtime/state/tflag.js";
import { SOURCE_ID } from "../../../runtime/state/settlement.js";

const rng = {
  next: () => 0,
  int: () => 0,
  pick: <T>(values: readonly T[]) => values[0]!,
};

function state(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: {
      charaNum: 0,
      location: "test",
      state: emptyCharaSlotState(),
    },
    charas: {
      1: {
        charaNum: 1,
        location: "test",
        state: emptyCharaSlotState(),
      },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

function body(source: string) {
  const [func] = extractFuncs(source);
  if (!func) throw new Error("missing fixture function");
  return parseFunc(func).body;
}

describe("bounded kojo turn context", () => {
  it("parses SELECTCOM, PREVCOM, RESULT, and LOCAL as typed values", () => {
    expect(parsePredicate("SELECTCOM == 300")).toMatchObject({
      kind: "compare",
      left: { kind: "turn", field: "selectCom", index: 0 },
    });
    expect(parsePredicate("PREVCOM == 305")).toMatchObject({
      kind: "compare",
      left: { kind: "turn", field: "prevCom", index: 0 },
    });
    expect(parsePredicate("RESULT:1 == 2")).toMatchObject({
      kind: "compare",
      left: { kind: "turn", field: "result", index: 1 },
    });
    expect(parsePredicate("LOCAL:2 == 3")).toMatchObject({
      kind: "compare",
      left: { kind: "turn", field: "local", index: 2 },
    });
  });

  it("selects authored branches from the command-local context", () => {
    const fixture = body(`@F
IF SELECTCOM == 300 && PREVCOM == 305 && RESULT:1 == 2 && LOCAL:2 == 3
  PRINTFORML matched
ELSE
  PRINTFORML fallback
ENDIF
`);
    const current = state();
    current.turnContext = {
      tflags: {},
      selectCom: 300,
      prevCom: 305,
      result: [0, 2],
      locals: [0, 0, 3],
    };
    expect(
      resolveKojoNodeDetailed(fixture, 1, current, rng).lines
        .map((line) => line.text),
    ).toEqual(["matched"]);

    current.turnContext.result[1] = 0;
    expect(
      resolveKojoNodeDetailed(fixture, 1, current, rng).lines
        .map((line) => line.text),
    ).toEqual(["fallback"]);
  });

  it("uses the command resolver context as SELECTCOM fallback", () => {
    const fixture = body(`@F
IF SELECTCOM == 300
  PRINTFORML matched
ELSE
  PRINTFORML fallback
ENDIF
`);
    expect(
      resolveKojoNodeDetailed(
        fixture,
        1,
        state(),
        rng,
        [],
        { commandNo: 300 },
      ).lines.map((line) => line.text),
    ).toEqual(["matched"]);
  });

  it("captures COMF SOURCE before settlement and exposes it only to that kojo turn", () => {
    expect(parsePredicate("SOURCE:反感 >= 120")).toMatchObject({
      kind: "compare",
      left: { kind: "var", ns: "SOURCE", scope: "TARGET", id: SOURCE_ID.反感 },
    });
    const fixture = body(`@F
IF SOURCE:反感 >= 120
  PRINTFORML source-branch
ELSE
  PRINTFORML ordinary-branch
ENDIF
`);
    const catalog = new CommandCatalog();
    catalog.register(makeComfHandler({
      commandNo: 7777,
      label: "SOURCE snapshot fixture",
      timeCost: 0,
      buildSources: () => ({ [SOURCE_ID.反感]: 120 }),
      narration: () => "fixture",
    }));

    const resolved = resolveCommand(
      { kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 7777 },
      state(),
      { catalog, rng },
    );
    expect(resolved.state.turnContext?.frame).toMatchObject({
      actor: 0,
      target: 1,
      commandNo: 7777,
      outcome: 1,
      sourceByChara: { 1: { [SOURCE_ID.反感]: 240 } },
    });
    expect(
      resolveKojoNodeDetailed(fixture, 1, resolved.state, rng).lines
        .map((line) => line.text),
    ).toEqual(["source-branch"]);

    const missing = resolveKojoNodeDetailed(fixture, 1, state(), rng);
    // SOURCE is command-local and cleared by settlement, so outside a frame
    // the true value is 0 (soft-fallback, 2026-09-02) — the route resolves
    // and takes the ordinary branch instead of going fail-closed.
    expect(missing.status).toBe("resolved");
    expect(missing.lines.map((line) => line.text)).toEqual(["ordinary-branch"]);
  });

  it("reads NOWEX from the authoritative command frame and treats no-frame as 0", () => {
    const fixture = body(`@F
IF NOWEX:MASTER:11
  PRINTFORML ejaculated
ELSE
  PRINTFORML ordinary
ENDIF
`);
    const withFrame = state();
    const frame = beginKojoExecutionFrame(withFrame, 0, 1, 300);
    frame.nowExByChara[0] = { 11: 1 };
    expect(resolveKojoNodeDetailed(fixture, 1, withFrame, rng).lines.map((line) => line.text))
      .toEqual(["ejaculated"]);

    const zeroFrame = state();
    beginKojoExecutionFrame(zeroFrame, 0, 1, 300);
    expect(resolveKojoNodeDetailed(fixture, 1, zeroFrame, rng).lines.map((line) => line.text))
      .toEqual(["ordinary"]);

    const missing = resolveKojoNodeDetailed(fixture, 1, state(), rng);
    // No frame → NOWEX soft-falls back to 0 (command-local variable),
    // so the route resolves into the ordinary branch (2026-09-02).
    expect(missing.status).toBe("resolved");
    expect(missing.lines.map((line) => line.text)).toEqual(["ordinary"]);
  });

  it("keeps turn TFLAG visible to current kojo only and separate from FLAG", () => {
    const fixture = body(`@F
IF TFLAG:193 == 1
  PRINTFORML current-turn
ELSE
  PRINTFORML next-turn
ENDIF
`);
    const catalog = new CommandCatalog();
    catalog.register({
      commandNo: 7770,
      handler: (ctx) => {
        const next = ctx.state as GameState;
        next.flagStore[TFLAG_ID.SELECTCOM的分岐] = 77;
        setTflag(next, TFLAG_ID.SELECTCOM的分岐, 1);
        return { state: next, events: [], outcome: "ok" };
      },
    });
    catalog.register({
      commandNo: 7771,
      handler: (ctx) => ({ state: ctx.state as GameState, events: [], outcome: "ok" }),
    });

    const first = resolveCommand(
      { kind: "ISSUE_COMMAND", actor: 0, commandNo: 7770 },
      state(),
      { catalog },
    );
    expect(getTflag(first.state, TFLAG_ID.SELECTCOM的分岐)).toBe(1);
    expect(first.state.flagStore[TFLAG_ID.SELECTCOM的分岐]).toBe(77);
    expect(
      resolveKojoNodeDetailed(fixture, 1, first.state, rng).lines
        .map((line) => line.text),
    ).toEqual(["current-turn"]);

    const second = resolveCommand(
      { kind: "ISSUE_COMMAND", actor: 0, commandNo: 7771 },
      first.state,
      { catalog },
    );
    expect(getTflag(second.state, TFLAG_ID.SELECTCOM的分岐)).toBe(0);
    expect(second.state.flagStore[TFLAG_ID.SELECTCOM的分岐]).toBe(77);
    expect(
      resolveKojoNodeDetailed(fixture, 1, second.state, rng).lines
        .map((line) => line.text),
    ).toEqual(["next-turn"]);
  });
});
