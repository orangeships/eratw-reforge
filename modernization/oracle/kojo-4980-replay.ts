import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createBrowserKojoRouter } from "../../web/app/game/kojo-router.js";
import { createAgentRuntimeState } from "../runtime/agent/init.js";
import { createRng, type Rng } from "../runtime/command/rng.js";
import { readFileSync } from "node:fs";
import { applyKojoEffects } from "../runtime/kojo/effects.js";
import { withKojoClock } from "../runtime/kojo/kojo-clock.js";
import { withKojoCallTrace } from "../runtime/kojo/static/call-frame.js";
import { createKojoRuntime } from "../runtime/kojo/node-index.js";
import type { DialogueRouter, InteractiveKojoResolution, KojoResolution } from "../runtime/kojo/types.js";
import { emptyCharaSlotState, type GameState } from "../runtime/state/game-state.js";
import { writeDiaryFlag, writeMaxDiaryPage, type DiaryPageStatus } from "../runtime/state/diary.js";
import { withAiPresentation } from "../runtime/state/original-effects.js";
import { CFLAG_ID } from "../runtime/state/settlement-ids.js";
import { createTurnContext } from "../runtime/state/tflag.js";
import { roomIdToLocation, setSlotLocation } from "../runtime/world/room-id-location.js";
import { MAIN_MAP_ID } from "../runtime/world/location-predicates.js";
import { mockEmptyWorldSnapshot } from "../schemas/mock.js";
import { browserEntries } from "./kojo-browser-entries.js";
import { YUUKA_CASES, YUUKA_STORY_CASES, YUUKA_WATCH, digest, exactArtRows, lineDigests, menuLabel, type YuukaGolden } from "./kojo-4980-plan.js";
import type { KojoOracleCase } from "./kojo-batch-protocol.js";
import type { StoryTrace } from "./kojo-4980-story-trace.js";

export const MODES = ["offline", "ai", "l2", "both"] as const;
type Mode = typeof MODES[number];
type Screen = KojoResolution | InteractiveKojoResolution;
type Expected = YuukaGolden["cases"][number];
export const FIXED_WALL_CLOCK = new Date(2026, 11, 28, 8).getTime();

