import { describe, expect, it } from "vitest";
import {
  detectDomainTransitions,
  mergeDomainTransitions,
} from "../../../runtime/state/domain-transition.js";
import {
  CFLAG_ID,
  MARK_ID,
  TALENT_ID,
} from "../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

describe("domain transitions", () => {
  it("detects named character and world changes without exposing raw field IDs", () => {
    const before = buildEmptyGameState();
    before.master.location = "神社:居間";
    before.charas[1] = {
      charaNum: 1,
      location: "神社:居間",
      state: emptyCharaSlotState(),
    };
    before.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;

    const after = structuredClone(before);
    after.master.location = "神社:本堂";
    after.charas[1]!.location = "神社:本堂";
    after.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    after.charas[1]!.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    after.charas[1]!.state.CFLAG[CFLAG_ID.认识] = 1;
    after.charas[1]!.state.MARK[MARK_ID.反発刻印] = 2;

    expect(detectDomainTransitions(before, after)).toEqual([
      {
        kind: "arrived",
        charaNum: 0,
        from: "神社:居間",
        to: "神社:本堂",
      },
      { kind: "rebellion-mark-acquired", charaNum: 1, level: 2 },
      { kind: "anger-entered", charaNum: 1 },
      { kind: "first-met", charaNum: 1 },
      {
        kind: "arrived",
        charaNum: 1,
        from: "神社:居間",
        to: "神社:本堂",
      },
      { kind: "woke", charaNum: 1 },
    ]);
  });

  it("deduplicates transitions while preserving first-seen order", () => {
    const mark = {
      kind: "rebellion-mark-acquired" as const,
      charaNum: 1,
      level: 2 as const,
    };
    expect(
      mergeDomainTransitions(
        [mark],
        [mark, { kind: "anger-entered", charaNum: 1 }],
      ),
    ).toEqual([mark, { kind: "anger-entered", charaNum: 1 }]);
  });

  it("detects every supported mark acquisition type", () => {
    const before = buildEmptyGameState();
    before.charas[1] = {
      charaNum: 1,
      location: "test",
      state: emptyCharaSlotState(),
    };
    const after = structuredClone(before);
    after.charas[1]!.state.MARK[MARK_ID.苦痛] = 1;
    after.charas[1]!.state.MARK[MARK_ID.快乐] = 2;
    after.charas[1]!.state.MARK[MARK_ID.不埒] = 3;
    after.charas[1]!.state.MARK[MARK_ID.时奸] = 1;

    expect(detectDomainTransitions(before, after)).toEqual([
      { kind: "mark-acquired", charaNum: 1, markId: 0, level: 1 },
      { kind: "mark-acquired", charaNum: 1, markId: 1, level: 2 },
      { kind: "mark-acquired", charaNum: 1, markId: 2, level: 3 },
      { kind: "mark-acquired", charaNum: 1, markId: 5, level: 1 },
    ]);
  });

  it("detects a positive TALENT gain (0 → non-zero)", () => {
    const before = buildEmptyGameState();
    before.charas[1] = {
      charaNum: 1,
      location: "test",
      state: emptyCharaSlotState(),
    };
    const after = structuredClone(before);
    after.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 1;

    expect(detectDomainTransitions(before, after)).toEqual([
      { kind: "talent-acquired", charaNum: 1, talentId: TALENT_ID.恋慕 },
    ]);
  });

  it("detects a negative-valued TALENT gain (0 → -1)", () => {
    // Upstream stores some traits negative; acquisition is "falsy → truthy",
    // not "positive", so a 0 → -1 change must also fire.
    const before = buildEmptyGameState();
    before.charas[1] = {
      charaNum: 1,
      location: "test",
      state: emptyCharaSlotState(),
    };
    const after = structuredClone(before);
    after.charas[1]!.state.TALENT[TALENT_ID.恋慕] = -1;

    expect(detectDomainTransitions(before, after)).toEqual([
      { kind: "talent-acquired", charaNum: 1, talentId: TALENT_ID.恋慕 },
    ]);
  });

  it("does not re-fire when a talent was already acquired before", () => {
    const before = buildEmptyGameState();
    before.charas[1] = {
      charaNum: 1,
      location: "test",
      state: emptyCharaSlotState(),
    };
    before.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 1;
    const after = structuredClone(before);
    after.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 1;

    expect(detectDomainTransitions(before, after)).toEqual([]);
  });

  it("ignores incidental non-tracked TALENT changes (e.g. 心情 side effects)", () => {
    // TALENT:心情 (15) flips 0 → -1 as a side effect of anger/mark settlement.
    // It is not a relationship-defining acquisition, so it must NOT surface as
    // a transition (that would pollute the stream the original never produced).
    const before = buildEmptyGameState();
    before.charas[1] = {
      charaNum: 1,
      location: "test",
      state: emptyCharaSlotState(),
    };
    const after = structuredClone(before);
    after.charas[1]!.state.TALENT[15] = -1;

    expect(detectDomainTransitions(before, after)).toEqual([]);
  });
});
