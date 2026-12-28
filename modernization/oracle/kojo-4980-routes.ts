import type { BrowserKojoVariant } from "../../web/app/game/kojo-router.js";
import { createRng } from "../runtime/command/rng.js";
import { iraiKojoSelectorKeys } from "../runtime/kojo/irai-kojo.js";
import { withKojoClock } from "../runtime/kojo/kojo-clock.js";
import { withKojoCallTrace } from "../runtime/kojo/static/call-frame.js";
import type {
  DiaryHappenResolution, DialogueRouter, FuncLocation, InteractiveKojoResolution,
  KojoNode, KojoResolution, PalamKojoKind, VariantIndex,
} from "../runtime/kojo/types.js";
import { COMMISSION_DEFS, makeIraiId } from "../runtime/state/commission.js";
import { emptyCharaSlotState, type GameState } from "../runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID } from "../runtime/state/settlement-ids.js";
import { createTurnContext, setTflag, TFLAG_ID } from "../runtime/state/tflag.js";
import { mockEmptyWorldSnapshot } from "../schemas/mock.js";

export interface AuditRoute {
  key: string;
  loc: FuncLocation;
  node?: KojoNode;
  irai?: { selector: string; role: string; scene: string };
  fallbackCommand?: number;
}

/** Enumerate the source index, not just trees which survived compilation.
 * Guest-only speakers have minigame and commission roots in the player. */
export function* indexRoutes(
  v: VariantIndex, built: BrowserKojoVariant | undefined, guest: boolean, commands: readonly number[] = [],
): Generator<AuditRoute> {
  for (const [game, loc] of Object.entries(v.minigames ?? {})) {
    yield { key: "MINIGAME:" + game, loc, node: built?.byMinigame?.[game] };
  }
  for (const [selector, roles] of Object.entries(v.irai ?? {})) {
    for (const [role, scenes] of Object.entries(roles)) for (const [scene, loc] of Object.entries(scenes)) {
      if (guest && selector !== "id:16" && selector !== "name:倾听烦恼！") continue;
      yield {
        key: ["IRAI", selector, role, scene].join(":"), loc, irai: { selector, role, scene },
        node: built?.byIrai?.[selector]?.[role]?.[scene],
      };
    }
  }
  if (guest) return;
  for (const [key, loc] of Object.entries(v.commands)) {
    const [kind, id] = key.split(":");
    yield { key, loc, node: kind.endsWith("SCOM") ? built?.byScom?.[id] : built?.byCommand?.[id] };
  }
  for (const [source, target] of [
    ["events", "byEventArm"], ["dailyEvents", "byDailyEvent"], ["spEvents", "bySpEvent"],
  ] as const) for (const [key, loc] of Object.entries(v[source] ?? {})) {
    yield { key, loc, node: built?.[target]?.[key.split(":")[1]] };
  }
  for (const [kind, source, target] of [
    ["COUNTER", "counters", "byCounter"], ["PALAM", "palams", "byPalam"],
    ["SUCCESS", "successes", "bySuccess"], ["DIARY", "diaryText", "byDiaryText"],
    ["HAPPEN", "diaryHappens", "byDiaryHappens"],
  ] as const) for (const [id, loc] of Object.entries(v[source] ?? {})) {
    yield { key: kind + ":" + id, loc, node: built?.[target]?.[id] };
  }
  for (const [key, source, target] of [
    ["ENCOUNTER", "encounter", "byEncounter"], ["UPDATE", "update", "byUpdate"],
    ["ROOM", "roomDescription", "byRoomDescription"], ["MARK", "mark", "byMark"],
    ["DAY_COND", "dayEventCondition", "byDayEventCondition"], ["IRAI_BLOCK", "iraiBlocked", "byIraiBlocked"],
    ["EXIST", "diaryExist", "byDiaryExist"], ["BEFORE", "diaryBeforeCheck", "byDiaryBeforeCheck"],
    ["AFTER", "diaryAfterCheck", "byDiaryAfterCheck"],
  ] as const) {
    const loc = v[source];
    if (loc) yield { key, loc, node: built?.[target] };
  }
  // KOJO_MESSAGE.ERB:257 calls _00 after a missing body. Use a real
  // catalog command absent from this variant. Both adapters see the same
  // command, even if only one contains the fallback tree.
  if (v.catchAll) {
    const fallbackCommand = commands.find(id => !v.commands["COM:" + id] && !v.commands["CUSTOM_COM:" + id]);
    yield { key: "CATCH_ALL", loc: v.catchAll, fallbackCommand, node: built?.byCatchAll };
  }
}

