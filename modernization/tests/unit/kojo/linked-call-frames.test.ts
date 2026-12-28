import { describe, expect, it } from "vitest";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { withAiPresentation } from "../../../runtime/state/original-effects.js";
import { createRng } from "../../../runtime/command/rng.js";
import { parseKojoSource } from "../../../runtime/kojo/source-parser.js";
import { applyKojoEffects } from "../../../runtime/kojo/effects.js";
import { withKojoCallTrace } from "../../../runtime/kojo/static/call-frame.js";
import { withKojoClock } from "../../../runtime/kojo/kojo-clock.js";
import {
  resolveKojoFunctionDetailed, resolveKojoNodeWithChoices,
} from "../../../runtime/kojo/static-router.js";

function game() {
  const state = buildSeededGameState();
  state.charas[68] = { charaNum: 68, state: emptyCharaSlotState(), location: "garden", callName: "幽香" };
  return state;
}

function compile(body: string, helper = "") {
  const text = "@ENTRY(ARG)\n" + body + "\n";
  return parseKojoSource({
    filePath: "entry.ERB", funcName: "@ENTRY", comType: "COM", lineStart: 1, lineEnd: text.split("\n").length,
  }, 68, { text }, { linkedSources: { "helper.ERB": helper } });
}

function execute(body: string, helper = "", state = game()) {
  return resolveKojoFunctionDetailed(compile(body, helper), 68, state, createRng(7), [3]);
}

