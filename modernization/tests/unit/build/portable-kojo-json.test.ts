import { describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { portableKojoJson } from "../../../scripts/portable-kojo-json.js";

describe("portable kojo mirrors", () => {
  it("keeps timestamps only for unchanged content, including nested values", async () => {
    const dir = await mkdtemp(join(tmpdir(), "era-mirror-"));
    try {
      const path = join(dir, "mirror.json");
      const old = { generatedAt: "2026-01-01T00:00:00.000Z", charaNums: [1], byChara: { 1: { generatedAt: "one" } } };
      const next = { ...old, generatedAt: "2026-01-02T00:00:00.000Z" };
      const text = JSON.stringify(old) + "\n";
      expect(await portableKojoJson(path, old)).toBe(text);
      await writeFile(path, text);
      expect(await portableKojoJson(path, next)).toBe(text);
      const edit = { ...next, byChara: { 1: { generatedAt: "two" } } };
      expect(JSON.parse(await portableKojoJson(path, edit))).toEqual(edit);
      const pretty = JSON.stringify(old, null, 2) + "\n";
      await writeFile(path, pretty);
      expect(await portableKojoJson(path, next, 2)).toBe(pretty);
      await writeFile(path, "{");
      expect(JSON.parse(await portableKojoJson(path, next))).toEqual(next);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
