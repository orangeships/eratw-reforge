import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Rng } from "../runtime/command/rng.js";
import { withKojoClock } from "../runtime/kojo/kojo-clock.js";
import type { DialogueRouter } from "../runtime/kojo/types.js";
import type { GameState } from "../runtime/state/game-state.js";
import { compareYuukaCase, createOracleState, FIXED_WALL_CLOCK, loadYuukaRouters, MODES, runOracleDispatch } from "./kojo-4980-replay.js";
import { digest, YUUKA_COMMAND_CASES, type YuukaGolden } from "./kojo-4980-plan.js";
import type { CommandTrace } from "./kojo-4980-story-trace.js";

function drawSource(row: CommandTrace["cases"][number]) {
  const unexpected = (): never => { throw new Error("Unexpected random operation in " + row.id); };
  let used = 0;
  const rng: Rng = {
    next: unexpected, pick: unexpected,
    int: max => {
      const draw = row.draws[used++];
      if (!draw || draw.max !== max || !Number.isInteger(draw.value) || draw.value < 0 || draw.value >= max) return unexpected();
      return draw.value;
    },
  };
  return { rng, used: () => used };
}

export function replayCommandCases(router: DialogueRouter, golden: YuukaGolden, mode: typeof MODES[number], trace: CommandTrace) {
  if (trace.unmodifiedSnapshot !== digest(JSON.stringify(golden)) || golden.cases.length !== YUUKA_COMMAND_CASES.length ||
      trace.cases.length !== YUUKA_COMMAND_CASES.length) throw new Error("Stale or incomplete command trace");
  const fields = golden.inputs.watch;
  const watched = (state: GameState) => fields.map((id, i) =>
    state.charas[68].state[golden.inputs.namespaces?.[i] === "TCVAR" ? "TCVAR" : "CFLAG"][id] ?? 0);
  return YUUKA_COMMAND_CASES.map((input, i) => {
    const expected = golden.cases[i], captured = trace.cases[i];
    if (input.id !== expected.id || expected.id !== captured.id || expected.choice !== (input.input?.value ?? null)) {
      throw new Error("Unexpected command fixture order or choice");
    }
    const run = (controlled: boolean) => {
      const state = withKojoClock(createOracleState(input, mode, "幽香"), FIXED_WALL_CLOCK);
      const preview = drawSource(captured), completion = drawSource(captured);
      const { first, final, next, entered } = runOracleDispatch(router, input, state,
        controlled ? completion.rng : undefined, controlled ? preview.rng : undefined);
      const observed = compareYuukaCase(expected, mode, first, final, watched(state), watched(next), fields);
      if (controlled && (preview.used() !== captured.draws.length ||
          completion.used() !== (input.input ? captured.draws.length : 0))) observed.problems.push("draw count");
      return { ...observed, entered };
    };
    return { id: input.id, seed: input.rngSeed, natural: run(false), controlled: run(true) };
  });
}

export async function runCommandDifferential(golden: YuukaGolden, repoRoot: string) {
  const { browser, cache } = await loadYuukaRouters(repoRoot);
  const trace: CommandTrace = JSON.parse(readFileSync(resolve(repoRoot, "modernization/oracle/kojo-4980-commands-draw.json"), "utf8"));
  const rows = MODES.flatMap(mode => {
    const browserRows = replayCommandCases(browser, golden, mode, trace);
    const cacheRows = replayCommandCases(cache, golden, mode, trace);
    return browserRows.map((result, index) => ({
      mode, ...result, adaptersAgree: isDeepStrictEqual(cacheRows[index], result),
      ...(!isDeepStrictEqual(cacheRows[index], result) ? { cache: cacheRows[index] } : {}),
    }));
  });
  const problems = rows.filter(r => r.controlled.problems.length || !r.adaptersAgree)
    .map(r => [r.mode, r.id, r.adaptersAgree ? r.controlled.problems : ["adapters", ...r.controlled.problems]]);
  return {
    summary: {
      origin: "isolated Emuera 4.980", adapters: ["Browser", "KojoCache"], modes: MODES, pairedCases: rows.length,
      agreement: rows.filter(row => row.adaptersAgree).length,
      sameSeedMatched: rows.filter(row => row.adaptersAgree && !row.natural.problems.length).length,
      nativeDrawMatched: rows.length - problems.length,
      text: "Same-seed input samples reported independently. Controlled replay checks exact normalized text, menu and state using recorded original draws.",
    },
    problems, rows,
  };
}
