/**
 * Phase 6A — static-router.test.ts.
 *
 * Pins `resolveKojoNode`'s tree-walking behaviour against the
 * committed Reimu bundle:
 *   - [] for unknown commandNo.
 *   - At game start (TALENT=0, 時間停止=0) the DEFAULT arm fires.
 *   - TALENT:恋人=1 routes to the lover arm (different lines).
 *   - FLAG:時間停止=1 routes to its explicit time-stop arm.
 *   - SELECTCASE RAND:N picks via rng.int.
 *   - Substitution happened at parse time (no %CALLNAME tokens).
 *
 * Uses the small checked-in fixture so CI runs without a local eraTW tree.
 */

import { describe, it, expect, beforeAll } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  resolveKojoNode,
  resolveKojoNodeDetailed,
  resolveKojoFunctionDetailed,
  resolveKojoNodeWithChoices,
  hasActionableKojoNode,
  applyKojoEffects,
  type KojoBundle,
  type DialogueRouter,
  type KojoLine,
  type KojoNode,
} from "../../../runtime/kojo/index.js";
import { loadKojoBundle } from "../../../runtime/kojo/bundle-loader.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EX_ID, FLAG_ID, MARK_ID, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { ensureWeatherState } from "../../../runtime/state/weather-state.js";
import { locationToRoomId, roomIdToLocation } from "../../../runtime/world/room-id-location.js";
import { parsePredicate } from "../../../importer/kojo/parser.js";
import type { Rng } from "../../../runtime/command/index.js";
import { setTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import { SEASON_SPRING } from "../../../runtime/world/calendar.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const bundlePath = path.resolve(here, "../../../../web/app/game/kojo-reimu.bundle.json");

/** Deterministic RNG. */
function stubRng(expectedInt: number): Rng {
  return {
    next: () => 0.5,
    int: (max: number) => Math.min(expectedInt, Math.max(0, max - 1)),
    pick: <T>(arr: readonly T[]) => arr[0]!,
  };
}

function makeState(mut?: (s: GameState) => void): GameState {
  const s: GameState = {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社:居間", state: emptyCharaSlotState() },
    charas: {
      1: { charaNum: 1, location: "神社:居間", state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
  mut?.(s);
  return s;
}

const join = (lines: { text: string }[]): string => lines.map((l) => l.text).join("\n");

/**
 * Thin adapter that implements `DialogueRouter` using `resolveKojoNode`
 * against a loaded `KojoBundle`. Kept here until `KojoCache` (6C)
 * replaces the bundle-loader path entirely.
 */
class BundleRouter implements DialogueRouter {
  constructor(private readonly bundle: KojoBundle) {}

  collect(charaNum: number, commandNo: number, state: Readonly<GameState>, rng: Rng): KojoLine[] {
    const entry = this.bundle.byCommand[commandNo];
    if (!entry?.body) return [];
    return resolveKojoNode(entry.body.body, charaNum, state, rng);
  }
}

describe("resolveKojoNode (tree dispatch)", () => {
  let router: BundleRouter;
  beforeAll(async () => {
    const bundle: KojoBundle = await loadKojoBundle(bundlePath);
    router = new BundleRouter(bundle);
  });

  it("returns [] for unknown commandNo", () => {
    expect(router.collect(1, 999, makeState(), stubRng(0))).toEqual([]);
  });

  it("at game start, キス (312) fires the DEFAULT arm — 灵梦 refuses", () => {
    const lines = router.collect(1, 312, makeState(), stubRng(0));
    expect(lines.length).toBeGreaterThan(0);
    const text = join(lines);
    expect(text).toContain("不行");
    expect(text).not.toContain("时间停止");
  });

  it("TALENT:恋人=1 routes キス (312) to a different (lover) arm", () => {
    const fresh = router.collect(1, 312, makeState(), stubRng(0));
    const lover = router.collect(1, 312, makeState((s) => { s.charas[1]!.state.TALENT[7] = 1; }), stubRng(0));
    expect(lover.length).toBeGreaterThan(0);
    expect(join(lover)).not.toEqual(join(fresh));
    expect(join(lover)).not.toContain("不行");
  });

  it("FLAG:時間停止=1 routes キス (312) to its time-stop arm", () => {
    const ts = router.collect(1, 312, makeState((s) => { s.flagStore[70] = 1; }), stubRng(0));
    expect(join(ts)).toContain("时间停止");
  });

  it("頭撫 (309) at game start fires the default arm", () => {
    const lines = router.collect(1, 309, makeState(), stubRng(0));
    expect(lines.length).toBeGreaterThan(0);
    expect(join(lines)).toMatch(/干什么|别这样|挥开/);
  });

  it("SELECTCASE RAND:N picks via rng.int — different index → different lines", () => {
    const a = router.collect(1, 301, makeState(), stubRng(0));
    const b = router.collect(1, 301, makeState(), stubRng(99));
    expect(a.length).toBeGreaterThan(0);
    expect(join(a)).not.toEqual(join(b));
  });

  it("substituted text contains no %CALLNAME tokens (300 会話)", () => {
    const text = join(router.collect(1, 300, makeState(), stubRng(0)));
    expect(text).not.toContain("%CALLNAME:MASTER%");
    expect(text).not.toContain("%CALLNAME:TARGET%");
  });

  // Real-world regression pin (2026-07-02): the three caller tokens are
  // resolved at emit time against `state.master.callName`, NOT at parse
  // time. Prior to this slice, `build-kojo-bundle.ts` hard-coded
  // `callerName: "主人公"` and `KojoCache.parseFuncFromFile` baked
  // `this.masterName ?? "玩家"` — both leaked the literal even when the
  // player had typed a custom callName in the new-game wizard.
  //
  // These tests pin the state-first behaviour: if the bundle gets
  // rebuilt with a literal caller name baked in, the resolver will still
  // produce token-clean text (catch-all sweep in `substitute()` skips the
  // three caller tokens), but no custom name will appear. The asserts
  // below would FAIL if the literal-baked behaviour were reintroduced
  // and `substituteCallerName` ever became a no-op.
  it("custom state.master.callName flows into resolved KOJO lines", () => {
    const customState = makeState((s) => {
      s.master.callName = "阿求";
    });
    const text = join(router.collect(1, 300, customState, stubRng(0)));
    // The resolved text must contain the player's custom name…
    expect(text).toContain("阿求");
    // …and must NOT leak the default fallback "主角" (which is the runtime
    // emit-time fallback only when `state.master.callName` is unset).
    if (text.includes("%CALLNAME")) {
      // Should never trigger after the static-router rewrite, but lets the
      // assertion message explain WHY a re-introduction of literal baking
      // would break this assertion.
      throw new Error(`raw %CALLNAME token leaked into resolved text: ${text}`);
    }
  });

  it("empty state.master.callName falls back to default (玩家/主角) — never a raw token", () => {
    const text = join(router.collect(1, 300, makeState(), stubRng(0)));
    // No raw token leakage regardless of master callName.
    expect(text).not.toContain("%CALLNAME:MASTER%");
    expect(text).not.toContain("%CALLNAME:PLAYER%");
    expect(text).not.toContain("%CALLNAME:0%");
  });
});

describe("interactive kojo without a preceding line", () => {
  const options = ["看附记", "看后记"].map((label, index) => ({
    label, value: String(index),
    body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, line: 3 + index, text: label.slice(1) }] },
  }));
  const menu = { type: "choice", line: 1, options } satisfies KojoNode;
  const input = { type: "input", line: 2, inputMode: "number", options } satisfies KojoNode;
  const resolve = (node: KojoNode, choices: number[] = []) =>
    resolveKojoNodeWithChoices(node, 1, makeState(), stubRng(0), [], choices);

  it("pauses on a bare menu and emits only the branch explicitly chosen", () => {
    expect(resolve(menu)).toMatchObject({
      status: "resolved", lines: [], effects: [],
      pending: { line: 1, options: [{ label: "看附记" }, { label: "看后记" }] },
    });
    expect(resolve(menu, [1])).toMatchObject({ status: "resolved", pending: null, lines: [{ text: "后记" }] });
  });

  it("retains an input immediately after an answer without inventing a prelude", () => {
    const nested: KojoNode = { type: "choice", line: 1, options: [{ label: "翻页", value: "0", body: input }] };
    expect(resolve(nested, [0])).toMatchObject({
      status: "resolved", lines: [], effects: [],
      pending: { line: 2, inputMode: "number", options: [{ label: "看附记" }, { label: "看后记" }] },
    });
    expect(resolve(nested, [0, 0])).toMatchObject({ lines: [{ text: "附记" }], pending: null });
  });

  it("formats only visible option labels and keeps literal percentages intact", () => {
    const named: KojoNode = { type: "choice", line: 1, options: [
      { label: "%CALLNAME:MASTER%（20%～40%）", value: "0", body: menu },
      { label: "50%", value: "1", body: { type: "lines", lines: [
        { form: "PRINTFORML", line: 3, text: "%UNKNOWN()%" },
      ] } },
    ] };
    expect(resolve(named)).toMatchObject({
      status: "resolved", lines: [], pending: { options: [{ label: "主角（20%～40%）" }, { label: "50%" }] },
    });
    expect(resolve(named, [0])).toMatchObject({ status: "resolved", pending: { line: 1 } });
    expect(resolve(named, [1])).toMatchObject({ status: "unsupported", pending: null, lines: [], effects: [] });
  });

  it("suppresses a malformed choice or input together with its prelude, even on replay", () => {
    for (const node of [menu, input]) {
      const invalid: KojoNode = { type: "seq", children: [
        { type: "lines", lines: [{ form: "PRINTFORML", line: 1, text: "前文" }] },
        { ...node, options: [{ ...options[0]!, label: "%UNKNOWN()%" }] },
      ] };
      for (const answers of [[], [0]]) {
        expect(resolve(invalid, answers)).toMatchObject({
          status: "unsupported", pending: null, lines: [], effects: [],
          diagnostics: [{ code: "unresolved-text", line: node.line }],
        });
      }
    }
  });

  it("keeps a hidden menu gated and drops prompts after unsupported effects or text", () => {
    expect(resolve({ type: "if", arms: [{ predicate: { kind: "never" }, body: menu }] }))
      .toMatchObject({ status: "gated", pending: null, lines: [], effects: [] });
    for (const prefix of [
      { type: "unsupported-effect", reason: "unsupported helper", raw: "CALL UNKNOWN", line: 1 },
      { type: "lines", lines: [{ form: "PRINTFORML", line: 1, text: "%UNKNOWN()%" }] },
    ] satisfies KojoNode[]) {
      expect(resolve({ type: "seq", children: [prefix, menu] }))
        .toMatchObject({ status: "unsupported", pending: null, lines: [], effects: [] });
    }
  });
});

describe("static walk boundaries", () => {
  const points = CFLAG_ID.好感度;
  const change: KojoNode = { type: "effect", effect: {
    kind: "add", target: { ns: "CFLAG", scope: "TARGET", id: points },
    value: { kind: "rand", max: 7 }, line: 4,
  } };
  const answer: KojoNode = { type: "seq", children: [
    change,
    { type: "if", arms: [{
      predicate: { kind: "var_eq", ns: "CFLAG", scope: "TARGET", id: points, value: 6 },
      body: { type: "lines", lines: [{ form: "PRINTFORML", line: 5, text: "已选" }] },
    }] },
  ] };

  it("replays each reached label draw, then only the selected effect and its following guard", () => {
    const menu: KojoNode = { type: "choice", line: 1, options: [
      { label: '%TEXTR(@"甲/乙")%', value: "0", body: { type: "unsupported-effect", reason: "unused", raw: "CALL X", line: 2 } },
      { label: '%TEXTR(@"一/二/三")%', value: "1", body: answer },
    ] };
    const state = makeState();
    const snapshot = structuredClone(state);
    const play = (choices: number[]) => {
      const draws: number[] = [];
      const rng = { ...stubRng(0), int(max: number) { draws.push(max); return max - 1; } };
      return { result: resolveKojoNodeWithChoices(menu, 1, state, rng, [], choices), draws };
    };
    expect(play([])).toMatchObject({ draws: [2, 3], result: {
      status: "resolved", pending: { options: [{ label: "乙" }, { label: "三" }] }, effects: [],
    } });
    expect(play([1])).toMatchObject({ draws: [2, 3, 7], result: {
      status: "resolved", pending: null, lines: [{ text: "已选" }], effects: [{ value: 6 }],
    } });
    expect(play([0])).toMatchObject({ draws: [2, 3], result: {
      status: "unsupported", pending: null, lines: [], effects: [],
    } });
    expect(state).toEqual(snapshot);
  });

  it("checks SUCCESS against unfiltered effects while a normal AI line may read its private draft", () => {
    const state = makeState();
    state.aiPresentationActive = true;
    const snapshot = structuredClone(state);
    expect(resolveKojoNodeWithChoices(answer, 1, state, stubRng(6))).toMatchObject({
      status: "resolved", lines: [{ text: "已选" }], effects: [], pending: null,
    });
    expect(resolveKojoFunctionDetailed(answer, 1, state, stubRng(6), [], { commandSuccess: true }))
      .toMatchObject({ status: "gated", lines: [], effects: [], returnValue: 0, resultSlots: {} });
    expect(resolveKojoNodeDetailed(answer, 1, state, stubRng(6), [], { probeReadonly: true }))
      .toMatchObject({ status: "gated", lines: [], effects: [] });
    expect(state).toEqual(snapshot);
  });
});

describe("resolveKojoNode inline conditionals", () => {
  it("exempts only an entirely empty COM416 scaffold, preserving diagnostics, returns and other commands", () => {
    const end = { type: "return", value: { kind: "number", value: 1 }, line: 5 } as const;
    const node = (predicate: "unknown" | "never", hiddenReturn: boolean): Parameters<typeof resolveKojoNodeDetailed>[0] => ({
      type: "seq", children: [
        { type: "local-set", target: { kind: "slot", index: 0 }, op: "set", value: { kind: "number", value: 0 }, line: 2 },
        { type: "if", arms: [{ predicate: predicate === "unknown" ? { kind: "unknown", raw: "MISSING()" } : { kind: "never" },
          body: { type: "seq", children: hiddenReturn ? [end] : [] } }] },
        end,
      ],
    });
    for (const [tree, expected] of [[node("never", false), "not-authored"], [node("never", true), "gated"],
      [node("unknown", false), "unsupported"]] as const) {
      const detail = resolveKojoNodeDetailed(tree, 1, makeState(), stubRng(0), [], { commandNo: 416 });
      const live = resolveKojoNodeWithChoices(tree, 1, makeState(), stubRng(0), [], [], { commandNo: 416 });
      for (const resolution of [detail, live]) {
        expect(resolution).toMatchObject({ status: expected, lines: [], effects: [] });
        if (expected === "unsupported") expect(resolution.unsupportedPredicates).toContain("unknown-function:MISSING");
      }
    }
    expect(resolveKojoNodeWithChoices(node("never", false), 1, makeState(), stubRng(0), [], [], { commandNo: 300 }).status).toBe("gated");
  });
  it("ignores lines after a terminating UPDATE_K return", () => {
    expect(hasActionableKojoNode({
      type: "seq",
      children: [
        { type: "return", value: { kind: "number", value: 1 }, line: 1 },
        { type: "lines", lines: [{ text: "unreachable", line: 2 }] },
      ],
    })).toBe(false);
  });
  it("renders @ condition ? yes # no @ text without leaking ERB markers", () => {
    const node = {
      type: "lines" as const,
      lines: [
        {
          form: "PRINTFORMW" as const,
          text: "「\\@ TALENT:思慕 ? 往外面转一圈？ # 稍微在室外待一会吧。 \\@」",
          line: 1,
        },
      ],
    };
    const text = join(resolveKojoNode(node, 1, makeState((s) => {
      s.charas[1]!.state.TALENT[TALENT_ID.思慕] = 1;
    }), stubRng(0)));

    expect(text).toContain("往外面转一圈？");
    expect(text).not.toContain("TALENT:思慕");
    expect(text).not.toContain("#");
    expect(text).not.toContain("\\@");
  });

  // Regression (实玩反馈 2026-07-05): 若鹭姬(93) 的初见口上里 `%MASTERNAME:93%` 直接
  // 当主角名用 (COMMON.ERB:3239 默认空; KOJO_OPTION 改称呼菜单未建模)。旧 substitute
  // 把未知 `%…%` 兜底成 `[MASTERNAME:93]` 原样显示在屏幕上 → 玩家看到「你是叫
  // [MASTERNAME:93]吗?」。现在 emit 期把两种形式都解析成 master.callName。
  it("resolves %MASTERNAME:N% and the baked [MASTERNAME:N] to master.callName", () => {
    const node = {
      type: "lines" as const,
      lines: [
        { form: "PRINTFORML" as const, text: "「你好，请问你是叫%MASTERNAME:93%吗?」", line: 1 },
        { form: "PRINTFORML" as const, text: "「重新认识下，[MASTERNAME:93]吗?我记住了」", line: 2 },
      ],
    };
    const text = join(resolveKojoNode(node, 93, makeState((s) => {
      s.master.callName = "阿求";
    }), stubRng(0)));
    expect(text).toContain("你是叫阿求吗?");
    expect(text).toContain("阿求吗?我记住了");
    expect(text).not.toContain("MASTERNAME");
    expect(text).not.toContain("[");
  });

  it("uses MASTER-scoped ABL comparisons for inline kojo branches", () => {
    const node = {
      type: "lines" as const,
      lines: [
        {
          form: "PRINTFORMW" as const,
          text: "「@ ABL:MASTER:戦闘能力 >= 4 ? 习惯？ # 呃，我也不知道。 @」",
          line: 1,
        },
      ],
    };
    const strong = join(resolveKojoNode(node, 1, makeState((s) => {
      s.master.state.ABL[ABL_ID.战斗能力] = 4;
    }), stubRng(0)));
    const weak = join(resolveKojoNode(node, 1, makeState(), stubRng(0)));

    expect(strong).toContain("习惯？");
    expect(weak).toContain("呃，我也不知道。");
    expect(strong).not.toContain("ABL:MASTER");
    expect(weak).not.toContain("ABL:MASTER");
  });

  // kuchiku-mark-rescue (2026-07-09): before this slice RAW_VAR_REF_RE omitted
  // MARK and only 5 CFLAG aliases were registered, so 5,959 MARK predicate
  // occurrences and ~150+ CFLAG named-ref occurrences silently fell through.
  // These tests pin the recovered branches.
  it("MARK:repr raw predicates now route (5,959-rescue pin)", () => {
    const node = {
      type: "if" as const,
      arms: [
        { predicate: { kind: "unknown" as const, raw: "MARK:3 >= 2" }, body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "hates", line: 1 }] } },
        { predicate: { kind: "always" as const }, body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "calm", line: 2 }] } },
      ],
    };
    const marked = join(resolveKojoNode(node, 1, makeState((s) => { s.charas[1]!.state.MARK ??= {}; s.charas[1]!.state.MARK[3] = 2; }), stubRng(0)));
    const clean = join(resolveKojoNode(node, 1, makeState(), stubRng(0)));
    expect(marked).toBe("hates");
    expect(clean).toBe("calm");
  });

  it("CFLAG:favor raw predicates fire the low-favor branch", () => {
    const node = {
      type: "if" as const,
      arms: [
        { predicate: { kind: "unknown" as const, raw: "CFLAG:2 < 500" }, body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "cold", line: 1 }] } },
        { predicate: { kind: "always" as const }, body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "warm", line: 2 }] } },
      ],
    };
    const cold = join(resolveKojoNode(node, 1, makeState((s) => { s.charas[1]!.state.CFLAG[2] = 100; }), stubRng(0)));
    const warm = join(resolveKojoNode(node, 1, makeState((s) => { s.charas[1]!.state.CFLAG[2] = 60000; }), stubRng(0)));
    expect(cold).toBe("cold");
    expect(warm).toBe("warm");
  });

  it("MARK:3 numeric literal raw predicates (no name alias) still work", () => {
    const node = {
      type: "if" as const,
      arms: [
        { predicate: { kind: "unknown" as const, raw: "MARK:3" }, body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "has", line: 1 }] } },
        { predicate: { kind: "always" as const }, body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "no", line: 2 }] } },
      ],
    };
    const on = join(resolveKojoNode(node, 1, makeState((s) => { s.charas[1]!.state.MARK ??= {}; s.charas[1]!.state.MARK[3] = 1; }), stubRng(0)));
    const off = join(resolveKojoNode(node, 1, makeState(), stubRng(0)));
    expect(on).toBe("has");
    expect(off).toBe("no");
  });

  it("keeps FLAG and TFLAG reads separate when the new store is present", () => {
    const node = {
      type: "if" as const,
      arms: [
        {
          predicate: { kind: "var_eq" as const, ns: "TFLAG" as const, scope: "GLOBAL" as const, id: 193, value: 1 },
          body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "success", line: 1 }] },
        },
        {
          predicate: { kind: "always" as const },
          body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "normal", line: 2 }] },
        },
      ],
    };
    const state = makeState((s) => {
      s.flagStore[193] = 99;
      s.tflagStore = { 193: 1 };
    });
    expect(join(resolveKojoNode(node, 1, state, stubRng(0)))).toBe("success");
  });

  it("never falls back from a missing TFLAG namespace to the same FLAG id", () => {
    const node = {
      type: "if" as const,
      arms: [
        {
          predicate: { kind: "var_eq" as const, ns: "TFLAG" as const, scope: "GLOBAL" as const, id: 193, value: 1 },
          body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "leaked", line: 1 }] },
        },
        {
          predicate: { kind: "always" as const },
          body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "isolated", line: 2 }] },
        },
      ],
    };
    const state = makeState((s) => {
      s.flagStore[193] = 1;
      delete s.tflagStore;
    });
    expect(join(resolveKojoNode(node, 1, state, stubRng(0)))).toBe("isolated");
  });

  it("evaluates the bounded source helpers from authoritative modern state", () => {
    const node = {
      type: "if" as const,
      arms: [
        {
          predicate: parsePredicate(
            "GETBIT(CFLAG:31, 1) && GROUPMATCH(天候, 8, 10, 11, 12) && " +
            "INROOM(CFLAG:MASTER:現在位置) && 充填率(TARGET, 1) > 30",
          ),
          body: {
            type: "lines" as const,
            lines: [{ form: "PRINTFORML" as const, text: "matched", line: 1 }],
          },
        },
        {
          predicate: { kind: "always" as const },
          body: {
            type: "lines" as const,
            lines: [{ form: "PRINTFORML" as const, text: "fallback", line: 2 }],
          },
        },
      ],
    };
    const state = makeState((source) => {
      source.master.location = "神社:居間";
      source.charas[1]!.state.CFLAG[31] = 2;
      source.charas[1]!.state.EX[EX_ID.精液残量] = 300;
      ensureWeatherState(source).gensokyoWeatherSystem.fill(10);
    });
    expect(join(resolveKojoNode(node, 1, state, stubRng(0)))).toBe("matched");

    state.master.location = "神社:境内";
    expect(join(resolveKojoNode(node, 1, state, stubRng(0)))).toBe("fallback");
  });

  it("fails closed when INROOM names an absent slot", () => {
    const node = {
      type: "if" as const,
      arms: [
        {
          predicate: parsePredicate("INROOM(CFLAG:99:現在位置)"),
          body: {
            type: "lines" as const,
            lines: [{ form: "PRINTFORML" as const, text: "invalid", line: 1 }],
          },
        },
        {
          predicate: { kind: "always" as const },
          body: {
            type: "lines" as const,
            lines: [{ form: "PRINTFORML" as const, text: "fallback", line: 2 }],
          },
        },
      ],
    };
    const resolved = resolveKojoNodeDetailed(node, 1, makeState(), stubRng(0));
    expect(resolved.status).toBe("unsupported");
    expect(resolved.lines).toEqual([]);
    expect(resolved.effects).toEqual([]);
    expect(resolved.unsupportedPredicates).toEqual(["INROOM(99:現在位置)"]);
  });

  it("reports unsupported authored predicates instead of conflating them with a gate", () => {
    const node = {
      type: "if" as const,
      arms: [
        {
          predicate: { kind: "unknown" as const, raw: "FIRSTTIME(SELECTCOM)" },
          body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "first", line: 1 }] },
        },
      ],
    };
    expect(resolveKojoNodeDetailed(node, 1, makeState(), stubRng(0))).toEqual({
      status: "unsupported",
      lines: [],
      effects: [],
      unsupportedPredicates: ["FIRSTTIME(SELECTCOM)"],
      unsupportedEffects: [],
      diagnostics: [{ code: "unsupported-predicate", detail: "FIRSTTIME(SELECTCOM)" }],
    });
  });

  it("suppresses ELSE text and effects for an unsupported IF arm", () => {
    const node = {
      type: "if" as const,
      arms: [
        {
          predicate: { kind: "unknown" as const, raw: "UNSUPPORTED_GATE()" },
          body: {
            type: "effect" as const,
            effect: {
              kind: "set" as const,
              target: { ns: "CFLAG" as const, scope: "TARGET" as const, id: 9 },
              value: { kind: "number" as const, value: 7 },
              line: 2,
            },
          },
        },
        {
          predicate: { kind: "always" as const },
          body: {
            type: "seq" as const,
            children: [
              { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "fallback", line: 3 }] },
              {
                type: "effect" as const,
                effect: {
                  kind: "set" as const,
                  target: { ns: "CFLAG" as const, scope: "TARGET" as const, id: 9 },
                  value: { kind: "number" as const, value: 99 },
                  line: 4,
                },
              },
            ],
          },
        },
      ],
    };
    const source = makeState();
    const resolved = resolveKojoNodeDetailed(node, 1, source, stubRng(0));
    expect(resolved.status).toBe("unsupported");
    expect(resolved.lines).toEqual([]);
    expect(resolved.effects).toEqual([]);
    // Task #3: bare `NAME(args...)` predicates re-parse to a
    // `function-call` AST node. Runtime consults the registry; an
    // unregistered name still fails closed with a non-fatal
    // `unknown-function:<name>` diagnostic so the route count stays
    // supported (route-level status is still "unsupported" because
    // diagnostics accumulate).
    expect(resolved.unsupportedPredicates).toEqual([
      "unknown-function:UNSUPPORTED_GATE",
    ]);
    expect(source.charas[1]!.state.CFLAG[9]).toBeUndefined();
  });

  it("suppresses valid-looking lines around an unsupported authored effect", () => {
    const node = {
      type: "seq" as const,
      children: [
        {
          type: "lines" as const,
          lines: [{ form: "PRINTFORML" as const, text: "before", line: 1 }],
        },
        {
          type: "unsupported-effect" as const,
          raw: "LOCAL = UNKNOWN_HELPER()",
          line: 2,
          reason: "unsupported assignment target or expression",
        },
        {
          type: "lines" as const,
          lines: [{ form: "PRINTFORML" as const, text: "after", line: 3 }],
        },
      ],
    };
    const resolved = resolveKojoNodeDetailed(
      node,
      1,
      makeState(),
      stubRng(0),
    );
    expect(resolved.status).toBe("unsupported");
    expect(resolved.lines).toEqual([]);
    expect(resolved.effects).toEqual([]);
    expect(resolved.unsupportedEffects).toEqual([
      "unsupported assignment target or expression: LOCAL = UNKNOWN_HELPER()",
    ]);
  });

  it("dispatches registered function-call predicates instead of treating them as unknown", () => {
    const node = {
      type: "if" as const,
      arms: [
        {
          predicate: { kind: "function-call" as const, name: "RAND", args: ["1"] },
          body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "hit", line: 1 }] },
        },
        {
          predicate: { kind: "always" as const },
          body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "fallback", line: 2 }] },
        },
      ],
    };
    const resolved = resolveKojoNodeDetailed(node, 1, makeState(), stubRng(0));
    expect(resolved.status).toBe("resolved");
    expect(resolved.lines.map((line) => line.text)).toEqual(["fallback"]);
    expect(resolved.unsupportedPredicates).toEqual([]);
  });

  it("keeps resource checks fail-closed unless the caller provides a deterministic probe", () => {
    const node = {
      type: "if" as const,
      arms: [
        {
          predicate: {
            kind: "function-call" as const,
            name: "RM_RESOURCECHECK",
            args: ['"optional_portrait"'],
          },
          body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "resource", line: 1 }] },
        },
        {
          predicate: { kind: "always" as const },
          body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "fallback", line: 2 }] },
        },
      ],
    };

    const closed = resolveKojoNodeDetailed(node, 1, makeState(), stubRng(0));
    expect(closed.status).toBe("unsupported");
    expect(closed.lines).toEqual([]);

    const absent = resolveKojoNodeDetailed(
      node,
      1,
      makeState(),
      stubRng(0),
      [],
      { resourceExists: () => false },
    );
    expect(absent.status).toBe("resolved");
    expect(absent.lines.map((line) => line.text)).toEqual(["fallback"]);
  });

  it("evaluates STRCOUNT through an explicit CSTR host and fails closed when absent", () => {
    const node = {
      type: "if" as const,
      arms: [{
        predicate: {
          kind: "truthy" as const,
          value: {
            kind: "string_count" as const,
            source: { kind: "cstr" as const, subject: { kind: "subject" as const, scope: "TARGET" as const }, key: "history" },
            pattern: { kind: "string" as const, value: "vibrator" },
          },
        },
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "matched", line: 1 }] },
      }],
    };
    const resolved = resolveKojoNodeDetailed(node, 1, makeState(), stubRng(0), [], {
      resolveCstr: (subject, key) => subject === 1 && key === "history" ? "vibrator/vibrator" : null,
    });
    expect(resolved.status).toBe("resolved");
    expect(resolved.lines.map((line) => line.text)).toEqual(["matched"]);

    const absent = resolveKojoNodeDetailed(node, 1, makeState(), stubRng(0));
    expect(absent.status).toBe("unsupported");
    expect(absent.lines).toEqual([]);
    expect(absent.unsupportedPredicates).toEqual(["CSTR:1:history"]);
  });

  it("suppresses the full transcript when any text line is unresolved", () => {
    const node = {
      type: "lines" as const,
      lines: [
        { form: "PRINTFORML" as const, text: "safe", line: 20 },
        {
          form: "PRINTFORML" as const,
          text: "bad %UNKNOWN_HELPER()%",
          line: 21,
        },
      ],
    };
    const resolved = resolveKojoNodeDetailed(
      node,
      1,
      makeState(),
      stubRng(0),
    );
    expect(resolved.status).toBe("unsupported");
    expect(resolved.lines).toEqual([]);
    expect(resolved.effects).toEqual([]);
    expect(resolved.diagnostics).toEqual([
      {
        code: "unresolved-text",
        detail: "unresolved percent formatter token",
        line: 21,
      },
    ]);
  });

  it("rejects unresolved formatter syntax at the final text boundary", () => {
    const node = {
      type: "lines" as const,
      lines: [{ form: "PRINTFORML" as const, text: "未解析：%TEXTR(\"A\",\"B\")%", line: 14 }],
    };
    const resolved = resolveKojoNodeDetailed(node, 1, makeState(), stubRng(0));
    expect(resolved.status).toBe("unsupported");
    expect(resolved.lines).toEqual([]);
    expect(resolved.effects).toEqual([]);
    expect(resolved.diagnostics).toEqual([
      { code: "unresolved-text", detail: "unresolved percent formatter token", line: 14 },
    ]);
  });

  it("renders source-verified TEXTR syntax before final text validation", () => {
    const node = {
      type: "lines" as const,
      lines: [{
        form: "PRINTFORML" as const,
        text: '%TEXTR(@"未选/%CALLNAME:MASTER%和%CALLNAME:TARGET%")%',
        line: 15,
      }],
    };
    const source = makeState((state) => {
      state.master.callName = "主角";
      state.charas[1]!.callName = "灵梦";
    });
    const resolved = resolveKojoNodeDetailed(node, 1, source, stubRng(1));
    expect(resolved.status).toBe("resolved");
    expect(resolved.lines.map((line) => line.text)).toEqual(["主角和灵梦"]);
    expect(resolved.diagnostics).toEqual([]);
  });

  it("coalesces non-breaking PRINTFORM text and resolves known clothing formatters", () => {
    const node = {
      type: "lines" as const,
      lines: [
        { form: "PRINTFORM" as const, text: "掀起%SHOW_BOTTOM(TARGET,1)%", line: 1 },
        { form: "PRINTFORMDW" as const, text: "之后的反应", line: 2 },
      ],
    };
    const resolved = resolveKojoNodeDetailed(node, 1, makeState(), stubRng(0));
    expect(resolved.status).toBe("resolved");
    expect(resolved.lines.map((line) => line.text)).toEqual(["掀起行灯袴之后的反应"]);
    expect(resolved.diagnostics).toEqual([]);
  });

  it("still fails closed for an unknown helper after TEXTR selection", () => {
    const node = {
      type: "lines" as const,
      lines: [{
        form: "PRINTFORML" as const,
        text: '%TEXTR(@"safe/%UNKNOWN_HELPER(@""x"")%")%',
        line: 16,
      }],
    };
    const resolved = resolveKojoNodeDetailed(node, 1, makeState(), stubRng(1));
    expect(resolved.status).toBe("unsupported");
    expect(resolved.lines).toEqual([]);
    expect(resolved.diagnostics).toEqual([
      { code: "unresolved-text", detail: "unresolved percent formatter token", line: 16 },
    ]);
  });

  it("returns typed RESULT slots and only fires a selected RETURN path", () => {
    const node = {
      type: "seq" as const,
      children: [
        {
          type: "result-set" as const,
          index: 1,
          value: { kind: "number" as const, value: 3 },
          line: 1,
        },
        {
          type: "result-set" as const,
          index: 2,
          value: { kind: "number" as const, value: 0 },
          line: 2,
        },
        {
          type: "if" as const,
          arms: [{
            predicate: {
              kind: "compare" as const,
              left: { kind: "day" as const, index: 0 },
              op: ">=" as const,
              right: { kind: "number" as const, value: 2 },
            },
            body: {
              type: "seq" as const,
              children: [{
                type: "return" as const,
                value: { kind: "number" as const, value: 1 },
                line: 4,
              }],
            },
          }],
        },
      ],
    };
    const before = resolveKojoFunctionDetailed(node, 1, makeState(), stubRng(0));
    expect(before.returnValue).toBe(0);
    expect(before.resultSlots).toEqual({ 1: 3, 2: 0 });

    const afterState = makeState((state) => {
      state.time.dayIndex = 2;
    });
    const after = resolveKojoFunctionDetailed(node, 1, afterState, stubRng(0));
    expect(after.returnValue).toBe(1);
    expect(after.resultSlots).toEqual({ 1: 3, 2: 0 });
    expect(after.status).toBe("resolved");
  });

  it("reads legacy local-set index nodes from generated bundles", () => {
    const node = {
      type: "seq" as const,
      children: [
        {
          type: "local-set" as const,
          index: 3,
          op: "set" as const,
          value: { kind: "number" as const, value: 7 },
          line: 1,
        },
        {
          type: "return" as const,
          value: { kind: "turn" as const, field: "local" as const, index: 3 },
          line: 2,
        },
      ],
    };

    const resolved = resolveKojoFunctionDetailed(
      node as unknown as Parameters<typeof resolveKojoFunctionDetailed>[0],
      1,
      makeState(),
      stubRng(0),
    );
    expect(resolved.status).toBe("resolved");
    expect(resolved.returnValue).toBe(7);
  });

  it("applies local division without persisting scratch state", () => {
    const node = {
      type: "seq" as const,
      children: [
        {
          type: "local-set" as const,
          target: { kind: "named" as const, name: "倍率" },
          op: "set" as const,
          value: { kind: "number" as const, value: 100 },
          line: 1,
        },
        {
          type: "local-set" as const,
          target: { kind: "named" as const, name: "倍率" },
          op: "divide" as const,
          value: { kind: "number" as const, value: 5 },
          line: 2,
        },
        {
          type: "return" as const,
          value: { kind: "named_local" as const, name: "倍率" },
          line: 3,
        },
      ],
    };
    const resolved = resolveKojoFunctionDetailed(node, 1, makeState(), stubRng(0));
    expect(resolved.status).toBe("resolved");
    expect(resolved.returnValue).toBe(20);
  });

  it("stages FIRSTTIME and direct effects without mutating a probe state", () => {
    const node = {
      type: "seq" as const,
      children: [
        {
          type: "if" as const,
          arms: [
            {
              predicate: { kind: "memory_first" as const, memory: "FIRSTTIME" as const, key: "SELECTCOM" },
              body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "first", line: 1 }] },
            },
            {
              predicate: { kind: "always" as const },
              body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "repeat", line: 2 }] },
            },
          ],
        },
        {
          type: "effect" as const,
          effect: {
            kind: "add" as const,
            target: { ns: "CFLAG" as const, scope: "TARGET" as const, id: 9 },
            value: { kind: "number" as const, value: 3 },
            line: 3,
          },
        },
      ],
    };
    const source = makeState();
    const first = resolveKojoNodeDetailed(node, 1, source, stubRng(0), [], { commandNo: 300 });
    expect(first.lines.map((line) => line.text)).toEqual(["first"]);
    expect(first.effects).toHaveLength(2);
    expect(source.charas[1]!.state.CFLAG[9]).toBeUndefined();
    expect(source.kojoMemory).toBeUndefined();

    const committed = applyKojoEffects(source, first.effects);
    expect(committed.charas[1]!.state.CFLAG[9]).toBe(3);
    expect(committed.kojoMemory?.[1]?.firstTime["SELECTCOM:300"]).toBe(true);
    expect(resolveKojoNodeDetailed(node, 1, committed, stubRng(0), [], { commandNo: 300 }).lines
      .map((line) => line.text)).toEqual(["repeat"]);
  });

  it("resolves dynamic ARG, alias, and VM-local effect subjects before commit", () => {
    const node = {
      type: "seq" as const,
      children: [
        {
          type: "effect" as const,
          effect: {
            kind: "add" as const,
            target: { ns: "CFLAG" as const, scope: { kind: "arg" as const, index: 0 }, id: 9 },
            value: { kind: "number" as const, value: 2 },
            line: 1,
          },
        },
        {
          type: "effect" as const,
          effect: {
            kind: "set" as const,
            target: { ns: "TCVAR" as const, scope: { kind: "alias" as const, name: "K17C_ID" }, id: 7 },
            value: { kind: "number" as const, value: 1 },
            line: 2,
          },
        },
        {
          type: "effect" as const,
          effect: {
            kind: "set" as const,
            target: { ns: "MARK" as const, scope: { kind: "local" as const, index: 0 }, id: 3 },
            value: { kind: "number" as const, value: 4 },
            line: 3,
          },
        },
      ],
    };
    const source = makeState((state) => {
      state.charas[2] = { charaNum: 2, location: state.master.location, state: emptyCharaSlotState() };
    });
    const staged = resolveKojoNodeDetailed(node, 1, source, stubRng(0), [2], {
      subjectAliases: { K17C_ID: 1 },
      vm: { locals: [2], result: [], namedLocals: {} },
    });
    expect(staged.status).toBe("resolved");
    expect(staged.unsupportedEffects).toEqual([]);
    expect(staged.effects.map((effect) => effect.target.scope)).toEqual([2, 1, 2]);

    const committed = applyKojoEffects(source, staged.effects);
    expect(committed.charas[2]!.state.CFLAG[9]).toBe(2);
    expect(committed.charas[1]!.state.TCVAR[7]).toBe(1);
    expect(committed.charas[2]!.state.MARK[3]).toBe(4);
  });

  it("fails closed when a dynamic effect subject is not bound to a live slot", () => {
    const node = {
      type: "effect" as const,
      effect: {
        kind: "set" as const,
        target: { ns: "CFLAG" as const, scope: { kind: "arg" as const, index: 0 }, id: 9 },
        value: { kind: "number" as const, value: 1 },
        line: 1,
      },
    };
    const resolved = resolveKojoNodeDetailed(node, 1, makeState(), stubRng(0), [99]);
    expect(resolved.status).toBe("unsupported");
    expect(resolved.effects).toEqual([]);
    expect(resolved.unsupportedEffects).toEqual(["CFLAG: missing subject 99"]);
  });

  it("commits compound writes, DOWNBASE drains, and canonical location sync", () => {
    const node = {
      type: "seq" as const,
      children: [
        {
          type: "effect" as const,
          effect: {
            kind: "or" as const,
            target: { ns: "CFLAG" as const, scope: "TARGET" as const, id: 9 },
            value: { kind: "number" as const, value: 4 },
            line: 1,
          },
        },
        {
          type: "effect" as const,
          effect: {
            kind: "and" as const,
            target: { ns: "CFLAG" as const, scope: "TARGET" as const, id: 9 },
            value: { kind: "number" as const, value: 3 },
            line: 2,
          },
        },
        {
          type: "effect" as const,
          effect: {
            kind: "multiply" as const,
            target: { ns: "BASE" as const, scope: "TARGET" as const, id: 10 },
            value: { kind: "number" as const, value: 2 },
            line: 3,
          },
        },
        {
          type: "effect" as const,
          effect: {
            kind: "divide" as const,
            target: { ns: "BASE" as const, scope: "TARGET" as const, id: 10 },
            value: { kind: "number" as const, value: 2 },
            line: 4,
          },
        },
        {
          type: "effect" as const,
          effect: {
            kind: "add" as const,
            target: { ns: "DOWNBASE" as const, scope: "MASTER" as const, id: 10 },
            value: { kind: "number" as const, value: 50 },
            line: 5,
          },
        },
        {
          type: "effect" as const,
          effect: {
            kind: "set" as const,
            target: { ns: "CFLAG" as const, scope: "TARGET" as const, id: CFLAG_ID.現在位置 },
            value: { kind: "number" as const, value: 2 },
            line: 6,
          },
        },
      ],
    };
    const source = makeState((state) => {
      state.charas[1]!.state.CFLAG[9] = 2;
      state.charas[1]!.state.BASE[10] = 7;
      state.master.state.BASE[10] = 100;
    });
    const staged = resolveKojoNodeDetailed(node, 1, source, stubRng(0));
    expect(staged.status).toBe("resolved");
    expect(staged.unsupportedEffects).toEqual([]);
    const committed = applyKojoEffects(source, staged.effects);
    expect(committed.charas[1]!.state.CFLAG[9]).toBe(2);
    expect(committed.charas[1]!.state.BASE[10]).toBe(7);
    expect(committed.master.state.BASE[10]).toBe(50);
    expect(committed.charas[1]!.state.CFLAG[CFLAG_ID.現在位置]).toBe(2);
    expect(committed.charas[1]!.location).toBe(roomIdToLocation(2));
  });

  it("evaluates movement helpers and equipment NOT writes transactionally", () => {
    const node = {
      type: "seq" as const,
      children: [
        {
          type: "effect" as const,
          effect: {
            kind: "set" as const,
            target: { ns: "CFLAG" as const, scope: "MASTER" as const, id: CFLAG_ID.鐝惧湪浣嶇疆 },
            value: { kind: "function-call-stub" as const, name: "SUKIMA", args: [] },
            line: 1,
          },
        },
        {
          type: "effect" as const,
          effect: {
            kind: "set" as const,
            target: { ns: "TEQUIP" as const, scope: "TARGET" as const, id: 7 },
            value: {
              kind: "conditional" as const,
              condition: { kind: "var_nonzero" as const, ns: "TEQUIP" as const, scope: "TARGET" as const, id: 7 },
              whenTrue: { kind: "number" as const, value: 0 },
              whenFalse: { kind: "number" as const, value: 1 },
            },
            line: 2,
          },
        },
      ],
    };
    const source = makeState((state) => {
      state.master.location = "神社:居間";
      state.charas[1]!.state.TEQUIP[7] = 1;
    });
    const staged = resolveKojoNodeDetailed(node, 1, source, stubRng(0));
    expect(staged.status).toBe("resolved");
    expect(staged.unsupportedEffects).toEqual([]);
    const committed = applyKojoEffects(source, staged.effects);
    expect(committed.master.state.CFLAG[CFLAG_ID.鐝惧湪浣嶇疆]).toBe(99);
    expect(committed.charas[1]!.state.TEQUIP[7]).toBe(0);
    expect(committed.master.location).toBe("神社:居間");
  });

  it("evaluates source-backed helper values in direct effects and RESULT slots", () => {
    const node = {
      type: "seq" as const,
      children: [
        {
          type: "effect" as const,
          effect: {
            kind: "set" as const,
            target: { ns: "CFLAG" as const, scope: "TARGET" as const, id: 1003 },
            value: { kind: "function-call-stub" as const, name: "THINKS_IS_VIRGIN", args: ["[[帕露西]]"] },
            line: 1,
          },
        },
        {
          type: "effect" as const,
          effect: {
            kind: "add" as const,
            target: { ns: "CFLAG" as const, scope: "TARGET" as const, id: 340 },
            value: {
              kind: "binary" as const,
              op: "*" as const,
              left: {
                kind: "add" as const,
                parts: [
                  { kind: "number" as const, value: 5 },
                  { kind: "function-call-stub" as const, name: "K15_DESIRE_INTIMACY", args: [] },
                ],
              },
              right: { kind: "number" as const, value: 10 },
            },
            line: 2,
          },
        },
        {
          type: "effect" as const,
          effect: {
            kind: "set" as const,
            target: { ns: "CFLAG" as const, scope: "TARGET" as const, id: 1005 },
            value: {
              kind: "add" as const,
              parts: [
                { kind: "function-call-stub" as const, name: "K36_MASTER_LOVER_NUMBER", args: ["2", "1"] },
                { kind: "function-call-stub" as const, name: "K36_MASTER_LOVER_NUMBER", args: ["2", "2"] },
              ],
            },
            line: 3,
          },
        },
        {
          type: "result-set" as const,
          index: 0,
          op: "set" as const,
          value: { kind: "function-call-stub" as const, name: "K36_MASTER_LOVER_NUMBER", args: ["1", "1"] },
          line: 4,
        },
      ],
    };
    const source = makeState((state) => {
      state.charas[60] = {
        charaNum: 60,
        name: "帕露西",
        callName: "帕露西",
        location: state.master.location,
        state: emptyCharaSlotState(),
      };
      state.charas[15] = { charaNum: 15, location: state.master.location, state: emptyCharaSlotState() };
      state.charas[36] = { charaNum: 36, location: state.master.location, state: emptyCharaSlotState() };
      state.charas[49] = { charaNum: 49, location: state.master.location, state: emptyCharaSlotState() };
      state.charas[60]!.state.TALENT[2] = 1;
      state.charas[60]!.state.TALENT[0] = 1;
      state.charas[15]!.state.ABL[9] = 4;
      state.charas[15]!.state.ABL[11] = 6;
      state.charas[15]!.state.TALENT[7] = 1;
      state.charas[36]!.state.TALENT[7] = 1;
      state.charas[49]!.state.TALENT[3] = 1;
    });
    const resolved = resolveKojoFunctionDetailed(node, 60, source, stubRng(0));
    expect(resolved.status).toBe("resolved");
    expect(resolved.unsupportedEffects).toEqual([]);
    expect(resolved.resultSlots).toEqual({ 0: 2 });
    const committed = applyKojoEffects(source, resolved.effects);
    expect(committed.charas[60]!.state.CFLAG[1003]).toBe(1);
    expect(committed.charas[60]!.state.CFLAG[340]).toBe(150);
    expect(committed.charas[60]!.state.CFLAG[1005]).toBe(1);
  });

  it("honors FIRSTTIME's read-only flag, explicit owner, and SELECTCOM string key", () => {
    const readOnly = {
      type: "if" as const,
      arms: [{
        predicate: {
          kind: "memory_first" as const,
          memory: "FIRSTTIME" as const,
          key: '@"{SELECTCOM}口上"',
          update: false,
          scope: "MASTER" as const,
        },
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "first", line: 1 }] },
      }],
    };
    const source = makeState();
    const first = resolveKojoNodeDetailed(readOnly, 1, source, stubRng(0), [], { commandNo: 300 });
    expect(first.lines.map((line) => line.text)).toEqual(["first"]);
    expect(first.effects).toEqual([]);
    expect(source.kojoMemory).toBeUndefined();

    const owner = {
      type: "if" as const,
      arms: [{
        predicate: {
          kind: "memory_first" as const,
          memory: "FIRSTTIME" as const,
          key: '"event"',
          update: true,
          scope: 1,
        },
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "first", line: 1 }] },
      }],
    };
    const staged = resolveKojoNodeDetailed(owner, 1, source, stubRng(0));
    const committed = applyKojoEffects(source, staged.effects);
    expect(committed.kojoMemory?.[1]?.firstTime['"event"']).toBe(true);
  });

  it("evaluates FIRSTTIME's safe TFLAG-derived event key", () => {
    const node = {
      type: "if" as const,
      arms: [{
        predicate: parsePredicate("FIRSTTIME(TFLAG:50 + 500)"),
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "first", line: 1 }] },
      }],
    };
    const source = makeState();
    setTflag(source, 50, 100);
    const staged = resolveKojoNodeDetailed(node, 1, source, stubRng(0));
    expect(staged.lines.map((line) => line.text)).toEqual(["first"]);
    const committed = applyKojoEffects(source, staged.effects);
    expect(committed.kojoMemory?.[1]?.firstTime["600"]).toBe(true);
  });

  it("treats FIRSTTIME(TRAINNAME:SELECTCOM) as a per-command first run", () => {
    // K16/K35/K43/K67 use this gate at the top of every command kojo. Before
    // the parser fix it fell through to function-call → always false, so the
    // first touch wrongly took the non-first-run 反发 branch.
    const node = {
      type: "if" as const,
      arms: [{
        predicate: parsePredicate("FIRSTTIME(TRAINNAME:SELECTCOM)"),
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "first-run", line: 1 }] },
      }],
    };
    const source = makeState();
    const staged = resolveKojoNodeDetailed(node, 1, source, stubRng(0), [], { commandNo: 302 });
    expect(staged.lines.map((line) => line.text)).toEqual(["first-run"]);
    const committed = applyKojoEffects(source, staged.effects);
    expect(committed.kojoMemory?.[1]?.firstTime["TRAINNAME:302"]).toBe(true);
    // Second run on the same command is no longer first-time.
    expect(resolveKojoNode(node, 1, committed, stubRng(0)).map((line) => line.text)).toEqual([]);
    // A different command number stays first-time.
    const other = resolveKojoNodeDetailed(node, 1, committed, stubRng(0), [], { commandNo: 305 });
    expect(other.lines.map((line) => line.text)).toEqual(["first-run"]);
  });

  it("keys FIRSTTIME(DISHNAME) on the current dish name (K70)", () => {
    const node = {
      type: "if" as const,
      arms: [{
        predicate: parsePredicate("FIRSTTIME(DISHNAME)"),
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "first-taste", line: 1 }] },
      }],
    };
    const source = makeState((s) => {
      s.dish = {
        name: "蛋澆飯", taste: "", type: "主食", basepoint: 100, time: 0,
        drg: 0, drg2: 0, assi: 0, limit: 100, maxLimit: 100,
      };
    });
    const staged = resolveKojoNodeDetailed(node, 1, source, stubRng(0));
    expect(staged.lines.map((line) => line.text)).toEqual(["first-taste"]);
    const committed = applyKojoEffects(source, staged.effects);
    expect(committed.kojoMemory?.[1]?.firstTime["蛋澆飯"]).toBe(true);
    // A different dish is still first-time.
    const other = makeState((s) => {
      s.dish = {
        name: "飯団", taste: "", type: "主食", basepoint: 100, time: 0,
        drg: 0, drg2: 0, assi: 0, limit: 100, maxLimit: 100,
      };
    });
    expect(resolveKojoNodeDetailed(node, 1, other, stubRng(0)).lines.map((l) => l.text)).toEqual(["first-taste"]);
  });

  it("keys FIRSTTIME(FESTIVAL() + \"_1\") on the current festival (K77)", () => {
    const node = {
      type: "if" as const,
      arms: [{
        predicate: parsePredicate('FIRSTTIME(FESTIVAL() + "_1")'),
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "first-festival", line: 1 }] },
      }],
    };
    const source = makeState((s) => {
      s.time.season = SEASON_SPRING;
      s.time.date = 1; // 元旦
    });
    const staged = resolveKojoNodeDetailed(node, 1, source, stubRng(0));
    expect(staged.lines.map((line) => line.text)).toEqual(["first-festival"]);
    const committed = applyKojoEffects(source, staged.effects);
    expect(committed.kojoMemory?.[1]?.firstTime["元旦_1"]).toBe(true);
    // Same festival suffix is no longer first-time.
    expect(resolveKojoNode(node, 1, committed, stubRng(0)).map((line) => line.text)).toEqual([]);
  });

  it("reads named-character variable scopes from the authoritative character slot", () => {
    const node = {
      type: "if" as const,
      arms: [{
        predicate: parsePredicate("TALENT:[[小铃]]:恋慕"),
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "matched", line: 1 }] },
      }],
    };
    const state = makeState((next) => {
      next.charas[70] = {
        charaNum: 70,
        location: next.master.location,
        state: emptyCharaSlotState(),
      };
      next.charas[70]!.state.TALENT[3] = 1;
    });
    expect(resolveKojoNode(node, 1, state, stubRng(0)).map((line) => line.text)).toEqual(["matched"]);
  });

  it("evaluates OPENPLACE from the authoritative master location", () => {
    const node = {
      type: "if" as const,
      arms: [{
        predicate: parsePredicate("OPENPLACE(CFLAG:MASTER:現在位置) >= 2"),
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "open", line: 1 }] },
      }],
    };
    const outdoors = makeState((state) => {
      state.master.location = "神社:境内";
    });
    expect(resolveKojoNode(node, 1, outdoors, stubRng(0)).map((line) => line.text)).toEqual(["open"]);
    expect(resolveKojoNode(node, 1, makeState(), stubRng(0))).toEqual([]);
  });

  it("evaluates K30_CHECK_HEN_T from Eiki's authoritative outfit state", () => {
    const node = {
      type: "if" as const,
      arms: [{
        predicate: parsePredicate("K30_CHECK_HEN_T()"),
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "special", line: 1 }] },
      }],
    };
    const ordinary = makeState((state) => {
      state.charas[30] = { charaNum: 30, location: state.master.location, state: emptyCharaSlotState() };
    });
    expect(resolveKojoNode(node, 30, ordinary, stubRng(0))).toEqual([]);

    const globalOutfit = makeState((state) => {
      state.charas[30] = { charaNum: 30, location: state.master.location, state: emptyCharaSlotState() };
      state.flagStore[FLAG_ID.ファッション] = 62;
    });
    expect(resolveKojoNode(node, 30, globalOutfit, stubRng(0)).map((line) => line.text)).toEqual(["special"]);

    const localOutfit = makeState((state) => {
      state.charas[30] = { charaNum: 30, location: state.master.location, state: emptyCharaSlotState() };
      state.charas[30]!.state.CFLAG[CFLAG_ID.衣装一時変更] = 62;
    });
    expect(resolveKojoNode(node, 30, localOutfit, stubRng(0)).map((line) => line.text)).toEqual(["special"]);

    const weekday = makeState((state) => {
      state.charas[30] = { charaNum: 30, location: state.master.location, state: emptyCharaSlotState() };
      state.time.dayIndex = 5;
    });
    expect(resolveKojoNode(node, 30, weekday, stubRng(0)).map((line) => line.text)).toEqual(["special"]);
  });

  it("evaluates K30_DRUNK with the shared live alcohol thresholds", () => {
    const node = {
      type: "if" as const,
      arms: [{
        predicate: parsePredicate("K30_DRUNK() > 1"),
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "drunk", line: 1 }] },
      }],
    };
    const tipsy = makeState((state) => {
      state.charas[30] = { charaNum: 30, location: state.master.location, state: emptyCharaSlotState() };
      state.charas[30]!.state.BASE[BASE_ID.酒気] = 5;
      state.charas[30]!.state.MAXBASE[BASE_ID.酒気] = 10;
    });
    expect(resolveKojoNode(node, 30, tipsy, stubRng(0))).toEqual([]);

    const drunk = makeState((state) => {
      state.charas[30] = { charaNum: 30, location: state.master.location, state: emptyCharaSlotState() };
      state.charas[30]!.state.BASE[BASE_ID.酒気] = 6;
      state.charas[30]!.state.MAXBASE[BASE_ID.酒気] = 10;
    });
    expect(resolveKojoNode(node, 30, drunk, stubRng(0)).map((line) => line.text)).toEqual(["drunk"]);
  });

  it("evaluates K15_HATE_ANGER with its private fallen and setting gates", () => {
    const node = {
      type: "if" as const,
      arms: [{
        predicate: parsePredicate("K15_HATE_ANGER()"),
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "angry", line: 1 }] },
      }],
    };
    const hate = makeState((state) => {
      state.charas[15] = { charaNum: 15, location: state.master.location, state: emptyCharaSlotState() };
      state.charas[15]!.state.MARK[MARK_ID.反発刻印] = 3;
    });
    expect(resolveKojoNode(node, 15, hate, stubRng(0)).map((line) => line.text)).toEqual(["angry"]);

    const mood = makeState((state) => {
      state.charas[15] = { charaNum: 15, location: state.master.location, state: emptyCharaSlotState() };
      state.charas[15]!.state.CFLAG[CFLAG_ID.心情不快] = 1;
      state.charas[15]!.state.TALENT[TALENT_ID.心情] = -1;
    });
    expect(resolveKojoNode(node, 15, mood, stubRng(0)).map((line) => line.text)).toEqual(["angry"]);

    const fallen = makeState((state) => {
      state.charas[15] = { charaNum: 15, location: state.master.location, state: emptyCharaSlotState() };
      state.charas[15]!.state.MARK[MARK_ID.反発刻印] = 3;
      state.charas[15]!.state.MARK[MARK_ID.快乐] = 10;
    });
    expect(resolveKojoNode(node, 15, fallen, stubRng(0))).toEqual([]);

    const disabled = makeState((state) => {
      state.charas[15] = { charaNum: 15, location: state.master.location, state: emptyCharaSlotState() };
      state.charas[15]!.state.MARK[MARK_ID.反発刻印] = 3;
      state.charas[15]!.state.CFLAG[CFLAG_ID.K15C_憎悪台詞無効] = 1;
    });
    expect(resolveKojoNode(node, 15, disabled, stubRng(0))).toEqual([]);
  });
});

