import { describe, expect, it } from "vitest";
import { extractFuncs } from "../../../modernization/importer/kojo/extractor.js";
import { parseFunc } from "../../../modernization/importer/kojo/parser.js";
import { DEFAULT_CONTEXT } from "../../../modernization/importer/kojo/substitute.js";
import { KojoCache } from "../../../modernization/runtime/kojo/kojo-cache.js";
import type {
  DialogueRouter,
  FuncLocation,
  KojoCommandIndex,
  KojoNode,
} from "../../../modernization/runtime/kojo/types.js";
import type { Rng } from "../../../modernization/runtime/command/types.js";
import {
  emptyCharaSlotState,
  type GameState,
} from "../../../modernization/runtime/state/game-state.js";
import {
  CFLAG_ID,
  FLAG_ID,
} from "../../../modernization/runtime/state/settlement.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock.js";
import {
  createBrowserKojoRouter,
  type BrowserKojoBundle,
  type BrowserKojoVariant,
} from "./kojo-router.js";

const rng: Rng = {
  next: () => 0,
  int: () => 0,
  pick: <T>(values: readonly T[]) => values[0]!,
};

function choiceSource(
  funcName: string,
  prefix: string,
  prelude = "",
): string {
  return `@${funcName}
${prelude}PRINTFORML ${prefix}-prompt
PRINTBUTTON "[first]", "0"
PRINTBUTTON "[second]", "1"
INPUTS
SELECTCASE RESULTS
CASE "0"
  PRINTFORML ${prefix}-first
CASE "1"
  PRINTFORML ${prefix}-second
ENDSELECT
PRINTFORML ${prefix}-done
`;
}

const FILE = {
  command: "contract-command.erb",
  commandAlt: "contract-command-alt.erb",
  event: "contract-event.erb",
  spEvent: "contract-sp-event.erb",
  encounter: "contract-encounter.erb",
  mark: "contract-mark.erb",
  counter: "contract-counter.erb",
  palam: "contract-palam.erb",
  irai: "contract-irai.erb",
  diary: "contract-diary.erb",
  diaryHappen: "contract-diary-happen.erb",
  update: "contract-update.erb",
} as const;

const FUNC = {
  command: "M_KOJO_MESSAGE_COM_K1_300",
  commandAlt: "M_KOJO_ALT_MESSAGE_COM_K1_300",
  event: "M_KOJO_EVENT_K1_2",
  spEvent: "M_KOJO_SPEVENT_K1_4",
  encounter: "M_KOJO_ENCOUNTER_K1",
  mark: "M_KOJO_MESSAGE_MARKCNG_K1",
  counterWrapper: "M_KOJO_MESSAGE_COUNTER_K1_7",
  counterBody: "M_KOJO_MESSAGE_COUNTER_K1_7_1",
  palam: "M_KOJO_MESSAGE_PALAMCNG_A_K1_00",
  irai: "M_KOJO_IRAI_14_K1",
  diary: "DIARY_TEXT_K1",
  diaryHappen: "DIARY_K1_5_HAPPEN",
  update: "M_KOJO_UPDATE_K1",
} as const;

