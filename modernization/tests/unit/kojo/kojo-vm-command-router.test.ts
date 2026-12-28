import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { compileKojoVmProgram } from "../../../importer/kojo-vm/compiler.js";
import { loadKojoVmProject } from "../../../importer/kojo-vm/project-loader.js";
import {
  createKojoVmCommandDialogueRouter,
  resolveKojoVmDispatcherCommand,
  resolveKojoVmDispatcherCounter,
  resolveKojoVmDispatcherEncounter,
  resolveKojoVmDispatcherEvent,
  resolveKojoVmDispatcherSpEvent,
} from "../../../runtime/kojo-vm/command-router.js";
import { createKojoVmGameStateHost } from "../../../runtime/kojo-vm/game-state-host.js";
import { executeKojoVm } from "../../../runtime/kojo-vm/vm.js";
import { kojoHostEventsToObservationEvents } from "../../../runtime/command/command-kojo.js";
import { applyKojoEffects } from "../../../runtime/kojo/effects.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const rng = { next: () => 0, int: () => 0, pick: <T>(values: readonly T[]) => values[0]! };
const state = (): GameState => ({
  time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
  master: { charaNum: 0, location: "神社", state: emptyCharaSlotState() },
  charas: { 59: { charaNum: 59, location: "神社", state: emptyCharaSlotState() } },
  flagStore: {}, money: 99999, eventLog: [], readOnlyMetadata: mockEmptyWorldSnapshot(),
});

