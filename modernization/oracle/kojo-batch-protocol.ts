export const KOJO_BATCH_PROTOCOL_VERSION = 1;

export const KOJO_BATCH_RESULT_FILE_NO = 9988;
export const KOJO_BATCH_PROGRESS_FILE_NO = 9987;

export type KojoOracleScope = "MASTER" | "TARGET" | "GLOBAL";

export type KojoOracleCharacterNamespace =
  | "BASE"
  | "MAXBASE"
  | "ABL"
  | "TALENT"
  | "EXP"
  | "CFLAG"
  | "TCVAR"
  | "PALAM"
  | "MARK"
  | "EX"
  | "EQUIP"
  | "DIARY"
  | "MAX_DIARY_PAGE"
  | "PAGESET"
  | "TEQUIP";

export type KojoOracleGlobalNamespace = "FLAG" | "TFLAG" | "DAY";
export type KojoOracleNamespace = KojoOracleCharacterNamespace | KojoOracleGlobalNamespace;

export interface KojoOracleStateRef {
  readonly scope: KojoOracleScope;
  readonly namespace: KojoOracleNamespace;
  readonly id: number;
}

export interface KojoOracleStateValue extends KojoOracleStateRef {
  readonly value: number;
}

/** Explicit per-character CSTR input for a fixture. Absence is distinct from
 * an empty string: modern routing must fail closed for an undeclared CSTR. */
export interface KojoOracleStringState {
  readonly scope: Exclude<KojoOracleScope, "GLOBAL">;
  readonly namespace: "CSTR";
  readonly key: string;
  readonly value: string;
}

export interface KojoOracleInput {
  readonly kind: "number" | "string";
  readonly value: number | string;
}

export type KojoOracleCategory =
  | "COMMAND"
  | "SCOM"
  | "EVENT"
  | "SP_EVENT"
  | "DANMAKU"
  | "COUNTER"
  | "PALAM"
  | "ENCOUNTER"
  | "MARK";

export interface KojoOracleCase {
  readonly id: string;
  /** The isolated title skips new-game ROOMSETTING. A caller needing an
   * original location name can supply the map's inclusive/exclusive bounds. */
  readonly roomSetup?: { readonly mainMap: number; readonly maxRoom: number };
  /** Carry the immediately preceding actor and world state, including CSTR
   * memory. A named predecessor makes accidental reordering fail closed. */
  readonly continueFrom?: string;
  readonly targetCharaNum: number;
  readonly additionalCharaNums?: readonly number[];
  readonly variantCode: string;
  readonly category: KojoOracleCategory;
  readonly timing: number;
  readonly args: readonly number[];
  readonly stringArgs?: readonly string[];
  readonly rngSeed: number;
  readonly state: readonly KojoOracleStateValue[];
  readonly stringState?: readonly KojoOracleStringState[];
  readonly watch: readonly KojoOracleStateRef[];
  /** The patched Emuera build supports one forced flow-input default. Cases
   * needing a sequence are split so each real dispatch remains autonomous. */
  readonly input?: KojoOracleInput;
}

export interface KojoOracleWatchResult extends KojoOracleStateRef {
  readonly before: number;
  readonly after: number;
}

export interface KojoOracleResult {
  readonly id: string;
  readonly status: "completed";
  readonly dispatcherReturn: number;
  readonly rngSeed: number;
  readonly targetCharaNum: number;
  readonly variantCode: string;
  readonly category: KojoOracleCategory;
  readonly timing: number;
  readonly lines: readonly string[];
  /** Optional lossless rows after decoding the Emuera glyph delimiters. */
  readonly screenRows?: readonly string[];
  readonly watches: readonly KojoOracleWatchResult[];
}

const CASE_ID = /^[A-Za-z0-9._-]+$/;
const CHARACTER_NAMESPACES = new Set<KojoOracleNamespace>([
  "BASE", "MAXBASE", "ABL", "TALENT", "EXP", "CFLAG", "TCVAR",
  "PALAM", "MARK", "EX", "EQUIP", "TEQUIP", "DIARY", "MAX_DIARY_PAGE", "PAGESET",
]);
const GLOBAL_NAMESPACES = new Set<KojoOracleNamespace>(["FLAG", "TFLAG", "DAY"]);
const CATEGORIES = new Set<KojoOracleCategory>([
  "COMMAND", "SCOM", "EVENT", "SP_EVENT", "DANMAKU", "COUNTER", "PALAM", "ENCOUNTER", "MARK",
]);

function requireInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) throw new Error(`${label} must be a safe integer (got ${String(value)})`);
}

function assertRef(ref: KojoOracleStateRef, label: string): void {
  requireInteger(ref.id, `${label}.id`);
  if (ref.id < 0) throw new Error(`${label}.id must be non-negative`);
  if (ref.scope !== "MASTER" && ref.scope !== "TARGET" && ref.scope !== "GLOBAL") {
    throw new Error(`${label}: unsupported scope ${String(ref.scope)}`);
  }
  if (ref.scope === "GLOBAL") {
    if (!GLOBAL_NAMESPACES.has(ref.namespace)) {
      throw new Error(`${label}: GLOBAL only supports FLAG/TFLAG/DAY (got ${ref.namespace})`);
    }
  } else if (!CHARACTER_NAMESPACES.has(ref.namespace)) {
    throw new Error(`${label}: ${ref.scope} does not support ${ref.namespace}`);
  }
}

export function assertKojoOracleCases(cases: readonly KojoOracleCase[]): void {
  if (cases.length === 0) throw new Error("kojo oracle requires at least one case");
  const ids = new Set<string>();
  for (const [index, fixture] of cases.entries()) {
    const label = `cases[${index}]`;
    if (!CASE_ID.test(fixture.id)) throw new Error(`${label}.id contains protocol delimiters: ${fixture.id}`);
    if (ids.has(fixture.id)) throw new Error(`duplicate kojo oracle case id: ${fixture.id}`);
    ids.add(fixture.id);
    requireInteger(fixture.targetCharaNum, `${label}.targetCharaNum`);
    if (fixture.targetCharaNum <= 0) throw new Error(`${label}.targetCharaNum must be positive`);
    fixture.additionalCharaNums?.forEach((value, charaIndex) => {
      requireInteger(value, `${label}.additionalCharaNums[${charaIndex}]`);
      if (value < 0) throw new Error(`${label}.additionalCharaNums[${charaIndex}] must be non-negative`);
    });
    if (!/^\d+$/.test(fixture.variantCode)) throw new Error(`${label}.variantCode must be numeric`);
    if (!CATEGORIES.has(fixture.category)) throw new Error(`${label}.category is unsupported`);
    if (fixture.continueFrom !== undefined) {
      const previous = cases[index - 1];
      if (!previous || previous.id !== fixture.continueFrom ||
          previous.targetCharaNum !== fixture.targetCharaNum || previous.variantCode !== fixture.variantCode) {
        throw new Error(`${label}.continueFrom must name the immediately preceding case with the same actor and variant`);
      }
      if (fixture.state.length || fixture.stringState?.length || fixture.roomSetup) {
        throw new Error(`${label}.continueFrom cannot also reset fixture state`);
      }
    }
    if (fixture.roomSetup) {
      requireInteger(fixture.roomSetup.mainMap, label + ".roomSetup.mainMap");
      requireInteger(fixture.roomSetup.maxRoom, label + ".roomSetup.maxRoom");
    }
    requireInteger(fixture.timing, `${label}.timing`);
    requireInteger(fixture.rngSeed, `${label}.rngSeed`);
    if (fixture.args.length > 4) throw new Error(`${label}.args supports at most four values`);
    if ((fixture.stringArgs?.length ?? 0) > 2) throw new Error(`${label}.stringArgs supports at most two values`);
    if (fixture.stringArgs?.some(value => /[\r\n]/.test(value))) throw new Error(`${label}.stringArgs must be single-line`);
    fixture.args.forEach((value, argIndex) => requireInteger(value, `${label}.args[${argIndex}]`));
    fixture.state.forEach((entry, stateIndex) => {
      assertRef(entry, `${label}.state[${stateIndex}]`);
      requireInteger(entry.value, `${label}.state[${stateIndex}].value`);
    });
    fixture.stringState?.forEach((entry, stringIndex) => {
      const stringLabel = `${label}.stringState[${stringIndex}]`;
      if (entry.scope !== "MASTER" && entry.scope !== "TARGET") {
        throw new Error(`${stringLabel}.scope must be MASTER or TARGET`);
      }
      if (entry.namespace !== "CSTR") throw new Error(`${stringLabel}.namespace must be CSTR`);
      if (!entry.key || /[\r\n:#]/.test(entry.key)) {
        throw new Error(`${stringLabel}.key contains protocol or CSTR delimiters`);
      }
      if (/[\r\n]/.test(entry.value)) throw new Error(`${stringLabel}.value must be a single line`);
    });
    fixture.watch.forEach((entry, watchIndex) => assertRef(entry, `${label}.watch[${watchIndex}]`));
    if (fixture.input?.kind === "number") requireInteger(Number(fixture.input.value), `${label}.input.value`);
  }
}

function decodeScreen(value: string): string[] {
  if (!value) return [];
  return value
    .split("<NL>")
    // This Emuera fork returns glyphs separated by ASCII pipes. The ERB side
    // escapes those pipes to <P>; remove them before restoring real hashes.
    .map((line) => line.replace(/<P>/g, "").replace(/<H>/g, "#"));
}

function parseInteger(value: string | undefined, label: string): number {
  if (value === undefined || !/^-?\d+$/.test(value)) throw new Error(`kojo batch: malformed ${label}: ${String(value)}`);
  const parsed = Number(value);
  requireInteger(parsed, label);
  return parsed;
}

/** Parse the additive ERB runner's one-line, hash-delimited result. Unknown
 * records are rejected so a stale or partially-written file cannot look green. */
export function parseKojoBatchResults(raw: string, captureLayout = false): KojoOracleResult[] {
  const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const tokens = text.split("#").map((token) => token.startsWith("TEXT|") ? token : token.trim()).filter(Boolean);
  if (tokens.shift() !== `KOJO_BATCH|${KOJO_BATCH_PROTOCOL_VERSION}`) {
    throw new Error("kojo batch: missing or unsupported protocol header");
  }
  const results: KojoOracleResult[] = [];
  let completed = false;
  while (tokens.length > 0) {
    const header = tokens.shift()!;
    const fields = header.split("|");
    if (fields[0] === "KOJO_BATCH_END") {
      completed = true;
      break;
    }
    if (fields[0] !== "CASE" || fields.length !== 9) throw new Error(`kojo batch: malformed case header: ${header}`);
    const [, id, status, returnValue, rngSeed, target, variantCode, categoryRaw, timing] = fields;
    if (!id || !CASE_ID.test(id)) throw new Error(`kojo batch: malformed case id: ${String(id)}`);
    if (status !== "completed") throw new Error(`kojo batch: unsupported case status: ${String(status)}`);
    if (!CATEGORIES.has(categoryRaw as KojoOracleCategory)) throw new Error(`kojo batch: malformed category: ${String(categoryRaw)}`);
    const textToken = tokens.shift();
    if (!textToken?.startsWith("TEXT|")) throw new Error(`kojo batch: missing TEXT record for ${id}`);
    const screenRows = decodeScreen(textToken.slice("TEXT|".length));
    const watches: KojoOracleWatchResult[] = [];
    while (tokens.length > 0 && tokens[0] !== "ENDCASE") {
      const watch = tokens.shift()!.split("|");
      if (watch[0] !== "WATCH" || watch.length !== 6) throw new Error(`kojo batch: malformed WATCH record for ${id}`);
      const [, scope, namespace, refId, before, after] = watch;
      const ref = { scope, namespace, id: parseInteger(refId, `${id}.watch.id`) } as KojoOracleStateRef;
      assertRef(ref, `${id}.watch`);
      watches.push({ ...ref, before: parseInteger(before, `${id}.watch.before`), after: parseInteger(after, `${id}.watch.after`) });
    }
    if (tokens.shift() !== "ENDCASE") throw new Error(`kojo batch: missing ENDCASE for ${id}`);
    results.push({
      id,
      status,
      dispatcherReturn: parseInteger(returnValue, `${id}.dispatcherReturn`),
      rngSeed: parseInteger(rngSeed, `${id}.rngSeed`),
      targetCharaNum: parseInteger(target, `${id}.targetCharaNum`),
      variantCode: variantCode!,
      category: categoryRaw as KojoOracleCategory,
      timing: parseInteger(timing, `${id}.timing`),
      lines: screenRows.map(line => line.trim()).filter(Boolean),
      ...(captureLayout ? { screenRows } : {}),
      watches,
    });
  }
  if (!completed) throw new Error("kojo batch: missing KOJO_BATCH_END");
  if (tokens.length !== 0) throw new Error(`kojo batch: trailing records after KOJO_BATCH_END: ${tokens.join("#")}`);
  return results;
}
