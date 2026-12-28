import { describe, expect, it } from "vitest";
import {
  advanceStoneSimulation,
  createStoneSimulation,
  replayStoneOperations,
  stoneCandidate,
  stoneCandidateQueue,
  stoneFit,
  stoneBalance,
  stoneOperationFromKeyboard,
  stoneOperationFromPointer,
  stoneReplayFromSimulation,
  STONE_RETURN_DELAY_FRAMES,
  stoneWorldVertices,
  type StoneBody,
  type StonePlacementOperation,
} from "../../../runtime/state/stone-contest-physics.js";

function stack(count = 6): StonePlacementOperation[] {
  return Array.from({ length: count }, (_, index) => ({
    kind: "place" as const,
    frame: index * 65,
    actor: "player" as const,
    xQ: 5_000,
    rotationQ: 0,
    sizeQ: 2,
    motifQ: index % 4,
    candidateId: index,
  }));
}

function block(id: number, xQ: number, yQ: number): StoneBody {
  return {
    id, actor: "player", candidateId: id, xQ, yQ, angleQ: 0, widthQ: 800, heightQ: 400,
    verticesQ: [{ xQ: -400, yQ: -200 }, { xQ: 400, yQ: -200 }, { xQ: 400, yQ: 200 }, { xQ: -400, yQ: 200 }],
    motifQ: 0, vxQ: 0, vyQ: 0, angularVelocityQ: 0, state: "stacked", stable: true, restFrames: 20,
    failedAt: null, groundedAt: null, supportedBy: id === 0 ? [-1] : [id - 1],
  };
}

function fixture(...bodies: StoneBody[]) {
  return { ...createStoneSimulation(), frame: 0, bodies };
}

