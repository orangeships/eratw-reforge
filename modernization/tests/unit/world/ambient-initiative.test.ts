import { describe, expect, it } from "vitest";
import {
  ambientInitiativeProbability,
  ambientRandomUnit,
  selectAmbientInitiativeOpportunity,
  type SelectAmbientInitiativeInput,
} from "../../../runtime/world/ambient-initiative.js";

function baseInput(seed = 1): SelectAmbientInitiativeInput {
  return {
    trigger: "roster-changed",
    seed,
    nowMs: 100_000,
    location: "神社:大广场",
    candidates: [
      { participantId: 1, playerAffinity: 1 },
      { participantId: 2, playerAffinity: 0.4 },
      { participantId: 3, playerAffinity: 0.2 },
    ],
    relationOf: (from, to) => ({
      "1:2": 120,
      "1:3": 180,
      "2:1": 130,
      "2:3": 80,
      "3:1": 50,
      "3:2": 70,
    } as Record<string, number>)[`${from}:${to}`] ?? 0,
    scenePublishedCount: 0,
    requestInFlight: false,
  };
}

function findNpcExchangeSeed(): number {
  for (let seed = 1; seed < 20_000; seed += 1) {
    const result = selectAmbientInitiativeOpportunity(baseInput(seed));
    if (result?.kind === "npc-exchange" && result.initiatorId === 1) return seed;
  }
  throw new Error("test could not find a deterministic npc-exchange seed");
}

function findModeSeed(mode: "character-dialogue" | "scene-interaction"): number {
  for (let seed = 1; seed < 20_000; seed += 1) {
    const result = selectAmbientInitiativeOpportunity(baseInput(seed));
    if (result?.mode === mode) return seed;
  }
  throw new Error(`test could not find a deterministic ${mode} seed`);
}

describe("ambient initiative opportunity", () => {
  it("uses documented trigger rates, relationship multiplier and the 25% cap", () => {
    expect(ambientInitiativeProbability("location-idle", [{ participantId: 1, playerAffinity: 0 }])).toBe(0.07);
    expect(ambientInitiativeProbability("location-idle", [{ participantId: 1, playerAffinity: 1 }])).toBeCloseTo(0.091);
    expect(ambientInitiativeProbability("interaction-ended", [{ participantId: 1, playerAffinity: 1 }])).toBeCloseTo(0.195);
    expect(ambientInitiativeProbability("roster-changed", [{ participantId: 1, playerAffinity: 1 }])).toBe(0.25);
  });

  it("is reproducible and selects the initiator's highest non-zero directional relation", () => {
    const seed = findNpcExchangeSeed();
    const first = selectAmbientInitiativeOpportunity(baseInput(seed));
    const second = selectAmbientInitiativeOpportunity(baseInput(seed));
    expect(second).toEqual(first);
    expect(first).toMatchObject({
      mode: "scene-interaction",
      kind: "npc-exchange",
      initiatorId: 1,
      partnerId: 3,
      participantIds: [1, 3],
      forwardRelation: 180,
      reverseRelation: 50,
      exchangeTone: "one-sided",
    });
  });

  it("makes one stable 50/50 mode decision and restricts kinds to that mode", () => {
    const characterSeed = findModeSeed("character-dialogue");
    const sceneSeed = findModeSeed("scene-interaction");
    const character = selectAmbientInitiativeOpportunity(baseInput(characterSeed))!;
    const scene = selectAmbientInitiativeOpportunity(baseInput(sceneSeed))!;

    expect(ambientRandomUnit(characterSeed, 3)).toBeLessThan(0.5);
    expect(ambientRandomUnit(sceneSeed, 3)).toBeGreaterThanOrEqual(0.5);
    expect(ambientRandomUnit(characterSeed, 3)).not.toBe(ambientRandomUnit(characterSeed, 4));
    expect(["address-player", "question-player"]).toContain(character.kind);
    expect(["npc-exchange", "event-echo"]).toContain(scene.kind);
  });

  it("does not fall back to a self-gesture when a scene has no dialogue partner", () => {
    for (let seed = 1; seed < 20_000; seed += 1) {
      const result = selectAmbientInitiativeOpportunity({
        ...baseInput(seed),
        trigger: "roster-changed",
        candidates: [{ participantId: 1, playerAffinity: 1 }],
        relationOf: () => 0,
      });
      if (ambientRandomUnit(seed, 1) < ambientInitiativeProbability("roster-changed", [{
        participantId: 1,
        playerAffinity: 1,
      }]) && ambientRandomUnit(seed, 3) >= 0.5) {
        expect(result).toBeNull();
        return;
      }
    }
    throw new Error("test could not find a scene-interaction seed without a partner");
  });

  it("keeps event reactions in scene-interaction mode", () => {
    for (let seed = 1; seed < 20_000; seed += 1) {
      const result = selectAmbientInitiativeOpportunity({
        ...baseInput(seed),
        trigger: "interaction-ended",
      });
      if (result?.kind === "event-echo") {
        expect(result.mode).toBe("scene-interaction");
        return;
      }
    }
    throw new Error("test could not find a deterministic event-echo seed");
  });

  it("reads the reverse relation to distinguish mutual and strained tone", () => {
    const seed = findNpcExchangeSeed();
    const mutual = selectAmbientInitiativeOpportunity({
      ...baseInput(seed),
      relationOf: (from, to) => from === 1 && to === 3 ? 180 : from === 3 && to === 1 ? 160 : 1,
    });
    const strained = selectAmbientInitiativeOpportunity({
      ...baseInput(seed),
      relationOf: (from, to) => from === 1 && to === 3 ? 80 : from === 3 && to === 1 ? 70 : 1,
    });
    expect(mutual?.exchangeTone).toBe("mutual");
    expect(strained?.exchangeTone).toBe("strained");
  });

  it("fails closed for cooldowns, scene cap, or an in-flight request", () => {
    const seed = findNpcExchangeSeed();
    expect(selectAmbientInitiativeOpportunity({ ...baseInput(seed), locationCooldownUntil: 100_001 })).toBeNull();
    expect(selectAmbientInitiativeOpportunity({
      ...baseInput(seed),
      characterCooldownUntil: { 1: 100_001, 2: 100_001, 3: 100_001 },
    })).toBeNull();
    expect(selectAmbientInitiativeOpportunity({ ...baseInput(seed), scenePublishedCount: 3 })).toBeNull();
    expect(selectAmbientInitiativeOpportunity({ ...baseInput(seed), requestInFlight: true })).toBeNull();
  });

  it("does not mutate candidate or cooldown inputs", () => {
    const input = {
      ...baseInput(findNpcExchangeSeed()),
      characterCooldownUntil: { 1: 0, 2: 0 },
    };
    const snapshot = JSON.stringify({
      candidates: input.candidates,
      cooldowns: input.characterCooldownUntil,
    });
    selectAmbientInitiativeOpportunity(input);
    expect(JSON.stringify({
      candidates: input.candidates,
      cooldowns: input.characterCooldownUntil,
    })).toBe(snapshot);
  });
});
