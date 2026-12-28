/**
 * Phase 6.1 / 神社闭环 v2 (刀一) — parser.test.ts.
 *
 * Pins the KojoParser's TREE output: IF/ELSEIF/ELSE chains become an
 * `if` node with one arm each (ELSE = `always`), nested IF/SELECTCASE
 * nest under their arm, and predicates parse into the faithful
 * `var_nonzero / var_eq / not / and / unknown / always` shapes the
 * runtime evaluates. (The flat `branches/subBranches/fallback` model
 * is gone — see parser-types.ts for why.)
 */

import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { extractFuncs } from "../../../importer/kojo/extractor.js";
import { parseFunc, parsePredicate } from "../../../importer/kojo/parser.js";
import type { KojoNode } from "../../../importer/kojo/parser-types.js";
import { resolveMinigameKojoNode, resolveKojoNode, resolveKojoNodeDetailed, resolveKojoNodeWithChoices } from "../../../runtime/kojo/static-router.js";
import { applyKojoEffects } from "../../../runtime/kojo/effects.js";
import type { GameState } from "../../../runtime/state/index.js";
import { emptyCharaSlotState } from "../../../runtime/state/index.js";
import { BASE_ID, CFLAG_ID, EQUIP_SLOT, FLAG_ID, MARK_ID, PALAM_ID, SOURCE_ID, TALENT_ID, TCVAR_ID, TEQUIP_ID } from "../../../runtime/state/settlement.js";
import { TFLAG_ID, setTflag } from "../../../runtime/state/tflag.js";
import { ITEM_ID } from "../../../runtime/state/items.js";
import { OMANEKIBEYA_ID } from "../../../runtime/world/omaneki.js";
import { STAIN_PART } from "../../../runtime/state/stain.js";
import { beginKojoExecutionFrame } from "../../../runtime/state/tflag.js";

const rng = {
  next: () => 0,
  int: () => 0,
  pick: <T,>(values: readonly T[]) => values[0]!,
};

function parserTestState(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8, date: 1, season: 1 },
    master: { charaNum: 0, location: "x", state: emptyCharaSlotState() },
    charas: { 1: { charaNum: 1, location: "x", state: emptyCharaSlotState() } },
    flagStore: {}, money: 0, eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

/** First child of the root seq, asserted to be an `if`. */
function topIf(body: KojoNode): Extract<KojoNode, { type: "if" }> {
  expect(body.type).toBe("seq");
  if (body.type !== "seq") throw new Error("not seq");
  const first = body.children[0]!;
  expect(first.type).toBe("if");
  if (first.type !== "if") throw new Error("not if");
  return first;
}

/** Flatten all line texts reachable from a node (ignores branching). */
function allTexts(node: KojoNode): string[] {
  switch (node.type) {
    case "lines": return node.lines.map((l) => l.text);
    case "seq": return node.children.flatMap(allTexts);
    case "if": return node.arms.flatMap((a) => allTexts(a.body));
    case "rand": return node.cases.flatMap(allTexts);
    case "for": return allTexts(node.body);
    case "repeat": return allTexts(node.body);
    case "while": return allTexts(node.body);
    case "break":
    case "continue":
      return [];
    case "select": return [
      ...node.cases.flatMap((candidate) => allTexts(candidate.body)),
      ...(node.defaultCase ? allTexts(node.defaultCase) : []),
    ];
    case "choice": return node.options.flatMap((o) => allTexts(o.body));
    case "local-set":
    case "result-set":
    case "return":
    case "effect":
    case "unsupported-effect":
      return [];
  }
}

/** First `choice` node reachable in the root seq (depth-first). */
function findChoice(node: KojoNode): Extract<KojoNode, { type: "choice" }> | null {
  if (node.type === "choice") return node;
  if (node.type === "seq") {
    for (const c of node.children) { const f = findChoice(c); if (f) return f; }
  }
  if (node.type === "if") {
    for (const a of node.arms) { const f = findChoice(a.body); if (f) return f; }
  }
  if (node.type === "rand") {
    for (const c of node.cases) { const f = findChoice(c); if (f) return f; }
  }
  if (node.type === "for") return findChoice(node.body);
  if (node.type === "repeat") return findChoice(node.body);
  if (node.type === "while") return findChoice(node.body);
  return null;
}

function findChoices(node: KojoNode): Extract<KojoNode, { type: "choice" }>[] {
  if (node.type === "choice") {
    return [node, ...node.options.flatMap((option) => findChoices(option.body))];
  }
  if (node.type === "seq") return node.children.flatMap(findChoices);
  if (node.type === "if") return node.arms.flatMap((arm) => findChoices(arm.body));
  if (node.type === "rand") return node.cases.flatMap(findChoices);
  if (node.type === "select") {
    return [
      ...node.cases.flatMap((candidate) => findChoices(candidate.body)),
      ...(node.defaultCase ? findChoices(node.defaultCase) : []),
    ];
  }
  if (node.type === "for" || node.type === "repeat" || node.type === "while") {
    return findChoices(node.body);
  }
  return [];
}

/** Texts in just one arm body. */
function armTexts(node: KojoNode): string[] {
  return allTexts(node);
}