const sources: Record<string, string> = {
  [FILE.command]: choiceSource(FUNC.command, "command"),
  [FILE.commandAlt]: `@${FUNC.commandAlt}
PRINTFORML %TEXTR(@"%CALLNAME:MASTER%-variant-command/variant-command")%
`,
  [FILE.event]: choiceSource(
    FUNC.event,
    "event",
    `IF ARG == 7
  PRINTFORML event-arg-7
ELSE
  PRINTFORML event-arg-other
ENDIF
`,
  ),
  [FILE.spEvent]: choiceSource(
    FUNC.spEvent,
    "sp-event",
    `IF ARG == 8
  PRINTFORML sp-event-arg-8
ELSE
  PRINTFORML sp-event-arg-other
ENDIF
`,
  ),
  [FILE.encounter]: choiceSource(FUNC.encounter, "encounter"),
  [FILE.mark]: choiceSource(
    FUNC.mark,
    "mark",
    `IF TFLAG:21 == 2
  PRINTFORML mark-level-2
ELSE
  PRINTFORML mark-other-level
ENDIF
`,
  ),
  [FILE.counter]: `@${FUNC.counterWrapper}
CALL EVENT_COUNTER_MESSAGE
CALL ${FUNC.counterBody}
RETURN RESULT
${choiceSource(FUNC.counterBody, "counter")}`,
  [FILE.palam]: choiceSource(
    FUNC.palam,
    "palam",
    `IF ARG == 1
  PRINTFORML palam-arg-1
ELSE
  PRINTFORML palam-arg-other
ENDIF
`,
  ),
  [FILE.irai]: `@${FUNC.irai}(ROLE, SCENE, CLIENT_ID)
SELECTCASE ROLE
CASE "CLIENT"
  SELECTCASE SCENE
  CASE "依頼提示時"
    PRINTFORML irai-%CALLNAME:CLIENT_ID%-%CALLNAME:CHARA%
  ENDSELECT
CASE "TARGET"
  SELECTCASE SCENE
  CASE "依頼実行直前"
    PRINTFORML irai-target-%CALLNAME:CLIENT_ID%
  ENDSELECT
ENDSELECT
`,
  [FILE.diary]: choiceSource(
    FUNC.diary,
    "diary",
    `IF ARG == 5
  PRINTFORML diary-page-5
ELSE
  PRINTFORML diary-page-other
ENDIF
    `,
  ),
  [FILE.diaryHappen]: `@${FUNC.diaryHappen}
RESULT:1 = 3
RESULT:2 = 0
SIF DAY >= 2
  RETURN 1
`,
  [FILE.update]: choiceSource(FUNC.update, "update"),
};

function parseBody(
  filePath: string,
  captureFunctionResults = false,
  funcName?: string,
): KojoNode {
  const funcs = extractFuncs(sources[filePath]!);
  const fn = funcName
    ? funcs.find((candidate) => candidate.name === `@${funcName}`)
    : funcs[0];
  if (!fn) {
    throw new Error(
      `missing contract function in ${filePath}: ${funcs.map((candidate) => candidate.name).join(", ")}`,
    );
  }
  return parseFunc(fn, DEFAULT_CONTEXT, { captureFunctionResults }).body;
}

function location(
  filePath: string,
  funcName: string,
  comType: string,
): FuncLocation {
  const lines = sources[filePath]!.split(/\r?\n/);
  const startIndex = lines.findIndex((line) =>
    line.trim().startsWith(`@${funcName}`),
  );
  if (startIndex < 0) throw new Error(`missing contract function location: ${funcName}`);
  const nextIndex = lines.findIndex(
    (line, index) => index > startIndex && line.trimStart().startsWith("@"),
  );
  return {
    filePath,
    funcName: `@${funcName}`,
    lineStart: startIndex + 1,
    lineEnd: nextIndex < 0 ? lines.length + 1 : nextIndex + 1,
    comType,
  };
}

function iraiLocation(role: string, scene: string): FuncLocation & {
  sceneLineStart: number;
  sceneLineEnd: number;
} {
  const lines = sources[FILE.irai]!.split(/\r?\n/);
  const roleLine = lines.findIndex((line) => line.trim() === `CASE "${role}"`);
  const sceneCase = lines.findIndex(
    (line, index) => index > roleLine && line.trim() === `CASE "${scene}"`,
  );
  const endLine = lines.findIndex(
    (line, index) => index > sceneCase && /^(CASE\b|ENDSELECT\b)/.test(line.trim()),
  );
  if (roleLine < 0 || sceneCase < 0 || endLine < 0) {
    throw new Error(`missing IRAI contract branch: ${role}/${scene}`);
  }
  return {
    ...location(FILE.irai, FUNC.irai, "IRAI"),
    sceneLineStart: sceneCase + 2,
    sceneLineEnd: endLine + 1,
  };
}

function parseIraiBody(role: string, scene: string): KojoNode {
  const loc = iraiLocation(role, scene);
  const lines = sources[FILE.irai]!.split(/\r?\n/);
  const slice = [
    lines[loc.lineStart - 1]!,
    ...lines.slice(loc.sceneLineStart - 1, loc.sceneLineEnd - 1),
  ].join("\n");
  const fn = extractFuncs(slice)[0];
  if (!fn) throw new Error(`missing parsed IRAI contract branch: ${role}/${scene}`);
  return parseFunc(fn, {
    ...DEFAULT_CONTEXT,
    deferredCallNameAliases: ["CHARA", "CLIENT_ID"],
  }).body;
}

