import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { GAME_STATE_SCHEMA_VERSION, migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { openStoneContestLobby, startStoneContest, previewStoneContestReplay, advanceStoneContestClock } from "../../../runtime/state/stone-contest.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";

describe("stone contest save migration", () => {
  it("reconstructs collapse and return timers from the saved stream without resetting the delay", () => {
    const baseline = buildEmptyGameState();
    baseline.time.tickValue = 600;
    baseline.master.location = "彼岸:賽の河原";
    const active = startStoneContest(openStoneContestLobby(baseline, 0, 1), { mode: "solo", rank: 0 });
    active.stoneContestSession!.elapsedFrames = 200;
    active.stoneContestSession!.operations = [
      { kind: "place", frame: 0, actor: "player", xQ: 4000, rotationQ: 0, sizeQ: 2, motifQ: 0, candidateId: 0 },
      { kind: "place", frame: 100, actor: "player", xQ: 6500, rotationQ: 0, sizeQ: 2, motifQ: 0, candidateId: 1 },
    ];
    const loaded = migrateGameState(JSON.parse(JSON.stringify(active)), baseline).state;
    expect(previewStoneContestReplay(loaded)).toEqual(previewStoneContestReplay(active));
    const originalAfter = advanceStoneContestClock(active, 400);
    const loadedAfter = advanceStoneContestClock(loaded, 400);
    expect(previewStoneContestReplay(loadedAfter)).toEqual(previewStoneContestReplay(originalAfter));
    expect(previewStoneContestReplay(loadedAfter)!.bodies[1]!.state).toBe("returned");
  });

  it("adds empty progress to legacy saves without materializing the clerk", () => {
    const baseline = buildEmptyGameState();
    const legacy = structuredClone(baseline) as typeof baseline & { schemaVersion?: number };
    legacy.schemaVersion = 9;
    const result = migrateGameState(legacy, baseline);
    expect(result.state.schemaVersion).toBe(GAME_STATE_SCHEMA_VERSION);
    expect(result.state.stoneContestProgress).toMatchObject({ visitDays: 0, rank: 0, clerkName: "积石赛受付员" });
    expect(result.state.stoneContestProgress!.clerkCharaNum).toBeUndefined();
    expect(result.state.stoneContestSession).toBeNull();
  });

  it("preserves a valid in-progress replay stream", () => {
    const baseline = buildEmptyGameState();
    baseline.time.tickValue = 600;
    baseline.master.location = "彼岸:賽の河原";
    baseline.master.state.TALENT[274] = 2;
    let active = startStoneContest(openStoneContestLobby(baseline, 0, 1), { mode: "solo", rank: 0 });
    active.stoneContestSession!.elapsedFrames = 240;
    active.stoneContestSession!.operations.push({ kind: "place", frame: 4, actor: "player", xQ: 5_000, rotationQ: 0, sizeQ: 2, motifQ: 0, candidateId: 0 });
    const result = migrateGameState(active, baseline);
    expect(result.state.stoneContestSession).toMatchObject({ mode: "solo", phase: "round", elapsedFrames: 240, bout: 0 });
    expect(result.state.stoneContestSession!.operations).toHaveLength(1);
  });

  it("fails malformed sessions closed without applying reserved fee or reward", () => {
    const baseline = buildEmptyGameState();
    baseline.money = 9_999;
    const raw = structuredClone(baseline) as typeof baseline & { stoneContestSession?: unknown };
    raw.stoneContestSession = { id: "bad", mode: "solo", phase: "settlement", pendingSettlement: { fee: 3_000, prize: 999_999 } };
    const result = migrateGameState(raw, baseline);
    expect(result.state.stoneContestSession).toBeNull();
    expect(result.state.money).toBe(9_999);
    expect(result.warnings).toContain("discarded invalid stone-contest session without settlement");
  });

  it("retains authored resident metadata and never treats it as a mob archive slot", () => {
    const baseline = buildEmptyGameState();
    baseline.charas[10_000] = { charaNum: 10_000, callName: "受付", location: "彼岸:賽の河原", state: emptyCharaSlotState() };
    baseline.dynamicCharacters = {
      10_000: { origin: "authored", lifecycle: "resident", active: true, seed: 633, role: "stone-contest-clerk", adult: true, createdDay: 0, homeLocation: "彼岸:賽の河原" },
    };
    const result = migrateGameState(baseline, buildEmptyGameState());
    expect(result.state.dynamicCharacters?.[10_000]).toMatchObject({ origin: "authored", lifecycle: "resident", adult: true });
  });
});
