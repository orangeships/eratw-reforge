import { promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { loadKojoVmProject } from "../importer/kojo-vm/project-loader.js";
import {
  collectKojoVmStaticClosure,
  type KojoVmBundleManifest,
  type KojoVmProgramShard,
} from "../runtime/kojo-vm/bundle.js";
import type { KojoVmProgram } from "../runtime/kojo-vm/types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PROJECT_ROOT = path.resolve(here, "../../eratw-sub-modding-main/ERB");
const DEFAULT_OUT_DIR = path.resolve(here, "../out/kojo-vm");
const DEFAULT_PUBLIC_DIR = path.resolve(here, "../out/kojo-vm-public");

// These calls are explicitly owned by browser/Tauri adapters. Pulling their
// large generic ERB implementations into every character shard would both
// obscure the boundary and make a single route load the whole project.
const HOST_CAPABILITY_TARGETS = new Set([
  "DISPLAY_COM_IMAGE",
  "TRAIN_MESSAGE",
  "AUTO_AEGI",
  "COLORMESSAGE",
]);
const SHARED_DISPATCHER_TARGETS = new Set([
  ...HOST_CAPABILITY_TARGETS,
  "KOJO_MESSAGE_SEND",
  "KOJO_MESSAGE_SEND_COUNTER",
  "KOJO_ACTIVE_INFO",
]);

function readFlag(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function parseCharaNumbers(raw: string | undefined): number[] {
  if (!raw) throw new Error("build-kojo-vm-bundle requires --charas <comma-separated character ids>");
  const values = raw.split(",").map((value) => Number(value.trim()));
  if (values.length === 0 || values.some((value) => !Number.isSafeInteger(value) || value < 0)) {
    throw new Error(`invalid --charas value: ${raw}`);
  }
  return [...new Set(values)].sort((left, right) => left - right);
}

function parseCategoryRoutes(raw: string | undefined, flag: string): Map<number, number[]> {
  const routes = new Map<number, number[]>();
  if (!raw) return routes;
  for (const entry of raw.split(",")) {
    const [rawChara, rawCommand] = entry.split(":");
    const charaNum = Number(rawChara);
    const routeNo = Number(rawCommand);
    if (!Number.isSafeInteger(charaNum) || charaNum < 0 || !Number.isSafeInteger(routeNo) || routeNo < 0) {
      throw new Error(`invalid ${flag} entry: ${entry}`);
    }
    const values = routes.get(charaNum) ?? [];
    values.push(routeNo);
    routes.set(charaNum, values);
  }
  for (const [charaNum, values] of routes) routes.set(charaNum, [...new Set(values)].sort((left, right) => left - right));
  return routes;
}

function shardProgram(program: KojoVmProgram, names: readonly string[]): KojoVmProgram {
  return {
    functions: Object.fromEntries(names.map((name) => [name, program.functions[name]!])),
    ...(program.globalNumberArrays ? { globalNumberArrays: program.globalNumberArrays } : {}),
  };
}

function duplicatesFor(
  duplicates: readonly KojoVmProgramShard["duplicateFunctions"][number][],
  names: readonly string[],
) {
  const included = new Set(names);
  return duplicates.filter((entry) => included.has(entry.name));
}

function characterRoots(
  program: KojoVmProgram,
  charaNum: number,
  routes: { commandNos?: readonly number[]; eventArms?: readonly number[]; spEventSubids?: readonly number[]; encounter?: boolean; counterActions?: readonly number[] },
): string[] {
  const { commandNos, eventArms, spEventSubids, encounter, counterActions } = routes;
  if (commandNos?.length || eventArms?.length || spEventSubids?.length || encounter || counterActions?.length) {
    const roots = new Set<string>([`M_KOJO_K${charaNum}`]);
    // KOJO_ACTIVE_INFO invokes numbered author selectors dynamically (for
    // example, M_KOJO_K98_1). They cannot appear in a static CALL closure,
    // but their naming is part of the upstream dispatcher contract rather
    // than a character-specific semantic adapter.
    const numberedSelector = new RegExp(`^M_KOJO_K${charaNum}_\\d+$`);
    for (const name of Object.keys(program.functions)) {
      if (numberedSelector.test(name)) roots.add(name);
    }
    if (commandNos?.length) {
      for (const commandNo of commandNos) {
        const suffix = new RegExp(`_COM_K${charaNum}_${commandNo}(?:_|$)`);
        for (const name of Object.keys(program.functions)) {
          if (name.startsWith("M_KOJO_MESSAGE_") && suffix.test(name)) roots.add(name);
        }
      }
    } else {
      const marker = new RegExp(`(?:^|_)K${charaNum}(?:_|$)`);
      const selector = new RegExp(`^M_KOJO_K${charaNum}(?:_|$)`);
      for (const name of Object.keys(program.functions)) {
        if (name.startsWith("M_KOJO") && marker.test(name) && (
          selector.test(name)
          || name.includes(`_MESSAGE_COM_K${charaNum}_`)
          || name.includes("_MESSAGE_MESSAGECHECK_")
        )) roots.add(name);
      }
    }
    for (const arm of eventArms ?? []) {
      const suffix = new RegExp(`_EVENT_K${charaNum}_${arm}(?:_|$)`);
      for (const name of Object.keys(program.functions)) {
        if (name.startsWith("M_KOJO") && suffix.test(name)) roots.add(name);
      }
    }
    for (const subid of spEventSubids ?? []) {
      const suffix = new RegExp(`_SPEVENT_K${charaNum}_${subid}(?:_|$)`);
      for (const name of Object.keys(program.functions)) {
        if (name.startsWith("M_KOJO") && suffix.test(name)) roots.add(name);
      }
    }
    if (encounter) {
      const name = `M_KOJO_ENCOUNTER_K${charaNum}`;
      if (program.functions[name]) roots.add(name);
    }
    for (const action of counterActions ?? []) {
      const suffix = new RegExp(`_COUNTER_K${charaNum}_${action}(?:_|$)`);
      for (const name of Object.keys(program.functions)) {
        if (name.startsWith("M_KOJO") && suffix.test(name)) roots.add(name);
      }
    }
    return [...roots].filter((name) => program.functions[name]).sort((left, right) => left.localeCompare(right));
  }
  const marker = new RegExp(`(?:^|_)K${charaNum}(?:_|$)`);
  const selector = new RegExp(`^M_KOJO_K${charaNum}(?:_|$)`);
  return Object.keys(program.functions)
    .filter((name) => name.startsWith("M_KOJO") && marker.test(name) && (
      selector.test(name)
      || name.includes(`_MESSAGE_COM_K${charaNum}_`)
      || name.includes("_MESSAGE_MESSAGECHECK_")
    ))
    .sort((left, right) => left.localeCompare(right));
}

async function writeShard(directory: string, file: string, shard: KojoVmProgramShard): Promise<void> {
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(path.join(directory, file), `${JSON.stringify(shard)}\n`, "utf-8");
}

export async function buildKojoVmBundle(options: {
  erbRoot: string;
  charaNums: readonly number[];
  commandRoutes?: ReadonlyMap<number, readonly number[]>;
  eventRoutes?: ReadonlyMap<number, readonly number[]>;
  spEventRoutes?: ReadonlyMap<number, readonly number[]>;
  encounterCharas?: ReadonlySet<number>;
  counterRoutes?: ReadonlyMap<number, readonly number[]>;
  outDir: string;
  publicDir: string;
}): Promise<KojoVmBundleManifest> {
  const project = await loadKojoVmProject(options.erbRoot);
  const duplicates = project.duplicateFunctions;
  // The initial browser-safe route is COMMAND only. Keeping the dispatcher
  // entrypoints shallow means unsupported EVENT/PALAM/etc. calls fail closed
  // instead of accidentally importing a duplicate-prone generic ERB graph.
  const sharedNames = ["KOJO_MESSAGE_SEND", "KOJO_MESSAGE_SEND_COUNTER", "KOJO_ACTIVE_INFO"]
    .filter((name) => project.program.functions[name]);
  const shared: KojoVmProgramShard = {
    schemaVersion: 1,
    charaNum: null,
    program: shardProgram(project.program, sharedNames),
    duplicateFunctions: duplicatesFor(duplicates, sharedNames),
  };
  const manifest: KojoVmBundleManifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    shared: { file: "shared.json", functionCount: sharedNames.length, duplicateFunctionCount: shared.duplicateFunctions.length },
    charas: [],
  };
  await Promise.all([
    writeShard(options.outDir, "shared.json", shared),
    writeShard(options.publicDir, "shared.json", shared),
  ]);

  for (const charaNum of options.charaNums) {
    const commandNos = options.commandRoutes?.get(charaNum);
    const eventArms = options.eventRoutes?.get(charaNum);
    const spEventSubids = options.spEventRoutes?.get(charaNum);
    const encounter = options.encounterCharas?.has(charaNum) ?? false;
    const counterActions = options.counterRoutes?.get(charaNum);
    const roots = characterRoots(project.program, charaNum, { commandNos, eventArms, spEventSubids, encounter, counterActions });
    const names = collectKojoVmStaticClosure(project.program, roots, SHARED_DISPATCHER_TARGETS);
    const file = `chara-${charaNum}.json`;
    const shard: KojoVmProgramShard = {
      schemaVersion: 1,
      charaNum,
      program: shardProgram(project.program, names),
      duplicateFunctions: duplicatesFor(duplicates, names),
    };
    await Promise.all([
      writeShard(options.outDir, file, shard),
      writeShard(options.publicDir, file, shard),
    ]);
    manifest.charas.push({
      charaNum,
      file,
      functionCount: names.length,
      duplicateFunctionCount: shard.duplicateFunctions.length,
      ...(commandNos?.length ? { commandNos: [...commandNos] } : {}),
      ...(eventArms?.length ? { eventArms: [...eventArms] } : {}),
      ...(spEventSubids?.length ? { spEventSubids: [...spEventSubids] } : {}),
      ...(encounter ? { encounter: true as const } : {}),
      ...(counterActions?.length ? { counterActions: [...counterActions] } : {}),
    });
  }

  const encoded = `${JSON.stringify(manifest)}\n`;
  await Promise.all([
    fs.writeFile(path.join(options.outDir, "manifest.json"), encoded, "utf-8"),
    fs.writeFile(path.join(options.publicDir, "manifest.json"), encoded, "utf-8"),
  ]);
  return manifest;
}

async function main(): Promise<void> {
  const manifest = await buildKojoVmBundle({
    erbRoot: path.resolve(readFlag("--project-root") ?? process.env.ERA_TW_PROJECT_ROOT ?? DEFAULT_PROJECT_ROOT),
    charaNums: parseCharaNumbers(readFlag("--charas")),
    commandRoutes: parseCategoryRoutes(readFlag("--commands"), "--commands"),
    eventRoutes: parseCategoryRoutes(readFlag("--events"), "--events"),
    spEventRoutes: parseCategoryRoutes(readFlag("--sp-events"), "--sp-events"),
    encounterCharas: new Set(parseCharaNumbers(readFlag("--encounters"))),
    counterRoutes: parseCategoryRoutes(readFlag("--counters"), "--counters"),
    outDir: path.resolve(readFlag("--out-dir") ?? DEFAULT_OUT_DIR),
    publicDir: path.resolve(readFlag("--public-dir") ?? DEFAULT_PUBLIC_DIR),
  });
  console.log(
    `build-kojo-vm-bundle: shared ${manifest.shared.functionCount} functions, ` +
    `${manifest.charas.map((entry) => `K${entry.charaNum} ${entry.functionCount}`).join(", ")}`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  void main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
