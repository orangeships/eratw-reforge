#!/usr/bin/env node
/**
 * build-manifests.mjs — Phase 2.4 thin wrapper around build-manifests.ts.
 *
 * Why this file exists:
 *   The Tauri watcher (web/src-tauri/src/watcher.rs) spawns `node` via
 *   the shell plugin, but `node` doesn't run TypeScript. So we maintain
 *   this thin wrapper that:
 *     1. Resolves the project's `tsx` binary (it lives in web/node_modules
 *        after `pnpm install`).
 *     2. Spawns `tsx build-manifests.ts` with the same args.
 *     3. Forwards stdout/stderr and propagates the exit code.
 *
 * The actual logic lives in build-manifests.ts (the single source of
 * truth). This file is ~30 lines; drift is essentially impossible.
 *
 * Invocation:
 *   node modernization/scripts/build-manifests.mjs --project-root <eraTW root>
 *   ERA_TW_PROJECT_ROOT=<path> node modernization/scripts/build-manifests.mjs
 *
 * The shell-plugin scope in web/src-tauri/capabilities/default.json
 * whitelists the args (build-manifests.mjs + --project-root + <abs path>)
 * so even if the renderer is compromised, it can't escape this command
 * pattern.
 */

import { spawnSync } from "node:child_process";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Layout: .../aigame/modernization/scripts/build-manifests.mjs
//   __dirname                       = .../modernization/scripts
//   tsx CLI (as node script)        = .../web/node_modules/tsx/dist/cli.mjs
//   tsx script                      = .../modernization/scripts/build-manifests.ts
//
// We invoke tsx by running `node tsx/dist/cli.mjs <args>` rather than
// the .cmd shim in .bin/. This avoids Windows shell-quoting issues with
// paths that contain spaces (the project root, the modernizatoin/ dir
// itself, etc.). The CLI .mjs is a pure node script, no shell needed.
import { existsSync } from "node:fs";
const tsxCli = path.resolve(
  __dirname,
  "../../web/node_modules/tsx/dist/cli.mjs",
);
const tsxScript = path.resolve(__dirname, "build-manifests.ts");

// Sanity-check both exist. Failing fast here gives a clearer error than
// the OS ENOENT from the spawn.
if (!existsSync(tsxCli)) {
  console.error(
    `[build-manifests.mjs] tsx not found at ${tsxCli}.\n` +
      `Run \`pnpm install\` in web/ first.`,
  );
  process.exit(1);
}
if (!existsSync(tsxScript)) {
  console.error(
    `[build-manifests.mjs] build-manifests.ts not found at ${tsxScript}.`,
  );
  process.exit(1);
}

// Forward all args (everything after `node build-manifests.mjs`).
// pnpm convention: the caller writes `node build-manifests.mjs -- ...`
// and `--` lands in argv. Pass it through unchanged.
const args = process.argv.slice(2);

const result = spawnSync(
  process.execPath, // the node binary that's running us right now
  [tsxCli, tsxScript, ...args],
  {
    stdio: "inherit",
    env: process.env,
  },
);

// spawnSync returns `status` for normal exit, `signal` for signal-killed.
// Propagate exactly what tsx produced so callers can distinguish.
if (result.error) {
  console.error(`[build-manifests.mjs] spawn failed: ${result.error.message}`);
  process.exit(1);
}
if (result.signal) {
  console.error(`[build-manifests.mjs] killed by signal: ${result.signal}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
