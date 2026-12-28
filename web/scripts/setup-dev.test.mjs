import assert from "node:assert/strict";
import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test from "node:test";
import { inspectSetup, parseSource, setup } from "./setup-dev.mjs";

const names = [
  "build-manifests", "build-kojo-index", "build-kojo-bundle", "build-glossary",
  "build-kojo-roster-matrix", "build-kojo-four-character-closure",
  "build-stone-contest-text-audit", "validate-kojo-coverage", "validate-kojo-effects", "build-kojo-vm-bundle",
];

function fixture(t, { useDefault = false, deps = true } = {}) {
  const base = mkdtempSync(join(tmpdir(), "era-setup-"));
  t.after(() => {
    if (basename(base).startsWith("era-setup-")) rmSync(base, { recursive: true, force: true });
  });
  const root = join(base, "repo");
  const destination = join(root, "eratw-sub-modding-main");
  const source = useDefault ? destination : join(base, "外部 4.980 & test");
  const write = (path, content = "") => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  };
  for (const path of ["CSV/Chara", "ERB/Headers", "ERB/口上・メッセージ関連/個人口上", "resources", "plugins"]) {
    mkdirSync(join(source, path), { recursive: true });
  }
  for (const path of ["CSV/VariableSize.csv", "CSV/Item.csv", "ERB/口上・メッセージ関連/KOJO_MESSAGE.ERB"]) {
    write(join(source, path));
  }
  const header = join(source, "ERB/DIM.ERH");
  write(header, '\uFEFF#DIMS CONST eraTW_Version = "4.980"\r\n');
  for (const path of ["web/tsconfig.node.json", "web/app/game/charas.bundle.json", "modernization/runtime/kojo/kojo-symbols.json"]) {
    write(join(root, path));
  }
  for (const name of names) write(join(root, "modernization/scripts", name + ".ts"));
  if (deps) {
    write(join(root, "web/node_modules/tsx/dist/cli.mjs"));
    write(join(root, "web/node_modules/fast-xml-parser/package.json"));
  }
  return { root: realpathSync(root), source: realpathSync(source), destination, header };
}

test("accepts one optional local directory, with or without the pnpm delimiter", () => {
  assert.equal(parseSource([]), undefined);
  assert.equal(parseSource(["--", "原版 目录"]), parseSource(["原版 目录"]));
  for (const args of [[""], ["--unsafe"], ["a", "b"], ["https://example.test"], ["\\\\server\\share"]]) {
    assert.throws(() => parseSource(args), /setup:dev/);
  }
});

test("default checkout needs no link, flags use the ERB directory only for compatibility tests", t => {
  const { root, source } = fixture(t, { useDefault: true });
  const plan = inspectSetup(root);
  assert.equal(plan.needsLink, false);
  assert.equal(plan.source, source);
  assert.deepEqual(plan.tasks.map(([name]) => name), names);
  for (const task of plan.tasks.slice(0, 4)) assert.deepEqual(task.slice(1), ["--project-root", source]);
  assert.deepEqual(plan.tasks.slice(7, 9).map(task => task[1]), ["--check", "--check"]);
  const vm = plan.tasks.at(-1);
  const value = flag => vm[vm.indexOf(flag) + 1];
  assert.equal(value("--project-root"), join(source, "ERB"));
  assert.equal(value("--public-dir"), join(root, "modernization/out/kojo-vm-public"));
  assert.equal(value("--charas"), "17,26,28,30,31,42,59,98");
  assert.equal(value("--encounters"), "42,59");
  assert.equal(value("--events").split(",").length, 28);
  assert.equal(value("--counters").split(",").length, 27);
});

test("creates one reusable link, runs only local scripts and leaves the game untouched", t => {
  const { root, source, destination, header } = fixture(t);
  const before = readFileSync(header);
  const calls = [];
  setup(root, parseSource(["--", source]), (exe, args, options) => {
    assert.equal(exe, process.execPath);
    assert.equal(options.shell, false);
    assert.equal(options.cwd, join(root, "web"));
    assert.equal(args[0], join(root, "web/node_modules/tsx/dist/cli.mjs"));
    assert.equal(dirname(args[3]), join(root, "modernization/scripts"));
    assert.equal(options.env.ERATW_DEV_MANIFEST_DIR, undefined);
    assert.equal(options.env.ERA_TW_PROJECT_ROOT, join(root, "eratw-sub-modding-main"));
    calls.push(basename(args[3], ".ts"));
    return { status: 0 };
  });
  assert.deepEqual(calls, names);
  assert.equal(realpathSync(destination), source);
  assert.equal(inspectSetup(root, source).needsLink, false);
  assert.equal(inspectSetup(root).needsLink, false);
  assert.deepEqual(readFileSync(header), before);
});

test("missing game, incorrect version and missing packages fail before linking", t => {
  const { root, source, destination, header } = fixture(t, { deps: false });
  assert.throws(() => inspectSetup(root), /找不到本地原版目录/);
  assert.throws(() => inspectSetup(root, source), /pnpm install --frozen-lockfile/);
  writeFileSync(header, '#DIMS CONST eraTW_Version = "4.979"');
  assert.throws(() => inspectSetup(root, source), /4\.980/);
  assert.equal(existsSync(destination), false);
});

test("an existing directory pointing to a different project is preserved", t => {
  const { root, source, destination } = fixture(t);
  mkdirSync(destination);
  const sentinel = join(destination, "sentinel");
  writeFileSync(sentinel, "keep");
  assert.throws(() => inspectSetup(root, source), /目标不同/);
  assert.equal(readFileSync(sentinel, "utf8"), "keep");
});

test("output links cannot redirect generation into the original game", t => {
  const { root, source, destination, header } = fixture(t);
  linkSync(header, join(root, "web/app/game/kojo.bundle.json"));
  assert.throws(() => inspectSetup(root, source), /独立文件/);
  symlinkSync(source, join(root, "modernization/out"), process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => inspectSetup(root, source), /输出目录是链接/);
  assert.equal(existsSync(destination), false);
});

test("stops on the first generator error", t => {
  const { root } = fixture(t, { useDefault: true });
  let calls = 0;
  assert.throws(() => setup(root, undefined, () => ({ status: ++calls === 2 ? 1 : 0 })), /build-kojo-index/);
  assert.equal(calls, 2);
});