describe("relationship-state kojo predicates", () => {
  const branch = (raw: string) => ({
    type: "if" as const,
    arms: [
      {
        predicate: parsePredicate(raw),
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "matched", line: 1 }] },
      },
      {
        predicate: { kind: "always" as const },
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "default", line: 2 }] },
      },
    ],
  });

  it("routes generic fall-state branches from persistent TALENT/CFLAG state", () => {
    const love = makeState((state) => {
      state.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 1;
    });
    expect(join(resolveKojoNode(branch("陷落状态() == 3"), 1, love, stubRng(0))))
      .toBe("matched");

    const yearning = makeState((state) => {
      state.charas[1]!.state.TALENT[TALENT_ID.思慕] = 1;
    });
    expect(join(resolveKojoNode(branch("陥落状態() == 1"), 1, yearning, stubRng(0))))
      .toBe("matched");
  });

  it("preserves authored Satori rebellion and lover-route special cases", () => {
    const rebellion = makeState((state) => {
      state.charas[49] = { charaNum: 49, location: "神社:居間", state: emptyCharaSlotState() };
      state.charas[49]!.state.MARK[3] = 3;
    });
    expect(join(resolveKojoNode(branch("陷落状态() == 2"), 49, rebellion, stubRng(0))))
      .toBe("matched");

    const pureLover = makeState((state) => {
      state.charas[2] = { charaNum: 2, location: "神社:居間", state: emptyCharaSlotState() };
      state.charas[2]!.state.TALENT[TALENT_ID.恋人] = 1;
      state.charas[2]!.state.CFLAG[338] = 1;
    });
    expect(join(resolveKojoNode(branch("陥落状態() == 5"), 2, pureLover, stubRng(0))))
      .toBe("matched");
  });

  it("routes Keine emotion-state branches", () => {
    const state = makeState((source) => {
      source.charas[67] = { charaNum: 67, location: "神社:居間", state: emptyCharaSlotState() };
      source.charas[67]!.state.TALENT[TALENT_ID.思慕] = 1;
    });
    expect(join(resolveKojoNode(branch("情感狀態() == 1"), 67, state, stubRng(0))))
      .toBe("matched");
  });
});

