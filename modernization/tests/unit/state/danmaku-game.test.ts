import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { describe, expect, it } from "vitest";
import {
  createDanmakuBattleState,
  danmakuBossMeterVisible,
  danmakuPhaseCount,
  danmakuPhaseLabel,
  danmakuTrainingFrames,
  isRealtimeDanmakuTarget,
  patternForTarget,
  stepDanmakuBattle,
  type DanmakuBattleConfig,
} from "../../../runtime/state/danmaku-game.js";

const aunn: DanmakuBattleConfig = {
  mode: "duel", target: 120, targetName: "阿吽", pattern: "aunn", seed: 1,
};

describe("full-screen danmaku fixed-step core", () => {
  it("uses the selected consumable and gear to change real projectile damage, interval, starting lives and B", () => {
    const base = { ...aunn, attackPower: 10 };
    const load = (gipsLevel: number, assistItem?: number): DanmakuBattleConfig => ({ ...base, loadout: { gipsLevel, assistItem } });
    const frames = (config: DanmakuBattleConfig, count: number) => {
      let state = createDanmakuBattleState(config);
      for (let i = 0; i < count; i++) state = stepDanmakuBattle(state, config).state;
      return state;
    };
    expect(frames(base, 5).shots[0]?.damage).toBe(10);
    expect(frames(load(5), 5).shots[0]?.damage).toBeLessThan(10);
    expect(frames(load(0, 852), 5).shots[0]?.damage).toBe(12);
    expect(frames(load(0, 851), 4).shots).toHaveLength(2);
    expect(frames(base, 4).shots).toHaveLength(0);
    expect(createDanmakuBattleState(load(0, 856)).playerLives).toBe(4);
    expect(createDanmakuBattleState(load(0, 857)).bombs).toBe(3);
  });

  it("spends the snapshotted TSP only on actual hits and derives time-assist effects from replay", () => {
    const epitaph: DanmakuBattleConfig = { ...aunn, attackPower: 9, loadout: { gipsLevel: 0, assistItem: 870 }, assistTsp: 500, assistOpponentAbility: 3 };
    const collide = (state: ReturnType<typeof createDanmakuBattleState>, config: DanmakuBattleConfig) => stepDanmakuBattle({ ...state, invulnerableFrames: 0, bullets: [{
      id: 99, x: state.playerX, y: state.playerY, vx: 0, vy: 0, baseVx: 0, baseVy: 0, radius: 8, color: "#fff", shape: "orb", behavior: "linear", age: 0, turn: 0, lockCount: 0, grazed: false,
    }] }, config).state;
    const evaded = collide(createDanmakuBattleState(epitaph), epitaph);
    expect(evaded.tspSpent).toBe(500);
    expect(evaded.playerHp).toBe(75);
    const exhausted = collide(evaded, epitaph);
    expect(exhausted.tspSpent).toBe(500);
    expect(exhausted.playerHp).toBe(25);
    const king = { ...epitaph, loadout: { gipsLevel: 0, assistItem: 871 }, assistTsp: 2000 };
    const counter = collide(createDanmakuBattleState(king), king);
    expect(counter.tspSpent).toBe(2000);
    expect(counter.playerHp).toBe(100);
    expect(counter.bossHp).toBe(counter.bossMaxHp * .75);
  });
  it("keeps other opponents out of the realtime pattern set", () => {
    expect(patternForTarget(120, "duel")).toBe("aunn");
    expect(patternForTarget(10, "duel")).toBe("suika");
    expect(patternForTarget(1, "duel")).toBe("reimu");
    expect(patternForTarget(11, "duel")).toBe("training");
    expect(isRealtimeDanmakuTarget(11)).toBe(false);
  });

  it("moves more slowly while focused", () => {
    const normal = stepDanmakuBattle(createDanmakuBattleState(aunn), aunn, { up: false, down: false, left: false, right: true, focus: false }).state;
    const focused = stepDanmakuBattle(createDanmakuBattleState(aunn), aunn, { up: false, down: false, left: false, right: true, focus: true }).state;
    expect(normal.playerX).toBeGreaterThan(focused.playerX);
  });

  it("uses an automatic Bomb on a fatal hit before consuming a life", () => {
    const initial = createDanmakuBattleState(aunn);
    initial.invulnerableFrames = 0;
    initial.bullets = [0, 1, 2].map((id) => ({ id, x: initial.playerX, y: initial.playerY, vx: 0, vy: 0, baseVx: 0, baseVy: 0, radius: 8, color: "#fff", shape: "orb" as const, behavior: "linear" as const, age: 0, turn: 0, lockCount: 0, grazed: false }));
    let result = stepDanmakuBattle(initial, aunn);
    result = stepDanmakuBattle({ ...result.state, invulnerableFrames: 0 }, aunn);
    result = stepDanmakuBattle({ ...result.state, invulnerableFrames: 0 }, aunn);
    expect(result.state.bombs).toBe(1);
    expect(result.state.autoBombs).toBe(1);
    expect(result.state.playerLives).toBe(3);
    expect(result.events.map((event) => event.kind)).toContain("auto-bomb");
  });

  it("is deterministic for the same input sequence", () => {
    const inputs = Array.from({ length: 120 }, (_, frame) => ({ up: false, down: false, left: frame % 30 < 15, right: frame % 30 >= 15, focus: frame % 2 === 0 }));
    const run = () => inputs.reduce((state, input) => stepDanmakuBattle(state, aunn, input).state, createDanmakuBattleState(aunn));
    expect(run()).toEqual(run());
  });

  it("uses all four confirmed Aunn phases without the removed dividing lasers", () => {
    expect(danmakuPhaseCount(aunn)).toBe(4);
    let state = createDanmakuBattleState(aunn);
    state = stepDanmakuBattle({ ...state, bossHp: state.bossMaxHp * .74 }, aunn).state;
    expect(state.phase).toBe(2);
    state = stepDanmakuBattle({ ...state, bossHp: state.bossMaxHp * .49 }, aunn).state;
    expect(state.phase).toBe(3);
    state = stepDanmakuBattle({ ...state, bossHp: state.bossMaxHp * .24 }, aunn).state;
    expect(state.phase).toBe(4);
    expect(state.lasers).toEqual([]);
  });

  it("composes Suika's four cumulative phases and keeps phase 3→4 seamless", () => {
    const suika: DanmakuBattleConfig = { mode: "duel", target: 10, targetName: "萃香", pattern: "suika", seed: 3 };
    expect(danmakuPhaseCount(suika)).toBe(4);
    let state = createDanmakuBattleState(suika);
    for (let frame = 0; frame < 55; frame += 1) state = stepDanmakuBattle(state, suika).state;
    expect(state.bullets.length).toBeGreaterThan(0);

    state = stepDanmakuBattle({ ...state, bossHp: state.bossMaxHp * .74 }, suika).state;
    expect(state.phase).toBe(2);
    for (let frame = 0; frame < 20; frame += 1) state = stepDanmakuBattle(state, suika).state;
    expect(state.emitters).toHaveLength(4);

    state = stepDanmakuBattle({ ...state, bossHp: state.bossMaxHp * .49 }, suika).state;
    expect(state.phase).toBe(3);
    expect(danmakuBossMeterVisible(state, suika)).toBe(false);
    for (let frame = 0; frame < 120; frame += 1) state = stepDanmakuBattle(state, suika).state;
    expect(state.bullets.some((bullet) => bullet.radius >= 17 && bullet.color.includes("7"))).toBe(true);

    const carriedBulletIds = new Set(state.bullets.map((bullet) => bullet.id));
    state = stepDanmakuBattle({ ...state, bossHp: state.bossMaxHp * .24 }, suika).state;
    expect(state.phase).toBe(4);
    expect(state.gravityStrength).toBeGreaterThan(0);
    expect(state.bullets.some((bullet) => carriedBulletIds.has(bullet.id))).toBe(true);
  });

  it("interleaves the first two Aunn movement grammars in solo training", () => {
    const training: DanmakuBattleConfig = { mode: "training", target: 0, targetName: "自机", pattern: "training", seed: 7 };
    const seen = new Set<string>();
    let state = createDanmakuBattleState(training);
    for (let frame = 0; frame < 260; frame += 1) {
      state = stepDanmakuBattle(state, training).state;
      state.bullets.forEach((bullet) => seen.add(bullet.behavior));
    }
    expect(seen).toContain("aunn-bend");
    expect(seen).toContain("aunn-dog");
  });

  it("keeps auto-fire and hit feedback in training without consuming duel resources", () => {
    const training: DanmakuBattleConfig = { mode: "training", target: 0, targetName: "自机", pattern: "training", seed: 7 };
    const initial = createDanmakuBattleState(training);
    initial.invulnerableFrames = 0;
    initial.bullets = [{ id: 1, x: initial.playerX, y: initial.playerY, vx: 0, vy: 0, baseVx: 0, baseVy: 0, radius: 8, color: "#fff", shape: "orb", behavior: "linear", age: 0, turn: 0, lockCount: 0, grazed: false }];
    let state = stepDanmakuBattle(initial, training).state;
    expect(state.hits).toBe(1);
    expect(state.playerHp).toBe(75);
    expect(state.playerLives).toBe(99);
    expect(state.bombs).toBe(0);
    for (let frame = 0; frame < 5; frame += 1) state = stepDanmakuBattle(state, training).state;
    expect(state.shots.length).toBeGreaterThan(0);
  });
});

