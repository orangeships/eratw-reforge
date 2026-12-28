import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createServer } from "vite";

const root = resolve(import.meta.dirname, "..");
const dist = resolve(root, "dist");

/** Load the same TypeScript initializers as the player without mounting the
 * app, reading installation settings, loading .env files or opening a port. */
export async function buildPlayerSeed() {
  const vite = await createServer({
    root,
    configFile: false,
    envFile: false,
    envPrefix: [],
    appType: "custom",
    logLevel: "error",
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: { "#kojo-source": resolve(root, "../modernization/importer/kojo-source/index.ts") } },
  });
  try {
    const { buildInitialState } = await vite.ssrLoadModule("/app/state/game-state-store.ts");
    const { DEFAULT_DRAFT } = await vite.ssrLoadModule("/app/game/pre/newgame-draft.ts");
    // Fix both timestamps. Installation writes the actual slot time locally.
    const state = buildInitialState(0, DEFAULT_DRAFT);
    const summary = { day: state.time.dayIndex + 1, place: state.master.location, name: state.master.callName };
    return JSON.stringify({ version: 1, savedAt: 0, summary, state }) + "\n";
  } finally {
    await vite.close();
  }
}

export async function writePlayerSeed() {
  const seed = await buildPlayerSeed();
  const target = resolve(dist, "player-seed-save.json");
  mkdirSync(dist, { recursive: true });
  writeFileSync(target, seed, "utf8");
  console.log(`build-player-seed: default new game (${Buffer.byteLength(seed)} bytes) -> ${target}`);
}

// An exported personal save can have a perfectly valid shape. Require the
// whole fresh bootstrap, including the absence of extra fields or history.
export async function validatePlayerSeed(seed) {
  if (!isDeepStrictEqual(seed, JSON.parse(await buildPlayerSeed()))) {
    throw new Error("Player seed differs from a default new game. Run node scripts/build-player-seed.mjs");
  }
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) await writePlayerSeed();
