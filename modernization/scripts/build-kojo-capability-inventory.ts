/** Build a source-usage capability matrix for every indexed personal-kojo route. */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readXmlText as readErbText } from "../importer/encoding/read-text.js";
import { extractFuncs } from "../importer/kojo/extractor.js";
import {
  catalogKojoSourceCapabilities,
  type KojoCapabilityFamily,
} from "../importer/kojo/capability-catalog.js";

type Support = "supported" | "unsupported" | "not-applicable";
interface FunctionLocation { readonly filePath: string; readonly funcName: string }
interface IndexedVariant {
  readonly variantCode?: string;
  readonly commands?: Record<string, FunctionLocation>;
  readonly events?: Record<string, FunctionLocation>;
  readonly successes?: Record<string, FunctionLocation>;
  readonly minigames?: Record<string, FunctionLocation>;
  readonly diaryText?: Record<string, FunctionLocation>;
  readonly irai?: Record<string, Record<string, Record<string, FunctionLocation>>>;
  readonly catchAll?: FunctionLocation;
  readonly dayEventCondition?: FunctionLocation;
  readonly iraiBlocked?: FunctionLocation;
  readonly roomDescription?: FunctionLocation;
  readonly update?: FunctionLocation;
  readonly diaryExist?: FunctionLocation;
  readonly diaryBeforeCheck?: FunctionLocation;
  readonly diaryAfterCheck?: FunctionLocation;
  readonly dailyEvents?: Record<string, FunctionLocation>;
  readonly spEvents?: Record<string, FunctionLocation>;
  readonly counters?: Record<string, FunctionLocation>;
  readonly palams?: Record<string, FunctionLocation>;
  readonly encounter?: FunctionLocation;
  readonly mark?: FunctionLocation;
}
interface KojoIndex { readonly projectRoot?: string; readonly variants: Record<string, IndexedVariant[]> }
interface CapabilityRow {
  readonly family: KojoCapabilityFamily;
  readonly name: string;
  readonly characters: number;
  readonly routes: number;
  readonly kojoNode: Support;
  readonly kojoVm: Support;
  readonly host: Support;
  readonly status: "KojoNode supported" | "KojoVM supported" | "host supported" | "unsupported" | "not-applicable";
}

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const indexPath = resolve(root, "modernization/out/kojo-index.json");
const jsonPath = resolve(root, "modernization/docs/KOJO-CAPABILITY-INVENTORY.json");
const markdownPath = resolve(root, "modernization/docs/KOJO-CAPABILITY-INVENTORY.md");

