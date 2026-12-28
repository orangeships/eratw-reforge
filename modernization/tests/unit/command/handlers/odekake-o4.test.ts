/**
 * Date-session integration tests for movement through map 0.
 *
 * Modern dates may roam every built map, including map 0. Ordinary room
 * movement never ends the session; only an explicit end/return transition
 * clears the compatibility mirrors.
 */

import { describe, expect, it } from "vitest";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import {
  CFLAG_ID,
  FLAG_ID,
} from "../../../../runtime/state/settlement.js";
import { ODEKAKE_MAP_ID_VILLAGE } from "../../../../runtime/world/odekake.js";
import { endDate, startDate } from "../../../../runtime/world/date-session.js";
import { moveToShrineHandlerEntry } from "../../../../runtime/command/handlers/move-to-shrine.js";
import { moveToHomeHandlerEntry } from "../../../../runtime/command/handlers/move-to-home.js";
import { omaneki699HandlerEntry } from "../../../../runtime/command/handlers/omaneki-699.js";
import { omanekiEnter, OMANEKI_PLACE } from "../../../../runtime/world/omaneki.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import { TFLAG_ID, getTflag, setTflag } from "../../../../runtime/state/tflag.js";

function datingStateOnVillage() {
  const state = buildSeededGameState();
  state.homeLocation = "神社:自室";
  state.master.homeLocation = "神社:自室";
  state.master.location = "人間之里:中央広場";
  const s = emptyCharaSlotState();
  s.CFLAG[CFLAG_ID.约会中] = ODEKAKE_MAP_ID_VILLAGE;
  s.location = "人間之里:中央広場";
  state.charas[1] = {
    charaNum: 1,
    callName: "霊夢",
    location: "人間之里:中央広場",
    homeLocation: "神社:客間",
    state: s,
  };
  startDate(state, { partner: 1, source: "player-405", mapId: ODEKAKE_MAP_ID_VILLAGE });
  return state;
}

describe("O4 — move-to-shrine (10701) preserves an active date", () => {
  it("keeps DateSession and compatibility mirrors when entering map 0", () => {
    const state = datingStateOnVillage();
    const res = moveToShrineHandlerEntry.handler!({
      state,
      actor: 0,
      target: 0,
      commandNo: 10701,
      rng: { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! },
      now: () => 0,
    });
    expect(res.outcome).toBe("ok");
    expect(res.state.dateSession?.partner).toBe(1);
    expect(res.state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(ODEKAKE_MAP_ID_VILLAGE);
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.约会中]).toBe(ODEKAKE_MAP_ID_VILLAGE);
    expect(res.state.flagStore[FLAG_ID.デート相手]).toBe(1);
    expect(getTflag(res.state, TFLAG_ID.约会道中)).toBe(0);
    expect(res.state.master.location).toBe("神社:参道");
    const text = (res.events[0] as { text: string }).text;
    expect(text).not.toContain("约会结束了");
  });

  it("does not touch date state when not on a date", () => {
    const state = datingStateOnVillage();
    state.dateSession = null;
    state.master.state.CFLAG[CFLAG_ID.约会中] = 0;
    state.charas[1]!.state.CFLAG[CFLAG_ID.约会中] = 0;
    state.flagStore[FLAG_ID.デート相手] = 0;
    setTflag(state, TFLAG_ID.约会道中, 0);
    const res = moveToShrineHandlerEntry.handler!({
      state,
      actor: 0,
      target: 0,
      commandNo: 10701,
      rng: { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! },
      now: () => 0,
    });
    expect(res.outcome).toBe("ok");
    expect(res.state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(0);
    const text = (res.events[0] as { text: string }).text;
    expect(text).not.toContain("约会结束了");
  });
});

