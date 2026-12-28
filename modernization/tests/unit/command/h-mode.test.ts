import { describe, it, expect } from "vitest";
import { hModeBlockReason, requiresHMode, isHMode, enterHMode } from "../../../runtime/command/h-mode.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function makeState(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社", state: emptyCharaSlotState() },
    charas: { 1: { charaNum: 1, location: "神社", state: emptyCharaSlotState() } },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("h-mode — requiresHMode (command ranges)", () => {
  it("sex-act ranges are うふふ-only", () => {
    // foreplay 0-26
    expect(requiresHMode(0)).toBe(true);
    expect(requiresHMode(19)).toBe(true);
    expect(requiresHMode(26)).toBe(true);
    // toy 40-51
    expect(requiresHMode(40)).toBe(true);
    expect(requiresHMode(51)).toBe(true);
    // position 60-79 (正常位=60, 腰を動かす=317→not in this range)
    expect(requiresHMode(60)).toBe(true);
    expect(requiresHMode(79)).toBe(true);
    // service 80-96
    expect(requiresHMode(80)).toBe(true);
    for (const commandNo of [88, 90, 91, 92, 93, 94, 95]) {
      expect(requiresHMode(commandNo)).toBe(true);
    }
    // SM 100-150
    expect(requiresHMode(144)).toBe(true);
    expect(requiresHMode(314)).toBe(true);
    // special 180-192
    expect(requiresHMode(185)).toBe(true);
    // solo 700-751
    expect(requiresHMode(700)).toBe(true);
    // USERCOM.ERB:826 teasing toggle is exposed from the H branch.
    expect(requiresHMode(826)).toBe(true);
  });

  it("everyday / entry / touch ranges are NOT うふふ-only", () => {
    // everyday communication
    expect(requiresHMode(300)).toBe(false);
    expect(requiresHMode(309)).toBe(false);
    // セクハラ/affection touch (310-323) — everyday page, relationship-gated
    expect(requiresHMode(310)).toBe(false);
    expect(requiresHMode(311)).toBe(false);
    expect(requiresHMode(316)).toBe(false);
    expect(requiresHMode(323)).toBe(false);
    // H-mode ENTRY cluster (350-368) — how you ENTER うふふ, must be reachable
    expect(requiresHMode(350)).toBe(false);
    expect(requiresHMode(356)).toBe(false);
    expect(requiresHMode(368)).toBe(false);
    // daily / outing
    expect(requiresHMode(402)).toBe(false);
    expect(requiresHMode(614)).toBe(false);
  });
});

describe("h-mode — isHMode / enterHMode", () => {
  it("is false by default (no うふふ flag set)", () => {
    expect(isHMode(makeState(), 1)).toBe(false);
  });

  it("is false with no focused target", () => {
    const s = makeState();
    enterHMode(s, 1);
    expect(isHMode(s, 0)).toBe(false);
    expect(isHMode(s, -1)).toBe(false);
  });

  it("enterHMode sets うふふ on master + target → isHMode true", () => {
    const s = makeState();
    enterHMode(s, 1);
    expect(isHMode(s, 1)).toBe(true);
  });

  it("does not make an absent target an active H session", () => {
    const s = makeState();
    enterHMode(s, 99); // no slot 99
    expect(isHMode(s, 99)).toBe(false);
  });

  it("blocks direct movement and sleep intents while H is active", () => {
    const s = makeState();
    enterHMode(s, 1);
    expect(hModeBlockReason(s, 0, 400)).toBe("调教中不能移动或就寝。");
    expect(hModeBlockReason(s, 0, 402)).toBe("调教中不能移动或就寝。");
  });

  it("blocks COM314 outside H and allows it only for the active H target", () => {
    const s = makeState();
    expect(hModeBlockReason(s, 1, 314)).toBe("该指令只能在调教状态中使用。");

    enterHMode(s, 1);
    expect(hModeBlockReason(s, 1, 314)).toBeUndefined();
  });
});
