/** One decoder for the index, build, local cache and Worker. A text-only
 * reader (e.g. a fixture) can still verify the normalized content hash. */
export interface KojoSourceFile {
  text: string;
  lines?: readonly string[];
  byteFingerprint?: string;
  readonly fingerprint?: string;
}

export function stableSourceFingerprint(input: string | Uint8Array): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= typeof input === "string" ? input.charCodeAt(i) : input[i]!;
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** Same fallback order as the studio. An explicit author encoding overrides
 * detection for streams valid in more than one legacy encoding. */
export function decodeKojoFile(bytes: Uint8Array, encoding?: string): KojoSourceFile {
  const bom = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
    : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be"
    : bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? "utf-8" : undefined;
  const encodings = bom || encoding ? [bom ?? encoding!] : ["utf-8", "shift_jis", "gb18030"];
  for (const candidate of encodings) {
    try {
      const text = new TextDecoder(candidate, { fatal: true }).decode(bytes);
      return { text, byteFingerprint: stableSourceFingerprint(bytes) };
    } catch { /* Try the next allowed encoding. */ }
  }
  throw new Error("unsupported personal kojo source encoding");
}

export function sourceVersion(source: KojoSourceFile): string {
  const textHash = source.fingerprint ?? stableSourceFingerprint(source.text);
  return source.byteFingerprint ? textHash + ":" + source.byteFingerprint : textHash;
}

export function isStudioKojoExport(lines: readonly string[]): boolean {
  return lines.slice(0, 8).some(line => /^;\s*口上工作台导出\s*\//.test(line));
}

/** Read a validated Studio snapshot through the ordinary byte decoder. */
export function decodeStudioSnapshot(encoded: string): KojoSourceFile {
  return decodeKojoFile(Uint8Array.from(atob(encoded), char => char.charCodeAt(0)));
}

export function matchesSource(source: KojoSourceFile, expected?: string): boolean {
  // Before byte tracking, the shipped index contained just the text hash.
  // Other revision IDs belong to the injecting host, not this file format.
  if (!expected || !/^[\da-f]{8}(?::[\da-f]{8})?$/i.test(expected)) return true;
  const [textHash, byteHash] = expected.split(":");
  return (!byteHash || !source.byteFingerprint || source.byteFingerprint === byteHash)
    && (source.fingerprint ?? stableSourceFingerprint(source.text)) === textHash;
}

export function checkedKojoPath(path: string): string {
  if (!path || /[\0:]|%(?:2e|2f|5c)/i.test(path) ||
      path.split(/[\\/]/).some(part => !part || /^\.\.?\s*$/.test(part))) {
    throw new Error("invalid relative kojo source path");
  }
  return path;
}
