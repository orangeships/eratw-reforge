/** Build source-backed common EVENT dialogue bodies used before personal arms. */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { readXmlText as readErbText } from "../importer/encoding/read-text.js";
import { extractFuncs, type ExtractedFunc } from "../importer/kojo/extractor.js";
import { parseFunc } from "../importer/kojo/parser.js";
import { DEFAULT_CONTEXT } from "../importer/kojo/substitute.js";
import { loadKojoSymbolArtifact } from "./build-kojo-symbols.js";
import type { KojoNode } from "../runtime/kojo/types.js";
import type { SharedEventDialogueAssets } from "../runtime/kojo/native-packs/generated-assets.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const upstream = path.join(root, "eratw-sub-modding-main");
const sourcePath = path.join(upstream, "ERB", "イベント関連", "BEFORETRAIN.ERB");

function normalizeGoodMorning(fn: ExtractedFunc): ExtractedFunc {
  const body = fn.body
    .filter((line) => !/^(?:LOCAL:9\s*=\s*GETCOLOR\(\)|RESETCOLOR|SETCOLOR\s+LOCAL:9)$/i.test(line.trim()))
    .map((line) => line.replaceAll("起床状况", "ARG").replaceAll("起床场所", "ARG:1"));
  return { ...fn, body };
}

function parseCommon(fn: ExtractedFunc, symbols: Awaited<ReturnType<typeof loadKojoSymbolArtifact>>["namespaces"]): KojoNode {
  return parseFunc(normalizeGoodMorning(fn), {
    ...DEFAULT_CONTEXT,
    calleeName: "萃香",
    calleeCharaNum: 10,
  }, { symbols }).body;
}

export async function buildSharedEventDialogueAsset(): Promise<SharedEventDialogueAssets> {
  const source = await readErbText(sourcePath);
  const symbols = (await loadKojoSymbolArtifact(upstream)).namespaces;
  const byArm: Record<string, KojoNode> = {};
  for (const fn of extractFuncs(source)) {
    if (fn.name.toUpperCase() === "@MESSAGE_GOODMONING") byArm["2"] = parseCommon(fn, symbols);
  }
  const asset: SharedEventDialogueAssets = { sourceArmCount: Object.keys(byArm).length, byArm };
  const serialized = `${JSON.stringify(asset)}\n`;
  await Promise.all([
    fs.writeFile(path.join(root, "modernization/out/shared-event.native-dialogue.json"), serialized, "utf8"),
    fs.writeFile(path.join(root, "web/app/game/shared-event.native-dialogue.json"), serialized, "utf8"),
  ]);
  return asset;
}

buildSharedEventDialogueAsset()
  .then((asset) => console.log(`Shared EVENT native asset: ${asset.sourceArmCount} arms`))
  .catch((error) => { console.error(error); process.exitCode = 1; });
