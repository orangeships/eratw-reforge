#!/usr/bin/env node
/** Prepare the local 4.980 data used by the web build and compatibility tests.
 * A path argument explicitly requests a persistent, ignored local directory link.
 * Only this checkout's scripts run. No launcher or tool in the game is executed.
 */
import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync, realpathSync, statSync, symlinkSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const defaultName = "eratw-sub-modding-main";
const usage = '在 web/ 下运行 pnpm run setup:dev，或 pnpm run setup:dev -- "本地原版 4.980 目录"。后者会在仓库根目录创建本机目录链接。';
const local = (path) => lstatSync(path, { throwIfNoEntry: false });
const file = (path) => statSync(path, { throwIfNoEntry: false })?.isFile();

export function parseSource(args) {
  const paths = args[0] === "--" ? args.slice(1) : args;
  if (!paths.length) return undefined;
  if (paths.length !== 1 || !paths[0].trim() || /^-|^[\\/]{2}|^[a-z]+:\/\//i.test(paths[0])) {
    throw new Error(usage);
  }
  return resolve(paths[0]);
}

function validateSource(root) {
  const fallback = "请提供含 ERB、CSV、resources 和 plugins 的完整 4.980 原版根目录。";
  for (const dir of ["CSV/Chara", "ERB/Headers", "ERB/口上・メッセージ関連/個人口上", "resources", "plugins"]) {
    if (!statSync(join(root, dir), { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error("原版目录缺少 " + dir + "。" + fallback);
    }
  }
  for (const name of ["CSV/VariableSize.csv", "CSV/Item.csv", "ERB/DIM.ERH", "ERB/口上・メッセージ関連/KOJO_MESSAGE.ERB"]) {
    if (!file(join(root, name))) throw new Error("原版目录缺少 " + name + "。" + fallback);
  }
  // The version line is ASCII in UTF-8, CP932 and GB18030. GameBase.csv says "proto".
  const header = readFileSync(join(root, "ERB/DIM.ERH"), "latin1").replace(/^\xEF\xBB\xBF/, "");
  const version = /^\s*#DIMS\s+CONST\s+eraTW_Version\s*=\s*"([^"]+)"/im.exec(header)?.[1];
  if (version !== "4.980") throw new Error("ERB/DIM.ERH 未声明 eraTW_Version 4.980。" + fallback);
}

function steps(workspace, source) {
  // The retired executor is only used by the compatibility suite. Keep the
  // same bounded route set as its fixture, including the two encounter roots.
  const routes = (id, values) => values.map(n => id + ":" + n);
  const commands = [17, 26, 28, 30, 31, 42, 98].map(id => id + ":300");
  return [
    ["build-manifests", "--project-root", source],
    ["build-kojo-index", "--project-root", source],
    ["build-kojo-bundle", "--project-root", source],
    ["build-glossary", "--project-root", source],
    ["build-kojo-roster-matrix"],
    ["build-kojo-four-character-closure"],
    ["build-stone-contest-text-audit"],
    ["validate-kojo-coverage", "--check"],
    ["validate-kojo-effects", "--check"],
    ["build-kojo-vm-bundle", "--project-root", join(source, "ERB"),
      "--charas", "17,26,28,30,31,42,59,98",
      "--commands", commands.join(","),
      "--events", [...routes(42, [4, 6, 9]), ...routes(59, Array.from({ length: 25 }, (_, i) => i + 1))].join(","),
      "--sp-events", "30:1", "--encounters", "42,59",
      "--counters", [
        ...routes(30, [3, 12, 13, 15, 16, 20, 21, 23, 24, 25, 27, 41, 43, 44, 50, 85, 87]),
        ...routes(42, [1, 2, 3, 4, 11, 12, 13, 16, 20, 24]),
      ].join(","),
      "--public-dir", join(workspace, "modernization/out/kojo-vm-public")],
  ];
}

// Generators overwrite existing files. Refuse links in output paths so an
// old junction or a hard-linked artifact cannot redirect writes into a game.
function checkOutputs(workspace, target) {
  for (const [directory, names] of [
    ["modernization/out", /\.json$/i],
    ["modernization/glossary", /\.jsonl$/i],
    ["modernization/out/kojo-vm", /\.json$/i],
    ["modernization/out/kojo-vm-public", /\.json$/i],
    ["modernization/docs", /^(KOJO-|STONE-CONTEST-TEXT-).*\.(json|md)$/i],
    ["modernization/runtime/kojo", /^(kojo-symbols\.json|roster-matrix\.generated\.ts)$/i],
    ["web/app/game", /^kojo(-index|\.bundle|\.catalog\.bundle)\.json$/i],
  ]) {
    const fromSource = relative(target, join(workspace, directory));
    if (!isAbsolute(fromSource) && fromSource !== ".." && !fromSource.startsWith(".." + sep)) {
      throw new Error("原版目录不能包含协作仓库的输出目录。");
    }
    let path = workspace;
    for (const part of directory.split("/")) {
      path = join(path, part);
      const entry = local(path);
      if (entry && !entry.isDirectory()) throw new Error("输出目录是链接或普通文件，未写入 " + path);
    }
    if (!local(path)) continue;
    for (const name of readdirSync(path).filter(name => names.test(name))) {
      const entry = local(join(path, name));
      if (!entry?.isFile() || entry.nlink !== 1) throw new Error("输出目标不是独立文件，未写入 " + join(path, name));
    }
  }
}

/** Check every prerequisite before creating a link or running a generator. */
export function inspectSetup(repo, requested) {
  const workspace = realpathSync(repo);
  const source = join(workspace, defaultName);
  const existing = local(source);
  const input = requested ?? source;
  if (!statSync(input, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error("找不到本地原版目录 " + input + "。" + usage);
  }
  const target = realpathSync(input);
  if (existing && (!statSync(source, { throwIfNoEntry: false })?.isDirectory()
      || relative(realpathSync(source), target) !== "")) {
    throw new Error(defaultName + " 已存在且目标不同。未覆盖，请使用已有原版或先自行核对该目录。");
  }
  validateSource(target);
  const web = join(workspace, "web");
  const cli = join(web, "node_modules/tsx/dist/cli.mjs");
  if (!file(cli) || !file(join(web, "node_modules/fast-xml-parser/package.json"))) {
    throw new Error("缺少 tsx 或 fast-xml-parser。请先在 web/ 下运行 pnpm install --frozen-lockfile。");
  }
  const tasks = steps(workspace, source);
  for (const path of ["web/tsconfig.node.json", "web/app/game/charas.bundle.json",
    "modernization/runtime/kojo/kojo-symbols.json", ...tasks.map(([name]) => "modernization/scripts/" + name + ".ts")]) {
    if (!file(join(workspace, path))) throw new Error("协作仓库缺少 " + path + "。请核对源码是否完整。");
  }
  checkOutputs(workspace, target);
  return { workspace, web, source, target, cli, tasks, needsLink: !existing };
}

export function setup(repo, requested, spawn = spawnSync) {
  const { workspace, web, source, target, cli, tasks, needsLink } = inspectSetup(repo, requested);
  if (needsLink) {
    symlinkSync(target, source, process.platform === "win32" ? "junction" : "dir");
    console.log("[setup:dev] 已创建本地目录链接 " + defaultName + "，生成器只读取原版数据。");
  }
  // Ignore user project overrides, watcher cache variables and model settings.
  const env = { ERA_TW_PROJECT_ROOT: source, NODE_PATH: join(web, "node_modules") };
  for (const key of ["PATH", "PATHEXT", "SystemRoot", "COMSPEC", "TMPDIR", "TMP", "TEMP", "LANG", "LC_ALL"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  for (const [name, ...flags] of tasks) {
    console.log("[setup:dev] " + name);
    const generator = join(workspace, "modernization/scripts", name + ".ts");
    const result = spawn(process.execPath, [cli, "--tsconfig", "tsconfig.node.json", generator, ...flags],
      { cwd: web, env, stdio: "inherit", shell: false });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(name + " 失败。请核对上面的错误，修复后可重新运行 setup:dev。");
  }
  console.log("[setup:dev] 本地口上和校验报告已生成。");
}

const script = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === script) {
  try {
    const args = process.argv.slice(2);
    if (args.includes("--help") || args.includes("-h")) console.log(usage);
    else setup(resolve(dirname(script), "../.."), parseSource(args));
  } catch (error) {
    console.error("[setup:dev] " + error.message);
    process.exitCode = 1;
  }
}
