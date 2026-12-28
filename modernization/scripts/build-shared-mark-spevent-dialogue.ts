/** Build source-backed shared SPEVENT_MESSAGE_<subid> + MARK_MESSAGE bodies for
 * native packs. The dedup `IF GETBIT/SETBIT DOUBLE_MESSAGE_BLOCKED:TARGET, N`
 * prologue and the color restoration epilogue are stripped (see also
 * `build-shared-palam-dialogue.ts`); the bit-guard is reproduced at runtime
 * via `frame-double-message-bit` against the same `KojoExecutionFrame` map.
 *
 * `MARK_MESSAGE` is a dispatcher over `MARK_MESSAGE_A/P/S/R/T`. Expand only
 * those same-file public helpers at build time, keeping their source order
 * and the dispatcher's `SIF SHIRAHU(TARGET)` guard in the generated node.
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
import type {
  SharedMarkDialogueAssets,
  SharedSpEventDialogueAssets,
} from "../runtime/kojo/native-packs/generated-assets.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const upstream = path.join(root, "eratw-sub-modding-main");
const sourcePath = path.join(upstream, "ERB", "口上・メッセージ関連", "EVENT_MESSAGE_MARK.ERB");

/** Upstream SPEVENT_MESSAGE_<subid> with the DOUBLE_MESSAGE_BLOCKED bit
 * index from `DIM.ERH:856`. Subid `1` is the 约会接吻 shared body; we keep
 * it built because future Oracle fixtures may exercise it. */
const SHARED_SPEVENT_SUBIDS: Readonly<Record<number, number>> = {
  1: 12, // 约会接吻
  2: 13, // 约会告白
  3: 14, // 约会反感刻印消去
};

const MARK_DEDUP_BIT = 8;

/** Strip the frame-local dedup prologue and color-only renderer calls. */
function stripFrameGuardAndColorAndDispatcher(body: readonly string[], isDispatcher: boolean): {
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
    if (isDispatcher && /^SETCOLOR\b/i.test(trimmed)) {
      hadColorCall = true;
      continue;
    }
    filtered.push(raw);
  }
  return { body: filtered, hadColorCall };
}

function normalizeMarkFrameLocals(body: readonly string[]): readonly string[] {
  const normalized: string[] = [];
  for (let index = 0; index < body.length; index++) {
    const line = body[index]!;
    const next = body[index + 1];
    const sif = /^\s*SIF\s+(.+)$/i.exec(line);
    if (sif && next && /^\s*CALL\s+MARK_MESSAGE_[APRST]\b/i.test(next)) {
      normalized.push(`IF ${sif[1]}`);
      normalized.push(next.replace(/\bM\s*:/g, "LOCAL:"));
      normalized.push("ENDIF");
      index++;
      continue;
    }
    normalized.push(line.replace(/\bM\s*:/g, "LOCAL:"));
  }
  return normalized;
}

function parseShared(
  fn: ExtractedFunc,
  symbols: Awaited<ReturnType<typeof loadKojoSymbolArtifact>>["namespaces"],
  isDispatcher = false,
): KojoNode {
  const { body, hadColorCall: _hadColorCall } = stripFrameGuardAndColorAndDispatcher(fn.body, isDispatcher);
  const unsupportedCall = body.find((line) =>
    /^(?:TRY)?CALL(?:FORM)?\b|^GOTO\b|^WAIT\b|^INPUT\b|^INPUTS\b/i.test(line.trim()),
  );
  if (unsupportedCall) {
    return {
      type: "unsupported-effect",
      raw: unsupportedCall,
      line: fn.declLine,
      reason: `unsupported shared ${isDispatcher ? "MARK" : "SPEVENT"} control transfer`,
    };
  }
  return parseFunc({ ...fn, body }, {
    ...DEFAULT_CONTEXT,
    calleeName: "萃香",
    calleeCharaNum: 10,
  }, { symbols }).body;
}