describe("shrine duels and targeted practice", () => {
  const targets = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 57, 71, 120, 158, 159, 166];
  it("assigns each resident a separate pattern in both modes", () => {
    const ids = targets.map((target) => patternForTarget(target, "duel"));
    expect(new Set(ids).size).toBe(targets.length);
    for (const target of targets) {
      expect(isRealtimeDanmakuTarget(target)).toBe(true);
      expect(patternForTarget(target, "training")).toBe(patternForTarget(target, "duel"));
    }
  });

  it.each(targets)("plays all four cards for target %i and isolates each in practice", (target) => {
    const config = { ...aunn, target, pattern: patternForTarget(target, "duel"), attackPower: 8 };
    expect(danmakuPhaseCount(config)).toBe(4);
    let duel = createDanmakuBattleState(config);
    const labels = new Set<string>();
    const volleys = new Set<string>();
    for (const phase of [1, 2, 3, 4] as const) {
      const practice = { ...config, mode: "training" as const, trainingPhase: phase };
      let state = createDanmakuBattleState(practice);
      expect(state.bossMaxHp).toBe(duel.bossMaxHp / 4);
      expect(state.phase).toBe(phase);
      const previousX = duel.bossX;
      const step = stepDanmakuBattle({ ...duel, bossHp: (5 - phase) * state.bossMaxHp }, config);
      duel = step.state;
      expect(duel.phase).toBe(phase);
      if (phase > 1) {
        expect(step.events).toContainEqual({ kind: "phase" });
        expect(Math.abs(duel.bossX - previousX)).toBeLessThan(2);
      }
      const label = danmakuPhaseLabel(state, practice);
      expect(label).toBe(danmakuPhaseLabel(duel, config));
      labels.add(label);
      for (let frame = 0; frame < 160; frame++) state = stepDanmakuBattle(state, practice).state;
      expect(state.phase).toBe(phase);
      expect(state.bullets.length).toBeGreaterThan(0);
      expect(state.bullets.every((b) => Number.isFinite(b.x + b.y))).toBe(true);
      volleys.add(JSON.stringify(state.bullets.map((b) => [b.color, b.x, b.y])));
      const aim = state.bossX + (target === 120 && phase >= 3 ? 68 : 0);
      const last = stepDanmakuBattle({ ...state, bossHp: 1, shots: [{ id: 1, x: aim, y: state.bossY, vy: 0, damage: 8 }] }, practice);
      expect(last.state).toMatchObject({ phase, status: "complete", bossHp: 0 });
      expect(last.events).toEqual([{ kind: "end" }]);
    }
    expect(labels.size).toBe(4);
    expect(volleys.size).toBe(4);
  });

  it("hits either visible guardian but misses the gap between the twins", () => {
    const config = { ...aunn, mode: "training" as const, trainingPhase: 3 as const, attackPower: 8 };
    const state = createDanmakuBattleState(config);
    state.shots = [-68, 0, 68].map((dx, id) => ({ id, x: state.bossX + dx, y: state.bossY, vy: 0, damage: 8 }));
    const next = stepDanmakuBattle(state, config).state;
    expect(next.bossHp).toBe(state.bossHp - 16);
    expect(next.shots.map(shot => shot.id)).toEqual([1]);
  });

  it("uses the frozen attack per shot for duels, targeted practice and solo practice", () => {
    for (const mode of ["duel", "training"] as const) {
      for (const target of mode === "duel" ? [1] : [0, 1]) {
        for (const attackPower of [6, 11, 16]) {
          const config = { ...aunn, mode, target, pattern: patternForTarget(target, mode), attackPower };
          let state = createDanmakuBattleState(config);
          for (let frame = 0; frame < 5; frame++) state = stepDanmakuBattle(state, config).state;
          expect(state.shots.map((shot) => shot.damage)).toEqual([attackPower, attackPower]);
          state = stepDanmakuBattle({ ...state, shots: state.shots.map((shot) => ({ ...shot, y: state.bossY })) }, config).state;
          expect(state.bossMaxHp - state.bossHp).toBe(2 * attackPower);
        }
      }
    }
  });

  it("times out training and preserves the old ten-second non-damaging course for legacy replays", () => {
    const legacy = { ...aunn, mode: "training" as const, pattern: "training" as const };
    const targeted = { ...aunn, mode: "training" as const, trainingPhase: 3 as const, attackPower: 8 };
    expect(danmakuTrainingFrames(legacy)).toBe(600);
    expect(danmakuTrainingFrames(targeted)).toBe(1800);
    for (const config of [legacy, targeted]) {
      const state = createDanmakuBattleState(config);
      const step = stepDanmakuBattle({ ...state, frame: danmakuTrainingFrames(config) - 1 }, config);
      expect(step.state.status).toBe("complete");
    }
    let state = createDanmakuBattleState(legacy);
    for (let frame = 0; frame < 599; frame++) state = stepDanmakuBattle(state, legacy).state;
    expect(state).toMatchObject({ status: "active", bossHp: 1 });
  });
});

