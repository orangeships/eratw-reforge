import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parsePluginDictDir } from "../../importer/xml/plugin-dict.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const xmlProjectRoot = path.resolve(
  __dirname,
  "../../fixtures/inputs/xml-project",
);

describe("xml/plugin-dict (R2)", () => {
  it("parses bbas_dataset.xml as bbas_dataset schema, skipping schema.xml", async () => {
    const manifest = await parsePluginDictDir(path.join(xmlProjectRoot, "plugins"));
    expect(manifest.dicts.length).toBe(2); // bbas_dataset.xml + tw_taste_chs.xml
    const bbas = manifest.dicts.find((d) => d.fileName === "bbas_dataset.xml");
    expect(bbas).toBeDefined();
    expect(bbas?.schema).toBe("bbas_dataset");
    expect(bbas?.entryCount).toBe(3);
  });

  it("decodes a bbas_dataset entry: id, name, fields map", async () => {
    const manifest = await parsePluginDictDir(path.join(xmlProjectRoot, "plugins"));
    const entry = manifest.dicts[0].entries[0];
    if ("id" in entry) {
      expect(entry.id).toBe(1);
      expect(entry.name).toBe("靈夢");
      expect(entry.fields["嘴型"]).toBe("真面目");
      expect(entry.fields["髮色"]).toBe("4531748");
      expect(entry.fields["代表色1"]).toBe("13838113");
    } else {
      throw new Error("expected bbas_dataset entry");
    }
  });

  it("preserves field keys that are CJK verbatim", async () => {
    const manifest = await parsePluginDictDir(path.join(xmlProjectRoot, "plugins"));
    const entry = manifest.dicts[0].entries[1];
    if ("id" in entry) {
      expect(entry.id).toBe(2);
      expect(entry.name).toBe("留琴");
      // 髮色 key with traditional CJK
      expect(entry.fields["髮色"]).toBe("2809943");
    } else {
      throw new Error("expected bbas_dataset entry");
    }
  });

  it("decodes a bbas_dataset record that has only an id+name (no other fields)", async () => {
    const manifest = await parsePluginDictDir(path.join(xmlProjectRoot, "plugins"));
    const entry = manifest.dicts[0].entries[2];
    if ("id" in entry) {
      expect(entry.id).toBe(3);
      expect(entry.name).toBe("卡娜");
      expect(Object.keys(entry.fields)).toEqual([]);
    } else {
      throw new Error("expected bbas_dataset entry");
    }
  });

  it("parses tw_taste_chs.xml as tw_taste_chs schema with k/v entries", async () => {
    const manifest = await parsePluginDictDir(path.join(xmlProjectRoot, "plugins"));
    const taste = manifest.dicts.find((d) => d.fileName === "tw_taste_chs.xml");
    expect(taste).toBeDefined();
    expect(taste?.schema).toBe("tw_taste_chs");
    expect(taste?.entryCount).toBe(3);
    if (taste && "key" in taste.entries[0]) {
      expect(taste.entries[0].key).toBe("　安眠薬");
      expect(taste.entries[0].value).toBe("　安眠药");
    } else {
      throw new Error("expected tw_taste_chs entry");
    }
  });

  it("skips schema.xml (XSD metadata) entirely", async () => {
    const manifest = await parsePluginDictDir(path.join(xmlProjectRoot, "plugins"));
    const files = manifest.dicts.map((d) => d.fileName);
    expect(files).not.toContain("schema.xml");
  });

  it("returns an empty manifest for a non-existent plugins dir", async () => {
    const manifest = await parsePluginDictDir(
      path.join(xmlProjectRoot, "no-such-dir"),
    );
    expect(manifest.dicts).toEqual([]);
  });
});
