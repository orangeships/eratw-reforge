import { describe, it, expect, afterEach } from "vitest";
import * as path from "node:path";
import * as os from "node:os";
import { promises as fs } from "node:fs";
import {
  canonicalToLegacy,
  legacyToCanonical,
  loadGlossary,
  loadGlossaryFile,
  lookupEntry,
  validateGlossaryEntry,
} from "../../importer/canonical/index.js";
import type { GlossaryEntry } from "../../importer/canonical/index.js";

const tmpDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tmpDirs.splice(0).map((dir) =>
      fs.rm(dir, { recursive: true, force: true }),
    ),
  );
});

async function makeGlossaryDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "eratw-glossary-"));
  tmpDirs.push(dir);
  return dir;
}

function entry(overrides: Partial<GlossaryEntry> = {}): GlossaryEntry {
  return {
    legacy: "CFLAG",
    canonical: "CharacterFlag",
    display: "",
    kind: "variable-type",
    scope: "type-layer",
    doc: "Per-character flag namespace.",
    since: "2.6",
    evidence: { source: "test", count: 1 },
    ...overrides,
  };
}

async function writeJsonl(
  dir: string,
  fileName: string,
  entries: GlossaryEntry[],
): Promise<void> {
  await fs.writeFile(
    path.join(dir, fileName),
    `${entries.map((e) => JSON.stringify(e)).join("\n")}\n`,
    "utf-8",
  );
}

describe("canonical glossary loader", () => {
  it("keeps schema rules compatible with value-layer empty canonical", async () => {
    const schema = JSON.parse(
      await fs.readFile(
        new URL("../../glossary/schema.json", import.meta.url),
        "utf-8",
      ),
    );

    expect(schema.properties.legacy.minLength).toBe(1);
    expect(schema.properties.canonical.minLength).toBeUndefined();
    expect(
      schema.allOf.some(
        (rule: { then?: { properties?: { canonical?: { maxLength?: number } } } }) =>
          rule.then?.properties?.canonical?.maxLength === 0,
      ),
    ).toBe(true);
    expect(
      schema.allOf.some(
        (rule: { then?: { properties?: { canonical?: { minLength?: number } } } }) =>
          rule.then?.properties?.canonical?.minLength === 1,
      ),
    ).toBe(true);
  });

  it("loads all JSONL files and supports legacy/canonical lookup", async () => {
    const dir = await makeGlossaryDir();
    await writeJsonl(dir, "variable-types.jsonl", [entry()]);
    await writeJsonl(dir, "flag-names.jsonl", [
      entry({
        legacy: "FLAG:0",
        canonical: "",
        kind: "flag-name",
        scope: "value-layer",
        doc: "FLAG:0 value-layer ID.",
      }),
    ]);

    const glossary = await loadGlossary(dir);
    expect(glossary.total).toBe(2);
    expect(legacyToCanonical(glossary, "CFLAG")).toBe("CharacterFlag");
    expect(canonicalToLegacy(glossary, "CharacterFlag")).toBe("CFLAG");
    expect(legacyToCanonical(glossary, "FLAG:0")).toBe("FLAG:0");
    expect(canonicalToLegacy(glossary, "NoSuchName")).toBe("NoSuchName");
    expect(lookupEntry(glossary, "FLAG:0")!.scope).toBe("value-layer");
  });

  it("accepts value-layer entries with an empty canonical", () => {
    const out = validateGlossaryEntry(
      entry({
        legacy: "COMF:300",
        canonical: "",
        kind: "command-name",
        scope: "value-layer",
        doc: "Command ID.",
      }),
      "command-name",
    );
    expect(out.legacy).toBe("COMF:300");
  });

  it("rejects value-layer entries with a non-empty canonical", () => {
    expect(() =>
      validateGlossaryEntry(
        entry({
          legacy: "COMF:300",
          canonical: "TalkCommand",
          kind: "command-name",
          scope: "value-layer",
          doc: "Command ID.",
        }),
        "command-name",
      ),
    ).toThrow(/rule 2 violation/);
  });

  it("rejects kind mismatches for a JSONL file", async () => {
    const dir = await makeGlossaryDir();
    await writeJsonl(dir, "variable-types.jsonl", [
      entry({ kind: "function-name", legacy: "USERCOM", canonical: "" }),
    ]);

    await expect(loadGlossaryFile(dir, "variable-type")).rejects.toThrow(
      /does not match file kind/,
    );
  });

  it("rejects duplicate legacy keys within one file", async () => {
    const dir = await makeGlossaryDir();
    await writeJsonl(dir, "variable-types.jsonl", [entry(), entry()]);

    await expect(loadGlossaryFile(dir, "variable-type")).rejects.toThrow(
      /duplicate legacy key/,
    );
  });

  it("rejects malformed JSONL lines with file and line context", async () => {
    const dir = await makeGlossaryDir();
    await fs.writeFile(path.join(dir, "variable-types.jsonl"), "{bad\n", "utf-8");

    await expect(loadGlossaryFile(dir, "variable-type")).rejects.toThrow(
      /variable-types\.jsonl:1: malformed JSON/,
    );
  });

  it("accepts an entry with modScope: 'core' and round-trips the value", async () => {
    const dir = await makeGlossaryDir();
    await writeJsonl(dir, "variable-types.jsonl", [
      entry({ modScope: "core" }),
    ]);
    const out = await loadGlossaryFile(dir, "variable-type");
    expect(out).toHaveLength(1);
    expect(out[0]!.modScope).toBe("core");
  });

  it("rejects an entry with an invalid modScope value", () => {
    expect(() =>
      validateGlossaryEntry(
        entry({ modScope: "garbage" as unknown as "core" }),
      ),
    ).toThrow(/modScope/);
  });
});
