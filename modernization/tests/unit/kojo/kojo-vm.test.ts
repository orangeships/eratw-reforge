import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { compileKojoVmProgram } from "../../../importer/kojo-vm/compiler.js";
import { loadKojoVmProject } from "../../../importer/kojo-vm/project-loader.js";
import { executeKojoVm } from "../../../runtime/kojo-vm/vm.js";
import { executeKojoVmInteractive } from "../../../runtime/kojo-vm/interactive.js";
import { mapKojoVmWritesToEffects } from "../../../runtime/kojo-vm/effects.js";
import { applyKojoEffects } from "../../../runtime/kojo/effects.js";
import { toKojoVmResolution } from "../../../runtime/kojo-vm/resolution.js";
import { kojoVmCommandFunctionName, resolveKojoVmCommand, resolveKojoVmSelectedCommand } from "../../../runtime/kojo-vm/router.js";
import { collectKojoVmStaticClosure } from "../../../runtime/kojo-vm/bundle.js";
import { createKojoVmGameStateHost } from "../../../runtime/kojo-vm/game-state-host.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import type { KojoVmInstruction } from "../../../runtime/kojo-vm/types.js";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const upstreamErbRoot = path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB");
let upstreamSources: readonly string[] | undefined;

function upstreamSourceContaining(marker: string): string {
  upstreamSources ??= readdirSync(upstreamErbRoot, { recursive: true })
    .filter((entry): entry is string => typeof entry === "string" && entry.endsWith(".ERB"))
    .map((entry) => readFileSync(path.join(upstreamErbRoot, entry), "utf-8"));
  const source = upstreamSources.find((entry) => entry.includes(marker));
  if (!source) throw new Error(`missing upstream ERB marker: ${marker}`);
  return source;
}

function unsupportedInstructions(instructions: readonly KojoVmInstruction[]): KojoVmInstruction[] {
  return instructions.flatMap((instruction) => {
    const nested = instruction.kind === "if"
      ? [...unsupportedInstructions(instruction.then), ...unsupportedInstructions(instruction.otherwise)]
      : instruction.kind === "select" || instruction.kind === "string-select"
        ? [...instruction.cases.flatMap((entry) => unsupportedInstructions(entry.body)), ...unsupportedInstructions(instruction.defaultCase)]
        : instruction.kind === "for" || instruction.kind === "repeat"
          ? unsupportedInstructions(instruction.body)
          : instruction.kind === "try-call"
            ? unsupportedInstructions(instruction.fallback)
            : [];
    return instruction.kind === "unsupported" ? [instruction, ...nested] : nested;
  });
}

function allInstructions(instructions: readonly KojoVmInstruction[]): KojoVmInstruction[] {
  return instructions.flatMap((instruction) => {
    const nested = instruction.kind === "if"
      ? [...allInstructions(instruction.then), ...allInstructions(instruction.otherwise)]
      : instruction.kind === "select" || instruction.kind === "string-select"
        ? [...instruction.cases.flatMap((entry) => allInstructions(entry.body)), ...allInstructions(instruction.defaultCase)]
        : instruction.kind === "for" || instruction.kind === "repeat"
          ? allInstructions(instruction.body)
          : instruction.kind === "try-call"
            ? allInstructions(instruction.fallback)
            : [];
    return [instruction, ...nested];
  });
}

