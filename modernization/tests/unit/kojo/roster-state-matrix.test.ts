import { readFile } from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  createBrowserKojoRouter,
  type BrowserKojoBundle,
} from "../../../../web/app/game/kojo-router.js";
import { createTauriKojoCacheRouter } from "../../../../web/app/game/tauri-kojo-cache.js";
import { KojoCache } from "../../../runtime/kojo/kojo-cache.js";
import { readNodeKojoTextSync } from "../../../runtime/kojo/node-index.js";
import type {
  DialogueRouter,
  KojoCommandIndex,
  KojoResolution,
} from "../../../runtime/kojo/types.js";
import { KOJO_ROSTER_MATRIX } from "../../../runtime/kojo/roster-matrix.generated.js";
import {
  emptyCharaSlotState,
  type GameState,
} from "../../../runtime/state/game-state.js";
import {
  canStartEncounter,
  type EncounterTransition,
} from "../../../runtime/world/first-meeting.js";
import { CONFIGURED_ROSTER_IDS } from "../../../runtime/world/configured-roster.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const webGameDir = path.resolve(testDir, "../../../../web/app/game");
const projectRoot = path.resolve(testDir, "../../../../eratw-sub-modding-main");
const kojoRoot = path.join(projectRoot, "ERB", "口上・メッセージ関連");
const HERE = "matrix-room";

const FIELD = {
  favor: 2,
  trust: 4,
  met: 18,
  angry: 318,
  displeasure: 322,
  sleep: 313,
  action: 325,
  intimacy: 9,
  rebellion: 3,
} as const;

type MetState = "unmet" | "met";
type ActivityState = "awake" | "sleeping" | "working" | "absent";
type MoodState = "normal" | "displeased" | "angry";
type RebellionState = 0 | 1 | 2 | 3;
type RelationshipState = "low" | "medium" | "high";

interface StateProfile {
  met: MetState;
  activity: ActivityState;
  mood: MoodState;
  rebellion: RebellionState;
  relationship: RelationshipState;
}

const AXES = {
  met: ["unmet", "met"],
  activity: ["awake", "sleeping", "working", "absent"],
  mood: ["normal", "displeased", "angry"],
  rebellion: [0, 1, 2, 3],
  relationship: ["low", "medium", "high"],
} as const;

type AxisName = keyof typeof AXES;

function pairKey(
  leftAxis: AxisName,
  leftValue: string | number,
  rightAxis: AxisName,
  rightValue: string | number,
): string {
  return `${leftAxis}=${leftValue}|${rightAxis}=${rightValue}`;
}

function allProfiles(): StateProfile[] {
  const out: StateProfile[] = [];
  for (const met of AXES.met) {
    for (const activity of AXES.activity) {
      for (const mood of AXES.mood) {
        for (const rebellion of AXES.rebellion) {
          for (const relationship of AXES.relationship) {
            out.push({ met, activity, mood, rebellion, relationship });
          }
        }
      }
    }
  }
  return out;
}

function coveredPairs(profile: StateProfile): string[] {
  const axes = Object.keys(AXES) as AxisName[];
  const pairs: string[] = [];
  for (let left = 0; left < axes.length; left += 1) {
    for (let right = left + 1; right < axes.length; right += 1) {
      const leftAxis = axes[left]!;
      const rightAxis = axes[right]!;
      pairs.push(pairKey(
        leftAxis,
        profile[leftAxis],
        rightAxis,
        profile[rightAxis],
      ));
    }
  }
  return pairs;
}

