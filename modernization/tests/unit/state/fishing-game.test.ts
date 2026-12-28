import { describe, expect, it } from "vitest";
import { buyFishingGear, defaultFishingGear } from "../../../runtime/state/fishing.js";
import { clampFishingCastPoint, createFishingGameState, EMPTY_FISHING_INPUT, stepFishingGame, type FishingGameInput, type FishingGameSession } from "../../../runtime/state/fishing-game.js";

const SESSION: FishingGameSession = {
  id: "test", seed: 7, spotId: 1, spotName: "霧之湖", partner: 0, startedAtTick: 0,
  rodId: "kourindou", lineId: "silk", rodControl: 1.12, lineTension: 1.18, lineDurability: 170,
  catch: { itemId: 707, name: "鲫鱼", isLegendary: false, rank: 30, sizeCm: 24 },
  biteDelayMs: 1000, hookWindowMs: 900, difficulty: 30,
};

const input = (patch: Partial<FishingGameInput> = {}): FishingGameInput => ({ ...EMPTY_FISHING_INPUT, ...patch });

describe("fishing game", () => {
  it("runs cast -> wait -> hook -> fight", () => {
    let state = createFishingGameState(SESSION);
    state = stepFishingGame(state, SESSION, input({ action: true, aimX: state.shadows[0]!.x, aimY: state.shadows[0]!.y })).state;
    expect(state.phase).toBe("waiting");
    for (let i = 0; i < 80 && state.phase === "waiting"; i += 1) state = stepFishingGame(state, SESSION, input(), 50).state;
    expect(state.phase).toBe("hook");
    state = stepFishingGame(state, SESSION, input({ action: true })).state;
    expect(state.phase).toBe("fighting");
  });

  it("missed hook window escapes", () => {
    let state = { ...createFishingGameState(SESSION), phase: "hook" as const };
    for (let i = 0; i < 19; i += 1) state = stepFishingGame(state, SESSION, input(), 50).state;
    expect(state.phase).toBe("escaped");
  });

  it("clamps pointer casts into the top-down fan and rewards dense shadows", () => {
    const initial = createFishingGameState(SESSION);
    const clamped = stepFishingGame(initial, SESSION, input({ aimX: -500, aimY: 400 })).state;
    expect(clamped.aimX).toBeGreaterThanOrEqual(0);
    expect(clamped.aimY).toBeLessThan(92);

    const candidates = initial.shadows.map((shadow) => stepFishingGame(initial, SESSION, input({ action: true, aimX: shadow.x, aimY: shadow.y })).state);
    const densest = candidates.reduce((best, candidate) => candidate.castDensity > best.castDensity ? candidate : best);
    const sparsePoint = clampFishingCastPoint(50, 22);
    const sparse = stepFishingGame(initial, SESSION, input({ action: true, aimX: sparsePoint.x, aimY: sparsePoint.y })).state;
    expect(densest.castDensity).toBeGreaterThan(sparse.castDensity);
    expect(densest.biteTargetMs).toBeLessThan(sparse.biteTargetMs);
  });

  it("fish stamina drains steadily while a missed direction consumes line", () => {
    const state = { ...createFishingGameState(SESSION), phase: "fighting" as const };
    const missed = stepFishingGame(state, SESSION, input(), 50).state;
    expect(missed.fishStamina).toBeLessThan(state.fishStamina);
    expect(missed.lineHealth).toBeLessThan(state.lineHealth);
    const aligned = stepFishingGame(missed, SESSION, input(missed.fishDirection < 0 ? { left: true } : { right: true }), 50).state;
    expect(aligned.fishStamina).toBeLessThan(missed.fishStamina);
    expect(aligned.lineHealth).toBe(missed.lineHealth);
  });

  it("larger fish have a larger stamina bar", () => {
    const small = createFishingGameState({ ...SESSION, catch: { ...SESSION.catch, sizeCm: 12 } });
    const large = createFishingGameState({ ...SESSION, catch: { ...SESSION.catch, sizeCm: 240 } });
    expect(large.fishMaxStamina).toBeGreaterThan(small.fishMaxStamina * 1.6);
  });

  it("cannot land a fish by ignoring every left/right run", () => {
    let state = { ...createFishingGameState(SESSION), phase: "fighting" as const };
    for (let i = 0; i < 400 && state.phase === "fighting"; i += 1) state = stepFishingGame(state, SESSION, input(), 50).state;
    expect(state.phase).toBe("snapped");
    expect(state.fishStamina).toBeGreaterThan(0);
  });

  it("depleted line durability snaps the line", () => {
    const state = { ...createFishingGameState(SESSION), phase: "fighting" as const, lineHealth: .1 };
    const result = stepFishingGame(state, SESSION, input(), 50);
    expect(result.state.phase).toBe("snapped");
  });

  it("Kourindou purchases validate money and equip gear", () => {
    const state = { money: 20_000, items: {} as Record<number, number>, fishingGear: defaultFishingGear(false) };
    const rod = buyFishingGear(state, "rod", "kourindou");
    expect(rod.ok).toBe(true);
    expect(state.fishingGear.equippedRod).toBe("kourindou");
    expect(state.items[37]).toBe(1);
    const line = buyFishingGear(state, "line", "silk");
    expect(line.ok).toBe(true);
    expect(state.fishingGear.lineSpools.silk).toBe(170);
    expect(buyFishingGear(state, "rod", "lunar").ok).toBe(false);
  });
});

it("strong reeling rewards aligned pulls and wears an overloaded line even on track", () => {
  const start = { ...createFishingGameState(SESSION), phase: "fighting" as const, tension: 40 };
  const left = stepFishingGame(start, SESSION, input(), 40).state.fishDirection < 0;
  const track = input({ left, right: !left });
  const normal = stepFishingGame(start, SESSION, track, 40).state;
  const pull = stepFishingGame(start, SESSION, { ...track, reel: true }, 40).state;
  expect(pull.fishStamina).toBeLessThan(normal.fishStamina);
  expect(pull.tension).toBeGreaterThan(normal.tension);
  expect(pull.lineHealth).toBe(normal.lineHealth);
  const tight = { ...start, tension: 90, lineHealth: 0.01 };
  expect(stepFishingGame(tight, SESSION, track, 40).state.phase).toBe("fighting");
  expect(stepFishingGame(tight, SESSION, { ...track, reel: true }, 40).event).toBe("snapped");
});
