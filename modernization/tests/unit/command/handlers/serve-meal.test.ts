/**
 * Phase 7.5 (§3F) — `serve-meal` handler (`COMF415 食事をふるまう`), the thin
 * 414 shell. Faithful to `COMF415 食事をふるまう.ERB` (non-DLC).
 *
 * Pins the 414-vs-415 differences:
 *   - execCheck (`@COM_ABLE415`, ERB 103-143): target-directed — TARGET<1 and
 *     TARGET 睡眠 block (414 has neither); TARGET 空腹 gate (not master's).
 *   - **No master eat** (serve semantics) — master EXP/BASE unchanged.
 *   - ASK_YN deferred (TARGET_ONLY=true MVP).
 *   - TIME += EAT_TIME + master 同行 += EAT_TIME.
 *
 * The shared 実食 orchestration is pinned via `meal.test.ts` + `dish.test.ts`.
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
  type Rng,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { serveMealHandlerEntry } from "../../../../runtime/command/handlers/serve-meal.js";
import {
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  FLAG_ID,
} from "../../../../runtime/state/settlement.js";
import { seedDish, setDish } from "../../../../runtime/state/dish.js";
import { yesNoAnswer } from "../../../../runtime/command/prompt.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const zeroRng: Rng = {
  next: () => 0,
  int: () => 0,
  pick: <T,>(a: readonly T[]) => a[0]!,
};

function seedNpc(
  state: ReturnType<typeof buildEmptyGameState>,
  charaNum: number,
  opts: { human?: boolean; sleeping?: boolean } = {},
) {
  const loc = "神社:居間";
  state.master.location = loc;
  const st = emptyCharaSlotState();
  if (opts.human) st.TALENT[190] = 1;
  if (opts.sleeping) st.CFLAG[CFLAG_ID.睡眠] = 1;
  state.charas[charaNum] = { charaNum, location: loc, state: st };
  return state;
}

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  opts: { target?: number; rng?: Rng } = {},
): CommandContext {
  return {
    state,
    actor: 0,
    target: opts.target ?? 1,
    commandNo: 415,
    rng: opts.rng ?? zeroRng,
    now: () => 0,
  };
}

function withDish(
  state: ReturnType<typeof buildEmptyGameState>,
  type: "軽食" | "主食" | "甜点" = "主食",
) {
  setDish(state, seedDish({ name: "白米飯", type, basepoint: 500 }));
  return state;
}

describe("command/handlers/serve-meal (COMF415)", () => {
  it("registerDailyHandlers includes the 食事をふるまう handler", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(415)).toBe(true);
  });

  // -- execCheck (@COM_ABLE415) — target-directed --

  it("rejects 時間停止 (FLAG:70, ERB 107)", () => {
    const s = withDish(buildEmptyGameState());
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(serveMealHandlerEntry.execCheck!(ctx(s, { target: 1 })).ok).toBe(false);
  });
  it("rejects TARGET < 1 (ERB 119) — 415 is target-directed", () => {
    const s = withDish(buildEmptyGameState());
    expect(serveMealHandlerEntry.execCheck!(ctx(s, { target: 0 })).ok).toBe(false);
  });
  it("rejects a sleeping TARGET (ERB 122)", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { sleeping: true });
    expect(serveMealHandlerEntry.execCheck!(ctx(s, { target: 1 })).ok).toBe(false);
  });
  it("rejects when no dish is set (ERB 125)", () => {
    const s = buildEmptyGameState();
    seedNpc(s, 1, { human: true });
    expect(serveMealHandlerEntry.execCheck!(ctx(s, { target: 1 })).ok).toBe(false);
  });
  it("rejects when TARGET is not hungry (TARGET 空腹 gate, ERB 134)", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true });
    s.time.tickValue = 100;
    s.charas[1]!.state.TCVAR[312] = 460; // TARGET 空腹時刻 ahead
    expect(serveMealHandlerEntry.execCheck!(ctx(s, { target: 1 })).ok).toBe(false);
  });
  it("accepts a hungry awake TARGET", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true });
    s.time.tickValue = 500;
    s.charas[1]!.state.TCVAR[312] = 460;
    expect(serveMealHandlerEntry.execCheck!(ctx(s, { target: 1 })).ok).toBe(true);
  });
  it("rejects 诶嘿嘿 (master, ERB 141)", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true });
    s.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(serveMealHandlerEntry.execCheck!(ctx(s, { target: 1 })).ok).toBe(false);
  });

  // -- handler: serve semantics (NO master eat) --

  it("TARGET eats (評価値 set), master does NOT eat (BASE unchanged)", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true });
    // Give master a MAXBASE+BASE so we can prove it's untouched.
    s.master.state.MAXBASE[BASE_ID.体力] = 1000;
    s.master.state.BASE[BASE_ID.体力] = 50;
    s.time.tickValue = 0;
    const res = serveMealHandlerEntry.handler(ctx(s, { target: 1 }));
    expect(res.outcome).toBe("ok");
    expect(res.state.charas[1]!.state.TCVAR[306]).toBe(500); // TARGET evaluated
    expect(res.state.master.state.BASE[BASE_ID.体力]).toBe(50); // master untouched
    expect(res.state.master.state.EXP[EXP_ID.Ｃ経験] ?? 0).toBe(0);
  });
  it("TIME += 40 (主食) + master 同行 += 40", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true });
    s.master.state.CFLAG[CFLAG_ID.同行] = 5;
    s.time.tickValue = 0;
    const res = serveMealHandlerEntry.handler(ctx(s, { target: 1 }));
    expect(res.state.time.tickValue).toBe(40);
    expect(res.state.master.state.CFLAG[CFLAG_ID.同行]).toBe(5 + 40);
  });
  it("narration mentions the dish + 40 分钟", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true });
    s.time.tickValue = 0;
    const res = serveMealHandlerEntry.handler(ctx(s, { target: 1 }));
    expect(res.events[0]?.text).toContain("白米飯");
    expect(res.events[0]?.text).toContain("40 分钟");
  });
  it("TARGET_ONLY=true MVP skips the non-target group arm (single TARGET)", () => {
    // Two present NPCs; MVP serves only the TARGET. The other NPC keeps 評価値 0.
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true });
    seedNpc(s, 2, { human: true });
    s.time.tickValue = 0;
    const res = serveMealHandlerEntry.handler(ctx(s, { target: 1 }));
    expect(res.state.charas[1]!.state.TCVAR[306]).toBe(500); // TARGET ate
    expect(res.state.charas[2]!.state.TCVAR[306] ?? 0).toBe(0); // group skipped
  });

  it("clears the served dish", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true });
    const res = serveMealHandlerEntry.handler(ctx(s, { target: 1 }));
    expect(res.state.dish).toBeNull();
  });

  it("ASK_YN no: serves every eligible present NPC before the target", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true });
    seedNpc(s, 2, { human: true });
    s.time.tickValue = 0;
    const res = serveMealHandlerEntry.handler({
      ...ctx(s, { target: 1 }),
      promptAnswer: yesNoAnswer(false),
    });
    expect(res.state.charas[1]!.state.TCVAR[306]).toBeGreaterThan(0);
    expect(res.state.charas[2]!.state.TCVAR[306]).toBeGreaterThan(0);
    // Upstream feeds non-targets first, then the selected target with bonus.
    expect(res.events[0]?.text).toContain("#2、#1");
  });

  // -- meal assembly (group arm → @AssembleForMeal, COMF415.ERB:15) --

  it("ASK_YN no: assembles a hungry NPC from an adjacent room before the eat loop", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true }); // TARGET, already present
    const remote = emptyCharaSlotState();
    remote.TALENT[190] = 1;
    s.charas[2] = { charaNum: 2, location: "神社:厨房", state: remote };
    s.master.location = "神社:居間";
    s.time.tickValue = 0;
    const res = serveMealHandlerEntry.handler({
      ...ctx(s, { target: 1 }),
      promptAnswer: yesNoAnswer(false),
    });
    expect(res.state.charas[2]!.location).toBe("神社:居間");
    expect(res.state.charas[2]!.state.CFLAG[CFLAG_ID.同室]).toBe(1);
    expect(res.events.map((e) => e.text).some((t) => t.includes("闻着饭菜的香味过来了"))).toBe(true);
    // The assembled chara then eats in the group loop.
    expect(res.state.charas[2]!.state.TCVAR[306]).toBeGreaterThan(0);
  });

  it("ASK_YN yes (private serve) does NOT assemble remote charas", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true });
    const remote = emptyCharaSlotState();
    remote.TALENT[190] = 1;
    s.charas[2] = { charaNum: 2, location: "神社:厨房", state: remote };
    s.master.location = "神社:居間";
    s.time.tickValue = 0;
    const res = serveMealHandlerEntry.handler({
      ...ctx(s, { target: 1 }),
      promptAnswer: yesNoAnswer(true),
    });
    expect(res.state.charas[2]!.location).toBe("神社:厨房");
    expect(res.events.map((e) => e.text).some((t) => t.includes("闻着饭菜的香味过来了"))).toBe(false);
  });

  it("per-eater prose: 评价行 + solo TFLAG:193 reaction (master is not eating)", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true });
    s.time.tickValue = 0;
    const res = serveMealHandlerEntry.handler(ctx(s, { target: 1 }));
    const texts = res.events.map((e) => e.text);
    expect(texts).toContain(`#1的评价………… ${String(50).padStart(3)}点`);
    // Serve semantics → the solo happy-time line, no master in it.
    expect(texts.some((t) => t.includes("#1一边吃＜白米飯＞一边度过了一段快乐的时光…"))).toBe(true);
  });

  // -- room gates (@COM_ABLE415 ERB 128/131) --

  it("rejects a bath-room serve of any dish (ERB 128)", () => {
    const s = withDish(buildEmptyGameState(), "甜点");
    seedNpc(s, 1, { human: true });
    s.master.location = "神社:風呂";
    expect(serveMealHandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("rejects a non-軽食 serve outdoors — stricter than 414, which allows 甜点 (ERB 131)", () => {
    const main = withDish(buildEmptyGameState(), "主食");
    seedNpc(main, 1, { human: true });
    main.master.location = "神社:境内";
    expect(serveMealHandlerEntry.execCheck!(ctx(main)).ok).toBe(false);

    // 414 lets a 甜点 be eaten outdoors (ERB 322 gates 主食 only); 415 gates
    // on `DISH_TYPE != "軽食"`, so a served 甜点 must be indoors too.
    const dessert = withDish(buildEmptyGameState(), "甜点");
    seedNpc(dessert, 1, { human: true });
    dessert.master.location = "神社:境内";
    expect(serveMealHandlerEntry.execCheck!(ctx(dessert)).ok).toBe(false);
  });

  it("allows a 軽食 serve outdoors (ERB 131 exempts 軽食)", () => {
    const s = withDish(buildEmptyGameState(), "軽食");
    seedNpc(s, 1, { human: true });
    s.master.location = "神社:境内";
    expect(serveMealHandlerEntry.execCheck!(ctx(s)).ok).toBe(true);
  });

  // -- purity --

  it("does not mutate input state", () => {
    const s = withDish(buildEmptyGameState());
    seedNpc(s, 1, { human: true });
    s.time.tickValue = 0;
    const snap = JSON.stringify(s);
    serveMealHandlerEntry.handler(ctx(s, { target: 1 }));
    expect(JSON.stringify(s)).toBe(snap);
  });
});