describe("stone contest fixed-step polygon physics", () => {
  it("does not count a brief collision or an unsupported floating stone", () => {
    const base = block(0, 5000, 200);
    const touching = { ...block(1, 5000, 600), stable: false };
    const floating = { ...block(2, 5000, 1000), supportedBy: [] };
    expect(stoneReplayFromSimulation(fixture(base, touching, floating), []).stableCount).toBe(1);
  });

  it("keeps a centred stack supported and counts both genuinely settled stones", () => {
    const simulation = advanceStoneSimulation(fixture(block(0, 5000, 200), block(1, 5000, 600)), [], {}, 150);
    expect(stoneReplayFromSimulation(simulation, [])).toMatchObject({ stableCount: 2, failedCount: 0 });
  });

  it("wakes a settled stone when its support is gone", () => {
    const upper = block(1, 5000, 1600);
    const simulation = advanceStoneSimulation(fixture(upper), [], {}, 5);
    expect(simulation.bodies[0]!.yQ).toBeLessThan(upper.yQ - 100);
    expect(simulation.bodies[0]!.stable).toBe(false);
  });

  it("tips an overhanging rock instead of gluing it to the lower stone", () => {
    // Measure rotation during the fall. It can land flat again on the platform.
    const tipping = advanceStoneSimulation(fixture(block(0, 5000, 200), block(1, 5500, 600)), [], {}, 6);
    expect(Math.abs(tipping.bodies[1]!.angleQ)).toBeGreaterThan(50);
    const simulation = advanceStoneSimulation(tipping, [], {}, 60);
    expect(simulation.bodies[1]!.failedAt).not.toBeNull();
    expect(stoneReplayFromSimulation(simulation, []).stableCount).toBeLessThan(2);
  });

  it("detects collapse from rotated lowest vertices before the rock reaches ground", () => {
    const second = block(1, 5000, 1700);
    const third = { ...block(2, 6500, 1800), angleQ: 600 };
    expect(third.yQ).toBeGreaterThan(second.yQ);
    expect(Math.min(...stoneWorldVertices(third).map((p) => p.yQ))).toBeLessThan(Math.min(...stoneWorldVertices(second).map((p) => p.yQ)));
    const simulation = advanceStoneSimulation(fixture(block(0, 5000, 200), second, third), [], {}, 1);
    expect(simulation.bodies[2]).toMatchObject({ failedAt: 1, groundedAt: null });
    expect(stoneReplayFromSimulation(simulation, []).collapsedAt).toBe(2);
  });

  it("rejects a second ground stone and returns it at exactly two seconds, even at rest", () => {
    const landed = advanceStoneSimulation(fixture(block(0, 4000, 200), block(1, 6000, 200)), [], {}, 1);
    expect(landed.bodies[0]!.failedAt).toBeNull();
    expect(landed.bodies[1]).toMatchObject({ failedAt: 1, groundedAt: 1 });
    const before = advanceStoneSimulation(landed, [], {}, STONE_RETURN_DELAY_FRAMES);
    expect(before.bodies[1]!.state).not.toBe("returned");
    expect(stoneReplayFromSimulation(before, []).stableCount).toBe(1);
    const after = advanceStoneSimulation(before, [], {}, STONE_RETURN_DELAY_FRAMES + 1);
    expect(after.bodies[1]!.state).toBe("returned");
    expect(after.bodies[0]!.state).toBe("stacked");
  });

  it("offers recovered stones once and removes them from the library when reused", () => {
    const operations = stack(2);
    const returned = { ...block(1, 6000, 200), state: "returned" as const, failedAt: 1, groundedAt: 1 };
    expect(stoneCandidateQueue(12, 0, operations, [returned]).map((c) => c.candidateId)).toEqual([2, 3, 4, 1]);
    const reused = { ...operations[1]!, frame: 300 };
    const current = { ...block(2, 5000, 6250), candidateId: 1, state: "falling" as const };
    expect(stoneCandidateQueue(12, 0, [...operations, reused], [returned, current]).map((c) => c.candidateId)).toEqual([2, 3, 4]);
  });

  it("replays the same seeded gravity/collision stream byte-identically", () => {
    const operations = stack();
    const config = { seed: 633, difficulty: 3 };
    const first = replayStoneOperations(operations, config);
    expect(first).toEqual(replayStoneOperations(structuredClone(operations), config));
    expect(first.bodies).toHaveLength(6);
    expect(first.rhythmPermil).toBe(1_000);
    expect(first.motifPermil).toBe(1_000);
    expect(first.bodies.some((body) => Math.abs(body.angleQ) > 0)).toBe(true);
  });

  it("generates three irregular candidates and makes harder stones less regular", () => {
    const easy = stoneCandidateQueue(77, 0, []);
    const hard = stoneCandidateQueue(77, 8, []);
    expect(easy).toHaveLength(3);
    expect(new Set(easy.map((candidate) => candidate.candidateId)).size).toBe(3);
    expect(easy.every((candidate) => candidate.verticesQ.length >= 6)).toBe(true);
    expect(hard.reduce((sum, candidate) => sum + candidate.irregularityQ, 0)).toBeGreaterThan(easy.reduce((sum, candidate) => sum + candidate.irregularityQ, 0));
    expect(stoneCandidate(77, 2, 8)).toEqual(stoneCandidate(77, 2, 8));
  });

  it("varies pebble outlines without losing convexity or forcing two long parallel sides", () => {
    const counts = new Set<number>();
    const ratios: number[] = [];
    for (let id = 0; id < 200; id++) {
      const stone = stoneCandidate(633, id, id % 9);
      const v = stone.verticesQ;
      counts.add(v.length);
      for (let i = 0; i < v.length; i++) {
        const a = v[i]!, b = v[(i + 1) % v.length]!, c = v[(i + 2) % v.length]!;
        expect((b.xQ - a.xQ) * (c.yQ - b.yQ) - (b.yQ - a.yQ) * (c.xQ - b.xQ)).toBeGreaterThan(0);
      }
      const length = (i: number) => Math.hypot(v[i]!.xQ - v[i + 1]!.xQ, v[i]!.yQ - v[i + 1]!.yQ);
      ratios.push(length(0) / length(v.length / 2));
    }
    expect(counts.size).toBeGreaterThanOrEqual(4);
    expect(Math.min(...ratios)).toBeLessThan(.65);
    expect(Math.max(...ratios)).toBeGreaterThan(1.5);
  });

  it("replenishes only the selected candidate slot", () => {
    const before = stoneCandidateQueue(12, 2, []);
    const operation = { ...stack(1)[0]!, candidateId: before[1]!.candidateId, sizeQ: before[1]!.sizeQ };
    const after = stoneCandidateQueue(12, 2, [operation]);
    expect(after.map((candidate) => candidate.candidateId)).toEqual([0, 2, 3]);
  });

  it("maps mouse/touch and keyboard positions to the same candidate release", () => {
    const pointer = stoneOperationFromPointer(90, 350, 100, 500, 2, 3, 1, "player", 7);
    const keyboard = stoneOperationFromKeyboard(90, 5_000, 2, 3, 1, "player", 7);
    expect(pointer).toEqual(keyboard);
    expect(replayStoneOperations([pointer], { seed: 9, difficulty: 4 })).toEqual(replayStoneOperations([keyboard], { seed: 9, difficulty: 4 }));
  });

  it("returns a stone that misses the platform and lets the small hat rescue one", () => {
    const operation = { ...stack(1)[0]!, xQ: 9_000 };
    expect(replayStoneOperations([operation], { seed: 7, difficulty: 2 })).toMatchObject({ collapsedAt: 0, returnedCount: 1, stableCount: 0, rescued: false });
    expect(replayStoneOperations([operation], { seed: 7, difficulty: 2, rescueCollapse: true })).toMatchObject({ returnedCount: 0, stableCount: 1, rescued: true });
  });

  it("keeps a settled stone stable instead of toggling it back to falling", () => {
    const result = replayStoneOperations([
      { ...stack(1)[0]!, frame: 0, xQ: 5_000 },
    ], { seed: 633, difficulty: 2, untilFrame: 240 });
    expect(result.returnedCount).toBe(0);
    expect(result.stableCount).toBe(1);
    expect(result.bodies[0]?.stable).toBe(true);
    expect(result.bodies[0]?.state).toBe("stacked");
  });

  it("incremental live stepping equals the authoritative full replay", () => {
    const operations = stack(4);
    const config = { seed: 88, difficulty: 5 };
    let simulation = createStoneSimulation(config);
    simulation = advanceStoneSimulation(simulation, operations, config, 120);
    simulation = advanceStoneSimulation(simulation, operations, config, 420);
    const incremental = stoneReplayFromSimulation(simulation, operations);
    const full = replayStoneOperations(operations, { ...config, untilFrame: 420 });
    expect(incremental).toEqual(full);
  });

  it("replays a placement accepted at an already-rendered frame instead of spawning it one step late", () => {
    const config = { seed: 88, difficulty: 3 };
    const operations = stack(2);
    const before = advanceStoneSimulation(createStoneSimulation(config), [operations[0]!], config, 65);
    const after = advanceStoneSimulation(before, operations, config, 180);
    expect(stoneReplayFromSimulation(after, operations)).toEqual(replayStoneOperations(operations, { ...config, untilFrame: 180 }));
  });

  it("rebuilds when a partner placement is inserted ahead of an already simulated player placement", () => {
    const config = { seed: 633, difficulty: 2 };
    const operations = stack(2);
    const before = advanceStoneSimulation(createStoneSimulation(config), operations, config, 100);
    const expanded = [...operations, { ...operations[0]!, actor: "partner" as const, frame: 50, candidateId: 100000 }];
    const after = advanceStoneSimulation(before, expanded, config, 200);
    expect(stoneReplayFromSimulation(after, expanded)).toEqual(replayStoneOperations(expanded, { ...config, untilFrame: 200 }));
  });
});

