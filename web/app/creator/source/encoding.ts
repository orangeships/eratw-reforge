/** Browser-safe legacy encoding via the platform's decoder tables. Only edited
 * lines are encoded; untouched byte slices (including CP932 aliases) survive. */
const tables = new Map<string, Map<string, number[]>>();

function legacyTable(encoding: string): Map<string, number[]> {
  const cached = tables.get(encoding);
  if (cached) return cached;
  const decoder = new TextDecoder(encoding, { fatal: true, ignoreBOM: true });
  const table = new Map<string, number[]>();
  const add = (bytes: number[]) => {
    try {
      const value = decoder.decode(new Uint8Array(bytes));
      if ([...value].length === 1 && !table.has(value)) table.set(value, bytes);
    } catch { /* invalid sequence */ }
  };
  for (let byte = 0; byte <= 255; byte++) add([byte]);
  for (let lead = 0x81; lead <= 0xfe; lead++) {
    if (encoding === "shift_jis" && !(lead <= 0x9f || lead >= 0xe0 && lead <= 0xfc)) continue;
    for (let trail = 0x40; trail <= (encoding === "shift_jis" ? 0xfc : 0xfe); trail++) add([lead, trail]);
  }
  tables.set(encoding, table);
  return table;
}

function gbBytes(pointer: number): number[] {
  return [Math.floor(pointer / 12600) + 0x81, Math.floor(pointer / 1260) % 10 + 0x30, Math.floor(pointer / 10) % 126 + 0x81, pointer % 10 + 0x30];
}

export function encodeErb(text: string, encoding: string): Uint8Array {
  if (encoding === "utf-8") return new TextEncoder().encode(text);
  if (encoding !== "shift_jis" && encoding !== "gb18030") throw new Error(`不支持回写编码 ${encoding}`);
  const table = legacyTable(encoding);
  const decoder = new TextDecoder(encoding, { fatal: true, ignoreBOM: true });
  const bytes: number[] = [];
  for (const char of text) {
    let sequence = table.get(char);
    if (!sequence && encoding === "gb18030") {
      const code = char.codePointAt(0)!;
      if (code >= 0x10000) sequence = gbBytes(189000 + code - 0x10000);
      else {
        // The BMP four-byte ranges are monotonic; two-byte characters were
        // already found in the reverse table above.
        let lo = 0, hi = 39419;
        while (lo <= hi) {
          const mid = (lo + hi) >>> 1;
          const candidate = gbBytes(mid);
          const decoded = decoder.decode(new Uint8Array(candidate)).codePointAt(0)!;
          if (decoded === code) { sequence = candidate; break; }
          if (decoded < code) lo = mid + 1; else hi = mid - 1;
        }
      }
    }
    if (!sequence || decoder.decode(new Uint8Array(sequence)) !== char) throw new Error(`字符「${char}」不能用 ${encoding} 保存`);
    bytes.push(...sequence);
  }
  return new Uint8Array(bytes);
}

export function byteLines(bytes: Uint8Array): Uint8Array[] {
  const lines: Uint8Array[] = [];
  let start = 0;
  for (let index = 0; index < bytes.length; index++) {
    if (bytes[index] === 10) { lines.push(bytes.slice(start, index + 1)); start = index + 1; }
  }
  if (start < bytes.length) lines.push(bytes.slice(start));
  return lines;
}

export function joinBytes(chunks: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}