function pairwiseProfiles(): StateProfile[] {
  const axes = Object.keys(AXES) as AxisName[];
  const uncovered = new Set<string>();
  for (let left = 0; left < axes.length; left += 1) {
    for (let right = left + 1; right < axes.length; right += 1) {
      const leftAxis = axes[left]!;
      const rightAxis = axes[right]!;
      for (const leftValue of AXES[leftAxis]) {
        for (const rightValue of AXES[rightAxis]) {
          uncovered.add(pairKey(leftAxis, leftValue, rightAxis, rightValue));
        }
      }
    }
  }

  const candidates = allProfiles();
  const selected: StateProfile[] = [];
  while (uncovered.size > 0) {
    let best = candidates[0]!;
    let bestCoverage = -1;
    for (const candidate of candidates) {
      const coverage = coveredPairs(candidate).filter((pair) => uncovered.has(pair)).length;
      if (coverage > bestCoverage) {
        best = candidate;
        bestCoverage = coverage;
      }
    }
    if (bestCoverage <= 0) throw new Error("pairwise state matrix stopped making progress");
    selected.push(best);
    for (const pair of coveredPairs(best)) uncovered.delete(pair);
    candidates.splice(candidates.indexOf(best), 1);
  }
  return selected;
}

const STATE_PROFILES = pairwiseProfiles();

async function readJson<T>(fileName: string): Promise<T> {
  return JSON.parse(await readFile(path.join(webGameDir, fileName), "utf8")) as T;
}

async function loadRouters() {
  const [browserBundle, charas, kojoIndex] = await Promise.all([
    readJson<BrowserKojoBundle>("kojo.bundle.json"),
    readJson<Record<string, { callName?: string; name?: string }>>("charas.bundle.json"),
    readJson<KojoCommandIndex>("kojo-index.json"),
  ]);
  const names = Object.fromEntries(
    Object.entries(charas).map(([id, value]) => [
      Number(id),
      value.callName ?? value.name ?? `chara-${id}`,
    ]),
  ) as Record<number, string>;
  const browser = createBrowserKojoRouter(browserBundle);
  const cache = new KojoCache(kojoIndex, projectRoot, {
    nameResolver: (charaNum) => names[charaNum],
    readText: readNodeKojoTextSync,
  });
  const tauri = await createTauriKojoCacheRouter(
    { kojoRoot, callNames: names },
    {
      loadIndex: async () => kojoIndex,
      readText: (filePath) => readNodeKojoTextSync(filePath, projectRoot),
    },
  );
  return { names, browser, cache, tauri };
}

