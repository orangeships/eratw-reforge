/** Read-only extraction of the weighted string tables used by 4.980 kojo.
 * Preserve duplicates, CASEELSE and RAND's zero slot. Never evaluate ERB. */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCharaStatsDir } from "../importer/csv/chara-stats.js";
import { TALENT_ID } from "../runtime/state/settlement.js";
import { readCsvText, readXmlText as readErb } from "../importer/encoding/read-text.js";
import { extractFuncs } from "../importer/kojo/extractor.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const sources = {
  30: "030 Eiki [映姫]/映姫様/追加ファイル/M_KOJO_K30_関数・お説教ライブラリ.ERB",
  17: "017 Alice [アリス]/アリス/追加ファイル/M_KOJO_K17_喘ぎ.ERB",
  1700: "017 Alice [アリス]/アリス/追加ファイル/M_KOJO_K17_追加ライブラリ.ERB",
  7006: "070 Kosuzu [小鈴]/小鈴/M_KOJO_K70_06_性交系コマンド.ERB",
  1111: "111 Clownpiece [クラウンピース]/クラウンピース/M_KOJO_K111_イベント.ERB",
  113: "113 Hecatia [ヘカーティア]/【113】赫卡提亚口上/M_KOJO_K113_追加函数.ERB",
  111: "111 Clownpiece [クラウンピース]/クラウンピース/M_KOJO_K111_カウンター.ERB",
  65: "065 Momiji [椛]/椛/K65_自動喘ぎ.ERB",
  70: "070 Kosuzu [小鈴]/小鈴/M_KOJO_K70_01_イベント.ERB",
  78: "078 Minoriko [穣子]/穣子/M_KOJO_K78_独自関数.ERB",
  73: "073 Sekibanki [蛮奇]/TW赤蛮奇/其他/M_KOJO_K73_1_函数.ERB",
  83: "083 Kisume [キスメ]/キスメ/M_KOJO_K83_01_イベント.ERB",
};
type Bank = Record<string, string[]>;

function functionBody(source: string, name: string): string[] {
  const fn = extractFuncs(source).find(f => f.name === "@" + name);
  if (!fn) throw Error("missing kojo formatter " + name);
  return fn.body.map(l => l.trim());
}

export function weightedCases(body: readonly string[], expected: number): Bank {
  const bank: Bank = {};
  for (let i = 1; i < body.length; i++) {
    const size = /^SELECTCASE RAND:(\d+)$/.exec(body[i]!);
    const label = /^CASE (?:"([^"]+)"|(\d+))$/.exec(body[i - 1]!);
    if (!size || !label) continue;
    const name = (label[1] ?? label[2])!;
    if (bank[name] || Number(size[1]) > 256) throw Error("invalid draw " + name);
    const table: (string | undefined)[] = Array.from({ length: Number(size[1]) });
    let fallback: string | undefined;
    while (body[++i] !== "ENDSELECT") {
      const arm = body[i]!;
      const value = /^(?:(?:LOCALS|AEGI) \+=|RETURNF) "([^"]*)"$|^LOCALS = (.+)$/.exec(body[++i]!);
      if (!value) throw Error("unsupported value " + name + " " + arm);
      const text = (value[1] ?? value[2])!;
      if (arm === "CASEELSE") { fallback = text; continue; }
      if (!/^CASE \d+(,\s*\d+)*$/.test(arm)) throw Error("unsupported arm " + arm);
      for (const key of arm.slice(5).split(",").map(Number)) {
        // The first matching CASE wins. A label >= RAND's bound is dead.
        if (key < table.length) table[key] ??= text;
      }
    }
    bank[name] = table.map(value => value ?? fallback ?? "");
  }
  if (Object.keys(bank).length !== expected) throw Error("incomplete table: " + Object.keys(bank));
  return bank;
}

/** Ordered, quoted K17_RS choices only. Control flow and concatenation
 * are owned by alice-voice.ts. Never embed executable ERB or substitutions. */
