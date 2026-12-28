/**
 * room-id-location — the single-source-of-truth bridge between `slot.location`
 * (string) and `CFLAG[300]現在位置` (numeric room id).
 *
 * THE BUG IT GUARDS (2026-06-23 two-track fix): the scheduler / move handlers
 * used to write only the location STRING, leaving CFLAG[300] stale → UI (reads
 * string) and gates/oracle (read CFLAG[300]) disagreed. `setSlotLocation` is
 * now the only sanctioned mover; these tests pin the invariant.
 */
import { describe, it, expect } from "vitest";
import {
  roomIdToLocation,
  locationToRoomId,
  setSlotLocation,
} from "../../../runtime/world/room-id-location.js";
import { emptyCharaSlotState, type CharaSlot } from "../../../runtime/state/game-state.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";
import { ROOM_CATALOG } from "../../../runtime/world/room-catalog.js";

function freshSlot(charaNum = 0): CharaSlot {
  return { charaNum, location: "", state: emptyCharaSlotState() };
}

describe("locationToRoomId (the inverse direction)", () => {
  it("resolves shrine public rooms back to their pNum (Str.csv id)", () => {
    expect(locationToRoomId("神社:鳥居")).toBe(1); // P1
    expect(locationToRoomId("神社:境内")).toBe(2); // P2
    expect(locationToRoomId("神社:厨房")).toBe(8); // P8
    expect(locationToRoomId("神社:風呂")).toBe(13); // P13 — the 431 bath gate
    expect(locationToRoomId("神社:参道")).toBe(22); // P22
  });

  it("resolves configured home rooms back to their id", () => {
    expect(locationToRoomId("人間之里:弁弁的房間")).toBe(210);
    expect(locationToRoomId("神社:霊夢私室")).toBe(15);
  });

  it("resolves public work rooms back to their P id", () => {
    expect(locationToRoomId("人間之里:中央広場")).toBe(202);
    expect(locationToRoomId("人間之里:寺子屋")).toBe(222);
    expect(locationToRoomId("紅魔館:大廳")).toBe(309);
    expect(locationToRoomId("命蓮寺:境内")).toBe(102);
    expect(locationToRoomId("永遠亭:配药室")).toBe(405);
  });

  it("uses cataloged map rooms and still does not invent an empty id", () => {
    expect(locationToRoomId("人間之里")).toBe(201); // SATO root room is catalogued
    expect(locationToRoomId("人間之里:瞭望樓")).toBe(220); // catalogued map room
    expect(locationToRoomId("")).toBeNull();
  });
});

describe("round-trip — forward and reverse agree (no drift)", () => {
  it("id → location → id is identity for every mapped shrine/home room", () => {
    for (const id of [1, 2, 8, 13, 22, 15, 210, 202, 222, 309, 102, 405]) {
      const loc = roomIdToLocation(id);
      expect(loc).not.toBeNull();
      expect(locationToRoomId(loc!)).toBe(id);
    }
  });

  it("round-trips every canonical catalog room", () => {
    for (const entry of ROOM_CATALOG) {
      expect(roomIdToLocation(entry.roomId), entry.pId).toBe(entry.location);
      expect(locationToRoomId(entry.location), entry.location).toBe(entry.roomId);
    }
  });

  it("lets the catalog win over a legacy configured spelling", () => {
    expect(roomIdToLocation(633)).toBe("八云邸:紫私室");
    expect(locationToRoomId("八云邸:紫私室")).toBe(633);
    expect(locationToRoomId("迷家:紫私室")).toBe(633);
  });
});

describe("setSlotLocation — the two-track bridge", () => {
  it("writes BOTH the location string and CFLAG[300] for a mapped room", () => {
    const slot = freshSlot();
    setSlotLocation(slot, "神社:風呂");
    expect(slot.location).toBe("神社:風呂");
    expect(slot.state.CFLAG[CFLAG_ID.現在位置]).toBe(13);
  });

  it("updates CFLAG[300] on every move (no stale id)", () => {
    const slot = freshSlot();
    setSlotLocation(slot, "神社:境内"); // 2
    setSlotLocation(slot, "神社:厨房"); // 8
    expect(slot.location).toBe("神社:厨房");
    expect(slot.state.CFLAG[CFLAG_ID.現在位置]).toBe(8);
  });

  it("updates CFLAG[300] for the newly cataloged SATO root room", () => {
    const slot = freshSlot();
    setSlotLocation(slot, "神社:境内"); // CFLAG[300] = 2
    setSlotLocation(slot, "人間之里"); // unmapped root hub
    expect(slot.location).toBe("人間之里");
    expect(slot.state.CFLAG[CFLAG_ID.現在位置]).toBe(201);
  });

  it("keeps location string and CFLAG[300] consistent (the invariant)", () => {
    const slot = freshSlot();
    for (const loc of ["神社:鳥居", "神社:本堂", "神社:霊夢私室", "神社:風呂"]) {
      setSlotLocation(slot, loc);
      // The cross-check that directly catches a regression of the two-track bug:
      expect(roomIdToLocation(slot.state.CFLAG[CFLAG_ID.現在位置]!)).toBe(slot.location);
    }
  });
});