describe("linked ERB calls in the static kojo router", () => {
  it("isolates arguments and LOCAL, returns multiple slots and resumes the caller after RETURN", () => {
    const trace: string[] = [];
    const result = withKojoCallTrace((name, _, depth) => trace.push(depth + ":" + name), () =>
      execute(
        "LOCAL = 8\nCALL Child(ARG + 2)\nIF LOCAL == 8 && ARG == 3 && RESULT == 6 && RESULT:1 == 9\nPRINTL done\nENDIF\nRETURN RESULT + 10",
        "@Child(ARG)\nLOCAL = 99\nCALL Grand(ARG)\nRETURN RESULT + 1, 9\nPRINTL unreachable\n@Grand(ARG)\nIF LOCAL\nRETURN 100\nENDIF\nRETURN ARG",
      ));
    expect(result.diagnostics).toEqual([]);
    expect(result.returnValue).toBe(16);
    expect(result.resultSlots[1]).toBe(9);
    expect(result.lines.map(line => line.text)).toEqual(["done"]);
    expect(trace).toEqual(["1:Child", "2:Grand"]);
  });

  it("evaluates RAND once in the caller, preserving named parameters and default values", () => {
    const actual = createRng(9);
    const expected = createRng(9);
    const node = compile("CALL Sum, RAND:100\nRETURN RESULT",
      "@Sum(value,ARG:1=3)\n#DIM DYNAMIC value\n#DIM offset\nRETURN value + value + ARG:1 + offset");
    const result = resolveKojoFunctionDetailed(node, 68, game(), actual);
    expect(result.diagnostics).toEqual([]);
    expect(result.returnValue).toBe(2 * expected.int(100) + 3);
    expect(actual.next()).toBe(expected.next());
  });

  it("passes string arguments and RESULTS through a nested SIF CALL without leaking LOCALS", () => {
    const result = execute('LOCALS = parent\nSIF ARG == 3\nCALL Show("alpha,beta")\nPRINTFORML %LOCALS%-%RESULTS%\nRETURN RESULT',
      '@Show(ARGS)\nLOCALS = child\nRESULTS = %ARGS%\nRETURN 4');
    expect(result.diagnostics).toEqual([]);
    expect(result.returnValue).toBe(4);
    expect(result.lines.map(line => line.text)).toEqual(["parent-alpha,beta"]);
  });

  it("uses Emuera 4.980 equal precedence for && and || and keeps explicit parentheses", () => {
    const result = execute("IF 1 || 0 && 0\nPRINTL a\nENDIF\nIF 0 && 1 || 1\nPRINTL b\nENDIF\nIF 1 || (0 && 0)\nPRINTL c\nENDIF\nIF (1 || 0) && 0\nPRINTL d\nENDIF");
    expect(result.diagnostics).toEqual([]);
    expect(result.lines.map(line => line.text)).toEqual(["b", "c"]);
  });

  it("lets #FUNCTION compute a value without overwriting RESULT in the caller", () => {
    const result = execute("RESULT = 8\nIF Twice(ARG) == 6\nRETURN RESULT\nENDIF\nRETURN 0",
      "@Twice(ARG)\n#FUNCTION\nRESULT = 9\nRETURNF ARG * 2");
    expect(result.diagnostics).toEqual([]);
    expect(result.returnValue).toBe(8);
  });

  it("runs GETTIME on one injected clock and leaves the save unchanged", () => {
    const state = game();
    const text = JSON.stringify(state);
    const snapshot = withKojoClock(state, new Date(2026, 11, 28, 8, 30, 7, 199).getTime());
    const result = execute("GETTIME\nRETURN RESULT:0", "", snapshot);
    expect(result.returnValue).toBe(20261228083007000);
    expect(JSON.stringify(snapshot)).toBe(text);
    expect(execute("GETTIME\nRETURN RESULT", "", state).status).toBe("unsupported");
  });

  it("holds nested writes until selection and replays literal INPUT values rather than indices", () => {
    const node = compile("CFLAG:68:1001 += 1\nCALL Ask\nCFLAG:68:1001 += RESULT\nPRINTL end\nRETURN RESULT",
      "@Ask\nPRINTL start\nPRINTFORML [4] four\nPRINTFORML [9] nine\nINPUT\nSELECTCASE RESULT\nCASE 4\nPRINTL left\nCASE 9\nPRINTL right\nENDSELECT\nRETURN RESULT");
    const state = game();
    const run = (picks: number[], ai = false) => resolveKojoNodeWithChoices(node, 68,
      withAiPresentation(state, ai), createRng(99), [], picks, { commandNo: 300 });
    const menu = run([]);
    expect(menu.diagnostics).toEqual([]);
    expect(menu.pending?.options.map(opt => opt.label)).toEqual(["four", "nine"]);
    expect(menu.effects).toEqual([]);
    expect(state.charas[68]!.state.CFLAG[1001] ?? 0).toBe(0);
    for (const [pick, expected] of [[0, 5], [1, 10]] as const) {
      const picked = run([pick]);
      expect(picked.diagnostics).toEqual([]);
      expect(picked.pending).toBeNull();
      expect(picked.lines.map(line => line.text)).toEqual(["start", pick ? "right" : "left", "end"]);
      expect(applyKojoEffects(state, picked.effects).charas[68]!.state.CFLAG[1001]).toBe(expected);
      const protectedResult = run([pick], true);
      expect(protectedResult.lines).toEqual(picked.lines);
      expect(protectedResult.effects).toEqual([]);
    }
    for (const picks of [[-1], [0.5], [2], [1, 0]]) {
      expect(run(picks)).toMatchObject({ status: "unsupported", pending: null, lines: [], effects: [] });
    }
    expect(resolveKojoFunctionDetailed(node, 68, state, createRng(99))).toMatchObject({
      status: "unsupported", effects: [], lines: [],
    });
  });

  it("keeps the source text and original line number of an art row, including semicolons", () => {
    const result = execute('CALL Art("a;b") ; caller comment',
      '@Art(ARGS)\n; line 2\n\nPRINTL \t　 _:;:;:;:_ \nPRINTFORML %ARGS%\nRETURN 1 ; comment');
    expect(result.diagnostics).toEqual([]);
    expect(result.lines.map(line => [line.line, line.text])).toEqual([[4, "\t　 _:;:;:;:_ "], [5, "a;b"]]);
  });

  it("adds to the actual input value instead of a RESULT from before the question", () => {
    const node = compile('RESULT = 30\nCALL ASK_M("zero",1,"one",1,)\nRESULT += 4\nCFLAG:68:1001 = RESULT');
    const result = resolveKojoNodeWithChoices(node, 68, game(), createRng(1), [], [1]);
    expect(result.diagnostics).toEqual([]);
    expect(applyKojoEffects(game(), result.effects).charas[68]!.state.CFLAG[1001]).toBe(5);
  });

  it("does not publish return registers assigned before an unsupported call", () => {
    expect(execute("RESULT:1 = 9\nCALL Missing\nRETURN 8")).toMatchObject({
      status: "unsupported", returnValue: 0, resultSlots: {},
    });
  });

  it("hides negative choices, disables zero, and preserves ASK_M source indices", () => {
    const node = compile('CALL ASK_M("hidden",-1,"no",CFLAG:68:1001,"yes",1,)\nIF RESULT == 2\nPRINTL selected\nENDIF');
    const s = game();
    const run = (choices: number[]) => resolveKojoNodeWithChoices(node, 68, s, createRng(1), [], choices);
    expect(run([]).pending?.options).toEqual([{ label: "no", disabled: true }, { label: "yes" }]);
    expect(run([0])).toMatchObject({ status: "unsupported", lines: [], effects: [] });
    expect(run([1]).lines.map(line => line.text)).toEqual(["selected"]);
    s.charas[68]!.state.CFLAG[1001] = 1;
    expect(run([]).pending?.options[0]).toEqual({ label: "no" });
    expect(run([0]).diagnostics).toEqual([]);
  });

  it("does not enter or diagnose a skipped procedure", () => {
    const seen: string[] = [];
    const result = withKojoCallTrace(name => seen.push(name), () =>
      execute("SIF 0\nCALL Missing\nRETURN 1\nCALL Bad", "@Bad\nPRINTL unreachable"));
    expect(result.returnValue).toBe(1);
    expect(result.diagnostics).toEqual([]);
    expect(seen).toEqual([]);
  });

  it.each([
    ["unknown", "CALL Broken", ""],
    ["unknown SIF", "SIF 1\nCALL Broken", ""],
    ["ambiguous", "CALL Broken", "@Broken\nRETURN 2\n@Broken\nRETURN 4"],
    ["recursive", "CALL Broken", "@Broken\nCALL Broken"],
    ["unbound parameter", "CALL Broken(5)", "@Broken(CFLAG:68:1001)\nRETURN 1"],
    ["wrong type", 'CALL Broken("x")', "@Broken(ARG)\nRETURN ARG"],
    ["side effect in a value", "IF Broken() == 1\nRETURN 1\nENDIF", "@Broken\n#FUNCTION\nCFLAG:68:1001 += 1\nRETURNF 1"],
    ["memory in a value", "IF Broken() == 1\nRETURN 1\nENDIF", '@Broken\n#FUNCTION\nIF FIRSTTIME("probe")\nRETURNF 1\nENDIF\nRETURNF 0'],
    ["missing jump label", "GOTO absent", ""],
    ["jump into sibling", "GOTO hidden\nIF 0\n$hidden\nPRINTL hidden\nENDIF", ""],
    ["loop budget", "$repeat\nGOTO repeat", ""],
    ["malformed call", "CALL Broken(1", "@Broken(ARG)\nRETURN ARG"],
    ["unterminated IF", "IF 1\nPRINTL branch", ""],
    ["orphan CASE", "CASE 1", ""],
    ["double ELSE", "IF 0\nELSE\nELSE\nENDIF", ""],
    ["unbound placeholder", "PRINTFORML %NO_SUCH_VALUE%", ""],
    ["SIF unsupported", "SIF 1\nMISSING_OPERATION", ""],
    ["runaway loop", "WHILE 1\nCFLAG:68:1001 += 1\nWEND", ""],
  ])("discards all output and numeric drafts on %s", (_, statement, helper) => {
    const result = execute("PRINTL before\nCFLAG:68:1001 += 1\n" + statement + "\nPRINTL after", helper);
    expect(result).toMatchObject({ status: "unsupported", lines: [], effects: [] });
    expect(result.diagnostics.length).toBeGreaterThan(0);
  });
});