function aliceTables(voice: string, library: string): Bank {
  const result: Bank = {};
  function extract(source: string, name: string, key: string, expected: number) {
    const rows = functionBody(source, name).flatMap(line =>
      [...line.matchAll(/K17_RS\("([^"{}%\\]*)"\)/g)].map(match => match[1]!.split("/")));
    if (rows.length !== expected) throw Error("Unexpected alternative count in " + name);
    rows.forEach((row, i) => { result[key + i] = row; });
  }
  extract(voice, "K17_娇喘声_感度", "sense", 14);
  extract(voice, "K17_啾啪音", "kiss", 16);
  extract(voice, "K17_娇喘_连接", "join", 3);
  extract(voice, "K17_快乐_娇喘声", "joy", 8);
  extract(voice, "K17_娇喘声_侍奉", "service", 9);
  extract(voice, "K17_娇喘_射精", "reaction", 11);
  extract(voice, "K17_娇喘_绝顶", "finish", 9);
  extract(library, "K17_CALL_G", "noun", 16);
  extract(library, "K17_CALL_P", "part", 13);
  return result;
}

/** Inactive characters can be mentioned by name without adding them to
 * the live roster. Keep prose data separate from simulation predicates. */
// K30_DIARY_PLACE folds physical rooms to outing zones, then gives those
// zones the author's labels. Preserve ordered ranges (e.g. P934 before P931..939).
async function diaryPlaces(root: string, library: string) {
  const labels = new Map<string, string>();
  let map = -1;
  let keys: string[] = [];
  for (const raw of functionBody(library, "K30_DIARY_PLACE")) {
    const line = raw.split(";")[0]!.trim();
    if (/^CASE \d+$/.test(line)) {
      map = Number(line.slice(5));
      keys = ["*"];
    } else if (line.startsWith("CASE ")) {
      keys = line.slice(5).split(/,\s*/);
    } else if (line === "CASEELSE") {
      keys = ["*"];
    } else if (line.startsWith("TEMP_NAME = ")) {
      for (const key of keys) labels.set(map + "/" + key, line.slice(12));
    } else if (line === "ENDSELECT") {
      map = -1;
    }
  }

  const overrides: Record<number, string> = {};
  const defaults: Record<number, string> = {};
  const folders = ["00神社","01寺","02人間の里","03紅魔館","04竹林","05魔法の森","06冥界","07山麓","08山頂","09地底","10月"];
  for (const [id, folder] of folders.entries()) {
    const label = (name: string) => labels.get(id + "/" + (name === "霧之湖" ? "霧の湖" : name));
    const fallback = label("*");
    if (!fallback) throw Error("missing diary region " + id);
    defaults[id] = fallback;
    if (id === 2) continue; // K30 calls every village room 人里, including the map patch.
    const source = await readErb(path.join(root, "ERB", "MOVEMENTS", "物件関連", folder,
      "MAP_COMM_" + folder.slice(0, 2) + ".ERB"));
    const body = functionBody(source, "MAP_SEARCH_REPLACEMENT_" + id);
    const rooms = new Map<number, string>();
    let pending: number[] = [];
    for (const raw of body) {
      const line = raw.split(";")[0]!.trim();
      if (line.startsWith("CASE ")) {
        for (const group of line.slice(5).split(/,\s*/)) {
          const range = /^P(\d+)\S*(?: TO P?(\d+)\S*)?$/.exec(group);
          if (!range) throw Error("unknown map range " + group);
          const start = Number(range[1]), end = Number(range[2] ?? range[1]);
          if (end < start || Math.floor(start / 100) !== id || Math.floor(end / 100) !== id) {
            throw Error("wrong region " + group);
          }
          for (let room = start; room <= end; room++) pending.push(room);
        }
      } else if (line === "CASEELSE") {
        pending = Array.from({ length: 100 }, (_, n) => id * 100 + n);
      } else if (line.startsWith("RETURNF ")) {
        const name = label(line.slice(8)) ?? fallback;
        for (const room of pending) if (!rooms.has(room)) rooms.set(room, name);
        pending = [];
      }
    }
    if (rooms.size !== 100) throw Error("incomplete map ranges " + id);
    for (const [room, name] of rooms) if (name !== fallback) overrides[room] = name;
  }
  if (overrides[343] !== "霧の湖" || overrides[934] !== "旧都" || overrides[502] !== "香霖堂") {
    throw Error("incomplete K30 diary room names");
  }
  const xml = await readErb(path.join(root, "plugins", "tw_csv_chs.xml"));
  const translations: Record<string, string> = {};
  const used = new Set(labels.values());
  for (const [, key, value] of xml.matchAll(/<k>([^<]+)<\/k>\s*<v>([^<]+)<\/v>/g)) {
    if (used.has(key!) && key !== value) translations[key!] = value!;
  }
  return { defaults, overrides, translations };
}

async function referenceTables(projectRoot: string) {
  const root = path.join(projectRoot, "CSV");
  const characters: Record<number, { name: string; gender?: number }> = {};
  for (const entry of (await parseCharaStatsDir(root)).entries) {
    const name = entry.callName || entry.name;
    const gender = entry.TALENT[TALENT_ID.性別];
    if (entry.id > 0 && name) characters[entry.id] = { name, ...(gender === undefined ? {} : { gender }) };
  }
  const zones: Record<number, string> = {};
  for (const row of (await readCsvText(path.join(root, "Str.csv"))).split(/\r?\n/)) {
    const m = /^(6[01]\d\d),([^,;]*)/.exec(row);
    if (m && +m[1]! < 6120 && m[2]!.trim()) zones[+m[1]!] = m[2]!.trim();
  }
  const commands = await readErb(path.join(projectRoot, "ERB", "コマンド関連", "COMF", "日常系", "COMF490 アイテム.ERB"));
  const itemTypes: Record<string, number> = {};
  const categories = ["DRUG", "BUFF", "FOOD", "SWEETS", "FRUIT", "ETCETERA"];
  for (const [index, category] of categories.entries()) {
    const line = functionBody(commands, "ITEMTYPE_" + category).find(l => l.startsWith("SIF GROUPMATCH(ITEMNAME:ARG,"));
    if (!line) throw Error("missing item type " + category);
    for (const token of line.matchAll(/"([^"]+)"/g)) itemTypes[token[1]!] ??= index + 1;
  }
  if (!characters[102]?.name || !zones[6031] || itemTypes["西瓜"] !== 5) throw Error("incomplete kojo display references");
  const format = (label: string, type: string, data: object) =>
    "export const " + label + ": Readonly<Record<" + type + ">> = " + JSON.stringify(data, null, 2) + ";\n";
  return format("MENTIONED_CHARACTERS", "number, { name: string; gender?: number }", characters) +
    format("OUTING_ZONE_NAMES", "number, string", zones) + format("KOJO_ITEM_TYPES", "string, number", itemTypes);
}

export async function generateKojoFormatterData(projectRoot: string): Promise<string> {
  const read = (id: keyof typeof sources) => readErb(path.join(projectRoot, "ERB", "口上・メッセージ関連", "個人口上", sources[id]));
  const k78 = await read(78);
  const colors = functionBody(k78, "K78_NIPPLE_MODIFIER")
    .flatMap(line => {
      const alternatives = /^LOCALS = %TEXTR\("([^"]+)"\)%$/.exec(line);
      return alternatives ? [alternatives[1]!.split("/")] : [];
    }).reverse();
  if (colors.length !== 3) throw Error("invalid K78 table");
  const descriptions = (source: string, name: string) => {
    const words = functionBody(source, name).filter(line => line.startsWith("LOCALS = ")).map(line => line.slice(9));
    if (words.length !== 7) throw Error("invalid description table " + name);
    return words;
  };
  const vocabulary: Bank = {};
  const words = functionBody(await read(113), "SEXWORDS_K113");
  for (const [index, arm] of words.entries()) {
    const key = /^(?:ELSE)?IF ARGS == "([A-Z]+)"$/.exec(arm)?.[1];
    if (!key) continue;
    const value = /^LOCALS = %TEXTR\("([^"]+)"\)%$/.exec(words[index + 1]!)?.[1];
    if (!value || vocabulary[key]) throw Error("invalid K113 vocabulary " + key);
    vocabulary[key] = value.split("/");
  }
  if (Object.keys(vocabulary).length !== 10) throw Error("incomplete K113 vocabulary");
  const food = functionBody(await read(73), "K73_FOODSNAME").map(line => {
    if (line === "IF DAY:2 == 2 && RAND:3") return 'CASE "夏季甜品"';
    if (line === "ELSE") return 'CASE "甜品"';
    return line;
  });
  const tables: Record<string, Bank> = {
    SEKIBANKI_MENU: weightedCases(food, 4),
    CLOWNPIECE_VOICE: weightedCases(functionBody(await read(1111), "M_KOJO_K111_AUTO"), 1),
    HECATIA_WORDS: vocabulary,
    ALICE_VOICE: aliceTables(await read(17), await read(1700)),
    PERSONAL_DESCRIPTIONS: {
      M_KOJO_K70_MASTER_TINKO: descriptions(await read(7006), "M_KOJO_K70_MASTER_TINKO"),
      ONEDARI_MASTER_TINKO: descriptions(await read(111), "ONEDARI_MASTER_TINKO"),
    },
    MOMIJI_VOICE: weightedCases(functionBody(await read(65), "K65_AEGI"), 7),
    KOSUZU_VOICE: weightedCases(functionBody(await read(70), "M_KOJO_K70_AUTO"), 11),
    KISUME_VOICE: weightedCases(functionBody(await read(83), "M_KOJO_K83_AUTO"), 6),
    MINORIKO_HAIR: weightedCases(functionBody(k78, "K78_ARMPIT_HAIR_MODIFIER"), 4),
    MINORIKO_COLORS: Object.fromEntries(colors.entries()),
  };
  return "// Generated by modernization/scripts/build-kojo-formatters.ts. Do not edit.\n" +
    await referenceTables(projectRoot) +
    "export const EIKI_DIARY_PLACES: { defaults: Readonly<Record<number, string>>; " +
    "overrides: Readonly<Record<number, string>>; translations: Readonly<Record<string, string>> } = " +
    JSON.stringify(await diaryPlaces(projectRoot, await read(30)), null, 2) + ";\n" +
    Object.entries(tables).map(([name, bank]) =>
      "export const " + name + ": Readonly<Record<string, readonly string[]>> = {\n" +
      Object.entries(bank).map(([key, values]) => "  " + JSON.stringify(key) + ": " + JSON.stringify(values) + ",\n").join("") +
      "};\n").join("");
}

async function main() {
  const project = path.resolve(here, "../../eratw-sub-modding-main");
  const destination = path.resolve(here, "../runtime/kojo/formatter-data.generated.ts");
  const data = await generateKojoFormatterData(project);
  if (process.argv.includes("--check")) {
    if ((await fs.readFile(destination, "utf8")).replace(/\r\n/g, "\n") !== data) throw Error("stale kojo formatter data");
  } else await fs.writeFile(destination, data, "utf8");
  console.log("Verified kojo formatter data for 4.980");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main();
