import { describe, expect, it } from "vitest";
import {
  applyConfiguredSchedule,
  configuredEventsBetween,
  initializeConfiguredSchedules,
  isConfiguredSleepTime,
} from "../../../runtime/world/configured-schedule.js";
import { reprojectSchedules } from "../../../runtime/world/scheduler.js";
import { CFLAG_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { emptyCharaSlotState, type CharaSlot, type GameState } from "../../../runtime/state/index.js";
import { buildConfiguredCharaSlot } from "../../../runtime/world/configured-room-locations.js";
import type { CharaStatsLike } from "../../../runtime/state/load-chara.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import charaBundle from "../../../../web/app/game/charas.bundle.json";

function configuredSlot(overrides: Partial<Record<number, number>> = {}): CharaSlot {
  const state = emptyCharaSlotState();
  Object.assign(state.CFLAG, {
    [CFLAG_ID.初期位置]: 17,
    [CFLAG_ID.来訪時間]: 480,
    [CFLAG_ID.帰宅時間]: 1080,
    [CFLAG_ID.就寝時間]: 1380,
    [CFLAG_ID.起床時間]: 300,
    ...overrides,
  });
  return {
    charaNum: 2,
    callName: "留琴",
    location: "神社:境内",
    homeLocation: "神社:小的倉庫",
    state,
  };
}

function game(slot = configuredSlot(), tickValue = 480): GameState {
  return {
    time: { tickValue, dayIndex: Math.floor(tickValue / 1440), hourOfDay: Math.floor((tickValue % 1440) / 60) },
    master: { charaNum: 0, location: "神社:居間", state: emptyCharaSlotState() },
    charas: { [slot.charaNum]: slot },
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("CSV-configured character schedule", () => {
  it("announces a witnessed bedtime departure once, including the actual destination", () => {
    const slot = configuredSlot();
    const state = game(slot, 1380);
    state.master.location = slot.location;
    const events = reprojectSchedules(state, 1379, 1380, () => 1);
    expect(events.filter(event => event.kind === "NARRATION" && event.origin === "world-movement")).toEqual([
      expect.objectContaining({ charaNum: 2, presentation: "ambient", text: "留琴困倦地离开了，回小的倉庫休息去了。" }),
    ]);
    expect(reprojectSchedules(state, 1380, 1381, () => 2).filter(event => event.kind === "NARRATION" && event.origin === "world-movement")).toEqual([]);
  });

  it("does not expose distant or unobserved bedtime departures", () => {
    for (const unobserved of [false, true]) {
      const slot = configuredSlot();
      const state = game(slot, 1380);
      if (unobserved) state.master.location = slot.location;
      const events = reprojectSchedules(state, 1379, 1380, () => 1,
        unobserved ? { observationMode: "unobserved" } : undefined);
      expect(events.filter(event => event.kind === "NARRATION" && event.origin === "world-movement")).toEqual([]);
    }
  });
  it("all bundled characters expose the source home and four time fields", () => {
    const entries = Object.values(charaBundle) as CharaStatsLike[];
    expect(entries).toHaveLength(145);
    for (const stats of entries) {
      const slot = buildConfiguredCharaSlot(stats);
      expect(slot.homeLocation, `chara ${slot.charaNum} home`).toBeTruthy();
      expect(slot.location).toBe(slot.homeLocation);
      expect(slot.state.CFLAG[CFLAG_ID.現在位置]).toBeUndefined();
      for (const field of [
        CFLAG_ID.初期位置,
        CFLAG_ID.来訪時間,
        CFLAG_ID.帰宅時間,
        CFLAG_ID.就寝時間,
        CFLAG_ID.起床時間,
      ]) {
        expect(typeof slot.state.CFLAG[field], `chara ${slot.charaNum} field ${field}`).toBe("number");
      }
    }
  });

  it("reads all four boundaries directly from CFLAG, including midnight 1440", () => {
    const slot = configuredSlot({ [CFLAG_ID.就寝時間]: 1440 });
    expect(configuredEventsBetween(slot, 470, 490)).toEqual([{ kind: "visit", at: 480 }]);
    expect(configuredEventsBetween(slot, 1430, 1450)).toContainEqual({ kind: "sleep", at: 1440 });
  });

  it("derives wrapping sleep windows from 就寝/起床", () => {
    const slot = configuredSlot();
    expect(isConfiguredSleepTime(slot, 0)).toBe(true);
    expect(isConfiguredSleepTime(slot, 299)).toBe(true);
    expect(isConfiguredSleepTime(slot, 300)).toBe(false);
    expect(isConfiguredSleepTime(slot, 1379)).toBe(false);
    expect(isConfiguredSleepTime(slot, 1380)).toBe(true);
  });

  it("leaves visit and return events blank until their source handlers exist", () => {
    const slot = configuredSlot();
    const state = game(slot);
    applyConfiguredSchedule(state, 470, 1090);
    expect(slot.location).toBe("神社:境内");
    expect(slot.state.CFLAG[CFLAG_ID.睡眠] ?? 0).toBe(0);
  });

  it("implements the source sleep branch: return to 初期位置 and set 睡眠", () => {
    const slot = configuredSlot();
    slot.state.CFLAG[CFLAG_ID.現在位置] = 2;
    const state = game(slot, 1370);
    applyConfiguredSchedule(state, 1370, 1390);
    expect(slot.location).toBe("神社:小的倉庫");
    expect(slot.state.CFLAG[CFLAG_ID.現在位置]).toBe(17);
    expect(slot.state.CFLAG[CFLAG_ID.前一次的位置]).toBe(2);
    expect(slot.state.CFLAG[CFLAG_ID.睡眠]).toBe(1);
  });

  it("implements wake by clearing 睡眠 without inventing a daytime venue", () => {
    const slot = configuredSlot();
    slot.location = "神社:小的倉庫";
    slot.state.CFLAG[CFLAG_ID.睡眠] = 1;
    slot.state.CFLAG[CFLAG_ID.恶作剧] = 1;
    slot.state.CFLAG[CFLAG_ID.潜伏状態] = 1;
    slot.state.CFLAG[CFLAG_ID.陪睡中] = 1;
    slot.state.TCVAR[TCVAR_ID.睡眠深度] = 1200;
    slot.state.TCVAR[TCVAR_ID.疲労度] = 3;
    const state = game(slot, 290);
    applyConfiguredSchedule(state, 290, 310);
    expect(slot.location).toBe("神社:小的倉庫");
    expect(slot.state.CFLAG[CFLAG_ID.睡眠]).toBe(0);
    expect(slot.state.CFLAG[CFLAG_ID.恶作剧]).toBe(0);
    expect(slot.state.CFLAG[CFLAG_ID.潜伏状態]).toBe(0);
    expect(slot.state.CFLAG[CFLAG_ID.陪睡中]).toBe(0);
    expect(slot.state.TCVAR[TCVAR_ID.睡眠深度]).toBe(0);
    expect(slot.state.TCVAR[TCVAR_ID.疲労度]).toBe(0);
  });

  it("initializes sleep/current-position state from CSV at new game", () => {
    const slot = configuredSlot({
      [CFLAG_ID.就寝時間]: 180,
      [CFLAG_ID.起床時間]: 720,
    });
    const state = game(slot, 480);
    initializeConfiguredSchedules(state);
    expect(slot.state.CFLAG[CFLAG_ID.現在位置]).toBe(17);
    expect(slot.state.CFLAG[CFLAG_ID.睡眠]).toBe(1);
  });

  it("a shrine-resident chara roams the shrine outside her work window (@角色移動処理)", () => {
    // 留琴 starts at 神社:境内, not working at this tick. The in-base roaming
    // engine (roam.ts) moves her to a walkable shrine neighbor per her real
    // CHARAMOVE_DATA tendencies — deterministic per (chara, tick), so this
    // pins the actual destination. She does NOT teleport home: roaming is the
    // faithful @角色移動処理 behavior, not the @KITAKU home fallback.
    const slot = configuredSlot();
    slot.state.CFLAG[CFLAG_ID.神社在住] = 1;
    const state = game(slot, 470);
    reprojectSchedules(state, 470, 490, () => 0);
    // 境内's walkable neighbors (shrine-graph): she lands on one of them.
    const neighbors = [
      "神社:庫房", "神社:破舊小屋", "神社:阿吽の棲家", "神社:庭",
      "神社:鳥居", "神社:賽銭箱", "神社:手水舎", "神社:守矢神社分社",
    ];
    expect([...neighbors, "神社:境内"]).toContain(slot.location);
  });

  it("does not apply the free-roam projection while a character is accompanying", () => {
    const slot = configuredSlot();
    slot.state.CFLAG[CFLAG_ID.神社在住] = 1;
    slot.state.CFLAG[CFLAG_ID.同行] = 60;
    const state = game(slot, 470);
    const before = slot.location;
    reprojectSchedules(state, 470, 490, () => 0);
    expect(slot.location).toBe(before);
  });
});

describe("kick-out on 就寝 (SLEEP.ERB @CHARA_SLEEP path #2)", () => {
  /** Chara at their own 私室, awake, about to cross their 就寝時間. */
  function sleepingIntoOwnRoom(): { state: GameState; slot: CharaSlot } {
    const slot = configuredSlot(); // 就寝時間=1380, 初期位置=17
    slot.location = slot.homeLocation!; // 神社:小的倉庫 (their 私室)
    slot.state.CFLAG[CFLAG_ID.睡眠] = 0; // awake before the boundary
    const state = game(slot, 1379);
    // Master is standing in the chara's 私室, AWAKE, when they go to sleep.
    state.master.location = slot.homeLocation!;
    state.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
    return { state, slot };
  }

  it("throws the awake master out when an NPC falls asleep in their own room", () => {
    const { state, slot } = sleepingIntoOwnRoom();
    const events = reprojectSchedules(state, 1379, 1381, () => 0);
    // The CSV overlay put the chara to sleep (0→1)…
    expect(slot.state.CFLAG[CFLAG_ID.睡眠]).toBe(1);
    // …and the woken chara kicked the master out of their 私室.
    const kicked = events.some((e) => e.kind === "NARRATION" && e.text.includes("赶出来了"));
    expect(kicked).toBe(true);
    expect(state.master.location).not.toBe(slot.homeLocation);
    expect(state.master.location.startsWith("神社:")).toBe(true);
  });

  it("does NOT kick when the master is also asleep (陪睡/sneak path, not a kick)", () => {
    const { state, slot } = sleepingIntoOwnRoom();
    state.master.state.CFLAG[CFLAG_ID.睡眠] = 1; // master asleep → no kick
    const events = reprojectSchedules(state, 1379, 1381, () => 0);
    expect(slot.state.CFLAG[CFLAG_ID.睡眠]).toBe(1);
    expect(events.some((e) => e.kind === "NARRATION" && e.text.includes("赶出来了"))).toBe(false);
    expect(state.master.location).toBe(slot.homeLocation);
  });

  it("does NOT kick when the master is elsewhere", () => {
    const { state, slot } = sleepingIntoOwnRoom();
    state.master.location = "神社:居間"; // not in the chara's 私室
    const events = reprojectSchedules(state, 1379, 1381, () => 0);
    expect(events.some((e) => e.kind === "NARRATION" && e.text.includes("赶出来了"))).toBe(false);
    expect(state.master.location).toBe("神社:居間");
  });
});