export function createOracleState(input: KojoOracleCase, mode: Mode, callName: string): GameState {
  const id = input.targetCharaNum;
  const agentRuntime = createAgentRuntimeState();
  agentRuntime.settings.masterEnabled = mode === "l2" || mode === "both";
  const master = emptyCharaSlotState(), target = emptyCharaSlotState();
  target.CFLAG[CFLAG_ID.口上セレクタ] = Number(input.variantCode);
  let state: GameState = {
    time: { dayIndex: 0, tickValue: 480, hourOfDay: 8 },
    master: { charaNum: 0, callName: "主人公", location: "神社:境内", state: master },
    charas: { [id]: { charaNum: id, callName, location: "神社:境内", state: target } },
    flagStore: {}, tflagStore: {}, turnContext: createTurnContext(input.timing), money: 0, eventLog: [],
    selectedKojoVariants: { [id]: input.variantCode }, agentRuntime, readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
  for (const entry of input.state) {
    if (entry.scope === "GLOBAL") {
      if (entry.namespace !== "DAY" || entry.id !== 3) throw new Error("Unexpected fixture scope");
      state.time.date = entry.value;
      continue;
    }
    const owner = entry.scope === "MASTER" ? 0 : id;
    switch (entry.namespace) {
      case "MAX_DIARY_PAGE": state = writeMaxDiaryPage(state, owner, entry.value); break;
      case "DIARY": state = writeDiaryFlag(state, owner, entry.id, entry.value as DiaryPageStatus); break;
      case "PAGESET": {
        if (entry.value) ((state.diaryPageSet ??= {})[owner] ??= {})[entry.id] = entry.value;
        break;
      }
      case "CFLAG": case "TCVAR": case "TALENT":
        if (entry.namespace === "CFLAG" && entry.id === CFLAG_ID.現在位置) {
          const location = roomIdToLocation(entry.value);
          if (!location) throw new Error("Unknown fixture room " + entry.value);
          setSlotLocation(owner === 0 ? state.master : state.charas[id], location);
          if (owner === 0 && input.roomSetup?.mainMap === Math.trunc(entry.value / 100)) state.homeLocation = location;
          break;
        }
        // CHK_DATENOW in COMMON2.ERB:15 treats the current MAIN_MAP as
        // "no date". The modern game uses a canonical no-date sentinel.
        const noDate = entry.namespace === "CFLAG" && entry.id === CFLAG_ID.约会中 &&
          input.roomSetup?.mainMap === entry.value;
        (owner === 0 ? master : target)[entry.namespace][entry.id] = noDate ? MAIN_MAP_ID : entry.value;
        break;
      default: throw new Error("Unexpected fixture namespace " + entry.namespace);
    }
  }
  return withAiPresentation(state, mode === "ai" || mode === "both");
}

function dispatch(router: DialogueRouter, input: KojoOracleCase, state: GameState, choices: number[], rng = createRng(input.rngSeed)): Screen {
  const { category, targetCharaNum: speaker, timing, args } = input;
  switch (category) {
    case "COMMAND": return router.collectInteractive!(speaker, timing, state, rng, choices);
    case "EVENT": return router.resolveEventKojoInteractive!(speaker, timing, state, rng, args, choices);
    case "SP_EVENT": return router.resolveSpEventKojoInteractive!(speaker, timing, state, rng, args, choices);
    case "DANMAKU": return router.resolveDanmakuKojoDetailed!(speaker, input.stringArgs![0], state, rng, timing, args[1], choices);
    default: throw new Error("Unsupported 4.980 fixture category " + category);
  }
}

function watched(state: GameState, fields: readonly number[]) {
  return fields.map(id => state.charas[68].state.CFLAG[id] ?? 0);
}

export function runOracleDispatch(router: DialogueRouter, input: KojoOracleCase, state: GameState, replayDraw?: Rng, previewDraw?: Rng) {
  const snapshot = JSON.stringify(state);
  const entered: string[] = [];
  const first = withKojoCallTrace(name => entered.push(name), () => dispatch(router, input, state, [], previewDraw));
  if (JSON.stringify(state) !== snapshot) throw new Error("Resolver mutated input before commit " + input.id);
  // Interactive replay restarts at the root. Count only the final pass.
  const answering = input.input && "pending" in first && first.pending;
  if (answering) entered.length = 0;
  const final = answering ? withKojoCallTrace(name => entered.push(name),
    () => dispatch(router, input, state, [Number(input.input!.value)], replayDraw)) : first;
  if (JSON.stringify(state) !== snapshot) throw new Error("Choice mutated input before commit " + input.id);
  const next = final.status === "resolved" && !("pending" in final && final.pending)
    ? applyKojoEffects(state, final.effects) : state;
  return { first, final, next, entered };
}

function prose(screen: Screen) {
  return lineDigests(screen.lines.map(line => line.text));
}

export function compareYuukaCase(
  expected: Expected, mode: Mode, first: Screen, final: Screen, before: number[], after: number[],
  fields: readonly number[] = YUUKA_WATCH,
) {
  const pending = "pending" in first ? first.pending : null;
  const prefix = prose(first);
  const options = (pending?.options ?? []).map(({ label }, index) => ({
    position: prefix.length, value: pending?.values?.[index] ?? index, label: digest(menuLabel(label)),
  }));
  // ASK_M retains slot 3 as disabled for progress 4 (COMMON.ERB:71–86).
  const disabled = pending?.options.flatMap((option, i) => option.disabled ? [pending.values?.[i] ?? i] : []) ?? [];
  const menuMatches = isDeepStrictEqual(options, expected.menu) &&
    isDeepStrictEqual(disabled, expected.id === "lost1" ? [3] : []) &&
    !!pending === (expected.choice !== null) && !("pending" in final && final.pending) &&
    (!pending || isDeepStrictEqual(prefix, expected.prose.slice(0, expected.menu[0]?.position ?? 0)));
  const lines = prose(final);
  const changedRows = Array.from({ length: Math.max(expected.prose.length, lines.length) }, (_, i) => i)
    .filter(i => expected.prose[i] !== lines[i]).map(i => i + 1);
  // A protected sequence carries the protected state, not Emuera's numeric
  // results from the preceding turn. No numeric watch may change on commit.
  const deltas = fields.flatMap((id, i) => {
    const start = mode !== "offline" && expected.previous ? 0 : expected.before[i];
    const end = mode === "offline" ? expected.after[i] : start;
    return before[i] === start && after[i] === end ? [] : [{ id, expected: [start, end], actual: [before[i], after[i]] }];
  });
  const diagnostics = [...new Set([first, final].flatMap(result => [
    ...result.diagnostics.map(d => d.detail), ...result.unsupportedPredicates, ...result.unsupportedEffects,
  ]))];
  const problems: string[] = [];
  // Filtering a state-only operation may leave no visible result. Record this
  // separately, only for a verified blank screen with a non-empty native write.
  const protectedSilence = mode !== "offline" && final.status === "gated" && first.status === "gated" &&
    expected.prose.length === 0 && !expected.menu.length && !lines.length && !final.effects.length &&
    expected.after.some((value, i) => value !== expected.before[i]);
  if ((!protectedSilence && (first.status !== "resolved" || final.status !== "resolved")) || diagnostics.length) problems.push("route");
  if (!menuMatches) problems.push("menu");
  if (deltas.length) problems.push("state");
  // The forced answer enters SELECTCASE RAND:15. Verify the exact prefix
  // and menu, then expose the differing post-answer lines without treating
  // different engine RNG streams as interchangeable.
  const randomTail = expected.id === "lost1";
  if (changedRows.length && (!randomTail || changedRows.some(row => row <= (expected.menu[0]?.position ?? 0)))) problems.push("prose");
  const nativeArt = expected.art;
  const actualArt = nativeArt && final.lines.length >= 40 ? exactArtRows(final.lines.map(line => line.text)) : [];
  const art = nativeArt && {
    total: nativeArt.length,
    unequalRows: nativeArt.flatMap((row, i) => row.digest !== actualArt[i]?.digest ? [i + 1] : []),
    leadingMismatch: nativeArt.flatMap((row, i) => row.leading !== actualArt[i]?.leading ? [i + 1] : []),
    trailingMismatch: nativeArt.flatMap((row, i) => row.trailing !== actualArt[i]?.trailing ? [i + 1] : []),
  };
  if (art?.unequalRows.length) problems.push("layout");
  return {
    id: expected.id, status: final.status, protectedSilence, lines: lines.length, changedRows, options, menuMatches, deltas,
    diagnostics, problems, ...(art ? { art } : {}), ...(randomTail ? { randomTail: true, disabled } : {}),
    // A function RETURN and KOJO_MESSAGE_SEND's RESULT have different owners.
    functionReturn: "returnValue" in final ? final.returnValue ?? null : null,
    outputDigest: digest(JSON.stringify([lines, final.effects, final.hostEvents ?? [], after])),
  };
}

/** This second pass uses the actually observed native draw. Fail if the
 * resolver consumes anything else, even if the visible text happens to match. */
function replayNativeDraw(router: DialogueRouter, input: KojoOracleCase, state: GameState,
  trace: StoryTrace, golden: YuukaGolden, expected: Expected, mode: Mode) {
  if (trace.unmodifiedSnapshot !== digest(JSON.stringify(golden)) || trace.id !== input.id ||
      trace.source !== "yuka_sw_anytalk" || trace.max !== 15 || !Number.isInteger(trace.value) ||
      trace.value < 0 || trace.value >= trace.max) throw new Error("Stale or invalid native RAND observation");
  const unexpected = (): never => { throw new Error("Unexpected draw in controlled replay"); };
  let draws = 0;
  const rng: Rng = {
    next: unexpected, pick: unexpected,
    int: max => ++draws === 1 && max === trace.max ? trace.value : unexpected(),
  };
  const fields = golden.inputs.watch;
  const { first, final, next } = runOracleDispatch(router, input, state, rng);
  const observed = compareYuukaCase(expected, mode, first, final, watched(state, fields), watched(next, fields), fields);
  if (draws !== 1) observed.problems.push("draw count");
  if (observed.changedRows.length && !observed.problems.includes("prose")) observed.problems.push("prose");
  return { draws, value: trace.value, lines: observed.lines, changedRows: observed.changedRows,
    problems: observed.problems, outputDigest: observed.outputDigest };
}

export function replayYuukaCases(router: DialogueRouter, golden: YuukaGolden, mode: Mode, story = false, trace?: StoryTrace) {
  const cases = story ? YUUKA_STORY_CASES : YUUKA_CASES;
  const fields = golden.inputs.watch;
  if (golden.cases.length !== cases.length) throw new Error("Incomplete Yuuka fixture set");
  let state: GameState;
  return cases.map((input, i) => {
    const expected = golden.cases[i];
    if (expected.id !== input.id || expected.choice !== (input.input?.value ?? null) ||
        expected.previous !== (input.continueFrom ?? null)) throw new Error("Unexpected fixture order or input " + input.id);
    state = withKojoClock(input.continueFrom ? state : createOracleState(input, mode, "幽香"), FIXED_WALL_CLOCK);
    const before = watched(state, fields);
    const { first, final, next, entered } = runOracleDispatch(router, input, state);
    const controlled = trace && input.id === "lost1" ? replayNativeDraw(router, input, state, trace, golden, expected, mode) : undefined;
    state = next;
    const result = compareYuukaCase(expected, mode, first, final, before, watched(state, fields), fields);
    if (controlled?.problems.length) result.problems.push("controlled replay");
    return { ...result, entered, ...(controlled ? { controlled } : {}) };
  });
}

export async function loadYuukaRouters(repoRoot: string) {
  const { cache } = createKojoRuntime({ masterName: "主人公" });
  const bundle = resolve(repoRoot, "web/app/game/kojo.bundle.json");
  let actor;
  for await (const entry of browserEntries(bundle, 68)) {
    if (entry.roster === "byChara") actor = entry.actor;
  }
  if (!actor) throw new Error("K68 is absent from the runtime roster");
  const browser = createBrowserKojoRouter({ byChara: { 68: actor } });
  return { browser, cache };
}

export async function runYuukaDifferential(golden: YuukaGolden, repoRoot: string, story = false) {
  const { browser, cache } = await loadYuukaRouters(repoRoot);
  const trace: StoryTrace | undefined = story
    ? JSON.parse(readFileSync(resolve(repoRoot, "modernization/oracle/kojo-4980-story-draw.json"), "utf8"))
    : undefined;
  const rows = MODES.flatMap(mode => {
    const browserRows = replayYuukaCases(browser, golden, mode, story, trace);
    const cacheRows = replayYuukaCases(cache, golden, mode, story, trace);
    return browserRows.map((result, index) => ({
      mode, ...result, adaptersAgree: isDeepStrictEqual(cacheRows[index], result),
      ...(!isDeepStrictEqual(cacheRows[index], result) ? { cache: cacheRows[index] } : {}),
    }));
  });
  const problems = rows.filter(r => r.problems.length || !r.adaptersAgree)
    .map(r => [r.mode, r.id, r.adaptersAgree ? r.problems : ["adapters", ...r.problems]]);
  return {
    summary: {
      origin: "isolated Emuera 4.980", adapters: ["Browser", "KojoCache"],
      modes: MODES, pairedCases: rows.length, agreement: rows.filter(row => row.adaptersAgree).length,
      matched: rows.length - problems.length, wallClock: "2026-12-28 08:00 local",
      ...(story ? {
        sameSeedAllProseMatched: rows.filter(row => row.adaptersAgree && !row.changedRows.length).length,
        nativeDrawMatched: rows.filter(row => row.adaptersAgree && row.controlled && !row.controlled.problems.length).length,
      } : {}),
      text: story ? "EVENT1 ordered normalized prose. lost1 checks prefix, menu and state. A separate native-draw replay checks the random suffix."
        : "Ordered normalized prose and menu compared separately. EVENT31 divider and header excluded.",
      excluded: ["dispatcher return vs function return", "GETTIME 1402", "RNG stream parity"],
    },
    problems, rows,
  };
}
