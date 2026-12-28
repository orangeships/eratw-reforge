import type { KojoCommandIndex } from "../../../modernization/runtime/kojo/types.js";
import {
  checkedKojoPath, decodeStudioSnapshot, isStudioKojoExport, sourceVersion,
} from "../../../modernization/runtime/kojo/source-file.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import type { GameScreen } from "../state/scene-store.js";

// A new project already has the initial SET_SLEEP state while the player
// is choosing a script. No overnight dialogue is running on these screens.
const beforePlay = new Set<GameScreen>([
  "title", "projectSelect", "newGameSetup", "residenceSelect", "kojoSelect", "newGameOptions",
]);

/** A choice can replay the entire function. Do not switch versions until
 * the reader and any host which can reopen it have finished. */
export function studioKojoReloadBusy(screen: GameScreen, ui: {
  loading: boolean;
  dialogueQueue: readonly unknown[];
  pendingPrompt: unknown;
  pendingKojoChoice: unknown;
  state: Pick<GameState, "dailyEventSession" | "sleepSession" | "walkSession"> | null;
}): boolean {
  return Boolean(ui.loading || ui.dialogueQueue.length || ui.pendingPrompt || ui.pendingKojoChoice
    || ui.state?.dailyEventSession || (ui.state?.sleepSession && !beforePlay.has(screen)) || ui.state?.walkSession?.encounter
    || screen === "kojoUpdate" || screen === "nightSettlement" || screen === "danmakuBattle");
}

export function sameStudioProject(a: string, b: string): boolean {
  const normalized = (root: string) => {
    const path = root.replaceAll("\\", "/").replace(/\/+$/, "");
    return /^[a-z]:\//i.test(path) ? path.toLowerCase() : path;
  };
  return normalized(a) === normalized(b);
}

function validateFile(file: unknown, charaNum: number) {
  const owner = typeof file === "string" && /^個人口上\/(\d+)\s+[^/]+\/.+\.erb$/i.exec(checkedKojoPath(file));
  if (!owner || Number(owner[1]) !== charaNum) {
    throw new Error("口上索引包含当前角色目录之外的文件");
  }
}

/** The development artifact lives next to other generated manifests. A
 * sibling project's snapshot cannot be used with a different asset grant.
 * Validate the entire candidate before replacing a live router. */
export function checkedStudioKojoIndex(raw: unknown, projectRoot: string): KojoCommandIndex {
  const index = raw as Partial<KojoCommandIndex> | null;
  if (!index || typeof index.projectRoot !== "string" || !sameStudioProject(index.projectRoot, projectRoot)
      || !index.generatedAt || !Array.isArray(index.charaNums) || !index.charaNums.length
      || new Set(index.charaNums).size !== index.charaNums.length
      || !index.variants || Object.keys(index.variants).length !== index.charaNums.length) {
    throw new Error("本地口上索引与当前项目不符");
  }
  const snapshots = new Map<string, { root: boolean; version: string }>();
  const verified = new Set<string>();
  for (const [path, base64] of Object.entries(index.studioSources ?? {})) {
    if (typeof base64 !== "string") throw new Error("工作台缓存缺少源文件");
    const source = decodeStudioSnapshot(base64);
    snapshots.set(checkedKojoPath(path), {
      root: isStudioKojoExport(source.text.split("\n", 8)), version: sourceVersion(source),
    });
  }
  const verify = (path: string, expected: string) => {
    if (snapshots.get(path)?.version !== expected) throw new Error("工作台源文件指纹不匹配 " + path);
    verified.add(path);
  };
  function validateRoutes(value: unknown, files: Set<string>, depth: number): void {
    if (!value || typeof value !== "object") return;
    if (depth > 8) throw new Error("口上索引层次无效");
    if ("filePath" in value) {
      const loc = value as Record<string, unknown>;
      if (typeof loc.filePath !== "string" || !files.has(loc.filePath) || typeof loc.funcName !== "string"
          || !Number.isInteger(loc.lineStart) || !Number.isInteger(loc.lineEnd)
          || typeof loc.contentFingerprint !== "string" || !/^[0-9a-f]{8}:[0-9a-f]{8}$/.test(loc.contentFingerprint)) {
        throw new Error("本地口上索引缺少文件、函数或版本信息");
      }
      const archived = loc.strictCalls === true && snapshots.get(loc.filePath)?.root;
      if (archived) verify(loc.filePath, loc.contentFingerprint);
      for (const [path, version] of Object.entries(loc.callLinks ?? {})) {
        if (!files.has(path) || typeof version !== "string" || !/^[0-9a-f]{8}:[0-9a-f]{8}$/.test(version)) {
          throw new Error("口上依赖不属于当前版本");
        }
        if (archived) verify(path, version);
      }
      return;
    }
    for (const child of Object.values(value)) validateRoutes(child, files, depth + 1);
  }

  for (const id of index.charaNums) {
    const variants = index.variants[id];
    if (!Number.isSafeInteger(id) || !Array.isArray(variants) || !variants.length) throw new Error("口上角色索引无效");
    for (const variant of variants) {
      if (!Array.isArray(variant.files) || !variant.commands || typeof variant.variantCode !== "string") {
        throw new Error("口上版本索引无效");
      }
      for (const file of variant.files) validateFile(file, id);
      validateRoutes(variant, new Set(variant.files), 0);
    }
  }
  if (verified.size !== snapshots.size) throw new Error("工作台缓存包含未经声明的源文件");
  return index as KojoCommandIndex;
}