describe("K83 source-backed predicate helpers", () => {
  const matches = (raw: string, mut?: (state: GameState) => void): boolean => {
    const state = makeState(mut);
    const node = {
      type: "if" as const,
      arms: [{
        predicate: parsePredicate(raw),
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "matched", line: 1 }] },
      }],
      line: 1,
    };
    return resolveKojoNode(node, 83, state, stubRng(0)).length === 1;
  };

  it("implements FUKIGEN from mood, rage, and rebellion state", () => {
    expect(matches("M_KOJO_K83_FUKIGEN(83)")).toBe(false);
    expect(matches("M_KOJO_K83_FUKIGEN(83)", (state) => {
      state.charas[83] = { charaNum: 83, location: state.master.location, state: emptyCharaSlotState() };
      state.charas[83]!.state.MARK[MARK_ID.反発刻印] = 3;
    })).toBe(true);
  });

  it("implements YOIDORE from the authoritative alcohol thresholds", () => {
    expect(matches("M_KOJO_K83_YOIDORE(83)", (state) => {
      state.charas[83] = { charaNum: 83, location: state.master.location, state: emptyCharaSlotState() };
      state.charas[83]!.state.BASE[BASE_ID.酒気] = 60;
      state.charas[83]!.state.MAXBASE[BASE_ID.酒気] = 100;
    })).toBe(true);
  });

  it("implements UFUFU and preserves the upstream time-stop override", () => {
    const love = (state: GameState) => {
      state.charas[83] = { charaNum: 83, location: state.master.location, state: emptyCharaSlotState() };
      state.charas[83]!.state.TALENT[TALENT_ID.恋慕] = 1;
    };
    expect(matches("M_KOJO_K83_UFUFU(83)", love)).toBe(true);
    expect(matches("M_KOJO_K83_UFUFU(83)", (state) => {
      love(state);
      state.flagStore[FLAG_ID.時間停止] = 1;
    })).toBe(false);
  });

  it("fails closed when the authored subject is absent", () => {
    const state = makeState();
    const node = {
      type: "if" as const,
      arms: [{
        predicate: parsePredicate("M_KOJO_K83_FUKIGEN(83)"),
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "wrong", line: 1 }] },
      }],
      line: 1,
    };
    const resolution = resolveKojoNodeDetailed(node, 83, state, stubRng(0));
    expect(resolution.lines).toEqual([]);
    expect(resolution.unsupportedPredicates).toContain("M_KOJO_K83_FUKIGEN missing subject 83");
  });

  it("evaluates K17_GRT from the authored cumulative relationship masks", () => {
    expect(matches("K17_GRT(83) >= 6", (state) => {
      state.charas[17] = { charaNum: 17, location: state.master.location, state: emptyCharaSlotState() };
      state.charas[83] = { charaNum: 83, location: state.master.location, state: emptyCharaSlotState() };
      const subject = state.charas[83]!.state;
      subject.ABL[ABL_ID.親密] = 5;
      subject.TALENT[TALENT_ID.恋慕] = 1;
      subject.CFLAG[CFLAG_ID.既成事實] = 3;
      state.charas[17]!.state.CFLAG[1005] = 1;
    })).toBe(true);
  });
});

