import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import {
  STONE_CONTEST_THEMES,
  STONE_ITEM_LAMENT,
  STONE_ITEM_MIRACLE,
  advanceStoneContestClock,
  advanceStoneClerkStory,
  appendStoneContestPlacement,
  commitStoneContestSettlement,
  continueStoneContest,
  defaultStoneContestProgress,
  openStoneContestLobby,
  resolveSoloStoneRound,
  renameStoneContestClerk,
  startStoneContest,
  stoneClerkStoryOpportunity,
  stoneContestDifficulty,
  previewStoneContestReplay,
  stoneContestReplayConfig,
  stoneAwardForScore,
  withdrawStoneContest,
} from "../../../runtime/state/stone-contest.js";
import { STONE_CONTEST_DURATION_FRAMES, replayStoneOperations, stoneCandidateQueue, stoneFit } from "../../../runtime/state/stone-contest-physics.js";
import { ensureStoneContestClerk } from "../../../runtime/world/dynamic-characters.js";

function baseState(): GameState {
  const state = buildEmptyGameState();
  state.time = { tickValue: 600, dayIndex: 3, hourOfDay: 10, date: 1 };
  state.master.callName = "灵梦";
  state.master.state.ABL[12] = 8;
  state.master.state.ABL[50] = 8;
  state.master.state.TALENT[274] = 5;
  state.money = 10_000;
  state.charas[1] = { charaNum: 1, callName: "搭档", location: "彼岸:賽の河原", state: emptyCharaSlotState() };
  state.charas[1]!.state.ABL[12] = 6;
  state.charas[1]!.state.ABL[50] = 6;
  state.charas[1]!.state.CFLAG[2] = 10_000;
  state.charas[1]!.state.CFLAG[4] = 2_000;
  state.stoneContestProgress = { ...defaultStoneContestProgress(), rank: 5, itemLevel: 4 };
  return state;
}

function startSolo(rank: number): GameState {
  return startStoneContest(openStoneContestLobby(baseState(), 0, 7), { mode: "solo", rank, strategy: "quick" });
}

function placeCandidate(state: GameState, frame: number, xQ = 5_000): GameState {
  const session = state.stoneContestSession!;
  const candidate = stoneCandidateQueue(session.seed, stoneContestDifficulty(state), session.operations)[0]!;
  const base = replayStoneOperations(session.operations, { ...stoneContestReplayConfig(state), untilFrame: frame }).bodies.at(-1);
  return appendStoneContestPlacement(state, {
    kind: "place",
    frame,
    actor: "player",
    xQ,
    rotationQ: -stoneFit(candidate, 0, base).error / 5,
    sizeQ: candidate.sizeQ,
    motifQ: candidate.candidateId % 4,
    candidateId: candidate.candidateId,
  });
}

