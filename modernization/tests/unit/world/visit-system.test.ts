/**
 * 拠点来訪 — Slices V2 (placement) / V3 (arrival kojo) / V4 (morning hook).
 *
 * V2: `deterministicNpcLocation` sends a flagged visitor to the master's base
 *     during their `@VISIT` window, and home (`@KITAKU`) when it closes; work
 *     keeps priority.
 * V3: `reprojectSchedules` fires the EVENT-4 greet when a flagged visitor
 *     arrives at the master's room (non-visitors stay narration-only).
 * V4: `finishPlayerSleep` runs `@来訪フラグ` each morning (needs a real rng) and
 *     emits the 「好像有来访者」overview.
 */
import { describe, it, expect } from "vitest";
import { reprojectSchedules, seedRoomNeighbors } from "../../../runtime/world/scheduler.js";
import { finishPlayerSleep } from "../../../runtime/command/handlers/sleep.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";
import {
  emptyCharaSlotState,
  type GameState,
  type CharaSlot,
} from "../../../runtime/state/index.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import type { DialogueRouter } from "../../../runtime/kojo/types.js";
import type { Rng } from "../../../runtime/command/types.js";

const NOW = () => 1718467200000;

/** Full controllable RNG: every `int` → 0 (forces `!RAND` hits / event picks). */
const zeroRng: Rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

/** Router answering one EVENT arm with a canned line, else []. */
function eventArmRouter(wantArm: number, text: string): DialogueRouter {
  return {
    collect: () => [],
    resolveEventKojo: (_c, arm) => (arm === wantArm ? [{ text }] : []),
    resolveSpEventKojo: () => [],
  };
}

interface VisitorOpts {
  来訪時間?: number;
  帰宅時間?: number;
  拠点来訪?: number;
  好感度?: number;
}
function makeVisitor(charaNum: number, location: string, home: string, opts: VisitorOpts = {}): CharaSlot {
  const state = emptyCharaSlotState();
  if (opts.来訪時間 !== undefined) state.CFLAG[CFLAG_ID.来訪時間] = opts.来訪時間;
  if (opts.帰宅時間 !== undefined) state.CFLAG[CFLAG_ID.帰宅時間] = opts.帰宅時間;
  if (opts.拠点来訪 !== undefined) state.CFLAG[CFLAG_ID.拠点来訪] = opts.拠点来訪;
  if (opts.好感度 !== undefined) state.CFLAG[CFLAG_ID.好感度] = opts.好感度;
  return { charaNum, location, homeLocation: home, callName: `#${charaNum}`, state };
}