describe("source-backed common kojo functions", () => {
  const resolve = (raw: string, state: GameState) => resolveKojoNodeDetailed({
    type: "if",
    arms: [{
      predicate: parsePredicate(raw),
      body: { type: "lines", lines: [{ form: "PRINTFORML", text: "yes", line: 1 }] },
    }],
  }, 1, state, stubRng(0));

  it("reads calendar, wake time, and character aggregates from authoritative state", () => {
    const state = makeState((next) => {
      next.time = { tickValue: 900, dayIndex: 0, hourOfDay: 15, season: 2, date: 8 };
      setTflag(next, TFLAG_ID.あなた起床, 100);
      next.charas[1]!.state.TALENT[TALENT_ID.恋人] = 1;
      next.charas[2] = { charaNum: 2, location: next.master.location, state: emptyCharaSlotState() };
      next.charas[2]!.state.TALENT[TALENT_ID.恋人] = 1;
      next.charas[2]!.state.TALENT[TALENT_ID.恋慕] = 1;
    });
    expect(resolve('GET_MONTH() == "夏之月"', state).status).toBe("resolved");
    expect(resolve("NEMUKE() == 800", state).status).toBe("resolved");
    expect(resolve("LOVER_COUNT() == 2", state).status).toBe("resolved");
    expect(resolve("CMATCH(TALENT:恋慕, 1) == 1", state).status).toBe("resolved");
  });

  it("returns an empty date name when no date exists and the authored label when it does", () => {
    const none = makeState();
    expect(resolve('DATENAME_PLACE() == "博麗神社"', none).lines).toEqual([]);
    const active = makeState((state) => {
      state.dateSession = {
        partner: 1,
        source: "player-405",
        initialFavor: 0,
        startedAtTick: 0,
        mapId: 0,
        phase: "active",
        destination: "神社",
      };
    });
    expect(resolve('DATENAME_PLACE() == "博麗神社"', active).lines).toHaveLength(1);
  });

  it("uses the active dish for taste reactions and fails closed without that command context", () => {
    const dish = makeState((state) => {
      state.dish = {
        name: "test", taste: "辣/辣/辣/辣/辣/", type: "軽食",
        basepoint: 1, time: 0, drg: 0, drg2: 0, assi: 0, limit: 1, maxLimit: 1,
      };
    });
    expect(resolve('TASTE_REACTION("辣")', dish).lines).toHaveLength(1);
    const absent = resolve('TASTE_REACTION("辣")', makeState());
    expect(absent.status).toBe("unsupported");
    expect(absent.lines).toEqual([]);
  });

  it("implements Alice's master-child test from its three upstream talent slots", () => {
    const adult = makeState();
    expect(resolve("K17_MAS_ALICE_CHECK_CHILD()", adult).lines).toEqual([]);
    const child = makeState((state) => { state.master.state.TALENT[150] = 1; });
    expect(resolve("K17_MAS_ALICE_CHECK_CHILD()", child).lines).toHaveLength(1);
  });
});

