/** Build the map-management introductions from upstream MAP_COMM ERB files. */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { extractUpstreamMapIntroduction } from "../runtime/scene/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const upstreamMapRoot = path.resolve(here, "../../eratw-sub-modding-main/ERB/MOVEMENTS/物件関連");
const outFile = path.resolve(here, "../../web/app/game/pre/map-introductions.bundle.json");
const MAP_IDS = Array.from({ length: 11 }, (_, mapId) => mapId);

async function main(): Promise<void> {
  const dirs = await fs.readdir(upstreamMapRoot, { withFileTypes: true });
  const introductions: Record<string, string[]> = {};

  for (const mapId of MAP_IDS) {
    const prefix = String(mapId).padStart(2, "0");
    const dir = dirs.find((entry) => entry.isDirectory() && entry.name.startsWith(prefix));
    if (!dir) throw new Error(`upstream map directory ${mapId} was not found`);
    const file = path.join(upstreamMapRoot, dir.name, `MAP_COMM_${prefix}.ERB`);
    const prose = extractUpstreamMapIntroduction(await fs.readFile(file, "utf-8"), mapId);
    introductions[String(mapId)] = prose.split("\n");
  }

  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, JSON.stringify(introductions, null, 2) + "\n", "utf-8");
  // eslint-disable-next-line no-console
  console.log(`build-map-introductions: wrote ${MAP_IDS.length} maps -> ${outFile}`);
}

main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exit(1);
});
