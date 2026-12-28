/**
 * COMF621 釣り — fishing handler tests.
 */
import { describe, expect, it } from "vitest";
import { CommandCatalog, resolveCommand, type CommandContext } from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { comf621HandlerEntry, finishFishingSession } from "../../../../runtime/command/handlers/fishing.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import { getTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";

const midRng = {
  next: () => 0.5,
  int: (max: number) => Math.floor(max / 2),
  pick: <T,>(a: readonly T[]) => a[Math.floor(a.length / 2)]!,
};

function seedEligible() {
  const state = buildSeededGameState();
  state.master.callName = "主人公";
  state.master.location = "霧之湖";
  state.master.state.BASE[BASE_ID.体力] = 2000;
  state.master.state.BASE[BASE_ID.気力] = 2000;
  state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 500;
  state.master.state.TALENT[TALENT_ID.釣りLv] = 1;
  // Item 37 = 釣魚竿
  state.items = { 37: 1 };

  const targetState = emptyCharaSlotState();
  targetState.ABL[ABL_ID.親密] = 5;
  targetState.BASE[BASE_ID.体力] = 2000;
  targetState.BASE[BASE_ID.気力] = 2000;
  state.charas[1] = {
    charaNum: 1,
    callName: "灵梦",
    location: "霧之湖",
    state: targetState,
  };
  return state;
}

function ctx(state: ReturnType<typeof seedEligible>, target = 1): CommandContext {
  return { state, actor: 0, target, commandNo: 621, rng: midRng, now: () => 1 };
}

function texts(result: { events: readonly { text?: string }[] }): string {
  return result.events.map(e => e.text ?? "").join("\n");
}

