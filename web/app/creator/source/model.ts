/**
 * Pack model: turns a set of upstream ERB files into the thing the editor
 * actually works on — a *loadable kojo pack* (character + variant + signature)
 * with addressable entries.
 *
 * The pack identity matters because it decides what a correct export looks
 * like: `@M_KOJO_K{chara}_{variant}` is the registration function, and every
 * other function in the pack is namespaced by the same signature.
 */
import { scanKojoSource, type Anchor, type KojoSourceFile } from "#kojo-source";
import { classifyEntry, type KojoEntry } from "./entries.js";

export interface LoadedFile {
  /** Path relative to the character directory. */
  file: string;
  encoding: string;
  originalBytes?: Uint8Array;
  scanned: KojoSourceFile;
}

export interface PackEntry extends KojoEntry {
  file: string;
  declLine: number;
  /** Anchors in the function body, in source order. */
  anchors: Anchor[];
}

export interface PackIdentity {
  characterNum: number | null;
  variant: string | null;
  signature: string | null;
  /** Characters parsed per file, for diagnostics in the UI. */
  notes: string[];
}

export interface KojoPack {
  identity: PackIdentity;
  files: LoadedFile[];
  entries: PackEntry[];
}

const VARIANT = /^M_KOJO_K(\d+)_([A-Za-z0-9_]+)$/;
/** Signature sits in slot 2 of `M_KOJO_{signature}_{CATEGORY}_K{n}_…`. */
const SIGNATURE = /^M_KOJO_(\S+?)_(?:FLAGSETTING|COLOR)_K\d+$/;

export function inferIdentity(files: readonly LoadedFile[]): PackIdentity {
  const notes: string[] = [];
  let characterNum: number | null = null;
  let variant: string | null = null;
  let signature: string | null = null;

  for (const item of files) {
    for (const fn of item.scanned.functions) {
      const variantMatch = VARIANT.exec(fn.name);
      if (variantMatch) {
        const found = Number(variantMatch[1]);
        const value = variantMatch[2]!;
        if (characterNum !== null && characterNum !== found) notes.push(`${item.file}: 角色号 ${found} 与 ${characterNum} 冲突`);
        if (variant !== null && variant !== value) notes.push(`${item.file}: 版本号 ${value} 与 ${variant} 冲突`);
        characterNum ??= found;
        variant ??= value;
      }
      const charMatch = /^M_KOJO_.*?_K(\d+)(?:_|$)/.exec(fn.name);
      if (charMatch) {
        const found = Number(charMatch[1]);
        if (characterNum !== null && characterNum !== found) notes.push(`${item.file}: 角色号 ${found} 与 ${characterNum} 冲突`);
        characterNum ??= found;
      }
      const signatureMatch = SIGNATURE.exec(fn.name);
      if (signatureMatch) {
        const found = signatureMatch[1]!;
        if (signature !== null && signature !== found) notes.push(`${item.file}: 签名 ${found} 与 ${signature} 冲突`);
        signature ??= found;
      }
    }
  }
  // Base-game editions ship without a registration function; they override the
  // default variant, so a missing variant is a fact to report, not an error.
  if (!variant) notes.push("没有 @M_KOJO_K{角色}_{版本} 注册函数：这是覆盖默认版本的基础口上（导出时按覆盖处理）");
  if (!signature) notes.push("没有 FLAGSETTING/COLOR 函数：签名无法推断，导出前需要确认");
  return { characterNum, variant, signature, notes };
}

/** Entries are derived from the loaded files, so re-deriving them after an
 *  edit replay is what makes changes visible in the navigation. */
export function buildEntries(files: readonly LoadedFile[]): PackEntry[] {
  const entries: PackEntry[] = [];
  for (const item of files) {
    const anchorById = new Map(item.scanned.anchors.map(anchor => [anchor.id, anchor]));
    for (const fn of item.scanned.functions) {
      const classified = classifyEntry(fn.name);
      const anchors = fn.anchorIds.map(id => anchorById.get(id)).filter((anchor): anchor is Anchor => Boolean(anchor));
      entries.push({ ...classified, file: item.file, declLine: fn.declLine, anchors });
    }
  }
  // Pack-level functions sort last; entries keep source order inside a group.
  entries.sort((a, b) => Number(a.packMeta) - Number(b.packMeta) || a.file.localeCompare(b.file) || a.declLine - b.declLine);
  return entries;
}

export function buildPack(files: readonly LoadedFile[]): KojoPack {
  return { identity: inferIdentity(files), files: [...files], entries: buildEntries(files) };
}

/** Pair replayed (edited) files with a pack's identity. */
export function rebuildPack(pack: KojoPack, files: readonly LoadedFile[]): KojoPack {
  return { identity: pack.identity, files: [...files], entries: buildEntries(files) };
}

export interface EntryGroup {
  category: string;
  entries: PackEntry[];
}

/** Group entries by category, preserving the pack's own category order. */
export function groupEntries(entries: readonly PackEntry[]): EntryGroup[] {
  const groups = new Map<string, PackEntry[]>();
  for (const entry of entries) groups.set(entry.category, [...(groups.get(entry.category) ?? []), entry]);
  const order = ["COMMAND", "SCOM", "ENCOUNTER", "EVENT", "SP_EVENT", "COUNTER", "DAILY", "DIARY", "GIFT", "IRAI", "PALAM", "MARK", "SUCCESS", "PERMISSION", "ENDING"];
  return [...groups.entries()]
    .sort((a, b) => {
      const left = order.indexOf(a[0]);
      const right = order.indexOf(b[0]);
      if (left === -1 && right === -1) return a[0].localeCompare(b[0]);
      if (left === -1) return 1;
      if (right === -1) return -1;
      return left - right;
    })
    .map(([category, list]) => ({ category, entries: list }));
}

export function loadFile(file: string, text: string, encoding: string, originalBytes?: Uint8Array): LoadedFile {
  return { file, encoding, originalBytes, scanned: scanKojoSource(file, text, encoding) };
}

/** Byte size of a loaded file's rendered text, for the file list. */
export function fileLineCount(loaded: LoadedFile): number {
  return loaded.scanned.lines.length;
}