describe("location-backed kojo predicates", () => {
  const resolution = (raw: string, state: GameState, charaNum = 1) =>
    resolveKojoNodeDetailed({
      type: "if",
      arms: [{
        predicate: parsePredicate(raw),
        body: { type: "lines", lines: [{ form: "PRINTFORML", text: "yes", line: 1 }] },
      }],
    }, charaNum, state, stubRng(0));

  it("uses canonical string locations for bath, roof, and home checks", () => {
    const bath = makeState((state) => {
      state.master.location = "神社:風呂";
      state.charas[1]!.location = "神社:境内";
    });
    expect(resolution("BATHCHECK(CFLAG:MASTER:現在位置)", bath).lines).toHaveLength(1);
    expect(resolution("BATHROOM()", bath).lines).toHaveLength(1);
    expect(resolution("OUTROOF(CFLAG:TARGET:現在位置)", bath).lines).toHaveLength(1);
    expect(resolution("IN_HOME(CFLAG:MASTER:現在位置)", bath).lines).toHaveLength(1);
    expect(resolution("AT_HOME(MASTER)", bath).lines).toHaveLength(1);
  });

  it("routes BEDROOM through the canonical futon place flag", () => {
    const bedroom = makeState((state) => {
      state.master.location = "人間之里:情人用宿屋";
      state.master.state.CFLAG[CFLAG_ID.現在位置] = 225;
    });
    expect(resolution("BEDROOM(CFLAG:MASTER:現在位置)", bedroom).lines).toHaveLength(1);
    expect(resolution("CFLAG:MASTER:現在位置 == 情人用宿屋", bedroom).lines).toHaveLength(1);
    bedroom.master.location = "人間之里:中央広場";
    bedroom.master.state.CFLAG[CFLAG_ID.現在位置] = 202;
    expect(resolution("BEDROOM(CFLAG:MASTER:現在位置)", bedroom).lines).toHaveLength(0);
  });

  it("routes date predicates from the target's persistent CFLAG", () => {
    const state = makeState((source) => {
      source.charas[1]!.state.CFLAG[12] = 2;
    });
    expect(resolution("CHK_DATENOW(CFLAG:TARGET:约会中)", state).lines).toHaveLength(1);
    state.charas[1]!.state.CFLAG[12] = 0;
    expect(resolution("CHK_DATENOW(CFLAG:TARGET:约会中)", state).lines).toHaveLength(0);
  });

  it("counts current-room NPC targets like upstream GET_TARGETNUM", () => {
    const state = makeState((source) => {
      source.charas[2] = { charaNum: 2, location: source.master.location, state: emptyCharaSlotState() };
      source.charas[3] = { charaNum: 3, location: "人間之里:広場", state: emptyCharaSlotState() };
    });
    expect(resolution("GET_TARGETNUM() == 2", state).lines).toHaveLength(1);
    expect(resolution("GET_TARGETNUM() > 2", state).lines).toHaveLength(0);
  });

  it("reads YOGORE through dynamic room-id expressions and fails closed for unknown rooms", () => {
    const state = makeState((source) => {
      const home = locationToRoomId(source.charas[1]!.location);
      if (home === null) throw new Error("fixture location has no room id");
      source.charas[1]!.state.CFLAG[CFLAG_ID.初期位置] = home;
      source.yogore = { [source.charas[1]!.location]: 999 };
    });
    expect(resolution("YOGORE:(GET_CHARAHOME(TARGET)) < 1000", state).lines).toHaveLength(1);
    const room910 = roomIdToLocation(910);
    if (!room910) throw new Error("room 910 is not mapped");
    state.yogore = { [room910]: 2000 };
    expect(resolution("YOGORE:910 >= 2000", state).lines).toHaveLength(1);
    state.charas[1]!.state.CFLAG[CFLAG_ID.初期位置] = 99999;
    expect(resolution("YOGORE:(GET_CHARAHOME(TARGET)) < 1000", state).status).toBe("unsupported");
  });

  it("reports CANNOT_DANMAKU's ordered upstream eligibility reason", () => {
    const branch = (reason: number, state: GameState) =>
      resolution(`CANNOT_DANMAKU() == ${reason}`, state);
    const ready = () => makeState((state) => {
      state.master.location = "绁炵ぞ:澧冨唴";
      state.master.state.BASE[BASE_ID.気力] = 500;
      state.master.state.BASE[BASE_ID.体力] = 500;
      state.charas[1]!.state.BASE[BASE_ID.気力] = 500;
      state.charas[1]!.state.BASE[BASE_ID.体力] = 500;
    });

    expect(parsePredicate("CANNOT_DANMAKU() == 3")).toEqual({
      kind: "compare",
      left: { kind: "cannot_danmaku" },
      op: "==",
      right: { kind: "number", value: 3 },
    });

    const indoor = makeState();
    expect(branch(1, indoor).lines).toHaveLength(1);

    const working = ready();
    working.charas[1]!.state.CFLAG[CFLAG_ID.行动] = 5;
    expect(branch(2, working).lines).toHaveLength(1);

    const playerTired = makeState((state) => { state.master.location = "绁炵ぞ:澧冨唴"; });
    expect(branch(3, playerTired).lines).toHaveLength(1);

    const targetTired = ready();
    targetTired.charas[1]!.state.BASE[BASE_ID.体力] = 499;
    expect(branch(4, targetTired).lines).toHaveLength(1);

    const alreadyFought = ready();
    alreadyFought.charas[1]!.state.TCVAR[TCVAR_ID.弾幕勝負不能] = 1;
    expect(branch(5, alreadyFought).lines).toHaveLength(1);

    expect(branch(0, ready()).lines).toHaveLength(1);
    expect(branch(1, ready()).lines).toHaveLength(0);
  });
});

