import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { generateKojoBatchErb, KOJO_LOGIC_PREFLIGHT } from "../../../oracle/kojo-batch-erb.js";
import { assertKojoOracleCases, parseKojoBatchResults } from "../../../oracle/kojo-batch-protocol.js";
import {
  digest, lineDigests, oracleInputs, recordKojoCase, YUUKA_CASES, YUUKA_WATCH, type YuukaGolden,
} from "../../../oracle/kojo-4980-plan.js";
import { compareYuukaCase, replayYuukaCases, runYuukaDifferential } from "../../../oracle/kojo-4980-replay.js";
import { instrumentRandomSelector, type StoryTrace } from "../../../oracle/kojo-4980-story-trace.js";
import { runCommandDifferential } from "../../../oracle/kojo-4980-commands-replay.js";
import { diaryInputs, type DiaryGolden } from "../../../oracle/kojo-4980-diary-plan.js";
import { replayDiaryCases, runDiaryDifferential } from "../../../oracle/kojo-4980-diary-replay.js";
import { callsInRoute, generatedCalls, ownership, scanPersonalSource } from "../../../oracle/kojo-4980-sources.js";
import { indexRoutes, probeRoute } from "../../../oracle/kojo-4980-routes.js";
import type {
  FuncLocation, InteractiveKojoResolution, KojoCommandIndex, KojoNode, VariantIndex,
} from "../../../runtime/kojo/types.js";
import { createBrowserKojoRouter } from "../../../../web/app/game/kojo-router.js";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const golden: YuukaGolden = JSON.parse(readFileSync(new URL("../../../oracle/kojo-4980-yuuka.golden.json", import.meta.url), "utf8"));
const blank: InteractiveKojoResolution = {
  status: "resolved", pending: null, lines: [], effects: [],
  unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
};