const defaultVariant: BrowserKojoVariant = {
  variantId: "0",
  variantCode: "",
  byCommand: { 300: parseBody(FILE.command) },
  byEventArm: { 2: parseBody(FILE.event) },
  bySpEvent: { 4: parseBody(FILE.spEvent) },
  byEncounter: parseBody(FILE.encounter),
  byMark: parseBody(FILE.mark),
  byCounter: { 7: parseBody(FILE.counter, false, FUNC.counterBody) },
  byPalam: { "A:00": parseBody(FILE.palam) },
  byIrai: {
    "id:14": {
      CLIENT: { "依頼提示時": parseIraiBody("CLIENT", "依頼提示時") },
      TARGET: { "依頼実行直前": parseIraiBody("TARGET", "依頼実行直前") },
    },
  },
  byDiaryText: { 0: parseBody(FILE.diary) },
  byDiaryHappens: { 5: parseBody(FILE.diaryHappen, true) },
  byUpdate: parseBody(FILE.update),
};

const browserBundle: BrowserKojoBundle = {
  byChara: {
    1: {
      ...defaultVariant,
      defaultVariantId: "0",
      variants: {
        0: defaultVariant,
        2: {
          variantId: "2",
          variantCode: "2",
          byCommand: { 300: parseBody(FILE.commandAlt) },
        },
      },
    },
  },
};

const cacheIndex: KojoCommandIndex = {
  generatedAt: "contract",
  projectRoot: "contract",
  charaNums: [1],
  variants: {
    1: [
      {
        variantCode: "",
        label: "default",
        description: "",
        resultsSuffix: "",
        files: Object.values(FILE),
        commands: {
          "COM:300": location(FILE.command, FUNC.command, "COM"),
        },
        events: {
          "EVENT:2": location(FILE.event, FUNC.event, "EVENT"),
        },
        spEvents: {
          "SP_EVENT:4": location(FILE.spEvent, FUNC.spEvent, "SP_EVENT"),
        },
        encounter: location(FILE.encounter, FUNC.encounter, "ENCOUNTER"),
        update: location(FILE.update, FUNC.update, "UPDATE"),
        mark: location(FILE.mark, FUNC.mark, "MARK"),
        counters: {
          7: location(FILE.counter, FUNC.counterBody, "COUNTER"),
        },
        palams: {
          "A:00": location(FILE.palam, FUNC.palam, "PALAM"),
        },
        irai: {
          "id:14": {
            CLIENT: { "依頼提示時": iraiLocation("CLIENT", "依頼提示時") },
            TARGET: { "依頼実行直前": iraiLocation("TARGET", "依頼実行直前") },
          },
        },
        diaryText: {
          0: location(FILE.diary, FUNC.diary, "DIARY_TEXT"),
        },
        diaryHappens: {
          5: location(
            FILE.diaryHappen,
            FUNC.diaryHappen,
            "DIARY_HAPPEN",
          ),
        },
      },
      {
        variantCode: "2",
        label: "alternate",
        description: "",
        resultsSuffix: "_ALT",
        files: [FILE.commandAlt],
        commands: {
          "COM:300": location(FILE.commandAlt, FUNC.commandAlt, "COM"),
        },
      },
    ],
  },
  eventMessages: {},
};

