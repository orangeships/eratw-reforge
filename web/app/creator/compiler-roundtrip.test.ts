import { describe, expect, it } from "vitest";
import { compileDocument, compileDraftBody } from "./compiler.js";
import { exampleDocument } from "./model.js";
import { buildSeededGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../modernization/runtime/state/game-state.js";
import { createRng } from "../../../modernization/runtime/command/rng.js";
import { parseKojoSource } from "../../../modernization/runtime/kojo/source-parser.js";
import { resolveKojoNodeWithChoices } from "../../../modernization/runtime/kojo/static-router.js";

type Theme = Parameters<typeof exampleDocument>[0];

function roundTrip(theme: Theme, favor: number, choices: number[], seed = 3, existing = false) {
  const document = exampleDocument(theme);
  const target = document.characterId;
  const encounter = document.trigger === "encounter";
  const funcName = existing ? "@OLD" : "@M_KOJO_" + document.signature +
    (encounter ? "_ENCOUNTER_K" + target : "_MESSAGE_COM_K" + target + "_" + document.commandId);
  const text = existing ? "@OLD\n" + compileDraftBody(document) : compileDocument(document);
  const lines = text.split("\n");
  const node = parseKojoSource({
    funcName, lineStart: lines.findIndex(line => line.trim() === funcName) + 1, lineEnd: lines.length,
    filePath: "studio.ERB", comType: encounter ? "ENCOUNTER" : "COM", strictCalls: !existing,
  }, target, { text });
  const state = buildSeededGameState();
  const character = emptyCharaSlotState();
  character.CFLAG[4] = favor;
  state.charas[target] = { charaNum: target, state: character, callName: "主角", location: "神社" };
  const result = resolveKojoNodeWithChoices(node, target, state, createRng(seed), [], choices, {
    masterName: "旅人", commandNo: document.commandId,
  });
  expect(result.diagnostics).toEqual([]);
  expect(result.status).toBe("resolved");
  return { result, prose: result.lines.map(line => line.text).join("\n") };
}

describe("workbench ERB → player kojo compiler", () => {
  for (const theme of ["tea", "greeting"] as const) {
    it.each([99, 100])("executes a single " + theme + " branch at favor %i, then pauses before either answer", favor => {
      const { result, prose } = roundTrip(theme, favor, []);
      expect(result.pending?.options.map(o => o.label)).toEqual(["再坐一会儿", "起身告辞"]);
      expect(prose.includes("茶还热着")).toBe(favor >= 100);
      expect(prose.includes("刚泡好的茶")).toBe(favor < 100);
      expect(prose).not.toMatch(/风铃|下次吧|GOTO|KS_/);
      if (favor >= 100) expect(prose).toContain("旅人");
      expect(result.effects).toEqual([]);
    });
  }

  it.each([0, 1])("executes only selected option %i for new packs and pasted draft bodies", pick => {
    const { result, prose } = roundTrip("tea", 100, [pick]);
    expect(result.pending).toBeNull();
    expect(prose.includes("风铃")).toBe(pick === 0);
    expect(prose.includes("下次吧")).toBe(pick === 1);
    expect(prose.match(/春风越过/g)).toHaveLength(1);
    expect(roundTrip("tea", 100, [pick], 3, true).prose).toBe(prose);
  });

  it("replays one random branch from the same seed and reaches both alternatives", () => {
    const seen = new Set<boolean>();
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const { prose, result } = roundTrip("random", 0, [], seed);
      expect(result.pending).toBeTruthy();
      expect(prose.includes("茶还热着")).not.toBe(prose.includes("刚泡好的茶"));
      expect(roundTrip("random", 0, [0], seed).prose).toContain(prose);
      seen.add(prose.includes("茶还热着"));
    }
    expect(seen.size).toBe(2);
  });
});
