import { describe, expect, it } from "vitest";
import { settleDialogueChoice, choiceEffectLimits, choiceEffectRanges } from "../../../runtime/state/dialogue-choice.js";
import { BASE_ID, CFLAG_ID, FLAG_ID } from "../../../runtime/state/settlement.js";
import { issueRelationshipGrant } from "../../../runtime/ai-state/relationship.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function fixture() {
  const s = buildEmptyGameState();
  s.charas[1] = { ...structuredClone(s.master), charaNum: 1 };
  const slot = s.charas[1].state;
  slot.CFLAG[CFLAG_ID.好感度] = slot.CFLAG[CFLAG_ID.信頼度] = 10;
  for (const id of [BASE_ID.情緒, BASE_ID.憤怒, BASE_ID.理性, BASE_ID.気力]) {
    slot.BASE[id] = 50;
    slot.MAXBASE[id] = 100;
  }
  return { s, slot };
}

describe("branch-specific dialogue effects", () => {
  it.each([
    [0, 0], [0, 1], [0, 2],
    [1, 0], [1, 1], [1, 2],
  ] as const)("settles the proposal and reports only actual changes for %i/%i", (diagonal, index) => {
    const { s, slot } = fixture();
    expect(settleDialogueChoice(s, 1, diagonal, index, { 好感: 4, 信赖: -2, 愤怒: 13 }))
      .toBe("好感+4 · 信赖-2 · 愤怒+13");
    expect(slot.CFLAG[CFLAG_ID.好感度]).toBe(14);
    expect(slot.CFLAG[CFLAG_ID.信頼度]).toBe(8);
    expect(slot.BASE[BASE_ID.憤怒]).toBe(63);
    expect(issueRelationshipGrant(s, 1, "next")?.trustLimit).toBe(1);
    expect(choiceEffectLimits(s, 1).信赖).toBe(2);
    expect(settleDialogueChoice(s, 1, diagonal, index, { 信赖: 3, 情绪: 10 })).toBeNull();
    expect(slot.BASE[BASE_ID.情緒]).toBe(50);
  });

  it("reports actual gauge changes without affecting relationships, time or other characters", () => {
    const { s, slot } = fixture();
    const before = structuredClone(s);
    slot.BASE[BASE_ID.気力] = 9;
    expect(choiceEffectRanges(s, 1, choiceEffectLimits(s, 1))).toMatchObject({
      好感: [-5, 5], 信赖: [-3, 3], 愤怒: [-50, 50], 气力: [-8, 30],
    });
    expect(settleDialogueChoice(s, 1, 0, 0, { 情绪: 72, 理性: -31, 气力: -20 }))
      .toBe("情绪+50 · 理性-31 · 气力-8");
    expect(slot.BASE[BASE_ID.情緒]).toBe(100);
    expect(slot.BASE[BASE_ID.理性]).toBe(19);
    expect(slot.BASE[BASE_ID.気力]).toBe(1);
    expect(s.master).toEqual(before.master);
    expect(s.time).toEqual(before.time);
    expect(slot.CFLAG).toEqual(before.charas[1]!.state.CFLAG);
    expect(s.aiRelationshipLedger).toEqual(before.aiRelationshipLedger);
  });

  it("has no fallback reward for missing, forged, over-budget or stale proposals", () => {
    const { s, slot } = fixture();
    const before = structuredClone(s);
    for (const raw of [null, undefined, {}, [], { 好感: 4, money: 1 }, { 理性: 51 }, { 情绪: 2.1 },
      { 信赖: "1" }, { 好感: Infinity }, { constructor: 1 }, { 愤怒: 10, 理性: 3, 气力: 4, 好感: 1 }]) {
      expect(settleDialogueChoice(s, 1, 0, 1, raw)).toBeNull();
    }
    expect(settleDialogueChoice(s, 99, 0, 1, { 好感: 1 })).toBeNull();
    expect(settleDialogueChoice(s, 1, 0, 3, { 好感: 1 })).toBeNull();
    expect(s).toEqual(before);
    slot.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(choiceEffectLimits(s, 1)).toEqual({});
    slot.CFLAG[CFLAG_ID.睡眠] = 0;
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(settleDialogueChoice(s, 1, 1, 2, { 好感: 3 })).toBeNull();
    expect(slot.CFLAG[CFLAG_ID.好感度]).toBe(10);
  });
});
