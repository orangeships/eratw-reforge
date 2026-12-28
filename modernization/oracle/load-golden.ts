/**
 * A-track — parse the `dump-state.erb` output into a `GoldenState`.
 *
 * The ERB dump tool writes ONE single-line string (no newlines — sidesteps
 * Emuera's SAVETEXT newline handling). Grammar:
 *
 *   records  := record ('#' record)*
 *   record   := metaRec | timeRec | moneyRec | charaRec | valueRec
 *   metaRec  := 'META' ('|' key '=' val)*
 *   timeRec  := ('TIME' | 'DAY' | <other time var>) '|' int
 *   moneyRec := 'MONEY' '|' int
 *   charaRec := 'C' '|' charaId          // 0 = master; opens a chara block
 *   valueRec := <NS> '|' id '|' value    // belongs to the current chara block
 *
 * Field separator '|', record separator '#'. Everything after a `C|<id>`
 * record (until the next `C|`) is that character's values. Unknown record
 * heads are ignored (forward-compatible). Time vars other than TIME/DAY are
 * still captured into `time` by name.
 */

import {
  isDiffableNamespace,
  type GoldenChara,
  type GoldenState,
  type DiffableNamespace,
} from "./golden-state.js";

const RECORD_SEP = "#";
const FIELD_SEP = "|";

/** Reserved record heads that are NOT per-chara value namespaces. */
const TIME_KEYS = new Set(["TIME", "DAY", "TIMES", "MONTH", "DATE", "WEEK"]);

function emptyGolden(): GoldenState {
  return { meta: {}, time: {}, money: null, master: {}, charas: {} };
}

function setValue(chara: GoldenChara, ns: DiffableNamespace, id: number, value: number): void {
  const bucket = (chara[ns] ??= {});
  bucket[id] = value;
}

/**
 * Parse a dump string produced by `dump-state.erb` into a `GoldenState`.
 * Tolerant: blank records and unknown heads are skipped; malformed numeric
 * fields throw so a corrupt dump fails loudly rather than silently mis-diffing.
 */
export function parseDump(text: string): GoldenState {
  const golden = emptyGolden();
  // `current` points at the chara block we're filling; defaults to master so a
  // dump that forgets the leading `C|0` still lands master values somewhere.
  let current: GoldenChara = golden.master;

  for (const raw of text.split(RECORD_SEP)) {
    const record = raw.trim();
    if (record.length === 0) continue;
    const fields = record.split(FIELD_SEP);
    const head = fields[0]!;

    if (head === "META") {
      for (const kv of fields.slice(1)) {
        const eq = kv.indexOf("=");
        if (eq < 0) continue;
        const key = kv.slice(0, eq);
        const val = kv.slice(eq + 1);
        if (key === "label") golden.meta.label = val;
        else if (key === "eraVer") golden.meta.eraVer = val;
        else if (key === "afterCommand" && val !== "") golden.meta.afterCommand = Number(val);
      }
      continue;
    }

    if (head === "MONEY") {
      golden.money = num(fields[1], record);
      continue;
    }

    if (TIME_KEYS.has(head)) {
      golden.time[head] = num(fields[1], record);
      continue;
    }

    if (head === "C") {
      const id = num(fields[1], record);
      current = id === 0 ? golden.master : (golden.charas[id] ??= {});
      continue;
    }

    if (isDiffableNamespace(head)) {
      const id = num(fields[1], record);
      const value = num(fields[2], record);
      setValue(current, head, id, value);
      continue;
    }
    // Unknown head (e.g. a namespace we don't model like SOURCE): ignore.
  }

  return golden;
}

function num(field: string | undefined, record: string): number {
  if (field === undefined) throw new Error(`dump: missing numeric field in record "${record}"`);
  const n = Number(field);
  if (!Number.isFinite(n)) throw new Error(`dump: non-numeric field "${field}" in record "${record}"`);
  return n;
}