describe("four-character closure value predicates", () => {
  const resolution = (raw: string, state: GameState) =>
    resolveKojoNodeDetailed({
      type: "if",
      arms: [{
        predicate: parsePredicate(raw),
        body: { type: "lines", lines: [{ form: "PRINTFORML", text: "yes", line: 1 }] },
      }],
    }, 42, state, stubRng(0));

  it("evaluates shared time, weekday, affair-history, money, and transparent erection predicates", () => {
    const current = makeState((state) => {
      state.time.tickValue = 420;
      state.time.dayIndex = 0; // upstream day 1 = Monday.
      state.money = 100;
      state.master.state.TALENT[TALENT_ID.性別] = 2;
      state.master.state.MAXBASE[BASE_ID.勃起] = 2000;
      state.master.state.BASE[BASE_ID.勃起] = 1100;
      state.uwaki = { 42: { known: [29], accepted: [29] } };
    });
    const raw =
      'INRANGE(TIME, 360, 540) && TIME % 60 == 0 && YOUBI_MATCH(DAY, "月") && ' +
      "GET_UWAKI_HISTORY(42, 29) == 2 && MONEY == 100 && K42_BOKKI() >= 2";

    expect(resolution("INRANGE(TIME, 360, 540)", current).lines).toHaveLength(1);
    expect(resolution("TIME % 60 == 0", current).lines).toHaveLength(1);
    expect(resolution('YOUBI_MATCH(DAY, "月")', current).lines).toHaveLength(1);
    expect(resolution("GET_UWAKI_HISTORY(42, 29) == 2", current).lines).toHaveLength(1);
    expect(resolution("MONEY == 100", current).lines).toHaveLength(1);
    const erection = resolution("K42_BOKKI() >= 2", current);
    expect(erection.lines, JSON.stringify(erection)).toHaveLength(1);
    expect(resolution(raw, current).lines).toHaveLength(1);
    current.time.tickValue = 421;
    expect(resolution(raw, current).lines).toHaveLength(0);
  });

  it("reads upstream work status from the scheduler's authoritative projection", () => {
    const current = makeState((state) => {
      state.charas[30] = { charaNum: 30, location: state.master.location, state: emptyCharaSlotState() };
      state.charas[30]!.state.CFLAG[CFLAG_ID.行动] = 5;
      state.charas[30]!.state.BASE[BASE_ID.仕事量] = 10;
    });
    expect(resolution("仕事中チェック(30)", current).lines).toHaveLength(1);
    const slot = current.charas[30]!.state;
    const working = () => resolution("仕事中チェック(30)", current).lines.length;
    slot.TCVAR[TCVAR_ID.工作開始] = -1;
    expect(working()).toBe(0);
    slot.TCVAR[TCVAR_ID.工作結束] = -1;
    expect(working()).toBe(0);
    slot.CFLAG[CFLAG_ID.行动] = 0;
    for (const [start, end] of [[540, 720], [1320, 100]]) {
      slot.TCVAR[TCVAR_ID.工作開始] = start;
      slot.TCVAR[TCVAR_ID.工作結束] = end;
      for (const [minute, expected] of [[start - 1, 0], [start, 1], [end - 1, 1], [end, 0]]) {
        current.time.tickValue = 1440 + minute;
        expect(working()).toBe(expected);
      }
    }
    current.time.tickValue = 1440;
    expect(working()).toBe(1);
    slot.BASE[BASE_ID.仕事量] = 0;
    expect(working()).toBe(0);
  });

  it("compares fixed festival names without enabling a general string VM", () => {
    const current = makeState((state) => {
      state.time.season = 3;
      state.time.date = 15;
    });
    expect(resolution('FESTIVAL() == "十五夜"', current).lines).toHaveLength(1);
    expect(resolution('FESTIVAL() == "聖誕節"', current).lines).toHaveLength(0);
  });
});

