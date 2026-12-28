/**
 * A-track — golden-trace differential oracle: the `GoldenState` schema + diff.
 *
 * A `GoldenState` is a snapshot of the REAL eraTW game state, captured from a
 * running Emuera by the `dump-state.erb` tool (see README.md). The modern TS
 * runtime builds its own `GameState` for the same character set / command, and
 * `diffGoldenState` compares them field-by-field. Every mismatch is a located,
 * automatic divergence — replacing hand-reading the ERB + prose bug reports.
 *
 * Direction of the diff: the golden snapshot lists only the values eraTW
 * actually holds (the dump emits non-zero entries). So the oracle catches
 * "we are missing / wrong on a value eraTW has". It does NOT catch "we hold a
 * spurious value eraTW zeroed" (that value simply isn't in the golden set) —
 * a known one-directional limitation, noted in README.
 *
 * Pure module: no IO, no upstream imports. Parsing the dump text lives in
 * `load-golden.ts`; this file is just the shape + comparison.
 */

import type { GameState, CharaSlot, CharaSlotState } from "../runtime/state/game-state.js";

/** The per-character numeric namespaces the oracle can compare. These are the
 *  keys of `CharaSlotState` that hold a persistent `Record<id, number>`.
 *  CUP/CDOWN are settlement-transient (always 0 at rest) and excluded.
 *  eraTW's `SOURCE` namespace is likewise transient and not modeled here. */
export const DIFFABLE_NAMESPACES = [
  "BASE",
  "MAXBASE",
  "ABL",
  "TALENT",
  "EXP",
  "CFLAG",
  "TCVAR",
  "PALAM",
  "MARK",
  "EX",
  "EQUIP",
] as const;

export type DiffableNamespace = (typeof DIFFABLE_NAMESPACES)[number];

/** One character's golden values: namespace → (id → value). Sparse — only the
 *  entries the dump emitted (non-zero in eraTW). */
export type GoldenChara = Partial<Record<DiffableNamespace, Record<number, number>>>;

export interface GoldenState {
  meta: {
    /** Free-form label for the trace (e.g. the save name or scenario). */
    label?: string;
    /** eraTW / Emuera version string captured at dump time. */
    eraVer?: string;
    /** The COMF command number applied just before this dump, if this is the
     *  "after" half of a differential pair. Undefined for a plain snapshot. */
    afterCommand?: number;
  };
  /** Raw eraTW time variables (e.g. `{ TIME: 1200, DAY: 5 }`). Stored for
   *  reference; NOT diffed by default — the modern clock uses a single
   *  monotonic `tickValue`, so a faithful mapping is the harness's concern. */
  time: Record<string, number>;
  /** eraTW `MONEY:0`. `null` when the dump didn't include it. */
  money: number | null;
  /** The player (eraTW charaNum 0 / MASTER). */
  master: GoldenChara;
  /** NPCs by charaNum (master excluded). */
  charas: Record<number, GoldenChara>;
}

/** A single field mismatch. `actual` is `null` when the whole character is
 *  absent from the modern `GameState` (so the field can't be read at all). */
export interface Divergence {
  path: string;
  expected: number;
  actual: number | null;
}

function diffChara(
  pathPrefix: string,
  golden: GoldenChara,
  slot: CharaSlot | undefined,
  out: Divergence[],
): void {
  if (!slot) {
    // Character present in the golden trace but not loaded on our side.
    let fieldCount = 0;
    for (const ns of DIFFABLE_NAMESPACES) fieldCount += Object.keys(golden[ns] ?? {}).length;
    out.push({ path: `${pathPrefix} (missing chara)`, expected: fieldCount, actual: null });
    return;
  }
  const state = slot.state as unknown as Record<DiffableNamespace, Record<number, number>>;
  for (const ns of DIFFABLE_NAMESPACES) {
    const goldenNs = golden[ns];
    if (!goldenNs) continue;
    const ourNs: Record<number, number> = state[ns] ?? {};
    for (const [idStr, expected] of Object.entries(goldenNs)) {
      const id = Number(idStr);
      const actual = ourNs[id] ?? 0;
      if (actual !== expected) {
        out.push({ path: `${pathPrefix}.${ns}[${id}]`, expected, actual });
      }
    }
  }
}

/**
 * Compare a captured eraTW `GoldenState` against the modern `GameState`.
 * Returns every field that diverges (empty array = perfect match on the
 * golden-listed fields). Compares MONEY + every diffable namespace for the
 * master and each golden character; `time` is intentionally not diffed.
 */
export function diffGoldenState(golden: GoldenState, game: GameState): Divergence[] {
  const out: Divergence[] = [];

  if (golden.money !== null && golden.money !== game.money) {
    out.push({ path: "money", expected: golden.money, actual: game.money });
  }

  diffChara("master", golden.master, game.master, out);

  for (const [idStr, goldenChara] of Object.entries(golden.charas)) {
    const id = Number(idStr);
    diffChara(`charas[${id}]`, goldenChara, game.charas[id], out);
  }

  return out;
}

/** Convenience: format divergences as a human-readable report (for test
 *  failure messages / CLI output). */
export function formatDivergences(divs: readonly Divergence[]): string {
  if (divs.length === 0) return "no divergences — modern state matches eraTW golden trace ✓";
  const lines = divs.map(
    (d) => `  ${d.path}: eraTW=${d.expected} ours=${d.actual === null ? "(absent)" : d.actual}`,
  );
  return `${divs.length} divergence(s):\n${lines.join("\n")}`;
}

// Re-export the namespace-key check used by the parser to validate dump tokens.
const NS_SET: ReadonlySet<string> = new Set(DIFFABLE_NAMESPACES);
export function isDiffableNamespace(token: string): token is DiffableNamespace {
  return NS_SET.has(token);
}

// (CharaSlotState referenced for its type only — keeps the namespace mapping honest.)
export type { CharaSlotState };
