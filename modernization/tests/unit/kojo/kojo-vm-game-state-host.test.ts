import { describe, expect, it } from "vitest";
import { compileKojoVmProgram } from "../../../importer/kojo-vm/compiler.js";
import { createKojoVmGameStateHost } from "../../../runtime/kojo-vm/game-state-host.js";
import { executeKojoVm } from "../../../runtime/kojo-vm/vm.js";
import type { KojoVmStringSymbolContext } from "../../../runtime/kojo-vm/types.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { CFLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { setCharaCstrTable } from "../../../runtime/state/chara-data.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function state(): GameState {
  const target = emptyCharaSlotState();
  target.CFLAG[CFLAG_ID.好感度] = 7;
  target.TALENT[TALENT_ID.恋慕] = 1;
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社", state: emptyCharaSlotState() },
    charas: { 1: { charaNum: 1, location: "神社", state: target } },
    flagStore: { 0: 1 },
    tflagStore: { 50: 9 },
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

const rng = { next: () => 0.5, int: (upper: number) => upper - 1, pick: <T>(values: readonly T[]) => values[0]! };

describe("KojoVM GameState host", () => {
  it("resolves unambiguous project character references and rejects unknown aliases", () => {
    const host = createKojoVmGameStateHost({ state: state(), target: 1, commandNo: 300, rng });
    expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF [[はたて]] == 42
  PRINTFORMW character reference observed
ENDIF
`), "ENTRY", host)).toMatchObject({ status: "resolved", lines: ["character reference observed"] });
    expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF [[不存在]] == 1
  PRINTFORMW must not display
ENDIF
`), "ENTRY", host)).toMatchObject({ status: "unsupported", lines: [] });
  });

  it("renders CHARA_TEXT through the shared presentation host", () => {
    const result = executeKojoVm(compileKojoVmProgram(`
@ENTRY
CALL CHARA_TEXT, 42, "host-backed dialogue", "w"
`), "ENTRY", createKojoVmGameStateHost({ state: state(), target: 1, commandNo: 300, rng }));
    expect(result).toMatchObject({
      status: "resolved",
      lines: ["host-backed dialogue"],
      events: [{ text: "host-backed dialogue", form: "PRINTFORMW" }],
      diagnostics: [],
    });
  });

  it("reads a single numeric namespace segment from TARGET, not as a character id", () => {
    const next = state();
    next.charas[1]!.state.TCVAR[302] = 7;
    const result = executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF TCVAR:302 == 7
  PRINTFORMW target slot
ENDIF
`), "ENTRY", {
      ...createKojoVmGameStateHost({ state: next, target: 1, commandNo: 300, rng }),
    });
    expect(result).toMatchObject({ status: "resolved", lines: ["target slot"] });
  });

  it("reads NOWEX from the command frame and maps PLAYER to the master", () => {
    const program = compileKojoVmProgram(`
@ENTRY
PRINTFORMW must roll back without a frame
IF NOWEX:PLAYER:射精
  PRINTFORMW master climax observed
ENDIF
IF NOWEX:TARGET:射精
  PRINTFORMW target climax observed
ELSE
  PRINTFORMW target has no transient climax
ENDIF
`);
    const withoutFrame = executeKojoVm(program, "ENTRY", createKojoVmGameStateHost({ state: state(), target: 1, commandNo: 300, rng }));
    expect(withoutFrame).toMatchObject({ status: "unsupported", lines: [] });

    const next = state();
    next.turnContext = {
      tflags: {}, result: [], locals: [],
      frame: {
        actor: 0, target: 1, participants: [0, 1], commandNo: 300,
        sourceByChara: {}, nowExByChara: { 0: { 11: 1 } },
        args: [], results: [], roleAliases: {},
      },
    };
    const withFrame = executeKojoVm(program, "ENTRY", createKojoVmGameStateHost({ state: next, target: 1, commandNo: 300, rng }));
    expect(withFrame).toMatchObject({ status: "resolved", lines: ["must roll back without a frame", "master climax observed", "target has no transient climax"] });
  });

  it("keeps parenthesized namespace scopes intact while resolving state symbols", () => {
    const next = state();
    next.charas[1]!.state.CFLAG[900] = 7;
    const result = executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF CFLAG:(ARG:0):900 == 7
  PRINTFORMW parenthesized subject observed
ENDIF
`), "ENTRY", {
      args: [1],
      ...createKojoVmGameStateHost({ state: next, target: 1, commandNo: 300, rng }),
    });
    expect(result).toMatchObject({ status: "resolved", lines: ["parenthesized subject observed"] });
  });

  it("resolves declared numeric locals as dynamic state-namespace subjects", () => {
    const next = state();
    next.charas[1]!.state.MARK[0] = 3;
    const result = executeKojoVm(compileKojoVmProgram(`
@ENTRY
#DIM subject = 1
IF MARK:subject:0 == 3
  PRINTFORMW dynamic subject observed
ENDIF
`), "ENTRY", createKojoVmGameStateHost({ state: next, target: 0, commandNo: 300, rng }));
    expect(result).toMatchObject({ status: "resolved", lines: ["dynamic subject observed"] });
  });

  it("reads canonical state namespaces, command context, ARG scopes, and deterministic RAND", () => {
    const program = compileKojoVmProgram(`
@ENTRY
TARGET = ARG:2
IF CFLAG:TARGET:好感度 == 7 && TALENT:TARGET:恋慕 && FLAG:0 && TFLAG:50 == 9 && SELECTCOM == 300 && NO:ARG:2 == 1 && RAND:4 == 3
  PRINTFORMW canonical state observed
ENDIF
`);
    const result = executeKojoVm(program, "ENTRY", {
      args: [0, 0, 1],
      ...createKojoVmGameStateHost({ state: state(), target: 1, commandNo: 300, rng }),
    });
    expect(result).toMatchObject({ status: "resolved", lines: ["canonical state observed"] });
  });

  it("maps the calendar authority to upstream DAY, DAY:0, DAY:2, and DAY:3", () => {
    const next = state();
    next.time = { ...next.time, dayIndex: 93, season: 4, date: 31 };
    const result = executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF DAY == 94 && DAY:0 == 94 && DAY:2 == 4 && DAY:3 == 31
  PRINTFORMW calendar observed
ENDIF
`), "ENTRY", createKojoVmGameStateHost({ state: next, target: 1, commandNo: 300, rng }));
    expect(result).toMatchObject({ status: "resolved", lines: ["calendar observed"] });
    expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF DAY:1 == 0
  PRINTFORMW must not display
ENDIF
`), "ENTRY", createKojoVmGameStateHost({ state: next, target: 1, commandNo: 300, rng })))
      .toMatchObject({ status: "unsupported", lines: [] });
  });

  it("exposes CHK_DATENOW from the authoritative map-backed date state", () => {
    const program = compileKojoVmProgram(`
@ENTRY
IF CHK_DATENOW(CFLAG:TARGET:约会中)
  PRINTFORMW date observed
ENDIF
`);
    const next = state();
    next.charas[1]!.state.CFLAG[CFLAG_ID.约会中] = 2;
    expect(executeKojoVm(program, "ENTRY", createKojoVmGameStateHost({ state: next, target: 1, commandNo: 300, rng })))
      .toMatchObject({ status: "resolved", lines: ["date observed"] });
    next.charas[1]!.state.CFLAG[CFLAG_ID.约会中] = 0;
    expect(executeKojoVm(program, "ENTRY", createKojoVmGameStateHost({ state: next, target: 1, commandNo: 300, rng })))
      .toMatchObject({ status: "resolved", lines: [] });
    expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
PRINTFORMW must roll back
IF CHK_DATENOW()
  PRINTFORMW must not display
ENDIF
`), "ENTRY", createKojoVmGameStateHost({ state: next, target: 1, commandNo: 300, rng })))
      .toMatchObject({ status: "unsupported", lines: [] });
  });

  it("reads only explicitly bundled CSTR values and preserves missing values as unsupported", () => {
    setCharaCstrTable({ 1: { CSTR: { "0": "300/301/", 空欄: "" } } });
    try {
      const host = createKojoVmGameStateHost({ state: state(), target: 1, commandNo: 300, rng });
      expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF STRCOUNT(CSTR:TARGET:0, "3[0-9]{2}/") == 2 && CSTR:(ARG:2):空欄 == ""
  PRINTFORMW static cstr observed
ENDIF
`), "ENTRY", { args: [0, 0, 1], ...host })).toMatchObject({ status: "resolved", lines: ["static cstr observed"] });
      expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