describe("parsePredicate", () => {
  it("LOCAL / RESULT read bounded turn context while literal 1 is always", () => {
    expect(parsePredicate("LOCAL")).toEqual({
      kind: "truthy",
      value: { kind: "turn", field: "local", index: 0 },
    });
    expect(parsePredicate("RESULT")).toEqual({
      kind: "truthy",
      value: { kind: "turn", field: "result", index: 0 },
    });
    expect(parsePredicate("1")).toEqual({ kind: "always" });
  });

  it("bare TALENT:恋人 → var_nonzero (scope TARGET, id 7)", () => {
    expect(parsePredicate("TALENT:恋人")).toEqual({
      kind: "var_nonzero", ns: "TALENT", scope: "TARGET", id: 7,
    });
  });

  it("TALENT:恋人 == 1 → var_eq", () => {
    expect(parsePredicate("TALENT:恋人 == 1")).toEqual({
      kind: "var_eq", ns: "TALENT", scope: "TARGET", id: 7, value: 1,
    });
  });

  it("CFLAG:TARGET:睡眠 → var_nonzero scope TARGET id 313", () => {
    expect(parsePredicate("CFLAG:TARGET:睡眠")).toEqual({
      kind: "var_nonzero", ns: "CFLAG", scope: "TARGET", id: 313,
    });
  });

  it("CFLAG:MASTER:320 (numeric) → var_nonzero scope MASTER", () => {
    expect(parsePredicate("CFLAG:MASTER:320")).toEqual({
      kind: "var_nonzero", ns: "CFLAG", scope: "MASTER", id: 320,
    });
  });

  it("FLAG:時間停止 → var_nonzero ns FLAG scope GLOBAL id 70", () => {
    expect(parsePredicate("FLAG:時間停止")).toEqual({
      kind: "var_nonzero", ns: "FLAG", scope: "GLOBAL", id: 70,
    });
  });

  it("ITEM:プレイマット → global inventory count", () => {
    expect(parsePredicate("ITEM:プレイマット")).toEqual({
      kind: "var_nonzero", ns: "ITEM", scope: "GLOBAL", id: ITEM_ID.プレイマット,
    });

    const [fn] = extractFuncs(`@F
IF ITEM:プレイマット
  PRINTFORML has-item
ELSE
  PRINTFORML no-item
ENDIF
`);
    const current: GameState = {
      time: { tickValue: 0, dayIndex: 0, hourOfDay: 8, date: 1, season: 1 },
      master: { charaNum: 0, location: "x", state: emptyCharaSlotState() },
      charas: { 1: { charaNum: 1, location: "x", state: emptyCharaSlotState() } },
      flagStore: {}, money: 0, eventLog: [],
    };
    const parsed = parseFunc(fn!);
    const testRng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };
    expect(resolveKojoNode(parsed.body, 1, current, testRng).map((l) => l.text)).toEqual(["no-item"]);
    current.items = { [ITEM_ID.プレイマット]: 1 };
    expect(resolveKojoNode(parsed.body, 1, current, testRng).map((l) => l.text)).toEqual(["has-item"]);
  });

  it("!FLAG:時間停止 → not(var_nonzero)", () => {
    expect(parsePredicate("!FLAG:時間停止")).toEqual({
      kind: "not", inner: { kind: "var_nonzero", ns: "FLAG", scope: "GLOBAL", id: 70 },
    });
  });

  it("LOCAL && !FLAG:時間停止 → and[turn-local, not(...)]", () => {
    expect(parsePredicate("LOCAL && !FLAG:時間停止")).toEqual({
      kind: "and",
      parts: [
        {
          kind: "truthy",
          value: { kind: "turn", field: "local", index: 0 },
        },
        { kind: "not", inner: { kind: "var_nonzero", ns: "FLAG", scope: "GLOBAL", id: 70 } },
      ],
    });
  });

  it("unmodelled function calls become function-call predicates (task #3)", () => {
    // Task #3: bare `NAME(args...)` shapes that don't have a more specific
    // binding now surface as `function-call` instead of falling through to
    // `kind:"unknown"`. The runtime consults the function-call registry;
    // unregistered names return false with a non-fatal
    // `unknown-function:<name>` diagnostic so the route stays supported.
    expect(parsePredicate("UNMODELLED_KOJO_HELPER(TARGET)")).toEqual({
      kind: "function-call",
      name: "UNMODELLED_KOJO_HELPER",
      args: ["TARGET"],
    });
  });

  it("parses FIRSTTIME's query flag and explicit character-memory owner", () => {
    expect(parsePredicate('FIRSTTIME("event", 1, -1)')).toEqual({
      kind: "memory_first",
      memory: "FIRSTTIME",
      key: '"event"',
      update: false,
      scope: "MASTER",
    });
    expect(parsePredicate('FIRSTTIME(@"{SELECTCOM}口上", 0, 42)')).toEqual({
      kind: "memory_first",
      memory: "FIRSTTIME",
      key: '@"{SELECTCOM}口上"',
      update: true,
      scope: 42,
    });
    expect(parsePredicate("FIRSTTIME(TFLAG:50 + 500)")).toEqual({
      kind: "memory_first",
      memory: "FIRSTTIME",
      key: "TFLAG:50 + 500",
      keyValue: {
        kind: "add",
        parts: [
          { kind: "var", ns: "TFLAG", scope: "GLOBAL", id: 50 },
          { kind: "number", value: 500 },
        ],
      },
      update: true,
      scope: "TARGET",
    });
    // `TRAINNAME:SELECTCOM` — the command first-run gate used by K16/K35/K43/
    // K67. Must stay a `memory_first` literal key (runtime resolves it to a
    // per-command slot); falling through to function-call makes it always
    // false and wrongly triggers the non-first-run branch.
    expect(parsePredicate("FIRSTTIME(TRAINNAME:SELECTCOM)")).toEqual({
      kind: "memory_first",
      memory: "FIRSTTIME",
      key: "TRAINNAME:SELECTCOM",
      update: true,
      scope: "TARGET",
    });
    expect(parsePredicate("FIRSTTIME(TRAINNAME:SELECTCOM, 1, -1)")).toEqual({
      kind: "memory_first",
      memory: "FIRSTTIME",
      key: "TRAINNAME:SELECTCOM",
      update: false,
      scope: "MASTER",
    });
    // Dynamic STRING keys (K70 DISHNAME / K77 FESTIVAL()+"_N") stay
    // memory_first with an evaluable keyValue instead of falling through
    // to the always-false function-call path.
    expect(parsePredicate("FIRSTTIME(DISHNAME)")).toEqual({
      kind: "memory_first",
      memory: "FIRSTTIME",
      key: "DISHNAME",
      keyValue: { kind: "dish_name" },
      update: true,
      scope: "TARGET",
    });
    const festival = parsePredicate('FIRSTTIME(FESTIVAL() + "_1")');
    expect(festival.kind).toBe("memory_first");
    if (festival.kind === "memory_first") {
      expect(festival.key).toBe('FESTIVAL() + "_1"');
      expect(festival.keyValue).toMatchObject({
        kind: "add",
        parts: [
          { kind: "function-call-stub", name: "FESTIVAL" },
          { kind: "string_literal", value: "_1" },
        ],
      });
    }
    // Task #3: bare `FIRSTTIME("event", ARG)` falls through to the
    // function-call predicate (ARG is a non-literal scope, so the
    // memory_first branch's scopeArg validation rejects it; the new
    // function-call branch catches the rest).
    const fallback = parsePredicate('FIRSTTIME("event", ARG)');
    expect(fallback.kind).toBe("function-call");
  });

  it("resolves upstream [[character]] aliases for values, variable scopes, and FIRSTTIME owners", () => {
    expect(parsePredicate("TALENT:[[小铃]]:恋慕")).toEqual({
      kind: "var_nonzero", ns: "TALENT", scope: 70, id: 3,
    });
    expect(parsePredicate('FIRSTTIME("初吻", 1, [[琪斯美]])')).toEqual({
      kind: "memory_first",
      memory: "FIRSTTIME",
      key: '"初吻"',
      update: false,
      scope: 83,
    });
    expect(parsePredicate('FIRSTTIME("初吻", 1, [[皮絲]])')).toMatchObject({
      kind: "memory_first",
      scope: 111,
    });
  });

  it("normalizes target-kojo's shared numeric and transparent helper forms", () => {
    expect(parsePredicate("INRANGE(TIME, 360, 540)")).toEqual({
      kind: "truthy",
      value: {
        kind: "in_range",
        value: { kind: "time", index: 0 },
        min: { kind: "number", value: 360 },
        max: { kind: "number", value: 540 },
      },
    });
    expect(parsePredicate('YOUBI_MATCH(DAY, "月水")')).toEqual({
      kind: "truthy",
      value: { kind: "youbi_match", day: { kind: "day", index: 0 }, weekdays: "月水" },
    });
    expect(parsePredicate("GET_UWAKI_HISTORY(42, 29) == 2")).toMatchObject({
      kind: "compare",
      left: {
        kind: "uwaki_history",
        witness: { kind: "number", value: 42 },
        partner: { kind: "number", value: 29 },
      },
      right: { kind: "number", value: 2 },
    });
    expect(parsePredicate("K42_BOKKI() >= 2")).toMatchObject({
      kind: "compare",
      left: { kind: "erect", subject: { kind: "subject", scope: "MASTER" } },
      right: { kind: "number", value: 2 },
    });
    expect(parsePredicate("TIME % 60 == 0")).toMatchObject({
      kind: "compare",
      left: { kind: "binary", op: "%" },
      right: { kind: "number", value: 0 },
    });
    expect(parsePredicate("MONEY == 100")).toMatchObject({
      kind: "compare",
      left: { kind: "state", field: "money" },
      right: { kind: "number", value: 100 },
    });
    expect(parsePredicate("仕事中チェック(30)")).toEqual({
      kind: "truthy",
      value: { kind: "working", subject: { kind: "number", value: 30 } },
    });
    expect(parsePredicate("TALENT:MASTER:恋人 == NO:99")).toMatchObject({
      kind: "var_eq",
      scope: "MASTER",
      value: 99,
    });
    expect(parsePredicate("CFLAG:MASTER:現在位置 == 情人旅館")).toMatchObject({
      kind: "var_eq",
      scope: "MASTER",
      value: 935,
    });
    expect(parsePredicate("MAIN_MAP == MAP神社")).toMatchObject({
      kind: "compare",
      left: { kind: "state", field: "main_map" },
      right: { kind: "number", value: 0 },
    });
    const [declaredMainMap] = extractFuncs(`@F
IF MAIN_MAP == MAP神社
	PRINTFORMW shrine
ENDIF
`);
    expect(parseFunc(declaredMainMap!, undefined, { namedLocals: ["MAIN_MAP"] }).body)
      .toMatchObject({
        children: [{
          type: "if",
          arms: [{
            predicate: {
              kind: "compare",
              left: { kind: "state", field: "main_map" },
            },
          }],
        }],
      });
    expect(parsePredicate("CFLAG:MASTER:現在位置 == P8廚房")).toMatchObject({
      kind: "var_eq",
      scope: "MASTER",
      value: 8,
    });
    expect(parsePredicate('FESTIVAL() == "十五夜"')).toEqual({
      kind: "festival_compare",
      op: "==",
      expected: "十五夜",
    });
  });

  it("types common calendar, sleep, and aggregate helpers instead of emitting stubs", () => {
    expect(parsePredicate('GET_MONTH() == "夏之月"')).toMatchObject({
      kind: "compare",
      left: { kind: "get_month" },
    });
    expect(parsePredicate('NAME_MOON(DAY:3) == "望月"')).toMatchObject({
      kind: "compare",
      left: { kind: "name_moon", date: { kind: "day", index: 3 } },
    });
    expect(parsePredicate("NEMUKE() >= 720")).toMatchObject({
      kind: "compare",
      left: { kind: "nemuke" },
    });
    expect(parsePredicate("LOVER_COUNT() >= 2")).toMatchObject({
      kind: "compare",
      left: { kind: "lover_count" },
    });
    expect(parsePredicate("CMATCH(TALENT:恋慕, 1) > 0")).toMatchObject({
      kind: "compare",
      left: { kind: "cmatch", ns: "TALENT", expected: { kind: "number", value: 1 } },
    });
    expect(parsePredicate('DATENAME_PLACE(1) == "博麗神社"')).toMatchObject({
      kind: "compare",
      left: { kind: "date_name", field: "place" },
    });
    expect(parsePredicate("CHK_FOCUS(927, CFLAG:MASTER:現在位置, 930)")).toMatchObject({
      kind: "truthy",
      value: { kind: "in_range", min: { kind: "number", value: 927 }, max: { kind: "number", value: 930 } },
    });
    expect(parsePredicate('TASTE_REACTION("辣")')).toEqual({
      kind: "truthy",
      value: { kind: "taste_reaction", tag: "辣" },
    });
    expect(parsePredicate("K17_MAS_ALICE_CHECK_CHILD()")).toEqual({
      kind: "truthy",
      value: { kind: "k17_master_alice_child" },
    });
  });

  it("parses OPENPLACE only for canonical character-location references", () => {
    expect(parsePredicate("OPENPLACE(CFLAG:MASTER:現在位置) >= 2")).toEqual({
      kind: "compare",
      left: { kind: "open_place", scope: "MASTER" },
      op: ">=",
      right: { kind: "number", value: 2 },
    });
    expect(parsePredicate("OPENPLACE(TFLAG:50) >= 2")).toMatchObject({ kind: "unknown" });
  });

  it("parses Eiki's argument-free exceptional-outfit helper", () => {
    expect(parsePredicate("K30_CHECK_HEN_T() == 1")).toEqual({
      kind: "compare",
      left: { kind: "k30_check_hen_t" },
      op: "==",
      right: { kind: "number", value: 1 },
    });
    // Task #3: argument-carrying form is now a function-call predicate.
    expect(parsePredicate("K30_CHECK_HEN_T(TARGET)")).toEqual({
      kind: "function-call",
      name: "K30_CHECK_HEN_T",
      args: ["TARGET"],
    });
  });

  it("parses Eiki's argument-free intoxication helper", () => {
    expect(parsePredicate("K30_DRUNK() > 1")).toEqual({
      kind: "compare",
      left: { kind: "k30_drunk" },
      op: ">",
      right: { kind: "number", value: 1 },
    });
    expect(parsePredicate("K30_DRUNK(TARGET)")).toEqual({
      kind: "function-call",
      name: "K30_DRUNK",
      args: ["TARGET"],
    });
  });

  it("parses Sakuya's argument-free hate-or-anger helper", () => {
    expect(parsePredicate("K15_HATE_ANGER() == 1")).toEqual({
      kind: "compare",
      left: { kind: "k15_hate_anger" },
      op: "==",
      right: { kind: "number", value: 1 },
    });
    expect(parsePredicate("K15_HATE_ANGER(TARGET)")).toEqual({
      kind: "function-call",
      name: "K15_HATE_ANGER",
      args: ["TARGET"],
    });
  });

  it("parses Ruukoto's private helper family with its TARGET default", () => {
    expect(parsePredicate("K2_EXCESSIVE_STATURE_GAP() == 2")).toEqual({
      kind: "compare",
      left: {
        kind: "k2_helper",
        helper: "excessive_stature_gap",
        subject: { kind: "subject", scope: "TARGET" },
      },
      op: "==",
      right: { kind: "number", value: 2 },
    });
    expect(parsePredicate("K2_BASIC_CONDITION_IN_MATING(TARGET)")).toEqual({
      kind: "truthy",
      value: {
        kind: "k2_helper",
        helper: "basic_condition_in_mating",
        subject: { kind: "subject", scope: "TARGET" },
      },
    });
    expect(parsePredicate("K2_SEXUAL_FRANKNESS(0)")).toEqual({
      kind: "truthy",
      value: {
        kind: "k2_helper",
        helper: "sexual_frankness",
        subject: { kind: "number", value: 0 },
      },
    });
    // Task #3: helper forms with too many args fall through to
    // function-call (k2_helper parser only accepts up to 1 arg).
    expect(parsePredicate("K2_BASIC_CONDITION_IN_MATING(TARGET, MASTER)"))
      .toEqual({
        kind: "function-call",
        name: "K2_BASIC_CONDITION_IN_MATING",
        args: ["TARGET", "MASTER"],
      });
  });

  it("promotes generated-table namespaces and non-equality comparisons", () => {
    expect(parsePredicate("EXP:出産経験 >= 1")).toMatchObject({
      kind: "compare",
      left: { kind: "var", ns: "EXP", id: 81 },
      op: ">=",
      right: { kind: "number", value: 1 },
    });
    expect(parsePredicate("BASE:情緒 < MAXBASE:情緒")).toMatchObject({
      kind: "compare",
      left: { kind: "var", ns: "BASE", id: 10 },
      op: "<",
      right: { kind: "var", ns: "MAXBASE", id: 10 },
    });
    expect(parsePredicate("TFLAG:193 == 1")).toEqual({
      kind: "var_eq",
      ns: "TFLAG",
      scope: "GLOBAL",
      id: 193,
      value: 1,
    });
    expect(parsePredicate("MARK:不埒刻印")).toEqual({
      kind: "var_nonzero",
      ns: "MARK",
      scope: "TARGET",
      id: 2,
    });
  });

  it("types subject and bit-mask expressions instead of dropping them", () => {
    expect(parsePredicate("TARGET == 57")).toEqual({
      kind: "compare",
      left: { kind: "subject", scope: "TARGET" },
      op: "==",
      right: { kind: "number", value: 57 },
    });
    expect(parsePredicate("TCVAR:PLAYER:100 == TARGET")).toMatchObject({
      kind: "compare",
      left: { kind: "var", ns: "TCVAR", scope: "MASTER", id: 100 },
      right: { kind: "subject", scope: "TARGET" },
    });
    expect(parsePredicate("TALENT:TARGET:2 & 2")).toMatchObject({
      kind: "truthy",
      value: { kind: "binary", op: "&" },
    });
  });

  it("parses the bounded KOJO helper subset with nested arguments", () => {
    expect(parsePredicate("陷落状态() >= 3")).toEqual({
      kind: "compare",
      left: {
        kind: "relationship_state",
        flavor: "fall",
        subject: { kind: "subject", scope: "TARGET" },
      },
      op: ">=",
      right: { kind: "number", value: 3 },
    });
    expect(parsePredicate("陥落状態(67) == 4")).toMatchObject({
      kind: "compare",
      left: {
        kind: "relationship_state",
        flavor: "fall",
        subject: { kind: "number", value: 67 },
      },
    });
    expect(parsePredicate("情感狀態(TARGET) == 1")).toMatchObject({
      kind: "compare",
      left: { kind: "relationship_state", flavor: "emotion" },
    });
    expect(parsePredicate("GETBIT(CFLAG:31, 0)")).toEqual({
      kind: "truthy",
      value: {
        kind: "get_bit",
        value: { kind: "var", ns: "CFLAG", scope: "TARGET", id: 31 },
        bit: { kind: "number", value: 0 },
      },
    });
    expect(parsePredicate("GETBIT (CFLAG:31, 1)")).toMatchObject({
      kind: "truthy",
      value: {
        kind: "get_bit",
        bit: { kind: "number", value: 1 },
      },
    });
    expect(parsePredicate("GROUPMATCH(天候, 8, 10, 11, 12)")).toEqual({
      kind: "truthy",
      value: {
        kind: "group_match",
        value: { kind: "time", index: 5 },
        candidates: [
          { kind: "number", value: 8 },
          { kind: "number", value: 10 },
          { kind: "number", value: 11 },
          { kind: "number", value: 12 },
        ],
      },
    });
    expect(parsePredicate("GROUPMATCH(GETBIT(CFLAG:31, 0), 0, 1)")).toMatchObject({
      kind: "truthy",
      value: {
        kind: "group_match",
        value: { kind: "get_bit" },
      },
    });
    expect(parsePredicate("INROOM(CFLAG:MASTER:現在位置)")).toEqual({
      kind: "truthy",
      value: { kind: "in_room", scope: "MASTER" },
    });
    expect(parsePredicate("BATHCHECK(CFLAG:MASTER:現在位置)")).toEqual({
      kind: "truthy",
      value: { kind: "location_test", test: "bath", scope: "MASTER" },
    });
    expect(parsePredicate("BATHROOM()")).toEqual({
      kind: "truthy",
      value: { kind: "location_test", test: "bathroom", scope: "MASTER" },
    });
    expect(parsePredicate("OUTROOF(CFLAG:TARGET:現在位置)")).toEqual({
      kind: "truthy",
      value: { kind: "location_test", test: "out_roof", scope: "TARGET" },
    });
    expect(parsePredicate("IN_HOME(CFLAG:MASTER:現在位置)")).toEqual({
      kind: "truthy",
      value: { kind: "location_test", test: "in_home", scope: "MASTER" },
    });
    expect(parsePredicate("AT_HOME(MASTER)")).toEqual({
      kind: "truthy",
      value: { kind: "at_home", subject: { kind: "subject", scope: "MASTER" } },
    });
    expect(parsePredicate("CHK_DATENOW(CFLAG:TARGET:约会中)")).toMatchObject({
      kind: "truthy",
      value: { kind: "date_now", mapId: { kind: "var", ns: "CFLAG", scope: "TARGET" } },
    });
    expect(parsePredicate("GET_TARGETNUM() >= 2")).toEqual({
      kind: "compare",
      left: { kind: "target_count" },
      op: ">=",
      right: { kind: "number", value: 2 },
    });
    expect(parsePredicate("充填率(TARGET, 1, 1) > 30")).toEqual({
      kind: "compare",
      left: {
        kind: "fill_rate",
        scope: "TARGET",
        bodyPart: 1,
        cumulative: true,
      },
      op: ">",
      right: { kind: "number", value: 30 },
    });
  });

  it("keeps unproved helper forms unknown", () => {
    // Task #3: bare `NAME(args...)` shapes that don't have a more specific
    // binding now surface as `function-call` instead of `unknown`.
    expect(parsePredicate("充填率(TARGET, 6)").kind).toBe("function-call");
    expect(parsePredicate("充填率(TARGET, 1, 2)").kind).toBe("function-call");
    // INROOM has a dedicated parser path; the bare-name helper inside the
    // parens is preserved verbatim as a single function-call argument.
    const inroom = parsePredicate("INROOM(CFLAG:好感度)");
    expect(inroom.kind).toBe("function-call");
    if (inroom.kind === "function-call") {
      expect(inroom.args).toEqual(["CFLAG:好感度"]);
    }
    // GROUPMATCH has a dedicated `group_match` KojoValue kind and parses
    // through that path; it doesn't surface as `function-call`.
    const gm = parsePredicate("GROUPMATCH(天候, UNKNOWN())");
    expect(gm.kind === "function-call" || gm.kind === "truthy").toBe(true);
  });

  // Phase 8 朝夜挨拶 — ARG sub-id predicates (EVENT-arm greeting bodies).
  it("ARG == n / ARG:N == n → arg_eq; bare ARG → arg_nonzero", () => {
    expect(parsePredicate("ARG == 2")).toEqual({ kind: "arg_eq", index: 0, value: 2 });
    expect(parsePredicate("ARG:1 == 1")).toEqual({ kind: "arg_eq", index: 1, value: 1 });
    expect(parsePredicate("ARG")).toEqual({ kind: "arg_nonzero", index: 0 });
    expect(parsePredicate("ARG:3")).toEqual({ kind: "arg_nonzero", index: 3 });
  });

  // Task #4: bare-identifier comparison fallback. `parseValue` returns
  // null for whole tokens it can't resolve as a typed `var` / `arg` /
  // `rand` — but the modern symbol table knows about system identifiers
  // like MODE/DISH_TYPE/iRT/LOCALS/NAME:MASTER/CALLNAME:MASTER etc.
  // When the comparison branch can't bind both sides, capture the
  // comparison as `system_var_compare`. Runtime resolves each side
  // through `resolveSystemVarAccessor`; missing bindings become empty
  // string and the comparison fails closed.
  it("system_var_compare captures MODE / DISH_TYPE / DISH_DRG / iRT comparisons (task #4)", () => {
    expect(parsePredicate('MODE == "指令"')).toEqual({
      kind: "system_var_compare",
      left: "MODE",
      op: "==",
      right: '"指令"',
    });
    expect(parsePredicate('MODE == "デイリー"')).toEqual({
      kind: "system_var_compare",
      left: "MODE",
      op: "==",
      right: '"デイリー"',
    });
    expect(parsePredicate('DISH_TYPE == "甜点"')).toEqual({
      kind: "compare",
      left: { kind: "dish_type" },
      op: "==",
      right: { kind: "string_literal", value: "甜点" },
    });
    // K17's relational literal pattern — author-side identifier on
    // both sides. LHS becomes bare ident, RHS bare ident; parser
    // preserves both as bare strings.
    expect(parsePredicate("iRT >= K17C_恋慕")).toEqual({
      kind: "system_var_compare",
      left: "iRT",
      op: ">=",
      right: "K17C_恋慕",
    });
    expect(parsePredicate("iRT >= K17C_思慕幽会")).toEqual({
      kind: "system_var_compare",
      left: "iRT",
      op: ">=",
      right: "K17C_思慕幽会",
    });
  });

  it("system_var_compare captures CJK, namespaced, and literal patterns (task #4)", () => {
    // bare CJK ident — `前面指令` is K42's stored previous-command label
    expect(parsePredicate('前面指令 == "V挿入"')).toEqual({
      kind: "system_var_compare",
      left: "前面指令",
      op: "==",
      right: '"V挿入"',
    });
    // namespaced NAME / CALLNAME / LOCALS — these go through
    // resolveSystemVarAccessor per side.
    expect(parsePredicate('NAME:MASTER != "你"')).toMatchObject({
      kind: "compare",
      left: { kind: "character_name", field: "NAME" },
      op: "!=",
      right: { kind: "string_literal", value: "你" },
    });
    expect(parsePredicate('CALLNAME:MASTER != "你"')).toMatchObject({
      kind: "compare",
      left: { kind: "character_name", field: "CALLNAME" },
      op: "!=",
      right: { kind: "string_literal", value: "你" },
    });
    // LOCALS is parsed by parseValue as string_local (task #5 LOCALS
    // template support), so the comparison shape is preserved rather
    // than demoted to system_var_compare.
    expect(parsePredicate('LOCALS == ""')).toEqual({
      kind: "compare",
      left: { kind: "string_local", index: 0 },
      op: "==",
      right: { kind: "string_literal", value: "" },
    });
  });

  it("keeps strong-typed paths in front of system_var_compare (task #4)", () => {
    // strong typed forms shouldn't fall through to system_var_compare:
    // CFLAG:既成事實 is handled by parseUnknownVarRef via bare-ident
    // fallback before the comparison branch sees it (scope-defaulted).
    // var_eq / arg_eq / rand_eq keep their typed shape.
    expect(parsePredicate("CFLAG:70 == 1").kind).toBe("var_eq");
    expect(parsePredicate("ARG == 4").kind).toBe("arg_eq");
    expect(parsePredicate("RAND:3 == 2").kind).toBe("rand_eq");
    // NS-prefixed TALENT:恋慕 resolves through parseVarRef to var_nonzero.
    // The author's K17C_* custom CFLAG hits parseUnknownVarRef instead.
    expect(parsePredicate("TALENT:恋慕").kind).toBe("var_nonzero");
    expect(parsePredicate("CFLAG:K17C_恋慕").kind).toBe("unknown_var_nonzero");
  });

  // Task #4: bare system identifier standalone (no comparison) and the
  // empty-predicate edge case.
  it("system_var_compare captures bare system idents and empty predicates (task #4)", () => {
    // `IF DISH_DRG` / `IF DAYEVENT_SCENARIO` / `IF MODE` style — these
    // didn't fit any typed parseValue shape and previously fell through
    // to `unknown`.
    expect(parsePredicate("DISH_DRG")).toEqual({
      kind: "truthy",
      value: { kind: "dish_number", field: "drg" },
    });
    expect(parsePredicate("DAYEVENT_SCENARIO")).toEqual({
      kind: "system_var_compare",
      left: "DAYEVENT_SCENARIO",
      op: "==",
      right: "",
    });
    expect(parsePredicate("MODE")).toEqual({
      kind: "system_var_compare",
      left: "MODE",
      op: "==",
      right: "",
    });
    // Empty predicate (no expression tokens left after stripping)
    // promotes to `always` so the route stays supported and the body
    // still emits.
    expect(parsePredicate("")).toEqual({ kind: "always" });
    expect(parsePredicate("  ")).toEqual({ kind: "always" });
  });

  it("LOCAL:1 && ARG == 2 → and[turn-local, arg_eq]", () => {
    expect(parsePredicate("LOCAL:1 && ARG == 2")).toEqual({
      kind: "and",
      parts: [
        {
          kind: "truthy",
          value: { kind: "turn", field: "local", index: 1 },
        },
        { kind: "arg_eq", index: 0, value: 2 },
      ],
    });
  });
});

describe("function result capture", () => {
  it("captures RESULT slots and a SIF-guarded RETURN for function contracts", () => {
    const [fn] = extractFuncs(`@DIARY_K1_1_HAPPEN
RESULT:1 = 3
RESULT:2 = 0
SIF DAY >= 2
  RETURN 1
`);
    const parsed = parseFunc(fn!, undefined, {
      captureFunctionResults: true,
    });
    expect(parsed.body).toMatchObject({
      type: "seq",
      children: [
        {
          type: "result-set",
          index: 1,
          op: "set",
          value: { kind: "number", value: 3 },
        },
        {
          type: "result-set",
          index: 2,
          op: "set",
          value: { kind: "number", value: 0 },
        },
        {
          type: "if",
          arms: [{
            predicate: {
              kind: "compare",
              left: { kind: "day", index: 0 },
              op: ">=",
              right: { kind: "number", value: 2 },
            },
            body: {
              type: "seq",
              children: [{
                type: "return",
                value: { kind: "number", value: 1 },
              }],
            },
          }],
        },
      ],
    });

    const ordinary = parseFunc(fn!);
    expect(ordinary.body).toMatchObject({
      type: "seq",
      children: [
        { type: "result-set", index: 1, op: "set", value: { kind: "number", value: 3 } },
        { type: "result-set", index: 2, op: "set", value: { kind: "number", value: 0 } },
        {
          type: "if",
          arms: [{
            predicate: {
              kind: "compare",
              left: { kind: "day", index: 0 },
              op: ">=",
              right: { kind: "number", value: 2 },
            },
            body: {
              type: "seq",
              children: [{ type: "return", value: { kind: "number", value: 1 } }],
            },
          }],
        },
      ],
    });
  });

  it("stops ordinary dialogue at RETURN instead of rendering trailing text", () => {
    const [fn] = extractFuncs(`@F
PRINTFORML before-return
RETURN
PRINTFORML must-not-render
`);
    const parsed = parseFunc(fn!);
    expect(parsed.body).toMatchObject({
      type: "seq",
      children: [
        { type: "lines" },
        { type: "return", value: { kind: "number", value: 0 } },
        { type: "lines" },
      ],
    });
    const testRng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };
    expect(resolveKojoNode(parsed.body, 1, {} as GameState, testRng, []).map((line) => line.text))
      .toEqual(["before-return"]);
  });
});

