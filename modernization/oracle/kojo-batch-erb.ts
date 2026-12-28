import {
  assertKojoOracleCases,
  KOJO_BATCH_PROGRESS_FILE_NO,
  KOJO_BATCH_PROTOCOL_VERSION,
  KOJO_BATCH_RESULT_FILE_NO,
  type KojoOracleCase,
  type KojoOracleStateRef,
} from "./kojo-batch-protocol.js";

function erbString(value: string): string {
  return `"${value.replace(/"/g, "\\\"")}"`;
}

function stateExpression(ref: KojoOracleStateRef): string {
  if (ref.scope === "GLOBAL") return `${ref.namespace}:${ref.id}`;
  return `${ref.namespace}:${ref.scope}:${ref.id}`;
}

function stringStateExpression(scope: "MASTER" | "TARGET", key: string): string {
  return `CSTR:${scope}:${key}`;
}

function dispatcherCall(fixture: KojoOracleCase): string {
  const numeric = [...fixture.args, 0, 0, 0, 0].slice(0, 4);
  const strings = [...(fixture.stringArgs ?? []), "", ""].slice(0, 2);
  const category = fixture.category === "SCOM" ? "COMMAND" : fixture.category;
  return `CALL KOJO_MESSAGE_SEND(${erbString(category)}, ${fixture.timing}, TARGET, ${numeric[0]}, ${numeric[1]}, ${erbString(strings[0]!)}, ${erbString(strings[1]!)}, ${numeric[2]}, ${numeric[3]})`;
}

function inputSetup(fixture: KojoOracleCase): string[] {
  const stringValue = String(fixture.input?.value ?? 0);
  const numericValue = fixture.input?.kind === "number" ? Number(fixture.input.value) : 0;
  const setup = [
    `ORACLE_FORCED_INPUT = ${numericValue}`,
    `ORACLE_FORCED_INPUTS '= ${erbString(stringValue)}`,
  ];
  if (!fixture.input || fixture.input.kind === "number") {
    return [...setup, `FLOWINPUT ${numericValue}, 0, 1, 1`];
  }
  return [
    ...setup,
    `FLOWINPUTS 1, ${erbString(String(fixture.input.value))}`,
    "FLOWINPUT 0, 0, 1, 1",
  ];
}

function renderCase(fixture: KojoOracleCase): string {
  const beforeLocals = fixture.watch.map((_, index) => 20 + index);
  const lines: string[] = [
    `; ---- ${fixture.id} ----`,
    "MASTER = 0",
    `TARGET = ${fixture.targetCharaNum}`,
    "ASSI = -1",
  ];
  if (!fixture.continueFrom) lines.push(
    "VARSET FLAG, 0",
    "VARSET TFLAG, 0",
    // FIRSTTIME/ONCE are backed by CSTR:0/1. Each fixture must start with the
    // same empty memory as the modern candidate instead of inheriting an
    // earlier route's SELECTCOM marker inside this process-wide batch.
    "CSTR:TARGET:0 '= \"\"",
    "CSTR:TARGET:1 '= \"\"",
    ...[
      "BASE", "MAXBASE", "ABL", "TALENT", "EXP", "CFLAG", "TCVAR",
      "PALAM", "MARK", "EX", "EQUIP", "TEQUIP",
    ].flatMap((namespace) => [
      `VARSET ${namespace}:MASTER:0, 0`,
      `VARSET ${namespace}:TARGET:0, 0`,
    ]),
    `CFLAG:TARGET:998 = ${Number(fixture.variantCode)}`,
    "FLAG:6 = 0",
    "FLAG:7 = 1",
    ...(fixture.roomSetup ? [
      "MAIN_MAP = " + fixture.roomSetup.mainMap,
      "MAXROOM = " + fixture.roomSetup.maxRoom,
    ] : []),
  );
  // Consecutive dispatches keep the private FIRSTTIME/ONCE registers and
  // actor counters. The dispatch controls and forced response are per case.
  lines.push(
    ...(fixture.continueFrom && fixture.category === "COMMAND" ? [] : [
      `TFLAG:50 = ${fixture.category === "SCOM" ? fixture.timing : 0}`,
    ]),
    `SELECTCOM = ${fixture.timing}`,
    "DOUBLE_MESSAGE_BLOCKED:TARGET = 1",
    ...(fixture.continueFrom && !fixture.input ? [] : inputSetup(fixture)),
    "CLEARLINE LINECOUNT",
  );
  for (const entry of fixture.state) lines.push(`${stateExpression(entry)} = ${entry.value}`);
  for (const entry of fixture.stringState ?? []) {
    lines.push(`${stringStateExpression(entry.scope, entry.key)} '= ${erbString(entry.value)}`);
  }
  fixture.watch.forEach((entry, index) => lines.push(`LOCAL:${beforeLocals[index]} = ${stateExpression(entry)}`));
  const casePrefix = erbString(`CASE|${fixture.id}|completed|`);
  const seedAndTarget = erbString(`|${fixture.rngSeed}|`);
  const provenanceAndText = erbString(
    `|${fixture.variantCode}|${fixture.category}|${fixture.timing}#TEXT|`,
  );
  lines.push(
    `SAVETEXT ${erbString(fixture.id)}, ${KOJO_BATCH_PROGRESS_FILE_NO}, 1, 1`,
    `RANDOMIZE ${fixture.rngSeed}`,
    "LOCAL:1 = LINECOUNT",
    dispatcherCall(fixture),
    "LOCAL:2 = RESULT",
    "CALL MODERN_KOJO_ORACLE_CAPTURE(LOCAL:1)",
    `ORACLE_BATCH_BUF '= ORACLE_BATCH_BUF + ${casePrefix} + TOSTR(LOCAL:2) + ${seedAndTarget} + TOSTR(NO:TARGET) + ${provenanceAndText} + RESULTS + \"#\"`,
  );
  fixture.watch.forEach((entry, index) => {
    lines.push(
      `ORACLE_BATCH_BUF '= ORACLE_BATCH_BUF + ${erbString(`WATCH|${entry.scope}|${entry.namespace}|${entry.id}|`)} + TOSTR(LOCAL:${beforeLocals[index]}) + \"|\" + TOSTR(${stateExpression(entry)}) + \"#\"`,
    );
  });
  lines.push("ORACLE_BATCH_BUF '= ORACLE_BATCH_BUF + \"ENDCASE#\"", "FLOWINPUTS 0, \"\"");
  return lines.join("\n");
}