describe("4.980 isolated Emuera plans and differential", () => {
  it("binds all 25 cases to source fingerprints and preserves the original branch probes", () => {
    expect(oracleInputs(root + "/eratw-sub-modding-main")).toEqual(golden.inputs);
    expect(golden.cases.map(c => c.id)).toEqual(YUUKA_CASES.map(c => c.id));
    expect(golden.cases.map(c => c.id)).toHaveLength(25);
    expect(golden.cases.filter(c => c.previous)).toHaveLength(4);
    expect(golden.cases.filter(c => c.category === "DANMAKU").map(c => c.after[0])).toEqual([5, 5, 15, 15, 20, 20]);
    expect(golden.cases.filter(c => c.id.startsWith("chain")).map(c => c.after[0])).toEqual([5, 10, 15, 20, 25]);
    expect(golden.cases.filter(c => c.id.startsWith("talk")).map(c => c.after[0])).toEqual([5, 10, 10, 15, 20]);
    expect(golden.cases.filter(c => c.choice !== null).map(c => c.choice)).toEqual([0, 1]);
    expect(golden.cases.reduce((n, c) => n + c.screen.length, 0)).toBe(163);
    expect(golden.cases.reduce((n, c) => n + c.prose.length, 0)).toBe(147);
  });

  it("runs the four native logic probes, six DANMAKU calls and four consecutive steps", () => {
    const erb = generateKojoBatchErb(YUUKA_CASES, true);
    for (const [expr] of KOJO_LOGIC_PREFLIGHT) expect(erb).toContain("IF " + expr + "\n");
    expect(erb.match(/CALL KOJO_MESSAGE_SEND\("DANMAKU", 0, TARGET, 0, 0, "戦闘後"/g)).toHaveLength(6);
    expect(erb.match(/^CSTR:TARGET:0 '= ""$/gm)).toHaveLength(21);
    const chain = erb.slice(erb.indexOf("; ---- chain2"), erb.indexOf("; ---- dan4"));
    expect(chain).not.toMatch(/VARSET|CSTR:TARGET|^CFLAG:TARGET:/m);
    expect(chain.match(/^SELECTCOM = 300$/gm)).toHaveLength(4);
    expect(chain.match(/^RANDOMIZE 3$/gm)).toHaveLength(4);
    expect(() => parseKojoBatchResults("KOJO_BATCH|1#LOGIC_MISMATCH|0|actual=1#KOJO_BATCH_END#")).toThrow(/LOGIC_MISMATCH/);
  });

  it("refuses broken, reordered or reset chains", () => {
    const first = YUUKA_CASES.find(c => c.id === "chain1")!;
    const second = YUUKA_CASES.find(c => c.id === "chain2")!;
    expect(() => assertKojoOracleCases([second])).toThrow(/continueFrom/);
    expect(() => assertKojoOracleCases([first, { ...second, variantCode: "2" }])).toThrow(/same actor/);
    expect(() => assertKojoOracleCases([first, { ...second, state: first.state }])).toThrow(/reset/);
    expect(() => assertKojoOracleCases([{ ...first, stringArgs: ["bad\nRETURN"] }])).toThrow(/single-line/);
  });

  it("compares ordered prose, pending prefix, labels, input values and watched fields independently", () => {
    const input = YUUKA_CASES.find(c => c.id === "spevent2no")!;
    const result = {
      ...input, status: "completed" as const, dispatcherReturn: 1,
      lines: ["甲", "[0] 留下", "[1] 离开", "乙"],
      watches: input.watch.map(ref => ({ ...ref, before: 1, after: 0 })),
    };
    const expected = recordKojoCase(input, result);
    expect(expected.prose).toEqual(lineDigests(["甲", "乙"]));
    expect(() => recordKojoCase(input, { ...result, timing: 3 })).toThrow(/provenance/);
    expect(() => recordKojoCase(input, { ...result, lines: ["甲", "乙"] })).toThrow(/choice missing/);
    const line = (text: string) => ({ text, form: "PRINTFORML" as const, line: 1 });
    const first = { ...blank, lines: [line("甲")], pending: { line: 2, options: [{ label: "留下" }, { label: "离开" }] } };
    const final = { ...blank, lines: [line("甲"), line("乙")] };
    const valid = compareYuukaCase(expected, "offline", first, final, expected.before, expected.after);
    expect(valid.problems).toEqual([]);
    const wrong = compareYuukaCase(expected, "offline",
      { ...first, pending: { ...first.pending, values: [1, 0] } },
      { ...final, lines: final.lines.slice().reverse() }, expected.before, expected.before);
    expect(wrong.problems).toEqual(["menu", "state", "prose"]);
    expect(wrong.deltas).toHaveLength(YUUKA_WATCH.length);
    expect(compareYuukaCase(expected, "l2", first, final, expected.before, expected.before).problems).toEqual([]);
    expect(compareYuukaCase(expected, "ai", first, final, expected.before, expected.after).problems).toContain("state");
  });

  it("distinguishes protected state-only silence, a missing dependency and a wrong gate", () => {
    const met = golden.cases.find(c => c.id === "met7")!;
    const gated = { ...blank, status: "gated" as const };
    expect(compareYuukaCase(met, "both", gated, gated, met.before, met.before).protectedSilence).toBe(true);
    expect(compareYuukaCase(met, "offline", gated, gated, met.before, met.after).problems).toContain("route");
    const missing = { ...blank, status: "unsupported" as const, unsupportedEffects: ["missing dependency"] };
    expect(compareYuukaCase(met, "ai", missing, missing, met.before, met.before).problems).toContain("route");
    expect(compareYuukaCase({ ...met, prose: [digest("甲")] }, "ai", gated, gated, met.before, met.before).problems)
      .toEqual(["route", "prose"]);
  });

  it("replays the committed native observations against Browser and KojoCache without launching Emuera", async () => {
    const report = await runYuukaDifferential(golden, root);
    expect(report.problems).toEqual([]);
    expect(report.summary).toMatchObject({ agreement: 100, matched: 100 });
  }, 90_000);
});

describe("K68/1 field scenes and post-battle choice", () => {
  const story: YuukaGolden = JSON.parse(readFileSync(new URL("../../../oracle/kojo-4980-story.golden.json", import.meta.url), "utf8"));
  const draw: StoryTrace = JSON.parse(readFileSync(new URL("../../../oracle/kojo-4980-story-draw.json", import.meta.url), "utf8"));

  it("captures indentation, internal whitespace and the last row's trailing space without altering legacy rows", () => {
    const raw = "KOJO_BATCH|1#CASE|sample|completed|1|3|68|1|EVENT|1#TEXT|\t 甲　乙 <NL>  丙 #ENDCASE#KOJO_BATCH_END#";
    expect(parseKojoBatchResults(raw, true)[0]).toMatchObject({
      lines: ["甲　乙", "丙"], screenRows: ["\t 甲　乙 ", "  丙 "],
    });
    expect(parseKojoBatchResults(raw)[0].screenRows).toBeUndefined();
    expect(oracleInputs(root + "/eratw-sub-modding-main", true)).toEqual(story.inputs);
    const [short, long, battle] = story.cases;
    expect(story.cases.map(c => c.prose.length)).toEqual([36, 73, 16]);
    expect([short.after[0], short.after[4], long.after[0], long.after[5]]).toEqual([5, 2, 11, 2]);
    expect(long.art).toHaveLength(40);
    expect(long.art!.filter(row => row.leading.length)).toHaveLength(25);
    expect(long.art![0].leading.startsWith("\t\t")).toBe(true);
    expect(long.art!.every(row => row.trailing === " ")).toBe(true);
    expect(battle.menu.map(o => o.value)).toEqual([0, 1, 2, 3]);
    expect(battle.after[10]).toBe(1);
  });

  it("only instruments the uniquely located RAND:15 draw and rejects unrelated recorded draws", () => {
    const body = "@yuka_sw_anytalk\n  SELECTCASE RAND:15\n@END";
    expect(instrumentRandomSelector(body)).toContain("ORACLE_DRAW_VALUE = RAND:15");
    expect(() => instrumentRandomSelector("@OTHER\nSELECTCASE RAND:15\n@END")).toThrow(/Missing/);
    expect(() => instrumentRandomSelector(body.replace("@END", "SELECTCASE RAND:15\n@END"))).toThrow(/selector/);
    const empty = createBrowserKojoRouter({ byChara: {} });
    expect(() => replayYuukaCases(empty, story, "offline", true, { ...draw, unmodifiedSnapshot: "" })).toThrow(/Stale/);
  });

  it("checks all 40 art rows, grey choices and a separate draw-controlled replay in both production adapters", async () => {
    const report = await runYuukaDifferential(story, root, true);
    expect(report.problems).toEqual([]);
    expect(report.summary).toMatchObject({ agreement: 12, matched: 12, nativeDrawMatched: 4 });
    const battle = report.rows.find(row => row.mode === "offline" && row.id === "lost1")!;
    expect(battle.disabled).toEqual([3]);
    expect(battle.controlled).toMatchObject({ draws: 1, lines: 16, changedRows: [], problems: [] });
    expect(report.rows.find(row => row.id === "field10")!.art).toMatchObject({
      total: 40, unequalRows: [], leadingMismatch: [], trailingMismatch: [],
    });
  }, 90_000);
});

describe("K68/1 command milestones and event 7/8 choices", () => {
  const commands: YuukaGolden = JSON.parse(readFileSync(new URL("../../../oracle/kojo-4980-commands.golden.json", import.meta.url), "utf8"));

  it("pins the original thresholds, choice results and conversation fatigue to the independent seed-1 run", () => {
    expect(oracleInputs(root + "/eratw-sub-modding-main", false, true)).toEqual(commands.inputs);
    expect(commands.cases.map(row => row.prose.length)).toEqual([8, 24, 19, 17, 16, 14]);
    expect(commands.cases.map(row => row.choice)).toEqual([null, 0, 1, null, 0, 1]);
    expect(commands.inputs.namespaces?.at(-1)).toBe("TCVAR");
    expect(commands.cases.map(row => [row.after[0], row.after[7], ...row.after.slice(10)])).toEqual([
      [6, 0, 10, 0, 0, 0, 0, -10], [7, 0, 15, 1, 0, 0, 2, -10], [5, -1, 13, 0, 0, 0, 1, -10],
      [16, 1, 0, 0, 5, 2, 0, 0], [16, 1, 0, 0, 3, 1, 0, 0], [16, 1, 0, 0, 1000, 2, 0, 0],
    ]);
  });

  it("keeps same-seed outcomes separate from six real original draw sequences in both adapters and all modes", async () => {
    const report = await runCommandDifferential(commands, root);
    expect(report.problems).toEqual([]);
    expect(report.summary).toMatchObject({ agreement: 24, nativeDrawMatched: 24 });
    expect(report.rows.find(row => row.id === "event7.1")!.controlled.entered).toContain("yuka_sw_event7");
    expect(report.rows.find(row => row.id === "event8.0")!.controlled.entered).toContain("yuka_sw_event8");
  }, 90_000);
});

describe("independent K14/1 and K70/0 diary observations", () => {
  const diary: DiaryGolden = JSON.parse(readFileSync(new URL("../../../oracle/kojo-4980-diary.golden.json", import.meta.url), "utf8"));

  it("binds the original silent pages, read guard, occupied slots and capacity to native observations", () => {
    expect(diaryInputs(root + "/eratw-sub-modding-main")).toEqual(diary.inputs);
    const [fresh, read, occupied, full, ...kosuzu] = diary.cases;
    for (const row of [fresh, read, occupied, full]) expect(row.screen).toHaveLength(0);
    const pages = [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 19, 20, 21, 39, 42, 50];
    expect(fresh.after).toEqual([100, ...pages.map(() => 3), ...pages, 0, 0]);
    expect(read.after).toEqual([100, 1, ...pages.slice(1).map(() => 3), ...pages.slice(1), 0, 0, 0]);
    expect(occupied.after).toEqual([100, ...pages.map(() => 3), 99, 1, 98, ...pages.slice(1)]);
    expect(full.after).toEqual([1, ...pages.map(() => 3), 99, ...Array(18).fill(0)]);
    expect(kosuzu.map(r => r.after)).toEqual([
      [100, 3, 39, 0, 0, 1, 1], [100, 1, 0, 0, 0, 1, 1], [100, 3, 99, 39, 98, 1, 1],
      [1, 3, 99, 0, 0, 1, 1], [100, 0, 0, 0, 0, 0, 0],
    ]);
    expect(kosuzu.map(r => r.prose.length)).toEqual([1, 1, 1, 1, 2]);
  });

  it("detects missing state even when a silent screen still matches", () => {
    const router = { ...createBrowserKojoRouter({ byChara: {} }), resolveEventKojoInteractive: () => blank };
    const [silent] = replayDiaryCases(router, diary, "offline");
    expect(silent.problems).toEqual(["state", "call"]);
    expect(silent.deltas).toHaveLength(34);
  });

  it("preserves diary progress in all modes and filters mood and TCVAR in protected modes", async () => {
    const report = await runDiaryDifferential(diary, root);
    expect(report.problems).toEqual([]);
    expect(report.summary).toMatchObject({ agreement: 36, matched: 36 });
  }, 90_000);
});

describe("execution audit observes source and dispatch separately", () => {
  const loc: FuncLocation = { filePath: "個人口上/001 X/first/command.ERB", funcName: "@MAIN", lineStart: 1, lineEnd: 20, comType: "COM" };
  const variant: VariantIndex = {
    variantCode: "", label: "first", description: "", resultsSuffix: "", files: [loc.filePath],
    commands: { "COM:300": loc }, events: { "EVENT:31": loc },
  };

  it("excludes comments, disabled bodies and obvious dead tails while retaining dynamic sites", () => {
    const source = scanPersonalSource(loc.filePath, [
      "@MAIN", "; CALL COMMENT", "IF 0", "CALL DEAD", "ELSE", "CALL helper(1)", "ENDIF",
      "CALLFORM %NAME%", "SIF 0", "CALL DEAD", "RETURN", "CALL DEAD",
      "[SKIPSTART]", "@OFF", "CALL DISABLED", "[SKIPEND]",
      "@HELPER(ARG)", "CFLAG:1 = ARG", "INPUT",
    ].join("\n"));
    const library = { files: new Map([[loc.filePath, source]]), declarations: 2, names: new Map() };
    expect(callsInRoute(library, loc).calls).toEqual([
      { name: "HELPER", op: "CALL", line: 6 }, { name: null, op: "CALLFORM", line: 8 },
    ]);
    expect(callsInRoute(library, { ...loc, lineStart: 14 }).origin).toBe("disabled");
    expect(callsInRoute(library, { ...loc, funcName: "@OTHER" }).origin).toBe("location-mismatch");
    expect(source.functions.get(17)).toMatchObject({ write: true, interaction: true });
  });

  it("never promotes a directory guess or a shared file to a strict dependency", () => {
    const second = { ...variant, variantCode: "1", files: ["個人口上/001 X/second/alt.ERB"] };
    const first = { ...variant, files: [...variant.files] };
    const index: KojoCommandIndex = { generatedAt: "", projectRoot: "", charaNums: [1], variants: { 1: [first, second] }, eventMessages: {} };
    const sibling = loc.filePath.replace("command", "helper");
    const target = scanPersonalSource(sibling, "@HELPER\nRETURN").functions.get(1)!;
    const scope = () => ownership(index)("K1/0", loc.filePath, target);
    expect(scope()).toBe("directory-candidate");
    first.files.push(sibling);
    expect(scope()).toBe("strict");
    second.files.push(sibling);
    expect(scope()).toBe("other-or-shared-variant");
    expect(ownership(index)("K1/0", loc.filePath, null)).toBe("ambiguous");
  });

  it("counts missing trees, rejected calls and nested frames without pretending that they ran", () => {
    const tree: KojoNode = { type: "seq", children: [
      { type: "call", name: "outer", line: 1, bindings: [], body: {
        type: "call", name: "inner", line: 2, bindings: [], body: { type: "lines", lines: [] },
      } },
      { type: "unsupported-effect", raw: "CALL missing", line: 3, reason: "missing source" },
    ] };
    const evidence = generatedCalls(tree);
    expect(evidence("OUTER")).toBe("frame");
    expect(evidence("OUTER")).toBe("no-frame-evidence");
    expect(evidence("INNER")).toBe("no-frame-evidence");
    expect(evidence("MISSING")).toBe("rejected");
    const routes = [...indexRoutes(variant, undefined, false)];
    expect(routes.map(r => r.key)).toEqual(["COM:300", "EVENT:31"]);
    const empty = probeRoute(createBrowserKojoRouter({ byChara: {} }), routes[0], 1, "0", "甲");
    expect(empty.outcome).toBe("not-authored");
    expect(empty.entered).toEqual([]);
    const browser = createBrowserKojoRouter({ byChara: { 1: { byCommand: { 300: tree.children[0] } } } });
    expect(probeRoute(browser, routes[0], 1, "0", "甲").entered.map(frame => frame.depth)).toEqual([1, 2]);
  });

  it("passes a concrete commission role for a wildcard slot and leaves template names uninvoked", () => {
    const seen: string[] = [];
    const router = {
      ...createBrowserKojoRouter({ byChara: {} }),
      resolveIraiKojoDetailed: (_speaker: number, role: string) => { seen.push(role); return blank; },
    };
    const run = (selector: string, scene: string) => probeRoute(router, {
      key: "IRAI:" + selector + ":*:" + scene, loc, irai: { selector, scene, role: "*" },
    }, 14, "1", "琪露诺");
    run("id:2", "依頼実行直前");
    run("id:2", "依頼報告不要");
    expect(run("name:依頼名", "依頼実行直前").outcome).toEqual("no-invocation");
    expect(seen).toEqual(["CLIENT", "NO_REPORT"]);
  });

  it("checks _00 through a real command which has neither a normal nor custom body", () => {
    const source = { ...variant, commands: { ...variant.commands, "CUSTOM_COM:301": loc }, catchAll: loc };
    const route = [...indexRoutes(source, undefined, false, [300, 301, 302])].find(r => r.key === "CATCH_ALL")!;
    expect(route.fallbackCommand).toBe(302);
    expect(probeRoute(createBrowserKojoRouter({ byChara: {} }), route, 1, "0", "甲").outcome).toBe("not-authored");
    const none = [...indexRoutes(source, undefined, false, [300, 301])].find(r => r.key === "CATCH_ALL")!;
    expect(probeRoute(createBrowserKojoRouter({ byChara: {} }), none, 1, "0", "甲").outcome).toBe("no-invocation");
    const byCatchAll: KojoNode = { type: "lines", lines: [{ text: "兜底", form: "PRINTL", line: 11 }] };
    const built = { byCommand: {}, byCatchAll };
    const withBody = [...indexRoutes(source, built, false, [302])].find(r => r.key === "CATCH_ALL")!;
    expect(withBody.node).toBe(byCatchAll);
    const browser = createBrowserKojoRouter({ byChara: { 1: built } });
    expect(probeRoute(browser, withBody, 1, "0", "甲").outcome).toBe("text");
  });
});