describe("parseFunc — IF/ELSEIF/ELSE → if node with arms", () => {
  it("extracts approved assignments and bit operations as effect nodes", () => {
    const [fn] = extractFuncs(`@F
CFLAG:TARGET:9 = 1
CFLAG:TARGET:9 += 3
SETBIT FLAG:1000, 2
CLEARBIT FLAG:1000, 1
`);
    const body = parseFunc(fn!).body;
    if (body.type !== "seq") throw new Error("not seq");
    expect(body.children.map((child) => child.type)).toEqual([
      "effect",
      "effect",
      "effect",
      "effect",
    ]);
    expect(body.children.map((child) => child.type === "effect" ? child.effect.kind : null))
      .toEqual(["set", "add", "set-bit", "clear-bit"]);
  });

  it("extracts persistent stat writes through the same generic effect contract", () => {
    const [fn] = extractFuncs(`@F
BASE:MASTER:勃起 = MAXBASE:MASTER:勃起
MAXBASE:TARGET:体力 += 100
PALAM:TARGET:潤滑 = PALAMLV:3
`);
    const body = parseFunc(fn!).body;
    if (body.type !== "seq") throw new Error("not seq");
    expect(body.children).toMatchObject([
      { type: "effect", effect: { kind: "set", target: { ns: "BASE", scope: "MASTER" } } },
      { type: "effect", effect: { kind: "add", target: { ns: "MAXBASE", scope: "TARGET" } } },
      { type: "effect", effect: { kind: "set", target: { ns: "PALAM", scope: "TARGET" } } },
    ]);
  });

  it("extracts SOURCE and NOWEX writes as frame-local effects", () => {
    const [fn] = extractFuncs(`@F
SOURCE:TARGET:反感 += 5
NOWEX:MASTER:11 = 1
`);
    const body = parseFunc(fn!).body;
    if (body.type !== "seq") throw new Error("not seq");
    expect(body.children).toMatchObject([
      { type: "effect", effect: { kind: "add", target: { ns: "SOURCE", scope: "TARGET" } } },
      { type: "effect", effect: { kind: "set", target: { ns: "NOWEX", scope: "MASTER" } } },
    ]);

    const initial: GameState = {
      time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
      master: { charaNum: 0, location: "test", state: emptyCharaSlotState() },
      charas: { 1: { charaNum: 1, location: "test", state: emptyCharaSlotState() } },
      flagStore: {}, money: 0, eventLog: [],
      readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
    };
    const frame = beginKojoExecutionFrame(initial, 0, 1, 777);
    frame.sourceByChara[1] = { [SOURCE_ID.反感]: 10 };
    const resolution = resolveKojoNodeDetailed(parseFunc(fn!).body, 1, initial, rng);
    expect(resolution.unsupportedEffects).toEqual([]);
    const committed = applyKojoEffects(initial, resolution.effects);
    expect(committed.turnContext?.frame?.sourceByChara[1]?.[SOURCE_ID.反感]).toBe(15);
    expect(committed.turnContext?.frame?.nowExByChara[0]?.[11]).toBe(1);
    expect(committed.master.state).not.toHaveProperty("SOURCE");
  });

  it("commits TIME increments through the authoritative clock", () => {
    const [fn] = extractFuncs(`@F
TIME += 30
`);
    const initial: GameState = {
      time: { tickValue: 60, dayIndex: 0, hourOfDay: 1 },
      master: { charaNum: 0, location: "test", state: emptyCharaSlotState() },
      charas: { 1: { charaNum: 1, location: "test", state: emptyCharaSlotState() } },
      flagStore: {}, money: 0, eventLog: [],
      readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
    };
    const resolution = resolveKojoNodeDetailed(parseFunc(fn!).body, 1, initial, rng);
    expect(resolution.unsupportedEffects).toEqual([]);
    const committed = applyKojoEffects(initial, resolution.effects);
    expect(committed.time.tickValue).toBe(90);
    expect(committed.time.hourOfDay).toBe(1);
  });

  it("produces one arm per IF/ELSEIF/ELSE, in order", () => {
    const erb = `@M_KOJO_TEST
IF TALENT:恋慕
\tPRINTFORML first-arm-line
ELSEIF TALENT:思慕
\tPRINTFORML second-arm-line
ELSE
\tPRINTFORML else-line
ENDIF
`;
    const [fn] = extractFuncs(erb);
    const node = topIf(parseFunc(fn!).body);
    expect(node.arms).toHaveLength(3);

    expect(node.arms[0]!.predicate).toEqual({ kind: "var_nonzero", ns: "TALENT", scope: "TARGET", id: 3 });
    expect(armTexts(node.arms[0]!.body)).toEqual(["first-arm-line"]);

    expect(node.arms[1]!.predicate).toEqual({ kind: "var_nonzero", ns: "TALENT", scope: "TARGET", id: 8 });
    expect(armTexts(node.arms[1]!.body)).toEqual(["second-arm-line"]);

    // ELSE → always (catch-all).
    expect(node.arms[2]!.predicate).toEqual({ kind: "always" });
    expect(armTexts(node.arms[2]!.body)).toEqual(["else-line"]);
  });

  it("handles IF with no ELSEIF/ELSE (single arm)", () => {
    const erb = `@F
IF TALENT:恋人
\tPRINTFORML lone-arm
ENDIF
`;
    const [fn] = extractFuncs(erb);
    const node = topIf(parseFunc(fn!).body);
    expect(node.arms).toHaveLength(1);
    expect(node.arms[0]!.predicate).toEqual({ kind: "var_nonzero", ns: "TALENT", scope: "TARGET", id: 7 });
    expect(armTexts(node.arms[0]!.body)).toEqual(["lone-arm"]);
  });

  it("nests a deeper IF inside its enclosing arm (no flattening)", () => {
    const erb = `@F
IF TALENT:恋慕
\tPRINTFORML outer
\tIF CFLAG:MASTER:320
\t\tPRINTFORML inner-first
\tELSE
\t\tPRINTFORML inner-second
\tENDIF
ENDIF
`;
    const [fn] = extractFuncs(erb);
    const node = topIf(parseFunc(fn!).body);
    const arm0 = node.arms[0]!.body;
    expect(arm0.type).toBe("seq");
    if (arm0.type !== "seq") throw new Error("not seq");
    // arm0 = [ lines("outer"), if{ ... } ]
    expect(arm0.children[0]).toMatchObject({ type: "lines" });
    const innerIf = arm0.children[1]!;
    expect(innerIf.type).toBe("if");
    if (innerIf.type !== "if") throw new Error("not if");
    expect(innerIf.arms).toHaveLength(2);
    expect(armTexts(innerIf.arms[0]!.body)).toEqual(["inner-first"]);
    expect(armTexts(innerIf.arms[1]!.body)).toEqual(["inner-second"]);
  });

  it("preserves SELECTCASE RAND values and CASEELSE probability through a select node", () => {
    const erb = `@F
SELECTCASE RAND:4
CASE 0
\tPRINTFORML zero
CASE 1
\tPRINTFORML one-a
\tPRINTFORML one-b
CASEELSE
\tPRINTFORML fallback
ENDSELECT
`;
    const [fn] = extractFuncs(erb);
    const body = parseFunc(fn!).body;
    if (body.type !== "seq") throw new Error("not seq");
    const select = body.children[0]!;
    expect(select.type).toBe("select");
    if (select.type !== "select") throw new Error("not select");
    expect(select.selector).toEqual({ kind: "rand", max: 4 });
    expect(select.cases).toHaveLength(2);
    expect(select.cases[0]!.values).toEqual([0]);
    expect(allTexts(select.cases[0]!.body)).toEqual(["zero"]);
    expect(select.cases[1]!.values).toEqual([1]);
    expect(allTexts(select.cases[1]!.body)).toEqual(["one-a", "one-b"]);
    expect(allTexts(select.defaultCase!)).toEqual(["fallback"]);
  });

  it("captures PRINT/PRINTFORM* forms verbatim (inline + W/DW/DL/D/L)", () => {
    const erb = `@F
IF TALENT:恋慕
\tPRINT raw
\tPRINTW rawW
\tPRINTD rawD
\tPRINTDW rawDW
\tPRINTDL rawDL
\tPRINTFORM form
\tPRINTFORMW formW
\tPRINTFORMDW formDW
\tPRINTFORMDL formDL
\tPRINTFORMD formD
\tPRINTFORML formFORML
\tPRINTL formL
ENDIF
`;
    const [fn] = extractFuncs(erb);
    const node = topIf(parseFunc(fn!).body);
    const arm = node.arms[0]!.body;
    if (arm.type !== "seq") throw new Error("not seq");
    const lines = arm.children[0]!;
    if (lines.type !== "lines") throw new Error("not lines");
    expect(lines.lines.map((l) => l.form)).toEqual([
      "PRINT", "PRINTW", "PRINTD", "PRINTDW", "PRINTDL", "PRINTFORM",
      "PRINTFORMW", "PRINTFORMDW", "PRINTFORMDL", "PRINTFORMD",
      "PRINTFORML", "PRINTL",
    ]);
  });

  it("parses PRINTFORM text containing equals as dialogue, not an assignment", () => {
    const [fn] = extractFuncs(`@F
PRINTFORML 条件：1 = 1
PRINTFORMW A=B
`);
    const out = parseFunc(fn!);
    expect(allTexts(out.body)).toEqual(["条件：1 = 1", "A=B"]);
    expect(JSON.stringify(out.body)).not.toContain("unsupported-effect");
  });

  it("normalizes HTML_PRINT markup while preserving its dialogue text", () => {
    const [fn] = extractFuncs(`@F
HTML_PRINT "<font color='#A0FF00'>hello = 1</font><br>next"
`);
    const out = parseFunc(fn!);
    expect(allTexts(out.body)).toEqual(["hello = 1\nnext"]);
    expect(out.body).toMatchObject({
      type: "seq",
      children: [{ type: "lines", lines: [{ form: "PRINTFORM", text: "hello = 1\nnext" }] }],
    });
    expect(JSON.stringify(out.body)).not.toContain("unsupported-effect");
  });

  it("joins boolean predicate continuations that do not use parentheses", () => {
    const [fn] = extractFuncs(`@F
IF ARG == 1 &&
  ARG == 1
  PRINTFORML continued-condition
ENDIF
`);
    const out = parseFunc(fn!);
    expect(JSON.stringify(out.body)).not.toContain("unsupported-effect");
    expect(topIf(out.body).arms[0]!.predicate).toEqual({
      kind: "and",
      parts: [
        { kind: "arg_eq", index: 0, value: 1 },
        { kind: "arg_eq", index: 0, value: 1 },
      ],
    });
  });

  it("joins brace-wrapped multiline TEXTR assignments as one string local", () => {
    const [fn] = extractFuncs(`@F
{
  LOCALS = %TEXTR(@"first choice/
    second choice with TEQUIP:51 >= 0")%
}
PRINTFORML after-text
`);
    const out = parseFunc(fn!);
    const localSet = out.body.type === "seq"
      ? out.body.children.find((node) => node.type === "local-set")
      : undefined;
    expect(localSet).toMatchObject({
      type: "local-set",
      target: { kind: "string-slot", index: 0 },
      value: { kind: "string-template" },
    });
    expect(allTexts(out.body)).toEqual(["after-text"]);
    expect(JSON.stringify(out.body)).not.toContain("unsupported assignment target or expression");
  });

  it("ignores #DIM and #DIMS declarations without suppressing the following dialogue", () => {
    const [fn] = extractFuncs(`@F
#DIM CONST TOPIC_COUNT = 6
#DIM DYNAMIC topicIndex = 0
#DIMS DYNAMIC topicName = ""
PRINTFORML authored dialogue
`);
    const out = parseFunc(fn!);
    expect(allTexts(out.body)).toEqual(["authored dialogue"]);
    expect(JSON.stringify(out.body)).not.toContain("unsupported-effect");
  });

  it("initializes scalar #DIM values in the per-call VM", () => {
    const [fn] = extractFuncs(`@F
#DIM CONST kojoVersion = 3
IF kojoVersion == 3
PRINTL initialized
ENDIF
`);
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, parserTestState(), rng, []).map((line) => line.text))
      .toEqual(["initialized"]);
  });

  it("parses hexadecimal numeric literals used by authored color settings", () => {
    const [fn] = extractFuncs(`@F
CFLAG:TARGET:1003 = 0xF5F5F5
`);
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported-effect");
    const detailed = resolveKojoNodeDetailed(parsed.body, 1, parserTestState(), rng);
    expect(detailed.unsupportedEffects).toEqual([]);
    expect(detailed.effects).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "set", value: 0xF5F5F5 }),
    ]));
  });

  it("resolves RAND(n) and RAND(LOCAL) SELECTCASE selectors", () => {
    const [fn] = extractFuncs(`@F
LOCAL = 2
SELECTCASE RAND(LOCAL)
CASE 0
  PRINTFORML first
CASEELSE
  PRINTFORML fallback
ENDSELECT
`);
    const out = parseFunc(fn!);
    expect(JSON.stringify(out.body)).not.toContain("unsupported-effect");
    expect(out.body).toMatchObject({
      type: "seq",
      children: [
        { type: "local-set" },
        { type: "select", selector: { kind: "rand", max: 2 } },
      ],
    });
  });

  it("keeps a supported effect inside SIF instead of dropping the single-line body", () => {
    const [fn] = extractFuncs(`@F
SIF DAY >= 2
 CFLAG:1 = 3
`);
    const out = parseFunc(fn!);
    expect(out.body).toMatchObject({
      type: "seq",
      children: [{
        type: "if",
        arms: [{
          body: {
            type: "seq",
            children: [{
              type: "effect",
              effect: {
                kind: "set",
                target: { ns: "CFLAG", scope: "TARGET", id: 1 },
                value: { kind: "number", value: 3 },
              },
            }],
          },
        }],
      }],
    });
  });

  it("accepts unknown function calls inside SIF bodies as function-call-stubs", () => {
    // The SIF body records an `unknown-helper` shape. Before task #6 the
    // parser would reject this as `unsupported-effect`; the new behaviour
    // is to record it as a `local-set` carrying a `function-call-stub`
    // value so the assignment itself stays supported.
    const [fn] = extractFuncs(`@F
SIF DAY >= 2
 LOCAL = UNKNOWN_HELPER()
`);
    const out = parseFunc(fn!);
    expect(out.body).toMatchObject({
      type: "seq",
      children: [{
        type: "if",
        arms: [{
          body: {
            children: [{
              type: "local-set",
              value: { kind: "function-call-stub", name: "UNKNOWN_HELPER", args: [] },
            }],
          },
        }],
      }],
    });
  });

  it("can keep CALLNAME tokens raw for runtime TRAIN_MESSAGE substitution", () => {
    const [fn] = extractFuncs(`@F
PRINTFORM %CALLNAME:PLAYER%
PRINTFORML 向%CALLNAME:TARGET%搭话
`);
    const out = parseFunc(fn!, undefined, { substitute: false });
    expect(allTexts(out.body)).toEqual(["%CALLNAME:PLAYER%", "向%CALLNAME:TARGET%搭话"]);
  });

  it.each(["PRINTDATAL", "PRINTDATAW", "PRINTDATADW"])(
    "parses %s blocks like PRINTDATA random text blocks",
    (printDataForm) => {
    const [fn] = extractFuncs(`@F
${printDataForm}
DATAFORM 歇了一会儿
DATAFORM 稍微休息了一下
ENDDATA
`);
    const out = parseFunc(fn!);
    if (out.body.type !== "seq") throw new Error("not seq");
    const rand = out.body.children[0]!;
    expect(rand.type).toBe("rand");
    if (rand.type !== "rand") throw new Error("not rand");
    expect(rand.cases).toHaveLength(2);
    },
  );

  it("keeps DATALIST rows together and preserves PRINTDATA line boundaries", () => {
    const [fn] = extractFuncs(`@F
PRINTDATAL
DATALIST
DATAFORM first line
DATAFORM second line
ENDLIST
DATALIST
DATAFORM another line
ENDLIST
ENDDATA
`);
    const out = parseFunc(fn!);
    if (out.body.type !== "seq") throw new Error("not seq");
    const rand = out.body.children[0]!;
    expect(rand.type).toBe("rand");
    if (rand.type !== "rand") throw new Error("not rand");
    expect(rand.cases).toHaveLength(2);
    expect(rand.cases[0]).toMatchObject({
      type: "lines",
      lines: [
        { text: "first line", form: "PRINTFORMDL" },
        { text: "second line", form: "PRINTFORMDL" },
      ],
    });
    expect(rand.cases[1]).toMatchObject({
      type: "lines",
      lines: [{ text: "another line", form: "PRINTFORMDL" }],
    });
  });

  it("maps SELECTCASE STR:(numeric expression) and quoted STR cases to their canonical ids", () => {
    const [fn] = extractFuncs(`@F
SELECTCASE STR:(5000 + ARG:1)
CASE "博麗神社"
  PRINTFORML shrine
CASE "命蓮寺"
  PRINTFORML temple
ENDSELECT
`);
    const out = parseFunc(fn!, undefined, {
      symbols: { STR: { 博麗神社: 5000, 命蓮寺: 5001 } },
    });
    if (out.body.type !== "seq") throw new Error("not seq");
    const select = out.body.children[0]!;
    expect(select).toMatchObject({
      type: "select",
      selector: {
        kind: "add",
        parts: [{ kind: "number", value: 5000 }, { kind: "arg", index: 1 }],
      },
      cases: [{ values: [5000] }, { values: [5001] }],
    });
  });

  it("records the 1-based @-declaration line", () => {
    const erb = `; line 1
; line 2
; line 3
; line 4
; line 5
; line 6
@F
PRINTFORML hi
`;
    const [fn] = extractFuncs(erb);
    const out = parseFunc(fn!);
    expect(out.declLine).toBe(7);
  });

  it("collects unconditional PRINTFORM outside any IF at the top of the seq", () => {
    const erb = `@F
PRINTFORML bare-line
IF TALENT:恋慕
\tPRINTFORML under-if
ENDIF
`;
    const [fn] = extractFuncs(erb);
    const body = parseFunc(fn!).body;
    if (body.type !== "seq") throw new Error("not seq");
    expect(body.children[0]).toMatchObject({ type: "lines" });
    expect(allTexts(body.children[0]!)).toEqual(["bare-line"]);
    expect(body.children[1]).toMatchObject({ type: "if" });
  });
});

