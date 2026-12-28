/**
 * Copy the 252 MiB kojo.bundle.json (full kojo prose) into dist/ so the
 * Tauri build embeds it in the exe and the browser build can fetch it at
 * runtime. The release normally keeps kojo prose out of the package
 * (players load it from their original project root via KojoCache); this
 * build opts into bundling it — internal distribution only.
 *
 * Uses fs.copyFileSync (streaming by OS) so a large file does not blow the
 * Node heap. Idempotent: the destination is simply overwritten.
 */
import { copyFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "..");
const src = resolve(webRoot, "app/game/kojo.bundle.json");
const outDir = resolve(webRoot, "dist");
const out = resolve(outDir, "kojo.bundle.json");

if (!existsSync(src)) {
  console.error(`copy-kojo-bundle: source not found at ${src}`);
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });
copyFileSync(src, out);
const { statSync } = await import("node:fs");
const bytes = statSync(out).size;
console.log(`copy-kojo-bundle: ${(bytes / 1024 / 1024).toFixed(1)} MiB -> ${out}`);
