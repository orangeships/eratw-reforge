/**
 * `body_profile` — long-term physical profile.
 *
 * The load-bearing property is that the axes are **independent**: a high
 * sensitivity reading must not light up experience or adaptation. That is the
 * failure mode the design doc calls out ("不能把一个 ABL 值同时复制为三种
 * high"), so it gets an explicit test.
 */

import { describe, expect, it } from "vitest";
import {
  H_BODY_PROFILE_SOURCES,
  H_BODY_PROFILE_THRESHOLDS,
  H_BODY_PROFILE_VERSION,
  hBodyProfileForPrompt,
  projectHBodyProfile,
} from "../../../runtime/ai-state/h-scene-profile.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { ABL_ID, CFLAG_ID, EXP_ID, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function stateWithTarget(): GameState {
  const state = buildEmptyGameState();
  state.master.location = "room";
  state.charas[1] = { charaNum: 1, location: "room", state: emptyCharaSlotState() };
  return state;
}

describe("projectHBodyProfile", () => {
  it("returns undefined when there is no such character", () => {
    expect(projectHBodyProfile(stateWithTarget(), 9)).toBeUndefined();
  });

  it("reads each axis from its own field family", () => {
    const state = stateWithTarget();
    const slot = state.charas[1]!;
    slot.state.EXP[EXP_ID.Ｖ経験] = 30; // experience ladder
    slot.state.ABL[ABL_ID.Ｖ感覚] = 1; //  sensitivity ladder — a different field

    const profile = projectHBodyProfile(state, 1)!;

    expect(profile.experience["Ｖ"]).toMatchObject({ level: "some", raw: 30, evidence: "EXP.Ｖ経験" });
    expect(profile.sensitivity["Ｖ"]).toMatchObject({ level: "low", raw: 1, evidence: "ABL.Ｖ感覚" });
  });

  it("does not copy one number across axes", () => {
    const state = stateWithTarget();
    // Max out sensitivity only.
    for (const id of [ABL_ID.Ｃ感覚, ABL_ID.Ｖ感覚, ABL_ID.Ａ感覚, ABL_ID.Ｂ感覚, ABL_ID.Ｍ感覚]) {
      state.charas[1]!.state.ABL[id] = 5;
    }

    const profile = projectHBodyProfile(state, 1)!;

    expect(profile.sensitivity["Ｖ"]!.level).toBe("high");
    // Experience is untouched by the ABL reading…
    expect(profile.experience["Ｖ"]!.level).toBe("none");
    // …and adaptation is not derived from sensitivity at all.
    expect(profile.adaptation).toBe("unknown");
    expect(profile.preferred_stimulation).toBe("unknown");
  });

  it("keeps the axes on separate source declarations", () => {
    const sources = new Set(Object.values(H_BODY_PROFILE_SOURCES));
    expect(sources.size).toBe(2);
    expect(H_BODY_PROFILE_SOURCES.experience).not.toBe(H_BODY_PROFILE_SOURCES.sensitivity);
  });

  it("reports unfamiliar from positive markers, not from a zero counter", () => {
    const untouched = projectHBodyProfile(stateWithTarget(), 1)!;
    // Both Ａ破瓜 and 尻穴処女喪失記念日 are 0 → positive evidence of "never".
    expect(untouched.unfamiliar).toContain("Ａ");
    // 処女 defaults to 0, which is NOT evidence either way.
    expect(untouched.unfamiliar).not.toContain("Ｖ");

    const virgin = stateWithTarget();
    virgin.charas[1]!.state.TALENT[TALENT_ID.処女] = 1;
    expect(projectHBodyProfile(virgin, 1)!.unfamiliar).toContain("Ｖ");

    const broken = stateWithTarget();
    broken.charas[1]!.state.TCVAR[TCVAR_ID.Ａ破瓜] = 1;
    expect(projectHBodyProfile(broken, 1)!.unfamiliar).not.toContain("Ａ");
  });

  it("does not treat 処女 = -1 (lost, unrecorded) as unfamiliar", () => {
    const state = stateWithTarget();
    state.charas[1]!.state.TALENT[TALENT_ID.処女] = -1;
    expect(projectHBodyProfile(state, 1)!.unfamiliar).not.toContain("Ｖ");
  });

  it("treats an unset sparse entry as zero, mirroring ERA's zero-initialized vars", () => {
    const state = stateWithTarget();
    expect(state.charas[1]!.state.EXP[EXP_ID.Ｖ経験]).toBeUndefined();
    const tier = projectHBodyProfile(state, 1)!.experience["Ｖ"]!;
    // Absent ≠ unknown here: every ERA variable starts at 0, so a character who
    // has never trained genuinely reads 0. Only a present-but-non-numeric value
    // would be unknown.
    expect(tier).toMatchObject({ level: "none", raw: 0 });
  });
});

describe("hBodyProfileForPrompt", () => {
  it("drops raw counters so the model cannot re-derive its own tiers", () => {
    const state = stateWithTarget();
    state.charas[1]!.state.EXP[EXP_ID.Ｖ経験] = 30;
    state.charas[1]!.state.ABL[ABL_ID.Ｖ感覚] = 4;

    const prompt = hBodyProfileForPrompt(projectHBodyProfile(state, 1)!) as {
      experience: Record<string, { level: string; evidence: string }>;
      sensitivity: Record<string, { level: string; evidence: string }>;
      version: number;
    };

    expect(prompt.version).toBe(H_BODY_PROFILE_VERSION);
    expect(prompt.experience["Ｖ"]).toEqual({ level: "some", evidence: "EXP.Ｖ経験" });
    expect(prompt.sensitivity["Ｖ"]).toEqual({ level: "some", evidence: "ABL.Ｖ感覚" });
    expect(JSON.stringify(prompt)).not.toContain("raw");
  });

  it("omits the unfamiliar list when there is nothing to say", () => {
    const state = stateWithTarget();
    state.charas[1]!.state.TALENT[TALENT_ID.処女] = 0;
    state.charas[1]!.state.TCVAR[TCVAR_ID.Ａ破瓜] = 1;
    const prompt = hBodyProfileForPrompt(projectHBodyProfile(state, 1)!) as Record<string, unknown>;
    expect(prompt).not.toHaveProperty("unfamiliar");
  });
});

describe("H_BODY_PROFILE_THRESHOLDS", () => {
  it("gives every thresholded domain its own triple", () => {
    for (const [axis, domains] of Object.entries(H_BODY_PROFILE_THRESHOLDS)) {
      const triples = new Set(Object.values(domains).map((t) => JSON.stringify(t)));
      for (const [name, triple] of Object.entries(domains)) {
        expect(triple, `${axis}.${name}`).toHaveLength(3);
        const [low, some, high] = triple as readonly number[];
        expect(low, `${axis}.${name} ascending`).toBeLessThanOrEqual(some!);
        expect(some, `${axis}.${name} ascending`).toBeLessThanOrEqual(high!);
      }
      expect(triples.size).toBeGreaterThan(0);
    }
  });

  it("does not use one shared ladder across uneven scales", () => {
    // EXP counters and the bounded ABL ladder cannot mean the same numbers.
    expect(JSON.stringify(H_BODY_PROFILE_THRESHOLDS.experience["Ｖ"]))
      .not.toBe(JSON.stringify(H_BODY_PROFILE_THRESHOLDS.sensitivity["Ｖ"]));
  });
});
