import { describe, it, expect } from "vitest";
import {
  lockedRoomOwner,
  isRoomLocked,
  lockedRoomMessage,
} from "../../../runtime/world/room-lock.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";
import {
  emptyCharaSlotState,
  type GameState,
  type CharaSlot,
} from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function chara(
  charaNum: number,
  homeLocation: string,
  opts: { sleeping?: boolean; banned?: boolean; callName?: string } = {},
): CharaSlot {
  const slot: CharaSlot = {
    charaNum,
    location: homeLocation,
    homeLocation,
    callName: opts.callName,
    state: emptyCharaSlotState(),
  };
  if (opts.sleeping) slot.state.CFLAG[CFLAG_ID.睡眠] = 1;
  if (opts.banned) slot.state.CFLAG[CFLAG_ID.出禁] = 1;
  return slot;
}

function makeState(npcs: CharaSlot[], homeLocation = "神社:自室"): GameState {
  const charaMap: Record<number, CharaSlot> = {};
  for (const c of npcs) charaMap[c.charaNum] = c;
  return {
    time: { tickValue: 1320, dayIndex: 0, hourOfDay: 22, date: 1, season: 1 },
    master: { charaNum: 0, location: homeLocation, homeLocation, state: emptyCharaSlotState() },
    charas: charaMap,
    flagStore: {},
    money: 0,
    homeLocation,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("room-lock — lockedRoomOwner (SLEEP.ERB:200 + COMF400.ERB:586)", () => {
  it("locks a 私室 while its resident owner sleeps inside", () => {
    const reimu = chara(1, "神社:霊夢私室", { sleeping: true, callName: "灵梦" });
    const s = makeState([reimu]);
    const owner = lockedRoomOwner(s, "神社:霊夢私室");
    expect(owner?.charaNum).toBe(1);
    expect(isRoomLocked(s, "神社:霊夢私室")).toBe(true);
    expect(lockedRoomMessage(owner!)).toBe("好像灵梦正在睡觉的样子");
  });

  it("is unlocked when the owner is awake (day)", () => {
    const reimu = chara(1, "神社:霊夢私室", { sleeping: false });
    const s = makeState([reimu]);
    expect(lockedRoomOwner(s, "神社:霊夢私室")).toBeNull();
  });

  it("never locks a non-私室 (居間) even with a sleeper present", () => {
    // 神社:居間 has no PLACE_PRIVATE flag — a shared room is never locked.
    const reimu = chara(1, "神社:居間", { sleeping: true });
    const s = makeState([reimu]);
    expect(lockedRoomOwner(s, "神社:居間")).toBeNull();
  });

  it("never locks the master's own room (cohabitant carve-out)", () => {
    // A cohabitant sleeping in the master's own 私室 does not lock it.
    const cohab = chara(1, "神社:霊夢私室", { sleeping: true });
    const s = makeState([cohab], "神社:霊夢私室"); // master lives here too
    expect(lockedRoomOwner(s, "神社:霊夢私室")).toBeNull();
  });

  it("a 出禁 (banned) chara does not lock their room", () => {
    const banned = chara(1, "神社:霊夢私室", { sleeping: true, banned: true });
    const s = makeState([banned]);
    expect(lockedRoomOwner(s, "神社:霊夢私室")).toBeNull();
  });

  it("returns null for an empty / unmapped destination", () => {
    const s = makeState([]);
    expect(lockedRoomOwner(s, "")).toBeNull();
    expect(lockedRoomOwner(s, "神社:霊夢私室")).toBeNull(); // no owner
  });
});
