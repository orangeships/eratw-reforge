import { spawn } from "node:child_process";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  unlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { generateKojoBatchErb } from "./kojo-batch-erb.js";
import {
  assertKojoOracleCases,
  KOJO_BATCH_PROGRESS_FILE_NO,
  KOJO_BATCH_RESULT_FILE_NO,
  parseKojoBatchResults,
  type KojoOracleCase,
  type KojoOracleResult,
} from "./kojo-batch-protocol.js";

const ROOT_FILES = [
  "Emuera_LazyLoadingV3.0_x64.exe",
  "SoundTouch.dll",
  "SoundTouch_x64.dll",
  "emuera.config",
  "lazyloading.cfg",
  "lazyloading.dat",
  "lazyloadingfiles.dat",
  "setting.json",
  "icon.ico",
  "pluginsAware.txt",
] as const;

const PROJECT_DIRECTORIES = ["CSV", "ERB", "plugins", "lang"] as const;
const DISPLAY_HOST_PATH = ["ERB", "口上・メッセージ関連", "STAND_COM_IMAGE.ERB"] as const;

export interface KojoBatchOracleOptions {
  readonly repoRoot?: string;
  readonly upstreamRoot?: string;
  readonly projectRoot?: string;
  readonly timeoutMs?: number;
  readonly checkLogic?: boolean;
  readonly captureLayout?: boolean;
  /** Optional development instrumentation. Invoked only on a prepared copy. */
  readonly instrumentCopy?: (projectRoot: string) => Promise<void>;
}

export interface KojoBatchOracleRun {
  readonly projectRoot: string;
  readonly resultPath: string;
  readonly preparationMs: number;
  readonly engineMs: number;
  readonly removedWaitCount: number;
  readonly forcedInputCount: number;
  readonly results: readonly KojoOracleResult[];
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

function isStrictDescendant(parent: string, candidate: string): boolean {
  const path = relative(parent, candidate);
  return path !== "" && path !== ".." && !path.startsWith(`..\\`) && !path.startsWith("../") && !isAbsolute(path);
}

export function assertKojoOracleProjectRoot(repoRoot: string, projectRoot: string): void {
  const temporaryRoot = resolve(repoRoot, ".tmp-tools");
  if (!isStrictDescendant(temporaryRoot, projectRoot)) {
    throw new Error(`kojo oracle project must be inside ${temporaryRoot} (got ${projectRoot})`);
  }
}

async function copyChangedFile(source: string, destination: string): Promise<void> {
  const sourceStat = await stat(source);
  let destinationStat: typeof sourceStat | undefined;
  try {
    destinationStat = await stat(destination);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const same = destinationStat?.isFile() &&
    destinationStat.size === sourceStat.size &&
    Math.abs(destinationStat.mtimeMs - sourceStat.mtimeMs) < 2;
  if (same) return;
  await mkdir(resolve(destination, ".."), { recursive: true });
  await copyFile(source, destination);
  await utimes(destination, sourceStat.atime, sourceStat.mtime);
}

async function syncDirectory(source: string, destination: string): Promise<void> {
  await mkdir(destination, { recursive: true });
  const sourceEntries = await readdir(source, { withFileTypes: true });
  const sourceNames = new Set(sourceEntries.map((entry) => entry.name));
  const destinationEntries = await readdir(destination, { withFileTypes: true });
  for (const entry of destinationEntries) {
    if (!sourceNames.has(entry.name)) await rm(resolve(destination, entry.name), { recursive: true, force: true });
  }
  for (const entry of sourceEntries) {
    const sourcePath = resolve(source, entry.name);
    const destinationPath = resolve(destination, entry.name);
    if (entry.isDirectory()) {
      await syncDirectory(sourcePath, destinationPath);
    } else if (entry.isFile()) {
      await copyChangedFile(sourcePath, destinationPath);
    } else {
      throw new Error(`kojo oracle does not support upstream link: ${sourcePath}`);
    }
  }
}

async function instrumentTargetKojoTree(directory: string): Promise<{ removedWaitCount: number; forcedInputCount: number }> {
  let removedWaitCount = 0;
  let forcedInputCount = 0;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      const nested = await instrumentTargetKojoTree(path);
      removedWaitCount += nested.removedWaitCount;
      forcedInputCount += nested.forcedInputCount;
      continue;
    }
    if (!entry.isFile() || !entry.name.toUpperCase().endsWith(".ERB")) continue;
    const source = await readFile(path, "utf8");
    let changed = source.replace(/^(\s*PRINT[A-Z]*)W(?=\s|$)/gm, (_match, command: string) => {
      removedWaitCount++;
      return `${command}L`;
    });
    changed = changed.replace(/^(\s*)(FORCEWAIT|WAITANYKEY|WAIT)(?=\s*(?:;|$))/gm, (_match, indent: string, command: string) => {
      removedWaitCount++;
      return `${indent};${command.slice(1)}`;
    });
    changed = changed.replace(
      /^([ \t]*)(?:ONE)?INPUTS(?:[ \t].*)?$/gm,
      (_match, indent: string) => {
        forcedInputCount++;
        return `${indent}RESULTS '= ORACLE_FORCED_INPUTS`;
      },
    );
    changed = changed.replace(
      /^([ \t]*)(?:ONE)?INPUT(?:[ \t].*)?$/gm,
      (_match, indent: string) => {
        forcedInputCount++;
        return `${indent}RESULT = ORACLE_FORCED_INPUT`;
      },
    );
    if (changed !== source) await writeFile(path, changed, "utf8");
  }
  return { removedWaitCount, forcedInputCount };
}

