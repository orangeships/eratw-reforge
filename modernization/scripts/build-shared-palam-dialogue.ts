/** Build source-backed shared PALAM_MESSAGE_* bodies for native packs.
 *
 * The dedup IF GETBIT/SETBIT DOUBLE_MESSAGE_BLOCKED:TARGET, N prologue and
 * the SET_KOJO_COLOR epilogue are intentionally stripped here: those bits
 * are frame-local in the modern runtime (KojoExecutionFrame
 * .doubleMessageBlockedByChara) and color restoration becomes a host event.
 * The generated body only carries the printed text so the runtime wrapper
 * can apply the bit guard, restore the renderer channel, and then merge the
 * shared prose before the indexed personal arm.
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { readXmlText as readErbText } from "../importer/encoding/read-text.js";
import { extractFuncs, type ExtractedFunc } from "../importer/kojo/extractor.js";
import { parseFunc } from "../importer/kojo/parser.js";
import { DEFAULT_CONTEXT } from "../importer/kojo/substitute.js";
import { loadKojoSymbolArtifact } from "./build-kojo-symbols.js";
import type { KojoNode } from "../runtime/kojo/types.js";
import type { SharedPalamDialogueAssets } from "../runtime/kojo/native-packs/generated-assets.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const upstream = path.join(root, "eratw-sub-modding-main");
const sourcePaths = [
  path.join(upstream, "ERB", "口上・メッセージ関連", "EVENT_MESSAGE_ORGASM.ERB"),
  path.join(upstream, "ERB", "口上・メッセージ関連", "EVENT_MESSAGE.ERB"),
];

/** Upstream PALAM message families whose prologue is a frame-local
 * `DOUBLE_MESSAGE_BLOCKED:TARGET` bit guard. The bit index in DIM.ERH. */
const SHARED_PALAM_ARMS: Readonly<Record<string, number>> = {
  // bit 2 — 调教者の射精
  A: 2,
  // bit 3 — 奴隷の絶頂
  B: 3,
  // bit 4 — 调教后
  C: 4,
  // bit 6 — 触手の射精
  E: 6,
  // bit 7 — 挑逗 / 焦らし
  F: 7,
};

/** Lines that must be stripped before parsing the shared PALAM body:
 *  - `RESETCOLOR` is a renderer no-op in the modern UI;
 *  - `IF GETBIT(...)/ENDIF` + `SETBIT DOUBLE_MESSAGE_BLOCKED:TARGET, N`
 *    move into the runtime wrapper as a frame guard;
 *  - `CALL SET_KOJO_COLOR` / `CALL SET_KOJO_COLOR()` is color restoration;
 *    the runtime wrapper emits a typed `reset-color` host event.
 */
function stripFrameGuardAndColor(body: readonly string[]): {
  body: readonly string[];
  hadColorCall: boolean;
} {
  let hadColorCall = false;
  const filtered: string[] = [];
  let skippingIf = false;
  for (const raw of body) {
    const trimmed = raw.trim();
    if (/^RESETCOLOR\b/i.test(trimmed)) continue;
    if (/^IF\s+GETBIT\s*\(\s*DOUBLE_MESSAGE_BLOCKED\s*:\s*TARGET\s*,\s*\d+\s*\)/i.test(trimmed)) {
      skippingIf = true;
      continue;
    }
    if (skippingIf) {
      if (/^ENDIF\b/i.test(trimmed)) skippingIf = false;
      continue;
    }
    if (/^SETBIT\s+DOUBLE_MESSAGE_BLOCKED\s*:\s*TARGET\s*,\s*\d+\b/i.test(trimmed)) continue;
    if (/^CALL\s+SET_KOJO_COLOR\b/i.test(trimmed)) {
      hadColorCall = true;
      continue;
    }
    filtered.push(raw);
  }
  return { body: filtered, hadColorCall };
}

