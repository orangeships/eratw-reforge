import { describe, it, expect } from "vitest";
import {
  checkHehai,
  dirtColor,
  presenceOverlay,
  dirtOverlay,
  detectionOverlay,
  canSensePresence,
  canSenseDirt,
  nextDetectionMode,
  DETECTION_OFF,
  DETECTION_PRESENCE,
  DETECTION_DIRT,
} from "../../../runtime/world/detection.js";
import { CFLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { setYogore } from "../../../runtime/state/yogore.js";
import {
  emptyCharaSlotState,
  type GameState,
  type CharaSlot,
} from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

/** Build a chara at a location (optionally named); mutate `.state` after. */
function chara(charaNum: number, location: string, callName?: string): CharaSlot {
  return { charaNum, location, callName, state: emptyCharaSlotState() };
}

function makeState(masterLocation: string, charas: CharaSlot[]): GameState {
  const charaMap: Record<number, CharaSlot> = {};
  for (const c of charas) charaMap[c.charaNum] = c;
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: chara(0, masterLocation),
    charas: charaMap,
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

const C_GREEN = "#00ff00";
const C_H_PINK = "#ff69b4";
const C_D_ORANGE = "#ff6400";
const C_N_BLUE = "#0078b4";
const C_M_GREEN = "#00fa9a";
const C_P_GREEN = "#70c070";
const C_YELLOW = "#ffff00";
const C_V_PINK = "#ff00ff";
const C_RED = "#ff0000";

describe("checkHehai (@CHECK_HEHAI)", () => {
  it("行动==5 → 仕事中 (2)", () => {
    const s = chara(3, "神社");
    s.state.CFLAG[CFLAG_ID.行动] = 5;
    expect(checkHehai(s)).toBe(2);
  });
  it("睡眠 → 睡眠中 (3)", () => {
    const s = chara(3, "神社");
    s.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(checkHehai(s)).toBe(3);
  });
  it("neither → 何もしてない (1)", () => {
    expect(checkHehai(chara(3, "神社"))).toBe(1);
  });
  it("freeActions entry → 自由行動中 (4)", () => {
    const m = chara(0, "人間之里");
    const s = chara(3, "神社");
    const state = makeState(m.location, [s]);
    state.freeActions = { 3: { type: 7, remainingMinutes: 30 } };
    expect(checkHehai(s, state)).toBe(4);
  });
  it("行动 takes precedence over 睡眠", () => {
    const s = chara(3, "神社");
    s.state.CFLAG[CFLAG_ID.行动] = 5;
    s.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(checkHehai(s)).toBe(2);
  });
});

describe("dirtColor ladder (DRAW_MAP.ERB:182-197)", () => {
  it("matches the upstream thresholds", () => {
    expect(dirtColor(0)).toBe(C_GREEN);
    expect(dirtColor(99)).toBe(C_GREEN);
    expect(dirtColor(100)).toBe(C_M_GREEN);
    expect(dirtColor(499)).toBe(C_M_GREEN);
    expect(dirtColor(500)).toBe(C_P_GREEN);
    expect(dirtColor(999)).toBe(C_P_GREEN);
    expect(dirtColor(1000)).toBe(C_YELLOW);
    expect(dirtColor(1999)).toBe(C_YELLOW);
    expect(dirtColor(2000)).toBe(C_V_PINK);
    expect(dirtColor(3499)).toBe(C_V_PINK);
    expect(dirtColor(3500)).toBe(C_RED);
    expect(dirtColor(99999)).toBe(C_RED);
  });
});

describe("presenceOverlay (居場所察知)", () => {
  it("empty room → no color, 谁都不在", () => {
    const s = makeState("人間之里", []);
    expect(presenceOverlay(s, "神社:本堂")).toEqual({ color: "", title: "谁都不在" });
  });

  it("a lone idle NPC → hot pink + 什么都没在做", () => {
    const s = makeState("人間之里", [chara(3, "神社:本堂", "魅魔")]);
    expect(presenceOverlay(s, "神社:本堂")).toEqual({
      color: C_H_PINK,
      title: "魅魔 什么都没在做",
    });
  });

  it("a working NPC → dark orange + 工作中", () => {
    const w = chara(3, "神社:本堂", "魅魔");
    w.state.CFLAG[CFLAG_ID.行动] = 5;
    const s = makeState("人間之里", [w]);
    expect(presenceOverlay(s, "神社:本堂").color).toBe(C_D_ORANGE);
  });

  it("a sleeping NPC → navy + 睡眠中", () => {
    const z = chara(3, "神社:本堂", "魅魔");
    z.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const s = makeState("人間之里", [z]);
    const cell = presenceOverlay(s, "神社:本堂");
    expect(cell.color).toBe(C_N_BLUE);
    expect(cell.title).toBe("魅魔 睡眠中");
  });

  it("a free-action NPC → yellow + 自由行动中", () => {
    const f = chara(3, "神社:本堂", "魅魔");
    const s = makeState("人間之里", [f]);
    s.freeActions = { 3: { type: 2, remainingMinutes: 20 } };
    const cell = presenceOverlay(s, "神社:本堂");
    expect(cell.color).toBe(C_YELLOW);
    expect(cell.title).toBe("魅魔 自由行动中");
  });

  it("a busy NPC (KEHAI>1) wins the color over an idle roommate", () => {
    const idle = chara(3, "神社:本堂", "A");
    const working = chara(7, "神社:本堂", "B");
    working.state.CFLAG[CFLAG_ID.行动] = 5;
    const s = makeState("人間之里", [idle, working]);
    const cell = presenceOverlay(s, "神社:本堂");
    expect(cell.color).toBe(C_D_ORANGE);
    // title lists every present chara + activity
    expect(cell.title).toBe("A 什么都没在做\nB 工作中");
  });

  it("MASTER's own room is forced green (top priority)", () => {
    const working = chara(7, "神社:本堂", "B");
    working.state.CFLAG[CFLAG_ID.行动] = 5;
    const s = makeState("神社:本堂", [working]);
    expect(presenceOverlay(s, "神社:本堂").color).toBe(C_GREEN);
  });

  it("falls back to #<charaNum> when a chara has no callName", () => {
    const s = makeState("人間之里", [chara(42, "神社:本堂")]);
    expect(presenceOverlay(s, "神社:本堂").title).toBe("#42 什么都没在做");
  });
});

describe("dirtOverlay (汚部屋察知)", () => {
  it("a clean room → green + 清洁度:最高", () => {
    const s = makeState("人間之里", []);
    expect(dirtOverlay(s, "神社:本堂")).toEqual({ color: C_GREEN, title: "清洁度:最高" });
  });

  it("a dirty room → ladder color + cleanliness label", () => {
    const s = makeState("人間之里", []);
    setYogore(s, "神社:本堂", 1500);
    expect(dirtOverlay(s, "神社:本堂")).toEqual({ color: C_YELLOW, title: "清洁度:中" });
  });

  it("MASTER's room is forced green even when dirty", () => {
    const s = makeState("神社:本堂", []);
    setYogore(s, "神社:本堂", 4000);
    expect(dirtOverlay(s, "神社:本堂").color).toBe(C_GREEN);
  });
});

describe("detection availability", () => {
  it("keeps current-map presence always available while dirt reads its talent", () => {
    const s = makeState("神社", []);
    expect(canSensePresence(s)).toBe(true);
    expect(canSenseDirt(s)).toBe(false);
    expect(canSensePresence(s)).toBe(true);
    expect(canSenseDirt(s)).toBe(false);
    s.master.state.TALENT[TALENT_ID.汚部屋察知] = 1;
    expect(canSenseDirt(s)).toBe(true);
  });
});

describe("detectionOverlay", () => {
  it("returns presence for a fresh game while dirt stays gated", () => {
    const s = makeState("神社", [chara(3, "神社:本堂", "魅魔")]);
    expect(detectionOverlay(s, "神社:本堂", DETECTION_PRESENCE)?.color).toBe(C_H_PINK);
    expect(detectionOverlay(s, "神社:本堂", DETECTION_DIRT)).toBeNull();
  });

  it("returns the presence overlay in mode 1", () => {
    const s = makeState("神社", [chara(3, "神社:本堂", "魅魔")]);
    expect(detectionOverlay(s, "神社:本堂", DETECTION_PRESENCE)?.color).toBe(C_H_PINK);
    // wrong talent for dirt mode → null
    expect(detectionOverlay(s, "神社:本堂", DETECTION_DIRT)).toBeNull();
  });

  it("returns the dirt overlay when 汚部屋察知 + mode 2", () => {
    const s = makeState("神社", []);
    s.master.state.TALENT[TALENT_ID.汚部屋察知] = 1;
    setYogore(s, "神社:本堂", 600);
    expect(detectionOverlay(s, "神社:本堂", DETECTION_DIRT)?.color).toBe(C_P_GREEN);
  });

  it("OFF mode always returns null", () => {
    const s = makeState("神社", []);
    expect(detectionOverlay(s, "神社:本堂", DETECTION_OFF)).toBeNull();
  });
});

describe("nextDetectionMode", () => {
  it("cycles 0 → 1 → 2 → 0 (qol_MAP.ERB:268)", () => {
    expect(nextDetectionMode(DETECTION_OFF)).toBe(DETECTION_PRESENCE);
    expect(nextDetectionMode(DETECTION_PRESENCE)).toBe(DETECTION_DIRT);
    expect(nextDetectionMode(DETECTION_DIRT)).toBe(DETECTION_OFF);
  });
});
