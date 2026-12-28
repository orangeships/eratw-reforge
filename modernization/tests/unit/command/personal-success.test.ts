import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { mockIssueCommandIntent } from "../../../schemas/mock.js";
import { OMANEKI_PLACE } from "../../../runtime/world/omaneki.js";
import { JOB_ID } from "../../../runtime/world/work/work-manifest.js";
import { CommandCatalog, resolveCommand, type CommandContext } from "../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../runtime/command/handlers/index.js";
import { serveMealHandlerEntry } from "../../../runtime/command/handlers/serve-meal.js";
import { serveDrinkHandlerEntry } from "../../../runtime/command/handlers/serve-drink.js";
import { confession352HandlerEntry } from "../../../runtime/command/handlers/confession.js";
import { comf302HandlerEntry } from "../../../runtime/command/comf/defs/comf302.js";
import { comf305HandlerEntry } from "../../../runtime/command/comf/defs/comf305.js";
import { comf311HandlerEntry } from "../../../runtime/command/comf/defs/comf311.js";
import { comf363HandlerEntry } from "../../../runtime/command/comf/defs/comf363.js";
import { declineDecision, resolvePersonalDecision } from "../../../runtime/command/personal-success.js";
import { yesNoAnswer, pickOneAnswer } from "../../../runtime/command/prompt.js";
import { createRng } from "../../../runtime/command/rng.js";
import type { DialogueRouter, KojoResolution, KojoStagedEffect } from "../../../runtime/kojo/types.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { seedDish } from "../../../runtime/state/dish.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, SOURCE_ID, TALENT_ID, TCVAR_ID, advanceTimeTicks } from "../../../runtime/state/settlement.js";
import { beginKojoExecutionFrame, beginTurnContext, getTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";

function stateFor(no: number) {
  const state = beginTurnContext(buildEmptyGameState(), no);
  state.master.location = "神社:居間";
  state.charas[1] = { charaNum: 1, callName: "客人", location: state.master.location, state: emptyCharaSlotState() };
  for (const slot of [state.master, state.charas[1]]) {
    slot.state.BASE[BASE_ID.気力] = 2000;
    slot.state.BASE[BASE_ID.体力] = 2000;
  }
  return state;
}

function flag(value: number): KojoStagedEffect {
  return { kind: "set", target: { ns: "TFLAG", scope: "GLOBAL", id: TFLAG_ID.口上によるCOM成否判定 }, value, line: 1 };
}

function scripted(code: number, rest: Partial<KojoResolution> = {}): DialogueRouter {
  return {
    collect: () => [{ text: "事后口上", form: "PRINTFORMW" }],
    resolveSuccessKojoDetailed: () => ({
      status: "resolved", lines: [], effects: [flag(code)], diagnostics: [],
      unsupportedEffects: [], unsupportedPredicates: [], ...rest,
    }),
  };
}

const prelude = [{ text: "事前口上", form: "PRINTFORMW" as const }];
const catalog = new CommandCatalog();
registerDailyHandlers(catalog);
function command(commandNo: number, code: number): CommandContext {
  return {
    state: stateFor(commandNo), commandNo, actor: 0, target: 1,
    rng: createRng(99), now: () => 1, dialogueRouter: scripted(code),
  };
}
function talk(ctx: CommandContext, roll: number) {
  return resolveCommand(mockIssueCommandIntent(0, 300, undefined, 1), ctx.state, {
    rng: { ...ctx.rng, int: () => roll }, catalog, now: ctx.now, dialogueRouter: ctx.dialogueRouter,
  });
}

describe("personal SUCCESS boundary", () => {
  it.each(["off", "presentation", "agent"])("separates personal results, costs and cooldowns in %s", mode => {
    const ctx = command(300, 1);
    ctx.state.aiPresentationActive = mode === "presentation";
    if (mode === "agent") ctx.state.agentRuntime = { settings: { masterEnabled: true } } as typeof ctx.state.agentRuntime;
    const ai = mode !== "off";
    const result = talk(ctx, 99);
    expect(result.outcome).toBe("ok");
    expect(getTflag(result.state, TFLAG_ID.口上によるCOM成否判定)).toBe(ai ? 0 : 1);
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(ai ? -1 : 0);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(ai ? 2000 : 1980);
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.会話累計]).toBe(ai ? 75 : 65);
    expect(getTflag(ctx.state, TFLAG_ID.口上によるCOM成否判定)).toBe(0);
    expect(ctx.state.time.tickValue).toBe(0);
  });

  it.each(["off", "presentation", "agent"])("checks COM356 personal entry after eligibility in %s", mode => {
    const ctx = command(356, 1);
    const slot = ctx.state.charas[1]!.state;
    ctx.state.aiPresentationActive = mode === "presentation";
    if (mode === "agent") ctx.state.agentRuntime = { settings: { masterEnabled: true } } as typeof ctx.state.agentRuntime;
    const run = (code: number) => resolveCommand(mockIssueCommandIntent(0, 356, undefined, 1), ctx.state, {
      rng: ctx.rng, now: ctx.now, catalog, counterEnabled: false, dialogueRouter: scripted(code, { lines: prelude }),
    });
    expect(run(1).outcome).toBe("blocked");
    slot.CFLAG[CFLAG_ID.既成事実] = 1 << 1;
    const entered = run(1);
    const off = mode === "off";
    expect(entered.outcome).toBe(off ? "ok" : "noop");
    expect(entered.state.master.state.BASE[BASE_ID.潜伏率] ?? 0).toBe(off ? 100 : 0);
    expect((entered.state.flagStore[FLAG_ID.潜伏] ?? 0) & 1).toBe(off ? 1 : 0);
    expect(entered.events.filter(e => e.kind === "DIALOGUE_LINE" && e.text === "事前口上")).toHaveLength(off ? 1 : 0);
    slot.ABL[ABL_ID.露出癖] = 5;
    const refused = run(-1);
    expect(refused.outcome).toBe(off ? "noop" : "ok");
    expect(refused.state.time.tickValue - ctx.state.time.tickValue).toBe(off ? 0 : 5);
    expect((refused.state.flagStore[FLAG_ID.潜伏] ?? 0) & 1).toBe(off ? 0 : 1);
    expect(ctx.state.flagStore[FLAG_ID.潜伏] ?? 0).toBe(0);
  });

  it.each([false, true])("keeps a harmless greeting before the command line, AI %s", ai => {
    const ctx = command(300, 0);
    ctx.state.aiPresentationActive = ai;
    const r = talk({ ...ctx, dialogueRouter: scripted(0, { lines: prelude }) }, 51);
    const lines = r.events.flatMap(e => e.kind === "DIALOGUE_LINE" ? [e.text] : []);
    expect(lines).toEqual(["事前口上", "事后口上"]);
  });

  it.each([0, 50, 99])("keeps the co-sleeping conversation source constant, roll %i", roll => {
    const ctx = command(300, 0);
    ctx.state.charas[1]!.state.BASE[BASE_ID.理性] = 1000;
    const flags = ctx.state.charas[1]!.state.CFLAG;
    flags[CFLAG_ID.陪睡中] = 1;
    flags[CFLAG_ID.睡眠] = 1;
    const normal = talk(ctx, roll);
    expect(normal.outcome).toBe("ok");
    expect(normal.state.turnContext?.frame?.sourceByChara[1]?.[SOURCE_ID.情愛]).toBe(200);
    ctx.state.aiPresentationActive = true;
    expect(talk(ctx, roll).outcome).toBe("blocked");
    ctx.state.aiPresentationActive = false;
    flags[CFLAG_ID.陪睡中] = 0;
    expect(talk(ctx, roll).outcome).toBe("blocked");
  });

  it.each([comf302HandlerEntry, comf305HandlerEntry, comf311HandlerEntry, comf363HandlerEntry])(
    "uses the pre-charge will and full fatigue cost, COM$commandNo", entry => {
      const run = (will: number, ai = false) => {
        const ctx = command(entry.commandNo, 0);
        ctx.state.aiPresentationActive = ai;
        ctx.state.charas[1]!.state.BASE[BASE_ID.気力] = will;
        beginKojoExecutionFrame(ctx.state, 0, 1, entry.commandNo);
        const r = entry.handler({ ...ctx, rng: { ...ctx.rng, int: () => 50 } });
        expect(r.outcome).toBe("ok");
        return r.state.charas[1]!.state;
      };
      const low = run(5);
      expect(low.BASE[BASE_ID.気力]).toBe(0);
      expect(low.BASE[BASE_ID.体力]).toBe(2000);
      expect(low.TCVAR[TCVAR_ID.疲労度]).toBeGreaterThan(0);
      expect(low.TCVAR[TCVAR_ID.疲労度]).toBe(run(500).TCVAR[TCVAR_ID.疲労度]);
      expect(run(0).BASE[BASE_ID.体力]).toBe(1920);
      expect(run(5, true).BASE[BASE_ID.体力]).toBe(2000);
    });

  it("does not apply any part of an unsupported or out-of-scope write", () => {
    const ctx = command(300, -2);
    for (const rest of [
      { effects: [flag(4)] },
      { effects: [flag(-1), { kind: "memory" as const, memory: "ONCE" as const, charaNum: 30, key: '"邪魔"' }] },
      { effects: [flag(-2), { kind: "add" as const, target: { ns: "CFLAG" as const, scope: 1, id: CFLAG_ID.好感度 }, value: 200, line: 7 }] },
      { effects: [flag(-2), { kind: "set" as const, target: { ns: "TALENT" as const, scope: 1, id: TALENT_ID.恋人 }, value: 1, line: 7 }] },
      { unsupportedEffects: ["unresolved"] },
      { unsupportedPredicates: ["unknown"] },
      { effects: [flag(-2), { kind: "add" as const, target: { ns: "CFLAG" as const, scope: 2, id: CFLAG_ID.好感度 }, value: 200, line: 7 }] },
      { effects: [flag(-2), { kind: "add" as const, target: { ns: "ITEM" as const, scope: "GLOBAL" as const, id: 1 }, value: 7, line: 7 }] },
    ]) {
      const result = resolvePersonalDecision({ ...ctx, dialogueRouter: scripted(-2, { lines: prelude, ...rest }) });
      expect(result).toBeUndefined();
      expect(getTflag(ctx.state, TFLAG_ID.口上によるCOM成否判定)).toBe(0);
    }
  });

  it("keeps the authored refusal branch when it already supplied one", () => {
    const ctx = command(312, -2);
    ctx.dialogueRouter = scripted(-2, { lines: prelude, effects: [
      flag(-2), { kind: "set", target: { ns: "TFLAG", scope: "GLOBAL", id: TFLAG_ID.SELECTCOM的分岐 }, value: 99, line: 3 },
    ] });
    const result = declineDecision(ctx, resolvePersonalDecision(ctx)!);
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(99);
    expect(getTflag(ctx.state, TFLAG_ID.SELECTCOM的分岐)).toBe(0);
    expect(result.events).toHaveLength(1);
  });

  it("respects KOJO disabled and frozen targets", () => {
    const ctx = command(300, -2);
    ctx.state.disabledKojo = { 1: true };
    expect(resolvePersonalDecision(ctx)).toBeUndefined();
    delete ctx.state.disabledKojo;
    ctx.state.flagStore[FLAG_ID.時間停止] = 1;
    expect(resolvePersonalDecision(ctx)).toBeUndefined();
  });

  it("keeps authors' refusal separate from the main command", () => {
    const r = talk({ ...command(300, -2), dialogueRouter: scripted(-2, { lines: prelude }) }, 0);
    expect(r.outcome).toBe("noop");
    expect(r.state.time.tickValue).toBe(0);
    expect(r.state.master.state.EXP[EXP_ID.会話経験]).toBeUndefined();
    expect(r.events.flatMap(e => e.kind === "DIALOGUE_LINE" ? [e.text] : [])).toEqual(["事前口上"]);
  });

  it("retains the great trust roll but marks an education mismatch before SOURCE", () => {
    const ctx = command(300, 1);
    ctx.state.charas[1]!.state.ABL[ABL_ID.教養] = 4;
    const r = talk(ctx, 3);
    expect(getTflag(r.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-2);
    expect(getTflag(r.state, TFLAG_ID.信頼度管理)).toBe(1);
    expect(r.state.master.state.EXP[EXP_ID.会話経験]).toBe(2);
    expect(r.state.charas[1]!.state.TCVAR[TCVAR_ID.会話累計]).toBe(65);
  });

  it("keeps the accumulated conversation lock until fully rested, including legacy saves", () => {
    const ctx = command(300, 0);
    const r = talk(ctx, 0);
    const counters = r.state.charas[1]!.state.TCVAR;
    expect(counters[TCVAR_ID.会話累計]).toBe(115);
    expect(counters[TCVAR_ID.会話不能]).toBe(1);
    const failed = talk({ ...ctx, state: r.state }, 0);
    expect(failed.state.master.state.EXP[EXP_ID.会話経験]).toBe(2);
    expect(failed.state.master.state.BASE[BASE_ID.気力]).toBe(1880);
    expect(getTflag(failed.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-1);
    advanceTimeTicks(r.state, 114);
    expect(counters[TCVAR_ID.会話不能]).toBe(1);
    advanceTimeTicks(r.state, 1);
    expect(counters[TCVAR_ID.会話不能]).toBe(0);
    counters[TCVAR_ID.会話累計] = 100000;
    advanceTimeTicks(r.state, 225);
    expect(counters[TCVAR_ID.会話不能]).toBe(0);
    expect(counters[TCVAR_ID.会話累計]).toBe(0);
  });

  it("halves the conversation increment and gives each dating participant experience", () => {
    const ctx = command(300, 1);
    ctx.state.flagStore[FLAG_ID.デート相手] = 1;
    const r = talk(ctx, 0);
    expect(r.state.master.state.EXP[EXP_ID.約會経験]).toBe(2);
    expect(r.state.charas[1]!.state.EXP[EXP_ID.約會経験]).toBe(2);
    expect(r.state.charas[1]!.state.TCVAR[TCVAR_ID.会話累計]).toBe(77);
  });

  it("distinguishes an invited guest's rating from the selected speaker's result", () => {
    const ctx = command(415, 1);
    for (const id of [2, 3]) ctx.state.charas[id] = {
      charaNum: id, callName: "客" + id, location: ctx.state.master.location, state: emptyCharaSlotState(),
    };
    ctx.state.dish = seedDish({ type: "主食", name: "米饭", basepoint: 500 });
    const checked: number[] = [], reacted: number[][] = [];
    const router: DialogueRouter = {
      resolveSuccessKojoDetailed(id, no, st, rng) {
        checked.push(id);
        return scripted(id === 1 ? 1 : id === 2 ? -1 : -2).resolveSuccessKojoDetailed!(id, no, st, rng);
      },
      collect(id, no, st) {
        expect(no).toBe(415);
        expect(st.dish?.name).toBe("米饭");
        reacted.push([id, getTflag(st, TFLAG_ID.口上によるCOM成否判定), getTflag(st, TFLAG_ID.SELECTCOM的分岐)]);
        return [{ text: "客人" + id, form: "PRINTFORMW" }];
      },
    };
    const r = serveMealHandlerEntry.handler({
      ...ctx, rng: { ...ctx.rng, int: () => 0 }, dialogueRouter: router, promptAnswer: yesNoAnswer(false),
    });
    expect(checked).toEqual([1, 2, 3]);
    // A forced score of 700 is still below the 750 threshold for an ecstatic reaction.
    expect(reacted).toEqual([[2, -1, -1], [1, 1, 0]]);
    expect(r.state.charas[2]!.state.TCVAR[TCVAR_ID.料理評価値]).toBe(300);
    expect(r.state.charas[1]!.state.TCVAR[TCVAR_ID.料理評価値]).toBe(700);
    expect(r.state.charas[3]!.state.TCVAR[TCVAR_ID.料理評価値]).toBe(0);
    expect(getTflag(r.state, TFLAG_ID.口上によるCOM成否判定)).toBe(1);
    expect(r.state.dish).toBeFalsy();
    expect(r.state.time.tickValue).toBe(40);
  });

  it("only consults the listener after the drink selection, and a refusal spends nothing", () => {
    const ctx = command(332, -1);
    ctx.state.items = { 51: 1 };
    let seen = 0;
    const router: DialogueRouter = {
      ...scripted(-1),
      resolveSuccessKojoDetailed(id, no, st, rng) {
        seen++;
        expect(getTflag(st, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(51);
        return scripted(-1).resolveSuccessKojoDetailed!(id, no, st, rng);
      },
    };
    serveDrinkHandlerEntry.handler({ ...ctx, promptAnswer: pickOneAnswer(53), dialogueRouter: router });
    expect(seen).toBe(0);
    const r = serveDrinkHandlerEntry.handler({ ...ctx, promptAnswer: pickOneAnswer(51), dialogueRouter: router });
    expect(seen).toBe(1);
    expect(getTflag(r.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-5);
    expect(r.state.items?.[51]).toBe(1);
    expect(r.state.time.tickValue).toBe(0);
    expect(r.state.charas[1]!.state.BASE[BASE_ID.酒気]).toBeUndefined();
  });

  it("a script can veto a confession but cannot unilaterally grant a relationship", () => {
    const ctx = command(352, 1);
    const yes = { ...ctx, promptAnswer: yesNoAnswer(true) };
    expect(confession352HandlerEntry.handler(yes).state.charas[1]!.state.TALENT[TALENT_ID.恋人] ?? 0).toBe(0);
    const t = ctx.state.charas[1]!.state;
    t.CFLAG[CFLAG_ID.好感度] = 60000;
    t.TALENT[TALENT_ID.恋慕] = 5;
    const accepted = confession352HandlerEntry.handler(yes);
    expect(getTflag(accepted.state, TFLAG_ID.SELECTCOM的分岐)).toBe(1);
    expect(accepted.state.time.tickValue).toBe(1);
    const veto = confession352HandlerEntry.handler({ ...yes, dialogueRouter: scripted(-2) });
    expect(veto.state.charas[1]!.state.TALENT[TALENT_ID.恋人] ?? 0).toBe(0);
    expect(veto.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBe(60000);
    const cancelled = confession352HandlerEntry.handler({ ...yes, promptAnswer: yesNoAnswer(false) });
    expect(cancelled.state.time.tickValue).toBe(0);
    expect(getTflag(cancelled.state, TFLAG_ID.口上によるCOM成否判定)).toBe(0);
  });
});

describe.each(["working", "guest room"])("COM356 resolver while %s", situation => {
  function attempt(mode: "off" | "presentation" | "agent", code: 1 | -1) {
    const ctx = command(356, code);
    const state = ctx.state;
    const target = state.charas[1]!;
    state.money = 500;
    target.state.CFLAG[CFLAG_ID.既成事実] = 1 << 1;
    // Force the normal rule to disagree with the proposed personal result.
    target.state.ABL[ABL_ID.露出癖] = code === 1 ? 0 : 5;
    if (situation === "working") {
      target.state.CFLAG[CFLAG_ID.行动] = 5;
      target.state.CFLAG[CFLAG_ID.职种] = JOB_ID.教養;
    } else {
      state.master.location = target.location = OMANEKI_PLACE;
    }
    state.aiPresentationActive = mode === "presentation";
    if (mode === "agent") state.agentRuntime = { settings: { masterEnabled: true } } as typeof state.agentRuntime;
    const author = scripted(code, { lines: prelude });
    let calls = 0;
    const result = resolveCommand(mockIssueCommandIntent(0, 356, undefined, 1), state, {
      rng: ctx.rng, now: ctx.now, catalog, counterEnabled: false,
      dialogueRouter: {
        ...author,
        resolveSuccessKojoDetailed(...args) {
          calls++;
          return author.resolveSuccessKojoDetailed!(...args);
        },
      },
    });
    expect(result.events.some(e => e.kind === "DIALOGUE_LINE" && e.text === "事前口上")).toBe(false);
    expect(getTflag(result.state, TFLAG_ID.口上によるCOM成否判定)).toBe(0);
    return { calls, result };
  }

  it("blocks before consulting SUCCESS or spending resources offline", () => {
    const { calls, result } = attempt("off", 1);
    expect(result.outcome).toBe("blocked");
    expect(calls).toBe(0);
    const { state } = result;
    expect(state.money).toBe(500);
    expect(state.time.tickValue).toBe(0);
    for (const slot of [state.master, state.charas[1]!]) {
      expect(slot.state.BASE[BASE_ID.体力]).toBe(2000);
      expect(slot.state.BASE[BASE_ID.気力]).toBe(2000);
      expect(slot.state.CFLAG[CFLAG_ID.诶嘿嘿] ?? 0).toBe(0);
    }
    expect(state.flagStore[FLAG_ID.潜伏] ?? 0).toBe(0);
    expect(state.master.state.BASE[BASE_ID.潜伏率] ?? 0).toBe(0);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.潜伏状態] ?? 0).toBe(0);
  });

  it.each(["presentation", "agent"] as const)("keeps modern eligibility and ignores forced results in %s", mode => {
    const refused = attempt(mode, 1).result;
    expect(refused.outcome).toBe("noop");
    expect(refused.state.time.tickValue).toBe(5);
    expect(refused.state.flagStore[FLAG_ID.潜伏] ?? 0).toBe(0);
    const entered = attempt(mode, -1).result;
    expect(entered.outcome).toBe("ok");
    expect(entered.state.time.tickValue).toBe(5);
    expect((entered.state.flagStore[FLAG_ID.潜伏] ?? 0) & 1).toBe(1);
    expect(entered.state.master.state.BASE[BASE_ID.潜伏率]).toBe(100);
  });
});
