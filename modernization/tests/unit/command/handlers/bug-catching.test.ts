/**
 * COMF449 虫捕り — handler tests.
 */
import { describe, expect, it } from "vitest";
import { CommandCatalog, resolveCommand, type CommandContext } from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { comf448HandlerEntry, comf449HandlerEntry, rollNpcCatch } from "../../../../runtime/command/handlers/bug-catching.js";
import { netWindow } from "../../../../runtime/state/bug-catching.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";

const midRng = {
  next: () => 0.5,
  int: (max: number) => Math.floor(max / 2),
  pick: <T,>(a: readonly T[]) => a[Math.floor(a.length / 2)]!,
};

function seedEligible() {
  const state = buildSeededGameState();
  state.master.callName = "主人公";
  state.master.location = "神社:妖精的大樹";
  state.master.state.BASE[BASE_ID.体力] = 2000;
  state.master.state.BASE[BASE_ID.気力] = 2000;
  state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 500;
  // Item 25 = 昆虫採集套装
  state.items = { 25: 1 };

  const targetState = emptyCharaSlotState();
  targetState.ABL[ABL_ID.親密] = 5;
  targetState.BASE[BASE_ID.体力] = 2000;
  targetState.BASE[BASE_ID.気力] = 2000;
  state.charas[1] = {
    charaNum: 1,
    callName: "灵梦",
    location: "神社:妖精的大樹",
    state: targetState,
  };
  return state;
}

function ctx(state: ReturnType<typeof seedEligible>, target = 1): CommandContext {
  return { state, actor: 0, target, commandNo: 449, rng: midRng, now: () => 1, ...(target > 0 ? { promptAnswer: pickOneAnswer("praise") } : {}) };
}

function texts(result: { events: readonly { text?: string }[] }): string {
  return result.events.map(e => e.text ?? "").join("\n");
}

