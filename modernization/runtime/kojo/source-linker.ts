import { extractFuncs, kojoFunctionName, type ExtractedFunc } from "../../importer/kojo/extractor.js";
import type { FuncLocation } from "./types.js";

export interface KojoVariantSource {
  relPath: string;
  lines: readonly string[];
  contentFingerprint: string;
}

interface SourceDefinition {
  filePath: string;
  fn: ExtractedFunc;
}

export function canonicalKojoName(name: string): string {
  return (kojoFunctionName(name.startsWith("@") ? name : "@" + name) ?? "").toUpperCase();
}

/** Skip disabled declarations without moving the following line numbers. */
export function activeKojoLines(lines: readonly string[]): readonly string[] {
  let depth = 0;
  let output: string[] | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trimStart();
    if (/^\[SKIPSTART\]/i.test(line)) depth++;
    if (!depth) continue;
    (output ??= lines.slice())[i] = "";
    if (/^\[SKIPEND\]/i.test(line)) depth--;
  }
  return output ?? lines;
}

/** Inputs MUST be the files belonging to one variant. Keep all definitions
 * so neither file ordering nor a duplicate in one file can choose a winner. */
export function buildKojoCallIndex(files: Iterable<readonly [string, readonly string[]]>, linked = true) {
  const definitions = new Map<string, SourceDefinition[]>();
  for (const [filePath, lines] of files) {
    for (const fn of extractFuncs(activeKojoLines(lines).join("\n"), { linked })) {
      const key = canonicalKojoName(fn.name);
      const matches = definitions.get(key) ?? [];
      matches.push({ filePath, fn });
      definitions.set(key, matches);
    }
  }
  return definitions;
}

type Root = Pick<FuncLocation, "filePath" | "funcName" | "strictCalls" | "callLinks" | "linkedHelpers">;
interface LinkVariant {
  variantCode: string;
  resultsSuffix: string;
  files: string[];
  commands: Record<string, Root>;
  events?: Record<string, Root>;
  spEvents?: Record<string, Root>;
  minigames?: Record<string, Root>;
  encounter?: Root;
  catchAll?: Root;
}

/** Do not infer ownership from file names or neighbouring folders. A file
 * without a standard route can still declare a function with the pack's
 * dispatcher suffix and character ID (e.g. Yuuka's EXTARSOURCE hook). */
function ownerOf(file: KojoVariantSource, charaNum: number, variants: readonly LinkVariant[]) {
  const owners = new Set(variants.filter(v => v.files.includes(file.relPath)));
  // The K68 dispatcher and its PRINTL-only drawings have no KOJO header.
  // Keep this one reviewed library in its own pack and directory.
  if (charaNum === 68 && file.relPath.endsWith("/M_KOJO_K68_2_字符画.ERB") &&
      file.lines.some(line => line.trim() === "@yuka_AA(ARGS,ARG = 1)")) {
    const folder = file.relPath.slice(0, file.relPath.lastIndexOf("/"));
    for (const variant of variants) {
      if (variant.resultsSuffix === "_幽香南风天" &&
          variant.files.some(path => path.slice(0, path.lastIndexOf("/")) === folder)) owners.add(variant);
    }
  }
  const ownerToken = new RegExp("_K" + charaNum + "(?:_|$)", "i");
  for (const line of activeKojoLines(file.lines)) {
    if (!line.trimStart().startsWith("@")) continue;
    const name = kojoFunctionName(line);
    if (!name || !ownerToken.test(name)) continue;
    for (const variant of variants) {
      if (variant.resultsSuffix && name.toUpperCase().startsWith("M_KOJO" + variant.resultsSuffix.toUpperCase() + "_")) {
        owners.add(variant);
      }
    }
  }
  return owners.size === 1 ? owners.values().next().value : undefined;
}

/** Locate only static CALL targets. Keep both candidate files on ambiguity
 * so that the compiler can reject the call on the selected path. */