it("spends a full graze charge once, preserving automatic bombs and deterministic replay", () => {
  const input = { left: false, right: false, up: false, down: false, focus: false, burst: true };
  const state = { ...createDanmakuBattleState(aunn), spirit: 96 };
  const step = stepDanmakuBattle(state, aunn, input);
  expect(step.state.bursts).toBe(0);
  const ready = { ...step.state, spirit: 100, invulnerableFrames: 0 };
  expect(stepDanmakuBattle({ ...ready, invulnerableFrames: 120 }, aunn, input).state.invulnerableFrames).toBe(119);
  const fired = stepDanmakuBattle(ready, aunn, input);
  expect(fired.events).toContainEqual({ kind: "burst" });
  expect(fired.state).toMatchObject({ spirit: 0, bursts: 1, bombs: state.bombs, bullets: [], invulnerableFrames: 90 });
  expect(stepDanmakuBattle(ready, aunn, input)).toEqual(fired);
  expect(stepDanmakuBattle(fired.state, aunn, input).state.bursts).toBe(1);
});

it("extends the realtime burst protection by ten percent with the frozen three-droplets blessing", () => {
  const config: DanmakuBattleConfig = { ...aunn, bombBoost: true };
  const state = { ...createDanmakuBattleState(config), spirit: 100, invulnerableFrames: 0 };
  const result = stepDanmakuBattle(state, config, { left: false, right: false, up: false, down: false, focus: false, burst: true });
  expect(result.state.invulnerableFrames).toBe(99);
});

it("restores manual burst inputs, ignoring forged values and retaining legacy frames", () => {
  const baseline = buildEmptyGameState();
  const idle = { up: false, down: false, left: false, right: false, focus: false };
  const session = { id: "burst", commandNo: 480, config: aunn, startedAtTick: 0,
    inputFrames: [idle, { ...idle, burst: true }, { ...idle, burst: "true" }] };
  const restored = migrateGameState({ ...baseline, danmakuBattle: session }, baseline).state;
  expect(restored.danmakuBattle?.inputFrames).toEqual([idle, { ...idle, burst: true }, idle]);
});