function stateFor(
  charaNum: number,
  names: Record<number, string | undefined>,
): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: {
      charaNum: 0,
      callName: "MatrixMaster",
      location: HERE,
      state: emptyCharaSlotState(),
    },
    charas: {
      [charaNum]: {
        charaNum,
        callName: names[charaNum],
        location: HERE,
        state: emptyCharaSlotState(),
      },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function applyProfile(state: GameState, charaNum: number, profile: StateProfile): void {
  const slot = state.charas[charaNum]!;
  slot.state.CFLAG[FIELD.met] = profile.met === "met" ? 1 : 0;
  if (profile.activity === "sleeping") slot.state.CFLAG[FIELD.sleep] = 1;
  if (profile.activity === "working") slot.state.CFLAG[FIELD.action] = 5;
  if (profile.activity === "absent") slot.location = "";
  if (profile.mood === "displeased") slot.state.CFLAG[FIELD.displeasure] = 1;
  if (profile.mood === "angry") {
    slot.state.CFLAG[FIELD.displeasure] = 3;
    slot.state.CFLAG[FIELD.angry] = 1;
  }
  slot.state.MARK[FIELD.rebellion] = profile.rebellion;
  if (profile.relationship === "medium") {
    slot.state.CFLAG[FIELD.favor] = 5_000;
    slot.state.CFLAG[FIELD.trust] = 500;
    slot.state.ABL[FIELD.intimacy] = 5;
  } else if (profile.relationship === "high") {
    slot.state.CFLAG[FIELD.favor] = 50_000;
    slot.state.CFLAG[FIELD.trust] = 1_200;
    slot.state.ABL[FIELD.intimacy] = 10;
  }
}

function rng() {
  return {
    next: () => 0,
    int: () => 0,
    pick: <T>(values: readonly T[]) => values[0]!,
  };
}

function resolveDefaultSample(
  router: DialogueRouter,
  charaNum: number,
  sample: { category: string; key: string },
  state: Readonly<GameState>,
): KojoResolution {
  const id = Number(sample.key.split(":")[1]);
  if (sample.category === "COMMAND") {
    return router.collectDetailed!(charaNum, id, state, rng());
  }
  if (sample.category === "EVENT") {
    return router.resolveEventKojoDetailed!(charaNum, id, state, rng());
  }
  throw new Error(`unsupported default roster sample: ${JSON.stringify(sample)}`);
}

describe("P3 generated roster state matrix", () => {
  it("covers every pair of authored state-axis values", () => {
    const covered = new Set(STATE_PROFILES.flatMap(coveredPairs));
    const axes = Object.keys(AXES) as AxisName[];
    for (let left = 0; left < axes.length; left += 1) {
      for (let right = left + 1; right < axes.length; right += 1) {
        const leftAxis = axes[left]!;
        const rightAxis = axes[right]!;
        for (const leftValue of AXES[leftAxis]) {
          for (const rightValue of AXES[rightAxis]) {
            expect(covered.has(pairKey(leftAxis, leftValue, rightAxis, rightValue))).toBe(true);
          }
        }
      }
    }
    expect(STATE_PROFILES.length).toBeLessThan(30);
  });

  it("applies encounter eligibility consistently to all 145 configured characters", () => {
    for (const charaNum of CONFIGURED_ROSTER_IDS) {
      const base = stateFor(charaNum, {});
      const transition: EncounterTransition = {
        kind: "arrived",
        location: HERE,
        candidateCharaNums: [charaNum],
      };
      expect(canStartEncounter(base, charaNum, transition)).toBe(true);

      const met = structuredClone(base);
      met.charas[charaNum]!.state.CFLAG[FIELD.met] = 1;
      expect(canStartEncounter(met, charaNum, transition)).toBe(false);

      const sleeping = structuredClone(base);
      sleeping.charas[charaNum]!.state.CFLAG[FIELD.sleep] = 1;
      expect(canStartEncounter(sleeping, charaNum, transition)).toBe(false);

      const working = structuredClone(base);
      working.charas[charaNum]!.state.CFLAG[FIELD.action] = 5;
      expect(canStartEncounter(working, charaNum, transition)).toBe(false);

      const absent = structuredClone(base);
      absent.charas[charaNum]!.location = "";
      expect(canStartEncounter(absent, charaNum, transition)).toBe(false);

      expect(
        canStartEncounter(base, charaNum, transition, {
          dialogueSessionAvailable: false,
        }),
      ).toBe(false);
    }
  });

  it("keeps all 124 default routes identical across pairwise state profiles and adapters", async () => {
    const { names, browser, cache, tauri } = await loadRouters();
    let checked = 0;
    for (const entry of KOJO_ROSTER_MATRIX) {
      if (!entry.sample) continue;
      for (const profile of STATE_PROFILES) {
        const state = stateFor(entry.charaNum, names);
        applyProfile(state, entry.charaNum, profile);
        const label = `chara=${entry.charaNum} profile=${JSON.stringify(profile)}`;
        const browserResult = resolveDefaultSample(
          browser,
          entry.charaNum,
          entry.sample,
          state,
        );
        expect(
          resolveDefaultSample(cache, entry.charaNum, entry.sample, state),
          `cache parity: ${label}`,
        ).toEqual(browserResult);
        expect(
          resolveDefaultSample(tauri, entry.charaNum, entry.sample, state),
          `tauri parity: ${label}`,
        ).toEqual(browserResult);
        checked += 1;
      }
    }
    expect(checked).toBe(124 * STATE_PROFILES.length);
  }, 120_000);
});
