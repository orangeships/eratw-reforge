/**
 * P0 探针 + A clone 消除（AI-PREPARE-PERF-PLAN.md §4）。
 * P0：kojo 求值/clone 计数器的纯机制与埋点行为——计数窗口的读数方
 * （prepareRealtime*）在 web 侧，这里锁定 runtime 侧：计数器 reset/read
 * 配对、每次树求值恰好计一次 resolveCalls。
 * A：probeReadonly 探针 walk（采样路径）零 clone、零副作用，且产出线与
 * live walk 一致；live walk 的入口 clone 吸收内联写，调用方 state 不被污染。
 */

import { describe, it, expect } from "vitest";
import {
  readKojoResolveStats,
  recordKojoClone,
  recordKojoResolve,
  resetKojoResolveStats,
} from "../../../runtime/kojo/stats.js";
import {
  resolveKojoFunctionDetailed,
  resolveKojoNodeWithChoices,
  type KojoNode,
} from "../../../runtime/kojo/index.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import type { Rng } from "../../../runtime/command/index.js";

const stubRng: Rng = { next: () => 0.5, int: (max) => Math.min(0, max - 1), pick: (arr) => arr[0]! };

function makeState(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社:居間", state: emptyCharaSlotState() },
    charas: { 1: { charaNum: 1, location: "神社:居間", state: emptyCharaSlotState() } },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

describe("kojo resolve stats (P0 probe)", () => {
  it("records resolve calls and accumulates ms", () => {
    resetKojoResolveStats();
    recordKojoResolve(3);
    recordKojoResolve(5);
    recordKojoClone();
    recordKojoClone();
    expect(readKojoResolveStats()).toEqual({ resolveCalls: 2, resolveMs: 8, cloneCalls: 2 });
    resetKojoResolveStats();
    expect(readKojoResolveStats()).toEqual({ resolveCalls: 0, resolveMs: 0, cloneCalls: 0 });
  });

  it("counts one resolve per resolveKojoFunctionDetailed call", () => {
    resetKojoResolveStats();
    const state = makeState();
    const node = {
      type: "lines",
      lines: [{ text: "探针", form: "PRINTFORMW" as const, line: 1 }],
    };
    resolveKojoFunctionDetailed(node, 1, state, stubRng);
    resolveKojoFunctionDetailed(node, 1, state, stubRng);
    expect(readKojoResolveStats().resolveCalls).toBe(2);
  });

  it("counts one resolve per resolveKojoNodeWithChoices call", () => {
    resetKojoResolveStats();
    const state = makeState();
    const node = {
      type: "lines",
      lines: [{ text: "探针", form: "PRINTFORMW" as const, line: 1 }],
    };
    resolveKojoNodeWithChoices(node, 1, state, stubRng);
    expect(readKojoResolveStats().resolveCalls).toBe(1);
  });
});

/** FIRSTTIME 谓词 + 固定收尾行的 body：覆盖 memory_first 的 peek 与
 * 内联写路径（A 修订版的三处内联写点之一）。 */
function firstTimeNode(key: string): KojoNode {
  return {
    type: "seq",
    children: [
      {
        type: "if",
        arms: [{
          predicate: { kind: "memory_first", memory: "FIRSTTIME", key },
          body: { type: "lines", lines: [{ text: "第一次", form: "PRINTFORMW", line: 1 }] },
        }],
      },
      { type: "lines", lines: [{ text: "固定收尾", form: "PRINTFORMW", line: 2 }] },
    ],
  };
}

/** effect 节点（CFLAG set）+ 固定行：覆盖 effect 节点的暂存/应用路径。 */
function effectNode(): KojoNode {
  return {
    type: "seq",
    children: [
      {
        type: "effect",
        effect: { kind: "set", target: { ns: "CFLAG", scope: 1, id: 999 }, value: { kind: "number", value: 5 }, line: 1 },
      },
      { type: "lines", lines: [{ text: "设置后", form: "PRINTFORMW", line: 2 }] },
    ],
  };
}

describe("probeReadonly walk (A-fix2)", () => {
  it("FIRSTTIME body: probe lines match live walk, zero clones, caller state untouched", () => {
    const node = firstTimeNode("探针首见");
    resetKojoResolveStats();

    const liveState = makeState();
    const liveSnapshot = structuredClone(liveState);
    const live = resolveKojoFunctionDetailed(node, 1, liveState, stubRng, [], {});
    expect(live.status).toBe("resolved");
    expect(live.lines.map((line) => line.text)).toEqual(["第一次", "固定收尾"]);
    expect(live.effects).toHaveLength(1); // memory effect staged for the caller to commit
    expect(liveState).toEqual(liveSnapshot); // entry clone absorbed the inline write
    const liveClones = readKojoResolveStats().cloneCalls;
    expect(liveClones).toBe(1); // entry clone only (was 1 + K before A-fix1)

    resetKojoResolveStats();
    const probeState = makeState();
    const probeSnapshot = structuredClone(probeState);
    const probe = resolveKojoFunctionDetailed(node, 1, probeState, stubRng, [], { probeReadonly: true });
    expect(probe.status).toBe("resolved");
    expect(probe.lines.map((line) => line.text)).toEqual(["第一次", "固定收尾"]);
    expect(probe.effects).toHaveLength(0); // probe never stages
    expect(probeState).toEqual(probeSnapshot); // provably side-effect free
    expect(readKojoResolveStats().cloneCalls).toBe(0); // no entry clone on the probe walk
  });

  it("FIRSTTIME already consumed: probe takes the seen arm without writing", () => {
    const node = firstTimeNode("探针首见");
    resetKojoResolveStats();
    const state = makeState();
    state.kojoMemory = { 1: { firstTime: { "探针首见": true }, once: {} } };
    const snapshot = structuredClone(state);
    const probe = resolveKojoFunctionDetailed(node, 1, state, stubRng, [], { probeReadonly: true });
    expect(probe.lines.map((line) => line.text)).toEqual(["固定收尾"]);
    expect(state).toEqual(snapshot);
    expect(readKojoResolveStats().cloneCalls).toBe(0);
  });

  it("effect node: probe skips staging and mutation; live stages for commit", () => {
    const node = effectNode();
    resetKojoResolveStats();

    const probeState = makeState();
    const probeSnapshot = structuredClone(probeState);
    const probe = resolveKojoFunctionDetailed(node, 1, probeState, stubRng, [], { probeReadonly: true });
    expect(probe.lines.map((line) => line.text)).toEqual(["设置后"]);
    expect(probe.effects).toHaveLength(0);
    expect(probeState.charas[1]!.state.CFLAG[999]).toBeUndefined();
    expect(probeState).toEqual(probeSnapshot);
    expect(readKojoResolveStats().cloneCalls).toBe(0);

    resetKojoResolveStats();
    const liveState = makeState();
    const liveSnapshot = structuredClone(liveState);
    const live = resolveKojoFunctionDetailed(node, 1, liveState, stubRng, [], {});
    expect(live.lines.map((line) => line.text)).toEqual(["设置后"]);
    expect(live.effects).toHaveLength(1);
    expect(liveState.charas[1]!.state.CFLAG[999]).toBeUndefined(); // clone absorbed
    expect(liveState).toEqual(liveSnapshot);
    expect(readKojoResolveStats().cloneCalls).toBe(1);
  });
});
