/**
 * Phase 7 (多地图) — `village-move` (人間の里 mapId=2 room movement) tests.
 *
 * Pins two things:
 *   1. Handler mechanics — each generated village move (12001+) writes the
 *      faithful `toLocation` + advances time 1 tick + emits one Narration,
 *      without mutating the input state. Mirrors `move.test.ts`.
 *   2. Graph faithfulness — the 44 village scenes' exit adjacency matches
 *      `MOVEMENT_CAN_MOVE_02.ERB` 原版 (type-1/3 walkable edges): spot-
 *      checks of canonical edges, non-edges (type-2 visible-not-walkable),
 *      and the bidirectionality invariant. The generator emits scenes +
 *      handlers from one EDGE_PAIRS table, so this catches generation or
 *      edit drift against the ERB oracle.
 *
 * The full "every exit points to a real location + no dup locations"
 * invariant is already pinned in `scene-asset.test.ts`; we reinforce the
 * village-specific shape here.
 */

import { describe, it, expect, beforeAll } from "vitest";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import {
  CommandCatalog,
  resolveCommand,
  type ResolverDeps,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { makeVillageRoomMoveHandlers } from "../../../../runtime/command/handlers/village-move.js";
import { loadAllScenes, type SceneAsset } from "../../../../runtime/scene/index.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { mockIssueCommandIntent } from "../../../../schemas/mock.js";

const SCENES_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../scenes",
);

/** Village location for a room name (root 門 has no colon). */
function vloc(name: string): string {
  return name === "人間之里" ? "人間之里" : `人間之里:${name}`;
}

describe("command/handlers/village-move (人間の里 grid)", () => {
  it("registers 130 directional village moves in 12001-12130 (no shrine/COMF collision)", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const moves = makeVillageRoomMoveHandlers();
    expect(moves).toHaveLength(130);
    for (const m of moves) {
      expect(m.commandNo).toBeGreaterThanOrEqual(12001);
      expect(m.commandNo).toBeLessThanOrEqual(12130);
      expect(cat.has(m.commandNo)).toBe(true);
      // No collision with real COMF (1-999) or shrine nav (10701-10749).
      expect(m.commandNo).toBeGreaterThan(999);
    }
  });

  it("12001 (門→南大街) writes location + advances time 1 + emits one Narration", () => {
    const state = buildEmptyGameState();
    state.master.location = vloc("人里的門");
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const deps: ResolverDeps = { catalog: cat, now: () => 1700000000000 };

    const result = resolveCommand(mockIssueCommandIntent(0, 12001), state, deps);

    expect(result.outcome).toBe("ok");
    expect(result.state.master.location).toBe(vloc("南大街"));
    expect(result.state.time.tickValue).toBe(1);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.kind).toBe("NARRATION");
    // Did NOT mutate the input; result is a fresh clone.
    expect(state.master.location).toBe(vloc("人里的門"));
    expect(state.time.tickValue).toBe(0);
    expect(result.state).not.toBe(state);
  });

  it("move-to-village (10702) lands on the 門 (location 人間之里)", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社";
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 10702),
      state,
      { catalog: cat, now: () => 0 },
    );
    expect(result.state.master.location).toBe("人間之里");
  });

  it("every allowed village move advances time exactly 1; gated moves do not move", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const deps: ResolverDeps = { catalog: cat, now: () => 0 };
    for (const m of makeVillageRoomMoveHandlers()) {
      const state = buildEmptyGameState();
      const result = resolveCommand(mockIssueCommandIntent(0, m.commandNo), state, deps);
      if (result.outcome === "blocked") {
        expect(result.state.master.location).toBe(state.master.location);
        expect(result.state.time.tickValue).toBe(0);
        continue;
      }
      expect(result.outcome).toBe("ok");
      expect(result.state.time.tickValue).toBe(1);
      expect(result.events).toHaveLength(1);
    }
  });
});

