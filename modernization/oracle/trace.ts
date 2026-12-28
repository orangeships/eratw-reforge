/**
 * A-track (录像式 oracle) — trace parser + state bridges.
 *
 * `dump-state.erb` takes a single snapshot; `trace-state.erb` RECORDS a whole
 * play session. The trace file (`text9902.sav`) is one single line:
 *
 *   TRACE_START
 *   CMD|<seq>|<com>|<tgt>           ← seq 0 = baseline (com=-1, tgt=0 占位)
 *   <full dump 0>                   (META/TIME/DAY/MONEY/C|…/NS|id|value)
 *   CMD|1|<com>|<tgt>               ← 命令 1 后态
 *   <full dump 1>
 *   …
 *   TRACE_END
 *
 * Each "step" = one `CMD|` header + the dump tokens that follow it (until the
 * next `CMD|` or `TRACE_END`). `parseTrace` splits the line into steps and
 * reuses `parseDump` to turn each segment into a `GoldenState`.
 *
 * The state bridges (`goldenToGameState` / `gameStateToGolden`) let the replay
 * loop (replay.ts) seed a modern `GameState` from the golden baseline and
 * (in tests) round-trip a TS `GameState` through the golden format.
 *
 * Known v1 limitations (README):
 *   - top-level `FLAG` is NOT in the dump → `flagStore` is empty in the replay
 *     state. Commands gated on FLAG (e.g. time-stop 70) replay with FLAG=0.
 *   - `homeLocation` / room strings are NOT in the dump → master.location is
 *     "" in the replay state. 402 (sleep) may diverge on its home gate.
 *   - `time` is NOT diffed by `diffGoldenState` — it's context for replay.
 *   - The replay state is a snapshot seed; the modern runtime's WorldScheduler
 *     (`reprojectSchedules`) will run `applyNaturalDrift` per command. The
 *     B-track drift (`base-natural-drift.ts`) targets parity with eraTW's
 *     `@BASE自然変動`, but cross-checks are the oracle's job, not an assumption.
 *
 * Pure module: no IO, no upstream imports. See README for the full workflow.
 */

import {
  type GoldenChara,
  type GoldenState,
  DIFFABLE_NAMESPACES,
} from "./golden-state.js";
import { parseDump } from "./load-golden.js";
import {
  emptyCharaSlotState,
  type GameState,
  type CharaSlot,
  type CharaSlotState,
} from "../runtime/state/game-state.js";
import { CFLAG_ID } from "../runtime/state/settlement.js";
import { roomIdToLocation } from "./room-id-to-location.js";

/** CFLAG:現在位置 (room id) — the dump's only record of where the player is. */
const CFLAG_300 = CFLAG_ID.現在位置;
const CFLAG_KOJO_VARIANT = CFLAG_ID.口上セレクタ;

// ---------------------------------------------------------------------------
// 1. Trace parsing
// ---------------------------------------------------------------------------

/** One step in a recorded play session: which command was issued and the
 *  golden state AFTER its settlement. The baseline (seq 0, com=-1) holds the
 *  state at recording-start — useful as the replay seed. */
export interface TraceStep {
  seq: number;
  /** `com=-1` for the baseline; real command number (300, 301, …) for steps. */
  commandNo: number;
  /** Focused target at execution time (eraTW TARGET). 0 = master. */
  target: number;
  state: GoldenState;
  /** On-screen text lines this command produced (from `SCREEN|` token, the
   *  GETDISPLAYLINE capture). Empty when the trace has no screen capture (older
   *  traces) or the step printed nothing. The WHOLE display buffer is captured
   *  per step; `newScreen` holds only this step's NEW lines (de-duped vs prev). */
  screen?: string[];
  /** This step's new screen lines = `screen` minus the previous step's `screen`
   *  (the display buffer accumulates until a CLEARLINE). Populated by parseTrace. */
  newScreen?: string[];
}

const CMD_HEAD = "CMD|";
const SCREEN_HEAD = "SCREEN|";
const MARKER_START = "TRACE_START";
const MARKER_END = "TRACE_END";

