/**
 * Phase 2.7 - manifest integrity audit.
 *
 * These checks pin the internal count fields that earlier phases left
 * implicit. They do not read upstream files and do not change manifests.
 */

import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { promises as fs } from "node:fs";
import { resolveProjectPaths } from "./_helpers/manifest-coverage.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { outDir } = resolveProjectPaths(__dirname);

async function readJson<T>(fileName: string): Promise<T> {
  return JSON.parse(await fs.readFile(path.join(outDir, fileName), "utf-8")) as T;
}

function sum<T>(items: T[], pick: (item: T) => number): number {
  return items.reduce((acc, item) => acc + pick(item), 0);
}

interface CountedEntries {
  count: number;
  entries: unknown[];
}

interface ResourcesManifest {
  fileCount: number;
  entryCount: number;
  files: Array<{ entries: unknown[] }>;
}

interface PluginDictsManifest {
  dicts: Array<{ fileName: string; entryCount: number; entries: unknown[] }>;
}

interface FunctionsManifest {
  fileCount: number;
  functionCount: number;
  files: Array<{ functions: unknown[] }>;
}

interface CommandsManifest {
  commandCount: number;
  helperCount: number;
  commands: unknown[];
  helpers: unknown[];
}

interface KojosManifest {
  charaCount: number;
  variantCount: number;
  fileCount: number;
  atLineTotal: number;
  charas: Array<{
    variants: unknown[];
    files: Array<{ atFuncCount: number }>;
    atFuncCountTotal: number;
  }>;
}

interface EventMessagesManifest {
  fileCount: number;
  atFuncTotal: number;
  entries: Array<{ atFuncCount: number; atFuncs: unknown[] }>;
}

describe("Phase 2.7 manifest integrity audit", () => {
  it("keeps CSV count fields equal to their entry arrays", async () => {
    const [variableSizes, characters] = await Promise.all([
      readJson<CountedEntries>("variable-sizes.json"),
      readJson<CountedEntries>("characters.json"),
    ]);

    expect(variableSizes.count).toBe(variableSizes.entries.length);
    expect(characters.count).toBe(characters.entries.length);
  });

  it("keeps XML manifest counts equal to their nested arrays", async () => {
    const [resources, pluginDicts] = await Promise.all([
      readJson<ResourcesManifest>("resources.json"),
      readJson<PluginDictsManifest>("plugin-dicts.json"),
    ]);

    expect(resources.fileCount).toBe(resources.files.length);
    expect(resources.entryCount).toBe(sum(resources.files, (f) => f.entries.length));

    for (const dict of pluginDicts.dicts) {
      expect(dict.entryCount, dict.fileName).toBe(dict.entries.length);
    }
  });

  it("keeps ERB command/function counts equal to their arrays", async () => {
    const [functions, commands] = await Promise.all([
      readJson<FunctionsManifest>("functions.json"),
      readJson<CommandsManifest>("commands.json"),
    ]);

    expect(functions.fileCount).toBe(functions.files.length);
    expect(functions.functionCount).toBe(sum(functions.files, (f) => f.functions.length));
    expect(commands.commandCount).toBe(commands.commands.length);
    expect(commands.helperCount).toBe(commands.helpers.length);
  });

  it("keeps kojo manifest counts equal to their nested arrays", async () => {
    const kojos = await readJson<KojosManifest>("kojos.json");

    expect(kojos.charaCount).toBe(kojos.charas.length);
    expect(kojos.variantCount).toBe(sum(kojos.charas, (c) => c.variants.length));
    expect(kojos.fileCount).toBe(sum(kojos.charas, (c) => c.files.length));
    for (const chara of kojos.charas) {
      expect(chara.atFuncCountTotal).toBe(sum(chara.files, (f) => f.atFuncCount));
    }
    expect(kojos.atLineTotal).toBe(
      sum(kojos.charas, (c) => c.atFuncCountTotal),
    );
  });

  it("keeps event-message counts equal to their nested arrays", async () => {
    const eventMessages = await readJson<EventMessagesManifest>("event-messages.json");

    expect(eventMessages.fileCount).toBe(eventMessages.entries.length);
    expect(eventMessages.atFuncTotal).toBe(
      sum(eventMessages.entries, (e) => e.atFuncCount),
    );
    expect(eventMessages.atFuncTotal).toBe(
      sum(eventMessages.entries, (e) => e.atFuncs.length),
    );
  });
});
