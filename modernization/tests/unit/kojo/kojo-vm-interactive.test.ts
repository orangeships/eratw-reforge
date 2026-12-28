import { describe, expect, it } from "vitest";
import { compileKojoVmProgram } from "../../../importer/kojo-vm/compiler.js";
import { executeKojoVmInteractive } from "../../../runtime/kojo-vm/interactive.js";
import { executeKojoVm } from "../../../runtime/kojo-vm/vm.js";

describe("KojoVM interactive continuation", () => {
  it("preserves function-header defaults and resolved button labels across INPUT", () => {
    const program = compileKojoVmProgram(`
@ENTRY
CALL ASK_YN
@ASK_YN(ARGS:0 = "yes", ARGS:1 = "no")
PRINTBUTTON @"[0] %ARGS:0%", 0
PRINTBUTTON @"[1] %ARGS:1%", 1
INPUT
IF RESULT == 0
  PRINTFORMW confirmed
ENDIF
`);
    const paused = executeKojoVmInteractive(program, "ENTRY");
    expect(paused.pendingInput?.options).toMatchObject([{ label: "[0] yes", value: 0 }, { label: "[1] no", value: 1 }]);
    expect(paused.continuation!.resume(0)).toMatchObject({ status: "resolved", lines: ["confirmed"] });
  });

  it("keeps host-backed authored lines in the interactive transcript", () => {
    const program = compileKojoVmProgram(`
@ENTRY
CALL CHARA_TEXT, 42, "before input", "w"
PRINTBUTTON "continue", 1
INPUT
CALL CHARA_TEXT, 42, "after input", "l"
`);
    const hostCapabilities = {
      CHARA_TEXT: ({ stringArgs, location }: { stringArgs: readonly string[]; location: { file: string; line: number } }) => ({
        lines: [{ text: stringArgs[0] ?? "", form: stringArgs[1] === "l" ? "PRINTFORML" as const : "PRINTFORMW" as const, location }],
      }),
    };
    const paused = executeKojoVmInteractive(program, "ENTRY", { hostCapabilities });
    expect(paused).toMatchObject({ status: "paused", lines: ["before input"] });
    expect(paused.continuation!.resume(1)).toMatchObject({ status: "resolved", lines: ["before input", "after input"] });
  });

  it("renders authored inline text conditions in the interactive executor", () => {
    const program = compileKojoVmProgram(`
@ENTRY
PRINTFORMW prefix \\@ ARG == 1 ? selected {ARG} # fallback {ARG} \\@ suffix
`);
    expect(executeKojoVmInteractive(program, "ENTRY", { args: [1] })).toMatchObject({
      status: "resolved", lines: ["prefix selected 1 suffix"], diagnostics: [],
    });
    expect(executeKojoVmInteractive(program, "ENTRY", { args: [0] })).toMatchObject({
      status: "resolved", lines: ["prefix fallback 0 suffix"], diagnostics: [],
    });
  });

  it("evaluates CHK_DATENOW through the same typed world-query protocol", () => {
    const program = compileKojoVmProgram(`
@ENTRY
IF CHK_DATENOW(2)
  PRINTFORMW date observed
ENDIF
`);
    expect(executeKojoVmInteractive(program, "ENTRY", {
      resolveNumberSymbol: ({ raw }) => raw === "CHK_DATENOW:2" ? 1 : null,
    })).toMatchObject({ status: "resolved", lines: ["date observed"], diagnostics: [] });
  });

  it("preserves GETCOLOR across an INPUT continuation and restores the saved color", () => {
    const program = compileKojoVmProgram(`
@ENTRY
LOCAL = GETCOLOR()
SETCOLOR 0x123456
INPUT
SETCOLOR LOCAL
RETURN GETCOLOR()
`);
    const paused = executeKojoVmInteractive(program, "ENTRY");
    expect(paused).toMatchObject({
      status: "paused",
      hostEvents: [{ kind: "set-color", color: "0x123456" }],
    });
    expect(paused.continuation!.resume(1)).toMatchObject({
      status: "resolved",
      returnValue: 0xFFFFFF,
      hostEvents: [
        { kind: "set-color", color: "0x123456" },
        { kind: "set-color", color: "0xFFFFFF" },
      ],
    });
  });

  it("keeps a nested ERB call frame, transaction overlay, and transcript without replaying the prefix", () => {
    const program = compileKojoVmProgram(`
@ENTRY
CFLAG:TARGET:現在位置 = 17
PRINTFORMW prefix
CALL PROMPT
PRINTFORMW tail {RESULT}
RETURN RESULT
@PROMPT
PRINTBUTTON "first", 10
PRINTBUTTON "second", 20
INPUT
SELECTCASE RESULT
  CASE 20
    PRINTFORMW selected
ENDSELECT
RETURN RESULT
`);
    const initial = executeKojoVmInteractive(program, "ENTRY", {
      resolveNumberSymbol: ({ raw, writes }) => writes.findLast((write) => write.target === raw)?.value ?? null,
    });
    expect(initial).toMatchObject({
      status: "paused",
      lines: ["prefix"],
      writes: [expect.objectContaining({ target: "CFLAG:TARGET:現在位置", value: 17 })],
      pendingInput: { options: [{ label: "first", value: 10 }, { label: "second", value: 20 }] },
    });
    const resumed = initial.continuation!.resume(20);
    expect(resumed).toMatchObject({
      status: "resolved",
      lines: ["prefix", "selected", "tail {RESULT}"],
      returnValue: 20,
      writes: [expect.objectContaining({ target: "CFLAG:TARGET:現在位置", value: 17 })],
    });
  });

  it("does not allow a noninteractive route to expose or commit a paused prefix", () => {
    const program = compileKojoVmProgram(`
@ENTRY
CFLAG:TARGET:現在位置 = 17
PRINTFORMW prefix
PRINTBUTTON "continue", 1
INPUT
`);
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({
      status: "unsupported", lines: [], writes: [], hostEvents: [],
    });
  });

  it("cancels a pending continuation atomically and rejects stale reuse", () => {
    const program = compileKojoVmProgram(`
@ENTRY
PRINTBUTTON "continue", 1
INPUT
PRINTFORMW should not display after cancellation
`);
    const paused = executeKojoVmInteractive(program, "ENTRY");
    expect(paused.status).toBe("paused");
    expect(paused.continuation!.cancel()).toMatchObject({ status: "unsupported", lines: [], writes: [] });
    expect(paused.continuation!.resume(1)).toMatchObject({ status: "unsupported", lines: [], writes: [] });
  });

  it("preserves authored string PRINTBUTTON values through INPUTS", () => {
    const program = compileKojoVmProgram(`
@ENTRY
PRINTBUTTON "north", "N"
PRINTBUTTON "south", "S"
INPUTS
SELECTCASE RESULTS
  CASE "S"
    PRINTFORMW south selected
ENDSELECT
`);
    const paused = executeKojoVmInteractive(program, "ENTRY");
    expect(paused.pendingInput?.options.map((option) => option.value)).toEqual(["N", "S"]);
    expect(paused.continuation!.resume("S")).toMatchObject({
      status: "resolved", lines: ["south selected"], stringResults: ["S"],
    });
  });

  it("resumes through a dynamic CALLFORM target without replaying the caller", () => {
    const program = compileKojoVmProgram(`
@ENTRY
#DIMS DYNAMIC ROUTE
ROUTE '= PROMPT
CALLFORM M_%ROUTE%()
PRINTFORMW caller tail
@M_PROMPT
PRINTBUTTON "continue", 1
INPUT
PRINTFORMW dynamic child tail
`);
    const paused = executeKojoVmInteractive(program, "ENTRY");
    expect(paused).toMatchObject({ status: "paused", pendingInput: { options: [{ value: 1 }] } });
    expect(paused.continuation!.resume(1)).toMatchObject({
      status: "resolved", lines: ["dynamic child tail", "caller tail"],
    });
  });

  it("pauses a plain WAIT as an acknowledgement without turning it into dialogue", () => {
    const program = compileKojoVmProgram(`
@ENTRY
PRINTFORMW before wait
WAIT
PRINTFORMW after wait
`);
    const paused = executeKojoVmInteractive(program, "ENTRY");
    expect(paused).toMatchObject({
      status: "paused", lines: ["before wait"], pendingInput: { scope: "wait", options: [{ label: "继续", value: 0 }] },
    });
    expect(paused.continuation!.resume(0)).toMatchObject({ status: "resolved", lines: ["before wait", "after wait"] });
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({ status: "unsupported", lines: [] });
  });

  it("continues FOR and REPEAT bodies from their suspended iteration", () => {
    const program = compileKojoVmProgram(`
@ENTRY
FOR LOCAL, 1, 2
  PRINTBUTTON "continue", 1
  INPUT
  PRINTFORMW for {LOCAL}
NEXT
REPEAT 2
  WAIT
  PRINTFORMW repeat
REND
`);
    const first = executeKojoVmInteractive(program, "ENTRY");
    const second = first.continuation!.resume(1);
    const third = second.continuation!.resume(1);
    const fourth = third.continuation!.resume(0);
    const done = fourth.continuation!.resume(0);
    expect(done).toMatchObject({ status: "resolved", lines: ["for {LOCAL}", "for {LOCAL}", "repeat", "repeat"] });
  });

  it("continues condition-form named FOR loops from the suspended iteration", () => {
    const program = compileKojoVmProgram(`
@ENTRY
#DIM TOTAL = 0
FOR i, 1, i > 2, 1
  PRINTBUTTON "continue", i
  INPUT
  TOTAL += i
NEXT
IF TOTAL == 3
  PRINTFORMW named loop completed
ENDIF
`);
    const first = executeKojoVmInteractive(program, "ENTRY");
    const second = first.continuation!.resume(1);
    expect(second).toMatchObject({ status: "paused", pendingInput: { options: [{ label: "continue", value: 2 }] } });
    expect(second.continuation!.resume(2)).toMatchObject({ status: "resolved", lines: ["named loop completed"] });
  });

  it("runs an authored CATCH fallback when a failed try-call precedes a WAIT", () => {
    const program = compileKojoVmProgram(`
@ENTRY
TRYCCALLFORM MISSING_HELPER
CATCH
  PRINTFORMW fallback prefix
  WAIT
  PRINTFORMW fallback tail
ENDCATCH
`);
    const paused = executeKojoVmInteractive(program, "ENTRY");
    expect(paused).toMatchObject({ status: "paused", lines: ["fallback prefix"] });
    expect(paused.continuation!.resume(0)).toMatchObject({ status: "resolved", lines: ["fallback prefix", "fallback tail"] });
  });

  it("pauses bare INPUT for a direct numeric value instead of requiring a button", () => {
    const program = compileKojoVmProgram(`
@ENTRY
INPUT
IF RESULT == 42
  PRINTFORMW direct input accepted
ENDIF
`);
    const paused = executeKojoVmInteractive(program, "ENTRY");
    expect(paused).toMatchObject({ status: "paused", pendingInput: { scope: "result", options: [] } });
    expect(paused.continuation!.resume(42)).toMatchObject({ status: "resolved", lines: ["direct input accepted"] });
  });

  it("pauses bare INPUTS for a direct string value", () => {
    const program = compileKojoVmProgram(`
@ENTRY
INPUTS
IF RESULTS == "open"
  PRINTFORMW string input accepted
ENDIF
`);
    const paused = executeKojoVmInteractive(program, "ENTRY");
    expect(paused).toMatchObject({ status: "paused", pendingInput: { scope: "string-result", options: [] } });
    expect(paused.continuation!.resume("open")).toMatchObject({ status: "resolved", lines: ["string input accepted"], stringResults: ["open"] });
  });

  it("resumes a DO/LOOP body without replaying its prior input iteration", () => {
    const program = compileKojoVmProgram(`
@ENTRY
#DIM DYNAMIC COUNT
DO
  INPUT
  COUNT = COUNT + 1
  SIF COUNT == 1
    CONTINUE
  BREAK
LOOP 1
PRINTFORMW completed
`);
    const paused = executeKojoVmInteractive(program, "ENTRY");
    expect(paused).toMatchObject({ status: "paused", pendingInput: { scope: "result" } });
    const second = paused.continuation!.resume(0);
    expect(second).toMatchObject({ status: "paused", pendingInput: { scope: "result" } });
    expect(second.continuation!.resume(0)).toMatchObject({ status: "resolved", lines: ["completed"] });
  });

  it("resumes through a static GOTO without replaying the suspended prefix", () => {
    const program = compileKojoVmProgram(`
@ENTRY
PRINTFORMW prefix
PRINTBUTTON "continue", 1
INPUT
IF RESULT == 1
  GOTO shared_tail
ENDIF
PRINTFORMW must not display
shared_tail
PRINTFORMW resumed tail
`);
    const paused = executeKojoVmInteractive(program, "ENTRY");
    expect(paused).toMatchObject({ status: "paused", lines: ["prefix"] });
    expect(paused.continuation!.resume(1)).toMatchObject({
      status: "resolved", lines: ["prefix", "resumed tail"],
    });
  });

  it("fails closed when an expression helper would pause instead of losing its continuation", () => {
    const result = executeKojoVmInteractive(compileKojoVmProgram(`
@ENTRY
IF ASK_HELPER() == 1
  PRINTFORMW must not display
ENDIF
@ASK_HELPER
INPUT
RETURN RESULT
`), "ENTRY");
    expect(result).toMatchObject({ status: "unsupported", lines: [], writes: [] });
  });

  it("keeps a FIRSTTIME effect staged exactly once across an INPUT continuation", () => {
    const program = compileKojoVmProgram(`
@ENTRY
IF FIRSTTIME(SELECTCOM)
  PRINTBUTTON "continue", 1
  INPUT
  PRINTFORMW first route
ENDIF
`);
    const resolveKojoMemory = () => ({ charaNum: 1, seen: false });
    const paused = executeKojoVmInteractive(program, "ENTRY", {
      resolveKojoMemory,
      resolveNumberSymbol: ({ raw }) => raw === "SELECTCOM" ? 0 : null,
    });
    expect(paused).toMatchObject({ status: "paused", writes: [{ kind: "memory", memory: "FIRSTTIME", charaNum: 1, key: "SELECTCOM:0" }] });
    expect(paused.continuation!.resume(1)).toMatchObject({
      status: "resolved", lines: ["first route"], writes: [{ kind: "memory", memory: "FIRSTTIME", charaNum: 1, key: "SELECTCOM:0" }],
    });
  });
});
