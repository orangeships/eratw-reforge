/** Build direct, source-backed EVENT_COUNTER_MESSAGE<n> bodies for native packs. */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { readXmlText as readErbText } from "../importer/encoding/read-text.js";
import { extractFuncs, type ExtractedFunc } from "../importer/kojo/extractor.js";
import { parseFunc } from "../importer/kojo/parser.js";
import { DEFAULT_CONTEXT } from "../importer/kojo/substitute.js";
import { loadKojoSymbolArtifact } from "./build-kojo-symbols.js";
import type { KojoNode } from "../runtime/kojo/types.js";
import type { SharedCounterDialogueAssets } from "../runtime/kojo/native-packs/generated-assets.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const upstream = path.join(root, "eratw-sub-modding-main");
const sourcePath = path.join(upstream, "ERB", "ステータス計算関連", "COUNTER", "COUNTER_MESSAGE.ERB");

function withoutSkippedSections(source: string): string {
  return source.replace(/\[SKIPSTART\][\s\S]*?\[SKIPEND\]/g, "");
}

function nodeFor(functionBody: ExtractedFunc, symbols: Awaited<ReturnType<typeof loadKojoSymbolArtifact>>["namespaces"]): KojoNode {
  // Calls are intentionally not silently skipped: the direct-action adapter
  // is only safe while every emitted semantic is represented in KojoNode.
  const unsupportedCall = functionBody.body.find((line) => /^(?:TRY)?CALL(?:FORM)?\b|^WAIT\b/i.test(line));
  if (unsupportedCall) {
    return {
      type: "unsupported-effect",
      raw: unsupportedCall,
      line: functionBody.declLine,
      reason: "unsupported shared COUNTER control transfer",
    };
  }
  // COUNTER_MESSAGE initializes this dispatcher-local value before calling
  // EVENT_COUNTER_MESSAGE<n>. It is shared with DATUI_MESSAGE/SET_HININ but
  // must never become persisted GameState. Parsing keeps substitution off so
  // %CALLNAME:TARGET% survives as a runtime token — the shared asset serves
  // every character, and baking the survey subject's name ("萃香") into the
  // text would brand all 81 narration nodes with the wrong speaker.
  return parseFunc(functionBody, { ...DEFAULT_CONTEXT, calleeName: "", calleeCharaNum: 10 }, {
    symbols,
    namedLocals: ["有主语"],
    substitute: false,
  }).body;
}

export async function buildSharedCounterDialogueAsset(): Promise<SharedCounterDialogueAssets> {
  const source = withoutSkippedSections(await readErbText(sourcePath));
  const symbols = (await loadKojoSymbolArtifact(upstream)).namespaces;
  const byAction: Record<string, KojoNode> = {};
  for (const fn of extractFuncs(source)) {
    const match = /^@EVENT_COUNTER_MESSAGE(\d+)$/.exec(fn.name);
    if (match) byAction[match[1]!] = nodeFor(fn, symbols);
  }
  const asset: SharedCounterDialogueAssets = { sourceActionCount: Object.keys(byAction).length, byAction };
  const serialized = `${JSON.stringify(asset)}\n`;
  await Promise.all([
    fs.writeFile(path.join(root, "modernization/out/shared-counter.native-dialogue.json"), serialized, "utf8"),
    fs.writeFile(path.join(root, "web/app/game/shared-counter.native-dialogue.json"), serialized, "utf8"),
  ]);
  return asset;
}

buildSharedCounterDialogueAsset()
  .then((asset) => console.log(`Shared COUNTER native asset: ${asset.sourceActionCount} actions`))
  .catch((error) => { console.error(error); process.exitCode = 1; });