function state(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: {
      charaNum: 0,
      callName: "主角",
      location: "神社:居間",
      state: emptyCharaSlotState(),
    },
    charas: {
      1: {
        charaNum: 1,
        callName: "灵梦",
        location: "神社:居間",
        state: emptyCharaSlotState(),
      },
      2: {
        charaNum: 2,
        callName: "client",
        location: "神社:居間",
        state: emptyCharaSlotState(),
      },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function text(lines: readonly { text: string }[]): string[] {
  return lines.map((line) => line.text);
}

type RouterFactory = () => DialogueRouter;

function defineRouterContract(name: string, createRouter: RouterFactory): void {
  describe(`${name} DialogueRouter contract`, () => {
    it("supports flat and detailed resolution across every indexed entrypoint", () => {
      const router = createRouter();
      const s = state();

      expect(text(router.collect(1, 300, s, rng))).toEqual([
        "command-prompt",
        "command-first",
        "command-done",
      ]);
      expect(text(router.resolveEventKojo(1, 2, s, rng, [7]))).toEqual([
        "event-arg-7",
        "event-prompt",
        "event-first",
        "event-done",
      ]);
      expect(text(router.resolveSpEventKojo(1, 4, s, rng, [8]))).toEqual([
        "sp-event-arg-8",
        "sp-event-prompt",
        "sp-event-first",
        "sp-event-done",
      ]);
      expect(text(router.resolveEncounterKojo!(1, s, rng))).toEqual([
        "encounter-prompt",
        "encounter-first",
        "encounter-done",
      ]);
      expect(text(router.resolveMarkKojo!(1, 2, s, rng))).toEqual([
        "mark-level-2",
        "mark-prompt",
        "mark-first",
        "mark-done",
      ]);
      expect(text(router.resolveCounterKojo!(1, 7, s, rng))).toEqual([
        "counter-prompt",
        "counter-first",
        "counter-done",
      ]);
      expect(text(router.resolvePalamKojo!(1, "A", "00", s, rng, [1]))).toEqual([
        "palam-arg-1",
        "palam-prompt",
        "palam-first",
        "palam-done",
      ]);
      expect(text(router.resolveIraiKojo!(1, "CLIENT", "依頼提示時", 2014, s, rng))).toEqual([
        `irai-client-${s.charas[1]!.callName}`,
      ]);
      expect(text(router.resolveIraiKojo!(1, "TARGET", "依頼実行直前", 2014, s, rng))).toEqual([
        "irai-target-client",
      ]);
      expect(text(router.resolveDiaryKojo!(1, 5, s, rng))).toEqual([
        "diary-page-5",
        "diary-prompt",
        "diary-first",
        "diary-done",
      ]);

      expect(router.collectDetailed!(1, 300, s, rng).status).toBe("resolved");
      expect(router.resolveEventKojoDetailed!(1, 2, s, rng, [7]).status)
        .toBe("resolved");
      expect(router.resolveSpEventKojoDetailed!(1, 4, s, rng, [8]).status)
        .toBe("resolved");
      expect(router.resolveEncounterKojoDetailed!(1, s, rng).status)
        .toBe("resolved");
      expect(router.resolveMarkKojoDetailed!(1, 2, s, rng).status)
        .toBe("resolved");
      expect(router.resolveCounterKojoDetailed!(1, 7, s, rng).status)
        .toBe("resolved");
      expect(router.resolvePalamKojoDetailed!(1, "A", "00", s, rng, [1]).status)
        .toBe("resolved");
      expect(router.resolveDiaryKojoDetailed!(1, 5, s, rng).status)
        .toBe("resolved");
      expect(s.turnContext).toBeUndefined();
      expect(router.hasUpdateKojo!(1, s)).toBe(true);
    });

    it("pauses and resumes choices on every interactive entrypoint", () => {
      const router = createRouter();
      const s = state();
      const cases = [
        {
          prefix: "command",
          run: (choices: readonly number[]) =>
            router.collectInteractive!(1, 300, s, rng, choices),
        },
        {
          prefix: "event",
          run: (choices: readonly number[]) =>
            router.resolveEventKojoInteractive!(1, 2, s, rng, [7], choices),
        },
        {
          prefix: "sp-event",
          run: (choices: readonly number[]) =>
            router.resolveSpEventKojoInteractive!(1, 4, s, rng, [8], choices),
        },
        {
          prefix: "encounter",
          run: (choices: readonly number[]) =>
            router.resolveEncounterKojoInteractive!(1, s, rng, choices),
        },
        {
          prefix: "mark",
          run: (choices: readonly number[]) =>
            router.resolveMarkKojoInteractive!(1, 2, s, rng, choices),
        },
        {
          prefix: "counter",
          run: (choices: readonly number[]) =>
            router.resolveCounterKojoInteractive!(1, 7, s, rng, choices),
        },
        {
          prefix: "palam",
          run: (choices: readonly number[]) =>
            router.resolvePalamKojoInteractive!(1, "A", "00", s, rng, [1], choices),
        },
        {
          prefix: "update",
          run: (choices: readonly number[]) =>
            router.resolveUpdateKojoInteractive!(1, s, rng, choices),
        },
        {
          prefix: "diary",
          run: (choices: readonly number[]) =>
            router.resolveDiaryKojoInteractive!(1, 5, s, rng, undefined, choices),
        },
      ];

      for (const entry of cases) {
        const paused = entry.run([]);
        expect(paused.status).toBe("resolved");
        expect(paused.pending?.options.map((option) => option.label)).toEqual([
          "[first]",
          "[second]",
        ]);
        expect(text(paused.lines)).toContain(`${entry.prefix}-prompt`);

        const completed = entry.run([1]);
        expect(completed.status).toBe("resolved");
        expect(completed.pending).toBeNull();
        expect(text(completed.lines)).toContain(`${entry.prefix}-second`);
        expect(text(completed.lines)).toContain(`${entry.prefix}-done`);
      }
      expect(s.turnContext).toBeUndefined();
    });

    it("shares gating and not-authored status semantics", () => {
      const router = createRouter();
      const missing = state();
      expect(router.collectDetailed!(1, 999, missing, rng).status)
        .toBe("not-authored");
      expect(router.collectInteractive!(1, 999, missing, rng, []).status)
        .toBe("not-authored");
      expect(router.resolveEventKojoDetailed!(1, 999, missing, rng).status)
        .toBe("not-authored");
      expect(router.resolveDiaryKojoDetailed!(999, 999, missing, rng).status)
        .toBe("not-authored");

      const disabled = state();
      disabled.disabledKojo = { 1: true };
      expect(router.collectDetailed!(1, 300, disabled, rng).status).toBe("gated");
      expect(router.resolveMarkKojoInteractive!(1, 2, disabled, rng, []).status)
        .toBe("gated");
      expect(router.hasUpdateKojo!(1, disabled)).toBe(false);

      const roleplay = state();
      roleplay.flagStore[FLAG_ID.扮演] = 1;
      expect(router.collectDetailed!(1, 300, roleplay, rng).status).toBe("gated");
      roleplay.charas[1]!.state.CFLAG[CFLAG_ID.扮演口上有] = 1;
      expect(router.collectDetailed!(1, 300, roleplay, rng).status)
        .toBe("resolved");
    });

    it("selects variants and falls back to the default variant", () => {
      const router = createRouter();
      const selected = state();
      selected.selectedKojoVariants = { 1: "2" };
      expect(text(router.collect(1, 300, selected, rng))).toEqual([
        "主角-variant-command",
      ]);

      const defaultSelected = state();
      defaultSelected.selectedKojoVariants = { 1: "0" };
      expect(text(router.collect(1, 300, defaultSelected, rng))).toContain(
        "command-first",
      );

      const invalid = state();
      invalid.selectedKojoVariants = { 1: "missing" };
      expect(text(router.collect(1, 300, invalid, rng))).toContain(
        "command-first",
      );
    });

    it("uses the requested diary page as ARG:3 unless explicit args override it", () => {
      const router = createRouter();
      const s = state();
      expect(text(router.resolveDiaryKojo!(1, 5, s, rng))).toContain(
        "diary-page-5",
      );
      expect(text(router.resolveDiaryKojo!(1, 5, s, rng, [9]))).toContain(
        "diary-page-other",
      );
    });

    it("uses authored DIARY HAPPEN RESULT slots and conditional RETURN", () => {
      const router = createRouter();
      const s = state();
      expect(router.resolveDiaryHappen!(1, 5, s, rng)).toMatchObject({
        fired: false,
        resultSlot1: 3,
        resultSlot2: 0,
      });
      s.time.dayIndex = 2;
      expect(router.resolveDiaryHappen!(1, 5, s, rng)).toMatchObject({
        fired: true,
        resultSlot1: 3,
        resultSlot2: 0,
      });
    });
  });
}

defineRouterContract(
  "browser bundle",
  () => createBrowserKojoRouter(browserBundle),
);

defineRouterContract(
  "KojoCache",
  () => new KojoCache(cacheIndex, "contract", {
    readText: (filePath) => {
      const source = sources[filePath];
      if (!source) throw new Error(`unexpected contract source: ${filePath}`);
      return source;
    },
  }),
);