async function instrumentFlowFromTree(
  directory: string,
): Promise<{ removedWaitCount: number; forcedInputCount: number }> {
  let removedWaitCount = 0;
  let forcedInputCount = 0;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      const nested = await instrumentFlowFromTree(path);
      removedWaitCount += nested.removedWaitCount;
      forcedInputCount += nested.forcedInputCount;
      continue;
    }
    if (!entry.isFile() || !entry.name.toUpperCase().endsWith(".ERB")) continue;
    const source = await readFile(path, "utf8");
    let changed = source.replace(/^(\s*PRINT[A-Z]*)W(?=\s|$)/gm, (_match, command: string) => {
      removedWaitCount++;
      return `${command}L`;
    });
    changed = changed.replace(/^(\s*)(FORCEWAIT|WAITANYKEY|WAIT)(?=\s*(?:;|$))/gm, (_match, indent: string, command: string) => {
      removedWaitCount++;
      return `${indent};${command.slice(1)}`;
    });
    changed = changed.replace(
      /^([ \t]*)(?:ONE)?INPUTS(?:[ \t].*)?$/gm,
      (_match, indent: string) => {
        forcedInputCount++;
        return `${indent}RESULTS '= ORACLE_FORCED_INPUTS`;
      },
    );
    changed = changed.replace(
      /^([ \t]*)(?:ONE)?INPUT(?:[ \t].*)?$/gm,
      (_match, indent: string) => {
        forcedInputCount++;
        return `${indent}RESULT = ORACLE_FORCED_INPUT`;
      },
    );
    if (changed !== source) await writeFile(path, changed, "utf8");
  }
  return { removedWaitCount, forcedInputCount };
}

async function instrumentTargetKojo(
  projectRoot: string,
  targetCharaNums: readonly number[],
): Promise<{ removedWaitCount: number; forcedInputCount: number }> {
  const kojoRoot = resolve(projectRoot, "ERB", "口上・メッセージ関連", "個人口上");
  const entries = await readdir(kojoRoot, { withFileTypes: true });
  let removedWaitCount = 0;
  let forcedInputCount = 0;
  for (const charaNum of new Set(targetCharaNums)) {
    const prefix = `${String(charaNum).padStart(3, "0")} `;
    const directory = entries.find((entry) => entry.isDirectory() && entry.name.startsWith(prefix));
    if (!directory) throw new Error(`cannot locate personal-kojo directory for K${charaNum}`);
    const result = await instrumentTargetKojoTree(resolve(kojoRoot, directory.name));
    removedWaitCount += result.removedWaitCount;
    forcedInputCount += result.forcedInputCount;
  }
  return { removedWaitCount, forcedInputCount };
}