/** Reconstruct a readable screen line from the ERB-sanitized token.
 *
 *  EMv18 画蛇添足版 quirk (verified on first real capture, txt9910.txt):
 *  `GETDISPLAYLINE` returns EVERY glyph separated by an ASCII '|', escaped to
 *  <P> by the ERB side. They are SEPARATORS, not content — eraTW uses full-
 *  width ｜ for real vertical bars, so ASCII | is always a separator. Drop them
 *  to reconstruct the line. <H> is a real '#' (HTML color like #7070C0).
 *
 *  ORDER MATTERS: the '#'→<H> escape also ends up glyph-separated (< <P> H <P> >),
 *  so we must remove <P> FIRST (rejoining <,H,> into <H>), THEN turn <H>→'#'. */
function unsanitizeScreen(s: string): string {
  return s.replace(/<P>/g, "").replace(/<H>/g, "#");
}

/**
 * Parse a `text9902.sav` trace string into an ordered `TraceStep[]`.
 * Unknown tokens between `CMD|` blocks are tolerated (forward-compatible).
 * Malformed numeric fields throw (same policy as `parseDump`).
 */
export function parseTrace(text: string): TraceStep[] {
  const tokens = text.split("#").map((t) => t.trim()).filter((t) => t.length > 0);
  const steps: TraceStep[] = [];
  let i = 0;

  // skip leading markers
  while (i < tokens.length && (tokens[i] === MARKER_START || tokens[i] === MARKER_END)) i++;

  while (i < tokens.length) {
    const tok = tokens[i]!;
    if (tok === MARKER_END) break;
    if (!tok.startsWith(CMD_HEAD)) {
      // stray token before the first CMD — skip (forward compat)
      i++;
      continue;
    }
    const [, seqStr, comStr, tgtStr] = tok.split("|");
    const seq = Number(seqStr);
    const commandNo = Number(comStr);
    const target = Number(tgtStr ?? "0");
    if (!Number.isFinite(seq) || !Number.isFinite(commandNo) || !Number.isFinite(target)) {
      throw new Error(`trace: malformed CMD header "${tok}"`);
    }
    i++;

    // collect dump tokens until next CMD or TRACE_END; pull out the SCREEN token.
    const dumpTokens: string[] = [];
    let screen: string[] | undefined;
    while (
      i < tokens.length &&
      tokens[i] !== MARKER_END &&
      !tokens[i]!.startsWith(CMD_HEAD)
    ) {
      const tk = tokens[i]!;
      if (tk.startsWith(SCREEN_HEAD)) {
        // "SCREEN|<line0><NL><line1>…" — split on the <NL> placeholder, restore
        // the sanitized '#'/'|', drop trailing blank lines.
        const body = tk.slice(SCREEN_HEAD.length);
        screen = body.split("<NL>").map(unsanitizeScreen);
        while (screen.length && screen[screen.length - 1]!.trim() === "") screen.pop();
      } else {
        dumpTokens.push(tk);
      }
      i++;
    }
    const state = parseDump(dumpTokens.join("#"));
    steps.push({ seq, commandNo, target, state, screen });
  }

  // newScreen = each step's screen minus the previous step's (the display buffer
  // accumulates across commands until a CLEARLINE, so consecutive captures
  // overlap). A simple suffix diff: the new lines are the tail not in the prev
  // capture. We use longest-common-prefix removal — robust when old lines stay
  // and new lines append; falls back to full screen if buffers were cleared.
  for (let s = 0; s < steps.length; s++) {
    const cur = steps[s]!.screen;
    if (!cur) continue;
    const prev = s > 0 ? (steps[s - 1]!.screen ?? []) : [];
    // common prefix length
    let k = 0;
    while (k < prev.length && k < cur.length && prev[k] === cur[k]) k++;
    steps[s]!.newScreen = cur.slice(k);
  }
  return steps;
}

// ---------------------------------------------------------------------------
// 2. State bridges
// ---------------------------------------------------------------------------

/** Fill a `CharaSlotState` from a sparse `GoldenChara`. Empty namespaces are
 *  left as the `emptyCharaSlotState` defaults; filled ones overwrite. */
function charaFromGolden(gc: GoldenChara): CharaSlotState {
  const state = emptyCharaSlotState();
  for (const ns of DIFFABLE_NAMESPACES) {
    const vals = gc[ns];
    if (vals) state[ns] = { ...vals };
  }
  return state;
}

