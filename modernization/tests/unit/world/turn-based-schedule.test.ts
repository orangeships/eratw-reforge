/**
 * Parity QA P-9 — turn-based time + on-command schedule projection.
 *
 * The original eraTW advances time ONLY when the player issues a command
 * (`TIME += N`); there is no autonomous real-time clock. We turned the
 * 1500ms tick OFF and re-project NPC locations on each command instead.
 *
 * These tests prove the command path moves an NPC into their REAL work room
 * (transcribed from `JOB_仕事内容.ERB`) when the command's time cost crosses
 * into the work window — without any real-time tick. 留琴 (charaNum 2) cooks
 * 平日 18:00-21:00 at 神社:厨房 (`JOB_仕事内容.ERB` CASE 留琴).
 */
import { describe, it, expect } from "vitest";
import { applyIntent } from "../../../runtime/intent/index.js";
import { reprojectSchedules } from "../../../runtime/world/scheduler.js";
import {
  emptyCharaSlotState,
  type GameState,
} from "../../../runtime/state/index.js";
import { CFLAG_ID, EXP_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { locationToRoomId } from "../../../runtime/world/room-id-location.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import type { AgentIntent } from "../../../schemas/types.js";
import type { DialogueRouter } from "../../../runtime/kojo/types.js";
import type { Rng } from "../../../runtime/command/types.js";

function stubRng(): Rng {
  return { next: () => 0.5, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };
}

function rngWithInts(ints: number[]): Rng {
  let i = 0;
  return {
    next: () => 0.5,
    int: () => ints[i++] ?? 0,
    pick: <T>(a: readonly T[]) => a[0]!,
  };
}

/** Router that yields one canned line for a given EVENT arm, else []. */
function eventArmRouter(wantArm: number, text: string): DialogueRouter {
  return {
    collect: () => [],
    resolveEventKojo: (_c, arm) => (arm === wantArm ? [{ text }] : []),
    resolveSpEventKojo: () => [],
  };
}

function capturingEventRouter(
  out: Array<{ charaNum: number; arm: number; args: number[] }>,
): DialogueRouter {
  return {
    collect: () => [],
    resolveEventKojo: (charaNum, arm, _state, _rng, args = []) => {
      out.push({ charaNum, arm, args });
      return [{ text: `event-${arm}-${args.join("-")}` }];
    },
    resolveSpEventKojo: () => [],
  };
}

const NO_RESOLUTION = {
  status: "not-authored" as const,
  lines: [],
  effects: [],
  unsupportedPredicates: [],
  unsupportedEffects: [],
  diagnostics: [],
};

/** Router whose visitor-arrival arm (EVENT 4 / charaNum 1) resolves through
 *  the DETAILED path and stages a committed effect — the shape every real
 *  effect-bearing authored kojo takes. Committing re-materialises
 *  `state.charas` mid-projection-pass (applyKojoEffects clones the state and
 *  the caller `Object.assign`s it back). */
function effectVisitorRouter(
  out: Array<{ charaNum: number; arm: number; args: number[] }>,
): DialogueRouter {
  return {
    collect: () => [],
    resolveEventKojo: () => [],
    resolveSpEventKojo: () => [],
    resolveEventKojoDetailed: (charaNum, arm, _state, _rng, args = []) => {
      out.push({ charaNum, arm, args });
      if (charaNum === 1 && arm === 4) {
        return {
          status: "resolved" as const,
          lines: [{ text: "欢迎光临。" }],
          effects: [
            {
              kind: "set" as const,
              target: { ns: "FLAG" as const, scope: "GLOBAL" as const, id: 9001 },
              value: 1,
              line: 1,
            },
          ],
          unsupportedPredicates: [],
          unsupportedEffects: [],
          diagnostics: [],
        };
      }
      return { ...NO_RESOLUTION };
    },
  };
}

function stateWithVisitorAnd留琴(tickValue: number, masterLoc = "神社:厨房"): GameState {
  const s = stateWith留琴(tickValue, masterLoc);
  const visitorState = emptyCharaSlotState();
  visitorState.CFLAG[CFLAG_ID.拠点来訪] = 1;
  visitorState.CFLAG[CFLAG_ID.来訪時間] = 600; // @VISIT window [10:00, 20:00)
  visitorState.CFLAG[CFLAG_ID.帰宅時間] = 1200;
  s.charas[1] = {
    charaNum: 1,
    callName: "来訪者",
    location: "人間之里:広場",
    homeLocation: "人間之里:広場",
    state: visitorState,
  };
  return s;
}

const NOW = () => 1718467200000;

/**
 * Seed 留琴 (charaNum 2) so the scheduler has someone to project. dayIndex 0
 * = 月 (Monday) → 平日, so her 18-21 cook job is active. She starts off-room
 * (居間) before her 18:00 work window.
 */
function stateWith留琴(tickValue: number, masterLoc = "神社:居間"): GameState {
  const master = emptyCharaSlotState();
  master.BASE[1] = 200; // 気力 — 待つ[440] costs 50
  return {
    time: { tickValue, dayIndex: 0, hourOfDay: Math.floor(tickValue / 60), date: 1, season: 1 },
    master: { charaNum: 0, location: masterLoc, state: master },
    charas: {
      2: { charaNum: 2, callName: "留琴", location: "神社:小的倉庫", homeLocation: "神社:小的倉庫", state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function stateWithSuikaDrinking(tickValue: number, masterLoc = "神社:走廊"): GameState {
  const master = emptyCharaSlotState();
  master.BASE[1] = 200;
  const suika = emptyCharaSlotState();
  suika.CFLAG[CFLAG_ID.行动] = 5;
  suika.CFLAG[CFLAG_ID.职场] = 10;
  suika.CFLAG[CFLAG_ID.职种] = 52;
  return {
    time: { tickValue, dayIndex: 0, hourOfDay: Math.floor(tickValue / 60), date: 1, season: 1 },
    master: { charaNum: 0, location: masterLoc, state: master },
    charas: {
      10: { charaNum: 10, callName: "萃香", location: "神社:走廊", homeLocation: "神社:客室", state: suika },
    },
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function wait(): AgentIntent {
  // 待つ[440] — master-only, advances TIME by 20 (comf440).
  return { kind: "ISSUE_COMMAND", actor: 0, commandNo: 440 };
}

describe("P-9 — turn-based work projection", () => {
  it("reprojectSchedules moves 留琴 into her 18:00 cook job (tick 1080)", () => {
    // 留琴: tick 1060 = home/居間, tick 1080 (18:00) = cook@厨房.
    const s = stateWith留琴(1060);
    reprojectSchedules(s, 1060, 1080, NOW);
    expect(s.charas[2]!.location).toBe("神社:厨房");
    expect(s.charas[2]!.state.CFLAG[CFLAG_ID.行动]).toBe(5); // CFLAG:行動 = 仕事中
    expect(s.charas[2]!.state.CFLAG[CFLAG_ID.职种]).toBe(44); // CFLAG:職種 = 料理
  });

  it("fires EVENT-13 arm 1 when a visible job starts", () => {
    const s = stateWith留琴(1060, "神社:厨房");
    const calls: Array<{ charaNum: number; arm: number; args: number[] }> = [];
    const events = reprojectSchedules(s, 1060, 1080, NOW, {
      dialogueRouter: capturingEventRouter(calls),
      rng: stubRng(),
    });
    expect(calls).toContainEqual({ charaNum: 2, arm: 13, args: [1, 0] });
    expect(events.some((e) => e.kind === "DIALOGUE_LINE" && e.text === "event-13-1-0")).toBe(true);
    expect(events.some((e) => e.kind === "NARRATION" && e.text.includes("为了料理"))).toBe(true);
  });

  it("keeps later workers' projections valid when an earlier chara commits a kojo effect mid-pass", () => {
    // Same projection pass: chara #1 (iterated FIRST) arrives at the master's
    // room and his arrival kojo stages a committed effect → the whole
    // `state.charas` bag is re-materialised. 留琴 (#2, iterated AFTER) must
    // still start her job on the REPLACED slot: without the re-fetch her work
    // CFLAGs + location write land on an orphaned pre-clone object, so she
    // never moves and EVENT-13 arm 1 replays on every following interval.
    const s = stateWithVisitorAnd留琴(1060, "神社:厨房");
    s.charas[1]!.state.CFLAG[CFLAG_ID.来訪位置_博] = 8;
    const calls: Array<{ charaNum: number; arm: number; args: number[] }> = [];
    reprojectSchedules(s, 1060, 1080, NOW, {
      dialogueRouter: effectVisitorRouter(calls),
      rng: stubRng(),
    });

    // The effect-bearing visitor kojo really fired and really committed.
    expect(calls).toContainEqual({ charaNum: 1, arm: 4, args: [3, 0] });
    expect(s.flagStore[9001]).toBe(1);
    expect(s.charas[1]!.location).toBe("神社:厨房");

    // The worker projected AFTER the commit is not orphaned.
    expect(s.charas[2]!.location).toBe("神社:厨房");
    expect(s.charas[2]!.state.CFLAG[CFLAG_ID.行动]).toBe(5);
    expect(s.charas[2]!.state.CFLAG[CFLAG_ID.現在位置]).toBe(
      locationToRoomId("神社:厨房"),
    );

    // Next interval: work state survived → the work-start kojo must NOT replay.
    reprojectSchedules(s, 1080, 1100, NOW, {
      dialogueRouter: effectVisitorRouter(calls),
      rng: stubRng(),
    });
    expect(
      calls.filter((c) => c.charaNum === 2 && c.arm === 13 && c.args[0] === 1),
    ).toHaveLength(1);
    expect(s.charas[2]!.location).toBe("神社:厨房");
  });

  it("clears a stale お招き marker when a scheduled job starts so the worker can move", () => {
    // Upstream `JOB_仕事開始終了処理` unconditionally writes the workplace
    // location at work start; a leftover CFLAG:招待 kept the worker pinned
    // inside the guest room via the movement lock.
    const s = stateWith留琴(1060, "神社:厨房");
    const r = s.charas[2]!;
    r.state.CFLAG[CFLAG_ID.招待] = 60;

    reprojectSchedules(s, 1060, 1080, NOW);

    expect(r.state.CFLAG[CFLAG_ID.招待]).toBe(0);
    expect(r.location).toBe("神社:厨房");
    expect(r.state.CFLAG[CFLAG_ID.行动]).toBe(5);
  });

  it("unobserved projection keeps canonical work settlement but skips invisible EVENT kojo", () => {
    const s = stateWith留琴(1060, "神社:厨房");
    const calls: Array<{ charaNum: number; arm: number; args: number[] }> = [];

    const events = reprojectSchedules(s, 1060, 1080, NOW, {
      dialogueRouter: capturingEventRouter(calls),
      rng: stubRng(),
      observationMode: "unobserved",
    });

    expect(s.charas[2]!.location).toBe("神社:厨房");
    expect(s.charas[2]!.state.CFLAG[CFLAG_ID.行动]).toBe(5);
    expect(s.charas[2]!.state.CFLAG[CFLAG_ID.职种]).toBe(44);
    expect(calls).toHaveLength(0);
    expect(events.some((e) => e.kind === "DIALOGUE_LINE")).toBe(false);
  });

  it("unobserved projection keeps RNG-owned free-action processing enabled", () => {
    const s = stateWith留琴(600);
    let rngCalls = 0;
    const rng: Rng = {
      next: () => 0.5,
      int: () => {
        rngCalls += 1;
        return 0;
      },
      pick: <T>(a: readonly T[]) => a[0]!,
    };

    reprojectSchedules(s, 600, 601, NOW, {
      rng,
      observationMode: "unobserved",
    });

    expect(rngCalls).toBeGreaterThan(0);
  });

  it("ends ordinary 同行 before a scheduled job moves the character away", () => {
    const s = stateWith留琴(1060, "神社:厨房");
    const r = s.charas[2]!;
    r.state.CFLAG[CFLAG_ID.同行] = 60;
    s.master.state.CFLAG[CFLAG_ID.同行] = 60;

    reprojectSchedules(s, 1060, 1080, NOW);

    expect(r.state.CFLAG[CFLAG_ID.同行]).toBe(0);
    expect(s.master.state.CFLAG[CFLAG_ID.同行]).toBe(0);
    expect(r.location).toBe("神社:厨房");
    expect(r.state.CFLAG[CFLAG_ID.行动]).toBe(5);
  });

  it("fires EVENT-13 arm 3 and clears work flags when a visible job ends", () => {
    const s = stateWith留琴(1250, "神社:厨房");
    const r = s.charas[2]!;
    r.location = "神社:厨房";
    r.state.CFLAG[CFLAG_ID.行动] = 5;
    r.state.CFLAG[CFLAG_ID.职场] = 8;
    r.state.CFLAG[CFLAG_ID.职种] = 44;
    const calls: Array<{ charaNum: number; arm: number; args: number[] }> = [];
    reprojectSchedules(s, 1250, 1260, NOW, {
      dialogueRouter: capturingEventRouter(calls),
      rng: stubRng(),
    });
    expect(calls).toContainEqual({ charaNum: 2, arm: 13, args: [3, 0] });
    expect(r.state.CFLAG[CFLAG_ID.行动]).toBe(0);
    expect(r.state.CFLAG[CFLAG_ID.职场]).toBe(0);
    expect(r.state.CFLAG[CFLAG_ID.职种]).toBe(0);
  });

  it("applies work natural drift using the pre-projection work flag", () => {
    const start = stateWith留琴(1060, "神社:居間");
    start.charas[2]!.state.BASE[13] = 500;
    reprojectSchedules(start, 1060, 1080, NOW);
    // 18:00 is the start boundary: she becomes working at the endpoint, but
    // the elapsed 17:40-18:00 interval was not work time.
    expect(start.charas[2]!.state.BASE[13]).toBe(1800);

    const end = stateWith留琴(1250, "神社:居間");
    const r = end.charas[2]!;
    r.location = "神社:厨房";
    r.state.CFLAG[CFLAG_ID.行动] = 5;
    r.state.BASE[13] = 500;
    reprojectSchedules(end, 1250, 1260, NOW);
    // 20:50-21:00 drains first, then CHARA_JOBEND clears the remaining work.
    expect(r.state.BASE[13]).toBe(0);
    expect(r.state.CFLAG[CFLAG_ID.行动]).toBe(0);
  });

  it("makes one long wait equivalent to crossing every work boundary", () => {
    // Regression for the endpoint-only scheduler: 17:00→22:00 used to see
    // 留琴 only at the final endpoint, so her 18:00-21:00 shift never drained
    // work and its start/end transitions never happened.
    const oneShot = stateWith留琴(1020);
    oneShot.charas[2]!.state.BASE[13] = 500;
    reprojectSchedules(oneShot, 1020, 1320, NOW);

    const stepped = stateWith留琴(1020);
    stepped.charas[2]!.state.BASE[13] = 500;
    reprojectSchedules(stepped, 1020, 1080, NOW);
    reprojectSchedules(stepped, 1080, 1260, NOW);
    reprojectSchedules(stepped, 1260, 1320, NOW);

    const one = oneShot.charas[2]!;
    const many = stepped.charas[2]!;
    expect(one.state.BASE[13]).toBe(0);
    expect(one.state.BASE[13]).toBe(many.state.BASE[13]);
    expect(one.state.CFLAG[CFLAG_ID.行动]).toBe(many.state.CFLAG[CFLAG_ID.行动]);
    expect(one.location).toBe(many.location);
  });

  it("P-27: uses work-start narration when 留琴 arrives at the master's room for work", () => {
    const s = stateWith留琴(1060, "神社:厨房");
    const events = reprojectSchedules(s, 1060, 1080, NOW);
    // 18:00 also crosses a 時間帯 band (ambient NARRATION); filter to 留琴's
    // move narration specifically.
    const narr = events.find(
      (e) => e.kind === "NARRATION" && e.text.includes("留琴"),
    );
    expect(narr).toMatchObject({ origin: "world-movement", charaNum: 2,
      text: "留琴为了料理，往厨房去了。", presentation: "ambient" });
    if (narr?.kind === "NARRATION") {
      expect(narr.text).toContain("为了料理");
      expect(narr.text).toContain("厨房");
    }
  });

  it("P-27: silent when 留琴's move doesn't touch the master's room", () => {
    const s = stateWith留琴(1060, "神社:居間"); // master elsewhere
    const events = reprojectSchedules(s, 1060, 1080, NOW);
    // No 留琴 move narration (her 小的倉庫→厨房 move is away from the player);
    // the 18:00 band-crossing ambient NARRATION may still fire.
    const moveNarr = events.filter(
      (e) => e.kind === "NARRATION" && e.text.includes("留琴"),
    );
    expect(moveNarr).toHaveLength(0);
    expect(s.charas[2]!.location).toBe("神社:厨房"); // still moved
  });

  it("reprojectSchedules is a no-op when no window boundary is crossed", () => {
    // both ticks inside the 18-21 cook window, 留琴 already at 厨房
    const s = stateWith留琴(1100);
    s.charas[2]!.location = "神社:厨房";
    const before = s.charas[2]!.location;
    const events = reprojectSchedules(s, 1100, 1120, NOW);
    expect(s.charas[2]!.location).toBe(before);
    expect(events.filter((e) => e.kind === "NARRATION")).toHaveLength(0);
  });

  it("emits one working-progress kojo across internal projection boundaries", () => {
    // 18:45 -> 19:15 crosses the scheduler's internal 19:00 boundary. The
    // work state must be projected twice, but the player receives one EVENT-13
    // ARG=2 reaction for the completed command, not a duplicated work line.
    const s = stateWith留琴(1125, "神社:厨房");
    const r = s.charas[2]!;
    r.location = "神社:厨房";
    r.state.CFLAG[CFLAG_ID.行动] = 5;
    r.state.CFLAG[CFLAG_ID.职场] = 8;
    r.state.CFLAG[CFLAG_ID.职种] = 44;
    const calls: Array<{ charaNum: number; arm: number; args: number[] }> = [];

    const events = reprojectSchedules(s, 1125, 1155, NOW, {
      dialogueRouter: capturingEventRouter(calls),
      rng: stubRng(),
    });

    expect(calls.filter((call) =>
      call.charaNum === 2 && call.arm === 13 && call.args[0] === 2,
    )).toHaveLength(1);
    expect(events).toContainEqual(expect.objectContaining({ kind: "DIALOGUE_LINE", charaNum: 2,
      text: expect.stringMatching(/^event-13-2-/), presentation: "ambient" }));
  });

  it("shows Suika's original drinking prose during her visible Monday job", () => {
    const s = stateWithSuikaDrinking(980);
    const calls: Array<{ charaNum: number; arm: number; args: number[] }> = [];
    const events = reprojectSchedules(s, 980, 1000, NOW, {
      dialogueRouter: capturingEventRouter(calls),
      rng: stubRng(),
    });

    expect(events).toContainEqual(expect.objectContaining({
      kind: "NARRATION",
      presentation: "ambient",
      text: "萃香正在喝酒。",
    }));
    expect(calls.some((call) => call.charaNum === 10 && call.arm === 13 && call.args[0] === 2)).toBe(false);
  });

  it("keeps Suika's drinking work silent when the player cannot see her", () => {
    const s = stateWithSuikaDrinking(980, "神社:居間");
    const events = reprojectSchedules(s, 980, 1000, NOW);

    expect(events.some((event) =>
      event.kind === "NARRATION" && event.text === "萃香正在喝酒。",
    )).toBe(false);
  });

  it("a command that advances the clock re-projects 留琴 (full apply path)", () => {
    // Start at tick 1060; 待つ[440] adds 20 → 1080, crossing into 留琴's cook job.
    // 待つ[440] is gated to a wait-spot (@COM_ABLE440), so the master stands at
    // the 神社 entrance (参道) — the command vehicle is only here to advance the
    // clock; the assertion is about 留琴's schedule projection.
    const s = stateWith留琴(1060, "神社:参道");
    const out = applyIntent(s, wait(), NOW);
    expect(out.state.time.tickValue).toBe(1080);
    expect(out.state.charas[2]!.location).toBe("神社:厨房");
    // input not mutated
    expect(s.charas[2]!.location).toBe("神社:小的倉庫");
  });

  it("a command with NO time advance does not move NPCs", () => {
    // Issue 待つ from inside the cook window (1100 → 1120); 留琴 already 厨房.
    // 待つ[440] needs a wait-spot (@COM_ABLE440) → master at the 神社 entrance.
    const s = stateWith留琴(1100, "神社:参道");
    s.charas[2]!.location = "神社:厨房";
    const out = applyIntent(s, wait(), NOW);
    expect(out.state.time.tickValue).toBe(1120);
    expect(out.state.charas[2]!.location).toBe("神社:厨房");
  });
});

describe("NPC free actions — Activity_Type/Duration + EVENT 32", () => {
  it.each([80, 25, 15])("projects reading across 16:00 with just one progress or completion dispatch (%i min left)", remainingMinutes => {
    const s = stateWith留琴(945, "神社:小的倉庫");
    s.freeActions = { 2: { type: 6, remainingMinutes } };
    const calls: Array<{ charaNum: number; arm: number; args: number[] }> = [];
    const deps = { dialogueRouter: capturingEventRouter(calls), rng: rngWithInts([799, 799]) };
    const events = reprojectSchedules(s, 945, 975, NOW, deps);
    const complete = remainingMinutes <= 30;
    expect(calls.filter(c => c.arm === 32)).toEqual([{ charaNum: 2, arm: 32, args: [6, complete ? 1 : 0] }]);
    expect(events.filter(e => e.kind === "NARRATION" && /看着书|看完书/.test(e.text))).toHaveLength(1);
    if (complete) {
      expect(s.freeActions[2]).toBeUndefined();
      expect(s.charas[2]!.state.EXP[EXP_ID.学習経験]).toBe(1);
    } else {
      expect(s.freeActions[2]?.remainingMinutes).toBe(50);
      reprojectSchedules(s, 975, 980, NOW, deps);
      expect(calls.filter(c => c.arm === 32)).toHaveLength(2);
    }
  });

  it("starts a free action for an idle shrine NPC and later emits EVENT-32 in-progress", () => {
    const s = stateWith留琴(900, "神社:小的倉庫");
    s.charas[2]!.state.TCVAR[TCVAR_ID.なるべく動かない] = 1;
    const calls: Array<{ charaNum: number; arm: number; args: number[] }> = [];
    reprojectSchedules(s, 900, 920, NOW, {
      dialogueRouter: capturingEventRouter(calls),
      rng: rngWithInts([0, 0, 0, 0, 0, 0, 0, 0]), // chance hit, shuffle, meal duration
    });
    expect(s.freeActions?.[2]).toEqual({ type: 2, remainingMinutes: 60 });

    reprojectSchedules(s, 920, 940, NOW, {
      dialogueRouter: capturingEventRouter(calls),
      rng: rngWithInts([99]),
    });
    expect(calls).toContainEqual({ charaNum: 2, arm: 32, args: [2, 0] });
    expect(s.freeActions?.[2]?.remainingMinutes).toBe(40);
  });

  it("emits EVENT-32 completion and clears the free action", () => {
    const s = stateWith留琴(900, "神社:小的倉庫");
    s.charas[2]!.state.TCVAR[TCVAR_ID.なるべく動かない] = 1;
    s.freeActions = { 2: { type: 4, remainingMinutes: 10 } };
    const calls: Array<{ charaNum: number; arm: number; args: number[] }> = [];
    reprojectSchedules(s, 900, 920, NOW, {
      dialogueRouter: capturingEventRouter(calls),
      rng: stubRng(),
    });
    expect(calls).toContainEqual({ charaNum: 2, arm: 32, args: [4, 1] });
    expect(s.freeActions?.[2]).toBeUndefined();
    expect(s.charas[2]!.state.EXP[EXP_ID.清掃経験]).toBe(3);
  });

  it("keeps an NPC in place while a free action is active", () => {
    const s = stateWith留琴(900, "神社:小的倉庫");
    s.freeActions = { 2: { type: 1, remainingMinutes: 50 } };
    reprojectSchedules(s, 900, 920, NOW, {
      dialogueRouter: capturingEventRouter([]),
      rng: stubRng(),
    });
    expect(s.charas[2]!.location).toBe("神社:小的倉庫");
    expect(s.freeActions?.[2]?.remainingMinutes).toBe(30);
  });
});

describe("Tier 1 — room movement is not 帰宅 (EVENT 20)", () => {
  it("does not emit EVENT-20 when 留琴 merely leaves for her work room", () => {
    // Master shares 留琴's source room (小的倉庫); at 18:00 she leaves for her
    // cook job (厨房). This is a visible room transition, not @KITAKU.
    const s = stateWith留琴(1060, "神社:小的倉庫");
    s.charas[2]!.location = "神社:小的倉庫";
    const events = reprojectSchedules(s, 1060, 1080, NOW, {
      dialogueRouter: eventArmRouter(20, "那我先回去工作啦。"),
      rng: stubRng(),
    });
    expect(events.some((e) => e.kind === "DIALOGUE_LINE")).toBe(false);
    // The visible move narration still fires.
    const narr = events.find(
      (e) => e.kind === "NARRATION" && e.text.includes("留琴") && e.text.includes("去了"),
    );
    expect(narr).toBeDefined();
    expect(s.charas[2]!.location).toBe("神社:厨房");
  });

  it("is narration-only when no router/rng deps are passed (legacy path)", () => {
    const s = stateWith留琴(1060, "神社:小的倉庫");
    s.charas[2]!.location = "神社:小的倉庫";
    const events = reprojectSchedules(s, 1060, 1080, NOW);
    expect(events.some((e) => e.kind === "DIALOGUE_LINE")).toBe(false);
  });

  it("does not fire 帰宅 kojo when the chara moves between two rooms away from the player", () => {
    // Master elsewhere (居間); 留琴 倉庫→厨房 never touches the player's room.
    const s = stateWith留琴(1060, "神社:居間");
    const events = reprojectSchedules(s, 1060, 1080, NOW, {
      dialogueRouter: eventArmRouter(20, "那我先回去工作啦。"),
      rng: stubRng(),
    });
    expect(events.some((e) => e.kind === "DIALOGUE_LINE")).toBe(false);
  });
});

/**
 * L3 staging hold. A story moves its cast into the scene and tells the player
 * the scene is happening; without a hold the very next time-costing command
 * re-projects them home (or roams them off-room), so the player who walks to
 * the scene finds nobody there. The hold must lapse with the event window.
 */
describe("L3 — a staged story cast is held at the scene", () => {
  /** 萃香 (3) is staged away from both her home and the player's base, which is
   *  the branch that deterministically sends an NPC home. */
  function stateWithStagedCast(windowEndTick: number): GameState {
    const s = stateWith留琴(1060, "神社:居間");
    s.charas[3] = {
      charaNum: 3,
      callName: "萃香",
      location: "人間之里:中央広場",
      homeLocation: "人間之里:広場",
      state: emptyCharaSlotState(),
    };
    s.narrativeEvents = [{
      version: 1,
      id: "proposal:boxes",
      title: "古怪木盒与后山紫光",
      status: "active",
      participantIds: [0, 3],
      locationIds: ["人間之里:中央広場"],
      windowStartTick: 1060,
      windowEndTick,
      deferCount: 0,
      createdAtTick: 1060,
      contextHash: "staged",
      program: { version: 2, id: "story-v2:1:a", contextHash: "staged", createdAtTick: 1060, actorIds: [0, 3], locationIds: ["人間之里:中央広場"], acceptedFactIds: [], startNodeId: "n1", nodes: [], cursorNodeId: "n1", status: "active", executedNodeIds: [], executedCapabilityIds: [], selectedChoices: {}, capabilities: [] },
    }] as never;
    return s;
  }

  it("does not project the cast home while the story window is open", () => {
    const s = stateWithStagedCast(1060 + 6 * 60);
    reprojectSchedules(s, 1060, 1080, NOW);
    expect(s.charas[3]!.location).toBe("人間之里:中央広場");
  });

  it("releases the cast once the story window has passed", () => {
    const s = stateWithStagedCast(1070);
    reprojectSchedules(s, 1060, 1080, NOW);
    expect(s.charas[3]!.location).toBe("人間之里:広場");
  });

  it.each(["scheduled", "ready"] as const)("does not reserve NPC movement for a %s plan", status => {
    const s = stateWithStagedCast(1060 + 6 * 60);
    s.narrativeEvents![0]!.status = status;
    reprojectSchedules(s, 1060, 1080, NOW);
    expect(s.charas[3]!.location).toBe("人間之里:広場");
  });

  it("never holds a character the story did not stage", () => {
    // 萃香 is a participant but is standing somewhere else: the hold requires
    // her to be AT the scene, so it cannot pin her where she is.
    const s = stateWithStagedCast(1060 + 6 * 60);
    s.charas[3]!.location = "人間之里:北側";
    reprojectSchedules(s, 1060, 1080, NOW);
    expect(s.charas[3]!.location).toBe("人間之里:広場");
  });
});