type Resolution = KojoResolution | InteractiveKojoResolution | DiaryHappenResolution;
function dispatch(router: DialogueRouter, route: AuditRoute, id: number, state: GameState, rng: ReturnType<typeof createRng>): Resolution | undefined {
  const [kind, arg, detail] = route.key.split(":");
  const n = Number(arg);
  switch (kind) {
    case "CATCH_ALL": return route.fallbackCommand === undefined ? undefined
      : router.collectInteractive?.(id, route.fallbackCommand, state, rng, []);
    case "SCOM": case "CUSTOM_SCOM": case "COM": case "CUSTOM_COM":
      return router.collectInteractive?.(id, n, state, rng, []);
    case "EVENT": return router.resolveEventKojoInteractive?.(id, n, state, rng, [0, 0], []);
    case "SP_EVENT": return router.resolveSpEventKojoInteractive?.(id, n, state, rng, [1, 0], []);
    case "DAILY": return router.resolveDailyKojoInteractive?.(id, n, state, rng, [0, 0], []);
    case "COUNTER": return router.resolveCounterKojoInteractive?.(id, n, state, rng, []);
    case "PALAM": return router.resolvePalamKojoInteractive?.(id, arg as PalamKojoKind, detail || undefined, state, rng, [0, 0], []);
    case "SUCCESS": return router.resolveSuccessKojoDetailed?.(id, n, state, rng);
    case "DIARY": return router.resolveDiaryKojoInteractive?.(id, n || 1, state, rng, [n || 1, 1], [], "指令");
    case "HAPPEN": return router.resolveDiaryHappen?.(id, n, state, rng);
    case "ENCOUNTER": return router.resolveEncounterKojoInteractive?.(id, state, rng, []);
    case "UPDATE": return router.resolveUpdateKojoInteractive?.(id, state, rng, []);
    case "ROOM": return router.resolveRoomDescriptionKojoDetailed?.(id, state, rng);
    case "MARK": return router.resolveMarkKojoInteractive?.(id, 1, state, rng, []);
    case "DAY_COND": return router.resolveDayEventCondition?.(id, "night", 1, state, rng);
    case "IRAI_BLOCK": return router.resolveIraiBlocked?.(id, 1, state, rng);
    case "EXIST": return router.resolveDiaryHook?.(id, "exist", state, rng);
    case "BEFORE": return router.resolveDiaryHook?.(id, "before-check", state, rng);
    case "AFTER": return router.resolveDiaryHook?.(id, "after-check", state, rng);
    case "MINIGAME":
      if (arg === "DANMAKU") return router.resolveDanmakuKojoDetailed?.(id, "戦闘後", state, rng, 0, 0);
      if (arg === "SUIKA") return router.resolveMinigameKojoDetailed?.(id, arg, "衝突", state, rng);
      if (arg === "MUSHI_BATTLE") return router.resolveMinigameKojoDetailed?.(id, arg, "試合前", state, rng, 0, "");
      return;
    case "IRAI": {
      const { selector, role, scene } = route.irai!;
      const localIds = selector.startsWith("id:") ? [Number(selector.slice(3))]
        : COMMISSION_DEFS.filter(def => def.clientId === undefined || def.clientId === id).map(def => def.localId);
      const job = localIds.map(local => makeIraiId(id, local)).find(job => iraiKojoSelectorKeys(job).includes(selector));
      // The wildcard selects an authored body. Handlers pass the actual
      // speaker role. This fixture uses the speaker as commission client.
      const actualRole = role !== "*" ? role : scene === "依頼報告不要" ? "NO_REPORT" : "CLIENT";
      return job === undefined ? undefined : router.resolveIraiKojoDetailed?.(id, actualRole, scene, job, state, rng);
    }
  }
}

function probeState(id: number, variant: string, key: string, callName: string) {
  const master = emptyCharaSlotState(), target = emptyCharaSlotState();
  for (const slot of [master, target]) {
    slot.BASE[BASE_ID.体力] = slot.MAXBASE[BASE_ID.体力] = 1500;
    slot.BASE[BASE_ID.気力] = slot.MAXBASE[BASE_ID.気力] = 1500;
    slot.CFLAG[CFLAG_ID.初期位置] = 1;
  }
  target.CFLAG[CFLAG_ID.认识] = key === "ENCOUNTER" ? 0 : 1;
  target.CFLAG[CFLAG_ID.口上セレクタ] = Number(variant);
  const [kind, arg] = key.split(":");
  const command = kind.endsWith("COM") || kind === "SUCCESS" ? Number(arg) : 0;
  const state = withKojoClock({
    time: { dayIndex: 10, tickValue: 14880, hourOfDay: 8, season: 1, date: 11 },
    master: { charaNum: 0, callName: "主人公", location: "神社:境内", state: master },
    charas: { [id]: { charaNum: id, callName, location: "神社:境内", state: target } },
    flagStore: {}, tflagStore: {}, turnContext: createTurnContext(command), money: 0, eventLog: [],
    selectedKojoVariants: { [id]: variant }, readOnlyMetadata: mockEmptyWorldSnapshot(),
  }, new Date(2026, 11, 28, 8).getTime());
  if (kind.endsWith("SCOM")) setTflag(state, TFLAG_ID.派生コマンド, command || 1);
  return state;
}

export function probeRoute(router: DialogueRouter, route: AuditRoute, id: number, variant: string, name: string) {
  const rng = createRng(3);
  const entered: Array<{ name: string; line: number; depth: number }> = [];
  try {
    const key = route.fallbackCommand === undefined ? route.key : "COM:" + route.fallbackCommand;
    const output = withKojoCallTrace((name, line, depth) => entered.push({ name, line, depth }),
      () => dispatch(router, route, id, probeState(id, variant, key, name), rng));
    if (!output) return { outcome: "no-invocation", output: null, entered };
    const outcome = output.status === "unsupported" || output.status === "partial" ? output.status
      : "pending" in output && output.pending ? "pending"
      : output.status !== "resolved" ? (output.status ?? "unspecified")
      : "lines" in output && output.lines.length ? "text"
      : output.effects?.length ? "effects-only"
      : "returnValue" in output || "resultSlots" in output || "fired" in output || ("advice" in output && output.advice)
        ? "function" : "resolved-empty";
    return { outcome, output, nextRng: rng.next(), entered };
  } catch (error) {
    return { outcome: "error", output: null, error: String(error).slice(0, 240), entered };
  }
}
