import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { CFLAG_ID, TCVAR_ID } from "../runtime/state/settlement-ids.js";
import { generateKojoBatchErb, KOJO_LOGIC_PREFLIGHT } from "./kojo-batch-erb.js";
import type { KojoOracleCase, KojoOracleResult } from "./kojo-batch-protocol.js";
import { normalizeKojoOracleLine } from "./kojo-migration-diff.js";

// K68/1 private fields. These are fixture inputs, not a new global CFLAG map.
export const YUUKA_WATCH = [1001, 1003, 1301, 1401, 1201, 1202, 1210, 1103, CFLAG_ID.好感度, CFLAG_ID.信頼度] as const;
export const YUUKA_ROOT = "ERB/口上・メッセージ関連/個人口上/068 Yuuka [幽香]/幽香南风天";
const target = (id: number) => ({ id, scope: "TARGET", namespace: "CFLAG" } as const);

function fixture(
  id: string,
  category: "COMMAND" | "EVENT" | "SP_EVENT" | "DANMAKU",
  timing: number,
  argument: number,
  progress: number,
  extra: Record<number, number> = {},
  continueFrom?: string,
): KojoOracleCase {
  const met = category === "EVENT" && argument === 0;
  const fields = {
    [CFLAG_ID.初期位置]: 401, [CFLAG_ID.认识]: 1,
    [CFLAG_ID.好感度]: met ? 3500 : 0, [CFLAG_ID.信頼度]: met ? 750 : 0,
    1001: progress, 1210: category === "EVENT" ? 1 : 0, ...extra,
  };
  return {
    id, targetCharaNum: 68, variantCode: "1", category, timing, args: [argument, 0], rngSeed: 3,
    ...(category === "DANMAKU" ? { stringArgs: ["戦闘後"] } : {}),
    ...(continueFrom ? { continueFrom } : {}),
    ...(category === "SP_EVENT" && argument === 2
      ? { input: { kind: "number" as const, value: id === "spno1" ? 1 : 0 } } : {}),
    state: continueFrom ? [] : [
      { ...target(CFLAG_ID.初期位置), scope: "MASTER", value: 1 },
      ...Object.entries(fields).map(([key, value]) => ({ ...target(Number(key)), value })),
    ],
    watch: YUUKA_WATCH.map(target),
  };
}

export const YUUKA_CASES: readonly KojoOracleCase[] = [
  fixture("met7", "EVENT", 31, 0, 7),
  fixture("met5cap", "EVENT", 31, 0, 5, { 1201: 1 }),
  fixture("met10cap", "EVENT", 31, 0, 10, { 1202: 1 }),
  fixture("notmet7a", "EVENT", 31, 7, 9),
  fixture("notmet7b", "EVENT", 31, 7, 10),
  fixture("notmet6", "EVENT", 31, 6, 10),
  fixture("spevent2yes", "SP_EVENT", 2, 1, 7),
  fixture("spevent2no", "SP_EVENT", 2, 2, 7),
  ...[0, 5, 10, 15, 20].map(value => fixture("talk" + value, "COMMAND", 300, 0, value)),
  fixture("spno1", "SP_EVENT", 2, 2, 7),
  ...[1, 2, 3, 4, 5].map(n => fixture("chain" + n, "COMMAND", 300, 0, 0, {},
    n === 1 ? undefined : "chain" + (n - 1))),
  ...[4, 5, 14, 15, 19, 20].map(value => fixture("dan" + value, "DANMAKU", 0, 0, value, { 1201: 1 })),
];

export const STORY_WATCH = [...YUUKA_WATCH, 1101, 1102, 1331, 1332, 1333] as const;
function encounter(id: string, progress: number, flag: 1201 | 1202): KojoOracleCase {
  const base = fixture(id, "EVENT", 1, 1, progress,
    { [flag]: 1, 1210: 0, [CFLAG_ID.現在位置]: 438, [CFLAG_ID.约会中]: 4 });
  return {
    // ROOMSETTING_4.ERB:29–32 establishes these map bounds. Calling the
    // entire new-game setup would touch actors absent from this fixture.
    ...base, watch: STORY_WATCH.map(target), roomSetup: { mainMap: 4, maxRoom: 467 },
    state: [...base.state, { ...target(CFLAG_ID.現在位置), scope: "MASTER", value: 438 },
      { ...target(CFLAG_ID.约会中), scope: "MASTER", value: 4 },
      { namespace: "DAY", scope: "GLOBAL", id: 3, value: 2 }],
  };
}
export const YUUKA_STORY_CASES: readonly KojoOracleCase[] = [
  encounter("field5", 5, 1201),
  encounter("field10", 10, 1202),
  {
    ...fixture("lost1", "DANMAKU", 1, 0, 4), roomSetup: { mainMap: 0, maxRoom: 0 },
    input: { kind: "number", value: 1 }, watch: STORY_WATCH.map(target),
  },
];