// ── Phase 8 朝夜挨拶 — LOCAL env + ARG binding (greeting-body gate) ──────
// Pins the parse+resolve path that makes personal-kojo EVENT-arm greeting
// bodies (arm 2 おはよう / arm 3 おやすみ) fire. The bodies use the eraTW
// 記入チェック convention: `LOCAL:1 = 1` then `IF LOCAL:1 && ARG == N`.
// Without LOCAL-env tracking `LOCAL:1` is unknown→false and every gated
// branch stays silent; without ARG binding `ARG == N` is unknown→false.
describe("parseFunc + resolveKojoNode — LOCAL env + ARG binding", () => {
  /** A miniature arm-3-style greeting body: one enabled branch per ARG. */
  const erb = `@M_KOJO_TEST_EVENT_K1_3(ARG,ARG:1)
LOCAL = 1
IF LOCAL
\tLOCAL:1 = 1
\tIF LOCAL:1 && ARG == 1
\t\tPRINTFORML going-home-line
\tENDIF
\tLOCAL:1 = 1
\tIF LOCAL:1 && ARG == 2
\t\tIF TALENT:恋人
\t\t\tPRINTFORML lover-line
\t\tELSE
\t\t\tPRINTFORML sleepy-line
\t\tENDIF
\tENDIF
ENDIF
`;

  function state(): GameState {
    return {
      time: { tickValue: 0, dayIndex: 0, hourOfDay: 8, date: 1, season: 1 },
      master: { charaNum: 0, location: "x", state: emptyCharaSlotState() },
      charas: { 1: { charaNum: 1, location: "x", state: emptyCharaSlotState() } },
      flagStore: {}, money: 0, eventLog: [],
      readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
    };
  }
  const rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };
  function resolve(args: number[]): string[] {
    const [fn] = extractFuncs(erb);
    return resolveKojoNode(parseFunc(fn!).body, 1, state(), rng, args).map((l) => l.text);
  }

  it("evaluates MIN/MAX and commits generic global and character effects", () => {
    const [fn] = extractFuncs(`@F
MONEY += MAX(10, BASE:TARGET:0)
ITEM:20 += MIN(2, 5)
JUEL:TARGET:3 += MAX(4, 9)
EX:TARGET:4 = MIN(8, 3)
TEQUIP:TARGET:7 = 6
`);
    const initial = state();
    initial.money = 100;
    initial.items = { 20: 1 };
    initial.charas[1]!.state.BASE[0] = 12;
    const resolution = resolveKojoNodeDetailed(parseFunc(fn!).body, 1, initial, rng);
    expect(resolution.unsupportedEffects).toEqual([]);
    const committed = applyKojoEffects(initial, resolution.effects);
    expect(committed.money).toBe(112);
    expect(committed.items?.[20]).toBe(3);
    expect(committed.charas[1]!.state.JUEL[3]).toBe(9);
    expect(committed.charas[1]!.state.EX[4]).toBe(3);
    expect(committed.charas[1]!.state.TEQUIP[7]).toBe(6);
  });

  it("commits diary page state, casino chips, and compact =+ effects", () => {
    const [fn] = extractFuncs(`@F
DIARY:1:2 = 3
DIARY:42:1 = 2
MAX_DIARY_PAGE:1:0 = 5
PAGESET:1:1 = 2
MONEY:2 += 3
TIME:0 =+ 60
SIF 1
DIARY:42:1 = 2
`);
    const parsed = parseFunc(fn!, undefined, {
      namedLocals: ["DIARY", "MAX_DIARY_PAGE", "PAGESET"],
    }).body;
    expect(JSON.stringify(parsed)).not.toContain("unsupported-effect");
    const initial = state();
    const resolution = resolveKojoNodeDetailed(parsed, 1, initial, rng);
    expect(resolution.unsupportedEffects).toEqual([]);
    const committed = applyKojoEffects(initial, resolution.effects);
    expect(committed.diaryFlags?.[1]?.[2]).toBe(3);
    expect(committed.diaryFlags?.[42]?.[1]).toBe(2);
    expect(committed.diaryMaxPage?.[1]).toBe(5);
    expect(committed.diaryPageSet?.[1]?.[1]).toBe(2);
    expect(committed.casinoChips).toBe(3);
    expect(committed.time.tickValue).toBe(60);
    const [readFn] = extractFuncs(`@READ
IF PAGESET:1:1 == 2
  PRINTFORML pageset-read
ENDIF
`);
    expect(resolveKojoNode(parseFunc(readFn!).body, 1, committed, rng).map((line) => line.text))
      .toEqual(["pageset-read"]);
  });

  it("ARG == 2 (同床) resolves the enabled branch + ELSE (no 恋人)", () => {
    expect(resolve([2])).toEqual(["sleepy-line"]);
  });

  it("ARG == 1 (帰宅) resolves its branch", () => {
    expect(resolve([1])).toEqual(["going-home-line"]);
  });

  it("ARG == 3 (no matching branch) → silent", () => {
    expect(resolve([3])).toEqual([]);
  });

  it("LOCAL:1 = 0 disables a branch even when ARG matches", () => {
    // Author toggled the 記入チェック off — the gate must not fire.
    const erb2 = erb.replace("\tLOCAL:1 = 1\n\tIF LOCAL:1 && ARG == 2",
      "\tLOCAL:1 = 0\n\tIF LOCAL:1 && ARG == 2");
    const [fn] = extractFuncs(erb2);
    expect(resolveKojoNode(parseFunc(fn!).body, 1, state(), rng, [2]).map((l) => l.text))
      .toEqual([]);
  });

  it("evaluates numeric LOCAL expressions inside the bounded VM", () => {
    const source = `@F
LOCAL:1 = ARG
LOCAL:1 += 3
LOCAL:1 -= 1
IF LOCAL:1 == 4
  PRINTFORML local-vm
ENDIF
`;
    const [fn] = extractFuncs(source);
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported-effect");
    expect(resolveKojoNode(parsed.body, 1, state(), rng, [2]).map((l) => l.text))
      .toEqual(["local-vm"]);
  });

  it("executes LOCAL ++/-- and RESULT += inside the bounded VM", () => {
    const [fn] = extractFuncs(`@F
LOCAL = 1
LOCAL ++
LOCAL --
RESULT = 2
RESULT += LOCAL
SELECTCASE RESULT
CASE 3
  PRINTFORML increment-vm
CASEELSE
  PRINTFORML wrong-result
ENDSELECT
`);
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported-effect");
    expect(resolveKojoNode(parsed.body, 1, state(), rng, []).map((l) => l.text))
      .toEqual(["increment-vm"]);
  });

  it("executes bounded FOR LOCAL loops with ascending and descending ranges", () => {
    const [fn] = extractFuncs(`@F
FOR LOCAL, 1, 3
  IF LOCAL == 2
    PRINTFORML middle
  ENDIF
NEXT
FOR LOCAL:1, 3, 1, -1
  IF LOCAL:1 == 2
    PRINTFORML descending-middle
  ENDIF
NEXT
`);
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported FOR header");
    expect(resolveKojoNode(parsed.body, 1, state(), rng, []).map((l) => l.text))
      .toEqual(["middle", "descending-middle"]);
  });

  it("extracts generic global and character-bag writes", () => {
    const [fn] = extractFuncs(`@F
MONEY += 25
ITEM:20 -= 1
JUEL:TARGET:3 += 10
EX:TARGET:4 = 2
EQUIP:TARGET:5 = 1
STAIN:TARGET:6 = 7
TEQUIP:TARGET:7 = 8
CUP:TARGET:8 += 9
CDOWN:TARGET:9 += 10
`);
    const body = parseFunc(fn!).body;
    if (body.type !== "seq") throw new Error("not seq");
    expect(body.children).toHaveLength(9);
    expect(body.children.map((child) => child.type === "effect" ? child.effect.target.ns : null))
      .toEqual(["MONEY", "ITEM", "JUEL", "EX", "EQUIP", "STAIN", "TEQUIP", "CUP", "CDOWN"]);
  });

  it("parses IFRAND value-spec/condition pairs as a source-weighted selector", () => {
    expect(parsePredicate('IFRAND("0TO1", 1, "2TO3", TALENT:恋慕) == 2')).toEqual({
      kind: "compare",
      left: {
        kind: "ifrand",
        groups: [
          { spec: "0TO1", condition: { kind: "always" } },
          {
            spec: "2TO3",
            condition: { kind: "var_nonzero", ns: "TALENT", scope: "TARGET", id: 3 },
          },
        ],
      },
      op: "==",
      right: { kind: "number", value: 2 },
    });
  });

  it("parses EXP_UP, pregnancy eligibility, and Emuera's index-zero shorthand", () => {
    expect(parsePredicate("EXP_UP(27,TARGET)")).toEqual({
      kind: "truthy",
      value: {
        kind: "exp_up",
        expId: { kind: "number", value: 27 },
        subject: { kind: "subject", scope: "TARGET" },
      },
    });
    expect(parsePredicate("妊娠可否(TARGET)")).toEqual({
      kind: "truthy",
      value: { kind: "pregnancy_possible", subject: { kind: "subject", scope: "TARGET" } },
    });
    expect(parsePredicate("TALENT:MASTER == 2")).toEqual({
      kind: "var_eq", ns: "TALENT", scope: "MASTER", id: 0, value: 2,
    });
  });

  it("parses numeric ternaries and K120's source-backed helper getters", () => {
    const [fn] = extractFuncs(`@KOJO_MESSAGE_COM_K120_0_1
CFLAG:1001 = CFLAG:1001 == 1 ? 1 # 2
`);
    expect(parseFunc(fn!).body).toMatchObject({
      type: "seq",
      children: [{
        type: "effect",
        effect: {
          kind: "set",
          target: { ns: "CFLAG", scope: "TARGET", id: 1001 },
          value: {
            kind: "conditional",
            condition: { kind: "var_eq", ns: "CFLAG", scope: "TARGET", id: 1001, value: 1 },
            whenTrue: { kind: "number", value: 1 },
            whenFalse: { kind: "number", value: 2 },
          },
        },
      }],
    });
    expect(parsePredicate("K120_INSEMINATION_POSSIBLE()"))
      .toEqual({ kind: "truthy", value: { kind: "k120_helper", helper: "insemination_possible" } });
    expect(parsePredicate("K120_IS_DANGEROUS_DAYS()"))
      .toEqual({ kind: "truthy", value: { kind: "k120_helper", helper: "dangerous_days" } });
    expect(parsePredicate("K120_ENDING_POSSIBLE()"))
      .toEqual({ kind: "truthy", value: { kind: "k120_helper", helper: "ending_possible" } });
  });

  it("executes CUP, ABS, TIME:2, soaking, and fishing expressions used by shrine kojo", () => {
    const [fn] = extractFuncs(`@F
IF CUP:快Ｖ >= 4000
  PRINTFORML cup
ENDIF
IF ABS(TALENT:MASTER:100 - TALENT:100) < 4
  PRINTFORML abs
ENDIF
IF TIME:2 >= 5 && TIME:2 <= 7
  PRINTFORML hour
ENDIF
LOCAL:1 = FISHING_SIZE(TFLAG:193)
IF LOCAL:1 > FISHSIZE_RECORD:(TFLAG:193)
  PRINTFORML fish
  FISHSIZE_RECORD:(TFLAG:193) = LOCAL:1
ENDIF
FISH_EXP:(TFLAG:193) ++
`);
    const current = state();
    current.charas[1]!.state.CUP[1] = 4000;
    current.master.state.TALENT[100] = 5;
    current.charas[1]!.state.TALENT[100] = 2;
    current.time.hourOfDay = 6;
    current.fishingGear = {
      ownedRods: {}, lineSpools: {}, equippedRod: "bamboo", equippedLine: "cotton",
      catches: 1, catchCounts: { 21: 1 }, bestSizes: { 21: 4 },
    };
    setTflag(current, 193, 21);

    expect(resolveKojoNode(parseFunc(fn!).body, 1, current, rng, []).map((line) => line.text))
      .toEqual(["cup", "abs", "hour", "fish"]);
    expect(parsePredicate('SOAKED_OR_NOT("V_SEMINAL")')).toMatchObject({
      kind: "truthy",
      value: { kind: "soaked_or_not", mode: "V_SEMINAL" },
    });
    const detailed = resolveKojoNodeDetailed(parseFunc(fn!).body, 1, current, rng);
    expect(detailed.unsupportedEffects).toEqual([]);
    expect(detailed.effects).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "fish-ledger", field: "record", fishId: 21, op: "set" }),
      expect.objectContaining({ kind: "fish-ledger", field: "count", fishId: 21, op: "add", value: 1 }),
    ]));
  });

  it("keeps fish ledger writes as effects when #DIM declarations are supplied", () => {
    const [fn] = extractFuncs(`@F
FISHSIZE_RECORD:(TFLAG:193) = LOCAL:1
FISH_EXP:(TFLAG:193) ++
`);
    const body = parseFunc(fn!, {}, {
      namedLocals: ["FISHSIZE_RECORD", "FISH_EXP"],
    }).body;
    const effects = resolveKojoNodeDetailed(body, 1, state(), rng).effects;
    expect(effects).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "fish-ledger", field: "record", op: "set" }),
      expect.objectContaining({ kind: "fish-ledger", field: "count", op: "add" }),
    ]));
  });

  it("stages literal MASTERNAME writes and expands K2_HPH_PRINT calls", () => {
    const [fn] = extractFuncs(`@F
MASTERNAME:1 = 亲爱的
CALL K2_HPH_PRINT,@"「呵呵HPH \@ TALENT:MASTER:性別 == 2 ?好大 #好舒服 \@HPH」","W"
`);
    const current = state();
    const resolution = resolveKojoNodeDetailed(parseFunc(fn!).body, 1, current, rng);
    expect(resolution.effects).toContainEqual({
      kind: "display-name", observer: 1, subject: 0, value: "亲爱的", line: 2,
    });
    expect(resolution.lines.map((line) => line.text)).toEqual(["「呵呵❤ 好舒服❤」"]);
    expect(resolution.unsupportedEffects).toEqual([]);
  });

  it("keeps local buffers separate from results and applies the caller's HPH mode", () => {
    const [fn] = extractFuncs(`@F
LOCALS = 片段HPHBPB
RESULTS = 回答
CALL HPH_PRINT, LOCALS, "DL"
CALL K2_HPH_PRINT, @"默认HPH"
CALL HPH_PRINT, @"%RESULTS%", "DW"
`);
    const result = resolveKojoNodeDetailed(parseFunc(fn!).body, 1, state(), rng);
    expect(result.lines.map(({ form, text }) => [form, text])).toEqual([
      ["PRINTFORMDL", "片段❤///"], ["PRINTFORMDW", "默认❤回答"],
    ]);
  });

  it("resolves only the selected nested name in the K27 result template", () => {
    const [fn] = extractFuncs(`@F
RESULTS = 「恭喜！%TEXTR(@"%CALLNAME:MASTER%/你")%的胜利！」
`);
    const current = state();
    current.master.callName = "旅人";
    expect(resolveMinigameKojoNode(parseFunc(fn!).body, 1, "タイマン：負け", current, rng).lines)
      .toMatchObject([{ text: "「恭喜！旅人的胜利！」" }]);
  });

  it("renders HPH_PRINT and the K78 copy with live names, line endings and no writes", () => {
    const [fn] = extractFuncs(`@F
CALL HPH_PRINT,@"%CALLNAME:MASTER%，等一下HPHBPB","L"
CALL K78_HPH_PRINT, @"再见HPHHPH", "W"
`);
    const current = state();
    current.master.callName = "旅人";
    const result = resolveKojoNodeDetailed(parseFunc(fn!).body, 1, current, rng);
    expect(result.lines.map(({ form, text }) => [form, text])).toEqual([
      ["PRINTFORML", "旅人，等一下❤///"], ["PRINTFORMW", "再见❤❤"],
    ]);
    expect(result.effects).toEqual([]);
  });

  it.each(['@"未闭合HPH","L","W"', '@"支持的部分HPH","STRL"', 'LOCALS,"W"', '@"%NO_SUCH_FORMATTER()%HPH","L"'])(
    "fails the entire transaction on an unresolvable HPH_PRINT %s", (args) => {
      const [fn] = extractFuncs(`@F
CFLAG:1 = 7
PRINTL 不应显示
CALL HPH_PRINT,${args}
`);
      expect(resolveKojoNodeDetailed(parseFunc(fn!).body, 1, state(), rng))
        .toMatchObject({ status: "unsupported", effects: [], lines: [] });
    },
  );

  it("iterates CHARANUM with a dynamic LOCAL character scope", () => {
    const [fn] = extractFuncs(`@F
FOR LOCAL, 1, CHARANUM
  IF CFLAG:LOCAL:現在位置 == CFLAG:PLAYER:現在位置 && LOCAL != TARGET
    PRINTFORML another character is present
  ENDIF
NEXT
`);
    const current = state();
    current.master.state.CFLAG[CFLAG_ID.現在位置] = 7;
    current.charas[1]!.state.CFLAG[CFLAG_ID.現在位置] = 7;
    current.charas[2] = {
      charaNum: 2,
      location: "x",
      state: { ...emptyCharaSlotState(), CFLAG: { [CFLAG_ID.現在位置]: 7 } },
    };

    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported FOR header");
    expect(resolveKojoNode(parsed.body, 2, current, rng, []).map((line) => line.text))
      .toEqual(["another character is present"]);
  });

  it("preserves a mid-function WAIT as a resumable acknowledgement boundary", () => {
    const [fn] = extractFuncs(`@F
PRINTFORML before wait
WAIT
PRINTFORML after wait
`);
    const parsed = parseFunc(fn!);
    const paused = resolveKojoNodeWithChoices(parsed.body, 1, state(), rng, [], []);
    expect(paused.lines.map((line) => line.text)).toEqual(["before wait"]);
    expect(paused.pending?.options).toEqual([{ label: "继续" }]);

    const resumed = resolveKojoNodeWithChoices(parsed.body, 1, state(), rng, [], [0]);
    expect(resumed.lines.map((line) => line.text)).toEqual(["before wait", "after wait"]);
    expect(resumed.pending).toBeNull();
  });

  it("registers implicit FOR iterators as function-local VM storage", () => {
    const [fn] = extractFuncs(`@F
FOR index, 0, 2
  IF index == 1
    PRINTFORML implicit-iterator
  ENDIF
NEXT
`);
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported FOR header");
    expect(resolveKojoNode(parsed.body, 1, state(), rng, [])).toEqual([
      expect.objectContaining({ text: "implicit-iterator" }),
    ]);
  });

  it("retains dynamic ARG, alias, and TARGET:LOCAL effect subjects", () => {
    const [fn] = extractFuncs(`@F
CFLAG:ARG:9 += 1
TCVAR:K17C_ID:7 = 1
CFLAG:(TARGET:LOCAL):11 = 2
`);
    const body = parseFunc(fn!).body;
    if (body.type !== "seq") throw new Error("not seq");
    expect(body.children).toMatchObject([
      { type: "effect", effect: { target: { ns: "CFLAG", scope: { kind: "arg", index: 0 }, id: 9 } } },
      { type: "effect", effect: { target: { ns: "TCVAR", scope: { kind: "alias", name: "K17C_ID" }, id: 7 } } },
      { type: "effect", effect: { target: { ns: "CFLAG", scope: { kind: "local", index: 0 }, id: 11 } } },
    ]);
  });

  it("lowers compound numeric writes and DOWNBASE drains into typed effects", () => {
    const [fn] = extractFuncs(`@F
CFLAG:TARGET:9 |= 4
CFLAG:TARGET:9 &= 3
BASE:TARGET:10 *= 2
BASE:TARGET:10 /= 2
DOWNBASE:MASTER:10 += 50
`);
    const body = parseFunc(fn!).body;
    if (body.type !== "seq") throw new Error("not seq");
    expect(body.children.map((child) => child.type === "effect" ? child.effect.kind : child.type))
      .toEqual(["or", "and", "multiply", "divide", "add"]);
    expect(body.children[4]).toMatchObject({
      type: "effect",
      effect: { target: { ns: "DOWNBASE", scope: "MASTER", id: 10 } },
    });
  });

  it("lowers two-bound RAND compound writes without losing deterministic RNG", () => {
    const [fn] = extractFuncs(`@F
CFLAG:15:1303 += RAND(3,9)
`);
    const body = parseFunc(fn!).body;
    if (body.type !== "seq") throw new Error("not seq");
    expect(body.children).toMatchObject([{
      type: "effect",
      effect: {
        kind: "add",
        target: { ns: "CFLAG", scope: 15, id: 1303 },
        value: {
          kind: "add",
          parts: [
            { kind: "number", value: 3 },
            {
              kind: "dynamic_rand",
              max: {
                kind: "binary",
                op: "-",
                left: { kind: "number", value: 9 },
                right: { kind: "number", value: 3 },
              },
            },
          ],
        },
      },
    }]);
  });

  it("lowers movement helper values and bounded unary numeric NOT", () => {
    const [fn] = extractFuncs(`@F
CFLAG:MASTER:300 = SUKIMA()
TEQUIP:TARGET:7 = !TEQUIP:TARGET:7
`);
    const body = parseFunc(fn!).body;
    if (body.type !== "seq") throw new Error("not seq");
    expect(body.children[0]).toMatchObject({
      type: "effect",
      effect: {
        kind: "set",
        value: { kind: "function-call-stub", name: "SUKIMA", args: [] },
      },
    });
    expect(body.children[1]).toMatchObject({
      type: "effect",
      effect: {
        kind: "set",
        value: {
          kind: "conditional",
          whenTrue: { kind: "number", value: 0 },
          whenFalse: { kind: "number", value: 1 },
        },
      },
    });
  });

  it("lowers source-backed helper values inside direct state expressions", () => {
    const [fn] = extractFuncs(`@F
CFLAG:TARGET:1003 = THINKS_IS_VIRGIN([[帕露西]])
CFLAG:TARGET:340 += (5 + K15_DESIRE_INTIMACY())*10
CFLAG:TARGET:1005 = K36_MASTER_LOVER_NUMBER(2,1) + K36_MASTER_LOVER_NUMBER(2,2)
RESULT = K36_MASTER_LOVER_NUMBER(1,1)
`);
    const body = parseFunc(fn!).body;
    if (body.type !== "seq") throw new Error("not seq");
    expect(body.children.map((child) => child.type)).toEqual([
      "effect",
      "effect",
      "effect",
      "result-set",
    ]);
    expect(body.children[0]).toMatchObject({
      type: "effect",
      effect: {
        value: { kind: "function-call-stub", name: "THINKS_IS_VIRGIN", args: ["[[帕露西]]"] },
      },
    });
    expect(body.children[1]).toMatchObject({
      type: "effect",
      effect: {
        value: {
          kind: "binary",
          op: "*",
          left: {
            kind: "add",
            parts: [
              { kind: "number", value: 5 },
              { kind: "function-call-stub", name: "K15_DESIRE_INTIMACY", args: [] },
            ],
          },
          right: { kind: "number", value: 10 },
        },
      },
    });
    expect(body.children[2]).toMatchObject({
      type: "effect",
      effect: {
        value: {
          kind: "add",
          parts: [
            { kind: "function-call-stub", name: "K36_MASTER_LOVER_NUMBER", args: ["2", "1"] },
            { kind: "function-call-stub", name: "K36_MASTER_LOVER_NUMBER", args: ["2", "2"] },
          ],
        },
      },
    });
    expect(body.children[3]).toMatchObject({
      type: "result-set",
      value: { kind: "function-call-stub", name: "K36_MASTER_LOVER_NUMBER", args: ["1", "1"] },
    });
  });

  it("keeps implicit numeric scratch locals and local division in the VM path", () => {
    const [fn] = extractFuncs(`@F
M = ABL:MASTER:9
K = ABL:TARGET:9
倍率 = 100
倍率 /= 5
IF M > K
  PRINTFORML implicit-local-branch
ENDIF
`);
    const body = parseFunc(fn!).body;
    if (body.type !== "seq") throw new Error("not seq");
    expect(body.children).toMatchObject([
      { type: "local-set", target: { kind: "named", name: "M" } },
      { type: "local-set", target: { kind: "named", name: "K" } },
      { type: "local-set", target: { kind: "named", name: "倍率" }, op: "set" },
      { type: "local-set", target: { kind: "named", name: "倍率" }, op: "divide" },
      { type: "if" },
    ]);
  });

  it("executes declared #DIM locals and diary page reads without persisting them", () => {
    const [fn] = extractFuncs(`@F
#DIM PAGE
PAGE = 0
FOR LOCAL, 1, MAX_DIARY_PAGE:(TFLAG:194):0 + 1
  IF GROUPMATCH(DIARY:(TFLAG:194):LOCAL, 1, 3)
    PAGE ++
  ENDIF
NEXT
IF PAGE == 2
  PRINTFORML two-readable-pages
ENDIF
`);
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported-effect");
    const current = state();
    current.diaryMaxPage = { 1: 3 };
    current.diaryFlags = { 1: { 1: 1, 2: 2, 3: 3 } };
    current.turnContext = { tflags: { 194: 1 }, locals: [], result: [] };
    expect(resolveKojoNode(parsed.body, 1, current, rng, []).map((line) => line.text))
      .toEqual(["two-readable-pages"]);
    expect(current.turnContext.locals).toEqual([]);
  });

  it("parses STRCOUNT over target CSTR as an explicit host-backed numeric value", () => {
    const [fn] = extractFuncs(`@F
IF STRCOUNT(CSTR:history, "vibrator")
  PRINTFORML history-hit
ENDIF
`);
    const parsed = parseFunc(fn!);
    expect(parsed.body).toMatchObject({
      type: "seq",
      children: [{
        type: "if",
        arms: [{
          predicate: {
            kind: "truthy",
            value: {
              kind: "string_count",
              source: { kind: "cstr", subject: { kind: "subject", scope: "TARGET" }, key: "history" },
              pattern: { kind: "string", value: "vibrator" },
            },
          },
        }],
      }],
    });
  });

  it("expands a build-provided static CALL in source order while leaving external calls absent", () => {
    const [fn] = extractFuncs(`@F
PRINTFORML before
CALL EXTERNAL_HOST
CALL LOCAL_HELPER
PRINTFORML after
`);
    const parsed = parseFunc(fn!, undefined, {
      resolveStaticCall: (name) => name === "LOCAL_HELPER"
        ? { type: "lines", lines: [{ form: "PRINTFORML", text: "helper", line: 99 }] }
        : null,
    });
    expect(resolveKojoNode(parsed.body, 1, state(), rng, []).map((line) => line.text))
      .toEqual(["before", "helper", "after"]);
  });

  it("executes bounded REPEAT counts and rejects unknown counts", () => {
    const [fn] = extractFuncs(`@F
REPEAT 3
  PRINTFORML repeated
REND
`);
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, state(), rng, []).map((l) => l.text))
      .toEqual(["repeated", "repeated", "repeated"]);

    const [unknownFn] = extractFuncs(`@F
REPEAT UNKNOWN_HELPER()
  PRINTFORML should-not-render
REND
`);
    const unknown = parseFunc(unknownFn!);
    expect(JSON.stringify(unknown.body)).toContain("unsupported REPEAT count");
    expect(resolveKojoNode(unknown.body, 1, state(), rng, [])).toEqual([]);
  });

  it("executes WHILE with LOCAL mutation, CONTINUE, and BREAK", () => {
    const [fn] = extractFuncs(`@F
LOCAL = 3
WHILE LOCAL > 0
  IF LOCAL == 2
    LOCAL -= 1
    CONTINUE
  ENDIF
  IF LOCAL == 1
    BREAK
  ENDIF
  PRINTFORML while-line
  LOCAL -= 1
WEND
`);
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported-effect");
    expect(resolveKojoNode(parsed.body, 1, state(), rng, []).map((l) => l.text))
      .toEqual(["while-line"]);
  });

  it("executes Emuera DO/LOOP bodies once before checking the loop condition", () => {
    const [fn] = extractFuncs(`@F
DO
  PRINTFORML do-once
  BREAK
LOOP 1
`);
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("loop control outside loop");
    expect(resolveKojoNode(parsed.body, 1, state(), rng, []).map((line) => line.text))
      .toEqual(["do-once"]);
  });

  it("uses a numeric SELECTCASE selector instead of randomly choosing a case", () => {
    const source = `@F
LOCAL = ARG
SELECTCASE LOCAL
CASE 1,2
  PRINTFORML first
CASE 3
  PRINTFORML third
CASEELSE
  PRINTFORML fallback
ENDSELECT
`;
    const [fn] = extractFuncs(source);
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported-effect");
    expect(resolveKojoNode(parsed.body, 1, state(), rng, [2]).map((l) => l.text))
      .toEqual(["first"]);
    expect(resolveKojoNode(parsed.body, 1, state(), rng, [3]).map((l) => l.text))
      .toEqual(["third"]);
    expect(resolveKojoNode(parsed.body, 1, state(), rng, [9]).map((l) => l.text))
      .toEqual(["fallback"]);
  });

  it("evaluates GET_MAPID around a live location value", () => {
    const [fn] = extractFuncs(`@F
SELECTCASE GET_MAPID(CFLAG:MASTER:現在位置)
CASE 3
  PRINTFORML map-3
CASEELSE
  PRINTFORML other-map
ENDSELECT
`);
    const current = state();
    current.master.state.CFLAG[CFLAG_ID.現在位置] = 305;
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported-effect");
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text))
      .toEqual(["map-3"]);
  });

  it("evaluates GET_CHARAHOME from the canonical initial room and preserves -100", () => {
    const [fn] = extractFuncs(`@F
IF GET_CHARAHOME(TARGET) == 222
  PRINTFORML home
ELSEIF GET_CHARAHOME(TARGET) == -100
  PRINTFORML addressless
ELSE
  PRINTFORML other
ENDIF
IF GET_MAPID(GET_CHARAHOME(TARGET)) == 2
  PRINTFORML village-map
ENDIF
`);
    const current = state();
    current.charas[1]!.state.CFLAG[CFLAG_ID.初期位置] = 222;
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "home",
      "village-map",
    ]);
    current.charas[1]!.state.CFLAG[CFLAG_ID.初期位置] = 0;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["addressless"]);
    delete current.charas[1]!.state.CFLAG[CFLAG_ID.初期位置];
    current.charas[1]!.homeLocation = "人間之里:寺子屋";
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "home",
      "village-map",
    ]);
  });

  it("evaluates ESTRUS_CYCLE from the canonical cycle stage", () => {
    const [fn] = extractFuncs(`@F
SELECTCASE ESTRUS_CYCLE(TARGET)
CASE 15
  PRINTFORML safe
CASE 150
  PRINTFORML danger
CASEELSE
  PRINTFORML other
ENDSELECT
`);
    const current = state();
    const parsed = parseFunc(fn!);
    current.charas[1]!.state.CFLAG[CFLAG_ID.生理周期] = 7;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["danger"]);
    current.charas[1]!.state.CFLAG[CFLAG_ID.生理周期] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["safe"]);
    current.charas[1]!.state.CFLAG[CFLAG_ID.生理周期] = 0;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["other"]);
  });

  it("evaluates alcohol helpers from live BASE/MAXBASE and taste state", () => {
    const [fn] = extractFuncs(`@F
SELECTCASE IS_DRUNK(TARGET)
CASE 3
  PRINTFORML wasted
CASE 2
  PRINTFORML drunk
CASE 1
  PRINTFORML tipsy
CASE 0
  PRINTFORML sober
CASEELSE
  PRINTFORML unknown
ENDSELECT
IF ALCOHOL_TASTE(51) >= 15
  PRINTFORML liked
ELSE
  PRINTFORML not-liked
ENDIF
`);
    const current = state();
    const target = current.charas[1]!.state;
    target.MAXBASE[BASE_ID.酒気] = 1000;
    target.BASE[BASE_ID.酒気] = 900;
    setTflag(current, TFLAG_ID.口上特殊補正, 5);
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "wasted",
      "liked",
    ]);
    target.BASE[BASE_ID.酒気] = 500;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "tipsy",
      "liked",
    ]);
    target.BASE[BASE_ID.酒気] = 600;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "drunk",
      "liked",
    ]);
    target.BASE[BASE_ID.酒気] = 2;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "sober",
      "liked",
    ]);
  });

  it("evaluates ALCOHOL_FACE string comparisons from the intoxication state", () => {
    const [fn] = extractFuncs(`@F
IF ALCOHOL_FACE(TARGET) == "醉酒"
  PRINTFORML drunk-face
ELSEIF ALCOHOL_FACE(TARGET) == "不省人事"
  PRINTFORML wasted-face
ELSE
  PRINTFORML other-face
ENDIF
`);
    const current = state();
    const target = current.charas[1]!.state;
    target.MAXBASE[BASE_ID.酒気] = 1000;
    target.BASE[BASE_ID.酒気] = 600;
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["drunk-face"]);
    target.BASE[BASE_ID.酒気] = 900;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["wasted-face"]);
  });

  it("evaluates SHIRAHU against live character and turn state", () => {
    const [fn] = extractFuncs(`@F
IF SHIRAHU(TARGET) == 2
  PRINTFORML comable-state
ELSEIF SHIRAHU(TARGET)
  PRINTFORML awake
ELSE
  PRINTFORML unavailable
ENDIF
`);
    const current = state();
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text))
      .toEqual(["awake"]);
    setTflag(current, TFLAG_ID.COMABLE管理, 2);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text))
      .toEqual(["comable-state"]);
    current.flagStore[FLAG_ID.時間停止] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text))
      .toEqual(["unavailable"]);
  });

  it("evaluates dynamic RAND bounds and accepts whitespace after RAND colon", () => {
    const [fn] = extractFuncs(`@F
LOCAL = 3
SELECTCASE RAND:(LOCAL)
CASE 2
  PRINTFORML dynamic-rand
CASEELSE
  PRINTFORML wrong
ENDSELECT
SELECTCASE RAND: 2
CASE 1
  PRINTFORML spaced-rand
CASEELSE
  PRINTFORML wrong
ENDSELECT
`);
    const maxima: number[] = [];
    const highRng = {
      next: () => 0,
      int: (max: number) => { maxima.push(max); return max - 1; },
      pick: <T,>(values: readonly T[]) => values[0]!,
    };
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported-effect");
    expect(resolveKojoNode(parsed.body, 1, state(), highRng, []).map((line) => line.text))
      .toEqual(["dynamic-rand", "spaced-rand"]);
    expect(maxima).toEqual([3, 2]);
  });

  it("evaluates LIMIT, ITEMPRICE, and comparison-to-number expression values", () => {
    const [fn] = extractFuncs(`@F
SELECTCASE LIMIT(0, 3 - RAND:3, 1)
CASE 1
  PRINTFORML limited
CASEELSE
  PRINTFORML wrong-limit
ENDSELECT
SELECTCASE ITEMPRICE:(600)
CASE 100
  PRINTFORML item-price
CASEELSE
  PRINTFORML wrong-price
ENDSELECT
SELECTCASE RAND:(2 + (1 > 0) * 2)
CASE 3
  PRINTFORML conditional-bound
CASEELSE
  PRINTFORML wrong-bound
ENDSELECT
`);
    const highRng = {
      next: () => 0,
      int: (max: number) => max - 1,
      pick: <T,>(values: readonly T[]) => values[0]!,
    };
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported-effect");
    expect(resolveKojoNode(parsed.body, 1, state(), highRng, []).map((line) => line.text))
      .toEqual(["limited", "item-price", "conditional-bound"]);
  });

  it("resolves bare EQUIP selectors against the target's slot-zero item", () => {
    const [fn] = extractFuncs(`@F
SELECTCASE EQUIP
CASE 9
  PRINTFORML equip-hit
CASEELSE
  PRINTFORML equip-miss
ENDSELECT
`);
    const current = state();
    current.charas[1]!.state.EQUIP[0] = 9;
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported SELECTCASE selector");
    expect(resolveKojoNode(parsed.body, 1, current, rng, []).map((line) => line.text))
      .toEqual(["equip-hit"]);
  });

  it("keeps CHILD_ACT string selectors in the tree and fails closed without a host", () => {
    const [fn] = extractFuncs(`@F
SELECTCASE CHILD_ACT:36:(TALENT:36:育児中)
CASE "睡眠"
  PRINTFORML child-sleep
CASEELSE
  PRINTFORML child-other
ENDSELECT
`);
    const parsed = parseFunc(fn!);
    expect(parsed.body).toMatchObject({
      type: "seq",
      children: [{
        type: "select",
        stringSelector: true,
        selector: {
          kind: "host_string_array",
          name: "CHILD_ACT",
          indices: [
            { kind: "number", value: 36 },
            { kind: "var" },
          ],
        },
      }],
    });
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported SELECTCASE selector");
  });

  it("consumes BREAK and CONTINUE inside REPEAT and FOR loops", () => {
    const [fn] = extractFuncs(`@F
REPEAT 3
  PRINTFORML repeat-once
  BREAK
REND
FOR LOCAL, 0, 2
  CONTINUE
  PRINTFORML hidden
NEXT
PRINTFORML after-loops
`);
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported-effect");
    expect(resolveKojoNode(parsed.body, 1, state(), rng, []).map((line) => line.text))
      .toEqual(["repeat-once", "after-loops"]);
  });

  it("executes Unicode #DIM locals used by authored character kojo", () => {
    const [fn] = extractFuncs(`@F
#DIM 絶頂回数合算
絶頂回数合算 = 1
絶頂回数合算 += EX:TARGET:2
IF 絶頂回数合算 == 4
  PRINTFORML unicode-local
ENDIF
`);
    const current = state();
    current.charas[1]!.state.EX[2] = 3;
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported-effect");
    expect(resolveKojoNode(parsed.body, 1, current, rng, []).map((line) => line.text))
      .toEqual(["unicode-local"]);
  });

  it("keeps K17 named string fragments in their declared slots for one invocation", () => {
    const [fn] = extractFuncs(`@F
#DIMS cAction,2
#DIMS cWord
cAction:0 = %CALLNAME:MASTER%
cAction += "，"
cWord += K17_RS("再见/你好")
cAction:1 = %cWord%
cAction:1 += @"%K17_RS("朋友/旅客")%" + "！"
PRINTFORML %cAction%%cAction:1%
`);
    const current = state();
    current.master.callName = "旅人";
    const body = parseFunc(fn!).body;
    const result = resolveKojoNodeDetailed(body, 1, current, rng);
    expect(result).toMatchObject({ effects: [], status: "resolved", lines: [{ text: "旅人，再见朋友！" }] });
    expect(resolveKojoNodeDetailed(body, 1, current, { ...rng, int: () => 1 }).lines)
      .toMatchObject([{ text: "旅人，你好旅客！" }]);
  });

  it.each(['cAction:2 = 文字', 'cAction:LOCAL = 文字', 'cAction += BAD_FUNC("未知")'])(
    "does not commit earlier writes when a #DIMS target or expression is unbound %s", line => {
      const [fn] = extractFuncs("@F\n#DIMS cAction,2\nCFLAG:1 = 7\nPRINTL discarded\n" + line);
      expect(resolveKojoNodeDetailed(parseFunc(fn!).body, 1, state(), rng))
        .toMatchObject({ status: "unsupported", lines: [], effects: [] });
    });

  it("matches plain string LOCALS and Unicode #DIMS selectors without persisting them", () => {
    const [fn] = extractFuncs(`@F
#DIMS DYNAMIC 表情
表情 = 笑顔
SELECTCASE 表情
CASE 反発
  PRINTFORML wrong
CASE 笑顔
  PRINTFORML named-string
ENDSELECT
LOCALS = 跳蛋
LOCALS:1 = LOCALS
SELECTCASE LOCALS:1
CASE 跳蛋
  PRINTFORML slot-string
CASEELSE
  PRINTFORML wrong
ENDSELECT
`);
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported-effect");
    expect(resolveKojoNode(parsed.body, 1, state(), rng, []).map((line) => line.text))
      .toEqual(["named-string", "slot-string"]);
  });

  it("parses LOCALS = 「...%CALLNAME:MASTER%...」 as a string-template AST node", () => {
    const [fn] = extractFuncs(`@F
LOCALS = 「说给%CALLNAME:MASTER%听」
PRINTFORML first
`);
    const parsed = parseFunc(fn!);
    const localSet = parsed.body.children!.find(
      (node) => node.type === "local-set" && (node as Extract<KojoNode, { type: "local-set" }>).target.kind === "string-slot",
    ) as Extract<KojoNode, { type: "local-set" }> | undefined;
    expect(localSet).toBeDefined();
    expect(localSet!.value.kind).toBe("string-template");
    const parts = (localSet!.value as Extract<KojoValue, { kind: "string-template" }>).parts;
    expect(parts[0]).toEqual({ kind: "literal", text: "说给" });
    expect(parts[1]).toEqual({ kind: "callname", scope: "MASTER" });
    expect(parts[2]).toEqual({ kind: "literal", text: "听" });
  });

  it("parses LOCALS = 「...%FUNC(args)%」 as a formatter template part", () => {
    const [fn] = extractFuncs(`@F
LOCALS = 「喘ぎ：%M_KOJO_K70_AUTO("喘ぎ：挿入", "❤")%」
PRINTFORML second
`);
    const parsed = parseFunc(fn!);
    const localSet = parsed.body.children!.find(
      (node) => node.type === "local-set" && (node as Extract<KojoNode, { type: "local-set" }>).target.kind === "string-slot",
    ) as Extract<KojoNode, { type: "local-set" }> | undefined;
    expect(localSet).toBeDefined();
    const parts = (localSet!.value as Extract<KojoValue, { kind: "string-template" }>).parts;
    expect(parts[1]).toEqual({
      kind: "formatter",
      name: "M_KOJO_K70_AUTO",
      args: ["喘ぎ：挿入", "❤"],
    });
  });

  it("parses empty LOCALS = as a single-literal-empty template", () => {
    const [fn] = extractFuncs(`@F
LOCALS =
PRINTFORML third
`);
    const parsed = parseFunc(fn!);
    const localSet = parsed.body.children!.find(
      (node) => node.type === "local-set",
    ) as Extract<KojoNode, { type: "local-set" }> | undefined;
    expect(localSet).toBeDefined();
    // Empty RHS becomes a string with empty text — it must NOT regress to
    // the previous `unsupported LOCALS assignment expression` shape.
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported LOCALS assignment expression");
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported LOCAL assignment expression");
  });

  it("emits LOCALS template and substitutes %LOCALS% in a later PRINTFORMW", () => {
    const [fn] = extractFuncs(`@F
LOCALS = 「说给%CALLNAME:MASTER%听」
PRINTFORML %LOCALS%
`);
    const parsed = parseFunc(fn!);
    const initial = state();
    initial.master.callName = "小明";
    const lines = resolveKojoNode(parsed.body, 1, initial, rng, []).map((l) => l.text);
    expect(lines).toEqual(["说给小明听"]);
  });

  it("parses LOCAL = M_KOJO_K70_UFUFU() as a source-backed helper", () => {
    const [fn] = extractFuncs(`@F
LOCAL = M_KOJO_K70_UFUFU()
PRINTFORML stub-ok
`);
    const parsed = parseFunc(fn!);
    const localSet = parsed.body.children!.find(
      (node) => node.type === "local-set",
    ) as Extract<KojoNode, { type: "local-set" }> | undefined;
    expect(localSet).toBeDefined();
    expect(localSet!.value).toEqual({ kind: "k70_helper", helper: "ufufu", subjects: [] });
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported LOCAL assignment expression");
  });

  it("parses LOCAL:1 = GETCOLOR() and LOCAL = HATE_49() as function-call-stubs", () => {
    const [fn] = extractFuncs(`@F
LOCAL:1 = GETCOLOR()
LOCAL = HATE_49()
PRINTFORML both-stub
`);
    const parsed = parseFunc(fn!);
    const locals = parsed.body.children!.filter(
      (node) => node.type === "local-set",
    ) as Extract<KojoNode, { type: "local-set" }>[];
    expect(locals.length).toBeGreaterThanOrEqual(2);
    const names = locals.map((node) =>
      (node.value as Extract<KojoValue, { kind: "function-call-stub" }>).name,
    );
    expect(names).toContain("GETCOLOR");
    expect(names).toContain("HATE_49");
  });

  it("evaluates Ruukoto's private mating helpers from canonical live state", () => {
    const [fn] = extractFuncs(`@F
IF K2_BASIC_CONDITION_IN_MATING(TARGET)
  PRINTFORML basic-ok
ELSE
  PRINTFORML basic-blocked
ENDIF
SELECTCASE K2_EXCESSIVE_STATURE_GAP()
CASE 2
  PRINTFORML much-taller
CASE 1
  PRINTFORML taller
CASE -1
  PRINTFORML shorter
CASE -2
  PRINTFORML much-shorter
CASEELSE
  PRINTFORML similar
ENDSELECT
IF K2_SEXUAL_FRANKNESS(0)
  PRINTFORML frank
ELSE
  PRINTFORML reserved
ENDIF
`);
    const current = state();
    const target = current.charas[1]!.state;
    const parsed = parseFunc(fn!);
    target.TALENT[TALENT_ID.快感応答] = -1;

    expect(resolveKojoNode(parsed.body, 1, current, rng).map((line) => line.text)).toEqual([
      "basic-ok", "similar", "reserved",
    ]);

    current.master.state.TALENT[TALENT_ID.体型] = 6;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((line) => line.text)).toEqual([
      "basic-blocked", "much-taller", "reserved",
    ]);

    current.master.state.TALENT[TALENT_ID.体型] = 0;
    target.MARK[MARK_ID.快楽刻印] = 3;
    target.CUP[PALAM_ID.反感] = 500;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((line) => line.text)).toEqual([
      "basic-blocked", "similar", "frank",
    ]);

    target.CUP[PALAM_ID.反感] = 1000;
    target.MARK[MARK_ID.反発刻印] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((line) => line.text)[0])
      .toBe("basic-ok");
    target.CUP[PALAM_ID.反感] = 1001;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((line) => line.text)[0])
      .toBe("basic-blocked");

    target.CUP[PALAM_ID.反感] = 0;
    target.MARK[MARK_ID.反発刻印] = 0;
    target.TALENT[TALENT_ID.無知] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((line) => line.text)[0])
      .toBe("basic-blocked");
    target.TALENT[TALENT_ID.無知] = 0;
    target.TCVAR[TCVAR_ID.强行] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((line) => line.text)[0])
      .toBe("basic-blocked");
    target.TCVAR[TCVAR_ID.强行] = 0;
    target.CFLAG[CFLAG_ID.勃然大怒] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((line) => line.text)[0])
      .toBe("basic-blocked");
  });

  it("evaluates IFRAND enabled ranges, weighting, and D-prefixed removals", () => {
    const [fn] = extractFuncs(`@F
SELECTCASE IFRAND("0TO2", 1, "2TO4", TALENT:恋慕, "D1", TALENT:恋人)
CASE 0
  PRINTFORML zero
CASE 1
  PRINTFORML one
CASE 2
  PRINTFORML two
CASE 3
  PRINTFORML three
CASE 4
  PRINTFORML four
ENDSELECT
`);
    const current = state();
    const parsed = parseFunc(fn!);
    const pickLast = {
      next: () => 0,
      int: (max: number) => max - 1,
      pick: <T,>(items: readonly T[]) => items[items.length - 1]!,
    };
    expect(resolveKojoNode(parsed.body, 1, current, pickLast).map((line) => line.text))
      .toEqual(["two"]);
    current.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, pickLast).map((line) => line.text))
      .toEqual(["four"]);
    current.charas[1]!.state.TALENT[TALENT_ID.恋人] = 1;
    const pickOne = {
      ...pickLast,
      int: () => 1,
    };
    expect(resolveKojoNode(parsed.body, 1, current, pickOne).map((line) => line.text))
      .toEqual(["two"]);
  });

  it("evaluates EXP_UP and non-DLC pregnancy eligibility from live state", () => {
    const [fn] = extractFuncs(`@F
IF EXP_UP(27,TARGET) == 3
  PRINTFORML exp-delta
ENDIF
IF 妊娠可否(TARGET)
  PRINTFORML fertile
ELSE
  PRINTFORML blocked
ENDIF
`);
    const current = state();
    const target = current.charas[1]!.state;
    target.EXP[27] = 8;
    target.TCVAR[427] = 5;
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((line) => line.text))
      .toEqual(["exp-delta", "fertile"]);
    current.master.state.TEQUIP[TEQUIP_ID.避孕套] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((line) => line.text))
      .toEqual(["exp-delta", "blocked"]);
    current.master.state.TEQUIP[TEQUIP_ID.避孕套] = 0;
    target.TALENT[TALENT_ID.幼稚] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((line) => line.text))
      .toEqual(["exp-delta", "blocked"]);
  });

  it("reads EXP_UP against the live command baseline even with stale TCVAR data", () => {
    const [fn] = extractFuncs(`@F
IF EXP_UP(27,TARGET) == 3
  PRINTFORML first
ELSE
  PRINTFORML later
ENDIF
`);
    const current = state();
    const target = current.charas[1]!.state;
    target.EXP[27] = 7;
    target.TCVAR[427] = 4;
    const line = () => resolveKojoNode(parseFunc(fn!).body, 1, current, rng)[0]?.text;
    beginKojoExecutionFrame(current, 0, 1, 300);
    expect(line()).toBe("later");
    target.EXP[27] += 3;
    expect(line()).toBe("first");
    beginKojoExecutionFrame(current, 0, 1, 300);
    expect(line()).toBe("later");
    expect(target.TCVAR[427]).toBe(4);
  });

  it("treats upstream scratch A as call-local VM state", () => {
    const [fn] = extractFuncs(`@F
A = RAND:2
IF A == 0
  PRINTFORML zero
ELSE
  PRINTFORML one
ENDIF
`);
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, state(), rng).map((line) => line.text))
      .toEqual(["zero"]);
  });

  it("evaluates HAS_PENIS from the canonical gender bit", () => {
    const [fn] = extractFuncs(`@F
IF HAS_PENIS(TARGET)
  PRINTFORML male-route
ELSE
  PRINTFORML non-male-route
ENDIF
`);
    const current = state();
    const parsed = parseFunc(fn!);
    current.charas[1]!.state.TALENT[TALENT_ID.性別] = 2;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text))
      .toEqual(["male-route"]);
    current.charas[1]!.state.TALENT[TALENT_ID.性別] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text))
      .toEqual(["non-male-route"]);
  });

  it("evaluates the canonical gender helper family", () => {
    const [fn] = extractFuncs(`@F
IF IS_MALE(TARGET)
  PRINTFORML male
ENDIF
IF IS_FEMALE(TARGET)
  PRINTFORML female
ENDIF
IF IS_FUTA(TARGET)
  PRINTFORML futa
ENDIF
IF HAS_VAGINA(TARGET)
  PRINTFORML vagina
ENDIF
IF IS_SAMESEX(TARGET, 2)
  PRINTFORML same-sex
ENDIF
`);
    const current = state();
    current.charas[2] = { charaNum: 2, location: "x", state: emptyCharaSlotState() };
    current.charas[1]!.state.TALENT[TALENT_ID.性別] = 2;
    current.charas[2]!.state.TALENT[TALENT_ID.性別] = 1;
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["male"]);
    current.charas[1]!.state.TALENT[TALENT_ID.性別] = 3;
    current.charas[2]!.state.TALENT[TALENT_ID.性別] = 3;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "female",
      "futa",
      "vagina",
      "same-sex",
    ]);
  });

  it("evaluates virginity, fallen-state, and erection helpers", () => {
    const [fn] = extractFuncs(`@F
IF IS_VIRGIN(TARGET)
  PRINTFORML virgin
ENDIF
IF IS_DOUTEI(TARGET)
  PRINTFORML doutei
ENDIF
IF IS_FALLEN()
  PRINTFORML fallen
ENDIF
SELECTCASE IS_ERECT(TARGET)
CASE 2
  PRINTFORML hard
CASE 1
  PRINTFORML soft
CASEELSE
  PRINTFORML not-hard
ENDSELECT
`);
    const current = state();
    const target = current.charas[1]!.state;
    target.TALENT[TALENT_ID.性別] = 2;
    target.TALENT[TALENT_ID.処女] = 1;
    target.TALENT[TALENT_ID.非童貞] = 0;
    target.MAXBASE[BASE_ID.勃起] = 2000;
    target.BASE[BASE_ID.勃起] = 1100;
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "virgin",
      "doutei",
      "hard",
    ]);
    target.TALENT[TALENT_ID.処女] = 0;
    target.TALENT[TALENT_ID.非童貞] = 1;
    target.TALENT[TALENT_ID.恋慕] = 1;
    target.BASE[BASE_ID.勃起] = 600;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "fallen",
      "soft",
    ]);
  });

  it("evaluates IS_ANGRY from rebellion mark and rage flag", () => {
    const [fn] = extractFuncs(`@F
IF IS_ANGRY()
  PRINTFORML angry
ELSE
  PRINTFORML calm
ENDIF
`);
    const current = state();
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["calm"]);
    current.charas[1]!.state.MARK[MARK_ID.反発刻印] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["angry"]);
    current.charas[1]!.state.MARK[MARK_ID.反発刻印] = 0;
    current.charas[1]!.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["angry"]);
  });

  it("evaluates IN_HEAT from aphrodisiac and heat TCVARs", () => {
    const [fn] = extractFuncs(`@F
IF IN_HEAT()
  PRINTFORML heat
ELSE
  PRINTFORML normal
ENDIF
`);
    const current = state();
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["normal"]);
    current.charas[1]!.state.TCVAR[TCVAR_ID.媚薬] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["heat"]);
    current.charas[1]!.state.TCVAR[TCVAR_ID.媚薬] = 0;
    current.charas[1]!.state.TCVAR[TCVAR_ID.発情] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["heat"]);
  });

  it("evaluates IS_LOVER from fall talents", () => {
    const [fn] = extractFuncs(`@F
IF IS_LOVER(TARGET)
  PRINTFORML lover
ELSE
  PRINTFORML not-lover
ENDIF
`);
    const current = state();
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["not-lover"]);
    current.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["lover"]);
    current.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 0;
    current.charas[1]!.state.TALENT[TALENT_ID.愛欲] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["lover"]);
  });

  it("evaluates IS_DATING_WITH_PLAYER from the single-date partner flag", () => {
    const [fn] = extractFuncs(`@F
IF IS_DATING_WITH_PLAYER(TARGET)
  PRINTFORML dating-target
ELSE
  PRINTFORML not-dating-target
ENDIF
IF IS_DATING_WITH_PLAYER(MASTER)
  PRINTFORML dating-master
ELSE
  PRINTFORML not-dating-master
ENDIF
IF IS_DATING_WITH_PLAYER(1)
  PRINTFORML dating-explicit
ELSE
  PRINTFORML not-dating-explicit
ENDIF
`);
    const current = state();
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "not-dating-target",
      "not-dating-master",
      "not-dating-explicit",
    ]);

    current.flagStore[FLAG_ID.デート相手] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "dating-target",
      "not-dating-master",
      "dating-explicit",
    ]);

    current.flagStore[FLAG_ID.デート相手] = 2;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "not-dating-target",
      "not-dating-master",
      "not-dating-explicit",
    ]);
  });

  it("evaluates OMANEKIBEYA as the canonical main-map guest-room id", () => {
    const [fn] = extractFuncs(`@F
IF CFLAG:MASTER:現在位置 == OMANEKIBEYA()
  PRINTFORML in-omaneki
ELSE
  PRINTFORML elsewhere
ENDIF
`);
    const current = state();
    const parsed = parseFunc(fn!);
    current.master.state.CFLAG[CFLAG_ID.現在位置] = OMANEKIBEYA_ID;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["in-omaneki"]);
    current.master.state.CFLAG[CFLAG_ID.現在位置] = OMANEKIBEYA_ID + 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["elsewhere"]);
  });

  it("evaluates IN_ROOM_NUMBER from canonical room locations", () => {
    const [fn] = extractFuncs(`@F
IF IN_ROOM_NUMBER(CFLAG:MASTER:現在位置) > 2
  PRINTFORML crowded
ELSE
  PRINTFORML quiet
ENDIF
`);
    const current = state();
    const parsed = parseFunc(fn!);
    current.master.location = "神社:境内";
    current.master.state.CFLAG[CFLAG_ID.現在位置] = 2;
    current.charas[1]!.location = "神社:境内";
    current.charas[2] = { charaNum: 2, location: "神社:境内", state: emptyCharaSlotState() };
    current.charas[3] = { charaNum: 3, location: "神社:風呂", state: emptyCharaSlotState() };
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["crowded"]);
    current.charas[2]!.location = "神社:本堂";
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["quiet"]);
  });

  it("evaluates ROAD_TO from the date map id encoding", () => {
    const [fn] = extractFuncs(`@F
IF CFLAG:TARGET:現在位置 == ROAD_TO(CFLAG:TARGET:约会中)
  PRINTFORML road-village
ELSE
  PRINTFORML not-road-village
ENDIF
`);
    const current = state();
    const parsed = parseFunc(fn!);
    expect(parsePredicate("ROAD_TO(2)")).toMatchObject({
      kind: "truthy",
      value: { kind: "road_to", mapId: { kind: "number", value: 2 } },
    });
    current.charas[1]!.state.CFLAG[CFLAG_ID.约会中] = 2;
    current.charas[1]!.state.CFLAG[CFLAG_ID.現在位置] = 297;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["road-village"]);
    current.charas[1]!.state.CFLAG[CFLAG_ID.约会中] = 3;
    current.charas[1]!.state.CFLAG[CFLAG_ID.現在位置] = 297;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["not-road-village"]);
  });

  it("reads named EQUIP slots from the speaking character state", () => {
    const [fn] = extractFuncs(`@F
IF EQUIP:TARGET:上身衣服１
  PRINTFORML clothed
ELSE
  PRINTFORML bare
ENDIF
`);
    const current = state();
    const parsed = parseFunc(fn!);
    expect(parsePredicate("EQUIP:TARGET:上身衣服１")).toEqual({
      kind: "var_nonzero",
      ns: "EQUIP",
      scope: "TARGET",
      id: EQUIP_SLOT.上身衣服１,
    });
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["bare"]);
    current.charas[1]!.state.EQUIP[EQUIP_SLOT.上身衣服１] = 42;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["clothed"]);
  });

  it("reads named STAIN body-part bitmasks from the speaking character state", () => {
    const [fn] = extractFuncs(`@F
IF STAIN:TARGET:口 & 4
  PRINTFORML stained
ELSE
  PRINTFORML clean
ENDIF
`);
    const current = state();
    const parsed = parseFunc(fn!);
    current.charas[1]!.state.STAIN[STAIN_PART.口] = 4;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["stained"]);
    current.charas[1]!.state.STAIN[STAIN_PART.口] = 2;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["clean"]);
  });

  it("evaluates IS_SEXING from TEQUIP partner links", () => {
    const [fn] = extractFuncs(`@F
IF IS_SEXING(TARGET)
  PRINTFORML sexing
ELSE
  PRINTFORML idle
ENDIF
`);
    const current = state();
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["idle"]);
    current.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 0;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["sexing"]);
    current.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交] = -1;
    current.master.state.TEQUIP[TEQUIP_ID.Ａ性交] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["sexing"]);
  });

  it("evaluates IS_MASTER and weather helpers from canonical state", () => {
    const [fn] = extractFuncs(`@F
IF IS_MASTER(TARGET)
  PRINTFORML master
ELSE
  PRINTFORML not-master
ENDIF
IF IS_BAD_WEATHER()
  PRINTFORML bad-weather
ELSE
  PRINTFORML fair-weather
ENDIF
IF IS_STORM()
  PRINTFORML storm
ELSE
  PRINTFORML calm
ENDIF
`);
    const current = state();
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "not-master",
      "fair-weather",
      "calm",
    ]);
    current.flagStore[FLAG_ID.扮演] = 1;
    current.flagStore[FLAG_ID.異常気象] = 9;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "master",
      "bad-weather",
      "storm",
    ]);
  });

  it("evaluates IS_NONHUMAN with upstream human, youkai and doll precedence", () => {
    const [fn] = extractFuncs(`@F
IF IS_NONHUMAN(MASTER) == 0
  PRINTFORML human
ELSEIF IS_NONHUMAN(MASTER) == 1
  PRINTFORML youkai
ELSEIF IS_NONHUMAN(MASTER) == 2
  PRINTFORML other
ELSE
  PRINTFORML doll
ENDIF
`);
    const current = state();
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["human"]);
    current.master.state.TALENT[TALENT_ID.妖怪] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["youkai"]);
    current.master.state.TALENT[TALENT_ID.妖怪] = 0;
    current.master.state.TALENT[TALENT_ID.妖精] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["other"]);
    current.master.state.TALENT[TALENT_ID.妖精] = 0;
    current.master.state.TALENT[TALENT_ID.人形] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual(["doll"]);
  });

  it("evaluates IS_LIBRARY for unconditional and explicitly permitted study rooms", () => {
    const [fn] = extractFuncs(`@F
IF IS_LIBRARY(222)
  PRINTFORML library
ELSE
  PRINTFORML not-library
ENDIF
IF IS_LIBRARY(221, 1)
  PRINTFORML private-permitted
ELSE
  PRINTFORML private-denied
ENDIF
`);
    const current = state();
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "library",
      "private-permitted",
    ]);
  });

  it("evaluates IS_STANDING_SEX from the room, toggle, command class, and sleep-sex gate", () => {
    const [fn] = extractFuncs(`@F
IF IS_STANDING_SEX(60)
  PRINTFORML standing-direct
ELSE
  PRINTFORML normal-direct
ENDIF
IF IS_STANDING_SEX(67)
  PRINTFORML standing-lotus
ELSE
  PRINTFORML normal-lotus
ENDIF
`);
    const current = state();
    const parsed = parseFunc(fn!);

    current.master.location = "神社:霊夢私室";
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "normal-direct",
      "normal-lotus",
    ]);

    current.master.location = "神社:境内";
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "normal-direct",
      "normal-lotus",
    ]);

    current.master.location = "神社:鳥居";
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "standing-direct",
      "standing-lotus",
    ]);

    current.master.location = "神社:風呂";
    current.items = { [ITEM_ID.プレイマット]: 0 };
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "standing-direct",
      "standing-lotus",
    ]);
    current.items[ITEM_ID.プレイマット] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "normal-direct",
      "normal-lotus",
    ]);

    current.master.location = "神社:鳥居";
    current.master.state.CFLAG[CFLAG_ID.站立式切换] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "standing-direct",
      "normal-lotus",
    ]);
    current.master.state.TALENT[TALENT_ID.力持ち] = 1;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "standing-direct",
      "standing-lotus",
    ]);
    current.master.state.CFLAG[CFLAG_ID.恶作剧] = 2;
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text)).toEqual([
      "normal-direct",
      "normal-lotus",
    ]);
  });

  it("evaluates IS_HERE for every passed character", () => {
    const [fn] = extractFuncs(`@F
IF IS_HERE(TARGET, 2)
  PRINTFORML same-room
ELSE
  PRINTFORML different-room
ENDIF
`);
    const current = state();
    current.charas[2] = { charaNum: 2, location: "x", state: emptyCharaSlotState() };
    const parsed = parseFunc(fn!);
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text))
      .toEqual(["same-room"]);
    current.charas[2]!.location = "y";
    expect(resolveKojoNode(parsed.body, 1, current, rng).map((l) => l.text))
      .toEqual(["different-room"]);
  });

  it("fails closed for an unsupported SELECTCASE selector", () => {
    const [fn] = extractFuncs(`@F
SELECTCASE UNKNOWN_HELPER()
CASE 1
  PRINTFORML should-not-render
CASEELSE
  PRINTFORML should-not-render
ENDSELECT
`);
    const parsed = parseFunc(fn!);
    const resolved = resolveKojoNode(parsed.body, 1, state(), rng);
    expect(resolved).toEqual([]);
  });

  it("matches numeric SELECTCASE comparisons and inclusive ranges", () => {
    const source = `@F
SELECTCASE ARG
CASE IS < 3
  PRINTFORML low
CASE 3 TO 5
  PRINTFORML middle
CASEELSE
  PRINTFORML high
ENDSELECT
`;
    const [fn] = extractFuncs(source);
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported-effect");
    expect(resolveKojoNode(parsed.body, 1, state(), rng, [2]).map((l) => l.text))
      .toEqual(["low"]);
    expect(resolveKojoNode(parsed.body, 1, state(), rng, [4]).map((l) => l.text))
      .toEqual(["middle"]);
    expect(resolveKojoNode(parsed.body, 1, state(), rng, [7]).map((l) => l.text))
      .toEqual(["high"]);
  });

  it("executes numeric RESULT assignments before a RESULT selector", () => {
    const [fn] = extractFuncs(`@F
RESULT = ARG
SELECTCASE RESULT
CASE 2
  PRINTFORML result-branch
CASEELSE
  PRINTFORML result-fallback
ENDSELECT
`);
    const parsed = parseFunc(fn!);
    expect(JSON.stringify(parsed.body)).not.toContain("unsupported-effect");
    expect(resolveKojoNode(parsed.body, 1, state(), rng, [2]).map((l) => l.text))
      .toEqual(["result-branch"]);
  });
});