function stripTerminalWait(body: readonly string[]): { body: readonly string[]; hadTerminalWait: boolean } {
  let hadTerminalWait = false;
  return {
    body: body.filter((line, index) => {
      if (!/^WAIT\b/i.test(line.trim())) return true;
      const remaining = body.slice(index + 1).filter((candidate) => !/^\s*(?:;.*)?$/.test(candidate));
      if (remaining.length === 0) {
        hadTerminalWait = true;
        return false;
      }
      return true;
    }),
    hadTerminalWait,
  };
}

function nodeFor(
  functionBody: ExtractedFunc,
  symbols: Awaited<ReturnType<typeof loadKojoSymbolArtifact>>["namespaces"],
): KojoNode {
  const stripped = stripFrameGuardAndColor(functionBody.body);
  const { body } = stripTerminalWait(stripped.body);
  const { hadColorCall } = stripped;
  if (hadColorCall) {
    // The current shared PALAM bodies (F/E/B) only emit RESETCOLOR/SET_KOJO_COLOR.
    // If a future family adds a non-text channel, the script must record that
    // here rather than letting the line vanish.
  }
  // The shared function body still references TCVAR/NOWEX/TEQUIP/etc. that are
  // already resolved by the host registry. A control transfer inside the body
  // would silently change semantics, so surface it as unsupported-effect.
  const unsupportedCall = body.find((line) =>
    /^(?:TRY)?CALL(?:FORM)?\b|^GOTO\b|^INPUT\b|^INPUTS\b/i.test(line.trim()),
  );
  if (unsupportedCall) {
    return {
      type: "unsupported-effect",
      raw: unsupportedCall,
      line: functionBody.declLine,
      reason: "unsupported shared PALAM control transfer",
    };
  }
  return parseFunc({ ...functionBody, body }, {
    ...DEFAULT_CONTEXT,
    calleeName: "萃香",
    calleeCharaNum: 10,
  }, { symbols }).body;
}

export async function buildSharedPalamDialogueAsset(): Promise<SharedPalamDialogueAssets> {
  const symbols = (await loadKojoSymbolArtifact(upstream)).namespaces;
  const byArm: Record<string, KojoNode> = {};
  const dedupBits: Record<string, number> = {};
  const colorResetArms: Record<string, boolean> = {};
  const terminalWaitArms: Record<string, boolean> = {};
  for (const sourcePath of sourcePaths) {
    const source = await readErbText(sourcePath);
    for (const fn of extractFuncs(source)) {
      const arm = fn.name.replace(/^@PALAM_MESSAGE_/, "").toUpperCase();
      if (!(arm in SHARED_PALAM_ARMS)) continue;
      if (byArm[arm] !== undefined) continue;
      const stripped = stripFrameGuardAndColor(fn.body);
      const terminalWait = stripTerminalWait(stripped.body);
      byArm[arm] = nodeFor(fn, symbols);
      dedupBits[arm] = SHARED_PALAM_ARMS[arm]!;
      colorResetArms[arm] = stripped.hadColorCall;
      terminalWaitArms[arm] = terminalWait.hadTerminalWait;
    }
  }
  const asset: SharedPalamDialogueAssets = {
    sourceArmCount: Object.keys(byArm).length,
    byArm,
    dedupBits,
    colorResetArms,
    terminalWaitArms,
  };
  const serialized = `${JSON.stringify(asset)}\n`;
  await Promise.all([
    fs.writeFile(path.join(root, "modernization/out/shared-palam.native-dialogue.json"), serialized, "utf8"),
    fs.writeFile(path.join(root, "web/app/game/shared-palam.native-dialogue.json"), serialized, "utf8"),
  ]);
  return asset;
}

buildSharedPalamDialogueAsset()
  .then((asset) =>
    console.log(
      `Shared PALAM native asset: ${asset.sourceArmCount} arms ` +
        `(${Object.keys(asset.byArm).join(",")})`,
    ),
  )
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