PRINTFORMW must roll back
IF STRCOUNT(CSTR:TARGET:不存在, "x")
  PRINTFORMW must not display
ENDIF
`), "ENTRY", host)).toMatchObject({ status: "unsupported", lines: [] });
    } finally {
      setCharaCstrTable(null);
    }
  });

  it("exposes FIRSTTIME and ONCE memory as the legacy CSTR 0/1 compatibility view", () => {
    const next = state();
    next.kojoMemory = { 1: { firstTime: { "SELECTCOM:300": true }, once: { 初対面: true } } };
    const result = executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF STRCOUNT(CSTR:TARGET:0, "300/") && STRCOUNT(CSTR:TARGET:1, "初対面")
  PRINTFORMW memory cstr observed
ENDIF
`), "ENTRY", createKojoVmGameStateHost({ state: next, target: 1, commandNo: 300, rng }));
    expect(result).toMatchObject({ status: "resolved", lines: ["memory cstr observed"] });
  });

  it("resolves CALLNAME subjects and projects the authoritative temporary panty collection", () => {
    const next = state();
    next.master.callName = "Master";
    next.charas[1]!.callName = "Target";
    next.pantsTemp = { 1: { 7: 2 } };
    const host = createKojoVmGameStateHost({ state: next, target: 1, commandNo: 300, rng });
    const stringContext = (raw: string): KojoVmStringSymbolContext => ({
      functionName: "ENTRY", raw, args: [0, 0, 1], locals: [], results: [], stringArgs: [], stringLocals: [], stringResults: [],
      stringVariables: {}, numberVariables: {}, numberSymbols: {}, writes: [],
    });
    expect(host.resolveStringSymbol(stringContext("CALLNAME:MASTER"))).toBe("Master");
    expect(host.resolveStringSymbol(stringContext("CALLNAME:PLAYER"))).toBe("Master");
    expect(host.resolveStringSymbol(stringContext("CALLNAME:TARGET"))).toBe("Target");
    expect(host.resolveStringSymbol(stringContext("CALLNAME:ARG:2"))).toBe("Target");
    expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF STRCOUNT(CSTR:PLAYER:12, CALLNAME:TARGET) == 2
  PRINTFORMW string host observed
ENDIF
`), "ENTRY", { args: [0, 0, 1], ...host })).toMatchObject({ status: "resolved", lines: ["string host observed"] });
    expect(host.resolveStringSymbol(stringContext("CALLNAME:999"))).toBeNull();
  });

  it("uses the canonical location and clothing authorities for OUTROOF and PANTSNAME", () => {
    const next = state();
    next.master.location = "神社:境内";
    next.charas[42] = { charaNum: 42, location: "神社:境内", state: emptyCharaSlotState() };
    const host = createKojoVmGameStateHost({ state: next, target: 42, commandNo: 300, rng });
    expect(host.resolveStringSymbol({
      functionName: "ENTRY", raw: "PANTSNAME(EQUIP:TARGET:下半身内衣２, TARGET, 1)", args: [], locals: [], results: [], stringArgs: [], stringLocals: [], stringResults: [],
      stringVariables: {}, numberVariables: {}, numberSymbols: {}, writes: [],
    })).toBe("外界女生间流行的褶边胖次");
    const result = executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF OUTROOF(CFLAG:MASTER:現在位置) == 1
  PRINTFORMW %PANTSNAME(EQUIP:TARGET:下半身内衣２, TARGET, 1)%
ENDIF
`), "ENTRY", host);
    expect(result).toMatchObject({ status: "resolved", lines: ["外界女生间流行的褶边胖次"] });

    expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF CFLAG:MASTER:現在位置 == 2 && CFLAG:TARGET:現在位置 == 2
  PRINTFORMW canonical room id observed