// ── KOJO-CHOICE-PLAN P1+P2 — mid-kojo player choices ───────────────────────
// Real upstream idiom (霊夢 少女之梦 日常系コマンド ~2793):
//   PRINTFORMDL <prompt>
//   PRINTBUTTON "[上・…]", "0"
//   PRINTL
//   PRINTBUTTON "[下・…]", "1"
//   INPUTS
//   SELECTCASE RESULTS
//     CASE "0" … CASE "1" …
//   ENDSELECT
describe("parseFunc — PRINTBUTTON/INPUT/SELECTCASE RESULTS → choice node", () => {
  const erb = `@F
PRINTFORML 你想让我做什么？
PRINTBUTTON "[上·摸头]", "0"
PRINTL
PRINTBUTTON "[下·牵手]", "1"
INPUTS
SELECTCASE RESULTS
\tCASE "0"
\t\tPRINTFORML 被摸了头。
\tCASE "1"
\t\tPRINTFORML 牵起了手。
ENDSELECT
`;

  function firstChoice() {
    const [fn] = extractFuncs(erb);
    const body = parseFunc(fn!).body;
    const choice = findChoice(body);
    expect(choice).not.toBeNull();
    return { body, choice: choice! };
  }

  it("builds a choice node with the button labels/values and matched bodies", () => {
    const { choice } = firstChoice();
    expect(choice.options.map((o) => ({ label: o.label, value: o.value }))).toEqual([
      { label: "[上·摸头]", value: "0" },
      { label: "[下·牵手]", value: "1" },
    ]);
    expect(allTexts(choice.options[0]!.body)).toEqual(["被摸了头。"]);
    expect(allTexts(choice.options[1]!.body)).toEqual(["牵起了手。"]);
  });

  it("the prompt PRINTFORM before the buttons stays a normal line", () => {
    const { body } = firstChoice();
    // The prompt line is emitted; the button labels are NOT dialogue lines.
    expect(allTexts(body)).toContain("你想让我做什么？");
  });

  it("a SELECTCASE with NO preceding PRINTBUTTON stays a select node (no regression)", () => {
    const plain = `@F
SELECTCASE RAND:2
\tCASE 0
\t\tPRINTFORML a
\tCASE 1
\t\tPRINTFORML b
ENDSELECT
`;
    const [fn] = extractFuncs(plain);
    const body = parseFunc(fn!).body;
    expect(findChoice(body)).toBeNull();
    if (body.type !== "seq") throw new Error("not seq");
    expect(body.children[0]!).toMatchObject({ type: "select", selector: { kind: "rand", max: 2 } });
  });

  it("preserves authored labels across RESETCOLOR before INPUTS", () => {
    const source = `@F
PRINTBUTTON "[有一点点印象]", "0"
PRINTL
PRINTBUTTON "[完全想不起来]", "1"
RESETCOLOR
INPUTS
SELECTCASE RESULTS
  CASE "0"
    PRINTFORML remembered
  CASE "1"
    PRINTFORML forgot
ENDSELECT
`;
    const body = parseFunc(extractFuncs(source)[0]!).body;
    const choice = body.children.find((node) => node.type === "choice");
    expect(choice).toMatchObject({
      type: "choice",
      options: [
        { label: "[有一点点印象]", value: "0" },
        { label: "[完全想不起来]", value: "1" },
      ],
    });
  });

  it("standalone PRINTBUTTONs with no SELECTCASE produce no choice (old drop behavior)", () => {
    const stray = `@F
PRINTBUTTON "[x]", "0"
PRINTL
PRINTFORML 后续台词
`;
    const [fn] = extractFuncs(stray);
    const body = parseFunc(fn!).body;
    expect(findChoice(body)).toBeNull();
    expect(allTexts(body)).toEqual(["后续台词"]);
  });

  it("turns a printed acknowledgement followed by bare INPUT into a pause instead of visible [0] text", () => {
    const source = `@F
PRINTFORMDW [0] - 自报家门
INPUT
PRINTFORML 那么，重新介绍一次吧。
`;
    const body = parseFunc(extractFuncs(source)[0]!).body;
    const choice = findChoice(body);
    expect(choice?.options).toMatchObject([{ label: "自报家门", value: "0" }]);
    expect(allTexts(body)).toEqual(["那么，重新介绍一次吧。"]);
  });

  it("turns printed numeric INPUT menus into the same choice node", () => {
    const printed = `@F
\tPRINTL [0]当然不是
\tPRINTL [1]还真是
$LOOP
INPUT
SELECTCASE RESULT
CASE 0
  PRINTFORML 选了零。
CASE 1
  PRINTFORML 选了一。
ENDSELECT
`;
    const [fn] = extractFuncs(printed);
    const body = parseFunc(fn!).body;
    const choice = findChoice(body);
    expect(choice?.options.map((option) => ({ label: option.label, value: option.value }))).toEqual([
      { label: "当然不是", value: "0" },
      { label: "还真是", value: "1" },
    ]);
    expect(allTexts(body)).not.toContain("[0]当然不是");
    expect(allTexts(body)).not.toContain("[1]还真是");
    const fixedRng = { next: () => 0, int: () => 0, pick: <T,>(items: readonly T[]) => items[0]! };
    expect(resolveKojoNodeWithChoices(body, 1, {} as GameState, fixedRng, [], [1]).lines.map((line) => line.text))
      .toEqual(["选了一。"]);
  });

  it("treats PRINTDL menus as choices instead of ordinary dialogue lines", () => {
    const printed = `@F
PRINTDL [0] 是吗？我倒觉得这地方挺有趣
PRINTDL [1] 我想和这里的妖怪们一起生活
INPUT
SELECTCASE RESULT
CASE 0
  PRINTFORMW 选了第一个
CASE 1
  PRINTFORMW 选了第二个
ENDSELECT
`;
    const [fn] = extractFuncs(printed);
    const body = parseFunc(fn!).body;
    const choice = findChoice(body);
    expect(choice?.options.map((option) => ({ label: option.label, value: option.value }))).toEqual([
      { label: "是吗？我倒觉得这地方挺有趣", value: "0" },
      { label: "我想和这里的妖怪们一起生活", value: "1" },
    ]);
    expect(allTexts(body)).not.toContain("[0] 是吗？我倒觉得这地方挺有趣");
    expect(allTexts(body)).not.toContain("[1] 我想和这里的妖怪们一起生活");
  });
});