async function prepareProject(
  upstreamRoot: string,
  projectRoot: string,
  fixtures: readonly KojoOracleCase[],
  checkLogic = false,
): Promise<{ removedWaitCount: number; forcedInputCount: number }> {
  await mkdir(projectRoot, { recursive: true });
  for (const file of ROOT_FILES) {
    const source = resolve(upstreamRoot, file);
    if (await fileExists(source)) await copyChangedFile(source, resolve(projectRoot, file));
  }
  for (const directory of PROJECT_DIRECTORIES) {
    await syncDirectory(resolve(upstreamRoot, directory), resolve(projectRoot, directory));
  }
  // DISPLAY_COM_IMAGE is a host/UI capability in the modern runtime. The
  // upstream implementation assumes charaNum === Emuera register index and
  // crashes in a two-character fixture. Stub only that copied function while
  // retaining every following helper in the source file.
  const displayHostPath = resolve(projectRoot, ...DISPLAY_HOST_PATH);
  const displayHost = await readFile(displayHostPath, "utf8");
  const nextFunction = displayHost.indexOf("@SHOW_BOTE");
  if (nextFunction < 0) throw new Error(`cannot locate DISPLAY_COM_IMAGE boundary in ${displayHostPath}`);
  await writeFile(
    displayHostPath,
    "; Oracle instrumentation: Browser/Tauri owns this visual host call.\n" +
      "@DISPLAY_COM_IMAGE(COMNO)\n" +
      "#DIM COMNO\n" +
      "RETURN\n\n" +
      displayHost.slice(nextFunction),
    "utf8",
  );
  const instrumentation = await instrumentTargetKojo(
    projectRoot,
    fixtures.map((fixture) => fixture.targetCharaNum),
  );
  const genericInstrumentation = await instrumentFlowFromTree(resolve(projectRoot, "ERB"));
  const dimPath = resolve(projectRoot, "ERB", "DIM.ERH");
  const dimSource = await readFile(dimPath, "utf8");
  await writeFile(
    dimPath,
    `${dimSource.trimEnd()}\n#DIM ORACLE_FORCED_INPUT\n#DIMS ORACLE_FORCED_INPUTS\n`,
    "utf8",
  );
  await writeFile(resolve(projectRoot, "ERB", "TITLE.ERB"), generateKojoBatchErb(fixtures, checkLogic), "utf8");
  await mkdir(resolve(projectRoot, "sav"), { recursive: true });
  return {
    removedWaitCount: instrumentation.removedWaitCount + genericInstrumentation.removedWaitCount,
    forcedInputCount: instrumentation.forcedInputCount + genericInstrumentation.forcedInputCount,
  };
}

async function waitForProcess(
  executable: string,
  cwd: string,
  timeoutMs: number,
  resultPath: string,
): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
  return new Promise((resolveRun, reject) => {
    const child = spawn(executable, [], {
      cwd,
      windowsHide: true,
      stdio: "ignore",
    });
    let settled = false;
    let resultKillRequested = false;
    const stopProjectEmuera = (callback: (error?: Error) => void): void => {
      child.kill();
      const quotedExecutable = executable.replace(/'/g, "''");
      const command = `$items = Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq '${quotedExecutable}' }; $items | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`;
      const cleanup = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], {
        windowsHide: true,
        stdio: "ignore",
      });
      cleanup.once("error", (error) => callback(error));
      cleanup.once("exit", (code) => callback(code === 0 ? undefined : new Error(`oracle cleanup exited ${String(code)}`)));
    };
    const finish = (callback: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(resultPoll);
      callback();
    };
    const timer = setTimeout(() => {
      stopProjectEmuera((cleanupError) => finish(() => reject(
        cleanupError ?? new Error(`Emuera kojo oracle timed out after ${timeoutMs} ms`),
      )));
    }, timeoutMs);
    const resultPoll = setInterval(() => {
      if (resultKillRequested) return;
      readFile(resultPath, "utf8").then((value) => {
        if (!value.includes("#KOJO_BATCH_END#") || settled || resultKillRequested) return;
        resultKillRequested = true;
        stopProjectEmuera((cleanupError) => finish(() => {
          if (cleanupError) reject(cleanupError);
          else resolveRun({ code: null, signal: "SIGTERM" });
        }));
      }).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") finish(() => reject(error));
      });
    }, 100);
    child.once("error", (error) => finish(() => reject(error)));
    child.once("exit", (code, signal) => finish(() => resolveRun({ code, signal })));
  });
}

