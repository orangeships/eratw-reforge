/** COMF434 + base FORTUNE regression coverage. */

import { beforeEach, describe, expect, it } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
  type Rng,
} from "../../../../runtime/command/index.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { omikujiHandlerEntry } from "../../../../runtime/command/handlers/omikuji.js";
import { setFortuneCatalog, type FortuneCatalog } from "../../../../runtime/state/fortune.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { getTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import fortuneCatalogBundle from "../../../../../web/app/game/fortune-catalog.bundle.json";

const ROOM = "神社:賽銭箱";
const catalog = fortuneCatalogBundle as unknown as FortuneCatalog;

function seed(state: ReturnType<typeof buildEmptyGameState>) {
  state.master.location = ROOM;
  state.master.state.BASE[BASE_ID.気力] = 1000;
  state.money = 99999;
}

/** Rng values are consumed in upstream order: box, slip, ad, effects, score, refund. */
function sequenceRng(values: readonly number[]): Rng {
  let index = 0;
  return {
    next: () => 0,
    int: (max) => {
      const value = values[index++] ?? 0;
      return Math.max(0, Math.min(max - 1, value));
    },
    pick: <T>(items: readonly T[]) => items[0]!,
  };
}

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  values: readonly number[] = [0, 0, 1, 0],
  promptAnswer?: CommandContext["promptAnswer"],
): CommandContext {
  return {
    state,
    actor: 0,
    target: 0,
    commandNo: 434,
    rng: sequenceRng(values),
    now: () => 0,
    promptAnswer,
  };
}

function textOf(result: { events: readonly { text?: string }[] }): string {
  return result.events.map((event) => event.text ?? "").join("\n");
}

beforeEach(() => setFortuneCatalog(catalog));