describe("resolveKojoNodeWithChoices — pausable walk", () => {
  const rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };
  const erb = `@F
PRINTFORML 你想让我做什么？
PRINTBUTTON "[上·摸头]", "0"
PRINTBUTTON "[下·牵手]", "1"
INPUTS
SELECTCASE RESULTS
\tCASE "0"
\t\tPRINTFORML 被摸了头。
\tCASE "1"
\t\tPRINTFORML 牵起了手。
ENDSELECT
PRINTFORML 之后的收尾台词。
`;
  function st(): GameState {
    return {
      time: { tickValue: 0, dayIndex: 0, hourOfDay: 8, date: 1, season: 1 },
      master: { charaNum: 0, location: "x", state: emptyCharaSlotState() },
      charas: { 1: { charaNum: 1, location: "x", state: emptyCharaSlotState() } },
      flagStore: {}, money: 0, eventLog: [],
      readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
    };
  }
  function body() {
    const [fn] = extractFuncs(erb);
    return parseFunc(fn!).body;
  }

  it("no choices → emits up to the choice, then PAUSES with the option labels", () => {
    const r = resolveKojoNodeWithChoices(body(), 1, st(), rng, [], []);
    expect(r.lines.map((l) => l.text)).toEqual(["你想让我做什么？"]);
    expect(r.pending).not.toBeNull();
    expect(r.pending!.options.map((o) => o.label)).toEqual(["[上·摸头]", "[下·牵手]"]);
  });

  it("choices=[1] → descends option 1's body then finishes (no pending)", () => {
    const r = resolveKojoNodeWithChoices(body(), 1, st(), rng, [], [1]);
    expect(r.lines.map((l) => l.text)).toEqual([
      "你想让我做什么？",
      "牵起了手。",
      "之后的收尾台词。",
    ]);
    expect(r.pending).toBeNull();
  });

  it("resolveKojoNode (non-interactive) flattens the choice by auto-picking option 0", () => {
    expect(resolveKojoNode(body(), 1, st(), rng).map((l) => l.text)).toEqual([
      "你想让我做什么？",
      "被摸了头。",
      "之后的收尾台词。",
    ]);
  });
});

