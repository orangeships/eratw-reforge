/**
 * `@MAP_CAN_MOVE_0` room-entry gate (`MAP_COMM_00.ERB:114-167`) — pins the
 * faithful permission logic per arm. The bug this fixes: non-inchling NPCs
 * (霊夢) roamed into 針妙丸's 小人の虫籠. Every constant traces to the ERB.
 */
import { describe, it, expect } from "vitest";
import { mapCanMove0, canEnterRoom } from "../../../runtime/world/map-can-move.js";
import { ABL_ID, CFLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import {
  emptyCharaSlotState,
  type CharaSlot,
  type GameState,
} from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function slot(charaNum: number, location: string, mutate?: (s: CharaSlot) => void): CharaSlot {
  const sl: CharaSlot = {
    charaNum,
    callName: `#${charaNum}`,
    location,
    homeLocation: location,
    state: emptyCharaSlotState(),
  };
  mutate?.(sl);
  return sl;
}

function stateWith(master: CharaSlot, charas: CharaSlot[] = []): GameState {
  return {
    time: { tickValue: 600, dayIndex: 0, hourOfDay: 10, date: 1, season: 1 },
    master,
    charas: Object.fromEntries(charas.map((c) => [c.charaNum, c])),
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("@MAP_CAN_MOVE_0 — 小人の虫籠 (P54)", () => {
  it("blocks 霊夢 (体型 0, not 小人) — the reported impossible event", () => {
    const reimu = slot(1, "神社:居間"); // 体型 unset → 0 > -5
    const s = stateWith(slot(0, "神社:居間"), [reimu]);
    expect(mapCanMove0(s, "神社:小人的虫籠", reimu)).toEqual({ can: false, reason: 2 });
  });

  it("allows 針妙丸 (体型 -5 = 小人)", () => {
    const shinmyou = slot(71, "神社:居間", (sl) => {
      sl.state.TALENT[TALENT_ID.体型] = -5;
    });
    const s = stateWith(slot(0, "神社:居間"), [shinmyou]);
    expect(mapCanMove0(s, "神社:小人的虫籠", shinmyou)).toEqual({ can: true, reason: 0 });
  });

  it("blocks a 幼児体型 char (体型 -2 > -5, not 小人)", () => {
    const fairy = slot(5, "神社:居間", (sl) => {
      sl.state.TALENT[TALENT_ID.体型] = -2; // 桑尼 is 幼児体型, not 小人
    });
    const s = stateWith(slot(0, "神社:居間"), [fairy]);
    expect(canEnterRoom(s, "神社:小人的虫籠", fairy)).toBe(false);
  });
});

describe("@MAP_CAN_MOVE_0 — 三妖精之家 (P27-P35)", () => {
  it("allows a 妖精 (桑尼, TALENT:妖精=1) to enter", () => {
    const sunny = slot(5, "神社:鎮守之森", (sl) => {
      sl.state.TALENT[TALENT_ID.妖精] = 1;
    });
    const s = stateWith(slot(0, "神社:鎮守之森"), [sunny]);
    expect(canEnterRoom(s, "神社:三妖精之家・大廳", sunny)).toBe(true);
  });

  it("blocks 霊夢 NPC (not 妖精, not inside, not master)", () => {
    const reimu = slot(1, "神社:鎮守之森");
    const s = stateWith(slot(0, "神社:鎮守之森"), [reimu]);
    expect(mapCanMove0(s, "神社:三妖精之家・大廳", reimu)).toEqual({ can: false, reason: 1 });
  });

  it("allows master with 教養≥1", () => {
    const master = slot(0, "神社:鎮守之森", (sl) => {
      sl.state.ABL[ABL_ID.教養] = 1;
    });
    const s = stateWith(master);
    expect(canEnterRoom(s, "神社:三妖精之家・大廳", master)).toBe(true);
  });

  it("allows master when a three-fairy has 恋慕 (even with 教養 0)", () => {
    const master = slot(0, "神社:鎮守之森"); // 教養 0
    const sunny = slot(5, "神社:三妖精之家・大廳", (sl) => {
      sl.state.TALENT[TALENT_ID.恋慕] = 1; // master 恋慕 toward 桑尼
    });
    const s = stateWith(master, [sunny]);
    expect(canEnterRoom(s, "神社:三妖精之家・大廳", master)).toBe(true);
  });

  it("blocks master with 教養 0 and no fairy 恋慕", () => {
    const master = slot(0, "神社:鎮守之森");
    const s = stateWith(master);
    expect(mapCanMove0(s, "神社:三妖精之家・大廳", master)).toEqual({ can: false, reason: 1 });
  });

  it("allows moving WITHIN the 三妖精 rooms (中からは動ける)", () => {
    const reimu = slot(1, "神社:三妖精之家・大廳"); // inside, not 妖精, not master
    const s = stateWith(slot(0, "神社:鎮守之森"), [reimu]);
    expect(canEnterRoom(s, "神社:三妖精之家・二階廊下", reimu)).toBe(true);
  });
});

describe("@MAP_CAN_MOVE_0 — 夢幻遺跡 (P37-P51)", () => {
  it("blocks non-master with 教養≤2", () => {
    const reimu = slot(1, "神社:夢幻遺跡前", (sl) => {
      sl.state.ABL[ABL_ID.教養] = 2;
    });
    const s = stateWith(slot(0, "神社:夢幻遺跡前"), [reimu]);
    expect(canEnterRoom(s, "神社:夢幻遺跡・一階通路", reimu)).toBe(false);
  });

  it("allows non-master with 教養≥3", () => {
    const reimu = slot(1, "神社:夢幻遺跡前", (sl) => {
      sl.state.ABL[ABL_ID.教養] = 3;
    });
    const s = stateWith(slot(0, "神社:夢幻遺跡前"), [reimu]);
    expect(canEnterRoom(s, "神社:夢幻遺跡・一階通路", reimu)).toBe(true);
  });

  it("master is exempt (教養 0 still enters)", () => {
    const master = slot(0, "神社:夢幻遺跡前");
    const s = stateWith(master);
    expect(canEnterRoom(s, "神社:夢幻遺跡・一階通路", master)).toBe(true);
  });

  it("allows moving WITHIN 夢幻遺跡 (中からは動ける)", () => {
    const reimu = slot(1, "神社:夢幻遺跡・一階通路", (sl) => {
      sl.state.ABL[ABL_ID.教養] = 0;
    });
    const s = stateWith(slot(0, "神社:夢幻遺跡前"), [reimu]);
    expect(canEnterRoom(s, "神社:夢幻遺跡・洗面所", reimu)).toBe(true);
  });
});

describe("@MAP_CAN_MOVE_0 — non-gated rooms", () => {
  it("居間 / 境内 / 走廊 are unrestricted (RETURNF 1)", () => {
    const reimu = slot(1, "神社:居間");
    const s = stateWith(slot(0, "神社:居間"), [reimu]);
    for (const dest of ["神社:走廊", "神社:境内", "神社:庭"]) {
      expect(canEnterRoom(s, dest, reimu), dest).toBe(true);
    }
  });

  it("unmapped location → no gate (allowed)", () => {
    const reimu = slot(1, "人間之里:中央広場");
    const s = stateWith(slot(0, "人間之里:中央広場"), [reimu]);
    expect(canEnterRoom(s, "人間之里:中央広場", reimu)).toBe(true);
  });
});

describe("@MAP_CAN_MOVE_2 — 人間之里 private rooms", () => {
  it("blocks master entering 小鈴私室 without relationship permission", () => {
    const master = slot(0, "人間之里:鈴奈庵");
    const s = stateWith(master, [slot(70, "人間之里:小鈴私室")]);
    expect(canEnterRoom(s, "人間之里:小鈴私室", master)).toBe(false);
  });

  it("allows master into 小鈴私室 when 小鈴 has 恋慕", () => {
    const master = slot(0, "人間之里:鈴奈庵");
    const kosuzu = slot(70, "人間之里:小鈴私室", (sl) => {
      sl.state.TALENT[TALENT_ID.恋慕] = 1;
    });
    const s = stateWith(master, [kosuzu]);
    expect(canEnterRoom(s, "人間之里:小鈴私室", master)).toBe(true);
  });
});

describe("@MAP_CAN_MOVE_3 — 霧之湖・湖底", () => {
  it("blocks non-water-dwelling master without 避水の玉", () => {
    const master = slot(0, "霧之湖:霧之湖");
    const s = stateWith(master);
    expect(canEnterRoom(s, "霧之湖:霧之湖・湖底", master)).toBe(false);
  });

  it("allows 水棲 characters into the lake bottom", () => {
    const master = slot(0, "霧之湖:霧之湖", (sl) => {
      sl.state.TALENT[163] = 1;
    });
    const s = stateWith(master);
    expect(canEnterRoom(s, "霧之湖:霧之湖・湖底", master)).toBe(true);
  });
});

describe("@MAP_CAN_MOVE_4 — 永遠亭 inner court", () => {
  it("blocks master entering inner 永遠亭 without permission", () => {
    const master = slot(0, "永遠亭:待合室");
    const s = stateWith(master);
    expect(canEnterRoom(s, "永遠亭:廊下", master)).toBe(false);
  });

  it("allows master when an 永遠亭 resident has 恋慕", () => {
    const master = slot(0, "永遠亭:待合室");
    const reisen = slot(52, "永遠亭:鈴仙私室", (sl) => {
      sl.state.TALENT[TALENT_ID.恋慕] = 1;
    });
    const s = stateWith(master, [reisen]);
    expect(canEnterRoom(s, "永遠亭:廊下", master)).toBe(true);
  });

  it("allows movement within the inner 永遠亭 range", () => {
    const master = slot(0, "永遠亭:廊下");
    const s = stateWith(master);
    expect(canEnterRoom(s, "永遠亭:中廊下", master)).toBe(true);
  });
});
