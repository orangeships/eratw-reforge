/** Build an indexed character-variant dialogue asset for Browser and Tauri. */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { readXmlText as readErbText } from "../importer/encoding/read-text.js";
import { extractFuncs } from "../importer/kojo/extractor.js";
import { parseFunc } from "../importer/kojo/parser.js";
import { DEFAULT_CONTEXT } from "../importer/kojo/substitute.js";
import { loadKojoSymbolArtifact } from "./build-kojo-symbols.js";
import type { FuncLocation, KojoNode, VariantIndex } from "../runtime/kojo/types.js";
import type { GeneratedCommandReturnPolicy } from "../runtime/kojo/native-packs/generated-assets.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const upstream = path.join(root, "eratw-sub-modding-main");
const indexPath = path.join(root, "modernization/out/kojo-index.json");

interface KojoIndex {
  variants: Record<string, VariantIndex[]>;
}

export interface GeneratedNativeDialogueAsset {
  sourceRouteCount: number;
  byCom: Record<string, KojoNode>;
  byScom: Record<string, KojoNode>;
  byEvent: Record<string, KojoNode>;
  bySpEvent: Record<string, KojoNode>;
  byCounter: Record<string, KojoNode>;
  commandReturnPolicies: Record<string, GeneratedCommandReturnPolicy>;
  sharedCounterActions: number[];
  sharedEventArms: number[];
  sharedPalamArms: string[];
  sharedSpEventSubids: number[];
  sharedMarkArms: number[];
  byPalam: Record<string, KojoNode>;
  encounter?: KojoNode;
  mark?: KojoNode;
}

async function counterCallsSharedMessage(location: FuncLocation): Promise<boolean> {
  const sourcePath = path.join(upstream, "ERB", "鍙ｄ笂銉\u30fb\u30e1\u30c3\u30bb\u30fc\u30b8\u95a2\u9023", ...location.filePath.split(/[\\/]/));
  const source = await readErbText(sourcePath);
  const functions = new Map(extractFuncs(source).map((candidate) => [candidate.name.toUpperCase(), candidate] as const));
  const directName = location.funcName.replace(/^@/, "").replace(/_1$/, "");
  const wrapper = functions.get(`@${directName}`.toUpperCase());
  return wrapper?.body.some((line) => /^CALL\s+EVENT_COUNTER_MESSAGE\b/i.test(line)) ?? false;
}

export interface NativeDialogueBuildTarget {
  readonly charaNum: number;
  readonly variantCode: string;
  readonly calleeName: string;
  /** File stem for modernization/out and web/app/game. */
  readonly assetName: string;
}

async function parseLocation(
  location: FuncLocation,
  target: NativeDialogueBuildTarget,
  symbols: Awaited<ReturnType<typeof loadKojoSymbolArtifact>>["namespaces"],
): Promise<{
  node: KojoNode;
  callsSharedCounterMessage: boolean;
  callsSharedGoodMorning: boolean;
  callsSharedPalam: string | null;
  callsSharedSpEvent: number | null;
  callsSharedMark: boolean;
  wrapperReturnPolicy: GeneratedCommandReturnPolicy | null;
}> {
  const sourcePath = path.join(upstream, "ERB", "口上・メッセージ関連", ...location.filePath.split(/[\\/]/));
  const source = await readErbText(sourcePath);
  const expected = location.funcName.startsWith("@") ? location.funcName : `@${location.funcName}`;
  const functions = new Map(extractFuncs(source).map((candidate) => [candidate.name.toUpperCase(), candidate] as const));
  const fn = functions.get(expected.toUpperCase());
  if (!fn) throw new Error(`Missing indexed function ${location.funcName} in ${location.filePath}`);
  const context = {
    ...DEFAULT_CONTEXT,
    calleeName: target.calleeName,
    calleeCharaNum: target.charaNum,
  };
  const parseWithStaticCalls = (current: typeof fn, visiting: ReadonlySet<string>): KojoNode =>
    parseFunc(current, context, {
      symbols,
      resolveStaticCall: (functionName) => {
        const callee = functions.get(`@${functionName}`.toUpperCase());
        const canonical = callee?.name.toUpperCase();
        return !callee || !canonical || visiting.has(canonical)
          ? null
          : parseWithStaticCalls(callee, new Set([...visiting, canonical]));
      },
    }).body;
  const directName = location.funcName.replace(/^@/, "").replace(/_1$/, "");
  const wrapper = functions.get(`@${directName}`.toUpperCase());
  const palamCall = wrapper?.body
    .map((line) => /^CALL\s+PALAM_MESSAGE_([A-Za-z0-9_]+)\b/i.exec(line.trim()))
    .find((match) => match !== null) ?? null;
  const spEventCall = wrapper?.body
    .map((line) => /^CALL\s+SPEVENT_MESSAGE_(\d+)\b/i.exec(line.trim()))
    .find((match) => match !== null) ?? null;
  const markCall = wrapper?.body.some((line) => /^CALL\s+MARK_MESSAGE\b/i.test(line.trim())) ?? false;
  const wrapperReturn = [...(wrapper?.body ?? [])]
    .reverse()
    .map((line) => /^RETURN\s*(.*)$/i.exec(line.trim()))
    .find((match) => match !== null);
  const wrapperReturnPolicy = wrapperReturn && /^-?\d+$/.test(wrapperReturn[1]!.trim())
    ? { kind: "constant" as const, value: Number(wrapperReturn[1]!.trim()) }
    : null;
  return {
    node: parseWithStaticCalls(fn, new Set([fn.name.toUpperCase()])),
    callsSharedCounterMessage: wrapper?.body.some((line) => /^CALL\s+EVENT_COUNTER_MESSAGE\b/i.test(line)) ?? false,
    callsSharedGoodMorning: wrapper?.body.some((line) => /^CALL\s+MESSAGE_GOODMONING\b/i.test(line)) ?? false,
    callsSharedPalam: palamCall ? palamCall[1]!.toUpperCase() : null,
    callsSharedSpEvent: spEventCall ? Number(spEventCall[1]) : null,
    callsSharedMark: markCall,
    wrapperReturnPolicy,
  };
}