// The 4.980 interpreter evaluates unparenthesised && and || left-to-right.
// K68/1's 日期差() branch is a real consumer. A mismatch inserts an invalid
// protocol record, never a comparison value manufactured by the modern code.
export const KOJO_LOGIC_PREFLIGHT = [
  ["1 || 0 && 0", 0],
  ["0 && 1 || 1", 1],
  ["1 || (0 && 0)", 1],
  ["(1 || 0) && 0", 0],
] as const;

function logicPreflight(): string[] {
  return KOJO_LOGIC_PREFLIGHT.flatMap(([expr, expected], index) => [
    "LOCAL:3 = 0",
    "IF " + expr,
    "    LOCAL:3 = 1",
    "ENDIF",
    "IF LOCAL:3 != " + expected,
    '    ORACLE_BATCH_BUF \'= ORACLE_BATCH_BUF + "LOGIC_MISMATCH|' + index + '|actual=" + TOSTR(LOCAL:3) + "#"',
    "ENDIF",
  ]);
}

/** Generate a temporary TITLE.ERB. It executes fixtures immediately at engine
 * startup and exits; no upstream ERB/CSV/resource is edited. */
export function generateKojoBatchErb(cases: readonly KojoOracleCase[], checkLogic = false): string {
  assertKojoOracleCases(cases);
  if (cases.some((fixture) => fixture.watch.length > 60)) throw new Error("kojo oracle supports at most 60 watches per case");
  const targetCharaNum = cases[0]!.targetCharaNum;
  if (cases.some((fixture) => fixture.targetCharaNum !== targetCharaNum)) {
    throw new Error("one kojo batch must target one character; split cross-character plans into separate runs");
  }
  const highestCharaNum = Math.max(
    targetCharaNum,
    ...cases.flatMap((fixture) => fixture.additionalCharaNums ?? []),
  );
  return [
    "; Generated by modernization/oracle/kojo-batch-erb.ts. Temporary project only.",
    "@SYSTEM_TITLE",
    "REDRAW 0",
    "CALL MODERN_KOJO_ORACLE_BATCH",
    "FORCE_QUIT",
    "RETURN",
    "",
    "@MODERN_KOJO_ORACLE_BATCH",
    "#LOCALSIZE 100",
    "#LOCALSSIZE 10",
    "#DIMS ORACLE_BATCH_BUF",
    "RESETDATA",
    ...Array.from({ length: highestCharaNum + 1 }, (_, charaNum) => `ADDCHARA ${charaNum}`),
    "MASTER = 0",
    `TARGET = ${targetCharaNum}`,
    "CALLNAME:MASTER '= \"主人公\"",
    `ORACLE_BATCH_BUF '= ${erbString(`KOJO_BATCH|${KOJO_BATCH_PROTOCOL_VERSION}#`)}`,
    // SYSTEM.ERB:97–99. MAP_HAS returns -1 before dictionary creation,
    // which would turn GET_PLACENAME into an empty string in a bare title.
    ...(cases.some(fixture => fixture.roomSetup) ? [
      "MAP_CREATE CSV_MAP", 'MAP_FROMXML CSV_MAP,LOADTEXT("plugins/tw_csv_chs.xml")',
    ] : []),
    ...(checkLogic ? logicPreflight() : []),
    ...cases.map(renderCase),
    "ORACLE_BATCH_BUF '= ORACLE_BATCH_BUF + \"KOJO_BATCH_END#\"",
    `SAVETEXT ORACLE_BATCH_BUF, ${KOJO_BATCH_RESULT_FILE_NO}, 1, 1`,
    "RETURN",
    "",
    "@MODERN_KOJO_ORACLE_CAPTURE(START_LINE)",
    "#DIM START_LINE",
    "#DIM LINE_INDEX",
    "#DIMS DISPLAY_LINE",
    "LOCALS '= \"\"",
    "FOR LINE_INDEX, START_LINE, LINECOUNT",
    "\tDISPLAY_LINE '= GETDISPLAYLINE(LINE_INDEX)",
    "\tDISPLAY_LINE '= REPLACE(DISPLAY_LINE, \"#\", \"<H>\")",
    "\tDISPLAY_LINE '= REPLACE(DISPLAY_LINE, \"\\|\", \"<P>\")",
    "\tSIF LINE_INDEX != START_LINE",
    "\t\tLOCALS '= LOCALS + \"<NL>\"",
    "\tLOCALS '= LOCALS + DISPLAY_LINE",
    "NEXT",
    "RESULTS '= LOCALS",
    "RETURN",
    "",
  ].join("\n");
}