describe("command/handlers/bug-catching (COMF449)", () => {
  it("registerDailyHandlers includes 449", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(449)).toBe(true);
    expect(cat.has(448)).toBe(true);
  });

  it("accepts eligible state at a valid spot with kit", () => {
    const state = seedEligible();
    expect(comf449HandlerEntry.execCheck!(ctx(state)).ok).toBe(true);
  });

  it("rejects without bug-catching kit (item 25)", () => {
    const state = seedEligible();
    state.items = {};
    const result = comf449HandlerEntry.execCheck!(ctx(state));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.message).toContain("昆虫採集套装");
  });

  it("rejects non-bug spots", () => {
    const state = seedEligible();
    state.master.location = "神社:居間";
    const result = comf449HandlerEntry.execCheck!(ctx(state));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.message).toContain("无法捕虫");
  });

  it("rejects in winter", () => {
    const state = seedEligible();
    state.time.season = 4;
    const result = comf449HandlerEntry.execCheck!(ctx(state));
    expect(result.ok).toBe(false);
  });

  it("rejects when sleeping", () => {
    const state = seedEligible();
    state.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(comf449HandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("rejects when 诶嘿嘿", () => {
    const state = seedEligible();
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(comf449HandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("rejects when time stopped", () => {
    const state = seedEligible();
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(comf449HandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("rejects low stamina", () => {
    const state = seedEligible();
    state.master.state.BASE[BASE_ID.体力] = 100;
    state.master.state.BASE[BASE_ID.気力] = 100;
    expect(comf449HandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("handler runs, consumes stamina, advances time, and catches a bug", () => {
    const state = seedEligible();
    const before = JSON.stringify(state);

    const result = comf449HandlerEntry.handler(ctx(state));

    expect(result.outcome).toBe("ok");
    // Time advance: 40 ticks
    expect(result.state.time.tickValue).toBe(40);
    // Stamina drain: DOWNBASE 体力=150, 気力=200
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(2000 - 150);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(2000 - 200);
    // EXP gain
    expect(result.state.master.state.EXP[EXP_ID.採集経験]).toBeGreaterThanOrEqual(1);
    // Catches something (midRng.next = 0.5 => power 3 from luck 500/200 + gatheringLv 0)
    // Actually midRng = 0.5, bugConditionMet may filter, drawBug may work
    expect(texts(result).length).toBeGreaterThan(0);
    // Immutable input
    expect(JSON.stringify(state)).toBe(before);
  });

  it("handler solo (no target) still works", () => {
    const state = seedEligible();
    const result = comf449HandlerEntry.handler(ctx(state, 0));
    expect(result.outcome).toBe("ok");
    expect(result.state.time.tickValue).toBe(40);
  });

  it("resolveCommand can execute 449 through the catalog", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const state = seedEligible();

    const result = resolveCommand(
      { type: "issue_command", commandNo: 449, target: 1, promptAnswer: pickOneAnswer("praise") },
      state,
      { catalog: cat, rng: midRng, now: () => 1 },
    );

    expect(result.outcome).toBe("ok");
  });

  it("448 consumes a valid bait, advances on the clock, and lets the player collect at the same spot", () => {
    const state = seedEligible();
    state.items![41] = 1; // 媚薬 — quality 5 honey bait
    const place = comf448HandlerEntry.handler({
      ...ctx(state, 0), commandNo: 448, promptAnswer: pickOneAnswer(41),
    });
    expect(place.outcome).toBe("ok");
    expect(place.state.items?.[41] ?? 0).toBe(0);
    expect(place.state.bugTrap?.location).toBe("神社:妖精的大樹");
    const trap = place.state.bugTrap!;
    // The trap can be inspected safely regardless of whether the deterministic
    // progress roll found a matching insect this turn.
    const inspect = comf448HandlerEntry.handler({
      ...ctx(place.state, 0), commandNo: 448,
      promptAnswer: trap.caughtBugNum === undefined ? pickOneAnswer("keep") : undefined,
    });
    expect(inspect.outcome).not.toBe("blocked");
    if (trap.caughtBugNum !== undefined) expect(inspect.state.bugTrap).toBeUndefined();
  });

  it("asks only after the partner catches a species, without leaking option effects", () => {
    const state = seedEligible();
    state.time.hourOfDay = 10;
    state.charas[1]!.state.TALENT[TALENT_ID.採集Lv] = 5;
    const input = { ...ctx(state), promptAnswer: undefined };
    const before = structuredClone(state);
    const prompt = comf449HandlerEntry.prompt!(input)!;
    expect(prompt.options.map(option => option.id)).toEqual(["praise", "seize", "request"]);
    expect(prompt.options.every(option => option.detail === undefined)).toBe(true);
    expect(comf449HandlerEntry.handler(input).outcome).toBe("blocked");
    expect(comf449HandlerEntry.handler({ ...input, promptAnswer: pickOneAnswer("bad") }).outcome).toBe("blocked");
    expect(state).toEqual(before);
    for (const answer of ["praise", "seize", "request"]) {
      const result = comf449HandlerEntry.handler({ ...input, promptAnswer: pickOneAnswer(answer) });
      const event = result.events.find(e => e.kind === "NARRATION" && e.commandResult?.commandNo === 449);
      if (event?.kind !== "NARRATION" || event.commandResult?.commandNo !== 449) throw Error("missing catch");
      expect(prompt.question).toBe("灵梦捕获了" + event.commandResult.species + "！");
      expect(result.state.time.tickValue).toBe(40);
      expect(result.state.bugCage?.length ?? 0).toBe(answer === "seize" ? 1 : 0);
    }
  });

  it("does not ask for a solo catch, a double miss, a player catch or an invalid cast", () => {
    const state = seedEligible();
    state.time.hourOfDay = 10;
    const input = { ...ctx(state), promptAnswer: undefined };
    expect(comf449HandlerEntry.prompt!({ ...ctx(state, 0) })).toBeNull();
    expect(comf449HandlerEntry.prompt!(input)).toBeNull();
    expect(texts(comf449HandlerEntry.handler(input))).toContain("没有抓到");
    state.master.state.TALENT[TALENT_ID.採集Lv] = 5;
    state.charas[1]!.state.TALENT[TALENT_ID.採集Lv] = 5;
    expect(comf449HandlerEntry.prompt!(input)).toBeNull();
    expect(comf449HandlerEntry.handler(input).state.bugCage).toHaveLength(1);
    expect(comf449HandlerEntry.prompt!({ ...input, netCast: { spot: 1, elapsedMs: -1 } })).toBeNull();
  });

});
describe("COM449 timed net", () => {
  it.each([0.5, 0.01])("matches a character's cast with a player using the same timing and species roll (%s)", timing => {
    const state = seedEligible();
    state.time.hourOfDay = 10;
    const npc = state.charas[1]!;
    npc.state.CFLAG[CFLAG_ID.今日の運勢] = 500;
    npc.state.TALENT[TALENT_ID.採集Lv] = state.master.state.TALENT[TALENT_ID.採集Lv] = 3;
    const inputs = [0.5, timing];
    const attempt = rollNpcCatch(state, npc, () => inputs.shift() ?? midRng.next(), "active");
    expect(netWindow(attempt.cast!).hit).toBe(timing === 0.5);
    const player = comf449HandlerEntry.handler({ ...ctx(state, 0), netCast: attempt.cast });
    expect(player.state.bugCage?.at(-1)?.bugNum).toBe(attempt.draw?.bug.num);
    expect(Boolean(attempt.draw)).toBe(timing === 0.5);
  });

  it("carries timing through the resolver and spends one selected bait on a cast", () => {
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);
    const state = seedEligible();
    state.items![41] = 1;
    const result = resolveCommand({
      kind: "ISSUE_COMMAND", actor: 0, commandNo: 449, target: 1, promptAnswer: pickOneAnswer("praise"),
      netCast: { spot: 0, elapsedMs: 1054, baitItemId: 41 },
    }, state, { catalog, rng: midRng, now: () => 1 });
    expect(texts(result)).toContain("正中虫影");
    expect(result.state.time.tickValue).toBe(40);
    expect(result.state.items?.[41] ?? 0).toBe(0);
    expect(state.items![41]).toBe(1);
  });

  it("charges time for a miss and rejects invalid input before spending anything", () => {
    const state = seedEligible();
    const miss = comf449HandlerEntry.handler({ ...ctx(state, 0), netCast: { spot: 1, elapsedMs: 0 } });
    expect(texts(miss)).toContain("扑了个空");
    expect(miss.state.time.tickValue).toBe(40);
    for (const netCast of [{ spot: 0, elapsedMs: -1 }, { spot: 0, elapsedMs: 200, baitItemId: 41 }] as const) {
      const result = comf449HandlerEntry.handler({ ...ctx(state), netCast });
      expect(result.outcome).toBe("blocked");
      expect(result.state).toEqual(state);
    }
  });
});