describe("KojoVM P1", () => {
  it("evaluates LIMIT as an inclusive numeric clamp", () => {
    const result = executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF LIMIT(-2, 0, 3) == 0 && LIMIT(4, 0, 3) == 3 && LIMIT(2, 0, 3) == 2
  PRINTFORMW clamp observed
ENDIF
`), "ENTRY");
    expect(result).toMatchObject({ status: "resolved", lines: ["clamp observed"] });
  });

  it("executes K42's real NAME_SET interaction atomically through confirmation", () => {
    const program = compileKojoVmProgram([
      upstreamSourceContaining("@ASK_YN"),
      upstreamSourceContaining("@CHARA_TEXT(L_TGT_ID"),
      upstreamSourceContaining("@NAME_SET_K42"),
      upstreamSourceContaining("@M_KOJO_ENCOUNTER_K42"),
    ].join("\n"));
    const next: GameState = {
      time: { tickValue: 600, dayIndex: 0, hourOfDay: 10 },
      master: { charaNum: 0, callName: "你", location: "神社:境内", state: emptyCharaSlotState() },
      charas: { 42: { charaNum: 42, callName: "果", location: "神社:境内", state: emptyCharaSlotState() } },
      flagStore: {}, tflagStore: {}, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
    };
    const rng = { next: () => 0.5, int: () => 0, pick: <T>(values: readonly T[]) => values[0]! };
    const initial = executeKojoVmInteractive(program, "M_KOJO_ENCOUNTER_K42", {
      ...createKojoVmGameStateHost({ state: next, target: 42, commandNo: 0, rng }),
    });
    expect(initial).toMatchObject({ status: "paused", pendingInput: { scope: "string-result" }, diagnostics: [] });
    const confirmation = initial.continuation!.resume("Alice");
    expect(confirmation).toMatchObject({
      status: "paused",
      pendingInput: { scope: "result", options: [{ label: "[0] 是", value: 0 }, { label: "[1] 否", value: 1 }] },
      diagnostics: [],
    });
    expect(confirmation.continuation!.resume(0)).toMatchObject({
      status: "resolved",
      diagnostics: [],
      writes: expect.arrayContaining([
        expect.objectContaining({ target: "CFLAG:1014", operation: "set", value: 1 }),
        expect.objectContaining({ kind: "string", target: "MASTERNAME:42", value: "Alice" }),
      ]),
    });
    const rejected = executeKojoVmInteractive(program, "M_KOJO_ENCOUNTER_K42", {
      ...createKojoVmGameStateHost({ state: next, target: 42, commandNo: 0, rng }),
    });
    const retry = rejected.continuation!.resume("果");
    expect(retry).toMatchObject({ status: "paused", pendingInput: { scope: "string-result" }, diagnostics: [] });
    expect(retry.continuation!.cancel()).toMatchObject({ status: "unsupported", lines: [], writes: [] });
  });

  it("binds function-header string parameters and defaults into the callee frame", () => {
    const program = compileKojoVmProgram(`
@ENTRY
CALL CHARA_TEXT, 42, "explicit", "w"
CALL ASK_YN
@CHARA_TEXT(ARG, ARGS, MODE = "l")
#DIMS MODE
SELECTCASE TOLOWER(MODE)
  CASE "w"
    PRINTFORMW %ARGS%
ENDSELECT
@ASK_YN(ARGS:0 = "yes", ARGS:1 = "no")
PRINTFORMW %ARGS:0%
PRINTFORMW %ARGS:1%
`);
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({
      status: "resolved", lines: ["explicit", "yes", "no"], diagnostics: [],
    });
  });

  it("applies Emuera case-insensitive STRCOUNT markers", () => {
    const result = executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF STRCOUNT("Aya", "(?i)aya") == 1
  PRINTFORMW matched
ENDIF
`), "ENTRY");
    expect(result).toMatchObject({ status: "resolved", lines: ["matched"] });
  });

  it("evaluates REPLACE and STRLENS in generic authored string validation", () => {
    const program = compileKojoVmProgram(`
@ENTRY
#DIMS DYNAMIC CLEAN
CLEAN '= REPLACE(ARGS, "(^[ 　]+|[ 　]+$)", "")
IF STRLENS(CLEAN) <= 3
  PRINTFORMW accepted
ENDIF
`);
    expect(executeKojoVm(program, "ENTRY", { stringArgs: ["  果  "] })).toMatchObject({
      status: "resolved", lines: ["accepted"], diagnostics: [],
    });
  });

  it("expands caller string variables in a nested function argument", () => {
    const program = compileKojoVmProgram(`
@ENTRY
#DIMS DYNAMIC NAME_RESULTS
NAME_RESULTS '= "Aya"
CALL DISPLAY, @"「%NAME_RESULTS%」"
@DISPLAY
PRINTFORMW %ARGS%
`);
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({ status: "resolved", lines: ["「Aya」"] });
  });

  it("accepts Emuera apostrophe assignment for RESULTS and LOCALS slots", () => {
    const program = compileKojoVmProgram(`
@ENTRY
RESULTS '= ""
LOCALS:1 '= "initial"
SIF RESULTS == ""
  RESULTS '= "selector"
SIF LOCALS:1 == "initial"
  LOCALS:1 '= RESULTS
PRINTFORMW %LOCALS:1%
RETURN 1
`);
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({
      status: "resolved", returnValue: 1, stringResults: ["selector"], lines: ["selector"], diagnostics: [],
    });
  });

  it("executes post-test DO/LOOP with BREAK and CONTINUE", () => {
    const program = compileKojoVmProgram(`
@ENTRY
#DIM DYNAMIC COUNT
DO
  COUNT = COUNT + 1
  SIF COUNT == 1
    CONTINUE
  IF COUNT == 2
    BREAK
  ENDIF
LOOP 1
RETURN COUNT
`);
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({ status: "resolved", returnValue: 2, diagnostics: [] });
  });
  it("executes an authored helper body through a static CALL without a character-specific adapter", () => {
    const program = compileKojoVmProgram(`
@M_KOJO_MESSAGE_COM_K59_300
CALL M_KOJO_MESSAGE_COM_K59_300_1
RETURN 7
@M_KOJO_MESSAGE_COM_K59_300_1
PRINTFORMW %CALLNAME:TARGET%说了句话。
RETURN
`, "koakuma.ERB");

    expect(executeKojoVm(program, "M_KOJO_MESSAGE_COM_K59_300")).toEqual({
      status: "resolved",
      lines: ["%CALLNAME:TARGET%说了句话。"],
      events: [{ text: "%CALLNAME:TARGET%说了句话。", form: "PRINTFORMW", location: { file: "koakuma.ERB", line: 6 } }],
      hostEvents: [],
      returnValue: 7,
      stringResults: [],
      diagnostics: [],
      writes: [],
    });
  });

  it("executes inclusive numeric SELECTCASE ranges alongside discrete values", () => {
    const program = compileKojoVmProgram(`
@ENTRY
SELECTCASE ARG
  CASE 1 TO 2, 4
    PRINTFORMW selected range
  CASEELSE
    PRINTFORMW default case
ENDSELECT
`);
    expect(executeKojoVm(program, "ENTRY", { args: [2] })).toMatchObject({ status: "resolved", lines: ["selected range"] });
    expect(executeKojoVm(program, "ENTRY", { args: [3] })).toMatchObject({ status: "resolved", lines: ["default case"] });
  });

  it("renders authored inline text conditions through the normal predicate and template scopes", () => {
    const program = compileKojoVmProgram(`
@ENTRY
PRINTFORMW prefix \\@ ARG == 1 ? selected {ARG} # fallback {ARG} \\@ suffix
`);
    expect(executeKojoVm(program, "ENTRY", { args: [1] })).toMatchObject({
      status: "resolved", lines: ["prefix selected 1 suffix"], diagnostics: [],
    });
    expect(executeKojoVm(program, "ENTRY", { args: [0] })).toMatchObject({
      status: "resolved", lines: ["prefix fallback 0 suffix"], diagnostics: [],
    });
  });

  it("compiles K30's original COUNTER inline text condition as typed text segments", () => {
    const program = compileKojoVmProgram(upstreamSourceContaining("@M_KOJO_MESSAGE_COUNTER_K30_51_1"));
    const instructions = program.functions.M_KOJO_MESSAGE_COUNTER_K30_51_1?.instructions ?? [];
    expect(allInstructions(instructions)).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: "emit",
        segments: expect.arrayContaining([expect.objectContaining({ kind: "conditional" })]),
      }),
    ]));
  });

  it("fails closed for malformed authored inline text conditions", () => {
    const result = executeKojoVm(compileKojoVmProgram(`
@ENTRY
PRINTFORMW prefix \\@ ARG == 1 ? selected # fallback
`), "ENTRY", { args: [1] });
    expect(result).toMatchObject({ status: "unsupported", lines: [] });
  });

  it("executes the project-wide HPH_PRINT text macro without importing its tool-library body", () => {
    const program = compileKojoVmProgram(`
@ENTRY
CALL HPH_PRINT, @"lineHPH BPB", "L"
`);
    expect(program.functions.ENTRY?.instructions).toMatchObject([{ kind: "hph-print" }]);
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({
      status: "resolved",
      events: [{ text: "line♥ ///", form: "PRINTL" }],
      diagnostics: [],
    });
  });

  it("keeps a parameterless DRAWLINE as a visible non-dialogue transcript separator", () => {
    expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
DRAWLINE
`), "ENTRY")).toMatchObject({
      status: "resolved",
      events: [{ text: "────────────────────────", form: "PRINTFORMDL" }],
    });
  });

  it("preserves REDRAW and CLEARLINE as transactional presentation events", () => {
    expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
REDRAW 0
CLEARLINE 2
`), "ENTRY")).toMatchObject({
      status: "resolved",
      hostEvents: [
        { kind: "host-call", name: "REDRAW", args: [0], stringArgs: [] },
        { kind: "host-call", name: "CLEARLINE", args: [2], stringArgs: [] },
      ],
    });
  });

  it("keeps CURRENTREDRAW and LINECOUNT inside VM presentation state", () => {
    expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
REDRAW 0
LOCAL = CURRENTREDRAW()
PRINTFORMW one line
RESULT = LINECOUNT
RETURN LOCAL * 10 + RESULT
`), "ENTRY")).toMatchObject({ status: "resolved", returnValue: 1, diagnostics: [] });
  });

  it("preserves SETCOLOR as a typed presentation event", () => {
    const result = executeKojoVm(compileKojoVmProgram(`
@ENTRY
SETCOLOR 0x337D5C
RESETCOLOR
`), "ENTRY");
    expect(result).toMatchObject({
      status: "resolved",
      hostEvents: [{ kind: "set-color", color: "0x337D5C" }, { kind: "reset-color" }],
    });
    expect(toKojoVmResolution(result, 1).hostEvents).toEqual([
      { kind: "host-call", name: "SETCOLOR", args: [], stringArgs: ["0x337D5C"] },
      { kind: "reset-color" },
    ]);
  });

  it("keeps GETCOLOR in the execution-local presentation state", () => {
    const result = executeKojoVm(compileKojoVmProgram(`
@ENTRY
LOCAL = GETCOLOR()
SETCOLOR 0x123456
RESULT = GETCOLOR()
SETCOLOR LOCAL
RETURN GETCOLOR()
`), "ENTRY");
    expect(result).toMatchObject({
      status: "resolved",
      returnValue: 0xFFFFFF,
      hostEvents: [
        { kind: "set-color", color: "0x123456" },
        { kind: "set-color", color: "0xFFFFFF" },
      ],
    });
    expect(result.stringResults).toEqual([]);
  });

  it("sets high frame bits without treating selector state as a GameState effect", () => {
    expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
SETBIT RESULT:1, 4
SETBIT RESULT:1, 40
RETURN RESULT:1
`), "ENTRY")).toMatchObject({
      status: "resolved", returnValue: 2 ** 4 + 2 ** 40, writes: [],
    });
  });

  it("keeps unresolved dynamic calls fail-closed instead of dropping them", () => {
    const program = compileKojoVmProgram(`
@ENTRY
PRINTFORMW should not display
TRYCALLFORM M_KOJO_K{UNKNOWN}
`);
    const result = executeKojoVm(program, "ENTRY");
    expect(result.status).toBe("unsupported");
    expect(result.lines).toEqual([]);
    expect(result.diagnostics[0]).toMatchObject({ code: "dynamic-call", location: { file: "<memory>", line: 4 } });
  });

  it("resolves CALLFORM templates through a generic runtime resolver", () => {
    const program = compileKojoVmProgram(`
@ENTRY
LOCAL = 2
CALLFORM HELPER_{LOCAL}
@HELPER_2
PRINTFORMW resolved dynamically
`);
    const result = executeKojoVm(program, "ENTRY", {
      resolveDynamicCall: ({ template, locals }) => template.replace("{LOCAL}", String(locals[0] ?? 0)),
    });
    expect(result).toMatchObject({ status: "resolved", lines: ["resolved dynamically"] });
  });

  it("collects a browser shard's static call closure without following dynamic or host calls", () => {
    const program = compileKojoVmProgram(`
@ENTRY
CALL LOCAL_HELPER
CALL DISPLAY_COM_IMAGE
CALLFORM M_KOJO_K{ARG}
@LOCAL_HELPER
CALL TRANSITIVE
@TRANSITIVE
PRINTFORMW retained
`);
    expect(collectKojoVmStaticClosure(program, ["ENTRY"], new Set(["DISPLAY_COM_IMAGE"])))
      .toEqual(["ENTRY", "LOCAL_HELPER", "TRANSITIVE"]);
  });

  it("keeps static expression helpers in a browser shard closure", () => {
    const program = compileKojoVmProgram(`
@ENTRY
IF PREDICATE_HELPER() == 1
  LOCAL = ARITHMETIC_HELPER() + 1
ENDIF
@PREDICATE_HELPER
RETURNF 1
@ARITHMETIC_HELPER
RETURNF 2
`);
    expect(collectKojoVmStaticClosure(program, ["ENTRY"]))
      .toEqual(["ARITHMETIC_HELPER", "ENTRY", "PREDICATE_HELPER"]);
  });

  it("uses function-local variables for nested IF control flow", () => {
    const program = compileKojoVmProgram(`
@ENTRY
LOCAL = 1
IF LOCAL
  PRINTFORMDW nested line
ELSE
  PRINTFORMDW wrong line
ENDIF
`);
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({ status: "resolved", lines: ["nested line"] });
  });

  it("executes declared Unicode numeric and string locals without treating undeclared names as host writes", () => {
    const program = compileKojoVmProgram(`
@ENTRY
#DIM 掀裙子
#DIMS 台詞
掀裙子 = 1
台詞' = "selected"
IF 掀裙子 == 1 && 台詞 == "selected"
  PRINTFORMW unicode locals
ENDIF
`);
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({ status: "resolved", lines: ["unicode locals"] });

    const undeclared = compileKojoVmProgram(`
@ENTRY
未宣言 = 1
`);
    expect(executeKojoVm(undeclared, "ENTRY")).toMatchObject({
      status: "unsupported",
      diagnostics: [expect.objectContaining({ code: "unsupported-statement" })],
    });
  });

  it("keeps fullwidth slash inside a namespaced symbol name", () => {
    const program = compileKojoVmProgram(`
@ENTRY
IF TALENT:MASTER:幼児／幼児退行
  PRINTFORMW infant route
ENDIF
`);
    expect(executeKojoVm(program, "ENTRY", {
      resolveNumberSymbol: ({ raw }) => raw === "TALENT:MASTER:幼児／幼児退行" ? 1 : null,
    })).toMatchObject({ status: "resolved", lines: ["infant route"] });
  });

  it("evaluates authored integer arithmetic without weakening unresolved host symbols", () => {
    const program = compileKojoVmProgram(`
@ENTRY
#DIM KOIBIT
KOIBIT = (DAY:0 - CFLAG:1004) % 31
IF KOIBIT == 1 && (5 | 2) == 7 && (7 & 3) == 3 && 8 / 3 == 2
  PRINTFORMW arithmetic branch
ENDIF
`);
    expect(executeKojoVm(program, "ENTRY", {
      resolveNumberSymbol: ({ raw }) => ({ "DAY:0": 94, "CFLAG:1004": 0 }[raw] ?? null),
    })).toMatchObject({ status: "resolved", lines: ["arithmetic branch"] });
    expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
LOCAL = 1 / 0
PRINTFORMW must not display
`), "ENTRY")).toMatchObject({ status: "unsupported", lines: [] });
  });

  it("evaluates STRCOUNT as an authored regex over explicit string host values", () => {
    const program = compileKojoVmProgram(`
@ENTRY
PRINTFORMW prefix
IF STRCOUNT(CSTR:TARGET:履歴, "3[0-9]{2}/") == 2
  PRINTFORMW regex selected
ENDIF
`);
    expect(executeKojoVm(program, "ENTRY", {
      resolveStringSymbol: ({ raw }) => raw === "CSTR:TARGET:履歴" ? "300/301/" : null,
    })).toMatchObject({ status: "resolved", lines: ["prefix", "regex selected"] });
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({ status: "unsupported", lines: [] });
    expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF STRCOUNT("value", "[")
  PRINTFORMW must not display
ENDIF
    `), "ENTRY")).toMatchObject({ status: "unsupported", lines: [] });
  });

  it("evaluates authored functions used inside numeric predicates without a character adapter", () => {
    const program = compileKojoVmProgram(`
@ENTRY
IF CHAPTER_今何章？_K31(3, "route") == 6
  PRINTFORMW expression selected
ENDIF
@CHAPTER_今何章？_K31
IF ARG == 3 && ARGS == "route"
  RETURN 6
ENDIF
RETURN 0
`);
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({ status: "resolved", lines: ["expression selected"] });
  });

  it("compiles K31's authored expression helper as a function call", () => {
    const program = compileKojoVmProgram(upstreamSourceContaining("CHAPTER_今何章？_K31() == 6"), "M_KOJO_K31_日常系コマンド.ERB");
    const predicate = allInstructions(Object.values(program.functions).flatMap((fn) => fn.instructions))
      .find((instruction): instruction is Extract<KojoVmInstruction, { kind: "if" }> => instruction.kind === "if"
        && instruction.predicate.kind === "compare"
        && instruction.predicate.left.kind === "call-expression"
        && instruction.predicate.left.target === "CHAPTER_今何章？_K31");
    expect(predicate?.predicate).toMatchObject({
      kind: "compare",
      left: { kind: "call-expression", target: "CHAPTER_今何章？_K31" },
    });
  });

  it("compiles K42's authored arithmetic local instead of dropping the whole helper", () => {
    const program = compileKojoVmProgram(upstreamSourceContaining("@M_KOJO_MESSAGE_COM_K42_300_1"), "M_KOJO_K42_日常系コマンド.ERB");
    const helper = program.functions.M_KOJO_MESSAGE_COM_K42_300_1;
    const assignment = allInstructions(helper?.instructions ?? []).find((instruction) => instruction.location.line === 40);
    expect(assignment).toMatchObject({
      kind: "number-variable-set",
      name: "KOIBIT",
      value: { kind: "binary", op: "-" },
    });
  });

  it("executes the real K42 COMMAND 300 helper through Unicode locals, arithmetic, and calendar state", () => {
    const program = compileKojoVmProgram(upstreamSourceContaining("@M_KOJO_MESSAGE_COM_K42_300_1"), "M_KOJO_K42_日常系コマンド.ERB");
    const state: GameState = {
      time: { tickValue: 480, dayIndex: 0, hourOfDay: 8, season: 1, date: 1 },
      master: { charaNum: 0, location: "神社", state: emptyCharaSlotState() },
      charas: { 42: { charaNum: 42, location: "神社", state: emptyCharaSlotState() } },
      flagStore: {}, money: 99999, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
    };
    const rng = { next: () => 0, int: () => 0, pick: <T>(values: readonly T[]) => values[0]! };
    const result = executeKojoVm(program, "M_KOJO_MESSAGE_COM_K42_300", {
      ...createKojoVmGameStateHost({ state, target: 42, commandNo: 300, rng }),
    });
    expect(result.status).toBe("resolved");
    expect(result.lines).toContain("「变得有春天的感觉了呢。在樱花飘落的时候、吃团子也很棒哟—」");
  });

  it("stages FIRSTTIME through the shared memory authority without committing a failed or probe route", () => {
    const program = compileKojoVmProgram(`
@ENTRY
IF FIRSTTIME(SELECTCOM)
  PRINTFORMW first route
ELSE
  PRINTFORMW repeat route
ENDIF
`);
    const state: GameState = {
      time: { tickValue: 480, dayIndex: 0, hourOfDay: 8 },
      master: { charaNum: 0, location: "神社", state: emptyCharaSlotState() },
      charas: { 1: { charaNum: 1, location: "神社", state: emptyCharaSlotState() } },
      flagStore: {}, money: 99999, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
    };
    const rng = { next: () => 0, int: () => 0, pick: <T>(values: readonly T[]) => values[0]! };
    const first = executeKojoVm(program, "ENTRY", createKojoVmGameStateHost({ state, target: 1, commandNo: 300, rng }));
    expect(first).toMatchObject({ status: "resolved", lines: ["first route"], writes: [{ kind: "memory", memory: "FIRSTTIME", charaNum: 1, key: "SELECTCOM:300" }] });
    expect(state.kojoMemory).toBeUndefined();
    const committed = applyKojoEffects(state, mapKojoVmWritesToEffects(first.writes, 1).effects);
    expect(executeKojoVm(program, "ENTRY", createKojoVmGameStateHost({ state: committed, target: 1, commandNo: 300, rng })))
      .toMatchObject({ status: "resolved", lines: ["repeat route"], writes: [] });
    expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF FIRSTTIME(SELECTCOM, 1, -1)
  PRINTFORMW master query
ENDIF
`), "ENTRY", createKojoVmGameStateHost({ state, target: 1, commandNo: 300, rng })))
      .toMatchObject({ status: "resolved", lines: ["master query"], writes: [] });
  });

  it("executes Eiki's real COMMAND 300 entry through the CSTR-memory bridge", async () => {
    const state: GameState = {
      time: { tickValue: 480, dayIndex: 0, hourOfDay: 8, season: 1, date: 1 },
      master: { charaNum: 0, location: "神社", state: emptyCharaSlotState() },
      charas: { 30: { charaNum: 30, location: "神社", state: emptyCharaSlotState() } },
      flagStore: { 0: 1 }, tflagStore: {}, money: 99999, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
    };
    const rng = { next: () => 0.5, int: () => 0, pick: <T>(values: readonly T[]) => values[0]! };
    const project = await loadKojoVmProject(upstreamErbRoot);
    const result = executeKojoVm(project.program, "M_KOJO_MESSAGE_COM_K30_300", {
      ...createKojoVmGameStateHost({ state, target: 30, commandNo: 300, rng }),
    });
    expect(result.diagnostics).toEqual([]);
    expect(result).toMatchObject({ status: "resolved" });
    expect(result.lines.length).toBeGreaterThan(0);
  }, 60_000);

  it("isolates numeric ARG, LOCAL, and RESULT slots for every call frame", () => {
    const program = compileKojoVmProgram(`
@ENTRY
LOCAL = 3
CALL CHILD(LOCAL, ARG:1)
RESULT = ARG:1
RETURN RESULT
@CHILD
IF ARG == 3 && ARG:1 == 7
  LOCAL:1 = ARG:1
  RETURN LOCAL:1
ENDIF
PRINTFORMW wrong branch
`);
    const result = executeKojoVm(program, "ENTRY", { args: [99, 7] });
    expect(result).toMatchObject({ status: "resolved", returnValue: 7, lines: [] });
  });

  it("selects only the matching numeric SELECTCASE branch", () => {
    const program = compileKojoVmProgram(`
@ENTRY
SELECTCASE ARG
  CASE 1, 2
    PRINTFORMW shared branch
  CASE 3
    PRINTFORMW selected branch
  CASEELSE
    PRINTFORMW fallback branch
ENDSELECT
`);
    expect(executeKojoVm(program, "ENTRY", { args: [3] })).toMatchObject({ lines: ["selected branch"] });
    expect(executeKojoVm(program, "ENTRY", { args: [9] })).toMatchObject({ lines: ["fallback branch"] });
  });

  it("selects a string dispatcher category and leaves other cases unexecuted", () => {
    const program = compileKojoVmProgram(`
@DISPATCH
SELECTCASE ARGS
  CASE "COMMAND"
    PRINTFORMW command branch
  CASE "EVENT"
    PRINTFORMW event branch
  CASEELSE
    PRINTFORMW fallback branch
ENDSELECT
`);
    expect(executeKojoVm(program, "DISPATCH", { stringArgs: ["COMMAND"] })).toMatchObject({ lines: ["command branch"] });
    expect(executeKojoVm(program, "DISPATCH", { stringArgs: ["UNKNOWN"] })).toMatchObject({ lines: ["fallback branch"] });
  });

  it("evaluates GROUPMATCH predicates for both dispatcher strings and numeric guards", () => {
    const program = compileKojoVmProgram(`
@ENTRY
IF GROUPMATCH(ARGS, "COMMAND", "EVENT") && GROUPMATCH(ARG, 3, 7)
  PRINTFORMW selected
ENDIF
`);
    expect(executeKojoVm(program, "ENTRY", { args: [7], stringArgs: ["COMMAND"] })).toMatchObject({ lines: ["selected"] });
    expect(executeKojoVm(program, "ENTRY", { args: [8], stringArgs: ["COMMAND"] })).toMatchObject({ lines: [] });
  });

  it("compiles the upstream KOJO_MESSAGE_SEND categories as a string SELECTCASE", () => {
    const dispatcher = path.resolve(
      testDir,
      "../../../..",
      "eratw-sub-modding-main",
      "ERB",
      "口上・メッセージ関連",
      "KOJO_MESSAGE.ERB",
    );
    const program = compileKojoVmProgram(readFileSync(dispatcher, "utf-8"), "KOJO_MESSAGE.ERB");
    const selection = program.functions.KOJO_MESSAGE_SEND?.instructions.find((instruction) => instruction.kind === "string-select");
    expect(selection).toMatchObject({ kind: "string-select", selector: { kind: "slot", scope: "args", index: 0 } });
    expect(selection?.kind === "string-select" && selection.cases.flatMap((entry) => entry.values)).toContain("COMMAND");
  });

  it("compiles the real KOJO_MESSAGE_SEND COMMAND case without unsupported IR", () => {
    const dispatcher = upstreamSourceContaining("@KOJO_MESSAGE_SEND(");
    const program = compileKojoVmProgram(dispatcher, "KOJO_MESSAGE.ERB");
    const selection = program.functions.KOJO_MESSAGE_SEND?.instructions.find((instruction) => instruction.kind === "string-select");
    const command = selection?.kind === "string-select" ? selection.cases.find((entry) => entry.values.includes("COMMAND")) : undefined;
    expect(command).toBeDefined();
    expect(unsupportedInstructions(command?.body ?? [])).toEqual([]);
  });

  it("runs bounded ascending and descending FOR LOCAL loops", () => {
    const program = compileKojoVmProgram(`
@UP
FOR LOCAL, 1, 3
  IF LOCAL == 2
    PRINTFORMW middle
  ENDIF
NEXT
@DOWN
FOR LOCAL:1, 3, 1, -1
  IF LOCAL:1 == 1
    PRINTFORMW last
  ENDIF
NEXT
`);
    expect(executeKojoVm(program, "UP")).toMatchObject({ status: "resolved", lines: ["middle"] });
    expect(executeKojoVm(program, "DOWN")).toMatchObject({ status: "resolved", lines: ["last"] });
  });

  it("runs condition-form FOR loops over implicit named locals with compound updates", () => {
    const program = compileKojoVmProgram(`
@ENTRY
#DIM TOTAL = 0
FOR i, 3, i < 0, -1
  TOTAL += i
NEXT
IF TOTAL == 6
  PRINTFORMW named loop completed
ENDIF
`);
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({
      status: "resolved",
      diagnostics: [],
      lines: ["named loop completed"],
    });
  });

  it("supports VARSET for current call-frame slots and declared locals", () => {
    const program = compileKojoVmProgram(`
@ENTRY
#DIM DYNAMIC COUNT = 3
#DIMS DYNAMIC LABEL
LOCAL = 3
LOCALS = "before"
LABEL '= "before"
VARSET LOCAL
VARSET LOCALS
VARSET COUNT
VARSET LABEL
IF !LOCAL && LOCALS == "" && !COUNT && LABEL == ""
  PRINTFORMW cleared
ENDIF
`);
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({ status: "resolved", lines: ["cleared"] });
    expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
VARSET UNDECLARED
PRINTFORMW must not run
`), "ENTRY")).toMatchObject({ status: "unsupported", lines: [] });
  });

  it("runs REPEAT exactly its evaluated non-negative count", () => {
    const program = compileKojoVmProgram(`
@ENTRY
REPEAT ARG
  PRINTFORMW repeated
REND
`);
    expect(executeKojoVm(program, "ENTRY", { args: [3] })).toMatchObject({
      status: "resolved", lines: ["repeated", "repeated", "repeated"],
    });
    expect(executeKojoVm(program, "ENTRY", { args: [-1] })).toMatchObject({ status: "unsupported", lines: [] });
  });

  it("executes a static GOTO across nested control flow and preserves its source label", () => {
    const program = compileKojoVmProgram(`
@ENTRY
PRINTFORMW before jump
IF ARG
  GOTO common_tail
  PRINTFORMW must not display
ELSE
  PRINTFORMW must not display either
ENDIF
$common_tail
PRINTFORMW after jump
RETURN 7
`);
    expect(program.functions.ENTRY?.labels.common_tail).toBeDefined();
    expect(executeKojoVm(program, "ENTRY", { args: [1] })).toMatchObject({
      status: "resolved", lines: ["before jump", "after jump"], returnValue: 7,
    });
  });

  it("fails closed when a static GOTO target has no root-level label", () => {
    const result = executeKojoVm(compileKojoVmProgram(`
@ENTRY
PRINTFORMW must roll back
GOTO missing_label
`), "ENTRY");
    expect(result).toMatchObject({ status: "unsupported", lines: [], writes: [] });
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ detail: "unresolved GOTO label: missing_label" }));
  });

  it("excludes SKIPSTART blocks from both callable functions and GOTO labels", () => {
    const program = compileKojoVmProgram(`
[SKIPSTART]
@SKIPPED
GOTO skipped_tail
skipped_tail
PRINTFORMW must not exist
[SKIPEND]
@ENTRY
GOTO active_tail
active_tail
PRINTFORMW active route
`);
    expect(program.functions.SKIPPED).toBeUndefined();
    expect(program.functions.ENTRY?.labels).toEqual(expect.objectContaining({ active_tail: expect.any(Array) }));
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({ status: "resolved", lines: ["active route"] });
  });

  it("compiles LOCAL and RESULT increment syntax as frame-local arithmetic", () => {
    const result = executeKojoVm(compileKojoVmProgram(`
@ENTRY
LOCAL = 2
LOCAL ++
LOCAL --
RESULT = 4
RESULT ++
IF LOCAL == 2 && RESULT == 5
  PRINTFORMW incremented
ENDIF
`), "ENTRY");
    expect(result).toMatchObject({ status: "resolved", lines: ["incremented"] });
  });

  it("routes function-style RAND through the deterministic numeric host", () => {
    const result = executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF RAND(3) == 1
  PRINTFORMW selected random branch
ENDIF
`), "ENTRY", { resolveNumberSymbol: ({ raw }) => raw === "RAND:3" ? 1 : null });
    expect(result).toMatchObject({ status: "resolved", lines: ["selected random branch"] });
  });

  it("does not let an unsupported nested control block close its enclosing IF", () => {
    const program = compileKojoVmProgram(`
@ENTRY
LOCAL = 0
IF LOCAL
  IF TCVAR:302
    PRINTFORMW must remain gated
  ENDIF
  PRINTFORMW must remain gated too
ENDIF
PRINTFORMW visible tail
`);
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({ status: "resolved", lines: ["visible tail"] });
  });

  it("delegates non-frame numeric symbols to an explicit host resolver", () => {
    const program = compileKojoVmProgram(`
@ENTRY
IF TALENT:恋慕 && TCVAR:302 == 0
  LOCAL = RAND:6
  IF LOCAL == 4
    PRINTFORMW resolved host values
  ENDIF
ENDIF
`);
    const resolver = ({ raw }: { raw: string }) => ({ "TALENT:恋慕": 1, "TCVAR:302": 0, "RAND:6": 4 }[raw] ?? null);
    expect(executeKojoVm(program, "ENTRY", { resolveNumberSymbol: resolver })).toMatchObject({
      status: "resolved", lines: ["resolved host values"],
    });
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({ status: "unsupported", lines: [] });
  });

  it("keeps ELSEIF branches mutually exclusive and attached to their IF chain", () => {
    const program = compileKojoVmProgram(`
@ENTRY
IF ARG == 1
  PRINTFORMW first
ELSEIF ARG == 2
  PRINTFORMW second
ELSE
  PRINTFORMW fallback
ENDIF
`);
    expect(executeKojoVm(program, "ENTRY", { args: [2] })).toMatchObject({ lines: ["second"] });
    expect(executeKojoVm(program, "ENTRY", { args: [9] })).toMatchObject({ lines: ["fallback"] });
  });

  it("stages state writes for later commit and rolls them back with failed output", () => {
    const program = compileKojoVmProgram(`
@SUCCESS
CFLAG:TARGET:会話 = 3
IF CFLAG:TARGET:会話 == 3
  PRINTFORMW staged value is readable
ENDIF
@FAILED
CFLAG:TARGET:会話 = 4
PRINTFORMW must roll back
CALL MISSING
`);
    const overlayResolver = ({ raw, writes }: { raw: string; writes: readonly { target: string; value: number }[] }) => {
      return writes.findLast((write) => write.target === raw)?.value ?? 0;
    };
    const success = executeKojoVm(program, "SUCCESS", { resolveNumberSymbol: overlayResolver });
    expect(success).toMatchObject({ status: "resolved", lines: ["staged value is readable"] });
    expect(success.writes).toEqual([expect.objectContaining({ target: "CFLAG:TARGET:会話", value: 3 })]);
    expect(executeKojoVm(program, "FAILED")).toMatchObject({ status: "unsupported", lines: [], writes: [] });
  });

  it("maps staged writes through the existing KojoStagedEffect contract atomically", () => {
    const writes = [
      { target: "CFLAG:TARGET:現在位置", operation: "set" as const, value: 33, location: { file: "test.ERB", line: 4 } },
      { target: "BASE:MASTER:勃起", operation: "set" as const, value: 1000, location: { file: "test.ERB", line: 5 } },
      { target: "MAXBASE:TARGET:体力", operation: "add" as const, value: 50, location: { file: "test.ERB", line: 6 } },
      { target: "PALAM:TARGET:潤滑", operation: "add" as const, value: 500, location: { file: "test.ERB", line: 7 } },
      { target: "MONEY", operation: "add" as const, value: 25, location: { file: "test.ERB", line: 8 } },
      { target: "ITEM:プレイマット", operation: "add" as const, value: 1, location: { file: "test.ERB", line: 9 } },
      { target: "JUEL:TARGET:快Ｃ", operation: "add" as const, value: 10, location: { file: "test.ERB", line: 10 } },
    ];
    const mapped = mapKojoVmWritesToEffects(writes, 120);
    expect(mapped.unsupportedWrites).toEqual([]);
    expect(mapped.effects[0]).toMatchObject({ kind: "set", target: { ns: "CFLAG", scope: 120 }, value: 33, line: 4 });
    expect(mapped.effects).toEqual(expect.arrayContaining([
      expect.objectContaining({ target: expect.objectContaining({ ns: "BASE", scope: 0 }), value: 1000 }),
      expect.objectContaining({ target: expect.objectContaining({ ns: "MAXBASE", scope: 120 }), value: 50 }),
      expect.objectContaining({ target: expect.objectContaining({ ns: "PALAM", scope: 120 }), value: 500 }),
      expect.objectContaining({ target: expect.objectContaining({ ns: "MONEY", scope: "GLOBAL", id: 0 }), value: 25 }),
      expect.objectContaining({ target: expect.objectContaining({ ns: "ITEM", scope: "GLOBAL" }), value: 1 }),
      expect.objectContaining({ target: expect.objectContaining({ ns: "JUEL", scope: 120 }), value: 10 }),
    ]));
    expect(mapKojoVmWritesToEffects([...writes, { target: "UNKNOWN:bad", operation: "set" as const, value: 1, location: { file: "test.ERB", line: 8 } }], 120)).toMatchObject({
      effects: [], unsupportedWrites: ["UNKNOWN:bad: unsupported namespace"],
    });
    const initial: GameState = {
      time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
      master: { charaNum: 0, location: "神社", state: emptyCharaSlotState() },
      charas: { 120: { charaNum: 120, location: "神社", state: emptyCharaSlotState() } },
      flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
    };
    const committed = applyKojoEffects(initial, mapped.effects);
    expect(committed.master.state.BASE).toMatchObject({ 5: 1000 });
    expect(committed.charas[120]!.state.MAXBASE).toMatchObject({ 0: 50 });
    expect(committed.charas[120]!.state.PALAM).toMatchObject({ 9: 500 });
    expect(committed.money).toBe(25);
    expect(committed.items).toMatchObject({ 20: 1 });
    expect(committed.charas[120]!.state.JUEL).toMatchObject({ 0: 10 });
  });

  it("stages namespace SETBIT and CLEARBIT through authoritative bit effects", () => {
    const result = executeKojoVm(compileKojoVmProgram(`
@ENTRY
SETBIT CFLAG:TARGET:現在位置, 3
CLEARBIT CFLAG:TARGET:現在位置, 1
`), "ENTRY");
    expect(result).toMatchObject({
      status: "resolved",
      writes: [
        expect.objectContaining({ target: "CFLAG:TARGET:現在位置", operation: "set-bit", value: 3 }),
        expect.objectContaining({ target: "CFLAG:TARGET:現在位置", operation: "clear-bit", value: 1 }),
      ],
    });
    const mapped = mapKojoVmWritesToEffects(result.writes, 120);
    expect(mapped).toMatchObject({ unsupportedWrites: [], effects: [expect.objectContaining({ kind: "set-bit" }), expect.objectContaining({ kind: "clear-bit" })] });
    const initial: GameState = {
      time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
      master: { charaNum: 0, location: "神社", state: emptyCharaSlotState() },
      charas: { 120: { charaNum: 120, location: "神社", state: emptyCharaSlotState() } },
      flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
    };
    expect(Object.values(applyKojoEffects(initial, mapped.effects).charas[120]!.state.CFLAG)).toContain(8);
  });

  it("converts successful VM output and writes to the shared KojoResolution contract", () => {
    const program = compileKojoVmProgram(`
@ENTRY
CFLAG:TARGET:現在位置 = 33
PRINTFORMDW structured output
`);
    const resolution = toKojoVmResolution(executeKojoVm(program, "ENTRY"), 120);
    expect(resolution).toMatchObject({ status: "resolved", lines: [{ text: "structured output", form: "PRINTFORMDW" }] });
    expect(resolution.effects).toHaveLength(1);
  });

  it("records completed empty VM frames for router-level authored-route classification", () => {
    const program = compileKojoVmProgram(`
@EMPTY_TEMPLATE
RETURN 1
@GATED_ROUTE
RETURN 0
`);
    const empty = executeKojoVm(program, "EMPTY_TEMPLATE");
    expect(empty.functionReturns).toEqual([{ name: "EMPTY_TEMPLATE", returnValue: 1 }]);
    expect(toKojoVmResolution(empty, 28)).toMatchObject({
      status: "gated", lines: [], effects: [], diagnostics: [],
    });
    expect(toKojoVmResolution(executeKojoVm(program, "GATED_ROUTE"), 17)).toMatchObject({
      status: "gated", lines: [], effects: [], diagnostics: [],
    });
  });

  it("routes commands by the original variant naming rule without a character adapter", () => {
    const program = compileKojoVmProgram(`
@M_KOJO_MESSAGE_COM_K59_00
PRINTFORMW default fallback
@M_KOJO_YURI_MESSAGE_COM_K59_300
PRINTFORMW selected variant
`);
    expect(kojoVmCommandFunctionName({ charaNum: 59, commandNo: 300, variantSuffix: "_YURI" }))
      .toBe("M_KOJO_YURI_MESSAGE_COM_K59_300");
    expect(resolveKojoVmCommand(program, { charaNum: 59, commandNo: 300, variantSuffix: "_YURI" }))
      .toMatchObject({ status: "resolved", lines: [{ text: "selected variant" }] });
    expect(resolveKojoVmCommand(program, { charaNum: 59, commandNo: 301 }))
      .toMatchObject({ status: "resolved", lines: [{ text: "default fallback" }] });
    expect(resolveKojoVmCommand(program, { charaNum: 60, commandNo: 300 }).status).toBe("not-authored");
  });

  it("propagates RESULT and RESULTS through calls for the upstream selector route", () => {
    const program = compileKojoVmProgram(`
@M_KOJO_K59
RESULTS =
RETURN 1
@M_KOJO_K59_2
RESULTS = _YURI
RETURN 1
@M_KOJO_MESSAGE_COM_K59_300
PRINTFORMW default route
@M_KOJO_YURI_MESSAGE_COM_K59_300
PRINTFORMW selected route
@PARENT
CALL M_KOJO_K59_2
RETURN RESULT
`);
    expect(executeKojoVm(program, "PARENT")).toMatchObject({ returnValue: 1, stringResults: ["_YURI"] });
    expect(resolveKojoVmSelectedCommand(program, { charaNum: 59, commandNo: 300, selector: 2 }))
      .toMatchObject({ status: "resolved", lines: [{ text: "selected route" }] });
    expect(resolveKojoVmSelectedCommand(program, { charaNum: 59, commandNo: 300 }))
      .toMatchObject({ status: "resolved", lines: [{ text: "default route" }] });
    expect(resolveKojoVmSelectedCommand(program, { charaNum: 59, commandNo: 300, selector: 9 }).status).toBe("not-authored");
  });

  it("resolves original COMMAND-style string and numeric CALLFORM templates without a route adapter", () => {
    const program = compileKojoVmProgram(`
@DISPATCH
#DIMS DYNAMIC KOJO_NAME
RESULTS = _YURI
KOJO_NAME '= RESULTS
LOCALS = COM
LOCAL = 300
TRYCALLFORM M_KOJO%KOJO_NAME%_MESSAGE_%LOCALS%_K{NO:TARGET}_{LOCAL}(LOCAL, LOCALS)
RETURN RESULT
@M_KOJO_YURI_MESSAGE_COM_K59_300
RESULTS = ARGS
IF ARG == 300
  PRINTFORMW dynamic dispatcher route
ENDIF
RETURN 1
`);
    expect(executeKojoVm(program, "DISPATCH", {
      resolveNumberSymbol: ({ raw }) => raw === "NO:TARGET" ? 59 : null,
    })).toMatchObject({
      status: "resolved",
      returnValue: 1,
      stringResults: ["COM"],
      lines: ["dynamic dispatcher route"],
    });
  });

  it("executes upstream-style SIF string comparisons without leaking the guarded statement", () => {
    const program = compileKojoVmProgram(`
@ACTIVE
RESULTS =
SIF RESULTS == ""
  RESULTS = 初始
SIF RESULTS:1 == ""
  RESULTS:1 = fallback
SIF RESULTS != "初始"
  PRINTFORMW must not display
RETURN 1
`);
    expect(executeKojoVm(program, "ACTIVE")).toMatchObject({
      status: "resolved",
      stringResults: ["初始", "fallback"],
      lines: [],
    });
  });

  it("keeps declared numeric dispatcher variables isolated to their ERB call frame", () => {
    const program = compileKojoVmProgram(`
@ENTRY
#DIM DYNAMIC KOJO_VALID
KOJO_VALID = 1
CALL CHILD
IF KOJO_VALID
  PRINTFORMW caller value preserved
ENDIF
@CHILD
#DIM DYNAMIC KOJO_VALID
KOJO_VALID = 0
IF !KOJO_VALID
  PRINTFORMW child value isolated
ENDIF
RETURN 1
`);
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({
      status: "resolved",
      lines: ["child value isolated", "caller value preserved"],
    });
  });

  it("keeps host-symbol writes in the VM overlay and evaluates parenthesized OR predicates", () => {
    const program = compileKojoVmProgram(`
@ENTRY
TARGET = ARG
IF (TARGET == 59 && FLAG:gate == 0) || TARGET == 60
  PRINTFORMW selected target
ENDIF
CALL CHILD
IF TARGET == 59
  PRINTFORMW overlay survives calls
ENDIF
@CHILD
IF TARGET == 59
  PRINTFORMW child observes target
ENDIF
`);
    const seenSymbols: Record<string, number>[] = [];
    expect(executeKojoVm(program, "ENTRY", {
      args: [59],
      resolveNumberSymbol: ({ raw, numberSymbols }) => {
        seenSymbols.push({ ...numberSymbols });
        return raw === "FLAG:gate" ? 0 : null;
      },
    })).toMatchObject({
      status: "resolved",
      lines: ["selected target", "child observes target", "overlay survives calls"],
    });
    expect(seenSymbols.some((symbols) => symbols.TARGET === 59)).toBe(true);
  });

  it("evaluates declared constants and GETBIT for dispatcher-style result flags", () => {
    const program = compileKojoVmProgram(`
@ENTRY
#DIM CONST 拦截器未激活 = -1
#DIM DYNAMIC SKIP_MESSAGE
#DIM DYNAMIC SKIP_KOJO
RESULT = 拦截器未激活
IF RESULT == 拦截器未激活
  RESULT = 3
ENDIF
SKIP_MESSAGE = GETBIT(RESULT, 0)
SKIP_KOJO = GETBIT(RESULT, 1)
IF SKIP_MESSAGE && SKIP_KOJO
  PRINTFORMW both skip flags set
ENDIF
`);
    expect(executeKojoVm(program, "ENTRY")).toMatchObject({
      status: "resolved",
      lines: ["both skip flags set"],
    });
  });

  it("preserves RESETCOLOR as a structured host event and rolls it back on failure", () => {
    const program = compileKojoVmProgram(`
@SUCCESS
PRINTFORMW before reset
RESETCOLOR
@FAILED
RESETCOLOR
CALL MISSING
`);
    expect(executeKojoVm(program, "SUCCESS")).toMatchObject({
      status: "resolved",
      lines: ["before reset"],
      hostEvents: [{ kind: "reset-color", location: { file: "<memory>", line: 4 } }],
    });
    expect(executeKojoVm(program, "FAILED")).toMatchObject({
      status: "unsupported",
      hostEvents: [],
      lines: [],
    });
  });

  it("executes only explicitly registered host capabilities and rolls their events back on failure", () => {
    const program = compileKojoVmProgram(`
@SUCCESS
CALL DISPLAY_COM_IMAGE(ARG)
RETURN RESULT
@FAILED
CALL DISPLAY_COM_IMAGE(ARG)
CALL MISSING
`);
    const hostCapabilities = {
      DISPLAY_COM_IMAGE: ({ args }: { args: readonly number[] }) => ({ returnValue: args[0] ?? 0 }),
    };
    expect(executeKojoVm(program, "SUCCESS", { args: [300], hostCapabilities })).toMatchObject({
      status: "resolved",
      returnValue: 300,
      hostEvents: [{ kind: "host-call", name: "DISPLAY_COM_IMAGE", args: [300], stringArgs: [] }],
    });
    expect(executeKojoVm(program, "FAILED", { args: [300], hostCapabilities })).toMatchObject({
      status: "unsupported",
      hostEvents: [],
      lines: [],
    });
    expect(executeKojoVm(program, "SUCCESS", { args: [300] })).toMatchObject({ status: "unsupported", hostEvents: [] });
  });

  it("commits structured lines returned by a host capability and rolls them back on failure", () => {
    const program = compileKojoVmProgram(`
@SUCCESS
CALL CHARA_TEXT, 42, "authored helper", "w"
RETURN 1
@FAILED
CALL CHARA_TEXT, 42, "discarded helper", "w"
CALL MISSING
`);
    const hostCapabilities = {
      CHARA_TEXT: ({ stringArgs, location }: { stringArgs: readonly string[]; location: { file: string; line: number } }) => ({
        lines: [{ text: stringArgs[0] ?? "", form: "PRINTFORMW" as const, location }],
      }),
    };
    expect(executeKojoVm(program, "SUCCESS", { hostCapabilities })).toMatchObject({
      status: "resolved",
      lines: ["authored helper"],
      events: [{ text: "authored helper", form: "PRINTFORMW" }],
    });
    expect(executeKojoVm(program, "FAILED", { hostCapabilities })).toMatchObject({
      status: "unsupported", lines: [], events: [], hostEvents: [],
    });
  });

  it("executes the upstream KOJO_ACTIVE_INFO selector function through its dynamic helper", () => {
    const commonKojo = path.resolve(
      testDir,
      "../../../..",
      "eratw-sub-modding-main",
      "ERB",
      "口上・メッセージ関連",
      "COMMON_KOJO.ERB",
    );
    const program = compileKojoVmProgram(`${readFileSync(commonKojo, "utf-8")}
@M_KOJO_K59_2
RESULTS = _YURI
RETURN 1
`, "COMMON_KOJO.ERB");
    expect(executeKojoVm(program, "KOJO_ACTIVE_INFO", {
      args: [59],
      resolveNumberSymbol: ({ raw }) => raw === "CFLAG:ARG:口上セレクタ" ? 2 : raw === "NO:ARG" ? 59 : null,
    })).toMatchObject({
      status: "resolved",
      returnValue: 1,
      stringResults: ["_YURI", "初始"],
      lines: [],
    });
  });

  it("treats missing optional calls as no-op but fails a required call atomically", () => {
    const program = compileKojoVmProgram(`
@OPTIONAL
TRYCALL OPTIONAL_HELPER
PRINTFORMW optional works
@REQUIRED
PRINTFORMW must not display
CALL REQUIRED_HELPER
`);
    expect(executeKojoVm(program, "OPTIONAL").status).toBe("resolved");
    const required = executeKojoVm(program, "REQUIRED");
    expect(required).toMatchObject({ status: "unsupported", lines: [] });
    expect(required.diagnostics[0]).toMatchObject({ code: "missing-function", detail: "REQUIRED_HELPER" });
  });

  it("runs an authored CATCH fallback after a missing TRYCCALLFORM without retaining primary effects", () => {
    const program = compileKojoVmProgram(`
@RECOVER
PRINTFORMW before fallback
TRYCCALLFORM MISSING_HELPER
CATCH
  CFLAG:TARGET:現在位置 = 33
  PRINTFORMW fallback route
ENDCATCH
@PRIMARY
TRYCCALLFORM AVAILABLE_HELPER
CATCH
  PRINTFORMW must not display
ENDCATCH
@AVAILABLE_HELPER
PRINTFORMW primary route
RETURN 1
`);
    expect(executeKojoVm(program, "RECOVER")).toMatchObject({
      status: "resolved",
      lines: ["before fallback", "fallback route"],
      writes: [expect.objectContaining({ target: "CFLAG:TARGET:現在位置", value: 33 })],
      diagnostics: [],
    });
    expect(executeKojoVm(program, "PRIMARY")).toMatchObject({
      status: "resolved",
      lines: ["primary route"],
      diagnostics: [],
    });
  });

  it("preserves the real K59 COM300 entry-to-helper call edge from upstream", () => {
    const upstream = path.resolve(
      testDir,
      "../../../..",
      "eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/059 Koakuma [小悪魔]/小悪魔/M_KOJO_K59_日常系コマンド.ERB",
    );
    const program = compileKojoVmProgram(readFileSync(upstream, "utf-8"), "K59.ERB");
    const entry = program.functions.M_KOJO_MESSAGE_COM_K59_300;
    expect(entry?.instructions[0]).toMatchObject({
      kind: "call",
      target: "M_KOJO_MESSAGE_COM_K59_300_1",
      optional: false,
    });
    expect(program.functions.M_KOJO_MESSAGE_COM_K59_300_1).toBeDefined();
  });

  it("executes a deterministic K59 COM300 helper route from the upstream ERB body", () => {
    const upstream = path.resolve(
      testDir,
      "../../../..",
      "eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/059 Koakuma [小悪魔]/小悪魔/M_KOJO_K59_日常系コマンド.ERB",
    );
    const program = compileKojoVmProgram(readFileSync(upstream, "utf-8"), "K59.ERB");
    const result = executeKojoVm(program, "M_KOJO_MESSAGE_COM_K59_300", {
      resolveNumberSymbol: ({ raw }) => raw.startsWith("RAND:") ? 1 : 0,
    });
    expect(result.status).toBe("resolved");
    expect(result.lines).toContain("「读了叫做『北斗神拳』的书哦」");
  });

  it("runs the real COMMAND dispatcher to an upstream character function through explicit host capabilities", () => {
    const program = compileKojoVmProgram([
      upstreamSourceContaining("@KOJO_MESSAGE_SEND("),
      upstreamSourceContaining("@KOJO_ACTIVE_INFO("),
      upstreamSourceContaining("@M_KOJO_K59(ARG)"),
      upstreamSourceContaining("@M_KOJO_MESSAGE_COM_K59_300"),
    ].join("\n"), "upstream-command-fixture.ERB");
    expect(program.functions.M_KOJO_K59).toBeDefined();
    expect(program.functions.M_KOJO_MESSAGE_COM_K59_300).toBeDefined();
    expect(executeKojoVm(program, "KOJO_ACTIVE_INFO", {
      args: [59],
      resolveNumberSymbol: ({ raw, args }) => raw === "CFLAG:ARG:口上セレクタ" ? 0 : raw === "NO:ARG" ? args[0] ?? null : null,
    })).toMatchObject({ status: "resolved", returnValue: 1 });
    const result = executeKojoVm(program, "KOJO_MESSAGE_SEND", {
      args: [0, 0, 59],
      stringArgs: ["COMMAND"],
      hostCapabilities: {
        DISPLAY_COM_IMAGE: ({ args }) => ({ returnValue: args[0] ?? 0 }),
      },
      resolveNumberSymbol: ({ raw, args }) => {
        const values: Record<string, number> = {
          MASTER: 0,
          TARGET: 59,
          "FLAG:情景文本設定": 0,
          "FLAG:口上文本設定": 1,
          "TEQUIP:TARGET:20": 0,
          "FLAG:70": 0,
          "CFLAG:TARGET:恶作剧": 0,
          "CFLAG:TARGET:自動喘息": 0,
          "FLAG:扮演": 0,
          "TFLAG:50": 0,
          SELECTCOM: 300,
          ADD_CUSTOM_SCOM: -1,
          ADD_CUSTOM_COM: -1,
          "FLAG:口上色": 0,
          "CFLAG:ARG:口上セレクタ": 0,
          "TCVAR:302": 0,
          "TALENT:恋慕": 0,
          "CFLAG:318": 0,
          "TFLAG:193": 0,
          "RAND:6": 1,
          "RAND:5": 1,
          "RAND:4": 1,
        };
        if (raw === "NO:ARG") return args[0] ?? null;
        if (raw === "NO:TARGET") return 59;
        if (/^RAND:\d+$/i.test(raw)) return 1;
        return values[raw] ?? null;
      },
    });
    expect(result.diagnostics).toEqual([]);
    expect(result).toMatchObject({
      status: "resolved",
      returnValue: 1,
      hostEvents: expect.arrayContaining([expect.objectContaining({ kind: "host-call", name: "DISPLAY_COM_IMAGE", args: [300] })]),
    });
  });
});