function makeState(npcs: CharaSlot[], masterLoc: string, homeLocation: string, tickValue: number): GameState {
  const charaMap: Record<number, CharaSlot> = {};
  for (const c of npcs) charaMap[c.charaNum] = c;
  return {
    time: { tickValue, dayIndex: Math.floor(tickValue / 1440), hourOfDay: Math.floor((tickValue % 1440) / 60), date: 1, season: 1 },
    master: { charaNum: 0, location: masterLoc, homeLocation, state: emptyCharaSlotState() },
    charas: charaMap,
    homeLocation,
    flagStore: {},
    money: 0,
    yogore: {},
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("V2 — placement (deterministicNpcLocation visit branch)", () => {
  it("roams the visited map rather than being sent back to its home map", () => {
    seedRoomNeighbors([
      { location: "命蓮寺:境内", exits: [{ toLocation: "命蓮寺:本堂" }] },
      { location: "命蓮寺:本堂", exits: [{ toLocation: "命蓮寺:境内" }] },
    ]);
    const v = makeVisitor(67, "命蓮寺:境内", "人間之里:長屋前", { 来訪時間: 480, 帰宅時間: 1080, 拠点来訪: 1 });
    const s = makeState([v], "命蓮寺:境内", "命蓮寺:本堂", 480);
    reprojectSchedules(s, 480, 600, NOW);
    expect(v.location).toMatch(/^命蓮寺:/);
    expect(v.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(1);
  });
  it("announces entry into the base even when the visitor lands in a different room", () => {
    const v = makeVisitor(67, "人間之里:長屋前", "人間之里:長屋前", { 来訪時間: 480, 帰宅時間: 1080, 拠点来訪: 1 });
    v.state.CFLAG[CFLAG_ID.来訪位置_博] = 2;
    const s = makeState([v], "神社:居間", "神社:居間", 479);
    const events = reprojectSchedules(s, 479, 480, NOW);
    expect(v.location).toBe("神社:境内");
    expect(events.some((event) => event.kind === "NARRATION" && event.text.includes("来访了"))).toBe(true);
    const nextEvents = reprojectSchedules(s, 480, 481, NOW);
    expect(nextEvents.some((event) => event.kind === "NARRATION" && event.text.includes("来访了"))).toBe(false);
    expect(v.location).not.toBe("神社:居間");
  });

  it("lets visitors walk away from the living room during their visit", () => {
    const v = makeVisitor(67, "神社:居間", "人間之里:長屋前", { 来訪時間: 480, 帰宅時間: 1080, 拠点来訪: 1 });
    const s = makeState([v], "神社:参道", "神社:居間", 480);
    reprojectSchedules(s, 480, 600, NOW);
    expect(v.location).toMatch(/^神社:/);
    expect(v.location).not.toBe("神社:居間");
  });

  it("honors 来訪不能 without sending the character to the player's room", () => {
    const v = makeVisitor(67, "人間之里:長屋前", "人間之里:長屋前", { 来訪時間: 480, 帰宅時間: 1080, 拠点来訪: 1 });
    v.state.CFLAG[CFLAG_ID.来訪不能] = 1;
    const s = makeState([v], "神社:居間", "神社:居間", 479);
    reprojectSchedules(s, 479, 480, NOW);
    expect(v.location).toBe(v.homeLocation);
    expect(v.state.CFLAG[CFLAG_ID.拠点来訪] ?? 0).toBe(0);
  });
  it("a flagged visitor in their window moves to the master's base", () => {
    // 慧音(67) — not in the work manifest. Window [08:00, 18:00).
    const v = makeVisitor(67, "人間之里:長屋前", "人間之里:長屋前", { 来訪時間: 480, 帰宅時間: 1080, 拠点来訪: 1 });
    const s = makeState([v], "神社:参道", "神社:居間", 479);
    reprojectSchedules(s, 479, 480, NOW); // cross into 08:00
    expect(v.location).toMatch(/^神社:/);
    expect(v.location).not.toBe(s.homeLocation);
  });

  it("a flagged visitor heads home (not shrine roam) when the window closes", () => {
    const v = makeVisitor(67, "神社:居間", "人間之里:長屋前", { 来訪時間: 480, 帰宅時間: 1080, 拠点来訪: 1 });
    const s = makeState([v], "神社:参道", "神社:居間", 1079);
    reprojectSchedules(s, 1079, 1080, NOW); // 18:00 — window closed
    expect(v.location).toBe("人間之里:長屋前"); // @KITAKU home
    expect(v.state.CFLAG[CFLAG_ID.拠点来訪] ?? 0).toBe(0);
  });

  it("fires EVENT-20 only when a visible visitor actually ends the visit and returns home", () => {
    const v = makeVisitor(67, "神社:居間", "人間之里:長屋前", { 来訪時間: 480, 帰宅時間: 1080, 拠点来訪: 1 });
    const s = makeState([v], "神社:居間", "神社:居間", 1079);
    const events = reprojectSchedules(s, 1079, 1080, NOW, {
      dialogueRouter: eventArmRouter(20, "那么，下次再见。"),
      rng: zeroRng,
    });

    expect(events.some((event) =>
      event.kind === "DIALOGUE_LINE" && event.text === "那么，下次再见。",
    )).toBe(true);
    expect(v.location).toBe("人間之里:長屋前");
  });

  it("work keeps priority over the visit flag (留琴 cooks at 18:00)", () => {
    // 留琴(2) cooks 平日 18-21 at 神社:厨房 (WORK_MANIFEST). dayIndex 0 = 平日.
    const v = makeVisitor(2, "人間之里:長屋前", "人間之里:長屋前", { 来訪時間: 480, 帰宅時間: 1080, 拠点来訪: 1 });
    const s = makeState([v], "神社:参道", "神社:居間", 1079);
    reprojectSchedules(s, 1079, 1080, NOW);
    expect(v.location).toBe("神社:厨房"); // work room, not the base
  });
});

describe("V3 — arrival kojo (reprojectSchedules)", () => {
  it("a flagged visitor arriving at the master's room fires the EVENT-4 greet", () => {
    const v = makeVisitor(67, "人間之里:長屋前", "人間之里:長屋前", { 来訪時間: 480, 帰宅時間: 1080, 拠点来訪: 1 });
    const s = makeState([v], "神社:居間", "神社:居間", 479); // master AT base
    v.state.CFLAG[CFLAG_ID.来訪位置_博] = 9; // authored living-room landing
    const events = reprojectSchedules(s, 479, 480, NOW, {
      dialogueRouter: eventArmRouter(4, "打扰啦～"),
      rng: zeroRng,
    });
    const kojo = events.find((e) => e.kind === "DIALOGUE_LINE" && e.text.includes("打扰"));
    expect(kojo).toBeDefined();
    if (kojo?.kind === "DIALOGUE_LINE") expect(kojo.charaNum).toBe(67);
    expect(events.some((e) => e.kind === "NARRATION" && e.text.includes("来到了这里"))).toBe(true);
  });

  it("a non-visitor arrival stays narration-only (no greet)", () => {
    // 留琴(2) arrives at 厨房 for work while the master is there — not a 拠点来訪.
    const w = makeVisitor(2, "人間之里:長屋前", "神社:小的倉庫", {});
    const s = makeState([w], "神社:厨房", "神社:厨房", 1079);
    const events = reprojectSchedules(s, 1079, 1080, NOW, {
      dialogueRouter: eventArmRouter(4, "打扰啦～"),
      rng: zeroRng,
    });
    expect(events.some((e) => e.kind === "DIALOGUE_LINE")).toBe(false);
    expect(w.location).toBe("神社:厨房"); // still moved in for work
  });
});

describe("V4 — morning hook (finishPlayerSleep runs @来訪フラグ)", () => {
  function sleepingState(visitor: CharaSlot): GameState {
    const s = buildEmptyGameState();
    s.master.location = "神社:霊夢私室";
    s.homeLocation = "神社:霊夢私室";
    s.master.state.CFLAG[CFLAG_ID.現在位置] = 311;
    s.master.state.CFLAG[CFLAG_ID.初期位置] = 311;
    s.time.tickValue = 1200; // 20:00 day 0
    s.time.dayIndex = 0;
    s.charas[visitor.charaNum] = visitor;
    s.sleepSession = { startedAtTick: 1200, requestedWakeMinute: 480, forced: false };
    return s;
  }

  it("sets 拠点来訪 for an eligible visitor and emits the overview narration", () => {
    const v = makeVisitor(67, "人間之里:長屋前", "人間之里:長屋前", { 好感度: 60, 来訪時間: 480, 帰宅時間: 1080 });
    const s = sleepingState(v);
    const events = finishPlayerSleep(s, NOW, undefined, zeroRng);
    expect(v.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(1);
    expect(events.some((e) => e.kind === "NARRATION" && e.text.includes("好像有来访者"))).toBe(true);
  });

  it("projects an overnight visit without resolving arrival/return kojo into the night report", () => {
    const v = makeVisitor(67, "人間之里:長屋前", "人間之里:長屋前", {
      来訪時間: 480,
      帰宅時間: 1080,
      拠点来訪: 1,
    });
    const s = sleepingState(v);
    const resolvedArms: number[] = [];
    const router: DialogueRouter = {
      collect: () => [],
      resolveEventKojo: (_charaNum, arm) => {
        resolvedArms.push(arm);
        return arm === 4 ? [{ text: "打扰啦～" }] : [];
      },
      resolveSpEventKojo: () => [],
    };

    const events = finishPlayerSleep(s, NOW, router, zeroRng);

    expect(resolvedArms).not.toContain(4);
    expect(resolvedArms).not.toContain(20);
    expect(events.nightReportOnly?.some((event) => /打扰|来到了这里/.test(event.text))).toBe(false);
  });

  it("does nothing without an rng (the morning roll is skipped)", () => {
    const v = makeVisitor(67, "人間之里:長屋前", "人間之里:長屋前", { 好感度: 60 });
    const s = sleepingState(v);
    const events = finishPlayerSleep(s, NOW); // no rng
    expect(v.state.CFLAG[CFLAG_ID.拠点来訪] ?? 0).toBe(0);
    expect(events.some((e) => e.kind === "NARRATION" && e.text.includes("好像有来访者"))).toBe(false);
  });

  it("does not flag a low-favor chara (mode 1 好感度 gate)", () => {
    const v = makeVisitor(67, "人間之里:長屋前", "人間之里:長屋前", { 好感度: 10 });
    const s = sleepingState(v);
    finishPlayerSleep(s, NOW, undefined, zeroRng);
    expect(v.state.CFLAG[CFLAG_ID.拠点来訪] ?? 0).toBe(0);
  });
});