export function kojoCallDependencies(root: Root, definitions: ReturnType<typeof buildKojoCallIndex>) {
  const pending = [canonicalKojoName(root.funcName)];
  const seen = new Set<string>();
  const files = new Set<string>();
  while (pending.length) {
    const name = pending.pop()!;
    if (seen.has(name)) continue;
    seen.add(name);
    for (const { filePath, fn } of definitions.get(name) ?? []) {
      if (filePath !== root.filePath) files.add(filePath);
      for (const line of fn.body) {
        const call = /^CALL\s+([^\s(,;]+)/i.exec(line);
        if (call) {
          const key = canonicalKojoName(call[1]!);
          if (!root.linkedHelpers || name !== canonicalKojoName(root.funcName) || root.linkedHelpers.includes(key)) pending.push(key);
        }
        for (const match of line.matchAll(/([\p{L}_][\p{L}\p{N}_]*)\s*\(/gu)) {
          const key = canonicalKojoName(match[1]!);
          if (definitions.get(key)?.some(d => d.fn.body.some(code => /^#FUNCTION\b/i.test(code)))) pending.push(key);
        }
      }
    }
  }
  return files;
}

/** Reviewed leaf procedures. The parent may still include unrelated
 * presentation helpers, so linking a leaf does not opt the whole caller
 * into strict execution. Helper bodies themselves always compile strictly. */
function reviewedHelpers(charaNum: number, variant: LinkVariant): Set<string> {
  const owner = variant.resultsSuffix;
  if ((charaNum === 14 && owner === "_破空自制") || ([70, 83, 111].includes(charaNum) && owner === "")) {
    return new Set(["M_KOJO" + owner.toUpperCase() + "_DIARYSETTING_K" + charaNum]);
  }
  if (charaNum === 68 && owner === "_幽香南风天") {
    return new Set(["1001JIA", "1001JIAN", "1103JIA", "1103JIAN", "1301JIA", "EVENT1", "EVENT2"]
      .map(name => "YUKA_SW_" + name));
  }
  return new Set();
}

/** Existing unreviewed entry points retain their old rendering behavior.
 * The audit can opt into compiling any variant without publishing it. */
export function linkKojoVariantSources(
  charaNum: number,
  variants: readonly LinkVariant[],
  files: readonly KojoVariantSource[],
): void {
  const owners = new Map(files.map(file => [file.relPath, ownerOf(file, charaNum, variants)]));
  for (const variant of variants) {
    const owned = files.filter(file => owners.get(file.relPath) === variant);
    variant.files = [...new Set([...variant.files, ...owned.map(f => f.relPath)])].sort();
    const roots = [...Object.values(variant.commands), variant.encounter, variant.catchAll].filter(loc => loc?.strictCalls);
    if (charaNum === 68 && variant.variantCode === "1" && variant.resultsSuffix === "_幽香南风天") {
      for (const id of [300, 301, 302, 333, 352, 356, 410, 411, 414, 604]) roots.push(variant.commands["COM:" + id]);
      for (const id of [12, 17, 29, 31]) roots.push(variant.events?.["EVENT:" + id]);
      roots.push(variant.spEvents?.["SP_EVENT:2"], variant.minigames?.DANMAKU);
    }
    const helpers = reviewedHelpers(charaNum, variant);
    if (!roots.length && !helpers.size) continue;
    const definitions = buildKojoCallIndex(owned.map(f => [f.relPath, f.lines] as const));
    if (helpers.size) {
      for (const root of [...Object.values(variant.commands), ...Object.values(variant.events ?? {})]) {
        if (roots.includes(root)) continue;
        // Only the reviewed fixed-page commands are enabled. K83 also
        // defines event-only exclusion logic for pages 43 and 44.
        if (charaNum === 83 && root !== variant.commands["COM:405"] && root !== variant.commands["COM:352"]) continue;
        if (charaNum === 111 && root !== variant.commands["COM:414"]) continue;
        const callers = definitions.get(canonicalKojoName(root.funcName));
        if (callers?.length !== 1 || callers[0]?.filePath !== root.filePath) continue;
        const permitted = new Set<string>();
        for (const line of callers[0].fn.body) {
          const call = /^CALL\s+([^\s(,;]+)/i.exec(line);
          if (call) {
            const name = canonicalKojoName(call[1]!);
            if (helpers.has(name)) permitted.add(name);
          }
        }
        if (permitted.size) {
          root.linkedHelpers = [...permitted].sort();
          roots.push(root);
        }
      }
    }
    const fingerprints = new Map(owned.map(f => [f.relPath, f.contentFingerprint]));
    for (const root of roots) {
      if (!root) continue;
      root.strictCalls = !root.linkedHelpers;
      root.callLinks = Object.fromEntries([...kojoCallDependencies(root, definitions)]
        .sort().map(file => [file, fingerprints.get(file)!]));
    }
  }
}