// ROUTE B: PRINTBUTTON/PRINTL + INPUT + IF RESULT/IF RESULT == N builds an
// `input` node (not a `choice`). The legacy `PRINTBUTTON + INPUT + SELECTCASE`
// path stays in the existing describe block above.
describe("parseFunc — PRINTL/INPUT/IF RESULT → input node (Route B)", () => {
  function findInput(body: KojoNode): Extract<KojoNode, { type: "input" }> | null {
    if (body.type === "input") return body;
    if (body.type !== "seq") return null;
    for (const c of body.children) {
      const found = findInput(c);
      if (found) return found;
    }
    return null;
  }

  // Site 815/843/2156 shape: PRINTL [n] label + INPUT + IF RESULT truthy.
  it("IF RESULT truthy pattern → input node with two truthy-matcher options", () => {
    const erb = `@F
PRINTFORML 已经做过自我介绍了吗?
PRINTL [1] - 是
PRINTL [0] - 否
INPUT
IF RESULT
    PRINTFORMW 自我介绍已经完成了
ELSE
    PRINTFORMW 总有一天会做的
ENDIF
`;
    const [fn] = extractFuncs(erb);
    const body = parseFunc(fn!).body;
    const input = findInput(body);
    expect(input).not.toBeNull();
    expect(input!.inputMode).toBe("number");
    expect(input!.options).toHaveLength(2);
    expect(input!.options[0]!.matcher).toEqual({ kind: "truthy" });
    expect(input!.options[1]!.matcher).toBeUndefined();
    // Menu lines remain visible prose so the player sees "[1] 是 [0] 否".
    expect(allTexts(body)).toContain("[1] - 是");
    expect(allTexts(body)).toContain("[0] - 否");
    expect(allTexts(body)).not.toContain("PRINTFORMW 自我介绍已经完成了");
    expect(allTexts(body)).not.toContain("PRINTFORMW 总有一天会做的");
  });

  // Site 2000 shape: PRINTL [n] + INPUT + IF RESULT == N chain + ELSE.
  it("IF RESULT == N chain → input node with equals matchers per arm + else fallback", () => {
    const erb = `@F
PRINTDL [1] 给她糖果
PRINTDL [2] 不给糖果
PRINTDL [0] H的恶作剧
INPUT
IF RESULT == 1
    PRINTFORMW 给了糖果
ELSEIF RESULT == 0
    PRINTFORMW H恶作剧
ELSEIF RESULT == 2
    PRINTFORMW 没给糖果
ELSE
    PRINTFORMW fallback
ENDIF
`;
    const [fn] = extractFuncs(erb);
    const body = parseFunc(fn!).body;
    const input = findInput(body);
    expect(input).not.toBeNull();
    expect(input!.inputMode).toBe("number");
    expect(input!.options).toHaveLength(4);
    expect(input!.options[0]!.matcher).toEqual({ kind: "equals", value: 1 });
    expect(input!.options[1]!.matcher).toEqual({ kind: "equals", value: 0 });
    expect(input!.options[2]!.matcher).toEqual({ kind: "equals", value: 2 });
    expect(input!.options[3]!.matcher).toBeUndefined();
    // Menu lines preserved.
    expect(allTexts(body)).toContain("[1] 给她糖果");
    expect(allTexts(body)).toContain("[2] 不给糖果");
    expect(allTexts(body)).toContain("[0] H的恶作剧");
  });

  // Site 2000 sub-shape: V1 — when the IF predicate is a compound
  // expression like `IF RESULT == 1 && ITEM:糖`, the input node is
  // still built (since the predicate reads RESULT), but the option's
  // body does NOT wrap the `&& ITEM:糖` part in an if-node — V1 descends
  // by option index and trusts the picker to pick the right branch.
  // This is a known fidelity loss for compound predicates; documented
  // as a V1 limitation. The runtime still has the original if-arm
  // bodies captured for the matcher-bearing option.
  it("IF RESULT == 1 && ITEM:糖 compound predicate still lowers into input (V1 limitation)", () => {
    const erb = `@F
PRINTL [1] 给糖
PRINTL [0] 不给
INPUT
IF RESULT == 1 && ITEM:糖
    PRINTFORMW 给糖
ELSE
    PRINTFORMW 没给
ENDIF
`;
    const [fn] = extractFuncs(erb);
    const body = parseFunc(fn!).body;
    const input = findInput(body);
    expect(input).not.toBeNull();
    expect(input!.options).toHaveLength(2);
    // Option 0 carries no matcher because the top-level predicate is
    // `and(...)` rather than a direct RESULT comparison. Body still has
    // the then-branch content (PRINTFORMW 给糖) directly.
    expect(input!.options[0]!.matcher).toBeUndefined();
    expect(input!.options[0]!.body).toMatchObject({
      type: "seq",
      children: [{ type: "lines", lines: [{ form: "PRINTFORMW", text: "给糖" }] }],
    });
  });

  // Bare INPUT + IF RESULT (no menu buttons): empty options, inputMode number.
  it("bare INPUT + IF RESULT → input node with two options + number mode", () => {
    const erb = `@F
PRINTFORML 请输入数字
INPUT
IF RESULT
    PRINTFORMW yes
ELSE
    PRINTFORMW no
ENDIF
`;
    const [fn] = extractFuncs(erb);
    const body = parseFunc(fn!).body;
    const input = findInput(body);
    expect(input).not.toBeNull();
    expect(input!.inputMode).toBe("number");
    expect(input!.options).toHaveLength(2);
    // The prompt line stays visible.
    expect(allTexts(body)).toContain("请输入数字");
  });

  // Rollback path: an ELSEIF arm whose predicate doesn't read RESULT
  // means we can't safely lower the IF chain into an input node. The
  // parser should NOT emit an input node — fall back to a plain `if`
  // node (legacy behaviour for this shape).
  it("ELSEIF arm without RESULT → no input node, plain if-node instead", () => {
    const erb = `@F
PRINTL [1] - 是
PRINTL [0] - 否
INPUT
IF RESULT
    PRINTFORMW yes
ELSEIF TALENT:恋人
    PRINTFORMW lover
ELSE
    PRINTFORMW no
ENDIF
`;
    const [fn] = extractFuncs(erb);
    const body = parseFunc(fn!).body;
    expect(findInput(body)).toBeNull();
    // A plain if-node should be present.
    const ifNode = body.type === "seq" ? body.children.find(c => c.type === "if") : null;
    expect(ifNode).toBeDefined();
  });
});

