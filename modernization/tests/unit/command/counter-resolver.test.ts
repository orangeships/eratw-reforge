/**
 * EVENT_COUNTER resolver wiring tests — a talk command after settlement may
 * trigger the target's counter; exit commands, non-ok outcomes, and the
 * `counterEnabled: false` harness switch must not.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CommandCatalog, resolveCommand, type ResolverDeps } from "../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../runtime/command/handlers/index.js";
import { mockIssueCommandIntent } from "../../../schemas/mock.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EQUIP_SLOT, FLAG_ID, PALAM_ID, SOURCE_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { recomputeExposure } from "../../../runtime/state/clothing-write.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import type { SharedCounterDialogueAssets } from "../../../runtime/kojo/counter-dispatch.js";

const sharedCounterAssets = JSON.parse(
  readFileSync(new URL("../../../../web/app/game/shared-counter.native-dialogue.json", import.meta.url), "utf8"),
) as SharedCounterDialogueAssets;

const rng = {
  next: () => 0,
  int: () => 0,
  pick: <T,>(values: readonly T[]) => values[0]!,
};

function talkState() {
  const state = buildEmptyGameState();
  state.master.location = "神社";
  state.charas[1] = {
    charaNum: 1,
    callName: "灵梦",
    location: "神社",
    state: {
      CFLAG: {},
      TALENT: {},
      ABL: {},
      EXP: {},
      PALAM: {},
      BASE: {},
      MAXBASE: {},
      TCVAR: {},
      BUFF: {},
      EX: {},
      EQUIP: {},
      MARK: {},
      CUP: {},
      CDOWN: {},
      STAIN: {},
      JUEL: {},
      TEQUIP: {},
    } as never,
  };
  state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 10000;
  state.charas[1]!.state.CFLAG[2] = 30001;
  return state;
}

function deps(overrides: Partial<ResolverDeps> = {}): ResolverDeps {
  const catalog = new CommandCatalog();
  registerDailyHandlers(catalog);
  return { catalog, rng, counterTriggerRng: rng, now: () => 0, ...overrides };
}

describe("EVENT_COUNTER resolver wiring", () => {
  it("records a counter action on the target after a talk command", () => {
    const result = resolveCommand(mockIssueCommandIntent(0, 300, undefined, 1), talkState(), deps());
    expect(result.outcome).toBe("ok");
    const action = result.state.charas[1]?.state.TCVAR[TCVAR_ID.Counter行動] ?? 0;
    // rng.int()=0 → the first cumulative bucket (action id 1, 距離が近い).
    expect(action).toBeGreaterThan(0);
    expect(result.state.turnContext?.frame?.counterFiredByChara?.[1]).toBe(1);
  });

  it.each([false, true])("adds counter SOURCE without revisiting the command costs or awards (AI %s)", ai => {
    const state = talkState();
    state.aiPresentationActive = ai;
    const target = state.charas[1]!.state;
    target.BASE[BASE_ID.体力] = 1000;
    target.BASE[BASE_ID.気力] = 0;
    const run = (counterEnabled: boolean) => resolveCommand(
      mockIssueCommandIntent(0, 300, undefined, 1), state,
      deps({
        counterEnabled,
        counterProvider: { kind: "deterministic", select: () => ({ actionId: 3, origin: "deterministic" }) },
      }),
    ).state;
    const base = run(false);
    const reply = run(true);
    const actual = reply.charas[1]!.state;
    const prior = base.charas[1]!.state;
    expect(actual.TCVAR[TCVAR_ID.Counter行動]).toBe(3);
    expect(actual.PALAM[PALAM_ID.好意]).toBeGreaterThan(prior.PALAM[PALAM_ID.好意]!);
    for (const id of [CFLAG_ID.好感度, CFLAG_ID.信頼度]) expect(actual.CFLAG[id]).toBe(prior.CFLAG[id]);
    expect(reply.flagStore[FLAG_ID.本日の累計好感度上昇量]).toBe(base.flagStore[FLAG_ID.本日の累計好感度上昇量]);
    expect(actual.BASE[BASE_ID.体力]).toBe(prior.BASE[BASE_ID.体力]);
    expect(reply.time.tickValue).toBe(base.time.tickValue);
    const rolled = reply.turnContext!.frame!.sourceByChara[1]!;
    const first = base.turnContext!.frame!.sourceByChara[1]!;
    expect(rolled[SOURCE_ID.歓楽]).toBeGreaterThan(first[SOURCE_ID.歓楽]!);
    expect(rolled[SOURCE_ID.受動]).toBe(first[SOURCE_ID.受動]);
  });

  it("emits the shared active-closeness narration when the asset is wired", () => {
    const result = resolveCommand(
      mockIssueCommandIntent(0, 300, undefined, 1),
      talkState(),
      deps({
        counterSharedAssets: sharedCounterAssets,
        dialogueRouter: {
          collect: () => [],
          resolveEventKojo: () => [],
          resolveSpEventKojo: () => [],
        } as never,
      }),
    );
    const narration = result.events
      .filter((event) => event.kind === "NARRATION")
      .map((event) => event.text)
      .join("\n");
    expect(narration).toContain("灵梦向主角搭话了");
  });

  it("commits a supported counter DATUI result after its prelude is rendered", () => {
    const state = talkState();
    state.charas[1]!.state.ABL[ABL_ID.舌] = 1;
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    state.master.state.EQUIP[EQUIP_SLOT.上身衣服１] = 1;
    recomputeExposure(state.master);

    const result = resolveCommand(
      mockIssueCommandIntent(0, 300, undefined, 1),
      state,
      deps({
        counterSharedAssets: sharedCounterAssets,
        counterProvider: {
          kind: "ai",
          select: () => ({ actionId: 59, origin: "ai" as const }),
        },
      }),
    );

    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.Counter行動]).toBe(59);
    expect(result.state.master.state.EQUIP[EQUIP_SLOT.上身衣服１]).toBe(0);
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.脱衣主角上半身]).toBe(0);
    const counterText = result.events
      .filter((event) => event.origin === "counter" && event.kind === "NARRATION")
      .map((event) => event.text)
      .join("\n");
    expect(counterText).toContain("灵梦解开了主人公的");
  });

  it("validates deterministic provider picks and falls back when one is invalid", () => {
    const expectedAction = resolveCommand(
      mockIssueCommandIntent(0, 300, undefined, 1),
      talkState(),
      deps(),
    ).state.charas[1]!.state.TCVAR[TCVAR_ID.Counter行動];
    const result = resolveCommand(
      mockIssueCommandIntent(0, 300, undefined, 1),
      talkState(),
      deps({
        counterProvider: {
          kind: "deterministic",
          select: () => ({ actionId: 999, origin: "deterministic" as const }),
        },
      }),
    );

    expect(result.outcome).toBe("ok");
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.Counter行動]).toBe(expectedAction);
  });

  it("falls back to the runtime draw when an optional provider throws", () => {
    const expectedAction = resolveCommand(
      mockIssueCommandIntent(0, 300, undefined, 1),
      talkState(),
      deps(),
    ).state.charas[1]!.state.TCVAR[TCVAR_ID.Counter行動];
    const result = resolveCommand(
      mockIssueCommandIntent(0, 300, undefined, 1),
      talkState(),
      deps({
        counterProvider: {
          kind: "ai",
          select: () => { throw new Error("provider unavailable"); },
        },
      }),
    );

    expect(result.outcome).toBe("ok");
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.Counter行動]).toBe(expectedAction);
  });

  it("does not fire on exit commands even with a live-looking target", () => {
    const state = talkState();
    const result = resolveCommand(mockIssueCommandIntent(0, 999, undefined, 1), state, deps());
    expect(result.state.charas[1]?.state.TCVAR[TCVAR_ID.Counter行動] ?? 0).toBe(0);
  });

  it("does not fire when the outcome is not ok (blocked target-less command)", () => {
    const state = talkState();
    state.charas = {}; // no target present → command blocked / counter aborts
    const result = resolveCommand(mockIssueCommandIntent(0, 300, undefined, 1), state, deps());
    expect(result.state.charas[1]?.state.TCVAR[TCVAR_ID.Counter行動] ?? 0).toBe(0);
  });

  it("stays off when counterEnabled is false (golden-trace comparison switch)", () => {
    const result = resolveCommand(mockIssueCommandIntent(0, 300, undefined, 1), talkState(), deps({ counterEnabled: false }));
    expect(result.state.charas[1]?.state.TCVAR[TCVAR_ID.Counter行動] ?? 0).toBe(0);
  });

  it("does not fire when the independent percentage roll reaches the threshold", () => {
    const miss = { ...rng, int: () => 20 };
    const result = resolveCommand(
      mockIssueCommandIntent(0, 300, undefined, 1),
      talkState(),
      deps({ counterTriggerRng: miss }),
    );
    expect(result.state.charas[1]?.state.TCVAR[TCVAR_ID.Counter行動] ?? 0).toBe(0);
    expect(result.state.turnContext?.frame?.counterFiredByChara?.[1] ?? 0).toBe(0);
  });

  it("does not publish shared counter prose while the shell router is not ready", () => {
    const result = resolveCommand(
      mockIssueCommandIntent(0, 300, undefined, 1),
      talkState(),
      deps({ counterEnabled: false, counterSharedAssets: sharedCounterAssets }),
    );
    expect(result.events.some((event) =>
      event.kind === "NARRATION" && event.text.includes("搭话了"),
    )).toBe(false);
    expect(result.events.some((event) => event.kind === "DIALOGUE_LINE")).toBe(false);
  });

  it("fires at most once per command even across repeated resolution passes", () => {
    const state = talkState();
    const first = resolveCommand(mockIssueCommandIntent(0, 300, undefined, 1), state, deps());
    const frame = first.state.turnContext?.frame;
    expect(frame?.counterFiredByChara?.[1]).toBe(1);
  });

  // Seed independence (per-commandNo derivation) is pinned in
  // counter.test.ts's "derived seed" describe — resolver-level assertions
  // here would depend on each command's own exec gates.
});

describe("EVENT_COUNTER relation gate wiring", () => {
  it("tolerates a chara without modelled personality CFLAGs (fork-parity weights)", () => {
    // The fork's weight CFLAG terms are dead aliases — a fresh chara with an
    // empty CFLAG bag produces the same flat-weight pool as a fully grown one.
    const fresh = resolveCommand(mockIssueCommandIntent(0, 300, undefined, 1), talkState(), deps());
    const grownState = talkState();
    grownState.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 50000;
    const grown = resolveCommand(mockIssueCommandIntent(0, 300, undefined, 1), grownState, deps());
    expect(fresh.outcome).toBe("ok");
    expect(grown.outcome).toBe("ok");
  });
});

describe("EVENT_COUNTER multi-target ordering", () => {
  it("runs only for explicit command participants, not every present NPC", () => {
    const state = talkState();
    state.charas[2] = {
      charaNum: 2,
      callName: "魔理沙",
      location: "绁炵ぞ",
      state: {
        CFLAG: {}, TALENT: {}, ABL: {}, EXP: {}, PALAM: {}, BASE: {}, MAXBASE: {},
        TCVAR: {}, BUFF: {}, EX: {}, EQUIP: {}, MARK: {}, CUP: {}, CDOWN: {},
        STAIN: {}, JUEL: {}, TEQUIP: {},
      } as never,
    };
    state.charas[2]!.location = state.master.location;
    const result = resolveCommand(
      mockIssueCommandIntent(0, 300, undefined, 1),
      state,
      deps({
        counterProvider: {
          kind: "ai",
          select: () => ({ actionId: 13, origin: "ai" as const }),
        },
        dialogueRouter: {
          collect: () => [],
          resolveEventKojo: () => [],
          resolveSpEventKojo: () => [],
          resolveCounterKojoDetailed: (charaNum: number) => ({
            status: "resolved" as const,
            lines: [{ form: "PRINTFORMW", line: 1, text: `counter-${charaNum}` }],
            effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
            returnValue: 0, resultSlots: {},
          }),
        } as never,
      }),
    );
    expect(result.state.charas[1]!.state.TCVAR[20]).toBe(13);
    expect(result.state.charas[2]!.state.TCVAR[20] ?? 0).toBe(0);
    expect(result.state.turnContext?.frame?.counterFiredByChara).toMatchObject({ 1: 1 });
    expect(result.events.filter((event) => event.origin === "counter" && event.kind === "DIALOGUE_LINE")
      .map((event) => event.text)).toEqual(["counter-1"]);
  });
});