describe("command/handlers/omikuji (COMF434)", () => {
  it("registerDailyHandlers includes the complete base handler", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(434)).toBe(true);
    expect(omikujiHandlerEntry.gateStatus).toBe("complete");
  });

  it("exposes the upstream initial draw/cancel prompt", () => {
    const state = buildEmptyGameState();
    seed(state);
    expect(omikujiHandlerEntry.prompt!(ctx(state))).toMatchObject({
      kind: "pick_one",
      options: [{ id: 1, label: "抽一抽试试" }, { id: 0, label: "还是算了" }],
    });
  });

  it("exposes the second prompt for FORTUNE case 68", () => {
    const state = buildEmptyGameState();
    seed(state);
    const spec = omikujiHandlerEntry.prompt!(ctx(state, [0, 68, 1], { kind: "pick_sequence", values: [1] }));
    expect(spec?.question).toContain("决定一下今天的运势");
    expect(spec?.options).toHaveLength(7);
  });

  it("exposes the second prompt for FORTUNE case 108", () => {
    const state = buildEmptyGameState();
    seed(state);
    const spec = omikujiHandlerEntry.prompt!(ctx(state, [0, 108, 1], { kind: "pick_sequence", values: [1] }));
    expect(spec?.question).toContain("猜测一下今天的运势");
    expect(spec?.options).toHaveLength(2);
  });

  it("rejects time stop, wrong room, zero 气力, and the 1/day bit", () => {
    const state = buildEmptyGameState();
    seed(state);
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(omikujiHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
    state.flagStore[FLAG_ID.時間停止] = 0;
    state.master.location = "神社:本堂";
    expect(omikujiHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
    state.master.location = ROOM;
    state.master.state.BASE[BASE_ID.気力] = 0;
    expect(omikujiHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
    state.master.state.BASE[BASE_ID.気力] = 1000;
    state.flagStore[FLAG_ID.おみくじ] = 1 << 1;
    expect(omikujiHandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("cancel does not pay or advance, but commits the first-visit notice", () => {
    const state = buildEmptyGameState();
    seed(state);
    const result = omikujiHandlerEntry.handler(ctx(state, [0], { kind: "pick_sequence", values: [0] }));
    expect(result.outcome).toBe("noop");
    expect(result.state.money).toBe(99999);
    expect(result.state.time.tickValue).toBe(0);
    expect(result.state.flagStore[FLAG_ID.おみくじ]).toBe(1);
    expect(textOf(result)).toContain("幻想御神签");
  });

  it("insufficient money follows the upstream pre-input failure path", () => {
    const state = buildEmptyGameState();
    seed(state);
    state.money = 199;
    const result = omikujiHandlerEntry.handler(ctx(state));
    expect(result.outcome).toBe("noop");
    expect(result.state.money).toBe(199);
    expect(result.state.flagStore[FLAG_ID.おみくじ]).toBe(1);
    expect(textOf(result)).toContain("没带够钱");
  });

  it("spends 200, advances two minutes, and sets the daily bit", () => {
    const state = buildEmptyGameState();
    seed(state);
    const result = omikujiHandlerEntry.handler(
      ctx(state, [5, 3, 1, 0, 0], { kind: "pick_sequence", values: [1] }),
    );
    expect(result.outcome).toBe("ok");
    expect(result.state.money).toBe(99799);
    expect(result.state.time.tickValue).toBe(2);
    expect(result.state.flagStore[FLAG_ID.おみくじ]! & (1 << 1)).toBe(1 << 1);
  });

  it("draws every upstream slip id 1..129 and writes a bounded daily score", () => {
    for (let slipIndex = 0; slipIndex < 129; slipIndex += 1) {
      const state = buildEmptyGameState();
      seed(state);
      const result = omikujiHandlerEntry.handler(
        ctx(state, [0, slipIndex, 1, 0], { kind: "pick_sequence", values: [68, 108].includes(slipIndex) ? [1, 0] : [1] }),
      );
      expect(result.outcome).toBe("ok");
      expect(textOf(result)).toContain(`第${slipIndex + 1}签`);
      const score = result.state.master.state.CFLAG[CFLAG_ID.今日の運勢] ?? -1;
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(999);
    }
  });

  it.each([68, 108])("ends interactive slip %i exactly once and rejects stale answers", index => {
    const state = buildEmptyGameState();
    seed(state);
    const draw = (...values: number[]) => ctx(state, [0, index, 1, 0], { kind: "pick_sequence", values });
    expect(omikujiHandlerEntry.prompt!(draw(1))?.question).toContain(`第${index + 1}签`);
    expect(omikujiHandlerEntry.prompt!(draw(1, 0))).toBeNull();
    expect(omikujiHandlerEntry.handler(draw(1, 0)).state.money).toBe(state.money - 200);
    for (const input of [draw(1), draw(1, 7), draw(1, 1, 0)]) expect(omikujiHandlerEntry.handler(input).state).toEqual(state);
  });

  it("uses FORTUNE's normal correction table and score range", () => {
    const state = buildEmptyGameState();
    seed(state);
    const result = omikujiHandlerEntry.handler(
      // slip index 0 = CASE 0, correction -3; score lower bound is 100.
      ctx(state, [0, 0, 1, 0], { kind: "pick_sequence", values: [1] }),
    );
    expect(getTflag(result.state, TFLAG_ID.幸運補正)).toBe(-3);
    expect(result.state.master.state.CFLAG[CFLAG_ID.今日の運勢]).toBe(100);
  });

  it("applies case 40's miracle to NPC mood/anger and master BASE caps", () => {
    const state = buildEmptyGameState();
    seed(state);
    state.charas[1] = {
      charaNum: 1,
      callName: "测试角色",
      location: ROOM,
      state: emptyCharaSlotState(),
    };
    state.charas[1]!.state.TALENT[TALENT_ID.心情] = -1;
    state.charas[1]!.state.BASE[BASE_ID.憤怒] = 88;
    state.master.state.MAXBASE[BASE_ID.体力] = 600;
    state.master.state.MAXBASE[BASE_ID.気力] = 700;
    state.master.state.MAXBASE[BASE_ID.精力] = 800;
    state.master.state.MAXBASE[BASE_ID.TSP] = 900;
    const result = omikujiHandlerEntry.handler(
      ctx(state, [0, 40, 1, 0], { kind: "pick_sequence", values: [1] }),
    );
    expect(result.state.charas[1]!.state.TALENT[TALENT_ID.心情]).toBe(1);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.憤怒]).toBe(0);
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(600);
    expect(result.state.master.state.BASE[BASE_ID.TSP]).toBe(900);
  });

  it("applies case 51's temporary BASE buffs", () => {
    const state = buildEmptyGameState();
    seed(state);
    for (const id of [BASE_ID.体力, BASE_ID.気力, BASE_ID.精力, BASE_ID.TSP]) {
      state.master.state.BASE[id] = 100;
      state.master.state.MAXBASE[id] = 100;
    }
    const result = omikujiHandlerEntry.handler(
      ctx(state, [0, 51, 1, 0, 0], { kind: "pick_sequence", values: [1] }),
    );
    expect(getTflag(result.state, TFLAG_ID.幸運補正)).toBe(-5);
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(150);
    expect(result.state.master.state.BASE[BASE_ID.TSP]).toBe(105);
  });

  it("supports case 52's random signed correction", () => {
    const state = buildEmptyGameState();
    seed(state);
    const result = omikujiHandlerEntry.handler(
      // sign=positive, magnitude=4, score draw=0 → score 700.
      ctx(state, [0, 52, 1, 1, 4, 0], { kind: "pick_sequence", values: [1] }),
    );
    expect(getTflag(result.state, TFLAG_ID.幸運補正)).toBe(4);
    expect(result.state.master.state.CFLAG[CFLAG_ID.今日の運勢]).toBe(700);
  });

  it("settles case 68 with the player's selected correction", () => {
    const state = buildEmptyGameState();
    seed(state);
    const result = omikujiHandlerEntry.handler(
      ctx(state, [0, 68, 1, 0], { kind: "pick_sequence", values: [1, 2] }),
    );
    expect(getTflag(result.state, TFLAG_ID.幸運補正)).toBe(1);
    expect(textOf(result)).toContain("只要是吉就很不错");
  });

  it("settles case 108 with the player's guess and deterministic result", () => {
    const state = buildEmptyGameState();
    seed(state);
    const result = omikujiHandlerEntry.handler(
      // guess 吉, random=1 → correct, then score draw=0.
      ctx(state, [0, 108, 1, 1, 0], { kind: "pick_sequence", values: [1, 0] }),
    );
    expect(getTflag(result.state, TFLAG_ID.幸運補正)).toBe(3);
    expect(textOf(result)).toContain("猜对了");
  });

  it("case 128 grants one 清扫经验", () => {
    const state = buildEmptyGameState();
    seed(state);
    const before = state.master.state.EXP[EXP_ID.清掃経験] ?? 0;
    const result = omikujiHandlerEntry.handler(
      ctx(state, [0, 128, 1, 0], { kind: "pick_sequence", values: [1] }),
    );
    expect(result.state.master.state.EXP[EXP_ID.清掃経験]).toBe(before + 1);
  });

  it("DATAFORM result 0 marks a non-contract winner and refunds 200", () => {
    const state = buildEmptyGameState();
    seed(state);
    const result = omikujiHandlerEntry.handler(
      // slip 4 = neutral, ad 0 = scratch winner, then score/refund rolls.
      ctx(state, [0, 3, 0, 0, 0], { kind: "pick_sequence", values: [1] }),
    );
    expect(result.state.money).toBe(99999);
    expect(result.state.flagStore[FLAG_ID.おみくじ]! & (1 << 10)).toBe(0);
    expect(textOf(result)).toContain("代金券");
  });

  it("神簽契約 disables the scratch refund", () => {
    const state = buildEmptyGameState();
    seed(state);
    state.flagStore[FLAG_ID.神簽契約] = 1;
    const result = omikujiHandlerEntry.handler(
      ctx(state, [0, 3, 0, 0, 0], { kind: "pick_sequence", values: [1] }),
    );
    expect(result.state.money).toBe(99799);
    expect(textOf(result)).not.toContain("代金券");
  });

  it("does not mutate the input state", () => {
    const state = buildEmptyGameState();
    seed(state);
    const before = JSON.stringify(state);
    omikujiHandlerEntry.handler(ctx(state, [0, 0, 1, 0], { kind: "pick_sequence", values: [1] }));
    expect(JSON.stringify(state)).toBe(before);
  });
});