describe("real candidate stacks", () => {
  it.each([1, 7, 77, 633])("settles irregular centred drops without sliding the base, seed %i", seed => {
    const ops = stack(4);
    const cfg = { seed, difficulty: 0 };
    let simulation = createStoneSimulation();
    for (const [i, op] of ops.entries()) {
      op.rotationQ = -stoneFit(stoneCandidate(seed, i), 0, simulation.bodies.at(-1)).error / 5;
      simulation = advanceStoneSimulation(simulation, ops.slice(0, i + 1), cfg, op.frame + 80);
      expect(stoneReplayFromSimulation(simulation, ops).stableCount).toBe(i + 1);
    }
    const result = replayStoneOperations(ops, cfg);
    expect(result).toMatchObject({ stableCount: 4, failedCount: 0 });
    expect(result.bodies.map(b => b.supportedBy)).toEqual([[-1], [0], [1], [2]]);
  });

  it("raises the release line and keeps small aiming errors playable beyond the initial height", () => {
    // A playable path through the actual three-stone tray. Some short
    // faces need a smaller correction than a full left/right keypress.
    const picks = [0, 2, 1, 4, 6, 3, 7, 5, 8, 10, 12, 13, 14, 11];
    const offsets = [-80, 0, -80, 0, -80, 40, -20, 0, -40, 0, -80, 0, -80, 40];
    const ops = stack(14).map((op, i) => ({ ...op, candidateId: picks[i]!, xQ: 5000 + offsets[i]! }));
    const cfg = { seed: 12, difficulty: 3 };
    let sim = createStoneSimulation();
    for (const [i, op] of ops.entries()) {
      const tray = stoneCandidateQueue(cfg.seed, cfg.difficulty, ops.slice(0, i), sim.bodies);
      const stone = tray.find(s => s.candidateId === op.candidateId);
      expect(stone).toBeDefined();
      op.sizeQ = stone!.sizeQ;
      op.rotationQ = -stoneFit(stone!, 0, sim.bodies.at(-1)).error / 5;
      sim = advanceStoneSimulation(sim, ops.slice(0, i + 1), cfg, op.frame + 60);
    }
    const result = replayStoneOperations(ops, cfg);
    expect(result.heightQ).toBeGreaterThan(6250);
    expect(result.stableCount).toBe(14);
  });

  it("does not turn a gap into support or count an off-centre drop", () => {
    const gap = advanceStoneSimulation(fixture(block(0, 5000, 200), block(1, 5000, 660)), [], {}, 1);
    expect(gap.bodies[1]?.stable).toBe(false);
    const ops = stack(2);
    ops[1]!.xQ = 6800;
    expect(replayStoneOperations(ops, { seed: 633 })).toMatchObject({ stableCount: 1, returnedCount: 1 });
  });
});