export async function buildNativeDialogueAsset(target: NativeDialogueBuildTarget): Promise<GeneratedNativeDialogueAsset> {
  const index = JSON.parse(await fs.readFile(indexPath, "utf8")) as KojoIndex;
  const variant = index.variants[String(target.charaNum)]?.find(
    (candidate) => candidate.variantCode === target.variantCode,
  );
  if (!variant) throw new Error(`Missing K${target.charaNum} variant ${target.variantCode || "default"}`);

  const symbols = (await loadKojoSymbolArtifact(upstream)).namespaces;
  const asset: GeneratedNativeDialogueAsset = {
    sourceRouteCount: 0,
    byCom: {},
    byScom: {},
    byEvent: {},
    bySpEvent: {},
    byCounter: {},
    commandReturnPolicies: {},
    sharedCounterActions: [],
    sharedEventArms: [],
    sharedPalamArms: [],
    sharedSpEventSubids: [],
    sharedMarkArms: [],
    byPalam: {},
  };
  for (const [key, location] of Object.entries(variant.commands)) {
    const commandNo = key.split(":")[1];
    if (!commandNo) continue;
    const parsed = await parseLocation(location, target, symbols);
    (key.startsWith("SCOM:") ? asset.byScom : asset.byCom)[commandNo] = parsed.node;
    if (parsed.wrapperReturnPolicy) {
      asset.commandReturnPolicies[key] = parsed.wrapperReturnPolicy;
    }
    asset.sourceRouteCount++;
  }
  for (const [key, location] of Object.entries(variant.events ?? {})) {
    const parsed = await parseLocation(location, target, symbols);
    asset.byEvent[key.split(":")[1]!] = parsed.node;
    if (parsed.callsSharedGoodMorning) asset.sharedEventArms.push(Number(key.split(":")[1]));
    asset.sourceRouteCount++;
  }
  for (const [key, location] of Object.entries(variant.spEvents ?? {})) {
    const parsed = await parseLocation(location, target, symbols);
    asset.bySpEvent[key.split(":")[1]!] = parsed.node;
    if (parsed.callsSharedSpEvent !== null && !asset.sharedSpEventSubids.includes(parsed.callsSharedSpEvent)) {
      asset.sharedSpEventSubids.push(parsed.callsSharedSpEvent);
    }
    asset.sourceRouteCount++;
  }
  for (const [key, location] of Object.entries(variant.counters ?? {})) {
    const parsed = await parseLocation(location, target, symbols);
    asset.byCounter[key] = parsed.node;
    if (parsed.callsSharedCounterMessage) asset.sharedCounterActions.push(Number(key));
    asset.sourceRouteCount++;
  }
  for (const [key, location] of Object.entries(variant.palams ?? {})) {
    const parsed = await parseLocation(location, target, symbols);
    asset.byPalam[key] = parsed.node;
    if (parsed.callsSharedPalam && !asset.sharedPalamArms.includes(parsed.callsSharedPalam)) {
      asset.sharedPalamArms.push(parsed.callsSharedPalam);
    }
    asset.sourceRouteCount++;
  }
  if (variant.encounter) {
    asset.encounter = (await parseLocation(variant.encounter, target, symbols)).node;
    asset.sourceRouteCount++;
  }
  if (variant.mark) {
    const parsed = await parseLocation(variant.mark, target, symbols);
    asset.mark = parsed.node;
    if (parsed.callsSharedMark) asset.sharedMarkArms.push(3);
    asset.sourceRouteCount++;
  }
  if (variant.update) {
    const parsed = await parseLocation(variant.update, target, symbols);
    asset.update = parsed.node;
    asset.sourceRouteCount++;
  }

  const serialized = `${JSON.stringify(asset)}\n`;
  const outputPaths = [
    path.join(root, "modernization/out", `${target.assetName}.native-dialogue.json`),
    path.join(root, "web/app/game", `${target.assetName}.native-dialogue.json`),
  ];
  await Promise.all(outputPaths.map((outputPath) => fs.writeFile(outputPath, serialized, "utf8")));
  return asset;
}