describe("KojoVM COMMAND DialogueRouter", () => {
  it("uses KOJO_MESSAGE_SEND's COMMAND arm with the original ARG:2 speaker slot", () => {
    const program = compileKojoVmProgram(`
@KOJO_MESSAGE_SEND
SELECTCASE ARGS
  CASE "COMMAND"
    IF ARG:2 == TARGET && SELECTCOM == 300
      PRINTFORMW dispatcher-owned line
    ENDIF
ENDSELECT
`);
    const result = resolveKojoVmDispatcherCommand(program, 59, 300, state(), rng);
    expect(result).toMatchObject({ status: "resolved", lines: [{ text: "dispatcher-owned line" }] });
    expect(createKojoVmCommandDialogueRouter(program).collect(59, 300, state(), rng)).toEqual(result.lines);
  });

  it("keeps missing and unsupported VM dispatcher paths distinct", () => {
    expect(resolveKojoVmDispatcherCommand({ functions: {} }, 59, 300, state(), rng).status).toBe("not-authored");
    const unsupported = compileKojoVmProgram(`
@KOJO_MESSAGE_SEND
PRINTFORMW must roll back
CALL MISSING
`);
    expect(resolveKojoVmDispatcherCommand(unsupported, 59, 300, state(), rng)).toMatchObject({ status: "unsupported", lines: [] });
  });

  it("uses the original EVENT, SP_EVENT, and ENCOUNTER dispatcher slots without a command-name shortcut", () => {
    const program = compileKojoVmProgram(`
@KOJO_MESSAGE_SEND
SELECTCASE ARGS
  CASE "EVENT"
    IF ARG:1 == 2 && ARG:2 == TARGET && ARG:3 == 17 && ARG:4 == 23
      PRINTFORMW event dispatcher-owned line
    ENDIF
  CASE "SP_EVENT"
    IF ARG:1 == 6 && ARG:2 == TARGET && ARG:3 == 29 && ARG:4 == 31
      PRINTFORMW sp-event dispatcher-owned line
    ENDIF
  CASE "ENCOUNTER"
    IF ARG:1 == 0 && ARG:2 == TARGET && ARG:3 == 1 && ARG:4 == 0
      PRINTFORMW encounter dispatcher-owned line
    ENDIF
ENDSELECT
`);
    expect(resolveKojoVmDispatcherEvent(program, 59, 2, state(), rng, [17, 23])).toMatchObject({
      status: "resolved", lines: [{ text: "event dispatcher-owned line" }],
    });
    expect(resolveKojoVmDispatcherSpEvent(program, 59, 6, state(), rng, [29, 31])).toMatchObject({
      status: "resolved", lines: [{ text: "sp-event dispatcher-owned line" }],
    });
    expect(resolveKojoVmDispatcherEncounter(program, 59, state(), rng)).toMatchObject({
      status: "resolved", lines: [{ text: "encounter dispatcher-owned line" }],
    });
    const router = createKojoVmCommandDialogueRouter(program);
    expect(router.resolveEventKojoDetailed?.(59, 2, state(), rng, [17, 23]).lines).toMatchObject([{ text: "event dispatcher-owned line" }]);
    expect(router.resolveSpEventKojoDetailed?.(59, 6, state(), rng, [29, 31]).lines).toMatchObject([{ text: "sp-event dispatcher-owned line" }]);
    expect(router.resolveEncounterKojoDetailed?.(59, state(), rng).lines).toMatchObject([{ text: "encounter dispatcher-owned line" }]);
  });

  it("uses COUNTER's original dedicated dispatcher frame and keeps the action binding transient", () => {
    const program = compileKojoVmProgram(`
@KOJO_MESSAGE_SEND_COUNTER
IF ARG:1 == 3 && ARG:2 == TARGET && ARG == 0 && TCVAR:20 == 3
  PRINTFORMW counter dispatcher-owned line
ENDIF
`);
    const counterState: GameState = {
      ...state(),
      charas: { 30: { charaNum: 30, location: "shrine", state: emptyCharaSlotState() } },
    };
    const result = resolveKojoVmDispatcherCounter(program, 30, 3, counterState, rng);
    expect(result).toMatchObject({ status: "resolved", lines: [{ text: "counter dispatcher-owned line" }] });
    expect(counterState.charas[30]!.state.TCVAR[20]).toBeUndefined();
    expect(createKojoVmCommandDialogueRouter(program).resolveCounterKojoDetailed?.(30, 3, counterState, rng)).toEqual(result);
  });

  it("runs K26/K98 COMMAND 300 and distinguishes K17 gates from K28 empty authored templates", async () => {
    const project = await loadKojoVmProject(path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB"));
    // Public VM shards deliberately leave these calls to browser/Tauri host
    // capabilities rather than pulling their non-browser-safe ERB bodies.
    const program = {
      ...project.program,
      functions: Object.fromEntries(Object.entries(project.program.functions).filter(([name]) => ![
        "DISPLAY_COM_IMAGE", "TRAIN_MESSAGE", "AUTO_AEGI", "COLORMESSAGE",
      ].includes(name))),
    };
    const routes = [
      [26, "紫", "春天是午睡的季节"],
      [98, "依姫", "你是因为姐姐大人的好意才被允许在月球停留的"],
    ] as const;
    for (const [charaNum, callName, expectedText] of routes) {
      const commandState: GameState = {
        ...state(),
        master: { ...state().master, callName: "主人", location: "神社:鳥居" },
        charas: {
          [charaNum]: {
            charaNum,
            callName,
            location: "神社:鳥居",
            state: { ...emptyCharaSlotState(), CFLAG: charaNum === 98 ? { 998: 1 } : {} },
          },
        },
        flagStore: { 7: 1 },
      };
      const active = executeKojoVm(program, "KOJO_ACTIVE_INFO", {
        args: [charaNum],
        ...createKojoVmGameStateHost({ state: commandState, target: charaNum, commandNo: 300, rng }),
      });
      expect(active.status, JSON.stringify(active.diagnostics)).toBe("resolved");
      expect(active.returnValue).toBe(1);
      const authored = executeKojoVm(program, `M_KOJO_MESSAGE_COM_K${charaNum}_300`, {
        ...createKojoVmGameStateHost({ state: commandState, target: charaNum, commandNo: 300, rng }),
      });
      expect(authored.status, JSON.stringify(authored.diagnostics)).toBe("resolved");
      expect(authored.events).toEqual(expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining(expectedText) })]));
      const result = resolveKojoVmDispatcherCommand(program, charaNum, 300, commandState, rng);
      expect(result).toMatchObject({
        status: "resolved",
        diagnostics: [],
        lines: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining(expectedText) })]),
      });
    }
    const baseline = (charaNum: number, callName: string): GameState => ({
      ...state(),
      master: { ...state().master, callName: "主人", location: "神社:鳥居" },
      charas: { [charaNum]: { charaNum, callName, location: "神社:鳥居", state: emptyCharaSlotState() } },
      flagStore: { 7: 1 },
    });
    expect(resolveKojoVmDispatcherCommand(program, 17, 300, baseline(17, "爱丽丝"), rng)).toMatchObject({
      status: "gated", lines: [], diagnostics: [],
    });
    const emptyTemplate = resolveKojoVmDispatcherCommand(program, 28, 300, baseline(28, "米斯蒂娅"), rng);
    expect(emptyTemplate).toMatchObject({
      status: "resolved", lines: [], effects: [], diagnostics: [],
    });
    expect(createKojoVmCommandDialogueRouter(program).collectContinuation?.(28, 300, baseline(28, "米斯蒂娅"), rng).resolution).toEqual(emptyTemplate);
  }, 60_000);

  it("runs K17 COMMAND 300's working candidate through its original relation helper", async () => {
    const project = await loadKojoVmProject(path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB"));
    const program = {
      ...project.program,
      functions: Object.fromEntries(Object.entries(project.program.functions).filter(([name]) => ![
        "DISPLAY_COM_IMAGE", "TRAIN_MESSAGE", "AUTO_AEGI", "COLORMESSAGE",
      ].includes(name))),
    };
    const workingState: GameState = {
      ...state(),
      // Day one avoids the special day-zero K17_SKIP_TRAIN_MESSAGE prelude.
      time: { ...state().time, dayIndex: 1 },
      master: { ...state().master, callName: "主人", location: "神社:鳥居" },
      charas: {
        17: {
          charaNum: 17,
          callName: "爱丽丝",
          location: "神社:鳥居",
          // CFLAG:行動 == 5, with a non-conversation job, selects the
          // upstream working/housework branch before relationship helpers.
          state: { ...emptyCharaSlotState(), CFLAG: { 325: 5 } },
        },
      },
      flagStore: { 7: 1 },
    };
    const authored = executeKojoVm(program, "M_KOJO_MESSAGE_COM_K17_300", {
      ...createKojoVmGameStateHost({ state: workingState, target: 17, commandNo: 300, rng }),
    });
    expect(authored).toMatchObject({
      status: "resolved",
      lines: ["「对不起、我还要稍微收拾一下家务……」", ""],
      writes: [],
      diagnostics: [],
    });
    expect(resolveKojoVmDispatcherCommand(program, 17, 300, workingState, rng)).toMatchObject({
      status: "resolved",
      diagnostics: [],
      lines: [
        expect.objectContaining({ text: "「对不起、我还要稍微收拾一下家务……」" }),
        expect.objectContaining({ text: "" }),
      ],
    });
  }, 60_000);

  it("routes K120's overseas COMMAND 300 variant through KOJO_ACTIVE_INFO", async () => {
    const project = await loadKojoVmProject(path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB"));
    const program = {
      ...project.program,
      functions: Object.fromEntries(Object.entries(project.program.functions).filter(([name]) => ![
        "DISPLAY_COM_IMAGE", "TRAIN_MESSAGE", "AUTO_AEGI", "COLORMESSAGE",
      ].includes(name))),
    };
    const overseasState: GameState = {
      ...state(),
      time: { ...state().time, dayIndex: 1 },
      master: { ...state().master, callName: "主人", location: "神社:鳥居" },
      charas: {
        120: {
          charaNum: 120,
          callName: "阿吽",
          location: "神社:鳥居",
          // This upstream failure arm runs before the large location/date
          // dialogue matrix, making it a deterministic variant-routing probe.
          state: { ...emptyCharaSlotState(), CFLAG: { 998: 1 }, TCVAR: { 302: 1 } },
        },
      },
      flagStore: { 7: 1 },
    };
    const active = executeKojoVm(program, "KOJO_ACTIVE_INFO", {
      args: [120],
      ...createKojoVmGameStateHost({ state: overseasState, target: 120, commandNo: 300, rng }),
    });
    expect(active).toMatchObject({
      status: "resolved", returnValue: 1, stringResults: expect.arrayContaining(["_EGG", "海外版"]), diagnostics: [],
    });
    const authored = executeKojoVm(program, "M_KOJO_EGG_MESSAGE_COM_K120_300", {
      ...createKojoVmGameStateHost({ state: overseasState, target: 120, commandNo: 300, rng }),
    });
    expect(authored.status, JSON.stringify(authored.diagnostics)).toBe("resolved");
    expect(authored.lines).toEqual(["「...」", "你们两人都找不到话题了..."]);
    const result = resolveKojoVmDispatcherCommand(program, 120, 300, overseasState, rng);
    expect(result.status, JSON.stringify(result.diagnostics)).toBe("resolved");
    expect(result.lines).toEqual([
      expect.objectContaining({ text: "「...」" }),
      expect.objectContaining({ text: "你们两人都找不到话题了..." }),
    ]);

    const normalState: GameState = {
      ...overseasState,
      charas: {
        120: {
          ...overseasState.charas[120]!,
          state: { ...emptyCharaSlotState(), CFLAG: { 998: 1 } },
        },
      },
    };
    const normal = resolveKojoVmDispatcherCommand(program, 120, 300, normalState, rng);
    expect(normal).toMatchObject({ status: "gated", lines: [], diagnostics: [] });
  }, 60_000);

  it("runs K30 COUNTER action 3 through the original dispatcher and helper expression", () => {
    const erbRoot = path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB");
    const erb = (suffix: string) => {
      const relative = readdirSync(erbRoot, { recursive: true })
        .find((entry) => typeof entry === "string" && entry.endsWith(suffix));
      if (!relative || typeof relative !== "string") throw new Error(`missing upstream ERB: ${suffix}`);
      return readFileSync(path.join(erbRoot, relative), "utf-8");
    };
    // The production project loader expands these upstream numeric constants
    // from ERH before compiling. Keep this focused fixture equivalent while
    // loading only the dispatcher and K30 closure needed by action 3.
    const program = compileKojoVmProgram([
      erb("KOJO_MESSAGE.ERB"),
      erb("COMMON_KOJO.ERB"),
      erb("M_KOJO_K30_\u30a4\u30d9\u30f3\u30c8.ERB"),
      erb("M_KOJO_K30_\u30ab\u30a6\u30f3\u30bf\u30fc.ERB"),
      erb("M_KOJO_K30_\u95a2\u6570\u30fb\u304a\u8aac\u6559\u30e9\u30a4\u30d6\u30e9\u30ea.ERB"),
    ].join("\n").replaceAll("\u60c5\u4eba\u7528\u5bbf\u5c4b", "225").replaceAll("\u60c5\u4eba\u65c5\u9928", "935"), "k30-counter-dispatcher.ERB");
    const counterState: GameState = {
      ...state(),
      charas: { 30: { charaNum: 30, location: "shrine", state: emptyCharaSlotState() } },
      flagStore: { 7: 1 },
    };
    const result = resolveKojoVmDispatcherCounter(program, 30, 3, counterState, rng);
    expect(result.diagnostics).toEqual([]);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining("在考虑说教的内容") })]),
    });
    expect(counterState.charas[30]!.state.TCVAR[20]).toBeUndefined();
  });

  it("runs K30 COUNTER action 50 with NOWEX from the authoritative command frame", () => {
    const erbRoot = path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB");
    const erb = (suffix: string) => {
      const relative = readdirSync(erbRoot, { recursive: true })
        .find((entry) => typeof entry === "string" && entry.endsWith(suffix));
      if (!relative || typeof relative !== "string") throw new Error(`missing upstream ERB: ${suffix}`);
      return readFileSync(path.join(erbRoot, relative), "utf-8");
    };
    const program = compileKojoVmProgram([
      erb("KOJO_MESSAGE.ERB"),
      erb("COMMON_KOJO.ERB"),
      erb("M_KOJO_K30_イベント.ERB"),
      erb("M_KOJO_K30_カウンター.ERB"),
      erb("M_KOJO_K30_関数・お説教ライブラリ.ERB"),
    ].join("\n").replaceAll("情人用宿屋", "225").replaceAll("情人旅館", "935"), "k30-counter-nowex.ERB");
    const counterState: GameState = {
      ...state(),
      charas: { 30: { charaNum: 30, location: "shrine", state: emptyCharaSlotState() } },
      flagStore: { 7: 1 },
      turnContext: {
        tflags: {}, result: [], locals: [],
        frame: {
          actor: 0, target: 30, participants: [0, 30], commandNo: 0,
          sourceByChara: {}, nowExByChara: { 0: { 11: 1 } },
          args: [], results: [], roleAliases: {},
        },
      },
    };
    const result = resolveKojoVmDispatcherCounter(program, 30, 50, counterState, rng);
    expect(result.diagnostics).toEqual([]);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: expect.stringContaining("将溢出的先走汁") })]),
    });
    expect(counterState.charas[30]!.state.TCVAR[20]).toBeUndefined();
  });

  it("runs K30 COUNTER action 44 through ESTRUS_CYCLE's parenthesized ARG scope", () => {
    const erbRoot = path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB");
    const erb = (suffix: string) => {
      const relative = readdirSync(erbRoot, { recursive: true })
        .find((entry) => typeof entry === "string" && entry.endsWith(suffix));
      if (!relative || typeof relative !== "string") throw new Error(`missing upstream ERB: ${suffix}`);
      return readFileSync(path.join(erbRoot, relative), "utf-8");
    };
    const program = compileKojoVmProgram([
      erb("KOJO_MESSAGE.ERB"),
      erb("COMMON_KOJO.ERB"),
      erb("M_KOJO_K30_イベント.ERB"),
      erb("M_KOJO_K30_カウンター.ERB"),
      erb("M_KOJO_K30_関数・お説教ライブラリ.ERB"),
      erb("CYCLE.ERB"),
    ].join("\n").replaceAll("情人用宿屋", "225").replaceAll("情人旅館", "935"), "k30-counter-cycle.ERB");
    const counterState: GameState = {
      ...state(),
      charas: { 30: { charaNum: 30, location: "shrine", state: emptyCharaSlotState() } },
      flagStore: { 7: 1 },
    };
    const result = resolveKojoVmDispatcherCounter(program, 30, 44, counterState, rng);
    expect(result.diagnostics).toEqual([]);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「……要尝尝阎魔大人的屁股吗？」" })]),
    });
  });

  it("runs K30 COUNTER action 87 through the project-wide HPH_PRINT macro", () => {
    const erbRoot = path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB");
    const erb = (suffix: string) => {
      const relative = readdirSync(erbRoot, { recursive: true })
        .find((entry) => typeof entry === "string" && entry.endsWith(suffix));
      if (!relative || typeof relative !== "string") throw new Error(`missing upstream ERB: ${suffix}`);
      return readFileSync(path.join(erbRoot, relative), "utf-8");
    };
    const program = compileKojoVmProgram([
      erb("KOJO_MESSAGE.ERB"),
      erb("COMMON_KOJO.ERB"),
      erb("M_KOJO_K30_イベント.ERB"),
      erb("M_KOJO_K30_カウンター.ERB"),
      erb("M_KOJO_K30_関数・お説教ライブラリ.ERB"),
    ].join("\n").replaceAll("情人用宿屋", "225").replaceAll("情人旅館", "935"), "k30-counter-hph.ERB");
    const counterState: GameState = {
      ...state(),
      charas: { 30: { charaNum: 30, location: "shrine", state: emptyCharaSlotState() } },
      flagStore: { 7: 1 },
    };
    const result = resolveKojoVmDispatcherCounter(program, 30, 87, counterState, rng);
    expect(result.diagnostics).toEqual([]);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「你要负责，让我满足，好吗……♥」" })]),
    });
  });

  it("runs K42's audited baseline COUNTER actions through the original dispatcher", () => {
    const erbRoot = path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB");
    const erb = (suffix: string) => {
      const relative = readdirSync(erbRoot, { recursive: true })
        .find((entry) => typeof entry === "string" && entry.endsWith(suffix));
      if (!relative || typeof relative !== "string") throw new Error(`missing upstream ERB: ${suffix}`);
      return readFileSync(path.join(erbRoot, relative), "utf-8");
    };
    const program = compileKojoVmProgram([
      erb("KOJO_MESSAGE.ERB"),
      erb("COMMON_KOJO.ERB"),
      erb("M_KOJO_K42_\u30a4\u30d9\u30f3\u30c8.ERB"),
      erb("M_KOJO_K42_\u30ab\u30a6\u30f3\u30bf\u30fc.ERB"),
    ].join("\n"), "k42-counter-dispatcher.ERB");
    const counterState: GameState = {
      ...state(),
      charas: { 42: { charaNum: 42, location: "shrine", state: emptyCharaSlotState() } },
      flagStore: { 7: 1 },
    };
    const results = [1, 2, 3, 4, 11, 12, 13, 16, 20, 24].map((action) => resolveKojoVmDispatcherCounter(program, 42, action, counterState, rng));
    expect(results).toEqual(expect.arrayContaining([
      expect.objectContaining({ lines: expect.arrayContaining([expect.objectContaining({ form: "PRINTFORML", text: expect.stringContaining("\u771f\u30fc\u6076\u5fc3") })]) }),
    ]));
    for (const result of results) expect(result).toMatchObject({ status: "resolved", diagnostics: [] });
    expect(counterState.charas[42]!.state.TCVAR[20]).toBeUndefined();
  });

  it("runs K42 EVENT 6's authored observation branch through the original dispatcher", () => {
    const erbRoot = path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB");
    const erb = (relativePath: string) => readFileSync(path.resolve(erbRoot, relativePath), "utf-8");
    const program = compileKojoVmProgram([
      erb("口上・メッセージ関連/KOJO_MESSAGE.ERB"),
      erb("口上・メッセージ関連/COMMON_KOJO.ERB"),
      erb("口上・メッセージ関連/個人口上/042 Hatate [はたて]/はたて/M_KOJO_K42_イベント.ERB"),
    ].join("\n"), "k42-event-dispatcher.ERB");
    const eventState: GameState = {
      ...state(),
      charas: { 42: { charaNum: 42, location: "shrine", state: emptyCharaSlotState() } },
      flagStore: { 7: 1 },
    };
    expect(resolveKojoVmDispatcherEvent(program, 42, 6, eventState, rng, [0, 1])).toMatchObject({
      status: "resolved",
      diagnostics: [],
      lines: expect.arrayContaining([expect.objectContaining({ text: "「…………你们到底在干什么啊」" })]),
    });
  });

  it("runs K59's real encounter EVENT through the original dispatcher and selector", () => {
    const erb = (relativePath: string) => readFileSync(path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB", relativePath), "utf-8");
    const program = compileKojoVmProgram([
      erb("口上・メッセージ関連/KOJO_MESSAGE.ERB"),
      erb("口上・メッセージ関連/COMMON_KOJO.ERB"),
      erb("口上・メッセージ関連/個人口上/059 Koakuma [小悪魔]/小悪魔/M_KOJO_K59_イベント.ERB"),
    ].join("\n"), "k59-event-dispatcher.ERB");
    const eventState = state();
    eventState.flagStore[7] = 1;
    const result = resolveKojoVmDispatcherEvent(program, 59, 1, eventState, rng, [1]);
    expect(result.diagnostics).toEqual([]);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「啊、初次见面、呢" })]),
      effects: expect.arrayContaining([expect.objectContaining({ kind: "add", value: 1 })]),
    });
    expect(applyKojoEffects(eventState, result.effects).charas[59]!.state.CFLAG[1001]).toBe(1);
  });

  it("runs K59's baseline EVENT arms through the original dispatcher", () => {
    const erb = (relativePath: string) => readFileSync(path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB", relativePath), "utf-8");
    const program = compileKojoVmProgram([
      erb("口上・メッセージ関連/KOJO_MESSAGE.ERB"),
      erb("口上・メッセージ関連/COMMON_KOJO.ERB"),
      erb("口上・メッセージ関連/個人口上/059 Koakuma [小悪魔]/小悪魔/M_KOJO_K59_イベント.ERB"),
    ].join("\n"), "k59-baseline-event-dispatcher.ERB");
    const eventState = state();
    eventState.flagStore[7] = 1;
    for (const [arm, text] of [[4, "「你好。能聊几句吗？」"], [10, "「诶嘿嘿……」"], [21, "（啊啊、原来如此）"]] as const) {
      const result = resolveKojoVmDispatcherEvent(program, 59, arm, eventState, rng, [1]);
      expect(result).toMatchObject({
        status: "resolved", diagnostics: [],
        lines: expect.arrayContaining([expect.objectContaining({ text })]),
      });
    }
  });

  it("treats K59's remaining intentionally empty EVENT templates as authored routes", () => {
    const erb = (relativePath: string) => readFileSync(path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB", relativePath), "utf-8");
    const program = compileKojoVmProgram([
      erb("口上・メッセージ関連/KOJO_MESSAGE.ERB"),
      erb("口上・メッセージ関連/COMMON_KOJO.ERB"),
      erb("口上・メッセージ関連/個人口上/059 Koakuma [小悪魔]/小悪魔/M_KOJO_K59_イベント.ERB"),
    ].join("\n"), "k59-empty-event-dispatcher.ERB");
    const eventState = state();
    eventState.flagStore[7] = 1;
    // These are upstream template stubs (`LOCAL = 0` or blank `PRINTFORML`)
    // which explicitly return one. They own the route without inventing text.
    const raw = executeKojoVm(program, "KOJO_MESSAGE_SEND", {
      args: [0, 6, 59, 1, 1],
      stringArgs: ["EVENT"],
      ...createKojoVmGameStateHost({ state: eventState, target: 59, commandNo: 0, rng }),
    });
    expect(raw.functionReturns).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "M_KOJO_EVENT_K59_6", returnValue: 1 }),
    ]));
    for (const arm of [6, 7, 8, 11, 13, 14, 15, 16, 17, 18, 19, 20, 22, 23, 24, 25]) {
      expect(resolveKojoVmDispatcherEvent(program, 59, arm, eventState, rng, [1, 1])).toMatchObject({
        status: "resolved", diagnostics: [],
      });
    }
  });

  it("runs K59's authored sleeping EVENT through the original dispatcher", () => {
    const erb = (relativePath: string) => readFileSync(path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB", relativePath), "utf-8");
    const program = compileKojoVmProgram([
      erb("口上・メッセージ関連/KOJO_MESSAGE.ERB"),
      erb("口上・メッセージ関連/COMMON_KOJO.ERB"),
      erb("口上・メッセージ関連/個人口上/059 Koakuma [小悪魔]/小悪魔/M_KOJO_K59_イベント.ERB"),
    ].join("\n"), "k59-sleep-event-dispatcher.ERB");
    const eventState = state();
    eventState.flagStore[7] = 1;
    const result = resolveKojoVmDispatcherEvent(program, 59, 3, eventState, rng, [3]);
    expect(result).toMatchObject({
      status: "resolved", diagnostics: [],
      lines: expect.arrayContaining([
        expect.objectContaining({ text: "「呼——……呼——……」" }),
        expect.objectContaining({ text: "小恶魔发出了可爱的鼾声。" }),
      ]),
    });
  });

  it("runs K59's authored third-party intervention EVENT through the original dispatcher", () => {
    const erb = (relativePath: string) => readFileSync(path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB", relativePath), "utf-8");
    const program = compileKojoVmProgram([
      erb("口上・メッセージ関連/KOJO_MESSAGE.ERB"),
      erb("口上・メッセージ関連/COMMON_KOJO.ERB"),
      erb("口上・メッセージ関連/個人口上/059 Koakuma [小悪魔]/小悪魔/M_KOJO_K59_イベント.ERB"),
    ].join("\n"), "k59-intervention-event-dispatcher.ERB");
    const eventState = state();
    eventState.flagStore[7] = 1;
    const result = resolveKojoVmDispatcherEvent(program, 59, 5, eventState, rng, [54]);
    expect(result).toMatchObject({
      status: "resolved", diagnostics: [],
      lines: expect.arrayContaining([
        expect.objectContaining({ text: "刚刚在戏弄%CALLNAME:MASTER%的小悪魔停下了动作" }),
        expect.objectContaining({ text: "「帕秋莉大人、您、您好」" }),
      ]),
    });
  });

  it("keeps K59's authored nested EVENT argument in the original dispatcher frame", () => {
    const erb = (relativePath: string) => readFileSync(path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB", relativePath), "utf-8");
    const program = compileKojoVmProgram([
      erb("口上・メッセージ関連/KOJO_MESSAGE.ERB"),
      erb("口上・メッセージ関連/COMMON_KOJO.ERB"),
      erb("口上・メッセージ関連/個人口上/059 Koakuma [小悪魔]/小悪魔/M_KOJO_K59_イベント.ERB"),
    ].join("\n"), "k59-nested-event-dispatcher.ERB");
    const eventState = state();
    eventState.flagStore[7] = 1;
    const result = resolveKojoVmDispatcherEvent(program, 59, 12, eventState, rng, [0, 2]);
    expect(result).toMatchObject({
      status: "resolved", diagnostics: [],
      lines: expect.arrayContaining([expect.objectContaining({ text: "「要一起睡觉吗？」" })]),
    });
  });

  it("runs K59's panty recovery EVENT through the authoritative string host", () => {
    const erb = (relativePath: string) => readFileSync(path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB", relativePath), "utf-8");
    const program = compileKojoVmProgram([
      erb("口上・メッセージ関連/KOJO_MESSAGE.ERB"),
      erb("口上・メッセージ関連/COMMON_KOJO.ERB"),
      erb("口上・メッセージ関連/個人口上/059 Koakuma [小悪魔]/小悪魔/M_KOJO_K59_イベント.ERB"),
    ].join("\n"), "k59-panty-event-dispatcher.ERB");
    const eventState = state();
    eventState.flagStore[7] = 1;
    eventState.master.callName = "Master";
    eventState.charas[59]!.callName = "Target";
    const result = resolveKojoVmDispatcherEvent(program, 59, 9, eventState, rng, [0, 1]);
    expect(result).toMatchObject({
      status: "resolved", diagnostics: [],
      lines: expect.arrayContaining([expect.objectContaining({ text: "「这、这不是、内裤吗…？」" })]),
    });
  });

  it("binds K59's morning EVENT arguments into MESSAGE_GOODMONING before restoring color", () => {
    const erb = (relativePath: string) => readFileSync(path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB", relativePath), "utf-8");
    const program = compileKojoVmProgram([
      erb("口上・メッセージ関連/KOJO_MESSAGE.ERB"),
      erb("口上・メッセージ関連/COMMON_KOJO.ERB"),
      erb("イベント関連/BEFORETRAIN.ERB"),
      erb("口上・メッセージ関連/個人口上/059 Koakuma [小悪魔]/小悪魔/M_KOJO_K59_イベント.ERB"),
    ].join("\n"), "k59-morning-event-dispatcher.ERB");
    const eventState = state();
    eventState.flagStore[7] = 1;
    const result = resolveKojoVmDispatcherEvent(program, 59, 2, eventState, rng, [1]);
    expect(result).toMatchObject({
      status: "resolved", diagnostics: [],
      lines: expect.arrayContaining([
        expect.objectContaining({ text: "%CALLNAME:MASTER%醒来后%CALLNAME:TARGET%也睁开了眼睛" }),
        expect.objectContaining({ text: "「早上好、%CALLNAME:MASTER%」" }),
      ]),
      hostEvents: expect.arrayContaining([
        expect.objectContaining({ kind: "reset-color" }),
        expect.objectContaining({ kind: "host-call", name: "SETCOLOR", stringArgs: ["0xFFFFFF"] }),
      ]),
    });
  });

  it("runs K59's real ENCOUNTER through the original dispatcher and selector", () => {
    const erb = (relativePath: string) => readFileSync(path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB", relativePath), "utf-8");
    const program = compileKojoVmProgram([
      erb("口上・メッセージ関連/KOJO_MESSAGE.ERB"),
      erb("口上・メッセージ関連/COMMON_KOJO.ERB"),
      erb("口上・メッセージ関連/個人口上/059 Koakuma [小悪魔]/小悪魔/M_KOJO_K59_イベント.ERB"),
    ].join("\n"), "k59-encounter-dispatcher.ERB");
    const encounterState = state();
    encounterState.flagStore[7] = 1;
    const result = resolveKojoVmDispatcherEncounter(program, 59, encounterState, rng);
    expect(result.diagnostics).toEqual([]);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「啊、初次见面、呢" })]),
      effects: expect.arrayContaining([expect.objectContaining({ kind: "add", value: 1 })]),
    });
    expect(applyKojoEffects(encounterState, result.effects).charas[59]!.state.CFLAG[1001]).toBe(1);
  });

  it("runs K30's real SP_EVENT through dispatcher selection and staged SETBIT", () => {
    const erb = (relativePath: string) => readFileSync(path.resolve(testDir, "../../../..", "eratw-sub-modding-main", "ERB", relativePath), "utf-8");
    const program = compileKojoVmProgram([
      erb("口上・メッセージ関連/KOJO_MESSAGE.ERB"),
      erb("口上・メッセージ関連/COMMON_KOJO.ERB"),
      erb("口上・メッセージ関連/個人口上/030 Eiki [映姫]/映姫様/M_KOJO_K30_イベント.ERB"),
    ].join("\n"), "k30-sp-event-dispatcher.ERB");
    const eventState: GameState = {
      ...state(),
      charas: { 30: { charaNum: 30, location: "神社", state: emptyCharaSlotState() } },
      flagStore: { 7: 1 },
    };
    const result = resolveKojoVmDispatcherSpEvent(program, 30, 1, eventState, rng, [0]);
    expect(result.diagnostics).toEqual([]);
    expect(result).toMatchObject({
      status: "resolved",
      lines: expect.arrayContaining([expect.objectContaining({ text: "「请收下吧」" })]),
      effects: expect.arrayContaining([expect.objectContaining({ kind: "set-bit", value: 6 })]),
    });
    const committed = applyKojoEffects(eventState, result.effects);
    expect(committed.charas[30]!.state.CFLAG[1910]).toBe(2 ** 6);
  });



  it("carries committed host calls into the owner session without turning them into dialogue", () => {
    const program = compileKojoVmProgram(`
@KOJO_MESSAGE_SEND
CALL DISPLAY_COM_IMAGE(300)
PRINTFORMW visual-backed line
`);
    const result = resolveKojoVmDispatcherCommand(program, 59, 300, state(), rng);
    expect(result).toMatchObject({
      status: "resolved",
      lines: [{ text: "visual-backed line" }],
      hostEvents: [{ kind: "host-call", name: "DISPLAY_COM_IMAGE", args: [300] }],
    });
    expect(kojoHostEventsToObservationEvents(result.hostEvents, 59, () => 123)).toEqual([{
      kind: "KOJO_HOST_EVENT",
      timestamp: 123,
      charaNum: 59,
      operation: "host-call",
      name: "DISPLAY_COM_IMAGE",
      args: [300],
      stringArgs: [],
    }]);
  });

  it("binds an INPUT continuation to an opaque command-session token without replaying its prefix", () => {
    const router = createKojoVmCommandDialogueRouter(compileKojoVmProgram(`
@KOJO_MESSAGE_SEND
PRINTFORMW prefix
PRINTBUTTON "choose", 9
INPUT
IF RESULT == 9
  CFLAG:TARGET:現在位置 = 33
  PRINTFORMW selected
ENDIF
`));
    const paused = router.collectContinuation!(59, 300, state(), rng);
    expect(paused).toMatchObject({
      continuationId: expect.any(String),
      pending: { options: [{ label: "choose" }], values: [9] },
      resolution: { status: "resolved", lines: [{ text: "prefix" }], effects: [] },
    });
    const resumed = router.resumeContinuation!(paused.continuationId!, 9);
    expect(resumed).toMatchObject({
      pending: null,
      resolution: {
        status: "resolved",
        lines: [{ text: "prefix" }, { text: "selected" }],
        effects: [expect.objectContaining({ kind: "set", value: 33 })],
      },
    });
    expect(router.resumeContinuation!(paused.continuationId!, 9).resolution.status).toBe("unsupported");
  });

  it("exposes a bare INPUT as a command-session numeric input mode", () => {
    const router = createKojoVmCommandDialogueRouter(compileKojoVmProgram(`
@KOJO_MESSAGE_SEND
INPUT
IF RESULT == 42
  PRINTFORMW direct value
ENDIF
`));
    const paused = router.collectContinuation!(59, 300, state(), rng);
    expect(paused).toMatchObject({
      pending: { options: [], inputMode: "number" },
      continuationId: expect.any(String),
    });
    expect(router.resumeContinuation!(paused.continuationId!, 42).resolution.lines).toMatchObject([{ text: "direct value" }]);
  });

  it("preserves the ENCOUNTER dispatcher frame and live stack through string input", () => {
    const router = createKojoVmCommandDialogueRouter(compileKojoVmProgram(`
@KOJO_MESSAGE_SEND
IF ARGS == "ENCOUNTER" && ARG:1 == 0 && ARG:2 == TARGET && ARG:3 == 1 && ARG:4 == 0
  PRINTFORMW encounter prefix
  INPUTS
  IF RESULTS == "Aya"
    PRINTFORMW encounter accepted
  ENDIF
ENDIF
`));
    const paused = router.resolveEncounterKojoContinuation!(59, state(), rng);
    expect(paused).toMatchObject({
      continuationId: expect.any(String),
      pending: { options: [], inputMode: "string" },
      resolution: { status: "resolved", lines: [{ text: "encounter prefix" }], effects: [] },
    });
    expect(router.resumeContinuation!(paused.continuationId!, "Aya")).toMatchObject({
      pending: null,
      resolution: {
        status: "resolved",
        lines: [{ text: "encounter prefix" }, { text: "encounter accepted" }],
      },
    });
  });

  it("stages authored MASTERNAME writes until an ENCOUNTER continuation completes", () => {
    const router = createKojoVmCommandDialogueRouter(compileKojoVmProgram(`
@KOJO_MESSAGE_SEND
IF ARGS == "ENCOUNTER"
  INPUTS
  MASTERNAME:59 = %RESULTS%
  IF MASTERNAME:59 == RESULTS
    PRINTFORMW name accepted
  ENDIF
ENDIF
`));
    const initial = state();
    initial.master.callName = "你";
    const paused = router.resolveEncounterKojoContinuation!(59, initial, rng);
    const resumed = router.resumeContinuation!(paused.continuationId!, "Aya");
    expect(resumed.resolution).toMatchObject({
      status: "resolved",
      lines: [{ text: "name accepted" }],
      effects: [{ kind: "display-name", observer: 59, subject: 0, value: "Aya" }],
    });
    expect(initial.displayNames).toBeUndefined();
    expect(applyKojoEffects(initial, resumed.resolution.effects).displayNames).toEqual({ 59: { 0: "Aya" } });
  });
});