function canonical(name: string): string { return name.trim().replace(/\(.*$/, ""); }
function locations(variant: IndexedVariant): Array<FunctionLocation & { route: string }> {
  const result: Array<FunctionLocation & { route: string }> = [];
  const add = (family: string, entries: Record<string, FunctionLocation> | undefined) => {
    for (const [key, location] of Object.entries(entries ?? {})) result.push({ ...location, route: `${family}:${key}` });
  };
  add("COMMAND", variant.commands); add("EVENT", variant.events); add("DAILY", variant.dailyEvents); add("SP_EVENT", variant.spEvents);
  add("COUNTER", variant.counters); add("PALAM", variant.palams);
  add("SUCCESS", variant.successes);
  add("MINIGAME", variant.minigames);
  add("DIARY", variant.diaryText);
  for (const [job, scenes] of Object.entries(variant.irai ?? {})) {
    for (const [scene, chapters] of Object.entries(scenes)) add(`IRAI:${job}:${scene}`, chapters);
  }
  for (const key of ["catchAll", "dayEventCondition", "iraiBlocked", "roomDescription", "update",
    "diaryExist", "diaryBeforeCheck", "diaryAfterCheck"] as const) {
    if (variant[key]) result.push({ ...variant[key], route: key });
  }
  if (variant.encounter) result.push({ ...variant.encounter, route: "ENCOUNTER" });
  if (variant.mark) result.push({ ...variant.mark, route: "MARK" });
  return result;
}

function support(family: KojoCapabilityFamily, name: string): Pick<CapabilityRow, "kojoNode" | "kojoVm" | "host" | "status"> {
  const nodeSyntax = new Set(["IF", "SIF", "ELSEIF", "ELSE", "ENDIF", "SELECTCASE", "CASE", "CASEELSE", "ENDSELECT", "FOR", "NEXT", "REPEAT", "REND", "WHILE", "WEND", "PRINTDATA", "PRINTDATAL", "PRINTDATAW", "PRINTDATADW", "DATAFORM", "ENDDATA", "PRINTBUTTON"]);
  if (family === "syntax") {
    const supported = nodeSyntax.has(name);
    return { kojoNode: supported ? "supported" : "unsupported", kojoVm: supported ? "supported" : "unsupported", host: "not-applicable", status: supported ? "KojoNode supported" : "unsupported" };
  }
  if (family === "state-read") return { kojoNode: "supported", kojoVm: "supported", host: "supported", status: "KojoNode supported" };
  if (family === "state-write") {
    const supported = !["ITEM", "SOURCE", "EQUIP", "STAIN", "TEQUIP", "EX", "NOWEX"].includes(name);
    return { kojoNode: supported ? "supported" : "unsupported", kojoVm: supported ? "supported" : "unsupported", host: "not-applicable", status: supported ? "KojoNode supported" : "unsupported" };
  }
  if (family === "call") return { kojoNode: "unsupported", kojoVm: "supported", host: "not-applicable", status: "KojoVM supported" };
  if (family === "pause") {
    const interactive = ["INPUT", "INPUTS", "ONEINPUT", "ONEINPUTS"].includes(name);
    return { kojoNode: interactive ? "supported" : "unsupported", kojoVm: interactive ? "supported" : "unsupported", host: "not-applicable", status: interactive ? "KojoNode supported" : "unsupported" };
  }
  if (family === "expression") {
    const supported = [
      "STRCOUNT", "RAND", "GETBIT", "INRANGE", "YOUBI_MATCH", "GET_MAPID", "IN_ROOM_NUMBER", "ROAD_TO", "OPENPLACE", "GET_CHARAHOME", "IS_DRUNK",
      // These map directly to typed parser values/predicates in both paths.
      "FIRSTTIME", "ONCE", "CHK_DATENOW", "GROUPMATCH", "BATHCHECK", "GET_TARGETNUM", "ALCOHOL_TASTE", "IN_HOME", "OUTROOF", "SHIRAHU", "OMANEKIBEYA",
    ].includes(name);
    return { kojoNode: supported ? "supported" : "unsupported", kojoVm: supported ? "supported" : "unsupported", host: "not-applicable", status: supported ? "KojoNode supported" : "unsupported" };
  }
  // Formatter tokens are host calls. Only the renderer's source-backed alias
  // set is safe today; an unknown token must remain fail-closed.
  const supported = ["CALLNAME", "MASTERNAME", "TARGETNAME", "SHOW_BOTTOM", "PANTSNAME", "TEXTR"].includes(name);
  return { kojoNode: supported ? "supported" : "unsupported", kojoVm: supported ? "supported" : "unsupported", host: supported ? "supported" : "unsupported", status: supported ? "host supported" : "unsupported" };
}

function markdown(rows: readonly CapabilityRow[], generatedAt: string): string {
  const body = rows.map((row) => `| ${row.family} | ${row.name} | ${row.characters} | ${row.routes} | ${row.kojoNode} | ${row.kojoVm} | ${row.host} | ${row.status} |`).join("\n");
  return `# Kojo capability inventory\n\nGenerated by \`build-kojo-capability-inventory\` from indexed personal-kojo functions. It reports source usage. A supported name covers specific argument shapes only. KojoVM is an offline compatibility reference. Player builds use KojoNode and typed host functions. \`unsupported\` means this matrix has no confirmed safe implementation; it must remain fail-closed.\n\nGenerated at: ${generatedAt}\n\n| Family | Capability | Characters | Routes | KojoNode | KojoVM | Host | Current status |\n|---|---|---:|---:|---|---|---|---|\n${body}\n`;
}

async function build(): Promise<{ json: string; markdown: string }> {
  const index = JSON.parse(await readFile(indexPath, "utf8")) as KojoIndex;
  // Like build-kojo-index: portable indices deliberately omit absolute paths.
  const flag = process.argv.indexOf("--project-root");
  const project = resolve((flag >= 0 ? process.argv[flag + 1] : undefined) ||
    process.env.ERA_TW_PROJECT_ROOT || index.projectRoot || resolve(root, "eratw-sub-modding-main"));
  const byCapability = new Map<string, { family: KojoCapabilityFamily; name: string; characters: Set<number>; routes: Set<string> }>();
  const fileFunctions = new Map<string, Map<string, readonly string[]>>();
  for (const [charaRaw, variants] of Object.entries(index.variants)) {
    const charaNum = Number(charaRaw);
    for (const variant of variants) for (const location of locations(variant)) {
      let functions = fileFunctions.get(location.filePath);
      if (!functions) {
        const text = await readErbText(resolve(project, "ERB", "口上・メッセージ関連", location.filePath));
        functions = new Map(extractFuncs(text).map((fn) => [canonical(fn.name), fn.body]));
        fileFunctions.set(location.filePath, functions);
      }
      const body = functions.get(canonical(location.funcName));
      if (!body) continue;
      for (const capability of catalogKojoSourceCapabilities(body)) {
        const key = `${capability.family}:${capability.name}`;
        const value = byCapability.get(key) ?? { ...capability, characters: new Set<number>(), routes: new Set<string>() };
        value.characters.add(charaNum);
        value.routes.add(`${charaNum}/${variant.variantCode ?? "0"}/${location.route}`);
        byCapability.set(key, value);
      }
    }
  }
  const rows: CapabilityRow[] = [...byCapability.values()].map((value) => ({
    family: value.family, name: value.name, characters: value.characters.size, routes: value.routes.size, ...support(value.family, value.name),
  })).sort((a, b) => b.characters - a.characters || b.routes - a.routes || a.family.localeCompare(b.family) || a.name.localeCompare(b.name));
  const generatedAt = new Date().toISOString();
  return {
    json: `${JSON.stringify({ generatedAt, scope: "all indexed personal-kojo functions", capabilities: rows }, null, 2)}\n`,
    markdown: markdown(rows, generatedAt),
  };
}

async function main(): Promise<void> {
  const report = await build();
  if (process.argv.includes("--check")) {
    const [existingJson, existingMarkdown] = await Promise.all([readFile(jsonPath, "utf8"), readFile(markdownPath, "utf8")]);
    // generatedAt is intentionally volatile; verify the substantive payload.
    const normalize = (value: string) => value.replace(/"generatedAt":\s*"[^"]+"/u, '"generatedAt":"<generated>"').replace(/Generated at: .*$/mu, "Generated at: <generated>");
    if (normalize(existingJson) !== normalize(report.json) || normalize(existingMarkdown) !== normalize(report.markdown)) throw new Error("KOJO-CAPABILITY-INVENTORY is stale; run build-kojo-capability-inventory");
    console.log(`validate-kojo-capability-inventory: ${JSON.parse(report.json).capabilities.length} capabilities`);
    return;
  }
  await Promise.all([writeFile(jsonPath, report.json, "utf8"), writeFile(markdownPath, report.markdown, "utf8")]);
  console.log(`build-kojo-capability-inventory: ${JSON.parse(report.json).capabilities.length} capabilities`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