// ─── Task #15: character-specific helper bindings ────────────────────────
//
// Each helper binds to `FUNCTION_CALL_VALUE_REGISTRY` so the
// `compare` shape evaluates real numbers / strings instead of the
// legacy zero stub. Below asserts each of the 8 implemented helpers
// against the legacy semantics to make sure future schema drifts get
// caught.

describe("character helper bindings (task #15)", () => {
  const branch = (raw: string, state: GameState) => ({
    type: "if" as const,
    arms: [{
      predicate: parsePredicate(raw),
      body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "yes", line: 1 }] },
    }],
  });
  const matches = (raw: string, mut?: (s: GameState) => void) => {
    const s = makeState(mut);
    return resolveKojoNode(branch(raw, s), 1, s, stubRng(0)).length > 0;
  };

  // K70 / M_KOJO_K70_FUKIGEN — angry / buzzing / rebellious / drunk.
  // Returns 1 when any of those are non-zero for ARG (default 70).
  it("M_KOJO_K70_FUKIGEN returns 1 on 反発刻印 >= 3", () => {
    expect(matches("M_KOJO_K70_FUKIGEN(70) == 1", (s) => {
      s.charas[70] = { charaNum: 70, location: "鈴奈庵", state: emptyCharaSlotState() };
      s.charas[70]!.state.MARK[MARK_ID.反発刻印] = 3;
    })).toBe(true);
  });

  it("M_KOJO_K70_FUKIGEN returns 0 on neutral state", () => {
    expect(matches("M_KOJO_K70_FUKIGEN(70) == 1")).toBe(false);
  });

  // K70 / M_KOJO_K70_SADISTIC — ABL 施虐属性 >= 3 && > 受虐 + 1.
  it("M_KOJO_K70_SADISTIC returns 1 when 施虐 > 受虐 + 1 (>= 3)", () => {
    expect(matches("M_KOJO_K70_SADISTIC(1) == 1", (s) => {
      s.charas[1]!.state.ABL[ABL_ID.施虐属性] = 3;
      s.charas[1]!.state.ABL[ABL_ID.受虐属性] = 1;
    })).toBe(true);
  });

  it("M_KOJO_K70_SADISTIC returns 0 when 施虐 <= 受虐", () => {
    expect(matches("M_KOJO_K70_SADISTIC(1) == 1", (s) => {
      s.charas[1]!.state.ABL[ABL_ID.施虐属性] = 5;
      s.charas[1]!.state.ABL[ABL_ID.受虐属性] = 5;
    })).toBe(false);
  });

  // K70 / M_KOJO_K70_UFUFU — 恋慕 || 愛欲 || 炮友 >= 2 || TCVAR:発情.
  it("M_KOJO_K70_UFUFU returns 1 when chara 70 has 恋慕", () => {
    expect(matches("M_KOJO_K70_UFUFU() == 1", (s) => {
      s.charas[70] = { charaNum: 70, location: "鈴奈庵", state: emptyCharaSlotState() };
      s.charas[70]!.state.TALENT[TALENT_ID.恋慕] = 1;
    })).toBe(true);
  });

  // K40 / K79 / WHERE_ABOUT — return "室内" / "室外" for master location.
  // Master location has a known outdoor token → "室外".
  it("K40_WHERE_ABOUT returns \"室外\" when target location is outdoor", () => {
    expect(matches('K40_WHERE_ABOUT() == "室外"', (s) => {
      s.charas[1]!.location = "博麗大結界:屋外";
    })).toBe(true);
  });

  it("K79_WHERE_ABOUT returns \"室内\" when target location is indoor", () => {
    expect(matches('K79_WHERE_ABOUT() == "室内"', (s) => {
      s.charas[1]!.location = "神社:居間";
    })).toBe(true);
  });

  // K139 / K42 / K76 / FIND_AROUND — return charaNum from a known NPC
  // list sharing master's location, else 0.
  it("K139_FIND_AROUND returns the chara from its known NPC list", () => {
    expect(matches("K139_FIND_AROUND() == 140", (s) => {
      s.charas[139] = { charaNum: 139, location: "神社:居間", state: emptyCharaSlotState() };
      s.charas[140] = { charaNum: 140, location: "神社:居間", state: emptyCharaSlotState() };
    })).toBe(true);
  });

  it("K139_FIND_AROUND returns 0 when no known NPC shares location", () => {
    expect(matches("K139_FIND_AROUND() == 140", (s) => {
      s.charas[139] = { charaNum: 139, location: "神社:居間", state: emptyCharaSlotState() };
      s.charas[140] = { charaNum: 140, location: "別界", state: emptyCharaSlotState() };
    })).toBe(false);
  });

  it("K42_FIND_AROUND returns 42's known charaNum from a different list", () => {
    // K42 known: [29, 65, 51, 49, 38, 1]
    expect(matches("K42_FIND_AROUND() == 65", (s) => {
      s.charas[42] = { charaNum: 42, location: "神社:居間", state: emptyCharaSlotState() };
      s.charas[65] = { charaNum: 65, location: "神社:居間", state: emptyCharaSlotState() };
    })).toBe(true);
  });

  it("K76_FIND_AROUND returns 0 when no match (K76's list excludes the test chara)", () => {
    // K76 known: [30, 43, 1]
    expect(matches("K76_FIND_AROUND() == 65", (s) => {
      s.charas[76] = { charaNum: 76, location: "神社:居間", state: emptyCharaSlotState() };
      s.charas[65] = { charaNum: 65, location: "神社:居間", state: emptyCharaSlotState() };
    })).toBe(false);
  });

  // K139 / K139_FIND_LOVER — 0 when no lover; 2 when shared location; 1
  // when different; -1 when lover is K139 itself.
  it("K139_FIND_LOVER returns 0 when master has no lover", () => {
    expect(matches("K139_FIND_LOVER() == 0", (s) => {
      s.charas[139] = { charaNum: 139, location: "神社:居間", state: emptyCharaSlotState() };
    })).toBe(true);
  });

  it("K139_FIND_LOVER returns 2 when master's lover shares location", () => {
    expect(matches("K139_FIND_LOVER() == 2", (s) => {
      s.master.state.TALENT[TALENT_ID.恋人] = 1;
      s.charas[139] = { charaNum: 139, location: "神社:居間", state: emptyCharaSlotState() };
      s.charas[140] = { charaNum: 140, location: "神社:居間", state: emptyCharaSlotState() };
      s.charas[140]!.state.TALENT[TALENT_ID.恋人] = 1;
    })).toBe(true);
  });

  it("K139_FIND_LOVER returns -1 when master loves K139 herself", () => {
    expect(matches("K139_FIND_LOVER() == -1", (s) => {
      s.master.state.TALENT[TALENT_ID.恋人] = 1;
      s.charas[139] = { charaNum: 139, location: "神社:居間", state: emptyCharaSlotState() };
      s.charas[139]!.state.TALENT[TALENT_ID.恋人] = 1;
    })).toBe(true);
  });

  // K139 / K139_BE_SEEN — 1 when another chara shares master's location.
  it("K139_BE_SEEN returns 1 when another chara shares master's location", () => {
    expect(matches("K139_BE_SEEN() == 1", (s) => {
      s.charas[139] = { charaNum: 139, location: "神社:居間", state: emptyCharaSlotState() };
      s.charas[65] = { charaNum: 65, location: "神社:居間", state: emptyCharaSlotState() };
    })).toBe(true);
  });

  it("K139_BE_SEEN returns 0 when master is alone", () => {
    expect(matches("K139_BE_SEEN() == 1", (s) => {
      // makeState's default chara 1 is co-located with master; remove
      // it so the "alone" path returns 0.
      delete s.charas[1];
      s.charas[139] = { charaNum: 139, location: "神社:居間", state: emptyCharaSlotState() };
    })).toBe(false);
  });
});