export async function buildSharedSpEventDialogueAsset(): Promise<SharedSpEventDialogueAssets> {
  const source = await readErbText(sourcePath);
  const symbols = (await loadKojoSymbolArtifact(upstream)).namespaces;
  const bySubid: Record<string, KojoNode> = {};
  const dedupBits: Record<string, number> = {};
  const omittedColorChannels: Record<string, boolean> = {};
  for (const fn of extractFuncs(source)) {
    const m = /^@SPEVENT_MESSAGE_(\d+)/i.exec(fn.name);
    if (!m) continue;
    const subid = Number(m[1]);
    if (!(subid in SHARED_SPEVENT_SUBIDS)) continue;
    const stripped = stripFrameGuardAndColorAndDispatcher(fn.body, false);
    bySubid[String(subid)] = parseShared(fn, symbols);
    dedupBits[String(subid)] = SHARED_SPEVENT_SUBIDS[subid]!;
    omittedColorChannels[String(subid)] = stripped.hadColorCall;
  }
  const asset: SharedSpEventDialogueAssets = {
    sourceSubidCount: Object.keys(bySubid).length,
    bySubid,
    dedupBits,
    omittedColorChannels,
  };
  const serialized = `${JSON.stringify(asset)}\n`;
  await Promise.all([
    fs.writeFile(path.join(root, "modernization/out/shared-spevent.native-dialogue.json"), serialized, "utf8"),
    fs.writeFile(path.join(root, "web/app/game/shared-spevent.native-dialogue.json"), serialized, "utf8"),
  ]);
  return asset;
}

export async function buildSharedMarkDialogueAsset(): Promise<SharedMarkDialogueAssets> {
  const source = await readErbText(sourcePath);
  const symbols = (await loadKojoSymbolArtifact(upstream)).namespaces;
  const functions = new Map(extractFuncs(source).map((fn) => [fn.name.toUpperCase(), fn]));
  let body: KojoNode | undefined;
  let hadColor = false;
  const parseMarkFunction = (fn: ExtractedFunc, active: ReadonlySet<string>): KojoNode => {
    const canonical = fn.name.toUpperCase();
    if (active.has(canonical)) {
      return {
        type: "unsupported-effect",
        raw: fn.name,
        line: fn.declLine,
        reason: "recursive shared MARK helper",
      };
    }
    const stripped = stripFrameGuardAndColorAndDispatcher(fn.body, canonical === "@MARK_MESSAGE");
    return parseFunc({ ...fn, body: normalizeMarkFrameLocals(stripped.body) }, {
      ...DEFAULT_CONTEXT,
      calleeName: "萃香",
      calleeCharaNum: 10,
    }, {
      symbols,
      resolveStaticCall: (functionName) => {
        const callee = functions.get(`@${functionName}`.toUpperCase());
        if (!callee || !/^@MARK_MESSAGE_[APRST]$/.test(callee.name.toUpperCase())) return null;
        return parseMarkFunction(callee, new Set([...active, canonical]));
      },
    }).body;
  };
  for (const fn of functions.values()) {
    if (fn.name.toUpperCase() !== "@MARK_MESSAGE") continue;
    const stripped = stripFrameGuardAndColorAndDispatcher(fn.body, true);
    body = parseMarkFunction(fn, new Set());
    hadColor = stripped.hadColorCall;
  }
  if (!body) {
    throw new Error("MARK_MESSAGE function not found in EVENT_MESSAGE_MARK.ERB");
  }
  const asset: SharedMarkDialogueAssets = {
    sourceBody: body,
    dedupBit: MARK_DEDUP_BIT,
    hasColorReset: hadColor,
  };
  const serialized = `${JSON.stringify(asset)}\n`;
  await Promise.all([
    fs.writeFile(path.join(root, "modernization/out/shared-mark.native-dialogue.json"), serialized, "utf8"),
    fs.writeFile(path.join(root, "web/app/game/shared-mark.native-dialogue.json"), serialized, "utf8"),
  ]);
  return asset;
}

const isEntryPoint = process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
  Promise.all([buildSharedSpEventDialogueAsset(), buildSharedMarkDialogueAsset()])
    .then(([spEvent, mark]) =>
      console.log(
        `Shared SPEVENT native asset: ${spEvent.sourceSubidCount} subids ` +
          `(${Object.keys(spEvent.bySubid).join(",")}); ` +
          `shared MARK body: ${mark.sourceBody.type} (dispatcher helpers expanded)`,
      ),
    )
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
}
