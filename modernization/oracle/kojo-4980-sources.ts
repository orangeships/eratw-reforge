import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { decodeKojoFile } from "../runtime/kojo/source-file.js";
import type { FuncLocation, KojoCommandIndex, KojoNode } from "../runtime/kojo/types.js";

export interface DirectCall { line: number; op: string; name: string | null }
export interface Declaration {
  path: string;
  name: string;
  line: number;
  write: boolean;
  interaction: boolean;
  calls: DirectCall[];
}

// Source-risk markers, not execution claims. Keep the original risk sample
// separate from new links, which can change an auxiliary file's ownership.
const WRITE = /^(?:(?:C?FLAG|TFLAG|TCVAR|CSTR|EXP|MARK|ABL|TALENT|BASE|MAXBASE|PALAM|MONEY|ITEM|JUEL|EX|EQUIP|STAIN|TEQUIP|CUP|CDOWN|SOURCE|NOWEX|TIME|DIARY|MAX_DIARY_PAGE|PAGESET|DOWNBASE|SAVESTR|DAY|RELATION|GOTJUEL|ISASSI|UP|DOWN|TRAINNAME|LOSEBASE|PALAMLV|GLOBAL|GLOBALS)(?=[:\s+\-=])[^=]*?(?:(?<![!<>=])=(?!=)|\+\+|--)|(?:VARSET|CVARSET|ADDCHARA|DELCHARA|ADDCOOPYCHARA|ADDDEFCHARA|SWAPCHARA|RESETDATA|RESET_STAIN|RESETBASE|SETBIT|CLEARBIT|INVERTBIT|SAVEGAME|LOADGAME|SAVEDATA|BEGIN|TIMES|SAVEGLOBAL)\b)/i;
const INTERACTION = /^(?:(?:ONE|T|TONE)?INPUT\w*|ASK[_A-Z]*|WAIT\w*|AWAIT|PRINTBUTTON\w*)\b/i;
const OPEN = /^(?:IF|SELECTCASE|WHILE|DO|REPEAT|FOR|TRYCALLC|TRYCALLFORMC)$/;
const CLOSE = /^(?:ENDIF|ENDSELECT|WEND|LOOP|REND|NEXT|ENDCATCH)$/;
const STOP = /^(?:RETURN|RETURNF|RETURNFORM|JUMP|JUMPFORM|GOTO|GOTOFORM|THROW|QUIT|BREAK|CONTINUE|RESTART)$/;
const CALL = /^(?:(?:TRY)?C?CALL(?:F|FORM)?C?|(?:TRY)?C?JUMP(?:FORM)?)$/;

/** Lexical audit only. Skip disabled/commented blocks, literal-false branches
 * and simple tails following an unconditional exit. Never execute a source. */