/**
 * Build a minimal modern `GameState` from a `GoldenState` — the replay seed.
 * `flagStore` and `homeLocation` are intentionally left unset (see v1 limits
 * in the file header). Master location / NPC locations are "".
 *
 * ⚠ KNOWN REPLAY LIMITATION (2026-06-23, the 431 泡澡 false-positive):
 * `diffGoldenState` doesn't diff `location` directly, BUT location="" still
 * INDIRECTLY corrupts replay for any command whose execCheck is location-gated
 * (bathCheck / room kitchen-dining / place gates). With location="" those
 * gates fail → the command BLOCKS → every state write it should have made is
 * absent → the diff blames the handler when the real cause is the empty seed
 * location. The dump DOES carry `CFLAG[300]現在位置` (a numeric room id), so the
 * fix is to map that id → the location string here (via shrine-rooms / village
 * scene tables). Until then: a location-gated command (431/432/447/泡澡/地点系)
 * that shows "no recovery / blocked" in replay is suspect — verify by running
 * the handler with the correct location before filing it as a handler bug.
 */
export function goldenToGameState(g: GoldenState): GameState {
  const dayIdx = g.time.DAY ?? 0;
  const timeOfDay = g.time.TIME ?? 0;
  const tickValue = dayIdx * 1440 + timeOfDay;
  // Seed location from CFLAG:現在位置 (id 300) — translate the numeric room id
  // back to a modern location string so location-gated commands (bathCheck /
  // kitchen-dining / place gates) replay correctly instead of blocking on "".
  // Unmapped ids (温泉, 外出地点, …) fall back to "" (no regression). See
  // room-id-to-location.ts for the 431 泡澡 false-positive that motivated this.
  const locFromState = (st: CharaSlotState): string =>
    roomIdToLocation(st.CFLAG[CFLAG_300] ?? 0) ?? "";
  const masterState = charaFromGolden(g.master);
  const master: CharaSlot = {
    charaNum: 0,
    location: locFromState(masterState),
    state: masterState,
  };
  const charas: Record<number, CharaSlot> = {};
  const selectedKojoVariants: Record<number, string> = {};
  for (const [idStr, gc] of Object.entries(g.charas)) {
    const charaNum = Number(idStr);
    const st = charaFromGolden(gc);
    charas[charaNum] = {
      charaNum,
      location: locFromState(st),
      state: st,
    };
    const variant = st.CFLAG[CFLAG_KOJO_VARIANT] ?? 0;
    if (variant !== 0) selectedKojoVariants[charaNum] = String(variant);
  }
  return {
    time: {
      tickValue,
      dayIndex: dayIdx,
      hourOfDay: Math.floor(timeOfDay / 60),
    },
    master,
    charas,
    flagStore: {},
    money: g.money ?? 0,
    eventLog: [],
    selectedKojoVariants,
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

/**
 * Inverse of `goldenToGameState` — snapshot a modern `GameState` into a
 * `GoldenState`. Used by tests to round-trip a TS-side state through the
 * golden format and assert replay fidelity. Only the diffable namespaces +
 * money + (TIME/DAY) are captured; transient fields (`eventLog`, `yogore`,
 * `items`, `flagStore`, `location`) are out of scope — see v1 limits.
 */
export function gameStateToGolden(state: GameState): GoldenState {
  const dayIdx = state.time.dayIndex;
  const timeOfDay = ((state.time.tickValue % 1440) + 1440) % 1440;
  const charaToGolden = (slot: CharaSlot): GoldenChara => {
    const out: GoldenChara = {};
    for (const ns of DIFFABLE_NAMESPACES) {
      const vals = slot.state[ns];
      const entries = Object.entries(vals).filter(([, v]) => v !== 0);
      if (entries.length > 0) {
        (out as Record<string, Record<number, number>>)[ns] = {};
        for (const [k, v] of entries) out[ns]![Number(k)] = v;
      }
    }
    return out;
  };
  const charaToGoldenWithVariant = (charaNum: number, slot: CharaSlot): GoldenChara => {
    const out = charaToGolden(slot);
    const selected = state.selectedKojoVariants?.[charaNum];
    if (selected === undefined) return out;
    const variant = Number(selected);
    if (!Number.isInteger(variant) || variant === 0) return out;
    out.CFLAG = { ...(out.CFLAG ?? {}), [CFLAG_KOJO_VARIANT]: variant };
    return out;
  };
  return {
    meta: {},
    time: { TIME: timeOfDay, DAY: dayIdx },
    money: state.money,
    master: charaToGolden(state.master),
    charas: Object.fromEntries(
      Object.entries(state.charas).map(([id, slot]) => [Number(id), charaToGoldenWithVariant(Number(id), slot)]),
    ),
  };
}
