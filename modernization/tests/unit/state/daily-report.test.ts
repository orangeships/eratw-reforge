import { describe, it, expect } from "vitest";
import { buildDailySettlementReport } from "../../../runtime/state/daily-report.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import type { CharaSlot, CharaSlotState } from "../../../runtime/state/game-state.js";
import { ABL_ID, EXP_ID } from "../../../runtime/state/settlement.js";

function slot(charaNum: number, name: string, state: CharaSlotState): CharaSlot {
  return { charaNum, callName: name, location: "神社:居間", homeLocation: "神社:居間", state };
}

describe("buildDailySettlementReport", () => {
  it("reports 好感度/信頼度/能力/経験 deltas per NPC", () => {
    const before = emptyCharaSlotState();
    before.CFLAG[2] = 1000; // 好感度
    before.CFLAG[4] = 200; // 信頼度
    before.ABL[ABL_ID.親密] = 2;

    const after = emptyCharaSlotState();
    after.CFLAG[2] = 1120; // +120 好感度
    after.CFLAG[4] = 200; // unchanged → omitted
    after.ABL[ABL_ID.親密] = 3; // Lv 2→3
    after.EXP[EXP_ID.会話経験] = 3; // +3 会話経験

    const report = buildDailySettlementReport(
      { 1: before },
      { 1: slot(1, "霊夢", after) },
    );

    expect(report).toHaveLength(1);
    expect(report[0]!.name).toBe("霊夢");
    expect(report[0]!.changes).toContain("好感度 +120");
    expect(report[0]!.changes).toContain("親密 Lv 2→3");
    expect(report[0]!.changes).toContain("会話経験 +3");
    // 信頼度 unchanged → not listed.
    expect(report[0]!.changes.some((c) => c.startsWith("信頼度"))).toBe(false);
  });

  it("omits NPCs with no change", () => {
    const same = emptyCharaSlotState();
    same.CFLAG[2] = 500;
    const report = buildDailySettlementReport(
      { 1: structuredClone(same) },
      { 1: slot(1, "霊夢", structuredClone(same)) },
    );
    expect(report).toHaveLength(0);
  });

  it("skips NPCs absent from the day-start snapshot (no meaningful delta)", () => {
    const after = emptyCharaSlotState();
    after.CFLAG[2] = 9999;
    const report = buildDailySettlementReport(
      {}, // empty snapshot
      { 7: slot(7, "魔理沙", after) },
    );
    expect(report).toHaveLength(0);
  });

  it("shows negative 好感度 deltas with a minus sign", () => {
    const before = emptyCharaSlotState();
    before.CFLAG[2] = 500;
    const after = emptyCharaSlotState();
    after.CFLAG[2] = 380; // -120
    const report = buildDailySettlementReport(
      { 1: before },
      { 1: slot(1, "霊夢", after) },
    );
    expect(report[0]!.changes).toContain("好感度 -120");
  });
});
