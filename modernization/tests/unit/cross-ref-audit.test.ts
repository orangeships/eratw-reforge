/**
 * Phase 2.7 - cross-reference / anomaly audit.
 *
 * These tests intentionally pin known anomalies instead of fixing them.
 * If upstream data or importer behavior changes, the audit snapshot should
 * be reviewed and updated deliberately.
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

function sortedNumbers(items: Iterable<number>): number[] {
  return [...items].sort((a, b) => a - b);
}

function sortedStrings(items: Iterable<string>): string[] {
  return [...items].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

interface CharactersManifest {
  entries: Array<{ id: number; fileName: string; fields: Record<string, string> }>;
}

interface PluginDictsManifest {
  dicts: Array<{
    fileName: string;
    schema: string;
    entries: Array<{ id?: number; name?: string }>;
  }>;
}

interface KojosManifest {
  charas: Array<{ chara: { charaNum: number; charaDirName: string } }>;
}

interface FunctionsManifest {
  files: Array<{
    relPath: string;
    functions: Array<{ name: string; line: number }>;
  }>;
}

interface CommandsManifest {
  commandDir: string;
  commands: Array<{
    commandNo: number;
    kind: string;
    displayName: string;
    relPath: string;
  }>;
  helpers: Array<{ relPath: string }>;
}

interface EventMessagesManifest {
  kojoDir: string;
  fileCount: number;
  entries: Array<{ relPath: string }>;
}

describe("Phase 2.7 cross-reference audit", () => {
  it("cross-references kojo chara numbers against characters.json", async () => {
    const [characters, kojos] = await Promise.all([
      readJson<CharactersManifest>("characters.json"),
      readJson<KojosManifest>("kojos.json"),
    ]);
    const characterIds = new Set(characters.entries.map((c) => c.id));
    const kojoIds = new Set(kojos.charas.map((k) => k.chara.charaNum));

    const kojoIdsMissingCharacter = kojos.charas
      .filter((k) => !characterIds.has(k.chara.charaNum))
      .map((k) => k.chara.charaNum);
    const charactersWithoutKojo = characters.entries
      .filter((c) => c.id !== 0 && !kojoIds.has(c.id))
      .map((c) => c.id);

    expect(kojoIdsMissingCharacter).toEqual([]);
    expect(sortedNumbers(charactersWithoutKojo)).toEqual([
      145,
      155,
      156,
      157,
      158,
      161,
      162,
      163,
      164,
      165,
      166,
      167,
    ]);
  });

  it("cross-references bbas_dataset ids against characters.json", async () => {
    const [characters, pluginDicts] = await Promise.all([
      readJson<CharactersManifest>("characters.json"),
      readJson<PluginDictsManifest>("plugin-dicts.json"),
    ]);
    const characterIds = new Set(characters.entries.map((c) => c.id));
    const bbas = pluginDicts.dicts.find((d) => d.fileName === "bbas_dataset.xml");
    expect(bbas).toBeDefined();
    const bbasIds = new Set(
      bbas!.entries
        .map((entry) => entry.id)
        .filter((id): id is number => typeof id === "number"),
    );

    const bbasIdsWithoutCharacter = bbas!.entries
      .filter((entry) => typeof entry.id === "number" && !characterIds.has(entry.id))
      .map((entry) => entry.id!);
    const charactersMissingBbas = characters.entries
      .filter((c) => !bbasIds.has(c.id))
      .map((c) => c.id);

    expect(bbasIdsWithoutCharacter).toEqual([]);
    expect(sortedNumbers(charactersMissingBbas)).toEqual([
      0,
      161,
      162,
      163,
      164,
      165,
      166,
      167,
    ]);
  });

  it("pins the known duplicate function-name anomalies", async () => {
    const functions = await readJson<FunctionsManifest>("functions.json");
    const definitionCounts = new Map<string, number>();
    const filesByName = new Map<string, Set<string>>();

    for (const file of functions.files) {
      for (const fn of file.functions) {
        definitionCounts.set(fn.name, (definitionCounts.get(fn.name) ?? 0) + 1);
        const files = filesByName.get(fn.name) ?? new Set<string>();
        files.add(file.relPath);
        filesByName.set(fn.name, files);
      }
    }

    const namesWithTwoOrMoreDefinitions = [...definitionCounts.entries()]
      .filter(([, count]) => count >= 2)
      .map(([name]) => name);
    const namesInTwoOrMoreFiles = [...filesByName.entries()]
      .filter(([, files]) => files.size >= 2)
      .map(([name]) => name);
    const sameFileOnlyDuplicateNames = namesWithTwoOrMoreDefinitions.filter(
      (name) => (filesByName.get(name)?.size ?? 0) === 1,
    );

    expect(namesWithTwoOrMoreDefinitions.length).toBe(6);
    expect(namesInTwoOrMoreFiles.length).toBe(4);
    expect(sortedStrings(sameFileOnlyDuplicateNames)).toEqual([
      "IS_LIBRARY",
      "PUNISHMENT_7",
    ]);
  });

  it("pins the known duplicate command identity anomaly", async () => {
    const commands = await readJson<CommandsManifest>("commands.json");
    const byIdentity = new Map<string, CommandsManifest["commands"]>();
    for (const command of commands.commands) {
      const key = `${command.kind}:${command.commandNo}`;
      const bucket = byIdentity.get(key) ?? [];
      bucket.push(command);
      byIdentity.set(key, bucket);
    }

    const duplicates = [...byIdentity.entries()].filter(([, bucket]) => bucket.length >= 2);
    expect(duplicates.map(([key]) => key)).toEqual(["COMF:413"]);
    expect(sortedStrings(duplicates[0][1].map((command) => command.relPath))).toEqual([
      "COMF/日常系/COMF413 料理を作る+ADD.ERB",
      "COMF/日常系/COMF413 料理を作る.ERB",
    ]);
  });

  it("pins command-tree files present in functions.json but absent from commands.json", async () => {
    const [functions, commands] = await Promise.all([
      readJson<FunctionsManifest>("functions.json"),
      readJson<CommandsManifest>("commands.json"),
    ]);
    const commandDirName = path.basename(commands.commandDir);
    const commandDirPrefix = `${commandDirName}/`;
    const indexedCommandRelPaths = new Set(
      [...commands.commands.map((c) => c.relPath), ...commands.helpers.map((h) => h.relPath)]
        .map((relPath) => relPath.toLowerCase()),
    );

    const missingFromCommands = functions.files
      .filter((file) => file.relPath.startsWith(commandDirPrefix))
      .map((file) => ({
        relPath: file.relPath.slice(commandDirPrefix.length),
        functionCount: file.functions.length,
      }))
      .filter((file) => !indexedCommandRelPaths.has(file.relPath.toLowerCase()));

    expect(missingFromCommands.length).toBe(11);
    expect(missingFromCommands.every((file) => file.relPath.endsWith(".ERH"))).toBe(true);
    expect(missingFromCommands.every((file) => file.functionCount === 0)).toBe(true);
    expect(missingFromCommands.map((file) => file.relPath)).toEqual([
      "COMF/COMF26 抜く.ERH",
      "COMF/依頼/一般依頼18_おなかすいた.ERH",
      "COMF/外出系/FISH.ERH",
      "COMF/外出系/STONE_ERH.ERH",
      "COMF/日常系/COMF432 銭湯.ERH",
      "COMF/日常系/EGGFARM.ERH",
      "COMF/日常系/FOOD.ERH",
      "COMF/日常系/HUNTING.ERH",
      "COMF/日常系/MUSHI_ERH.ERH",
      "COMF/日常系/SAKE_BREWING_GUIDE.ERH",
      "COMF/日常系/SUIKA_ERH.ERH",
    ]);
  });

  it("reconciles event-message fileCount with real top-level and insertion files", async () => {
    const eventMessages = await readJson<EventMessagesManifest>("event-messages.json");
    const topLevel = await fs.readdir(eventMessages.kojoDir, { withFileTypes: true });
    const topLevelErb = topLevel
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".erb"))
      .map((entry) => entry.name)
      .sort();
    const insertionDir = topLevel.find(
      (entry) => entry.isDirectory() && entry.name.startsWith("EVENT_MESSAGE_") && entry.name.endsWith("COM"),
    );
    expect(insertionDir).toBeDefined();
    const insertionErb = (
      await fs.readdir(path.join(eventMessages.kojoDir, insertionDir!.name), {
        withFileTypes: true,
      })
    )
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".erb"))
      .map((entry) => `${insertionDir!.name}/${entry.name}`)
      .sort();

    const realEventFiles = [...topLevelErb, ...insertionErb].sort();
    const indexedEventFiles = eventMessages.entries.map((entry) => entry.relPath).sort();

    expect(topLevelErb.length).toBe(20);
    expect(insertionErb.length).toBe(12);
    expect(eventMessages.fileCount).toBe(32);
    expect(indexedEventFiles).toEqual(realEventFiles);
  });
});