// ── fail-closed softening pins (2026-09-02 audit follow-up) ───────────────
//
// The fail-closed coverage audit (scripts/audit-fail-closed.ts) exposed two
// runtime decisions that silenced whole routes for reasons upstream would
// treat as a defined value, plus one convention mismatch:
//   1. NOWEX outside a command frame returned `null` (fail-closed), but
//      upstream NOWEX is command-local and cleared after every command —
//      the true no-frame value is 0 (game-state.ts KojoExecutionFrame doc).
//   2. SHIRAHU on an absent chara reported unsupported instead of taking
//      the readVar missing-slot→0 convention (absent = inert).
//   3. K2_* helpers on an absent chara reported unsupported for the same
//      reason; upstream short-circuits to "condition not met".
describe("fail-closed softening (NOWEX / SHIRAHU / K2 on absent chara)", () => {
  const probe = (raw: string, charaNum: number, mut?: (s: GameState) => void) => {
    const state = makeState(mut);
    const node = {
      type: "if" as const,
      arms: [{
        predicate: parsePredicate(raw),
        body: { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "hit", line: 1 }] },
      }],
      line: 1,
    };
    return resolveKojoNodeDetailed(node, charaNum, state, stubRng(0));
  };

  it("NOWEX reads resolve to 0 outside a command frame instead of silencing the route", () => {
    const resolved = probe("NOWEX:TARGET:2 == 0", 1);
    expect(resolved.status).toBe("resolved");
    expect(resolved.unsupportedPredicates).toEqual([]);
    expect(resolved.lines.map((l) => l.text)).toEqual(["hit"]);

    // A non-zero NOWEX comparison resolves too — it just takes the other arm
    // (single-arm if with nothing firing is "gated", never "unsupported").
    const other = probe("NOWEX:TARGET:2 >= 1", 1);
    expect(other.status).toBe("gated");
    expect(other.lines).toEqual([]);
  });

  it("NOWEX still reads the command frame when one exists", () => {
    const resolved = probe("NOWEX:TARGET:2 == 3", 1, (s) => {
      s.turnContext = {
        tflags: {},
        result: [],
        locals: [],
        selectCom: 300,
        frame: {
          actor: 0,
          target: 1,
          participants: [1],
          commandNo: 300,
          sourceByChara: {},
          nowExByChara: { 1: { 2: 3 } },
          args: [],
          results: [],
          roleAliases: {},
        },
      } as GameState["turnContext"];
    });
    expect(resolved.status).toBe("resolved");
    expect(resolved.lines.map((l) => l.text)).toEqual(["hit"]);
  });

  it("SHIRAHU on an absent chara is 0 (inert), not unsupported", () => {
    // makeState only has chara 1; probe chara 2.
    const resolved = probe("SHIRAHU(2) == 0", 1);
    expect(resolved.status).toBe("resolved");
    expect(resolved.unsupportedPredicates).toEqual([]);
    expect(resolved.lines.map((l) => l.text)).toEqual(["hit"]);
  });

  it("K2 mating helper on an absent chara short-circuits to 0, not unsupported", () => {
    const resolved = probe("K2_BASIC_CONDITION_IN_MATING(2) == 0", 1);
    expect(resolved.status).toBe("resolved");
    expect(resolved.unsupportedPredicates).toEqual([]);
    expect(resolved.lines.map((l) => l.text)).toEqual(["hit"]);
  });
  it("effects writing to an absent chara stay supported and no-op at apply", () => {
    const state = makeState();
    const node = {
      type: "seq" as const,
      children: [
        { type: "lines" as const, lines: [{ form: "PRINTFORML" as const, text: "greeting", line: 1 }] },
        {
          type: "effect" as const,
          effect: {
            kind: "set" as const,
            target: { ns: "CFLAG" as const, scope: 44 as never, id: 1221 },
            value: { kind: "number" as const, value: 0 },
            line: 2,
          },
        },
      ],
      line: 1,
    };
    const resolved = resolveKojoNodeDetailed(node, 1, state, stubRng(0));
    expect(resolved.status).toBe("resolved");
    expect(resolved.unsupportedEffects ?? resolved.unsupportedPredicates).toEqual([]);
    expect(resolved.lines.map((l) => l.text)).toEqual(["greeting"]);
    // The staged effect no-ops at commit (owner absent from the roster).
    const committed = applyKojoEffects(state, resolved.effects);
    expect(committed.charas[44]).toBeUndefined();
  });
});
