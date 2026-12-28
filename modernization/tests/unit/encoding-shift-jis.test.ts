import { describe, it, expect } from "vitest";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { readXmlText } from "../../importer/encoding/read-text.js";

/**
 * Tests for the new XML-specific path of read-text.ts.
 *
 * readXmlText has three branches:
 *   1. BOM-based decoding (utf-8 / utf-16le / utf-16be)
 *   2. `<?xml ... encoding="..."?>` declaration
 *   3. No BOM + no declaration → try utf-8, fall back to shift_jis
 *
 * The CSV-only behaviors (readCsvText rejecting UTF-16) are covered by
 * encoding.test.ts. Here we focus on the XML permissiveness + Shift-JIS
 * fallback that mkResourceXml.py hints at.
 */

async function writeTmp(name: string, bytes: Buffer | string): Promise<string> {
  const p = path.join(tmpdir(), `read-xml-test-${Date.now()}-${name}`);
  await fs.writeFile(p, bytes);
  return p;
}

describe("encoding/read-text readXmlText", () => {
  it("strips a UTF-8 BOM and decodes the rest as UTF-8", async () => {
    const body = Buffer.from("<?xml version='1.0'?><root>日本語</root>", "utf-8");
    const p = await writeTmp("utf8-bom", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), body]));
    try {
      const text = await readXmlText(p);
      expect(text.charCodeAt(0)).not.toBe(0xfeff);
      expect(text).toContain("日本語");
    } finally {
      await fs.unlink(p).catch(() => {});
    }
  });

  it("decodes a UTF-16 LE BOM as UTF-16 LE", async () => {
    const body = Buffer.from("<?xml version='1.0'?><root>日本語</root>", "utf-16le");
    const p = await writeTmp("utf16-bom", Buffer.concat([Buffer.from([0xff, 0xfe]), body]));
    try {
      const text = await readXmlText(p);
      expect(text).toContain("日本語");
    } finally {
      await fs.unlink(p).catch(() => {});
    }
  });

  it("honors an explicit encoding='utf-8' declaration (with underscore variant)", async () => {
    const xml = "<?xml version='1.0' encoding='utf_8'?><root>日本語</root>";
    const p = await writeTmp("decl-utf8", xml);
    try {
      const text = await readXmlText(p);
      expect(text).toContain("日本語");
    } finally {
      await fs.unlink(p).catch(() => {});
    }
  });

  it("honors an explicit encoding='shift_jis' declaration", async () => {
    // 「日本語」 in Shift-JIS
    const sj = Buffer.from([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea]);
    const decl = Buffer.from("<?xml version='1.0' encoding='shift_jis'?><root>", "ascii");
    const close = Buffer.from("</root>", "ascii");
    const p = await writeTmp("decl-sjis", Buffer.concat([decl, sj, close]));
    try {
      const text = await readXmlText(p);
      expect(text).toContain("日本語");
    } finally {
      await fs.unlink(p).catch(() => {});
    }
  });

  it("falls back to Shift-JIS when there is no BOM, no declaration, and UTF-8 decoding fails", async () => {
    // Same bytes as above, but with no <?xml?> prolog at all.
    const sj = Buffer.from([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea]);
    const p = await writeTmp("no-decl-sjis", Buffer.concat([Buffer.from("<root>"), sj, Buffer.from("</root>")]));
    try {
      const text = await readXmlText(p);
      expect(text).toContain("日本語");
    } finally {
      await fs.unlink(p).catch(() => {});
    }
  });

  it("decodes plain UTF-8 without a declaration unchanged", async () => {
    const xml = "<root>café</root>";
    const p = await writeTmp("plain-utf8", xml);
    try {
      const text = await readXmlText(p);
      expect(text).toBe(xml);
    } finally {
      await fs.unlink(p).catch(() => {});
    }
  });
});
