/**
 * `privateRoomOwner` — PRIVATEROOM reverse lookup: which chara owns the given
 * room? Upstream writes `PRIVATEROOM:(初期位置 % 100) = chara` (MAP_MANAGE.ERB);
 * the 697/698 ceremony + `_ROOM_DESCRIPTION` kojo need the reverse direction.
 *
 * Pins: string homeLocation match, numeric CFLAG:自宅位置 match (via the room
 * bridge), no-owner → null, master never an owner. Uses real mapped room ids
 * (神社:霊夢私室=15, 神社:小的倉庫=17, 神社:庫房=6).
 */
import { describe, it, expect } from "vitest";
import { privateRoomOwner } from "../../../runtime/world/private-room.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";
import { emptyCharaSlotState, type CharaSlot, type GameState } from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function makeState(npcs: CharaSlot[]): GameState {
  const charaMap: Record<number, CharaSlot> = {};
  for (const c of npcs) charaMap[c.charaNum] = c;
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 12 },
    master: { charaNum: 0, location: "神社:居間", homeLocation: "神社:居間", state: emptyCharaSlotState() },
    charas: charaMap,
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

/** homeLocation string + optional numeric 自宅位置 (room id). */
function makeChara(charaNum: number, homeLocation?: string, homeId?: number): CharaSlot {
  const state = emptyCharaSlotState();
  if (homeId !== undefined) state.CFLAG[CFLAG_ID.自宅位置] = homeId;
  const slot: CharaSlot = { charaNum, location: homeLocation ?? "", state };
  if (homeLocation) slot.homeLocation = homeLocation;
  return slot;
}

describe("privateRoomOwner", () => {
  it("returns the chara whose string homeLocation matches the room", () => {
    const s = makeState([makeChara(1, "神社:霊夢私室"), makeChara(9, "神社:小的倉庫")]);
    expect(privateRoomOwner(s, "神社:霊夢私室")).toBe(1);
    expect(privateRoomOwner(s, "神社:小的倉庫")).toBe(9);
  });

  it("matches by resolved room id when only the numeric CFLAG:自宅位置 is set", () => {
    // CFLAG:自宅位置 = 15 → 神社:霊夢私室 via the room bridge. No string home.
    const s = makeState([makeChara(2, undefined, 15)]);
    expect(privateRoomOwner(s, "神社:霊夢私室")).toBe(2);
  });

  it("matches a string home against a sibling numeric-id query of the same room", () => {
    const s = makeState([makeChara(1, "神社:庫房")]);
    // 神社:庫房 = room 6; a caller resolving the location also lands on 6.
    expect(privateRoomOwner(s, "神社:庫房")).toBe(1);
  });

  it("returns null for a room nobody owns (public room)", () => {
    const s = makeState([makeChara(1, "神社:霊夢私室")]);
    expect(privateRoomOwner(s, "神社:境内")).toBeNull();
  });

  it("returns null when no chara has a home at all", () => {
    const s = makeState([makeChara(7)]);
    expect(privateRoomOwner(s, "神社:霊夢私室")).toBeNull();
  });

  it("never treats the master as a room owner", () => {
    const s = makeState([makeChara(1, "神社:霊夢私室")]);
    expect(privateRoomOwner(s, "神社:居間")).toBeNull();
  });

  it("uses the invited target as the temporary guest-room owner", () => {
    const s = makeState([makeChara(1, "神社:霊夢私室")]);
    s.master.location = "神社:待客室";
    s.master.state.CFLAG[CFLAG_ID.招待] = 1;
    expect(privateRoomOwner(s, "神社:待客室")).toBe(1);
  });

  it("first owner wins when two charas share one home room (single-owner model)", () => {
    const s = makeState([makeChara(1, "神社:霊夢私室"), makeChara(3, "神社:霊夢私室")]);
    expect(privateRoomOwner(s, "神社:霊夢私室")).toBe(1);
  });
});
