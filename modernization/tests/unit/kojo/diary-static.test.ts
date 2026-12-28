import { describe, expect, it } from "vitest";
import { extractFuncs } from "../../../importer/kojo/extractor.js";
import { parseFunc } from "../../../importer/kojo/parser.js";
import { resolveDiaryStaticCall } from "../../../importer/kojo/diary-static.js";
import { DEFAULT_CONTEXT } from "../../../importer/kojo/substitute.js";
import {
  DEFAULT_KOJO_SYMBOLS,
  mergeKojoSymbolTables,
} from "../../../runtime/kojo/symbol-table.js";
import { resolveDiaryCall } from "../../../runtime/kojo/diary-call.js";
import {
  resolveKojoFunctionDetailed,
} from "../../../runtime/kojo/index.js";
import { applyKojoEffects } from "../../../runtime/kojo/effects.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { readPageSet, writeMaxDiaryPage } from "../../../runtime/state/diary.js";
import type { Rng } from "../../../runtime/command/types.js";

const rng: Rng = {
  next: () => 0,
  int: () => 0,
  pick: <T,>(values: readonly T[]) => values[0]!,
};

function state(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社:居間", state: emptyCharaSlotState() },
    charas: {
      60: {
        charaNum: 60,
        callName: "帕露西",
        location: "神社:居間",
        state: emptyCharaSlotState(),
      },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

describe("static diary lowering", () => {
  it("lowers CHARA_DIARY_PAGESETTING without a generic CALL bridge", () => {
    const symbols = mergeKojoSymbolTables(DEFAULT_KOJO_SYMBOLS);
    const source = [
      "@DIARY_BEFORE_CHECK_K60",
      "CALL CHARA_DIARY_PAGESETTING(60, 3)",
      "RETURN 1",
    ].join("\n");
    const fn = extractFuncs(source)[0]!;
    const parsed = parseFunc(fn, DEFAULT_CONTEXT, {
      symbols,
      captureFunctionResults: true,
      resolveStaticCall: (name, args, line) =>
        resolveDiaryStaticCall(name, args, line, symbols),
    });

    expect(parsed.body).toMatchObject({
      type: "seq",
      children: [
        { type: "diary-page-setting", chara: { kind: "number", value: 60 }, page: { kind: "number", value: 3 } },
        { type: "return", value: { kind: "number", value: 1 } },
      ],
    });

    const seeded = writeMaxDiaryPage(state(), 60, 4);
    const resolution = resolveKojoFunctionDetailed(parsed.body, 60, seeded, rng);
    expect(resolution.status).toBe("resolved");
    expect(resolution.returnValue).toBe(1);
    expect(resolution.unsupportedEffects).toEqual([]);
    expect(readPageSet(applyKojoEffects(seeded, resolution.effects), 60)).toEqual({ 1: 3 });
  });

  it("materialises the authored PAGENUM/MODE/PAGECOUNT frame", () => {
    const symbols = mergeKojoSymbolTables(DEFAULT_KOJO_SYMBOLS);
    const call = resolveDiaryCall(5, [9, 2], "デイリー", symbols);
    expect(call.args).toEqual([9, 2]);
    expect(call.context.stringArgs).toEqual(["デイリー"]);
    expect(call.context.vm?.namedLocals).toMatchObject({ PAGENUM: 9, PAGECOUNT: 2 });
    expect(call.context.vm?.resolvedNamedStringLocals).toEqual({ MODE: "デイリー" });

    const source = [
      "@DIARY_TEXT_K60",
      "#DIM PAGENUM",
      "#DIMS MODE",
      "#DIM PAGECOUNT",
      "IF PAGENUM == 9 && PAGECOUNT == 2",
      "  PRINTFORMW diary-page-9-slot-2",
      "ELSE",
      "  PRINTFORMW wrong-page-frame",
      "ENDIF",
    ].join("\n");
    const parsed = parseFunc(extractFuncs(source)[0]!, DEFAULT_CONTEXT, {
      symbols,
      namedStringLocals: ["MODE"],
    });
    const resolved = resolveKojoFunctionDetailed(
      parsed.body,
      60,
      state(),
      rng,
      call.args,
      call.context,
    );
    expect(resolved.status).toBe("resolved");
    expect(resolved.lines.map((line) => line.text)).toEqual(["diary-page-9-slot-2"]);
    expect(resolved.unsupportedPredicates).toEqual([]);
  });
});