describe("COM633 tournament authority", () => {
  it("allows a recovered stone to be placed again only after its two-second return delay", () => {
    let state = placeCandidate(startSolo(0), 0, 4000);
    state = placeCandidate(state, 100, 6500);
    state = advanceStoneContestClock(state, 190);
    const operation = { ...state.stoneContestSession!.operations[1]!, frame: 190 };
    expect(appendStoneContestPlacement(state, operation).stoneContestSession!.operations).toHaveLength(2);
    state = advanceStoneContestClock(state, 400);
    expect(previewStoneContestReplay(state)!.bodies[1]!.state).toBe("returned");
    const reused = appendStoneContestPlacement(state, { ...operation, frame: 400, xQ: 4000 });
    expect(reused.stoneContestSession!.operations).toHaveLength(3);
    expect(reused.stoneContestSession!.operations[2]!.candidateId).toBe(operation.candidateId);
    expect(previewStoneContestReplay(reused)!.bodies[2]!.state).toBe("falling");
  });

  it("uses the shared live physics configuration for final scoring, including desire friction", () => {
    let state = startSolo(0);
    state.master.state.ABL[11] = 6;
    state = placeCandidate(state, 0);
    const expected = replayStoneOperations(state.stoneContestSession!.operations, { ...stoneContestReplayConfig(state), untilFrame: STONE_CONTEST_DURATION_FRAMES });
    const resolved = resolveSoloStoneRound(state);
    expect(resolved.stoneContestSession!.pendingSettlement?.roundResult).toMatchObject({ playerTotal: expected.stableCount });
  });

  it.each([
    [0, 2, 5_000], [1, 3, 7_000], [2, 4, 10_000], [3, 5, 15_000], [4, 5, 30_000],
  ])("starts rank %i with the upstream streak/prize", (rank, rounds, prize) => {
    const session = startSolo(rank).stoneContestSession!;
    expect(session).toMatchObject({ rank, maxRounds: rounds, prize, phase: "round" });
  });

  it("reserves the fee until the final idempotent settlement", () => {
    let state = startSolo(0);
    const before = state.money;
    state.stoneContestSession!.phase = "settlement";
    state.stoneContestSession!.pendingSettlement = { id: "fee-once", outcome: "defeat", fee: 3_000, payer: "player", prize: 0, timeMinutes: 50 };
    const once = commitStoneContestSettlement(state, () => 10);
    expect(once.money).toBe(before - 3_000);
    expect(once.time.tickValue).toBe(650);
    const restored = structuredClone(state);
    restored.stoneContestProgress = once.stoneContestProgress;
    const twice = commitStoneContestSettlement(restored, () => 20);
    expect(twice.money).toBe(before);
    expect(twice.stoneContestSession).toBeNull();
  });

  it("lets an underfunded solo player be sponsored by the clerk without negative money", () => {
    const base = baseState();
    base.money = 100;
    base.charas[10_000] = { charaNum: 10_000, callName: "受付", location: "彼岸:賽の河原", state: emptyCharaSlotState() };
    base.charas[10_000]!.state.CFLAG[2] = 100;
    base.stoneContestProgress!.clerkCharaNum = 10_000;
    let state = startStoneContest(openStoneContestLobby(base, 0, 9), { mode: "solo", rank: 0 });
    expect(state.stoneContestSession!.payer).toBe("clerk");
    state.stoneContestSession!.phase = "settlement";
    state.stoneContestSession!.pendingSettlement = { id: "clerk-pay", outcome: "defeat", fee: 0, payer: "clerk", prize: 0, timeMinutes: 50 };
    state = commitStoneContestSettlement(state);
    expect(state.money).toBe(100);
    expect(state.charas[10_000]!.state.CFLAG[2]).toBe(65); // daily +7, sponsorship -50, settlement rapport +8
  });

  it("supports win continuation and fee-free between-round withdrawal", () => {
    let state = startSolo(0);
    for (let index = 0; index < 12; index += 1) {
      state = placeCandidate(state, index * 65);
    }
    state = resolveSoloStoneRound(state);
    expect(["round", "between-rounds", "settlement"]).toContain(state.stoneContestSession!.phase);
    if (state.stoneContestSession!.phase === "round") expect(state.stoneContestSession).toMatchObject({ elapsedFrames: 0, operations: [], bout: 1 });
    const between = structuredClone(state);
    between.stoneContestSession = { ...between.stoneContestSession!, phase: "between-rounds", round: 1, pendingSettlement: undefined };
    const next = continueStoneContest(between);
    expect(next.stoneContestSession).toMatchObject({ phase: "round", round: 1, elapsedFrames: 0, operations: [], bout: 0 });
    const withdrawn = withdrawStoneContest(between);
    expect(withdrawn.stoneContestSession!.pendingSettlement?.fee).toBe(0);
  });
});

