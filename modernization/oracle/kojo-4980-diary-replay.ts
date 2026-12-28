import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createBrowserKojoRouter, type BrowserKojoChara } from "../../web/app/game/kojo-router.js";
import { withKojoClock } from "../runtime/kojo/kojo-clock.js";
import { createKojoRuntime } from "../runtime/kojo/node-index.js";
import type { DialogueRouter } from "../runtime/kojo/types.js";
import { readDiaryFlag, readMaxDiaryPage, readPageSet } from "../runtime/state/diary.js";
import type { GameState } from "../runtime/state/game-state.js";
import { DIARY_BATCHES, type DiaryGolden } from "./kojo-4980-diary-plan.js";
import { digest, lineDigests } from "./kojo-4980-plan.js";
import { createOracleState, FIXED_WALL_CLOCK, MODES, runOracleDispatch } from "./kojo-4980-replay.js";
import type { KojoOracleCase } from "./kojo-batch-protocol.js";
import { browserEntries } from "./kojo-browser-entries.js";

function watched(state: GameState, input: KojoOracleCase) {
  const id = input.targetCharaNum;
  return input.watch.map(ref => {
    switch (ref.namespace) {
      case "DIARY": return readDiaryFlag(state, id, ref.id);
      case "MAX_DIARY_PAGE": return readMaxDiaryPage(state, id);
      case "PAGESET": return readPageSet(state, id)[ref.id] ?? 0;
      case "TCVAR": case "TALENT": return state.charas[id].state[ref.namespace][ref.id] ?? 0;
      default: throw new Error("Unexpected diary watch " + ref.namespace);
    }
  });
}

export function replayDiaryCases(router: DialogueRouter, golden: DiaryGolden, mode: typeof MODES[number]) {
  const inputs = DIARY_BATCHES.flat();
  if (golden.cases.length !== inputs.length) throw new Error("Incomplete diary fixtures");
  return inputs.map((input, i) => {
    const expected = golden.cases[i];
    if (expected.id !== input.id) throw new Error("Unexpected fixture order " + input.id);
    const cirno = input.targetCharaNum === 14;
    const state = withKojoClock(createOracleState(input, mode, cirno ? "琪露诺" : "小铃"), FIXED_WALL_CLOCK);
    const before = watched(state, input);
    const { final, next, entered } = runOracleDispatch(router, input, state);
    const after = watched(next, input);
    const prose = lineDigests(final.lines.map(line => line.text));
    const diagnostics = [...final.diagnostics.map(d => d.detail), ...final.unsupportedPredicates, ...final.unsupportedEffects];
    const deltas = input.watch.flatMap(({ namespace, id }, j) => {
      // Dialogue progression survives both switches. The outing's mood and
      // TCVAR writes belong to original gameplay and must remain filtered.
      const protectedStat = mode !== "offline" && (namespace === "TCVAR" || namespace === "TALENT");
      const start = expected.before[j], end = protectedStat ? start : expected.after[j];
      return before[j] === start && after[j] === end ? [] : [{ namespace, id, expected: [start, end], actual: [before[j], after[j]] }];
    });
    const problems: string[] = [];
    if (final.status !== "resolved" || diagnostics.length || ("pending" in final && final.pending)) problems.push("route");
    if (!isDeepStrictEqual(prose, expected.prose)) problems.push("prose");
    if (deltas.length) problems.push("state");
    const helper = cirno ? "M_KOJO_破空自制_DIARYSETTING_K14" : "M_KOJO_DIARYSETTING_K70";
    const entries = entered.filter(name => name.toUpperCase().replace(/^@/, "") === helper).length;
    if (entries !== (cirno ? 17 : input.args[0] === 1 ? 1 : 0)) problems.push("call");
    return {
      id: input.id, status: final.status, lines: prose.length, entries,
      diagnostics, deltas, problems, outputDigest: digest(JSON.stringify([prose, final.effects, final.hostEvents ?? [], after, entered])),
    };
  });
}

export async function runDiaryDifferential(golden: DiaryGolden, repoRoot: string) {
  const { cache } = createKojoRuntime({ masterName: "主人公" });
  const byChara: Record<number, BrowserKojoChara> = {};
  for await (const entry of browserEntries(resolve(repoRoot, "web/app/game/kojo.bundle.json"))) {
    if (entry.roster === "byChara" && (entry.speaker === 14 || entry.speaker === 70)) byChara[entry.speaker] = entry.actor;
    if (byChara[14] && byChara[70]) break;
  }
  if (!byChara[14] || !byChara[70]) throw new Error("Missing diary speaker");
  const browser = createBrowserKojoRouter({ byChara });
  const rows = MODES.flatMap(mode => {
    const browserRows = replayDiaryCases(browser, golden, mode);
    const cacheRows = replayDiaryCases(cache, golden, mode);
    return browserRows.map((result, index) => ({
      mode, ...result, adaptersAgree: isDeepStrictEqual(cacheRows[index], result),
      ...(!isDeepStrictEqual(cacheRows[index], result) ? { cache: cacheRows[index] } : {}),
    }));
  });
  const problems = rows.filter(r => r.problems.length || !r.adaptersAgree)
    .map(r => [r.mode, r.id, r.adaptersAgree ? r.problems : ["adapters", ...r.problems]]);
  return {
    summary: {
      origin: "isolated Emuera 4.980", adapters: ["Browser", "KojoCache"], modes: MODES, pairedCases: rows.length,
      agreement: rows.filter(row => row.adaptersAgree).length, matched: rows.length - problems.length,
      text: "Ordered normalized prose. Silent events must still commit diary effects.",
      state: "DIARY and PAGESET in all modes. TCVAR and TALENT offline only.",
    },
    problems, rows,
  };
}
