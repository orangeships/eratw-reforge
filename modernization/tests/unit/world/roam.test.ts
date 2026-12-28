/**
 * In-base roaming engine (@角色移動処理 / @角色移動率) — pins the adjacency
 * graph, the per-chara move-tendency table, the move-rate formula, and the
 * deterministic roam step. Every constant traces to the ERB (see the module
 * headers); these tests assert the faithful behavior, not fabricated numbers.
 */
import { describe, it, expect } from "vitest";
import { shrineNeighbors, SHRINE_ADJACENCY } from "../../../runtime/world/work/shrine-graph.js";
import { moveTendency } from "../../../runtime/world/work/chara-move-data.js";
import { moveRate, roamStep } from "../../../runtime/world/work/roam.js";
import { CFLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import {
  emptyCharaSlotState,
  type CharaSlot,
  type GameState,
} from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function slotAt(charaNum: number, location: string): CharaSlot {
  return { charaNum, callName: `#${charaNum}`, location, homeLocation: location, state: emptyCharaSlotState() };
}

function game(slot: CharaSlot, tickValue: number, masterLoc = "神社:居間"): GameState {
  return {
    time: { tickValue, dayIndex: 0, hourOfDay: Math.floor(tickValue / 60), date: 1, season: 1 },
    master: { charaNum: 0, location: masterLoc, state: emptyCharaSlotState() },
    charas: { [slot.charaNum]: slot },
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("shrine adjacency graph (@CAN_MOVE_0)", () => {
  it("境内 connects to its 8 walkable neighbors (type 1+3)", () => {
    expect(shrineNeighbors("神社:境内")).toEqual([
      "神社:庫房", "神社:破舊小屋", "神社:阿吽の棲家", "神社:庭",
      "神社:鳥居", "神社:賽銭箱", "神社:手水舎", "神社:守矢神社分社",
    ]);
  });

  it("風呂 is a dead-end back to 脱衣所 only", () => {
    expect(shrineNeighbors("神社:風呂")).toEqual(["神社:脱衣所"]);
  });

  it("every edge target is itself a known room (no dangling edges)", () => {
    const rooms = new Set(Object.keys(SHRINE_ADJACENCY));
    for (const [, neighbors] of Object.entries(SHRINE_ADJACENCY)) {
      for (const n of neighbors) {
        expect(rooms.has(n), `${n} must be a graph node`).toBe(true);
      }
    }
  });

  it("unknown room → no neighbors (no fabricated edges)", () => {
    expect(shrineNeighbors("人間之里:中央広場")).toEqual([]);
  });
});

describe("per-chara move tendency (CHARAMOVE_DATA case 4)", () => {
  it("霊夢(1): 境内/走廊 +5, 阿吽の棲家 -100, unlisted 0", () => {
    expect(moveTendency(1, "神社:境内")).toBe(5);
    expect(moveTendency(1, "神社:走廊")).toBe(5);
    expect(moveTendency(1, "神社:阿吽の棲家")).toBe(-100);
    expect(moveTendency(1, "神社:厨房")).toBe(0);
  });

  it("留琴(2): 厨房/居間/走廊 +5, 霊夢私室 -5", () => {
    expect(moveTendency(2, "神社:厨房")).toBe(5);
    expect(moveTendency(2, "神社:霊夢私室")).toBe(-5);
  });

  it("chara with no move data → 0 everywhere", () => {
    expect(moveTendency(999, "神社:境内")).toBe(0);
  });
});

describe("move rate (@角色移動率)", () => {
  it("base 15 + tendency + indoor→outdoor nudge, minus linger, floored at 0", () => {
    const slot = slotAt(1, "神社:居間"); // 霊夢, 居間 = indoor
    const s = game(slot, 600);
    // dest 境内 (outdoor): base 15 + tendency 5 + indoor→outdoor 15 = 35
    expect(moveRate(s, slot, "神社:境内", 0)).toBe(35);
    // -100 tendency room floors to 0
    expect(moveRate(s, slot, "神社:阿吽の棲家", 0)).toBe(0);
    // linger subtracts
    expect(moveRate(s, slot, "神社:境内", 8)).toBe(27);
  });

  it("掃除係 shrine resident gets +YOGORE/300 during cleaning hours (720-1080)", () => {
    const slot = slotAt(1, "神社:居間");
    slot.state.TALENT[TALENT_ID.掃除係] = 1;
    slot.state.CFLAG[CFLAG_ID.神社在住] = 1;
    const s = game(slot, 800); // 13:20, inside 720-1080
    s.yogore = { "神社:参道": 900 };
    // 参道 not a neighbor / tendency 0: base 15 + dirt 900/300=3 + indoor→outdoor 15 = 33
    expect(moveRate(s, slot, "神社:参道", 0)).toBe(33);
  });

  it("indoor→outdoor adds the +15 anti-hikikomori nudge", () => {
    const slot = slotAt(1, "神社:居間"); // 居間 is indoor
    const s = game(slot, 600);
    // 庭 (outdoor garden), tendency 0 for 霊夢: 15 + 15 = 30
    expect(moveRate(s, slot, "神社:庭", 0)).toBe(30);
  });
});

describe("roam step (@角色移動処理 common path)", () => {
  it("only roams within the shrine (off-shrine → null)", () => {
    const slot = slotAt(1, "人間之里:慧音宅");
    const s = game(slot, 600);
    expect(roamStep(s, slot, 30)).toBeNull();
  });

  it("no movement when no time elapsed", () => {
    const slot = slotAt(1, "神社:居間");
    const s = game(slot, 600);
    expect(roamStep(s, slot, 0)).toBeNull();
  });

  it("a roamed destination is always a walkable neighbor (or null = stayed)", () => {
    const slot = slotAt(1, "神社:境内");
    const s = game(slot, 600);
    const dest = roamStep(s, slot, 30);
    if (dest !== null) {
      expect(shrineNeighbors("神社:境内")).toContain(dest);
    }
  });

  it("is deterministic for the same (chara, tick)", () => {
    const a = slotAt(1, "神社:境内");
    const b = slotAt(1, "神社:境内");
    expect(roamStep(game(a, 600), a, 30)).toBe(roamStep(game(b, 600), b, 30));
  });

  it("never roams into a -100 tendency room", () => {
    // 霊夢 from 走廊: 阿吽の棲家 is NOT a 走廊 neighbor anyway, but verify the
    // rate gate by checking 境内→阿吽 is rate 0 (already covered) and that a
    // long sweep of ticks never lands 霊夢 in 阿吽の棲家 from 境内.
    for (let t = 0; t < 200; t++) {
      const slot = slotAt(1, "神社:境内");
      const dest = roamStep(game(slot, t), slot, 30);
      expect(dest).not.toBe("神社:阿吽の棲家");
    }
  });

  it("never roams a non-inchling into 小人の虫籠 (@MAP_CAN_MOVE_0 gate)", () => {
    // 虫籠 is a walkable neighbor of 居間 (CAN_MOVE & 1), but @MAP_CAN_MOVE_0
    // bars non-小人 chars. 霊夢 (体型 0) must never land there — the reported
    // impossible event. Sweep many ticks; 虫籠 stays unreachable.
    for (let t = 0; t < 300; t++) {
      const sl = slotAt(1, "神社:居間");
      const dest = roamStep(game(sl, t), sl, 30);
      expect(dest).not.toBe("神社:小人的虫籠");
    }
  });

  it("never roams a non-妖精 non-master into 三妖精之家 (@MAP_CAN_MOVE_0 gate)", () => {
    // 霊夢 from 鎮守之森: 三妖精大廳 is a neighbor, but barred to non-妖精
    // non-master chars. Sweep; never lands in any 三妖精 room.
    const fairyRooms = [
      "神社:三妖精之家・大廳", "神社:三妖精之家・廚房", "神社:三妖精之家・風呂",
      "神社:三妖精之家・二階廊下", "神社:三妖精之家・地下室",
    ];
    for (let t = 0; t < 300; t++) {
      const sl = slotAt(1, "神社:鎮守之森");
      const dest = roamStep(game(sl, t), sl, 30);
      expect(fairyRooms).not.toContain(dest);
    }
  });
});