describe("O4 — move-to-home (10703) preserves an active date", () => {
  it("keeps date state when moving to homeLocation on map 0", () => {
    const state = datingStateOnVillage();
    const res = moveToHomeHandlerEntry.handler!({
      state,
      actor: 0,
      target: 0,
      commandNo: 10703,
      rng: { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! },
      now: () => 0,
    });
    expect(res.outcome).toBe("ok");
    expect(res.state.dateSession?.partner).toBe(1);
    expect(res.state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(ODEKAKE_MAP_ID_VILLAGE);
    expect(res.state.flagStore[FLAG_ID.デート相手]).toBe(1);
    expect(getTflag(res.state, TFLAG_ID.约会道中)).toBe(0);
    expect(res.state.master.location).toBe("神社:自室");
  });

  it("does NOT end the date when homeLocation is a date-map room", () => {
    const state = datingStateOnVillage();
    // Player lives in 人間の里 — going "home" stays on the date map.
    state.homeLocation = "人間之里:長屋前";
    const res = moveToHomeHandlerEntry.handler!({
      state,
      actor: 0,
      target: 0,
      commandNo: 10703,
      rng: { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! },
      now: () => 0,
    });
    expect(res.outcome).toBe("ok");
    // Date state preserved — homeLocation is on mapId=2.
    expect(res.state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(ODEKAKE_MAP_ID_VILLAGE);
    expect(res.state.flagStore[FLAG_ID.デート相手]).toBe(1);
  });
});

describe("O4 — omaneki-699 preserves an active date", () => {
  it("keeps date state when omanekiLeave returns master to 神社:自室", () => {
    const state = datingStateOnVillage();
    // Enter the OMANEKI guest room first (master + chara 1 → 待客室).
    omanekiEnter(state, 1);
    expect(state.master.location).toBe(OMANEKI_PLACE);
    const res = omaneki699HandlerEntry.handler({
      state,
      actor: 0,
      target: 1,
      commandNo: 699,
      rng: { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! },
      now: () => 0,
    });
    expect(res.outcome).toBe("ok");
    expect(res.state.dateSession?.partner).toBe(1);
    expect(res.state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(ODEKAKE_MAP_ID_VILLAGE);
    expect(res.state.flagStore[FLAG_ID.デート相手]).toBe(1);
    expect(getTflag(res.state, TFLAG_ID.约会道中)).toBe(0);
    expect(res.state.master.location).toBe("神社:自室");
    const text = (res.events[0] as { text: string }).text;
    expect(text).not.toContain("约会结束了");
  });

  it("keeps the date alive when omanekiLeave returns to a date-map home", () => {
    const state = datingStateOnVillage();
    state.homeLocation = "人間之里:長屋前";
    omanekiEnter(state, 1);
    const res = omaneki699HandlerEntry.handler({
      state,
      actor: 0,
      target: 1,
      commandNo: 699,
      rng: { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! },
      now: () => 0,
    });
    expect(res.outcome).toBe("ok");
    // homeLocation is on mapId=2 → date continues.
    expect(res.state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(ODEKAKE_MAP_ID_VILLAGE);
    expect(res.state.flagStore[FLAG_ID.デート相手]).toBe(1);
  });
});

describe("O4 — full date lifecycle (start → roam → explicit end)", () => {
  it("map 0 movement preserves the date and explicit end clears all mirrors", () => {
    const state = buildSeededGameState();
    state.homeLocation = "神社:自室";
    state.master.homeLocation = "神社:自室";
    state.master.location = "神社:居間";
    state.charas[1] = {
      charaNum: 1,
      callName: "霊夢",
      location: "神社:居間",
      homeLocation: "神社:客間",
      state: emptyCharaSlotState(),
    };
    startDate(state, { partner: 1, source: "player-405", mapId: ODEKAKE_MAP_ID_VILLAGE });
    expect(state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(ODEKAKE_MAP_ID_VILLAGE);
    expect(state.flagStore[FLAG_ID.デート相手]).toBe(1);
    const res = moveToShrineHandlerEntry.handler!({
      state,
      actor: 0,
      target: 0,
      commandNo: 10701,
      rng: { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! },
      now: () => 0,
    });
    expect(res.state.dateSession?.partner).toBe(1);
    endDate(res.state, { returnHome: true });
    expect(res.state.master.state.CFLAG[CFLAG_ID.约会中]).toBe(0);
    expect(res.state.flagStore[FLAG_ID.デート相手]).toBe(0);
    expect(res.state.charas[1]!.state.CFLAG[CFLAG_ID.约会中]).toBe(0);
  });
});
