/**
 * A-track — golden-trace oracle unit tests.
 *
 * Proves the TS half works end-to-end with a hand-written sample (no real
 * Emuera dump needed yet): build a GameState, diff it against a matching and a
 * mismatching GoldenState, and round-trip the flat dump format through
 * parseDump.
 */

import { describe, it, expect } from "vitest";
import { diffGoldenState, type GoldenState } from "./golden-state.js";
import { parseDump } from "./load-golden.js";
import { emptyCharaSlotState, type GameState, type CharaSlot } from "../runtime/state/game-state.js";

function chara(charaNum: number, seed: (s: ReturnType<typeof emptyCharaSlotState>) => void): CharaSlot {
  const state = emptyCharaSlotState();
  seed(state);
  return { charaNum, location: "神社", state };
}

function makeGame(): GameState {
  return {
    time: { tickValue: 480, dayIndex: 0, hourOfDay: 8 },
    money: 99999,
    master: chara(0, (s) => {
      s.BASE[0] = 2000; // 体力
      s.BASE[1] = 1500; // 気力
      s.TCVAR[130] = 2; // 亲热
    }),
    charas: {
      1: chara(1, (s) => {
        s.BASE[0] = 2000;
        s.BASE[11] = 1000; // 理性 (full)
        s.CFLAG[2] = 250; // 好感度
        s.ABL[41] = 1; // 話術技能
      }),
    },
    flagStore: {},
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

/** A golden snapshot that exactly matches `makeGame()`. */
function matchingGolden(): GoldenState {
  return {
    meta: { label: "test", eraVer: "4.903" },
    time: { TIME: 480, DAY: 0 },
    money: 99999,
    master: { BASE: { 0: 2000, 1: 1500 }, TCVAR: { 130: 2 } },
    charas: { 1: { BASE: { 0: 2000, 11: 1000 }, CFLAG: { 2: 250 }, ABL: { 41: 1 } } },
  };
}

describe("oracle — diffGoldenState", () => {
  it("reports zero divergences when the modern state matches the golden trace", () => {
    expect(diffGoldenState(matchingGolden(), makeGame())).toEqual([]);
  });

  it("reports a single divergence for one mismatched field", () => {
    const golden = matchingGolden();
    golden.charas[1]!.BASE![11] = 999; // eraTW says 999, ours holds 1000
    const divs = diffGoldenState(golden, makeGame());
    expect(divs).toHaveLength(1);
    expect(divs[0]).toEqual({ path: "charas[1].BASE[11]", expected: 999, actual: 1000 });
  });

  it("treats an unset modern value as 0 (catches a value eraTW has, we don't)", () => {
    const golden = matchingGolden();
    golden.master.EXP = { 71: 5 }; // 会話経験 — our master has none
    const divs = diffGoldenState(golden, makeGame());
    expect(divs).toEqual([{ path: "master.EXP[71]", expected: 5, actual: 0 }]);
  });

  it("flags a whole character missing from the modern state", () => {
    const golden = matchingGolden();
    golden.charas[2] = { BASE: { 0: 1800 }, CFLAG: { 2: 10 } };
    const divs = diffGoldenState(golden, makeGame());
    expect(divs).toHaveLength(1);
    expect(divs[0]!.path).toBe("charas[2] (missing chara)");
    expect(divs[0]!.actual).toBeNull();
  });

  it("diffs MONEY and skips it when the golden omits it (null)", () => {
    const golden = matchingGolden();
    golden.money = 50000;
    expect(diffGoldenState(golden, makeGame())).toEqual([
      { path: "money", expected: 50000, actual: 99999 },
    ]);
    golden.money = null;
    expect(diffGoldenState(golden, makeGame())).toEqual([]);
  });
});

describe("oracle — parseDump (flat single-line format)", () => {
  const SAMPLE =
    "META|eraVer=4.903|label=save13#TIME|480#DAY|0#MONEY|99999#" +
    "C|0#BASE|0|2000#BASE|1|1500#TCVAR|130|2#" +
    "C|1#BASE|0|2000#BASE|11|1000#CFLAG|2|250#ABL|41|1";

  it("parses meta, scalars, master, and chara blocks", () => {
    const g = parseDump(SAMPLE);
    expect(g.meta).toEqual({ label: "save13", eraVer: "4.903" });
    expect(g.time).toEqual({ TIME: 480, DAY: 0 });
    expect(g.money).toBe(99999);
    expect(g.master.BASE).toEqual({ 0: 2000, 1: 1500 });
    expect(g.master.TCVAR).toEqual({ 130: 2 });
    expect(g.charas[1]!.BASE).toEqual({ 0: 2000, 11: 1000 });
    expect(g.charas[1]!.CFLAG).toEqual({ 2: 250 });
    expect(g.charas[1]!.ABL).toEqual({ 41: 1 });
  });

  it("round-trips: a parsed dump matches the equivalent GameState", () => {
    expect(diffGoldenState(parseDump(SAMPLE), makeGame())).toEqual([]);
  });

  it("ignores unknown record heads (forward-compatible, e.g. SOURCE)", () => {
    const g = parseDump("C|0#SOURCE|5|300#BASE|0|2000");
    expect(g.master.BASE).toEqual({ 0: 2000 });
    expect((g.master as Record<string, unknown>).SOURCE).toBeUndefined();
  });

  it("parses afterCommand from meta when present", () => {
    const g = parseDump("META|afterCommand=301#C|0#BASE|0|2000");
    expect(g.meta.afterCommand).toBe(301);
  });

  it("throws on a malformed numeric field (corrupt dump fails loudly)", () => {
    expect(() => parseDump("C|0#BASE|0|notanumber")).toThrow();
  });
});
