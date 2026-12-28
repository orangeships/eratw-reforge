// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDanmakuBattleState, createFishingGameState, type FishingGameSession } from '../../../../modernization/runtime/state/index.js';
import { drawBattle, drawDanmakuBackdrop, spellTheme } from './danmaku-renderer.js';
import { DANMAKU_PATTERNS } from '../../../../modernization/runtime/state/danmaku-game.js';
import { drawFishing } from './fishing-renderer.js';

afterEach(() => vi.restoreAllMocks());

function surface() {
  const ctx = {
    save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(), arc: vi.fn(),
    strokeRect: vi.fn(), createLinearGradient: () => ({ addColorStop: vi.fn() }),
    fillRect: vi.fn(), clearRect: vi.fn(), drawImage: vi.fn(), fillText: vi.fn(),
    setTransform: vi.fn(), setLineDash: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(),
    lineTo: vi.fn(), quadraticCurveTo: vi.fn(), stroke: vi.fn(), imageSmoothingEnabled: true,
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  const canvas = document.createElement('canvas');
  canvas.width = 480; canvas.height = 640;
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 960, 600));
  return { canvas, ctx };
}

const session: FishingGameSession = {
  id: 'era-render', seed: 19, spotId: 1, spotName: '雾之湖', partner: 0, startedAtTick: 480,
  rodId: 'bamboo', lineId: 'cotton', rodControl: 1, lineTension: 1, lineDurability: 100,
  catch: { itemId: 707, name: '鲫鱼', isLegendary: false, rank: 30, sizeCm: 26 },
  biteDelayMs: 1800, hookWindowMs: 900, difficulty: 30,
};

describe('ERA minigame presentation boundary', () => {
  it.each(['casting', 'waiting', 'hook', 'fighting', 'landed', 'escaped', 'snapped'] as const)(
    'preserves %s pixel performance on a black field without mutating gameplay', phase => {
      const { canvas, ctx } = surface();
      const game = { ...createFishingGameState(session), phase };
      const original = structuredClone(game);
      const random = vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('presentation consumed gameplay RNG'); });
      drawFishing(canvas, game, 26, session.spotName);
      expect(game).toEqual(original);
      expect(random).not.toHaveBeenCalled();
      expect(ctx.fillRect.mock.calls[0]).toEqual([0, 0, 384, 240]);
      expect(ctx.drawImage).not.toHaveBeenCalled();
      expect(ctx.imageSmoothingEnabled).toBe(false);
      expect(ctx.fillRect.mock.calls.length).toBeGreaterThan(1);
      expect(ctx.fillRect.mock.calls.every(args => args.every(Number.isInteger))).toBe(true);
    },
  );

  it('keeps fixed battle coordinates and the player point without painting scenery', () => {
    const { canvas, ctx } = surface();
    const game = createDanmakuBattleState({ mode: 'training', pattern: 'training', target: 0, targetName: '自机', seed: 19 });
    const original = structuredClone(game);
    drawBattle(canvas, game, false);
    expect(ctx.clearRect).toHaveBeenCalledTimes(1);
    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 480, 640);
    expect(ctx.drawImage).not.toHaveBeenCalled();
    expect(ctx.fillRect).toHaveBeenCalledWith(Math.round(game.playerX) - 1, Math.round(game.playerY) - 1, 3, 3);
    expect([canvas.width, canvas.height]).toEqual([480, 640]);
    expect(game).toEqual(original);
  });

  it('preserves pixel projectiles and the gravity phase without changing state', () => {
    const { canvas, ctx } = surface();
    const game = createDanmakuBattleState({ mode: 'duel', pattern: 'suika', target: 10, targetName: '萃香', seed: 19 });
    game.phase = 4; game.gravityStrength = .28;
    game.bullets.push({ id: 1, x: 40, y: 50, vx: 1, vy: 2, baseVx: 1, baseVy: 2, radius: 5, color: '#e9a56d', shape: 'petal', behavior: 'linear', age: 0, turn: 0, lockCount: 0, grazed: false });
    const original = structuredClone(game);
    vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('unexpected RNG'); });
    drawBattle(canvas, game, true);
    expect(ctx.drawImage).toHaveBeenCalledTimes(1);
    expect(ctx.imageSmoothingEnabled).toBe(false);
    expect(game).toEqual(original);
  });
});
it("uses distinct battle scenery while keeping reduced motion fixed and gameplay intact", () => {
  const { canvas, ctx } = surface();
  const state = createDanmakuBattleState({ mode: "duel", pattern: "aunn", target: 120, targetName: "阿吽", seed: 1 });
  state.frame = 120;
  const original = JSON.stringify(state);
  for (const pattern of ["aunn", "suika", "aunn"]) {
    drawDanmakuBackdrop(canvas.getContext("2d")!, state, pattern, true);
  }
  const layers = ctx.drawImage.mock.calls.map(args => args[0]);
  expect(layers[0]).not.toBe(layers[1]);
  expect(layers[0]).toBe(layers[2]);
  expect(ctx.rotate.mock.calls[0]?.[0]).toBe(0);
  expect(JSON.stringify(state)).toBe(original);
});

it("assigns every shrine spell set its own palette and keeps the phase pulse out of reduced motion", () => {
  const { canvas, ctx } = surface();
  const patterns = Object.keys(DANMAKU_PATTERNS);
  expect(new Set(patterns.map(id => spellTheme(id).accent)).size).toBe(patterns.length);
  const game = createDanmakuBattleState({ mode: "training", pattern: "reimu", target: 1, targetName: "灵梦", seed: 1, trainingPhase: 4 });
  const target = canvas.getContext("2d")!;
  drawDanmakuBackdrop(target, game, "reimu", true);
  const still = ctx.arc.mock.calls.length;
  ctx.arc.mockClear();
  drawDanmakuBackdrop(target, game, "reimu", false);
  expect(ctx.arc.mock.calls.length).toBe(still + 1);
});