describe("resolveKojoNodeWithChoices — input node pause (Route B)", () => {
  const rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };

  function st(): GameState {
    return {
      time: { tickValue: 0, dayIndex: 0, hourOfDay: 8, date: 1, season: 1 },
      master: { charaNum: 0, location: "x", state: emptyCharaSlotState() },
      charas: { 1: { charaNum: 1, location: "x", state: emptyCharaSlotState() } },
      flagStore: {}, money: 0, eventLog: [],
      readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
    };
  }

  const erb = `@F
PRINTL [1] - 是
PRINTL [0] - 否
INPUT
IF RESULT
    PRINTFORMW yes
ELSE
    PRINTFORMW no
ENDIF
`;

  function body(): KojoNode {
    const [fn] = extractFuncs(erb);
    return parseFunc(fn!).body;
  }

  it("no choices → emits menu prose, then PAUSES with inputMode=number", () => {
    const r = resolveKojoNodeWithChoices(body(), 1, st(), rng, [], []);
    expect(r.pending).not.toBeNull();
    expect(r.pending!.inputMode).toBe("number");
    expect(r.pending!.options.map(o => o.label)).toEqual(["是", "否"]);
    // Menu prose is in the emitted lines.
    const allText = r.lines.map(l => l.text).join("\n");
    expect(allText).toContain("[1] - 是");
    expect(allText).toContain("[0] - 否");
  });

  it("choices=[0] → descends truthy branch (option 0), finishes (no pending)", () => {
    const r = resolveKojoNodeWithChoices(body(), 1, st(), rng, [], [0]);
    expect(r.pending).toBeNull();
    expect(r.lines.map(l => l.text)).toContain("yes");
    expect(r.lines.map(l => l.text)).not.toContain("no");
  });

  it("choices=[1] → descends else branch (option 1)", () => {
    const r = resolveKojoNodeWithChoices(body(), 1, st(), rng, [], [1]);
    expect(r.pending).toBeNull();
    expect(r.lines.map(l => l.text)).toContain("no");
  });
});

describe("ASK_YN helper lowering", () => {
  function state(): GameState {
    return {
      time: { tickValue: 0, dayIndex: 0, hourOfDay: 8, date: 1, season: 1 },
      master: { charaNum: 0, location: "x", state: emptyCharaSlotState() },
      charas: { 1: { charaNum: 1, location: "x", state: emptyCharaSlotState() } },
      flagStore: {}, money: 0, eventLog: [],
      readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
    };
  }

  const erb = `@F
PRINTFORML 「再问一次，你喜欢虫子吗？」
CALL ASK_YN("喜欢","不太喜欢")
IF !RESULT
    PRINTFORMW yes-branch
ELSE
    PRINTFORMW no-branch
ENDIF
`;

  function body(): KojoNode {
    const [fn] = extractFuncs(erb);
    return parseFunc(fn!).body;
  }

  it("retains escaped quotation marks in the authored surprise prompt", () => {
    const [fn] = extractFuncs(String.raw`@F
PRINTL 请选择
CALL ASK_YN("给她惊喜", "\"给她惊喜\"")
`);
    const resolution = resolveKojoNodeWithChoices(parseFunc(fn!).body, 1, parserTestState(), rng, [], []);
    expect(resolution.pending?.options.map((option) => option.label)).toEqual(["给她惊喜", '"给她惊喜"']);
  });

  it("preserves ASK_YN labels as a choice and writes its ERA RESULT", () => {
    const parsed = body();
    const choice = findChoice(parsed);
    expect(choice?.options.map((option) => option.label)).toEqual(["喜欢", "不太喜欢"]);
    expect(choice?.options[0]?.body).toMatchObject({
      type: "seq",
      children: [{ type: "result-set", index: 0, op: "set", value: { kind: "number", value: 0 } }],
    });

    const paused = resolveKojoNodeWithChoices(parsed, 1, state(), rng, [], []);
    expect(paused.pending?.options.map((option) => option.label)).toEqual(["喜欢", "不太喜欢"]);
    expect(paused.lines.map((line) => line.text)).toContain("「再问一次，你喜欢虫子吗？」");
  });

  it("accepts a static Emuera string-expression label", () => {
    const [fn] = extractFuncs(`@F
CALL ASK_YN("普通文字", @"格式字符串写法的纯文字")
`);
    const choice = findChoice(parseFunc(fn!).body);
    expect(choice?.options.map((option) => option.label)).toEqual([
      "普通文字",
      "格式字符串写法的纯文字",
    ]);
  });

  it("routes both ASK_YN answers through the caller's RESULT branch", () => {
    const parsed = body();
    const yes = resolveKojoNodeWithChoices(parsed, 1, state(), rng, [], [0]);
    const no = resolveKojoNodeWithChoices(parsed, 1, state(), rng, [], [1]);
    expect(yes.lines.map((line) => line.text)).toContain("yes-branch");
    expect(yes.lines.map((line) => line.text)).not.toContain("no-branch");
    expect(no.lines.map((line) => line.text)).toContain("no-branch");
    expect(no.lines.map((line) => line.text)).not.toContain("yes-branch");
  });

  it("supports comma-form ASK_YN and resolves formatted labels before display", () => {
    const parseDynamic = (value: number): KojoNode => {
      const [fn] = extractFuncs(`@F
#DIM キメた
キメた = ${value}
PRINTFORML 请选择
CALL ASK_YN, @"%\\@ キメた ? 就是那个啦你懂得 # 其实…是媚药…… \\@%", "真的对不起"
IF !RESULT
  PRINTFORML accepted
ELSE
  PRINTFORML apologized
ENDIF
`);
      return parseFunc(fn!).body;
    };

    const experienced = resolveKojoNodeWithChoices(parseDynamic(1), 1, state(), rng, [], []);
    const unaware = resolveKojoNodeWithChoices(parseDynamic(0), 1, state(), rng, [], []);
    expect(experienced.diagnostics).toEqual([]);
    expect(unaware.diagnostics).toEqual([]);
    expect(experienced.pending?.options.map((option) => option.label))
      .toEqual(["就是那个啦你懂得", "真的对不起"]);
    expect(unaware.pending?.options.map((option) => option.label))
      .toEqual(["其实…是媚药……", "真的对不起"]);
    expect(JSON.stringify(experienced.pending)).not.toContain("\\@");

    const accepted = resolveKojoNodeWithChoices(parseDynamic(1), 1, state(), rng, [], [0]);
    const apologized = resolveKojoNodeWithChoices(parseDynamic(1), 1, state(), rng, [], [1]);
    expect(accepted.lines.map((line) => line.text)).toContain("accepted");
    expect(apologized.lines.map((line) => line.text)).toContain("apologized");
  });

  it("lowers static ASK_M calls to a resumable choice and preserves RESULT indexes", () => {
    const [fn] = extractFuncs(`@F
PRINTFORML 请选择一个方向
CALL ASK_M("留在这里",1,"回到地表",1,"隐藏选项",-1)
IF RESULT == 0
  PRINTFORMW 留下来了
ELSEIF RESULT == 1
  PRINTFORMW 回去了
ENDIF
`);
    const parsed = parseFunc(fn!).body;
    const choice = findChoice(parsed);
    expect(choice?.options.map((option) => ({ label: option.label, value: option.value }))).toEqual([
      { label: "留在这里", value: "0" },
      { label: "回到地表", value: "1" },
    ]);
    expect(resolveKojoNodeWithChoices(parsed, 1, state(), rng, [], []).pending?.options.map((option) => option.label))
      .toEqual(["留在这里", "回到地表"]);
    expect(resolveKojoNodeWithChoices(parsed, 1, state(), rng, [], [1]).lines.map((line) => line.text))
      .toContain("回去了");
  });

  it("keeps the real Parsee first meeting's PRINTDL choice interactive", () => {
    const source = readFileSync(new URL(
      "../../../../eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/060 Parsee [パルスィ]/Parsee/M_KOJO_K60_2_イベント.ERB",
      import.meta.url,
    ), "utf8");
    const encounter = extractFuncs(source)
      .find((candidate) => candidate.name === "@M_KOJO_EGG_ENCOUNTER_K60");

    expect(encounter).toBeDefined();
    const choices = findChoices(parseFunc(encounter!).body)
      .map((choice) => choice.options.map((option) => option.label));
    expect(choices).toContainEqual([
      "是吗？我倒觉得这地方是个挺有趣定居点来着",
      "我想和地底的妖怪们一起生活",
      "听说地底有不少宝贝",
      "是来找美丽的女孩子的哦",
    ]);
  });

  it("keeps the real Rumia first meeting's ASK_M setup choice interactive", () => {
    const source = readFileSync(new URL(
      "../../../../eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/012 Rumia [ルーミア]/ルーミア/M_KOJO_K12_イベント.ERB",
      import.meta.url,
    ), "utf8");
    const encounter = extractFuncs(source)
      .find((candidate) => candidate.name === "@M_KOJO_ENCOUNTER_K12");

    expect(encounter).toBeDefined();
    const choices = findChoices(parseFunc(encounter!).body)
      .map((choice) => choice.options.map((option) => option.label));
    expect(choices).toContainEqual([
      "保持原样就好",
      "改为口上推荐　（删除無知、幼稚）",
      "自己设定",
    ]);
  });

  it("keeps the real K27 first meeting interactive", () => {
    const source = readFileSync(new URL(
      "../../../../eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/027 Wriggle [リグル]/リグル/M_KOJO_K27_イベント.ERB",
      import.meta.url,
    ), "utf8");
    const encounter = extractFuncs(source)
      .find((candidate) => candidate.name === "@M_KOJO_ENCOUNTER_K27");

    expect(encounter).toBeDefined();
    const choices = findChoices(parseFunc(encounter!).body)
      .map((choice) => choice.options.map((option) => option.label));
    expect(choices).toContainEqual(["喜欢", "不太喜欢"]);
  });

  it("keeps the real K30 comma-form ASK_YN interactive", () => {
    const source = readFileSync(new URL(
      "../../../../eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/030 Eiki [映姫]/映姫様/M_KOJO_K30_日常系コマンド.ERB",
      import.meta.url,
    ), "utf8");
    const command = extractFuncs(source)
      .find((candidate) => candidate.name === "@M_KOJO_MESSAGE_COM_K30_331_1");

    expect(command).toBeDefined();
    const choices = findChoices(parseFunc(command!).body)
      .map((choice) => choice.options.map((option) => option.label));
    expect(choices).toContainEqual(["就是那个啦你懂得", "真的对不起"]);
    expect(choices).toContainEqual(["其实…是媚药……", "真的对不起"]);
  });

  it("stages exact MASTERNAME initialization from CALLNAME:MASTER but rejects arbitrary percent RHS", () => {
    const [supported] = extractFuncs(`@F\nMASTERNAME:49 = %CALLNAME:MASTER%\n`);
    const parsed = parseFunc(supported!).body;
    expect(JSON.stringify(parsed)).toContain('"kind":"display-name"');
    const initial = state();
    initial.master.callName = "主角称呼";
    const resolution = resolveKojoNodeDetailed(parsed, 49, initial, rng);
    expect(resolution.unsupportedEffects).toEqual([]);
    expect(applyKojoEffects(initial, resolution.effects).displayNames?.[49]?.[0]).toBe("主角称呼");

    const [unsupported] = extractFuncs(`@F\nMASTERNAME:49 = %RESULTS%\n`);
    expect(JSON.stringify(parseFunc(unsupported!).body)).toContain("unsupported-effect");
  });

  it("drops source-disabled SKIP blocks before folding predicate continuations", () => {
    const [fn] = extractFuncs(`@F
PRINTFORML before
[SKIPSTART]
IF CFLAG:49:1500 == 1 &&
  CALL EVENT_49_1500(48)
ENDIF
[SKIPEND]
PRINTFORML after
`);
    const parsed = parseFunc(fn!).body;
    const serialized = JSON.stringify(parsed);
    expect(serialized).not.toContain("EVENT_49_1500");
    expect(serialized).not.toContain("unsupported");
    expect(serialized).toContain("before");
    expect(serialized).toContain("after");
  });
});
