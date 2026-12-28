import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const options = { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 };
const split = s => s.split("\0").filter(Boolean);
const names = split(execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], options));
// ls-files includes deletions. Only inspect files that would be present in a
// fresh checkout. The CI job checks the actual PR tree, including forced adds.
const stats = new Map();
for (const name of new Set(names)) {
  const stat = lstatSync(resolve(root, name), { throwIfNoEntry: false });
  if (stat) stats.set(name, stat);
}
const files = [...stats.keys()];
let ignored = new Set();
try {
  ignored = new Set(split(execFileSync("git", ["check-ignore", "-z", "--no-index", "--stdin"], {
    ...options, input: files.join("\0") + "\0",
  })));
} catch (error) {
  if (error.status !== 1) throw error; // exit 1 means there were no matches
}
const privatePath = /(?:^|\/)(?:\.env(?:\..*)?|\.npmrc|\.mcp\.json|id_(?:rsa|ed25519)|(?:save|slot)[-_]?\d+\.json|player-seed-save\.json|credentials\.json)$|\.(?:exe|dll|msi|apk|aab|pfx|pem|key|keystore|jks|sav|zip|7z|rar|sqlite3?)$/i;
const token = /\b(?:sk-(?:proj-)?[\w-]{18,}|gh[pousr]_[a-zA-Z0-9]{24,}|github_pat_\w{16,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})\b|-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|\b[\w_]*(?:api[_-]?key|access[_-]?token|authorization|secret|password)\b["']?\s*[:=]\s*[fuFrR]?["'](?:bearer\s+)?[A-Za-z0-9_./+-]{18,}["']|\bbearer\s+[a-zA-Z0-9_.-]{20,}/i;
const localPath = /[a-z]:[\\/]+(?:Users|ProgramData|BaiduSyncdisk)[\\/]+|[a-z]:[\\/]+[^\\/\r\n"']+[\\/]+[^\\/\r\n"']+[\\/]+[^\\/\r\n"']+[\\/]+[^\\/\r\n"']+[\\/]+eratw-sub-modding-main\b|\/Users\/[\w.-]+\/|\.codex\/sessions\//i;
const binary = /\.(?:png|jpe?g|gif|webp|ico|icns|woff2?|ttf|otf|mp3|ogg|wav)$/i;
const issues = [];
let total = 0;
for (const name of files) {
  const path = resolve(root, name);
  const stat = stats.get(name);
  const problem = reason => issues.push(name + " — " + reason);
  if (!stat.isFile()) { problem("请检查链接或子仓库"); continue; }
  if (ignored.has(name)) problem("命中忽略规则，请检查是否误跟踪");
  if (name !== "web/.env.player" && privatePath.test(name)) problem("本地设置、存档或打包产物");
  total += stat.size;
  if (stat.size > 25 * 1024 * 1024) { problem("文件超过 25 MiB，需单独确认资源分发方式"); continue; }
  if (binary.test(name)) continue;
  const text = readFileSync(path, "utf8");
  if (name === "web/.env.player") {
    const flags = text.split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith("#"));
    if (flags.join("\n") !== "VITE_PLAYER_BUILD=1") problem("此文件只允许玩家版开关");
  }
  if (token.test(text)) problem("疑似凭据，内容已隐藏");
  if (localPath.test(text)) problem("疑似个人机器路径");
}
for (const required of ["web/.env.player", "web/pnpm-lock.yaml", "modernization/characters/_roles_meta.json",
  "web/app/game/kojo-index.json", "web/app/game/kojo.catalog.bundle.json", "web/app/game/kojo-reimu.bundle.json",
  "web/app/game/special-outfit.bundle.json"]) {
  if (!files.includes(required)) issues.push(required + " — 缺少离线开发输入");
}
console.log("check:repo — %d 个文件，%s MiB，%d 条待检查", files.length, (total / 1048576).toFixed(1), issues.length);
if (issues.length) {
  for (const message of issues.slice(0, 30)) console.error(message);
  process.exitCode = 1;
}