const COMMAND_CFLAGS = [...YUUKA_WATCH, 1002, 1104, 1105, 1115, 1207] as const;
export const COMMAND_WATCH = [...COMMAND_CFLAGS, TCVAR_ID.会話累計] as const;
function command(id: string, com: 301 | 302, choice?: number): KojoOracleCase {
  const selector = choice === undefined ? 0 : 1;
  const base = fixture(id, "COMMAND", com, 0, com === 301 ? 6 : 16, {
    [CFLAG_ID.現在位置]: 438,
    ...com === 301 ? { 1002: selector ? 14 : 9, 1207: selector } : { 1103: 2, 1105: 4, 1115: 2 * selector },
  });
  return {
    ...base, rngSeed: 1, watch: [...COMMAND_CFLAGS.map(target), {
      scope: "TARGET", namespace: "TCVAR", id: TCVAR_ID.会話累計,
    }],
    ...(choice === undefined ? {} : { input: { kind: "number", value: choice } as const }),
  };
}
export const YUUKA_COMMAND_CASES = [
  command("count10", 301), command("event7.0", 301, 0), command("event7.1", 301, 1),
  command("count5", 302), command("event8.0", 302, 0), command("event8.1", 302, 1),
];

export function digest(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

export function oracleInputs(upstream: string, story = false, commands = false) {
  const files = [
    "Emuera_LazyLoadingV3.0_x64.exe", "ERB/DIM.ERH", "ERB/口上・メッセージ関連/KOJO_MESSAGE.ERB",
    ...story ? ["ERB/COMMON.ERB", "ERB/MOVEMENTS/物件関連/COMMON2.ERB", "ERB/MOVEMENTS/物件関連/04竹林/MAP_COMM_04.ERB",
      "ERB/MOVEMENTS/物件関連/04竹林/ROOMSETTING_4.ERB", "CSV/Str.csv", "plugins/tw_csv_chs.xml"] : [],
    ...readdirSync(join(upstream, YUUKA_ROOT)).filter(name => /\.erb$/i.test(name)).sort()
      .map(name => YUUKA_ROOT + "/" + name),
  ];
  return {
    version: "4.980",
    files: Object.fromEntries(files.map(file => [file, digest(readFileSync(join(upstream, file)))])),
    title: digest(generateKojoBatchErb(commands ? YUUKA_COMMAND_CASES : story ? YUUKA_STORY_CASES : YUUKA_CASES, true)),
    nativeLogic: KOJO_LOGIC_PREFLIGHT,
    watch: commands ? COMMAND_WATCH : story ? STORY_WATCH : YUUKA_WATCH,
    ...(commands ? { namespaces: YUUKA_COMMAND_CASES[0].watch.map(ref => ref.namespace) } : {}),
  };
}

export function lineDigests(lines: readonly string[]): string[] {
  return lines.map(normalizeKojoOracleLine).filter(Boolean).map(digest);
}

export function menuLabel(label: string): string {
  return normalizeKojoOracleLine(label).replace(/^\[\d+\]\s*/, "");
}

export function exactArtRows(lines: readonly string[]) {
  if (lines.length < 40) throw new Error("Missing native PRINTL rows");
  return lines.slice(-40).map(line => ({
    digest: digest(line),
    leading: /^\s*/u.exec(line)![0],
    trailing: /\s*$/u.exec(line)![0],
  }));
}

/** Compare ordered lines without copying the original dialogue into the repo.
 * Keep the two EVENT31 chrome rows and the choice rows separately auditable. */
export function recordKojoCase(input: KojoOracleCase, result: KojoOracleResult) {
  if (input.id !== result.id || input.category !== result.category || input.timing !== result.timing ||
      input.targetCharaNum !== result.targetCharaNum || input.variantCode !== result.variantCode ||
      input.rngSeed !== result.rngSeed || input.watch.length !== result.watches.length ||
      input.watch.some((ref, i) => ref.id !== result.watches[i].id ||
        ref.scope !== result.watches[i].scope || ref.namespace !== result.watches[i].namespace)) {
    throw new Error("Inconsistent Emuera provenance or watch order for " + input.id);
  }
  const rows = result.lines.slice();
  if (input.category === "EVENT" && input.timing === 31 && input.targetCharaNum === 68 &&
      /^━+$/.test(rows[0] ?? "") && rows[1] === "▼幽香的呢喃") rows.splice(0, 2);
  const menu: { position: number; value: number; label: string }[] = [];
  const prose: string[] = [];
  for (const row of rows) {
    const match = input.input && /^\[(\d+)\]\s*(.+)$/.exec(row);
    if (match) menu.push({ position: prose.length, value: Number(match[1]), label: digest(menuLabel(row)) });
    else prose.push(row);
  }
  if (input.input && !menu.some(option => option.value === input.input?.value)) {
    throw new Error("Expected menu choice missing from Emuera screen for " + input.id);
  }
  return {
    id: input.id, category: input.category, timing: input.timing, args: input.args,
    stringArgs: input.stringArgs ?? [], choice: input.input?.value ?? null, previous: input.continueFrom ?? null,
    seed: input.rngSeed, dispatcherReturn: result.dispatcherReturn,
    before: result.watches.map(w => w.before), after: result.watches.map(w => w.after),
    screen: result.lines.map(digest), prose: lineDigests(prose), menu,
    ...(input.id === "field10" ? { art: exactArtRows(result.screenRows ?? []) } : {}),
  };
}

export interface YuukaGolden {
  inputs: ReturnType<typeof oracleInputs>;
  cases: ReturnType<typeof recordKojoCase>[];
}