describe("couple themes and score boundaries", () => {
  it("keeps all 30 daily themes and the exact award boundaries", () => {
    expect(STONE_CONTEST_THEMES).toHaveLength(30);
    expect([59, 60, 69, 70, 79, 80, 100].map(stoneAwardForScore)).toEqual([
      "none", "third", "third", "runner-up", "runner-up", "champion", "champion-perfect",
    ]);
  });

  it("adds deterministic partner placements independently during the 30-second clock", () => {
    let state = startStoneContest(openStoneContestLobby(baseState(), 1, 11), { mode: "couple", partner: 1, theme: 1 });
    state = placeCandidate(state, 0);
    expect(state.stoneContestSession!.operations.map((entry) => entry.actor)).toEqual(["player"]);
    state = advanceStoneContestClock(state, 180);
    expect(state.stoneContestSession!.operations.some((entry) => entry.actor === "partner")).toBe(true);
    state = advanceStoneContestClock(state, STONE_CONTEST_DURATION_FRAMES);
    expect(state.stoneContestSession!.pendingSettlement?.coupleScore?.total).toBeGreaterThanOrEqual(0);
    expect(state.stoneContestSession!.pendingSettlement?.roundResult).toMatchObject({ playerTotal: expect.any(Number), opponentTotal: expect.any(Number) });
    const settled = commitStoneContestSettlement(state);
    expect(settled.stoneContestProgress!.themeRecords[1]!.bestPartner).toBe(1);
  });

  it("uses partner sponsorship only at settlement and charges relationship instead of money", () => {
    const initial = baseState();
    initial.money = 0;
    let state = startStoneContest(openStoneContestLobby(initial, 1, 13), { mode: "couple", partner: 1, theme: 1 });
    expect(state.stoneContestSession!.payer).toBe("partner");
    expect(state.charas[1]!.state.CFLAG[2]).toBe(10_000);
    state.stoneContestSession!.phase = "settlement";
    state.stoneContestSession!.pendingSettlement = {
      id: "partner-pay",
      outcome: "couple",
      fee: 0,
      payer: "partner",
      prize: 0,
      timeMinutes: 60,
      coupleScore: { technique: 0, cooperation: 0, theme: 0, total: 0, award: "none" },
    };

    const settled = commitStoneContestSettlement(state);

    expect(settled.money).toBe(0);
    expect(settled.charas[1]!.state.CFLAG[2]).toBe(9_950);
  });

  it("grants the one-shot 30-theme completion reward and stone-king rank", () => {
    const initial = baseState();
    for (let theme = 1; theme < 30; theme += 1) {
      initial.stoneContestProgress!.themeRecords[theme] = {
        bestScore: 80,
        bestPartner: 1,
        partnerBest: { 1: 80 },
        trophy: true,
      };
    }
    initial.stoneContestProgress!.trophyCount = 29;
    let state = startStoneContest(openStoneContestLobby(initial, 1, 15), { mode: "couple", partner: 1, theme: 30 });
    state.stoneContestSession!.phase = "settlement";
    state.stoneContestSession!.pendingSettlement = {
      id: "all-themes",
      outcome: "couple",
      fee: 3_000,
      payer: "player",
      prize: 20_000,
      timeMinutes: 60,
      coupleScore: { technique: 80, cooperation: 80, theme: 80, total: 80, award: "champion" },
      roundResult: { playerTotal: 12, opponentTotal: 9, outcome: "win", opponentCollapsed: false, replay: replayStoneOperations([]) },
    };

    const settled = commitStoneContestSettlement(state);

    expect(settled.stoneContestProgress).toMatchObject({ trophyCount: 30, allClearRewardClaimed: true, rank: 6 });
    expect(settled.master.state.TALENT[274]).toBe(6);
    expect(settled.money).toBe(127_000);
    expect(settled.items?.[STONE_ITEM_MIRACLE]).toBe(3);
    expect(settled.items?.[STONE_ITEM_LAMENT]).toBe(1);
  });
});

describe("authored adult clerk story", () => {
  it("uses authoritative relationship fields, supports naming and ends with a fade-out stage", () => {
    const initial = baseState();
    const clerk = ensureStoneContestClerk(initial);
    initial.stoneContestProgress!.clerkCharaNum = clerk.charaNum;
    clerk.state.CFLAG[2] = 8_000;
    clerk.state.CFLAG[4] = 600;

    let state = initial;
    for (let stage = 1; stage <= 5; stage += 1) {
      expect(stoneClerkStoryOpportunity(state)?.stage).toBe(stage);
      state = advanceStoneClerkStory(state);
      if (stage === 2) state = renameStoneContestClerk(state, "河原灯");
    }

    expect(state.stoneContestProgress).toMatchObject({ clerkStoryStage: 5, clerkName: "河原灯", namingStatus: "named" });
    expect(state.charas[clerk.charaNum]!.callName).toBe("河原灯");
    expect(state.stoneContestProgress!.history.at(-1)).toContain("翌晨");
    expect(stoneClerkStoryOpportunity(state)).toBeNull();
  });
});

it("keeps the player's aligned four-stone stack through tournament settlement", () => {
  let state = startSolo(0);
  for (const frame of [0, 85, 170, 255]) state = placeCandidate(state, frame);
  state = advanceStoneContestClock(state, 380);
  expect(previewStoneContestReplay(state)?.stableCount).toBe(4);
  expect(resolveSoloStoneRound(state).stoneContestSession?.lastRound?.playerTotal).toBe(4);
});
