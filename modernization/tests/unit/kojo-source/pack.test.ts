/**
 * Pack model against a real upstream edition (read-only).
 *
 * Pins the properties the editor and the export rely on:
 *   - pack identity (character number / variant / signature) is recoverable
 *   - function names classify into the entry catalogue
 *   - every loaded file still renders byte-for-byte (G4 on real data)
 *
 * Upstream is never written. If the corpus is absent the suite is skipped, so
 * a checkout without the sub-mod still runs green.
 */
import { existsSync, readFileSync } from "node:fs";
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { render } from "#kojo-source";
import { buildPack, groupEntries, loadFile } from "../../../../web/app/creator/source/model.js";
import { buildModPackage } from "../../../../web/app/creator/source/export.js";
import { createZip } from "../../../../web/app/creator/source/zip.js";
import { classifyEntry, entryLabel } from "../../../../web/app/creator/source/entries.js";
import { decodeErb } from "../../../../web/app/creator/source/transport.js";

const REPO = path.resolve(fileURLToPath(new URL("../../../../", import.meta.url)));
const CHARACTER = path.join(REPO, "eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/001 Reimu [霊夢]");
/** Base edition: overrides the default variant, so it has no registration fn. */
const EDITION = path.join(CHARACTER, "霊夢");
/** Authored pack: carries `@M_KOJO_K1_2(ARG)` and `@M_KOJO_少女之梦_FLAGSETTING_K1`. */
const TEA_EDITION = path.join(CHARACTER, "灵梦-少女之梦");

describe("entry classification", () => {
  it("reads category and sub-key out of the upstream function naming", () => {
    expect(classifyEntry("M_KOJO_MESSAGE_COM_K1_300")).toMatchObject({ category: "COMMAND", key: "300", packMeta: false });
    expect(classifyEntry("M_KOJO_MESSAGE_SCOM_K1_6_2")).toMatchObject({ category: "SCOM", key: "6:2", packMeta: false });
    expect(classifyEntry("M_KOJO_MESSAGE_ENCOUNTER_K1")).toMatchObject({ category: "ENCOUNTER", key: "" });
    expect(classifyEntry("M_KOJO_少女之梦_FLAGSETTING_K1")).toMatchObject({ category: "FLAGSETTING", packMeta: true });
    expect(classifyEntry("M_KOJO_K1_2")).toMatchObject({ category: "PACK-VARIANT", key: "2", packMeta: true });
    expect(classifyEntry("SOME_HELPER")).toMatchObject({ category: "OTHER" });
  });

  it("prefers the command catalogue label for command entries", () => {
    const entry = classifyEntry("M_KOJO_MESSAGE_COM_K1_300");
    expect(entryLabel(entry, { "300": { label: "交谈" } })).toBe("交谈（COMMAND 300）");
    expect(entryLabel(entry)).toBe("指令 300");
  });
});

describe.skipIf(!existsSync(EDITION))("pack model on the real 霊夢 edition", () => {
  const loadEdition = async (dir: string) => {
    const loaded = [];
    const walk = async (current: string, prefix: string) => {
      for (const entry of await fs.readdir(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) { await walk(full, prefix ? `${prefix}/${entry.name}` : entry.name); continue; }
        if (!entry.name.toLowerCase().endsWith(".erb")) continue;
        const buffer = readFileSync(full);
        const { text, encoding } = decodeErb(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
        loaded.push({ ...loadFile(prefix ? `${prefix}/${entry.name}` : entry.name, text, encoding), original: text });
      }
    };
    await walk(dir, "");
    return loaded;
  };

  it("infers the pack identity from the registration and colour functions", async () => {
    const pack = buildPack(await loadEdition(TEA_EDITION));
    expect(pack.identity.characterNum).toBe(1);
    expect(pack.identity.variant).toBe("2");
    expect(pack.identity.signature).toBe("少女之梦");
    expect(pack.identity.notes).toEqual([]);
  });

  it("reports a base edition with no registration function instead of failing", async () => {
    const pack = buildPack(await loadEdition(EDITION));
    expect(pack.identity.variant).toBeNull();
    expect(pack.identity.notes.some(note => note.includes("覆盖默认版本"))).toBe(true);
  });

  it("catalogues entries by category and keeps their anchors", async () => {
    const pack = buildPack(await loadEdition(EDITION));
    expect(pack.entries.length).toBeGreaterThan(100);
    expect(groupEntries(pack.entries)[0]!.category).toBe("COMMAND");
    const command = pack.entries.find(entry => entry.category === "COMMAND" && entry.key === "300");
    expect(command?.anchors.length).toBeGreaterThan(0);
    expect(command?.file).toContain("コマンド");
    expect(pack.entries.every(entry => entry.anchors.length > 0)).toBe(true);
    expect(pack.entries.every(entry => entry.file.length > 0 && entry.declLine > 0)).toBe(true);
  });

  it("keeps every file byte-identical (G4 on real data)", async () => {
    for (const dir of [EDITION, TEA_EDITION]) {
      for (const item of await loadEdition(dir)) {
        expect(render(item.scanned)).toBe(item.original);
      }
    }
  });

  it("exports a real pack as a zip whose mirrored ERB matches the source bytes", async () => {
    const files = await loadEdition(TEA_EDITION);
    const pack = buildPack(files);
    const mod = buildModPackage(pack, [], { characterDir: "001 Reimu [霊夢]", editionName: "灵梦-少女之梦", origin: "上游 個人口上" });
    expect(mod.summary).toMatchObject({ fileCount: files.length, editedFiles: 0, editCount: 0 });
    expect(mod.summary.stale).toEqual([]);

    // Every source file is mirrored under ERB/ with identical content.
    for (const item of files) {
      const entry = mod.files.find(candidate => candidate.path === `ERB/口上・メッセージ関連/個人口上/001 Reimu [霊夢]/灵梦-少女之梦/${item.file}`);
      expect(entry, `missing ERB/${item.file}`).toBeTruthy();
      expect(entry!.content).toBe(item.original);
    }
    // The archive round-trips the paths it claims to contain.
    const archive = new TextDecoder().decode(createZip(mod.files));
    for (const entry of mod.files) expect(archive).toContain(entry.path);
    expect(archive).toContain("mod.json");
  });
});