async function logTail(projectRoot: string): Promise<string> {
  const candidates = [resolve(projectRoot, "emuera.log"), resolve(projectRoot, "debug", "console.log")];
  for (const candidate of candidates) {
    try {
      const value = await readFile(candidate, "utf8");
      if (value.trim()) return value.slice(-6000);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  const progressPath = resolve(projectRoot, "sav", `txt${KOJO_BATCH_PROGRESS_FILE_NO}.txt`);
  try {
    const progress = (await readFile(progressPath, "utf8")).trim();
    if (progress) return `last started fixture: ${progress}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return "(no Emuera log was produced)";
}

/** Run real upstream dispatches in a persistent isolated project. The only
 * rewritten source is the copied TITLE.ERB; the upstream tree remains read-only. */
export async function runKojoBatchOracle(
  fixtures: readonly KojoOracleCase[],
  options: KojoBatchOracleOptions = {},
): Promise<KojoBatchOracleRun> {
  assertKojoOracleCases(fixtures);
  if (process.platform !== "win32") throw new Error("the bundled Emuera oracle is Windows-only");
  const repoRoot = options.repoRoot ?? resolve(import.meta.dirname, "../..");
  const upstreamRoot = options.upstreamRoot ?? resolve(repoRoot, "eratw-sub-modding-main");
  const projectRoot = options.projectRoot ?? resolve(repoRoot, ".tmp-tools", "kojo-oracle-project");
  const timeoutMs = options.timeoutMs ?? 120_000;
  assertKojoOracleProjectRoot(repoRoot, projectRoot);
  // This Emuera fork uses txtNNNN.txt (its documentation says textNNNN.txt).
  const resultPath = resolve(projectRoot, "sav", `txt${KOJO_BATCH_RESULT_FILE_NO}.txt`);
  const progressPath = resolve(projectRoot, "sav", `txt${KOJO_BATCH_PROGRESS_FILE_NO}.txt`);

  const preparationStarted = performance.now();
  const instrumentation = await prepareProject(upstreamRoot, projectRoot, fixtures, options.checkLogic);
  await options.instrumentCopy?.(projectRoot);
  await unlink(resultPath).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  await unlink(progressPath).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  await unlink(resolve(projectRoot, "emuera.log")).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  const preparationMs = performance.now() - preparationStarted;

  const engineStarted = performance.now();
  const execution = await waitForProcess(
    resolve(projectRoot, "Emuera_LazyLoadingV3.0_x64.exe"),
    projectRoot,
    timeoutMs,
    resultPath,
  ).catch(async (error: unknown) => {
    throw new Error(`${String(error)}\n${await logTail(projectRoot)}`);
  });
  const engineMs = performance.now() - engineStarted;
  if (!(await fileExists(resultPath))) {
    throw new Error(
      `Emuera exited without ${resultPath} (code=${String(execution.code)}, signal=${String(execution.signal)})\n${await logTail(projectRoot)}`,
    );
  }
  const results = parseKojoBatchResults(await readFile(resultPath, "utf8"), options.captureLayout);
  if (results.length !== fixtures.length) {
    throw new Error(`Emuera returned ${results.length}/${fixtures.length} kojo oracle cases`);
  }
  for (let index = 0; index < fixtures.length; index++) {
    if (results[index]!.id !== fixtures[index]!.id) {
      throw new Error(`Emuera case order mismatch at ${index}: expected ${fixtures[index]!.id}, got ${results[index]!.id}`);
    }
  }
  return { projectRoot, resultPath, preparationMs, engineMs, ...instrumentation, results };
}
