/**
 * External portrait pack manifests.
 *
 * A pack is art that does NOT come from the upstream eraTW XML indexes: an
 * authored resident, a new artist's set, or anything a player drops in. Until
 * now the only way to add one was to hand-edit `CUSTOM_PORTRAIT_ASSETS` in
 * build-portraits.ts — five typed fields in a TypeScript source file, with no
 * validation. That made the feature impossible to use without touching code,
 * and it silently allowed two packs to claim the same output filename.
 *
 * A manifest lives in `user-assets/packs/*.json` and points at an image in
 * `user-assets/sheets/`. The generator registers the manifest's output name in
 * the same collision guard that protects upstream sheets, so packs and
 * upstream art share one injective output namespace.
 *
 * `rect` is optional: when omitted the whole image is used, which is the
 * common case for a single standalone portrait. That is read from the file
 * itself rather than typed by hand, so a wrong number can never be introduced
 * by editing the manifest.
 */

import { promises as fs } from "node:fs";
import * as path from "node:path";

/** One crop inside a sheet. `rect` is optional; omit it to use the whole image. */
export interface PackCrop {
  /** Image file name inside the pack's image directory. */
  image: string;
  /** [x, y, width, height]. Omit for a whole-image crop. */
  rect?: [number, number, number, number];
}

export interface PackSlot {
  clothed?: PackCrop;
  naked?: PackCrop;
  /** Expression name -> crop, e.g. "smile" / "angry". */
  variants?: Record<string, PackCrop>;
  /** Command number -> crop, e.g. 305. */
  commands?: Record<string, PackCrop>;
}

/**
 * One `replace portrait package` for one character. Package 0 (the default)
 * is not expressed here — it is the character's ordinary bundle entry.
 */
export interface PackEntry {
  /** Positive integer, matching upstream CFLAG:差し替え適用. */
  id: number;
  standing?: PackSlot;
  face?: PackSlot;
}

export interface PackManifest {
  /** Bundle key. `role:<name>` for an authored resident, or a numeric string. */
  key: string;
  /** Upstream-style sprite name, e.g. `立絵_服_通常_霖之助`. Used verbatim for
   *  the default clothed crop; the naked / variant / command names are derived
   *  from it, so it must follow `<basestyle>_<clothes>_<expression>_<tail>`. */
  sprite: string;
  /** Optional: internal expression key -> upstream token, e.g. {smile:"笑顔"}.
   *  Only affects the derived sprite NAME, which is what authored kojo look up. */
  expressionNames?: Record<string, string>;
  /** Standalone image for the default (package 0) slot. `rect` optional. */
  standing?: PackSlot;
  face?: PackSlot;
  /** Alternate packages. */
  packages?: PackEntry[];
}

export class PackManifestError extends Error {
  constructor(file: string, detail: string) {
    super(`portrait pack ${file}: ${detail}`);
    this.name = "PackManifestError";
  }
}

// ---------------------------------------------------------------------------
// Image dimensions
// ---------------------------------------------------------------------------

/**
 * Read a PNG / WebP / JPEG header and return {width, height}.
 *
 * `fs.stat().width` is not available in Node for WebP, and the project needs
 * real pixel sizes so a manifest can omit `rect` instead of hardcoding it.
 */