describe("parallel bearing faces and tower load", () => {
  it.each([1, 7, 77, 633])("requires an exact second face even on easy, seed %i", seed => {
    const ops = stack(2);
    const cfg = { seed, difficulty: 0, supportToleranceQ: 700 };
    const base = replayStoneOperations(ops.slice(0, 1), cfg).bodies[0]!;
    const stone = stoneCandidate(seed, 1);
    const fit = stoneFit(stone, 0, base);
    expect(fit.slips).toBe(true);
    expect(replayStoneOperations(ops, cfg)).toMatchObject({ stableCount: 1, returnedCount: 1 });
    ops[1]!.rotationQ = -fit.error / 5 + 1;
    expect(replayStoneOperations(ops, cfg).stableCount).toBe(1);
    ops[1]!.rotationQ--;
    const pile = replayStoneOperations(ops, cfg);
    expect(pile.stableCount).toBe(2);
    const top = stoneWorldVertices(pile.bodies[0]!);
    const bottom = stoneWorldVertices(pile.bodies[1]!);
    const a = top[top.length / 2]!, b = top[top.length / 2 + 1]!;
    const line = (x: number) => a.yQ + (x - a.xQ) * (b.yQ - a.yQ) / (b.xQ - a.xQ);
    for (const p of bottom.slice(0, 2)) expect(Math.abs(p.yQ - line(p.xQ))).toBeLessThan(.01);
  });

  it("overturns after several individually supported offsets in the same direction", () => {
    const pile = Array.from({ length: 6 }, (_, i) => block(i, 5000 + 140 * i, 200 + 400 * i));
    for (let i = 1; i < pile.length; i++) {
      expect(stoneBalance(pile.slice(i - 1, i + 1)).margin).toBeGreaterThan(0);
    }
    expect(stoneBalance(pile).margin).toBeLessThan(0);
    const fallen = advanceStoneSimulation(fixture(...pile), [], {}, 180);
    expect(stoneReplayFromSimulation(fallen, []).stableCount).toBeLessThan(6);
    expect(fallen.bodies.at(-1)!.failedAt).not.toBeNull();
  });

  it("stays upright with alternating offsets on the same parallel faces", () => {
    const pile = Array.from({ length: 8 }, (_, i) => block(i, 5000 + (i % 2) * 140, 200 + 400 * i));
    expect(stoneBalance(pile).margin).toBeGreaterThan(0);
    expect(stoneReplayFromSimulation(advanceStoneSimulation(fixture(...pile), [], {}, 180), []).stableCount).toBe(8);
  });
});