describe("command/handlers/fishing (COMF621)", () => {
  it("registerDailyHandlers includes 621", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(621)).toBe(true);
  });

  it("accepts eligible state at 霧之湖 with rod", () => {
    const state = seedEligible();
    expect(comf621HandlerEntry.execCheck!(ctx(state)).ok).toBe(true);
  });

  it("rejects without fishing rod (item 37)", () => {
    const state = seedEligible();
    state.items = {};
    const result = comf621HandlerEntry.execCheck!(ctx(state));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.message).toContain("釣魚竿");
  });

  it("rejects non-fishing spots", () => {
    const state = seedEligible();
    state.master.location = "神社:居間";
    const result = comf621HandlerEntry.execCheck!(ctx(state));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.message).toContain("钓鱼场");
  });

  it("rejects when sleeping", () => {
    const state = seedEligible();
    state.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(comf621HandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("rejects when 诶嘿嘿", () => {
    const state = seedEligible();
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(comf621HandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("rejects when time stopped", () => {
    const state = seedEligible();
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(comf621HandlerEntry.execCheck!(ctx(state)).ok).toBe(false);
  });

  it("rejects when dating but not targeting the date partner", () => {
    const state = seedEligible();
    state.flagStore[FLAG_ID.デート相手] = 2; // dating chara 2, but target is 1
    const result = comf621HandlerEntry.execCheck!(ctx(state));
    expect(result.ok).toBe(false);
  });

  it("handler starts a persisted minigame without settling early", () => {
    const state = seedEligible();
    const before = JSON.stringify(state);

    const result = comf621HandlerEntry.handler(ctx(state));

    expect(result.outcome).toBe("ok");
    expect(result.state.time.tickValue).toBe(0);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(2000);
    expect(result.state.fishingGame?.spotId).toBe(1);
    expect(result.state.fishingGame?.fishDensity).toBeGreaterThanOrEqual(12);
    // Should produce narrative
    expect(texts(result).length).toBeGreaterThan(0);
    // Immutable input
    expect(JSON.stringify(state)).toBe(before);
  });

  it("handler solo (no target) still works", () => {
    const state = seedEligible();
    const result = comf621HandlerEntry.handler(ctx(state, 0));
    expect(result.outcome).toBe("ok");
    expect(result.state.fishingGame?.partner).toBe(0);
  });

  it("settles reward, cost, record and time only after landing", () => {
    const started = comf621HandlerEntry.handler(ctx(seedEligible())).state;
    const result = finishFishingSession(started, "landed", 72, () => 2);
    expect(result.state.fishingGame).toBeNull();
    expect(result.state.time.tickValue).toBe(20);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(1900);
    expect(result.state.master.state.EXP[EXP_ID.釣り経験]).toBeGreaterThanOrEqual(2);
    expect(result.state.fishingGear?.catches).toBe(1);
    const fishId = started.fishingGame?.catch.fish?.id;
    if (fishId !== undefined) expect(result.state.fishingGear?.catchCounts[fishId]).toBe(1);
    expect(texts(result)).toMatch(/钓到了/);
  });

  it("uses the tackle box to reduce settlement from twenty to fifteen minutes without consuming it", () => {
    const state = seedEligible();
    state.items![993] = 1;
    const started = comf621HandlerEntry.handler(ctx(state)).state;
    const result = finishFishingSession(started, "landed", 72, () => 2);
    expect(result.state.time.tickValue).toBe(15);
    expect(result.state.items?.[993]).toBe(1);
    expect(result.state.fishingGame).toBeNull();
  });

  it("fail-close settlement gives no catch item when line snaps", () => {
    const started = comf621HandlerEntry.handler(ctx(seedEligible())).state;
    const itemId = started.fishingGame!.catch.itemId;
    const before = started.items?.[itemId] ?? 0;
    const result = finishFishingSession(started, "snapped", 0, () => 2);
    expect(result.state.items?.[itemId] ?? 0).toBe(before);
    expect(result.state.fishingGear?.lineSpools.cotton).toBe(0);
  });

  it("dispatches the partner's COM621 kojo after the catch result is available", () => {
    const started = comf621HandlerEntry.handler(ctx(seedEligible())).state;
    const caught = started.fishingGame!.catch;
    let observedPartner = -1;
    let observedResult = -1;
    const result = finishFishingSession(started, "landed", 72, () => 2, {
      dialogueRouter: {
        collect: () => [],
        collectDetailed: (_charaNum, _commandNo, state) => {
          observedResult = getTflag(state, TFLAG_ID.SELECTCOM的分岐);
          observedPartner = getTflag(state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐);
          return {
            status: "resolved",
            lines: [{ text: "fishing reaction", form: "PRINTFORMW", line: 1 }],
            effects: [{
              kind: "set",
              target: { ns: "FLAG", scope: "GLOBAL", id: 779 },
              value: 5,
              line: 2,
            }],
            unsupportedPredicates: [],
            unsupportedEffects: [],
            diagnostics: [],
          };
        },
      },
    });

    expect(observedResult).toBe(caught.fish?.id ?? caught.itemId);
    expect(observedPartner).toBe(1);
    // The kojo branch is held on the settlement payload (not `result.events`)
    // so the fishing page can render it on the in-scene terminal phase card.
    expect(result.events).not.toContainEqual(expect.objectContaining({ kind: "DIALOGUE_LINE" }));
    expect(result.settlement?.settlementKojo).toContainEqual({
      charaNum: 1,
      text: "fishing reaction",
      form: "PRINTFORMW",
    });
    expect(result.state.fishingGame).toBeNull();
    expect(result.settlement?.outcome).toBe("landed");
    expect(result.state.flagStore[779]).toBe(5);
  });

  it("resolveCommand can execute 621 through the catalog", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const state = seedEligible();

    const result = resolveCommand(
      { type: "issue_command", commandNo: 621, target: 1 },
      state,
      { catalog: cat, rng: midRng, now: () => 1 },
    );

    expect(result.outcome).toBe("ok");
  });

  it("fishing Lv >= 3 shows activity perception text", () => {
    const state = seedEligible();
    state.master.state.TALENT[TALENT_ID.釣りLv] = 3;
    const result = comf621HandlerEntry.handler(ctx(state));
    expect(result.outcome).toBe("ok");
    // Should contain fish shadow text
    expect(texts(result)).toMatch(/鱼影/);
  });
});