export async function readImageSize(file: string): Promise<{ width: number; height: number }> {
  const handle = await fs.open(file, "r");
  try {
    const head = Buffer.alloc(64);
    const { bytesRead } = await handle.read(head, 0, head.length, 0);
    if (bytesRead < 24) throw new Error("file is too small to be an image");

    // PNG: 89 50 4E 47 0D 0A 1A 0A, then an IHDR chunk whose payload starts
    // at byte 16 with two big-endian uint32s.
    if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
      return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
    }

    // WebP: "RIFF"...."WEBP", then a VP8 / VP8L / VP8X chunk.
    if (head.subarray(0, 4).toString("ascii") === "RIFF" && head.subarray(8, 12).toString("ascii") === "WEBP") {
      const chunk = head.subarray(12, 16).toString("ascii");
      if (chunk === "VP8 ") {
        // lossy: 3-byte frame tag, 3-byte start code, then 14-bit dimensions
        return { width: head.readUInt16LE(26) & 0x3fff, height: head.readUInt16LE(28) & 0x3fff };
      }
      if (chunk === "VP8L") {
        // lossless: signature byte 0x2F, then 14 bits width-1, 14 bits height-1
        const bits = head.readUInt32LE(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
      if (chunk === "VP8X") {
        // extended: 24-bit little-endian canvas size minus one, minus one
        const w = head[24] | (head[25] << 8) | (head[26] << 16);
        const h = head[27] | (head[28] << 8) | (head[29] << 16);
        return { width: w + 1, height: h + 1 };
      }
      throw new Error(`unsupported WebP chunk "${chunk}"`);
    }

    // JPEG: walk the marker chain to the first SOFn frame header. The chain can
    // start past the 64 bytes already read, so re-read the file head here.
    if (head[0] === 0xff && head[1] === 0xd8) {
      const buf = (await handle.readFile()).subarray(0, 65536);
      let offset = 2;
      while (offset + 9 < buf.length) {
        if (buf[offset] !== 0xff) { offset += 1; continue; }
        const marker = buf[offset + 1]!;
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
        const len = buf.readUInt16BE(offset + 2);
        const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
        if (isSof) return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
        offset += 2 + len;
      }
      throw new Error("no JPEG frame header found");
    }

    throw new Error("unrecognised image format (expected PNG, WebP or JPEG)");
  } finally {
    await handle.close();
  }
}

// ---------------------------------------------------------------------------
// Manifest loading
// ---------------------------------------------------------------------------

const isCrop = (value: unknown): value is PackCrop =>
  !!value && typeof value === "object" && typeof (value as PackCrop).image === "string";

function assertSlot(value: unknown, where: string): PackSlot {
  if (!isCrop(value) && typeof value === "object" && value !== null) {
    const slot = value as Record<string, unknown>;
    const out: PackSlot = {};
    if (slot.clothed !== undefined) {
      if (!isCrop(slot.clothed)) throw new PackManifestError(where, "clothed must be {image, rect?}");
      out.clothed = slot.clothed;
    }
    if (slot.naked !== undefined) {
      if (!isCrop(slot.naked)) throw new PackManifestError(where, "naked must be {image, rect?}");
      out.naked = slot.naked;
    }
    if (slot.variants !== undefined) {
      if (typeof slot.variants !== "object" || slot.variants === null) {
        throw new PackManifestError(where, "variants must be an object");
      }
      out.variants = {};
      for (const [name, crop] of Object.entries(slot.variants as Record<string, unknown>)) {
        if (!isCrop(crop)) throw new PackManifestError(where, `variants.${name} must be {image, rect?}`);
        out.variants[name] = crop;
      }
    }
    if (slot.commands !== undefined) {
      if (typeof slot.commands !== "object" || slot.commands === null) {
        throw new PackManifestError(where, "commands must be an object");
      }
      out.commands = {};
      for (const [no, crop] of Object.entries(slot.commands as Record<string, unknown>)) {
        if (!/^\d+$/.test(no)) throw new PackManifestError(where, `commands key "${no}" must be a command number`);
        if (!isCrop(crop)) throw new PackManifestError(where, `commands.${no} must be {image, rect?}`);
        out.commands[no] = crop;
      }
    }
    return out;
  }
  // A bare {image, rect?} is shorthand for the clothed slot.
  if (isCrop(value)) return { clothed: value };
  throw new PackManifestError(where, "slot must be a crop or a {clothed,naked,variants,commands} object");
}

/** Read and validate every `*.json` manifest in a directory. */
export async function loadPackManifests(dir: string): Promise<
  { file: string; manifest: PackManifest; imageDir: string }[]
> {
  let entries: string[];
  try {
    entries = (await fs.readdir(dir)).filter((f) => f.toLowerCase().endsWith(".json")).sort();
  } catch {
    return []; // no user packs yet — that is a valid state, not an error
  }
  const out: { file: string; manifest: PackManifest; imageDir: string }[] = [];
  for (const file of entries) {
    const full = path.join(dir, file);
    let raw: unknown;
    try {
      raw = JSON.parse(await fs.readFile(full, "utf-8"));
    } catch (e) {
      throw new PackManifestError(file, `not valid JSON — ${(e as Error).message}`);
    }
    const m = raw as Record<string, unknown>;
    if (!m || typeof m !== "object") throw new PackManifestError(file, "top level must be an object");
    if (typeof m.key !== "string" || !m.key) throw new PackManifestError(file, "`key` is required");
    if (typeof m.sprite !== "string" || !m.sprite) throw new PackManifestError(file, "`sprite` is required");
    if (/^\d+$/.test(m.key) === false && !m.key.startsWith("role:")) {
      throw new PackManifestError(file, '`key` must be a numeric character id or "role:<name>"');
    }

    const manifest: PackManifest = { key: m.key, sprite: m.sprite };
    if (m.expressionNames !== undefined) {
      if (typeof m.expressionNames !== "object" || m.expressionNames === null) {
        throw new PackManifestError(file, "`expressionNames` must be an object");
      }
      manifest.expressionNames = m.expressionNames as Record<string, string>;
    }
    if (m.standing !== undefined) manifest.standing = assertSlot(m.standing, `${file} standing`);
    if (m.face !== undefined) manifest.face = assertSlot(m.face, `${file} face`);
    if (m.packages !== undefined) {
      if (!Array.isArray(m.packages)) throw new PackManifestError(file, "`packages` must be an array");
      manifest.packages = m.packages.map((p, i) => {
        const where = `${file} packages[${i}]`;
        const entry = p as Record<string, unknown>;
        if (!Number.isInteger(entry?.id) || (entry!.id as number) <= 0) {
          throw new PackManifestError(where, "`id` must be a positive integer");
        }
        const out: PackEntry = { id: entry!.id as number };
        if (entry!.standing !== undefined) out.standing = assertSlot(entry!.standing, `${where}.standing`);
        if (entry!.face !== undefined) out.face = assertSlot(entry!.face, `${where}.face`);
        if (!out.standing && !out.face) throw new PackManifestError(where, "needs at least one of standing / face");
        return out;
      });
    }
    if (!manifest.standing && !manifest.face && !manifest.packages?.length) {
      throw new PackManifestError(file, "manifest declares no art (needs standing, face or packages)");
    }
    out.push({ file, manifest, imageDir: path.join(dir, "..", "sheets") });
  }
  return out;
}

/** Resolve a crop to a concrete rect, reading the image when `rect` is absent. */
export async function resolveCropRect(crop: PackCrop, imageDir: string): Promise<[number, number, number, number]> {
  if (crop.rect) {
    const [x, y, w, h] = crop.rect;
    if (![x, y, w, h].every((v) => Number.isFinite(v)) || w <= 0 || h <= 0) {
      throw new Error(`invalid rect [${crop.rect.join(",")}] for ${crop.image}`);
    }
    return [x, y, w, h];
  }
  const size = await readImageSize(path.join(imageDir, crop.image));
  return [0, 0, size.width, size.height];
}