ENDIF
`), "ENTRY", host)).toMatchObject({ status: "resolved", lines: ["canonical room id observed"] });

    next.master.location = "神社:風呂";
    expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
IF BATHCHECK(CFLAG:MASTER:現在位置) && IN_HOME(CFLAG:MASTER:現在位置)
  PRINTFORMW canonical bath observed
ENDIF
`), "ENTRY", host)).toMatchObject({ status: "resolved", lines: ["canonical bath observed"] });

    const unsupported = executeKojoVm(compileKojoVmProgram(`
@ENTRY
PRINTFORMW must roll back
PRINTFORMW %PANTSNAME(1, TARGET)%
`), "ENTRY", createKojoVmGameStateHost({ state: next, target: 42, commandNo: 300, rng }));
    expect(unsupported).toMatchObject({ status: "unsupported", lines: [] });

    next.master.location = "未建模地点";
    expect(executeKojoVm(compileKojoVmProgram(`
@ENTRY
PRINTFORMW must roll back
IF CFLAG:MASTER:現在位置 == 0
  PRINTFORMW must not display
ENDIF
`), "ENTRY", createKojoVmGameStateHost({ state: next, target: 42, commandNo: 300, rng })))
      .toMatchObject({ status: "unsupported", lines: [] });
  });

  it("fails closed for an unresolved state symbol instead of defaulting it to zero", () => {
    const program = compileKojoVmProgram(`
@ENTRY
PRINTFORMW must roll back
IF CFLAG:TARGET:不存在
  PRINTFORMW must not display
ENDIF
`);
    const result = executeKojoVm(program, "ENTRY", createKojoVmGameStateHost({ state: state(), target: 1, commandNo: 300, rng }));
    expect(result).toMatchObject({ status: "unsupported", lines: [], hostEvents: [] });
  });
});
