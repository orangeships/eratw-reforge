import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

type Classification = "ported" | "identity-adapted" | "restricted-replaced" | "dead/commented";

interface SourceSpec {
  id: string;
  relativePath: string;
  restricted: readonly [number, number][];
}

interface TextAtom {
  source: string;
  line: number;
  text: string;
  active: boolean;
  core: boolean;
  classification: Classification;
  replacement?: string;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const sources: readonly SourceSpec[] = [
  { id: "COMF633", relativePath: "eratw-sub-modding-main/ERB/コマンド関連/COMF/外出系/COMF633 積み石コンテスト.ERB", restricted: [[905, 1493], [2006, 2192]] },
  { id: "STONEBATTLE", relativePath: "eratw-sub-modding-main/ERB/コマンド関連/COMF/外出系/STONEBATTLE.ERB", restricted: [] },
  { id: "STONELEVEL", relativePath: "eratw-sub-modding-main/ERB/コマンド関連/COMF/外出系/STONELEVEL.ERB", restricted: [] },
  { id: "STONE_MIZUKOFACE", relativePath: "eratw-sub-modding-main/ERB/コマンド関連/COMF/外出系/STONE_MIZUKOFACE.ERB", restricted: [] },
] as const;

const outputJson = path.join(root, "modernization/docs/STONE-CONTEST-TEXT-COVERAGE.json");
const outputMd = path.join(root, "modernization/docs/STONE-CONTEST-TEXT-COVERAGE.md");

function isRestricted(spec: SourceSpec, line: number): boolean {
  return spec.restricted.some(([start, end]) => line >= start && line <= end);
}

function atomText(line: string): string | null {
  const trimmed = line.trim().replace(/^;+\s*/, "");
  const display = /(?:PRINT[A-Z]*|ASK_M|ASK_YN|COLORMESSAGE|RETURNF\s+")/i.test(trimmed);
  const continuation = /^(?:@?")/.test(trimmed);
  if (!display && !continuation) return null;
  const strings = [...trimmed.matchAll(/@?"((?:[^"\\]|\\.)*)"/g)].map((match) => match[1]!.trim()).filter(Boolean);
  if (strings.length > 0) return strings.join(" | ");
  const unquoted = trimmed.replace(/^.*?(?:PRINT[A-Z]*|COLORMESSAGE)\s*/i, "").trim();
  return unquoted || null;
}

function classify(spec: SourceSpec, line: number, text: string, active: boolean): Classification {
  if (!active) return "dead/commented";
  if (isRestricted(spec, line)) return "restricted-replaced";
  if (/水子|受付|STONE_UKETSUKE/.test(text)) return "identity-adapted";
  return "ported";
}

function extract(spec: SourceSpec): TextAtom[] {
  const lines = fs.readFileSync(path.join(root, spec.relativePath), "utf8").split(/\r?\n/);
  const atoms: TextAtom[] = [];
  let skipped = false;
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index]!;
    const trimmed = raw.trim();
    if (trimmed === "[SKIPSTART]") { skipped = true; continue; }
    if (trimmed === "[SKIPEND]") { skipped = false; continue; }
    const text = atomText(raw);
    if (!text) continue;
    const active = !skipped && !trimmed.startsWith(";");
    const line = index + 1;
    const classification = classify(spec, line, text, active);
    atoms.push({
      source: `${spec.relativePath}:${line}`,
      line,
      text,
      active,
      core: active && !isRestricted(spec, line),
      classification,
      ...(classification === "restricted-replaced" ? { replacement: "adult-resident relationship branch with explicit consent gates and non-explicit fade" } : {}),
    });
  }
  return atoms;
}

const atoms = sources.flatMap(extract);
const counts = Object.fromEntries((["ported", "identity-adapted", "restricted-replaced", "dead/commented"] as const).map((key) => [key, atoms.filter((atom) => atom.classification === key).length]));
const active = atoms.filter((atom) => atom.active);
const unclassified = atoms.filter((atom) => !atom.classification);
const invalidCore = atoms.filter((atom) => atom.core && atom.classification !== "ported" && atom.classification !== "identity-adapted");
const report = {
  schemaVersion: 1,
  commandNo: 633,
  sourceOwners: sources.map(({ id, relativePath }) => ({ id, relativePath })),
  policy: {
    classifications: ["ported", "identity-adapted", "restricted-replaced", "dead/commented"],
    restrictedReplacement: "The authored resident is internally adult. Relationship milestones require authoritative favor/trust and the overnight branch fades out without explicit content.",
  },
  summary: { atoms: atoms.length, active: active.length, core: atoms.filter((atom) => atom.core).length, unclassified: unclassified.length, invalidCore: invalidCore.length, counts },
  atoms,
};
const json = `${JSON.stringify(report, null, 2)}\n`;
const md = `# COM633 积石竞赛文本覆盖审计\n\n` +
  `- 上游文本原子：${atoms.length}\n- 活动文本：${active.length}\n- 核心比赛文本：${report.summary.core}\n- 未分类：${unclassified.length}\n- 核心非法分类：${invalidCore.length}\n\n` +
  `| 分类 | 数量 |\n|---|---:|\n${Object.entries(counts).map(([key, value]) => `| ${key} | ${value} |`).join("\n")}\n\n` +
  `受限后段统一替换为成年 authored resident 的关系支线；好感/信赖门槛来自 CharaSlot，留宿情节淡出，不迁移露骨内容。完整逐行目录见同名 JSON。\n`;

function check(file: string, expected: string): void {
  if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== expected) throw new Error(`${path.relative(root, file)} is stale; run build-stone-contest-text-audit`);
}

if (unclassified.length > 0 || invalidCore.length > 0) throw new Error(`stone contest text coverage failed: unclassified=${unclassified.length}, invalidCore=${invalidCore.length}`);
if (process.argv.includes("--check")) {
  check(outputJson, json);
  check(outputMd, md);
} else {
  fs.writeFileSync(outputJson, json, "utf8");
  fs.writeFileSync(outputMd, md, "utf8");
}
