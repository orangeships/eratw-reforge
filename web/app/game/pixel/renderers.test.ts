// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDanmakuBattleState, createFishingGameState, type FishingGameSession } from '../../../../modernization/runtime/state/index.js';
import { drawPixelBattle, drawPixelFishing } from './renderers.js';
import { drawPixelSprite, PIXEL_ART } from './sprites.js';

afterEach(() => vi.restoreAllMocks());

function surface() {
  const ctx = { fillRect: vi.fn(), clearRect: vi.fn(), drawImage: vi.fn(), imageSmoothingEnabled: true, globalAlpha: 1, fillStyle: '' };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  const canvas = document.createElement('canvas');
  canvas.width = 480; canvas.height = 640;
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 960, 600));
  return { canvas, ctx };
}

const session: FishingGameSession = {
  id: 'pixel-render', seed: 19, spotId: 1, spotName: '雾之湖', partner: 0, startedAtTick: 480,
  rodId: 'bamboo', lineId: 'cotton', rodControl: 1, lineTension: 1, lineDurability: 100,
  catch: { itemId: 707, name: '鲫鱼', isLegendary: false, rank: 30, sizeCm: 26 },
  biteDelayMs: 1800, hookWindowMs: 900, difficulty: 30,
};

describe('pixel minigame presentation boundary', () => {
  it('accepts only bounded sprites and declared colors in the creator-editable art file', () => {
    for (const art of Object.values(PIXEL_ART)) {
      expect(art.rows.length).toBeGreaterThan(0);
      expect(art.rows.length).toBeLessThanOrEqual(32);
      for (const row of art.rows) {
        expect(row.length).toBeLessThanOrEqual(32);
        expect([...row].every(pixel => pixel === '.' || !!art.colors[pixel])).toBe(true);
      }
    }
  });
  it.each(['casting', 'waiting', 'hook', 'fighting'] as const)('renders fishing %s without changing physics or consuming randomness', phase => {
    const { canvas, ctx } = surface();
    const game = { ...createFishingGameState(session), phase };
    const before = structuredClone(game);
    const random = vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('presentation consumed gameplay randomness'); });
    drawPixelFishing(canvas, game, 26, session.spotName);
    expect(game).toEqual(before);
    expect(random).not.toHaveBeenCalled();
    expect(ctx.imageSmoothingEnabled).toBe(false);
    expect(ctx.drawImage).toHaveBeenCalled();
    expect(ctx.fillRect.mock.calls.every(args => args.every(Number.isInteger))).toBe(true);
  });

  it('keeps the bullet world intact, including the hidden-HP gravity phase', () => {
    const { canvas, ctx } = surface();
    const game = createDanmakuBattleState({ mode: 'duel', pattern: 'suika', target: 10, targetName: '萃香', seed: 19 });
    game.phase = 4; game.gravityStrength = .28;
    game.bullets.push({ id: 1, x: 40, y: 50, vx: 1, vy: 2, baseVx: 1, baseVy: 2, radius: 5, color: '#e9a56d', shape: 'petal', behavior: 'linear', age: 0, turn: 0, lockCount: 0, grazed: false });
    const before = structuredClone(game);
    vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('unexpected random'); });
    drawPixelBattle(canvas, game, true);
    expect(game).toEqual(before);
    expect([canvas.width, canvas.height]).toEqual([480, 640]);
    expect(ctx.imageSmoothingEnabled).toBe(false);
    expect(ctx.drawImage).toHaveBeenCalled();
  });

  it('uses integer pixels when a small fish sprite is downscaled', () => {
    const { ctx } = surface();
    drawPixelSprite(ctx as unknown as CanvasRenderingContext2D, 'fish', 3.2, 4.6, .65, true);
    expect(ctx.fillRect.mock.calls.length).toBeGreaterThan(0);
    expect(ctx.fillRect.mock.calls.every(args => args.every(Number.isInteger))).toBe(true);
  });
  it('clears transparently above ASCII scenery and draws only a point for the player', () => {
    const { canvas, ctx } = surface();
    const game = createDanmakuBattleState({ mode: 'training', pattern: 'training', target: 0, targetName: '自机', seed: 19 });
    const original = structuredClone(game);
    drawPixelBattle(canvas, game, false, false);
    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 480, 640);
    expect(ctx.fillRect).toHaveBeenCalledWith(Math.round(game.playerX) - 1, Math.round(game.playerY) - 1, 3, 3);
    expect(game).toEqual(original);
  });
});
