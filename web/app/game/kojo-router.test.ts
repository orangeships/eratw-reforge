import { describe, it, expect } from "vitest";
import { createBrowserKojoRouter, type BrowserKojoBundle } from "./kojo-router";
import {
  applyKojoEffects,
  emptyCharaSlotState,
  type GameState,
} from "../../../modernization/runtime";
import { CFLAG_ID, FLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { setTflag, TFLAG_ID } from "../../../modernization/runtime/state/tflag.js";
import type { KojoNode } from "../../../modernization/runtime/kojo/types.js";
import type { Rng } from "../../../modernization/runtime/command/types.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock.js";

const rng: Rng = {
  next: () => 0,
  int: () => 0,
  pick: (arr) => arr[0]!,
};

const node = (text: string): KojoNode => ({
  type: "lines",
  lines: [{ form: "PRINTFORMW", line: 1, text }],
});

const returnNode = (value: number): KojoNode => ({
  type: "return",
  value: { kind: "number", value },
  line: 1,
});

const bundle: BrowserKojoBundle = {
  byChara: {
    1: {
      byCommand: { 300: node("command") },
      byScom: { 300: node("derived-command") },
      byEventArm: { 2: node("event") },
      byDailyEvent: { 2: node("daily") },
      bySpEvent: { 4: node("sp") },
      byDayEventCondition: {
        type: "if",
        arms: [
          {
            predicate: {
              kind: "string_arg_compare",
              index: 0,
              op: "==",
              expected: "day",
            },
            body: returnNode(1),
          },
          { predicate: { kind: "always" }, body: returnNode(-1) },
        ],
      },
      byIraiBlocked: {
        type: "if",
        arms: [
          {
            predicate: { kind: "arg_eq", index: 0, value: 14 },
            body: returnNode(1),
          },
          { predicate: { kind: "always" }, body: returnNode(0) },
        ],
      },
      byMark: {
        type: "if",
        arms: [
          {
            predicate: {
              kind: "var_eq",
              ns: "TFLAG",
              scope: "GLOBAL",
              id: 21,
              value: 2,
            },
            body: node("mark-2"),
          },
          {
            predicate: {
              kind: "var_eq",
              ns: "TFLAG",
              scope: "GLOBAL",
              id: 23,
              value: 2,
            },
            body: node("pleasure-mark-2"),
          },
        ],
      },
    },
  },
};

const variantBundle: BrowserKojoBundle = {
  byChara: {
    1: {
      callName: "灵梦",
      variantId: "0",
      label: "默认灵梦",
      defaultVariantId: "0",
      byCommand: { 300: node("default-command") },
      variants: {
        "0": {
          variantId: "0",
          label: "默认灵梦",
          byCommand: { 300: node("default-command") },
          byEventArm: { 2: node("default-event") },
          byDailyEvent: { 2: node("default-daily") },
          bySpEvent: { 4: node("default-sp") },
        },
        "2": {
          variantId: "2",
          variantCode: "2",
          label: "灵梦-少女之梦",
          byCommand: { 300: node("variant-command") },
          byEventArm: { 2: node("variant-event") },
          byDailyEvent: { 2: node("variant-daily") },
          bySpEvent: { 4: node("variant-sp") },
        },
      },
    },
  },
};

function state(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社:自室", state: emptyCharaSlotState() },
    charas: {
      1: { charaNum: 1, callName: "灵梦", location: "神社:居間", state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("createBrowserKojoRouter", () => {
  it("exposes the selected UPDATE_K body as an interactive Browser route", () => {
    const updateBundle: BrowserKojoBundle = {
      byChara: {
        1: {
          byCommand: {},
          byUpdate: {
            type: "seq",
            children: [
              node("opening"),
              {
                type: "choice",
                line: 2,
                options: [
                  { label: "采用设定", value: "1", body: node("accepted") },
                  { label: "保持原样", value: "0", body: node("unchanged") },
                ],
              },
            ],
          },
        },
      },
    };
    const router = createBrowserKojoRouter(updateBundle);
    const source = state();

    expect(router.hasUpdateKojo?.(1, source)).toBe(true);
    const paused = router.resolveUpdateKojoInteractive!(1, source, rng, []);
    expect(paused.status).toBe("resolved");
    expect(paused.lines.map((line) => line.text)).toEqual(["opening"]);
    expect(paused.pending?.options.map((option) => option.label)).toEqual([
      "采用设定",
      "保持原样",
    ]);
    expect(router.resolveUpdateKojoInteractive!(1, source, rng, [0]).lines.map((line) => line.text))
      .toEqual(["opening", "accepted"]);

    source.disabledKojo = { 1: true };
    expect(router.hasUpdateKojo?.(1, source)).toBe(false);
    expect(router.resolveUpdateKojoInteractive!(1, source, rng, []).status).toBe("gated");
  });

  it("does not list a return-only UPDATE_K placeholder as initialization work", () => {
    const placeholderBundle: BrowserKojoBundle = {
      byChara: {
        1: {
          byCommand: {},
          byUpdate: {
            type: "seq",
            children: [
              { type: "local-set", target: { kind: "slot", index: 0 }, op: "set", value: { kind: "number", value: 1 }, line: 1 },
              { type: "return", value: { kind: "number", value: 1 }, line: 2 },
            ],
          },
        },
      },
    };

    expect(createBrowserKojoRouter(placeholderBundle).hasUpdateKojo?.(1, state())).toBe(false);
  });

  it("collects command/event/daily/sp-event lines when ANATA route is active", () => {
    const router = createBrowserKojoRouter(bundle);
    const s = state();
    expect(router.collect(1, 300, s, rng).map((l) => l.text)).toEqual(["command"]);
    expect(router.resolveEventKojo(1, 2, s, rng).map((l) => l.text)).toEqual(["event"]);
    expect(router.resolveDailyKojo?.(1, 2, s, rng).map((l) => l.text)).toEqual(["daily"]);
    expect(router.resolveSpEventKojo(1, 4, s, rng).map((l) => l.text)).toEqual(["sp"]);
  });

  it("passes the bundle name resolver into first-meeting helper evaluation", () => {
    const encounterBundle: BrowserKojoBundle = {
      byChara: {
        60: {
          callName: "帕露西",
          byCommand: {},
          byEncounter: {
            type: "effect",
            effect: {
              kind: "set",
              target: { ns: "CFLAG", scope: "TARGET", id: 1003 },
              value: {
                kind: "function-call-stub",
                name: "THINKS_IS_VIRGIN",
                args: ["[[帕露西]]"],
              },
              line: 1,
            },
          },
        },
      },
    };
    const router = createBrowserKojoRouter(encounterBundle);
    const s = state();
    // Keep the save slot sparse: the real call name is supplied by the
    // generated bundle, which is the Browser equivalent of KojoCache's
    // nameResolver option.
    s.charas[60] = { charaNum: 60, location: "旧都:大街", state: emptyCharaSlotState() };

    const result = router.resolveEncounterKojoDetailed!(60, s, rng);
    expect(result.status).toBe("resolved");
    expect(result.unsupportedEffects).toEqual([]);
  });

  it("selects COM versus SCOM from the canonical derived-command TFLAG", () => {
    const router = createBrowserKojoRouter(bundle);
    const ordinary = state();
    expect(router.collect(1, 300, ordinary, rng).map((l) => l.text)).toEqual(["command"]);

    const derived = state();
    setTflag(derived, TFLAG_ID.派生コマンド, 300);
    expect(router.collect(1, 300, derived, rng).map((l) => l.text)).toEqual(["derived-command"]);
  });

  it("evaluates DAYEVENT_COND with numeric ARG and string ARGS bindings", () => {
    const router = createBrowserKojoRouter(bundle);
    const s = state();
    expect(router.resolveDayEventCondition?.(1, "day", 0, s, rng).returnValue).toBe(1);
    expect(router.resolveDayEventCondition?.(1, "night", 0, s, rng).returnValue).toBe(-1);
    s.disabledKojo = { 1: true };
    expect(router.resolveDayEventCondition?.(1, "night", 0, s, rng).status).toBe("gated");
  });

  it("uses the live role for shared commission scenes and rejects unknown roles", () => {
    const irai = { "id:14": { "*": { before: {
      type: "if",
      arms: [
        { predicate: { kind: "system_var_compare", left: "ROLE", op: "==", right: '"CLIENT"' }, body: node("委托人") },
        { predicate: { kind: "always" }, body: node("参与人") },
      ],
    } as KojoNode } } };
    const router = createBrowserKojoRouter({ byChara: { 1: { ...bundle.byChara["1"]!, byIrai: irai } } });
    const resolve = (role: string) => router.resolveIraiKojoDetailed!(1, role, "before", 1014, state(), rng);
    expect(resolve("CLIENT").lines[0]?.text).toBe("委托人");
    expect(resolve("TARGET").lines[0]?.text).toBe("参与人");
    expect(resolve("UNKNOWN")).toMatchObject({ status: "unsupported", lines: [], effects: [] });
  });

  it("evaluates IRAI_BLOCKED with the local request id", () => {
    const router = createBrowserKojoRouter(bundle);
    const s = state();
    expect(router.resolveIraiBlocked?.(1, 14, s, rng).returnValue).toBe(1);
    expect(router.resolveIraiBlocked?.(1, 13, s, rng).returnValue).toBe(0);
  });

  it("binds rebellion mark level in a scoped TFLAG context", () => {
    const router = createBrowserKojoRouter(bundle);
    const s = state();
    expect(router.resolveMarkKojo?.(1, 2, s, rng).map((line) => line.text))
      .toEqual(["mark-2"]);
    expect(router.resolveMarkKojo?.(1, 1, s, rng)).toEqual([]);
    expect(router.resolveMarkKojo?.(1, 2, s, rng, 1).map((line) => line.text))
      .toEqual(["pleasure-mark-2"]);
    expect(s.turnContext).toBeUndefined();
  });

  it("suppresses all three entrypoints for a disabled kojo pack", () => {
    const router = createBrowserKojoRouter(bundle);
    const s = state();
    s.disabledKojo = { 1: true };
    expect(router.collect(1, 300, s, rng)).toEqual([]);
    expect(router.resolveEventKojo(1, 2, s, rng)).toEqual([]);
    expect(router.resolveDailyKojo?.(1, 2, s, rng)).toEqual([]);
    expect(router.resolveSpEventKojo(1, 4, s, rng)).toEqual([]);
  });

  it("suppresses roleplay mode unless the target declares support", () => {
    const router = createBrowserKojoRouter(bundle);
    const s = state();
    s.flagStore[FLAG_ID.扮演] = 60;
    expect(router.collect(1, 300, s, rng)).toEqual([]);

    s.charas[1]!.state.CFLAG[CFLAG_ID.扮演口上有] = 1;
    expect(router.collect(1, 300, s, rng).map((l) => l.text)).toEqual(["command"]);
  });

  it("routes command/event/daily/sp-event kojo through the selected variant", () => {
    const router = createBrowserKojoRouter(variantBundle);
    const s = state();
    s.selectedKojoVariants = { 1: "2" };
    expect(router.collect(1, 300, s, rng).map((l) => l.text)).toEqual(["variant-command"]);
    expect(router.resolveEventKojo(1, 2, s, rng).map((l) => l.text)).toEqual(["variant-event"]);
    expect(router.resolveDailyKojo?.(1, 2, s, rng).map((l) => l.text)).toEqual(["variant-daily"]);
    expect(router.resolveSpEventKojo(1, 4, s, rng).map((l) => l.text)).toEqual(["variant-sp"]);
  });

  it("falls back to the default variant when the selection is missing or invalid", () => {
    const router = createBrowserKojoRouter(variantBundle);
    const s = state();
    s.selectedKojoVariants = { 1: "not-in-bundle" };
    expect(router.collect(1, 300, s, rng).map((l) => l.text)).toEqual(["default-command"]);
  });

  it("keeps disabledKojo stronger than a selected variant", () => {
    const router = createBrowserKojoRouter(variantBundle);
    const s = state();
    s.selectedKojoVariants = { 1: "2" };
    s.disabledKojo = { 1: true };
    expect(router.collect(1, 300, s, rng)).toEqual([]);
  });

  it("distinguishes missing authored content, gates, and unsupported predicates", () => {
    const unsupportedBundle: BrowserKojoBundle = {
      byChara: {
        1: {
          byCommand: {
            300: {
              type: "if",
              arms: [
                {
                  predicate: { kind: "unknown", raw: "UNSUPPORTED_CUSTOM_HELPER()" },
                  body: node("first"),
                },
              ],
            },
          },
        },
      },
    };
    const router = createBrowserKojoRouter(unsupportedBundle);
    const s = state();
    expect(router.collectDetailed?.(1, 999, s, rng)?.status).toBe("not-authored");
    expect(router.collectDetailed?.(1, 300, s, rng)?.status).toBe("unsupported");
    s.disabledKojo = { 1: true };
    expect(router.collectDetailed?.(1, 300, s, rng)?.status).toBe("gated");
  });

  it("commits FIRSTTIME only through the returned staged effect", () => {
    const firstTimeBundle: BrowserKojoBundle = {
      byChara: {
        1: {
          byCommand: {
            300: {
              type: "if",
              arms: [
                {
                  predicate: { kind: "memory_first", memory: "FIRSTTIME", key: "SELECTCOM" },
                  body: node("first"),
                },
                { predicate: { kind: "always" }, body: node("repeat") },
              ],
            },
          },
        },
      },
    };
    const router = createBrowserKojoRouter(firstTimeBundle);
    const source = state();
    const first = router.collectDetailed!(1, 300, source, rng);
    expect(first.lines.map((line) => line.text)).toEqual(["first"]);
    expect(source.kojoMemory).toBeUndefined();

    const committed = applyKojoEffects(source, first.effects);
    expect(router.collectDetailed!(1, 300, committed, rng).lines.map((line) => line.text))
      .toEqual(["repeat"]);
  });
});
