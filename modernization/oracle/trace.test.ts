/**
 * A-track — `parseTrace` + state bridges + `replayAndDiff` round-trip tests.
 *
 * These pin the plumbing (no real Emuera needed): parseTrace splits a trace
 * string into steps; the state bridges (goldenToGameState / gameStateToGolden)
 * round-trip a GameState through the golden format losslessly on the diffable
 * fields; replayAndDiff reproduces modern behavior when seeded with a golden
 * snapshot of modern's own output (tautologically 0 divergences — this is a
 * bridge-consistency check, not eraTW fidelity). Real Emuera fidelity is
 * validated once a real text9902.sav arrives — those tests live in
 * `replay.fidelity.test.ts` (added with the first real trace).
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
} from "../runtime/command/index.js";
import { registerDailyHandlers } from "../runtime/command/handlers/index.js";
import { applyIntent } from "../runtime/intent/index.js";
import { buildCharaSlot, emptyCharaSlotState, type GameState } from "../runtime/state/index.js";
import type { DialogueRouter } from "../runtime/kojo/types.js";
import {
  type GoldenState,
  diffGoldenState,
} from "./golden-state.js";
import { parseTrace } from "./trace.js";
import { setSlotLocation } from "../runtime/world/room-id-location.js";
import { goldenToGameState, gameStateToGolden } from "./trace.js";
import { replayAndDiff, formatReplayResults } from "./replay.js";

// ---- DialogueRouter stub (replay only cares about state diffs) -----------
const stubRouter: DialogueRouter = {
  collect: () => [],
  resolveEventKojo: () => [],
  resolveSpEventKojo: () => [],
};

// ---------------------------------------------------------------------------
// parseTrace
// ---------------------------------------------------------------------------

describe("parseTrace", () => {
  it("parses a baseline + 1 command-step trace into 2 TraceSteps", () => {
    // Baseline (seq 0): master BASE[1]=100, chara 1 BASE[1]=80, money 99999.
    // After command 301 (seq 1): master BASE[1]=50 気力 halved, TCVAR[300]=510.
    const text =
      "TRACE_START#" +
      "CMD|0|-1|0#" +
      "META|eraVer=1.0|label=manual#" +
      "TIME|480#DAY|0#MONEY|99999#" +
      "C|0#BASE|1|100#" +
      "C|1#BASE|1|80#" +
      "CMD|1|301|1#" +
      "META|eraVer=1.0|label=manual#" +
      "TIME|510#DAY|0#MONEY|99999#" +
      "C|0#BASE|1|50#TCVAR|300|510#" +
      "C|1#BASE|1|80#" +
      "TRACE_END#";

    const steps = parseTrace(text);
    expect(steps).toHaveLength(2);

    expect(steps[0]).toMatchObject({ seq: 0, commandNo: -1, target: 0 });
    expect(steps[0]!.state.master.BASE?.[1]).toBe(100);
    expect(steps[0]!.state.charas[1]?.BASE?.[1]).toBe(80);
    expect(steps[0]!.state.money).toBe(99999);
    expect(steps[0]!.state.time.TIME).toBe(480);

    expect(steps[1]).toMatchObject({ seq: 1, commandNo: 301, target: 1 });
    expect(steps[1]!.state.master.BASE?.[1]).toBe(50);
    expect(steps[1]!.state.master.TCVAR?.[300]).toBe(510);
    expect(steps[1]!.state.time.TIME).toBe(510);
    // chara 1 unchanged on the diffed fields.
    expect(steps[1]!.state.charas[1]?.BASE?.[1]).toBe(80);
  });

  it("returns 0 steps when the trace is empty (just markers)", () => {
    expect(parseTrace("TRACE_START#TRACE_END#")).toEqual([]);
  });

  it("tolerates stray tokens before the first CMD (forward-compat)", () => {
    const text =
      "TRACE_START#" +
      "SOME_FUTURE_HEADER|foo|bar#" + // future proof: unknown head
      "CMD|0|-1|0#" +
      "META|label=manual#TIME|0#DAY|0#MONEY|0#" +
      "C|0#" +
      "TRACE_END#";
    const steps = parseTrace(text);
    expect(steps).toHaveLength(1);
    expect(steps[0]!.seq).toBe(0);
  });

  it("supports multiple command steps in one trace", () => {
    const text =
      "TRACE_START#" +
      "CMD|0|-1|0#META|label=manual#TIME|0#DAY|0#MONEY|0#C|0#BASE|1|100#" +
      "CMD|1|301|1#META|label=manual#TIME|10#DAY|0#MONEY|0#C|0#BASE|1|90#" +
      "CMD|2|300|1#META|label=manual#TIME|40#DAY|0#MONEY|0#C|0#BASE|1|80#" +
      "TRACE_END#";
    const steps = parseTrace(text);
    expect(steps).toHaveLength(3);
    expect(steps.map((s) => s.commandNo)).toEqual([-1, 301, 300]);
    expect(steps.map((s) => s.seq)).toEqual([0, 1, 2]);
  });

  it("throws on a malformed CMD header", () => {
    const text = "TRACE_START#CMD|abc|-1|0#META|label=manual#TIME|0#DAY|0#MONEY|0#C|0#TRACE_END#";
    expect(() => parseTrace(text)).toThrow(/malformed CMD/);
  });

  // ---- SCREEN capture (GETDISPLAYLINE) -----------------------------------
  // EMv18 画蛇添足版: GETDISPLAYLINE returns every glyph separated by ASCII
  // '|', escaped to <P> by the ERB side. <H> is a real '#' (HTML color). The
  // parser drops <P> separators and restores <H> → '#'.
  it("parses a SCREEN| token into screen lines, dropping <P> separators, restoring <H>", () => {
    // realistic per-glyph-separated input: "阿吽出现了" / "她说「你好#123」"
    const text =
      "TRACE_START#" +
      "CMD|0|-1|0#META|label=m#TIME|0#DAY|0#MONEY|0#C|0#" +
      "SCREEN|<P>阿<P>吽<P>出<P>现<NL><P>她<P>说<H>1<P>2<P>3#" +
      "TRACE_END#";
    const steps = parseTrace(text);
    expect(steps[0]!.screen).toEqual(["阿吽出现", "她说#123"]);
  });

  it("computes newScreen as this step's lines minus the previous step's (buffer accumulates)", () => {
    const text =
      "TRACE_START#" +
      "CMD|0|-1|0#META|label=m#TIME|0#DAY|0#MONEY|0#C|0#SCREEN|<P>场<P>景#" +
      "CMD|1|300|1#META|label=m#TIME|10#DAY|0#MONEY|0#C|0#SCREEN|<P>场<P>景<NL><P>说<P>话<NL><P>嗯#" +
      "TRACE_END#";
    const steps = parseTrace(text);
    // step 0 全是新的
    expect(steps[0]!.newScreen).toEqual(["场景"]);
    // step 1 只有追加的两行是新的 (公共前缀"场景"被去掉)
    expect(steps[1]!.newScreen).toEqual(["说话", "嗯"]);
  });

  it("tolerates traces with no SCREEN token (older recordings)", () => {
    const text =
      "TRACE_START#CMD|0|-1|0#META|label=m#TIME|0#DAY|0#MONEY|0#C|0#BASE|1|100#TRACE_END#";
    const steps = parseTrace(text);
    expect(steps[0]!.screen).toBeUndefined();
    expect(steps[0]!.newScreen).toBeUndefined();
    expect(steps[0]!.state.master.BASE?.[1]).toBe(100); // state still parses
  });
});

// ---------------------------------------------------------------------------
// State bridges
// ---------------------------------------------------------------------------

describe("goldenToGameState / gameStateToGolden", () => {
  function makeState(): GameState {
    return {
      time: { tickValue: 510, dayIndex: 0, hourOfDay: 8 },
      master: { charaNum: 0, location: "", state: { ...emptyCharaSlotState(), BASE: { 1: 100 }, TCVAR: { 300: 510 } } },
      charas: {
        1: { charaNum: 1, location: "", state: { ...emptyCharaSlotState(), BASE: { 1: 80 } } },
      },
      flagStore: {},
      money: 99999,
      eventLog: [],
      readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
    };
  }

  it("goldenToGameState reconstructs tickValue from DAY*1440 + TIME", () => {
    const g: GoldenState = {
      meta: {},
      time: { DAY: 3, TIME: 1200 }, // 3 days + 20:00 = 4*1440 + 1200 = 5520
      money: 100,
      master: { BASE: { 1: 500 } },
      charas: {},
    };
    const s = goldenToGameState(g);
    expect(s.time.tickValue).toBe(5520);
    expect(s.time.dayIndex).toBe(3);
    expect(s.time.hourOfDay).toBe(20);
    expect(s.master.state.BASE?.[1]).toBe(500);
    expect(s.money).toBe(100);
  });

  it("round-trips GameState → GoldenState → GameState on diffable fields (zero divergences)", () => {
    const original = makeState();
    const golden = gameStateToGolden(original);
    const recovered = goldenToGameState(golden);
    const divs = diffGoldenState(golden, recovered);
    expect(divs).toEqual([]);
  });

  it("restores the upstream kojo selector so a trace replays the selected variant", () => {
    const golden: GoldenState = {
      meta: {}, time: { DAY: 0, TIME: 480 }, money: 0,
      master: {},
      charas: { 10: { CFLAG: { 998: 1 } } },
    };
    const restored = goldenToGameState(golden);
    expect(restored.selectedKojoVariants).toEqual({ 10: "1" });

    const roundTripped = gameStateToGolden(restored);
    expect(roundTripped.charas[10]!.CFLAG?.[998]).toBe(1);
  });

  it("gameStateToGolden splits TIME from tickValue (mod 1440)", () => {
    const s = makeState();
    s.time.tickValue = 5520; // day 3 + 1200
    s.time.dayIndex = 3;
    const g = gameStateToGolden(s);
    expect(g.time.DAY).toBe(3);
    expect(g.time.TIME).toBe(1200);
  });

  it("skips zero-valued namespaces when serializing GameState → Golden", () => {
    // Single-dump oracle limitation: zero values are absent, not explicit.
    const s = makeState();
    s.master.state.BASE = { 1: 0, 2: 50 }; // BASE[1]=0 should drop out
    const g = gameStateToGolden(s);
    expect(g.master.BASE?.[1]).toBeUndefined();
    expect(g.master.BASE?.[2]).toBe(50);
  });
});

// ---------------------------------------------------------------------------
// replayAndDiff — bridge-consistency round-trip
// ---------------------------------------------------------------------------
// Tautological by design: we serialize the modern after-state to a GoldenState
// and ask the replay loop to reproduce it. Divergences must be empty — the
// only way to fail this test is if `goldenToGameState` ↔ `gameStateToGolden`
// are inconsistent on a field `diffGoldenState` compares. Real eraTW fidelity
// is validated against actual text9902.sav captures (future fidelity suite).

describe("replayAndDiff (bridge-consistency round-trip)", () => {
  function buildInitial(seed?: Partial<GameState>): GameState {
    const master = emptyCharaSlotState();
    master.BASE[1] = 100; // 気力 > 0 (301 gate)
    const state: GameState = {
      time: { tickValue: 480, dayIndex: 0, hourOfDay: 8 },
      master: { charaNum: 0, location: "神社:居間", state: master },
      charas: {
        1: buildCharaSlot(
          {
            id: 1, name: "博丽 灵梦", callName: "灵梦",
            BASE: { 0: 2000, 1: 1000, 11: 1000 },
            ABL: { 41: 1, 43: 2 },
            TALENT: { 0: 1 },
            CFLAG: {},
            EXP: {}, relations: {}, unresolved: [],
          },
          "神社:居間",
        ),
      },
      flagStore: {},
      money: 99999,
      eventLog: [],
      readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
      ...seed,
    };
    // Golden traces carry room IDs, so seed the same positions the string
    // locations describe before serializing the baseline.
    setSlotLocation(state.master, state.master.location);
    setSlotLocation(state.charas[1]!, state.charas[1]!.location);
    return state;
  }

  function buildCatalog(): CommandCatalog {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    return cat;
  }

  it("replaying a golden trace of modern's own output yields zero divergences (301 泡茶)", () => {
    const baselineState = buildInitial();
    // Real "after" produced by the modern runtime.
    const after = applyIntent(baselineState, {
      kind: "ISSUE_COMMAND", actor: 0, commandNo: 301, target: 1,
    });

    const steps = [
      { seq: 0, commandNo: -1, target: 0, state: gameStateToGolden(baselineState) },
      { seq: 1, commandNo: 301, target: 1, state: gameStateToGolden(after.state) },
    ];

    const results = replayAndDiff(steps, { catalog: buildCatalog(), dialogueRouter: stubRouter });
    expect(results).toHaveLength(1);
    expect(results[0]!.commandNo).toBe(301);
    expect(results[0]!.divergences).toEqual([]);
  });

  it("reconciles the 移動 (400) destination from the golden after-state (no mock 310)", () => {
    // The move handler is a 5B mock with no real destination; without
    // reconciliation it would leave CFLAG[300] at a mock id (310/311/312) and
    // poison later location-gated steps. The golden after-state records the
    // real destination (P13 風呂) — replay must land the master there.
    const baseline: GoldenState = {
      meta: {}, time: { TIME: 480, DAY: 0 }, money: 99999,
      master: { BASE: { 1: 100 }, CFLAG: { 300: 2 } }, // 境内
      charas: {},
    };
    const afterMove: GoldenState = {
      meta: {}, time: { TIME: 482, DAY: 0 }, money: 99999,
      master: { CFLAG: { 300: 13 } }, // eraTW moved to 風呂 (P13)
      charas: {},
    };
    const results = replayAndDiff(
      [
        { seq: 0, commandNo: -1, target: 0, state: baseline },
        { seq: 1, commandNo: 400, target: 0, state: afterMove },
      ],
      { catalog: buildCatalog(), dialogueRouter: stubRouter },
    );
    const r = results[0]!;
    // Destination matches by construction — no spurious CFLAG[300] divergence.
    expect(r.divergences.find((d) => d.path === "master.CFLAG[300]")).toBeUndefined();
    // And the master is actually in 風呂 (string + id in sync) for later steps.
    expect(r.stateAfter.master.location).toBe("神社:風呂");
    expect(r.stateAfter.master.state.CFLAG[300]).toBe(13);
  });

  it("formatReplayResults prints ✓ when there are no divergences and ✗ otherwise", () => {
    const baselineState = buildInitial();
    const golden: GoldenState = {
      meta: {},
      time: { TIME: 480, DAY: 0 },
      money: 99999,
      master: { BASE: { 1: 1 } }, // deliberately wrong vs modern
      charas: {},
    };
    const results = replayAndDiff(
      [
        { seq: 0, commandNo: -1, target: 0, state: gameStateToGolden(baselineState) },
        { seq: 1, commandNo: 301, target: 1, state: golden },
      ],
      { catalog: buildCatalog(), dialogueRouter: stubRouter },
    );
    const text = formatReplayResults(results);
    expect(text).toContain("seq=1 com=301 tgt=1");
    expect(text).toContain("✗");
    expect(text).toContain("BASE[1]");
  });
});