export function scanPersonalSource(path: string, text: string) {
  const functions = new Map<number, Declaration>();
  const skipped = new Set<number>();
  let skipDepth = 0, live = true, fn: Declaration | undefined;
  let condition: boolean | undefined;
  const stack: boolean[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = i + 1;
    const code = lines[i].split(";", 1)[0].trim();
    if (!code) continue;
    if (code.startsWith("[")) {
      if (/^\[\s*(?:SKIPSTART|IF(?:_DEBUG|_NDEBUG|DEF|NDEF)?)\b/i.test(code)) skipDepth++;
      if (/^\[\s*(?:SKIPEND|ENDIF)\b/i.test(code)) skipDepth = Math.max(0, skipDepth - 1);
      continue;
    }
    if (code.startsWith("@")) {
      fn = undefined;
      stack.length = 0;
      live = true;
      condition = undefined;
      if (skipDepth) { skipped.add(line); continue; }
      const name = /^@([^\s(,;]+)/.exec(code)?.[1].toUpperCase();
      if (name) {
        fn = { path, line, name, write: false, interaction: false, calls: [] };
        functions.set(line, fn);
      }
      continue;
    }
    if (skipDepth || !fn || code.startsWith("#")) continue;
    if (code.startsWith("$")) { live = true; condition = undefined; continue; }
    const op = code.split(/\s/, 1)[0].toUpperCase();
    if (OPEN.test(op)) {
      stack.push(live);
      if (/^(?:IF|WHILE|REPEAT)\s+\(?0\)?$/i.test(code)) live = false;
    } else if (/^(?:ELSE|ELSEIF|CASE|CASEELSE|CATCH)$/.test(op)) {
      live = stack.at(-1) ?? live;
      if (/^ELSEIF\s+\(?0\)?$/i.test(code)) live = false;
    } else if (CLOSE.test(op)) live = stack.pop() ?? live;
    if (op === "SIF") { condition = !/^SIF\s+\(?0\)?$/i.test(code); continue; }
    if (live && condition !== false) {
      fn.interaction ||= INTERACTION.test(code);
      fn.write ||= WRITE.test(code);
      if (CALL.test(op)) {
        const literal = /^\S+\s+([\p{L}\p{N}_\[\]ー々]+)(?=\s*(?:,|\(|$))/u.exec(code)?.[1];
        fn.calls.push({ op, line, name: literal?.toUpperCase() ?? null });
      }
    }
    if (condition === undefined && STOP.test(op)) live = false;
    condition = undefined;
  }
  return { functions, skipped };
}

export async function scanPersonalLibrary(upstream: string) {
  const root = join(upstream, "ERB", "口上・メッセージ関連");
  const files = new Map<string, ReturnType<typeof scanPersonalSource>>();
  const names = new Map<string, Declaration | null>();
  let declarations = 0;
  async function visit(dir: string) {
    for (const item of readdirSync(join(root, dir), { withFileTypes: true })) {
      const path = dir + "/" + item.name;
      if (item.isDirectory()) await visit(path);
      else if (item.isFile() && /\.erb$/i.test(item.name)) {
        const file = scanPersonalSource(path, decodeKojoFile(readFileSync(join(root, path))).text);
        files.set(path, file);
        for (const fn of file.functions.values()) {
          declarations++;
          names.set(fn.name, names.has(fn.name) ? null : fn);
        }
      }
    }
  }
  await visit("個人口上");
  return { files, names, declarations };
}

export function callsInRoute(library: Awaited<ReturnType<typeof scanPersonalLibrary>>, loc: FuncLocation) {
  const source = library.files.get(loc.filePath);
  const fn = source?.functions.get(loc.lineStart);
  if (source?.skipped.has(loc.lineStart)) return { origin: "disabled", calls: [] } as const;
  if (!fn || fn.name !== loc.funcName.replace(/^@/, "").split("(")[0].toUpperCase()) {
    return { origin: "location-mismatch", calls: [] } as const;
  }
  const start = "sceneLineStart" in loc ? Number(loc.sceneLineStart) : loc.lineStart;
  const end = "sceneLineEnd" in loc ? Number(loc.sceneLineEnd) - 1 : loc.lineEnd;
  return { origin: "active", calls: fn.calls.filter(call => call.line >= start && call.line <= end) } as const;
}

export function ownership(index: KojoCommandIndex) {
  const files = new Map<string, Set<string>>(), directories = new Map<string, Set<string>>();
  const directory = (path: string) => path.slice(0, path.lastIndexOf("/"));
  for (const [id, variants] of Object.entries(index.variants)) {
    for (const variant of variants) for (const path of variant.files) {
      const key = "K" + id + "/" + (variant.variantCode || "0");
      const dir = directory(path);
      files.set(path, (files.get(path) ?? new Set()).add(key));
      directories.set(dir, (directories.get(dir) ?? new Set()).add(key));
    }
  }
  const exclusive = (set: Set<string> | undefined, uid: string) => set?.size === 1 && set.has(uid);
  return (uid: string, path: string, target: Declaration | null | undefined) => {
    if (target === null) return "ambiguous";
    if (!target) return "outside-personal-or-missing";
    if (target.path === path) return "same-file";
    if (target.path.split("/")[1] !== path.split("/")[1]) return "different-owner";
    if (!exclusive(files.get(path), uid)) return "shared-origin";
    if (exclusive(files.get(target.path), uid)) return "strict";
    if (files.has(target.path)) return "other-or-shared-variant";
    if (target.path.split("/").length >= 4 && exclusive(directories.get(directory(target.path)), uid)) {
      return "directory-candidate";
    }
    return "unassigned";
  };
}

/** Freeze regression membership using the pre-linker index. Do not recompute
 * the baseline from an index in which new helper files have changed owners. */
export function cohortFromIndex(
  index: KojoCommandIndex, roster: Set<number>, library: Awaited<ReturnType<typeof scanPersonalLibrary>>,
) {
  const owner = ownership(index);
  const strict = new Set<string>(), expanded = new Set<string>();
  let strictSites = 0, expandedSites = 0;
  for (const [id, variants] of Object.entries(index.variants)) {
    if (!roster.has(Number(id))) continue;
    for (const variant of variants) {
      const uid = "K" + id + "/" + (variant.variantCode || "0");
      for (const [key, loc] of Object.entries({ ...variant.commands, ...variant.events })) {
        for (const call of callsInRoute(library, loc).calls) {
          if (call.op !== "CALL" || !call.name) continue;
          const target = library.names.get(call.name);
          const scope = owner(uid, loc.filePath, target);
          if (scope !== "strict" && scope !== "directory-candidate") continue;
          if (scope === "strict") strictSites++;
          expandedSites++;
          if (!target?.write && !target?.interaction) continue;
          if (scope === "strict") strict.add(uid + "/" + key);
          expanded.add(uid + "/" + key);
        }
      }
    }
  }
  return { strictSites, expandedSites, strict: [...strict].sort(), expanded: [...expanded].sort() };
}

/** Count direct frame nodes only. A same-name nested call in a child frame
 * must not mask a missing direct caller. Legacy host lowering is separate. */
export function generatedCalls(root?: KojoNode) {
  const framed = new Map<string, number>(), rejected = new Map<string, number>();
  function visit(value: unknown) {
    if (!value || typeof value !== "object") return;
    const node = value as KojoNode;
    if (node.type === "call") {
      const name = node.name.toUpperCase().replace(/^@/, "");
      framed.set(name, (framed.get(name) ?? 0) + 1);
    } else if (node.type === "unsupported-effect") {
      const name = /^CALL\s+([^\s(,]+)/i.exec(node.raw)?.[1].toUpperCase();
      if (name) rejected.set(name, (rejected.get(name) ?? 0) + 1);
    } else if (node.type !== "lines") Object.values(value).forEach(visit);
  }
  visit(root);
  return (name: string) => {
    for (const [kind, counts] of [["frame", framed], ["rejected", rejected]] as const) {
      const remaining = counts.get(name) ?? 0;
      if (remaining > 0) { counts.set(name, remaining - 1); return kind; }
    }
    return "no-frame-evidence";
  };
}