describe("人間の里 scene-graph faithfulness (CAN_MOVE_2 原版)", () => {
  let scenes: SceneAsset[];
  beforeAll(async () => {
    scenes = await loadAllScenes(SCENES_ROOT);
  });

  it("has 44 village scenes (root 人間之里 + 43 sub-rooms)", () => {
    const villageScenes = scenes.filter((s) => s.location === "人間之里" || s.location.startsWith("人間之里:"));
    expect(villageScenes).toHaveLength(44);
    // 門 is the root, keeps the legacy "人間之里" location.
    expect(villageScenes.some((s) => s.location === "人間之里")).toBe(true);
  });

  /** Build undirected adjacency from scene exits (village-only moves). */
  function villageAdjacency(): Map<string, Set<string>> {
    const adj = new Map<string, Set<string>>();
    for (const s of scenes) {
      if (s.location !== "人間之里" && !s.location.startsWith("人間之里:")) continue;
      adj.set(s.location, new Set());
    }
    for (const s of scenes) {
      if (!adj.has(s.location)) continue;
      for (const e of s.exits) {
        // Only count in-village exits (skip cross-map 神社/自宅 links).
        if (e.toLocation === "人間之里" || e.toLocation.startsWith("人間之里:")) {
          adj.get(s.location)!.add(e.toLocation);
        }
      }
    }
    return adj;
  }

  it("is bidirectional: every village exit has a reverse edge", () => {
    const adj = villageAdjacency();
    for (const [from, tos] of adj) {
      for (const to of tos) {
        expect(adj.get(to)?.has(from)).toBe(true);
      }
    }
  });

  it("門 (人間之里) village exits only to 南大街 (+ cross-map 神社/自宅)", () => {
    const 門 = scenes.find((s) => s.location === "人間之里");
    expect(門).toBeDefined();
    const villageExits = 門!.exits
      .filter((e) => e.toLocation.startsWith("人間之里:"))
      .map((e) => e.toLocation);
    expect(villageExits).toEqual([vloc("南大街")]);
    // Cross-map links present (the MAXROOM→outside edges).
    const allTargets = 門!.exits.map((e) => e.toLocation);
    expect(allTargets).toContain("神社");
    expect(allTargets).toContain("自宅");
  });

  it("中央広場 connects to the 4 streets + 龍神像 + 5 shops/警察署 (10 neighbors)", () => {
    const adj = villageAdjacency();
    const neighbors = adj.get(vloc("中央広場"))!;
    for (const n of ["南大街", "東大街", "北大街", "西大街", "龍神像", "花屋", "食料品店", "瞭望樓", "八百屋", "警察署"]) {
      expect(neighbors.has(vloc(n))).toBe(true);
    }
    expect(neighbors.size).toBe(10);
  });

  it("長屋前 connects to both streets + all 14 長屋 rooms", () => {
    const adj = villageAdjacency();
    const neighbors = adj.get(vloc("長屋前"))!;
    expect(neighbors.has(vloc("南大街"))).toBe(true);
    expect(neighbors.has(vloc("西大街"))).toBe(true);
    for (const n of ["雷鼓的房間", "八橋的房間", "弁弁的房間", "空的部屋", "蛮奇的房間", "蓮子的房間", "梅莉的房間", "雪的房間", "舞的房間", "公用廁所", "公用水井", "空的部屋(241)", "麟的房间", "空的部屋(243)"]) {
      expect(neighbors.has(vloc(n))).toBe(true);
    }
  });

  it("瞭望樓 (P220) walks ONLY to 中央広場 + 西大街 (type-2 edges to 門/南/東/北/龍神 excluded)", () => {
    const adj = villageAdjacency();
    const neighbors = adj.get(vloc("瞭望樓"))!;
    expect(neighbors.size).toBe(2);
    expect(neighbors.has(vloc("中央広場"))).toBe(true);
    expect(neighbors.has(vloc("西大街"))).toBe(true);
    // The type-2 visible-but-not-walkable targets must be absent.
    for (const n of ["人里的門", "南大街", "東大街", "北大街", "龍神像"]) {
      expect(neighbors.has(vloc(n))).toBe(false);
    }
  });

  it("龍神像 (P207) walks ONLY to 中央広場 + 北大街", () => {
    const adj = villageAdjacency();
    const neighbors = adj.get(vloc("龍神像"))!;
    expect(neighbors.size).toBe(2);
    expect(neighbors.has(vloc("中央広場"))).toBe(true);
    expect(neighbors.has(vloc("北大街"))).toBe(true);
  });

  it("dead-end room pairs: 蓮子↔梅莉, 雪↔舞, 銭湯↔貸切浴場, 警察署↔小兎姫私室, 阿求↔稗田邸", () => {
    const adj = villageAdjacency();
    const pairs: Array<[string, string]> = [
      ["蓮子的房間", "梅莉的房間"],
      ["雪的房間", "舞的房間"],
      ["銭湯", "貸切浴場"],
      ["警察署", "小兎姫私室"],
      ["阿求私室", "稗田邸"],
    ];
    for (const [a, b] of pairs) {
      expect(adj.get(vloc(a))?.has(vloc(b))).toBe(true);
      expect(adj.get(vloc(b))?.has(vloc(a))).toBe(true);
    }
  });

  it("雷鼓/八橋/弁弁 form a triangle + each connects to 長屋前", () => {
    const adj = villageAdjacency();
    const r = vloc("雷鼓的房間"), y = vloc("八橋的房間"), b = vloc("弁弁的房間");
    expect(adj.get(r)?.has(y)).toBe(true);
    expect(adj.get(r)?.has(b)).toBe(true);
    expect(adj.get(y)?.has(b)).toBe(true);
    for (const n of [r, y, b]) {
      expect(adj.get(n)?.has(vloc("長屋前"))).toBe(true);
    }
  });
});
