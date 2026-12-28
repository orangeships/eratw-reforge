/**
 * room-id-to-location — CFLAG:現在位置 numeric id → modern location string.
 *
 * Pins the replay-seed location fix (the 431 泡澡 false-positive): shrine public
 * rooms resolve from SHRINE_ROOM_PROPS pNum, character homes from
 * CONFIGURED_ROOM_LOCATIONS, unmapped ids → null (caller keeps "").
 */
import { describe, it, expect } from "vitest";
import { roomIdToLocation } from "./room-id-to-location.js";
import { parseTrace, goldenToGameState } from "./trace.js";

describe("roomIdToLocation", () => {
  it("resolves shrine public rooms from pNum (Str.csv ids)", () => {
    expect(roomIdToLocation(1)).toBe("神社:鳥居"); // P1
    expect(roomIdToLocation(2)).toBe("神社:境内"); // P2
    expect(roomIdToLocation(8)).toBe("神社:厨房"); // P8
    expect(roomIdToLocation(13)).toBe("神社:風呂"); // P13 — the 431 bath gate
    expect(roomIdToLocation(22)).toBe("神社:参道"); // P22
  });

  it("resolves character home rooms from the configured table", () => {
    expect(roomIdToLocation(210)).toBe("人間之里:弁弁的房間");
  });

  it("resolves the newly-unlocked shrine rooms (Parity QA map slice)", () => {
    // 22 HAKUREI rooms wired in commit e2b76ba — these used to be null.
    expect(roomIdToLocation(24)).toBe("神社:温泉"); // P24 — the 431 bath path
    expect(roomIdToLocation(53)).toBe("神社:倉庫"); // P53
    expect(roomIdToLocation(46)).toBe("神社:夢幻遺跡・二階通路"); // P46
  });

  it("resolves P220 from the village map (Str.csv entry 8220)", () => {
    expect(roomIdToLocation(220)).toBe("人間之里:瞭望樓");
  });

  it("returns null for unmapped ids", () => {
    expect(roomIdToLocation(99999)).toBeNull();
    expect(roomIdToLocation(0)).toBeNull();
    expect(roomIdToLocation(-1)).toBeNull();
  });
});

describe("goldenToGameState location injection", () => {
  it("seeds master.location from CFLAG:現在位置 instead of \"\"", () => {
    // baseline with master at room id 13 (風呂).
    const text =
      "TRACE_START#" +
      "CMD|0|-1|0#META|label=t#TIME|480#DAY|0#MONEY|0#" +
      "C|0#CFLAG|300|13#" +
      "TRACE_END#";
    const seed = goldenToGameState(parseTrace(text)[0]!.state);
    expect(seed.master.location).toBe("神社:風呂");
  });

  it("falls back to \"\" when CFLAG:現在位置 is unmapped", () => {
    const text =
      "TRACE_START#" +
      "CMD|0|-1|0#META|label=t#TIME|480#DAY|0#MONEY|0#" +
      "C|0#CFLAG|300|99999#" + // Outside the room catalog
      "TRACE_END#";
    const seed = goldenToGameState(parseTrace(text)[0]!.state);
    expect(seed.master.location).toBe("");
  });

  it("injects NPC locations too", () => {
    const text =
      "TRACE_START#" +
      "CMD|0|-1|0#META|label=t#TIME|480#DAY|0#MONEY|0#" +
      "C|0#CFLAG|300|2#" +
      "C|1#CFLAG|300|8#" + // chara 1 in 厨房
      "TRACE_END#";
    const seed = goldenToGameState(parseTrace(text)[0]!.state);
    expect(seed.master.location).toBe("神社:境内");
    expect(seed.charas[1]!.location).toBe("神社:厨房");
  });
});
