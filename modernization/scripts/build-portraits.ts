/**
 * Parity QA Wave 8 — build-portraits (P-30b real立绘).
 *
 * eraTW registers each character's default full-body立绘 as a named sprite in
 * `resources/初期立绘/立ち絵.xml`. The backing WebP is a sprite sheet: the XML
 * `param="x,y,width,height"` is the crop rectangle Emuera passes to
 * `SPRITECREATE`. Copying the WebP alone therefore renders the whole sheet.
 *
 * The bundle also carries the selectable alternate packages exposed by the
 * upstream `CFLAG:差し替え適用`.  Package ids are represented by the
 * `別立ち[_N]` / `別顔[_N]` resource prefixes; the runtime remains pure and
 * only consumes this generated metadata.  Missing/invalid entries are omitted
 * so the renderer can fall back to the default package.
 *
 * Reads upstream read-only (never mutates `resources/`); writes only into
 * `web/public/` + `web/app/game/`. Same posture as build-charas.
 *
 * Run via `pnpm build-portraits` (falls back to ERA_TW_PROJECT_ROOT, then
 * the in-repo `eratw-sub-modding-main`).
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { createHash } from "node:crypto";
import { CONFIGURED_ROSTER_IDS } from "../runtime/world/configured-roster.js";
import { loadPackManifests, readImageSize, resolveCropRect, type PackCrop, type PackManifest, type PackSlot } from "./portrait-pack.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, "../../web/public/portraits");
const manifestFile = path.resolve(here, "../../web/public/portraits/.build-manifest.json");
const bundleFile = path.resolve(here, "../../web/app/game/portraits.bundle.json");
const charaBundleFile = path.resolve(here, "../../web/app/game/charas.bundle.json");
const DEFAULT_PORTRAIT_INDEX = "初期立绘/立ち絵.xml";
/** External packs (authored residents, new artist sets, player imports) live as
 *  JSON manifests in this directory and are never hand-coded here. */
const userPackDir = path.resolve(here, "../../user-assets/packs");

type PortraitExpressionKey = "normal" | "smile" | "angry" | "sleep" | "aroused" | "climax";
type PortraitFaceExpressionKey = PortraitExpressionKey | "lust";

interface PortraitCrop {
  sprite: string;
  src: string;
  rect: [x: number, y: number, width: number, height: number];
}

interface PortraitCommandImageSet {
  clothed?: PortraitCrop;
  naked?: PortraitCrop;
}

interface PortraitImageSource extends PortraitCrop {
  variants?: Partial<Record<PortraitFaceExpressionKey, PortraitCrop>>;
  commandImages?: Record<string, PortraitCommandImageSet>;
  nude?: PortraitImageSource;
}

/**
 * 一个服装词在某一个 clothing 维度下的全部裁切。
 *
 * `clothed` / `naked` **必须分栏**，不能像基包那样把裸体版塞进 clothed 槽：
 * 换装判定常常发生在裸体状态下（`_浴袍` 只在 `IF CHECK_NUDE` 分支里判），
 * 这类服装**只有 `_裸_` 命名**的图。合成一栏会把裸体图登记成穿衣图 ——
 * 正是 P0-B 修过的那一类错，所以这里宁可多一栏也不复用那个形状。
 */
interface PortraitOutfitClothingSet {
  clothed?: PortraitImageSource;
  naked?: PortraitImageSource;
}

/**
 * 一个服装词在**某一个表示形式**下的全部裁切。
 *
 * 挂在表示形式上（而不是角色上）是有原因的：上游的精灵名带表示形式前缀，
 * 换装图绝大多数只存在于**替换立绘包**里 —— 萃香的 `_下着` 在
 * `EN_IMG/327/10_別立.webp`（`別立ち_服_下着_通常_10`），基包 `立絵` 下
 * 根本没有。所以「基包有 _下着」和「1 号包有 _下着」是两件事，
 * 放在一起会导致玩家选了 1 号包却画出别的包的图。
 */
interface PortraitOutfitSet {
  /** 立絵 维度（`立絵_*` / `別立ちN_*`）。 */
  standing?: PortraitOutfitClothingSet;
  /** 顔絵 维度（`顔絵_*` / `別顔N_*`）。 */
  face?: PortraitOutfitClothingSet;
}

/** 服装词 → 该表示形式下的裁切表。键是上游 `RESULTS = _xxx` 的 `xxx`。 */
type PortraitOutfitMap = Record<string, PortraitOutfitSet>;

interface PortraitPack {
  id: number;
  label: string;
  standing?: PortraitImageSource;
  face?: PortraitImageSource;
  /** 该包独有的换装图。 */
  outfits?: PortraitOutfitMap;
}

interface PortraitBundleEntry extends PortraitImageSource {
  rect: [x: number, y: number, width: number, height: number];
  /** 顔絵 (face-only) dimension — the same character on a DIFFERENT webp
   *  (`{id}_顔.webp`), with its own expression set (incl. 発情). Absent for
   *  characters without a face sheet → the render layer falls back to 立絵. */
  face?: PortraitImageSource;
  /** Inclusive maximum ids from CFLAG:別立有 / CFLAG:別顔有. */
  variantCount?: { standing: number; face: number };
  /** Generated alternate packages. Package 0 is the top-level default source. */
  packs?: PortraitPack[];
  /** 基包（`立絵` / `顔絵`）下的换装图。 */
  outfits?: PortraitOutfitMap;
}

interface IndexedStill {
  name: string;
  src: string;
  param: number[];
}

/** Same roster as build-charas BUNDLED_IDS — the charas the Game Client
 *  instantiates. Keep in sync; charas without a `<id>.webp` are skipped. */
const BUNDLED_IDS = CONFIGURED_ROSTER_IDS;
const EXPRESSION_SPRITES = {
  normal: "通常",
  smile: "笑顔",
  angry: "憤怒",
  sleep: "睡眠",
  aroused: "トロ顔",
  climax: "イキ顔",
} as const;
// 顔絵 (face) 表情 — the face sheet carries 通常/笑顔/憤怒/発情 for most chars
// and 睡眠 for ~30. H expressions are indexed by character and clothing;
// include them so the H portrait can follow desire and current-turn orgasms.
const FACE_SPRITES = {
  normal: "通常",
  smile: "笑顔",
  angry: "憤怒",
  lust: "発情",
  sleep: "睡眠",
  aroused: "トロ顔",
  climax: "イキ顔",
} as const;
function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) {
    return path.resolve(process.argv[flagIdx + 1]!);
  }
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

/** Parse the generated one-tag-per-entry sprite XML without pulling the full
 * manifest toolchain into this standalone asset-copy script. The authoritative
 * index is UTF-8 and only the `<i name src param/>` attributes are needed. */
async function readStillIndex(indexFile: string): Promise<IndexedStill[]> {
  const xml = await fs.readFile(indexFile, "utf-8");
  const stills: IndexedStill[] = [];
  for (const match of xml.matchAll(/<i\b[^>]*\/?>/gu)) {
    const tag = match[0];
    const attribute = (name: string): string => {
      const value = new RegExp(`\\b${name}="([^"]*)"`, "u").exec(tag)?.[1];
      return value ?? "";
    };
    const name = attribute("name");
    const src = attribute("src");
    const param = attribute("param")
      .split(",")
      .map((token) => Number(token.trim()))
      .filter(Number.isFinite);
    if (name && src) stills.push({ name, src, param });
  }
  return stills;
}

async function listXmlFiles(dir: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listXmlFiles(entryPath)));
    } else if (entry.isFile() && path.extname(entry.name).toLowerCase() === ".xml") {
      files.push(entryPath);
    }
  }
  return files;
}

async function readAllStillIndexes(
  resourcesDir: string,
  defaultIndexFile: string,
): Promise<IndexedStill[]> {
  const xmlFiles = (await listXmlFiles(resourcesDir))
    .filter((file) => path.resolve(file) !== path.resolve(defaultIndexFile))
    .sort((a, b) => a.localeCompare(b));
  const byName = new Map<string, IndexedStill>();

  // Keep the original default index authoritative when a mod repeats a name.
  for (const indexFile of [defaultIndexFile, ...xmlFiles]) {
    for (const still of await readStillIndex(indexFile)) {
      if (!byName.has(still.name)) byName.set(still.name, still);
    }
  }
  return [...byName.values()];
}

interface VariantCounts {
  standing: number;
  face: number;
}

/** Read the already-generated character CFLAG table without importing a
 * browser bundle into this Node-only generator. Old/missing bundles simply
 * produce zero counts and still allow resource discovery. */
async function readVariantCounts(): Promise<Record<string, VariantCounts>> {
  try {
    const raw = await fs.readFile(charaBundleFile, "utf-8");
    const parsed = JSON.parse(raw) as Record<string, { CFLAG?: Record<string, number> }>;
    const counts: Record<string, VariantCounts> = {};
    for (const [id, value] of Object.entries(parsed)) {
      counts[id] = {
        standing: Math.max(0, Math.trunc(Number(value.CFLAG?.["563"] ?? 0))),
        face: Math.max(0, Math.trunc(Number(value.CFLAG?.["562"] ?? 0))),
      };
    }
    return counts;
  } catch {
    return {};
  }
}

function packPrefix(kind: "standing" | "face", id: number): string {
  const base = kind === "standing" ? "別立ち" : "別顔";
  return id === 1 ? base : `${base}${id}`;
}

// ---------------------------------------------------------------------------
// 特殊服装（`@IMAGE_I<n>_特殊服装` 的 `RESULTS = _xxx`）
// ---------------------------------------------------------------------------

/**
 * 上游换装图的精灵名有**两种**拼法，必须都试：
 *
 * - 服装在第 3 段：`別立ち_服_バニー_通常_10`、`顔絵_服_浴袍_通常_26`
 * - 服装在末尾：  `立絵_服_通常_1_冬服`（`初期立绘/立ち絵.xml` 里的季节服全是这种）
 *
 * 少认一种不会报错，只会让那批图**静默不出现**（渲染层找不到就回退普通立绘）。
 */
function outfitCandidates(
  prefix: string,
  expression: string,
  charaNum: number,
  clothing: "服" | "裸",
  token: string,
): string[] {
  return [
    `${prefix}_${clothing}_${token}_${expression}_${charaNum}`,
    `${prefix}_${clothing}_${expression}_${charaNum}_${token}`,
  ];
}

function findOutfitStill(
  byName: Map<string, IndexedStill>,
  prefix: string,
  expression: string,
  charaNum: number,
  clothing: "服" | "裸",
  token: string,
): IndexedStill | undefined {
  for (const name of outfitCandidates(prefix, expression, charaNum, clothing, token)) {
    const hit = byName.get(name);
    if (hit) return hit;
  }
  return undefined;
}

/**
 * 读 `special-outfit.json`，拿到「每个角色实际用到的服装词」。
 *
 * 这是**必要的耦合而不是重复劳动**：换装图的候选空间是 272 个词 × 132 个角色
 * ≈ 3.6 万种组合，而索引里只有约 390 种真的存在图。不按 IR 裁剪就只能全量扫，
 * 产物会多出几千条永远选不上的条目。IR 是上游判定规则的机器可读形式，
 * 拿它当「这个角色可能穿什么」的清单正合适。
 *
 * **缺文件时直接失败**，不静默降级。降级看起来无害（只少一批换装图），
 * 但症状是「立绘里兔女郎不见了」而且没有任何线索，排查成本极高 ——
 * 正是这轮一直在对抗的那类静默失败。确实只要基础立绘时用 `--no-outfits`。
 */
async function readOutfitTokens(): Promise<Map<number, string[]>> {
  if (process.argv.includes("--no-outfits")) {
    console.warn("build-portraits: --no-outfits —— 跳过换装图，仅生成基础立绘。");
    return new Map();
  }
  const file = path.resolve(here, "../../web/app/game/special-outfit.bundle.json");
  let parsed: Array<{
    charaNum: number;
    rules: Array<{ token: string | { then: string; otherwise: string } }>;
  }>;
  try {
    parsed = JSON.parse(await fs.readFile(file, "utf-8"));
  } catch (err) {
    throw new Error(
      `build-portraits: 读不到换装判定表 ${file}（${(err as Error).message}）。\n` +
        `  先跑 pnpm build-special-outfit，或用 --no-outfits 明确表示只要基础立绘。`,
    );
  }
  const byChara = new Map<number, string[]>();
  for (const table of parsed) {
    const tokens = new Set<string>();
    for (const rule of table.rules) {
      tokens.add(typeof rule.token === "string" ? rule.token : rule.token.then);
      if (typeof rule.token !== "string") tokens.add(rule.token.otherwise);
    }
    byChara.set(table.charaNum, [...tokens]);
  }
  return byChara;
}

/** Stable short digest of the UPSTREAM SOURCE PATH (not the file contents).
 *  Upstream reuses the same basename across different artist/pack folders —
 *  e.g. `初期立绘/11_顔.webp` (default 顔絵) vs `EN_IMG/D 紅茶/11_顔.webp`
 *  (別顔4). Upstream never mixes them because it addresses sprites by full
 *  resource NAME through the XML index, never by filename. Flattening them
 *  into one output directory therefore requires the path to survive in the
 *  output name, or one art set silently overwrites the other and a rect
 *  harvested from set A gets painted onto set B's pixels. */
function sourceFingerprint(src: string): string {
  return createHash("sha1").update(src).digest("hex").slice(0, 8);
}

/** `<upstream basename>__<source path fingerprint><ext>` — unique per upstream
 *  file, still human-readable, and stable across runs and locales. */
function outputNameFor(src: string): string {
  const ext = path.extname(src);
  const stem = path.basename(src, ext);
  return `${stem}__${sourceFingerprint(src)}${ext}`;
}

/** Every distinct image file a pack manifest references. */
function collectPackImages(manifest: PackManifest): string[] {
  const images = new Set<string>();
  const visit = (slot: PackSlot | undefined): void => {
    if (!slot) return;
    for (const crop of [slot.clothed, slot.naked, ...Object.values(slot.variants ?? {}), ...Object.values(slot.commands ?? {})]) {
      if (crop) images.add(crop.image);
    }
  };
  visit(manifest.standing);
  visit(manifest.face);
  for (const entry of manifest.packages ?? []) {
    visit(entry.standing);
    visit(entry.face);
  }
  return [...images].sort();
}

/**
 * How many replacement packages the RENDERER may offer, derived from the art
 * that actually exists — never from CFLAG 562/563.
 *
 * CFLAG is a per-character field that rides along in the save file, but
 * "which packages are installed" is a property of the art set, not of the
 * player's progress. Reading it from CFLAG made the picker offer slots with no
 * art behind them: picking one silently rendered the default set, which reads
 * to the player as the wrong art. It is also what made 7 characters disagree
 * with their own art (e.g. char 54 declared 4 packages but only had 1, 3, 4).
 *
 * The reported number is a maximum, used for clamping a saved selection; the
 * picker itself lists the ids that exist (see portraitVariantIds).
 */
function availabilityOf(packs: readonly PortraitPack[]): { standing: number; face: number } {
  const highest = (has: (pack: PortraitPack) => boolean): number =>
    packs.reduce((max, pack) => (has(pack) ? Math.max(max, pack.id) : max), 0);
  return {
    standing: highest((p) => !!p.standing),
    face: highest((p) => !!p.face),
  };
}

function expressionCandidates(
  prefix: string,
  expression: string,
  charaNum: number,
  clothing: "服" | "裸",
): string[] {
  const id = String(charaNum);
  const names = [
    `${prefix}_${clothing}_${expression}_${id}`,
    `${prefix}_${expression}_${id}`,
  ];
  return names;
}

function findPackStill(
  byName: Map<string, IndexedStill>,
  kind: "standing" | "face",
  packId: number,
  expression: string,
  charaNum: number,
  clothing: "服" | "裸",
): IndexedStill | undefined {
  const prefix = packPrefix(kind, packId);
  for (const name of expressionCandidates(prefix, expression, charaNum, clothing)) {
    const exact = byName.get(name);
    if (exact) return exact;
  }
  // A costume or special expression is never an ordinary idle pose.
  return undefined;
}

// A few upstream XML grids predate resizing of their WebP sheets. Restrict
// repairs to those exact layouts, and check every crop against the real file.
function checkedRect(still: IndexedStill, width: number, height: number): PortraitCrop["rect"] {
  let [x, y, w, h] = still.param;
  if (/^(別顔|顔絵)_裸_浴袍_.*_(17|36)$/.test(still.name) &&
      y === 0 && w === h && h > height && Math.abs(width - 4 * height) <= 1) {
    const column = x / w;
    x = Math.round(column * width / 4);
    w = Math.round((column + 1) * width / 4) - x;
    h = height;
  } else if (/^別立ち_服_固有下着_.*_17$/.test(still.name) &&
      width === 540 && height === 1800 && y === 1720 && w === 180 && h === 180) {
    y = 1620; // tenth and last 180px row
  } else if (still.name === "顔絵_服_バニー_発情_68" && width === 892 && x === 720 && w === 180) {
    w = width - x;
  }
  if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > width || y + h > height) {
    throw new Error(`Invalid portrait crop ${still.name} [${x},${y},${w},${h}] in ${still.src} (${width}×${height})`);
  }
  return [x, y, w, h];
}

async function main(): Promise<void> {
  const resourcesDir = path.join(resolveProjectRoot(), "resources");
  const indexFile = path.join(resourcesDir, ...DEFAULT_PORTRAIT_INDEX.split("/"));
  if (!(await exists(indexFile))) {
    throw new Error(`build-portraits: missing sprite index ${DEFAULT_PORTRAIT_INDEX}`);
  }
  const stills = await readAllStillIndexes(resourcesDir, indexFile);
  const byName = new Map(stills.map((entry) => [entry.name, entry]));
  const variantCounts = await readVariantCounts();
  const outfitTokens = await readOutfitTokens();
  /** 整个 bundle 里真的落了图的 (角色, 服装词, 表示形式) 条数。 */
  let outfitTokenCount = 0;

  // P0-A guard: prove the output namespace is injective BEFORE writing
  // anything. Every upstream source must map to exactly one output name, and
  // no two sources may share an output name. If either invariant breaks, fail
  // loudly instead of silently shipping cross-set portraits.
  //
  // User packs join the same namespace. They used to be a hand-edited array
  // copied AFTER this guard, so two packs naming the same output file would
  // have overwritten each other unnoticed — the same class of bug, in the one
  // place the guard did not reach.
  const outputOwners = new Map<string, string>();
  const collisions: string[] = [];
  const claim = (outputName: string, owner: string): void => {
    const previous = outputOwners.get(outputName);
    if (previous && previous !== owner) collisions.push(`${outputName}\n      ${previous}\n      ${owner}`);
    else outputOwners.set(outputName, owner);
  };
  for (const still of stills) {
    if (!(await exists(path.join(resourcesDir, ...still.src.split("/"))))) continue;
    claim(outputNameFor(still.src), still.src);
  }

  const userPacks = await loadPackManifests(userPackDir);
  for (const { file, manifest, imageDir } of userPacks) {
    for (const image of collectPackImages(manifest)) {
      const source = path.join(imageDir, image);
      if (!(await exists(source))) {
        throw new Error(`build-portraits: pack ${file} references missing image ${source}`);
      }
      claim(outputNameFor(`user-assets/sheets/${image}`), `user-assets/sheets/${image} (${file})`);
    }
  }
  if (collisions.length > 0) {
    throw new Error(
      `build-portraits: output name collision — ${collisions.length} source file(s) ` +
        `map to the same output name:\n      ${collisions.join("\n      ")}`,
    );
  }

  // P0-B: the output directory is owned entirely by this generator (every file
  // in it is a verbatim copy of an upstream sprite, or a copied authored
  // asset). Clearing it first is what stops deleted/renamed upstream
  // resources from lingering forever and later shadowing a new resource with
  // the same basename.
  await fs.rm(outDir, { recursive: true, force: true });
  await fs.mkdir(outDir, { recursive: true });

  const bundle: Record<string, PortraitBundleEntry> = {};
  const missing: number[] = [];
  /** Every file this run actually copied — becomes the on-disk manifest. */
  const emitted = new Set<string>();
  const sizes = new Map<string, { width: number; height: number }>();
  for (const id of BUNDLED_IDS) {
    const spriteName = `立絵_服_通常_${id}`;
    const sprite = byName.get(spriteName);
    const [x, y, width, height] = sprite?.param ?? [];
    if (
      !sprite ||
      ![x, y, width, height].every(Number.isFinite) ||
      width! <= 0 ||
      height! <= 0
    ) {
      missing.push(id);
      continue;
    }

    const copySprite = async (still: IndexedStill): Promise<PortraitCrop | null> => {
      const [cropX, cropY, cropWidth, cropHeight] = still.param;
      if (![cropX, cropY, cropWidth, cropHeight].every(Number.isFinite) || cropWidth! <= 0 || cropHeight! <= 0) {
        return null;
      }
      const sourceFile = path.join(resourcesDir, ...still.src.split("/"));
      if (!(await exists(sourceFile))) return null;
      // Copy under a name derived from the SOURCE PATH, not from `{id}{ext}`
      // and not from a bare basename. Two constraints:
      //  1. The 顔絵 sheet lives in a DIFFERENT webp (`{id}_顔.webp`) than the
      //     立絵 sheet (`{id}.webp`); rewriting both to `{id}.webp` would
      //     clobber the standing portrait.
      //  2. Upstream reuses basenames across artist folders (64 of them at
      //     survey time), so a bare basename collides and silently paints one
      //     art set's rect onto another art set's pixels. The path fingerprint
      //     keeps the output namespace injective — see outputNameFor().
      const outputName = outputNameFor(still.src);
      let size = sizes.get(sourceFile);
      if (!size) {
        size = await readImageSize(sourceFile);
        sizes.set(sourceFile, size);
        await fs.copyFile(sourceFile, path.join(outDir, outputName));
        emitted.add(outputName);
      }
      return {
        sprite: still.name,
        src: `portraits/${outputName}`,
        rect: checkedRect(still, size.width, size.height),
      };
    };

    const buildClothingDimension = async (
      kind: "standing" | "face",
      packId: number,
      clothing: "服" | "裸",
    ): Promise<PortraitImageSource | null> => {
      const expressionTable = kind === "standing" ? EXPRESSION_SPRITES : FACE_SPRITES;
      const prefix = packId === 0
        ? kind === "standing" ? "立絵" : "顔絵"
        : packPrefix(kind, packId);
      const normalStill = packId === 0
        ? byName.get(`${prefix}_${clothing}_通常_${id}`)
        : findPackStill(byName, kind, packId, "通常", id, clothing);
      if (!normalStill) return null;
      const normal = await copySprite(normalStill);
      if (!normal) return null;
      const variants: Partial<Record<PortraitExpressionKey, PortraitCrop>> = {};
      for (const [expression, upstreamExpression] of Object.entries(expressionTable)) {
        if (expression === "normal") continue;
        const still = packId === 0
          ? byName.get(`${prefix}_${clothing}_${upstreamExpression}_${id}`)
          : findPackStill(byName, kind, packId, upstreamExpression, id, clothing);
        const copied = still ? await copySprite(still) : null;
        if (copied) variants[expression as keyof typeof variants] = copied;
      }
      const commandImages: Record<string, PortraitCommandImageSet> = {};
      const commandPrefix = `${prefix}_${clothing}_COM`;
      for (const still of byName.values()) {
        if (!still.name.startsWith(commandPrefix)) continue;
        const match = /^(\d+)_(\d+)$/u.exec(still.name.slice(commandPrefix.length));
        if (!match || Number(match[2]) !== id) continue;
        const copied = await copySprite(still);
        if (!copied) continue;
        const imageSet = commandImages[match[1]!] ?? {};
        imageSet[clothing === "服" ? "clothed" : "naked"] = copied;
        commandImages[match[1]!] = imageSet;
      }
      return {
        ...normal,
        ...(Object.keys(variants).length > 0 ? { variants } : {}),
        ...(Object.keys(commandImages).length > 0 ? { commandImages } : {}),
      };
    };

    const buildDimension = async (
      kind: "standing" | "face",
      packId: number,
    ): Promise<PortraitImageSource | null> => {
      const clothed = await buildClothingDimension(kind, packId, "服");
      const nude = await buildClothingDimension(kind, packId, "裸");
      // A package with no 服 (clothed) dimension contributes nothing. The old
      // `{ ...nude, nude }` shape published the NUDE art into the clothed slot,
      // so a clothed character was painted nude whenever a pack shipped 裸-only
      // art. Upstream instead falls back to the default package name
      // (GET_BASESTYLE: `ELSE 表示形式 = 立絵`), which returning null produces.
      if (!clothed) return null;
      const commandImages: Record<string, PortraitCommandImageSet> = {
        ...clothed.commandImages,
      };
      for (const [commandNo, nudeImages] of Object.entries(nude?.commandImages ?? {})) {
        commandImages[commandNo] = { ...commandImages[commandNo], ...nudeImages };
      }
      return {
        ...clothed,
        ...(Object.keys(commandImages).length > 0 ? { commandImages } : {}),
        ...(nude ? { nude } : {}),
      };
    };

    /**
     * 一个服装词在某个表示形式下的全部裁切。
     *
     * 与 `buildDimension` 同构，只是名字里插了一个 token，且 clothed / naked
     * 分栏而不是合并。命令图（`COM##`）不参与换装 —— 上游的换装判定发生在
     * 名字拼装之前，`QOL_IMAGE.ERB:945-950` 那段只拼体形/服装/表情，不拼 COM。
     *
     * **两栏都空就整个 token 丢掉**，不把裸体版顶到穿衣位上。
     */
    const buildOutfitDimension = async (
      kind: "standing" | "face",
      packId: number,
      token: string,
    ): Promise<PortraitOutfitClothingSet | undefined> => {
      const expressionTable = kind === "standing" ? EXPRESSION_SPRITES : FACE_SPRITES;
      const prefix = packId === 0
        ? kind === "standing" ? "立絵" : "顔絵"
        : packPrefix(kind, packId);
      const clothed = await buildOutfitClothing(prefix, expressionTable, token, "服");
      const naked = await buildOutfitClothing(prefix, expressionTable, token, "裸");
      if (!clothed && !naked) return undefined;
      return { ...(clothed ? { clothed } : {}), ...(naked ? { naked } : {}) };
    };

    const buildOutfitClothing = async (
      prefix: string,
      expressionTable: Record<string, string>,
      token: string,
      clothing: "服" | "裸",
    ): Promise<PortraitImageSource | null> => {
      const normalStill = findOutfitStill(byName, prefix, "通常", id, clothing, token);
      if (!normalStill) return null;
      const normal = await copySprite(normalStill);
      if (!normal) return null;
      const variants: Partial<Record<PortraitExpressionKey, PortraitCrop>> = {};
      for (const [expression, upstreamExpression] of Object.entries(expressionTable)) {
        if (expression === "normal") continue;
        const still = findOutfitStill(byName, prefix, upstreamExpression, id, clothing, token);
        const copied = still ? await copySprite(still) : null;
        if (copied) variants[expression as keyof typeof variants] = copied;
      }
      return {
        ...normal,
        ...(Object.keys(variants).length > 0 ? { variants } : {}),
      };
    };

    /** 某个表示形式下，这个角色所有**真的有图**的服装词。 */
    const buildOutfits = async (packId: number): Promise<PortraitOutfitMap | undefined> => {
      const tokens = outfitTokens.get(id);
      if (!tokens?.length) return undefined;
      const map: PortraitOutfitMap = {};
      for (const token of tokens) {
        const standing = await buildOutfitDimension("standing", packId, token);
        const faceOutfit = await buildOutfitDimension("face", packId, token);
        if (!standing && !faceOutfit) continue;
        map[token] = {
          ...(standing ? { standing } : {}),
          ...(faceOutfit ? { face: faceOutfit } : {}),
        };
        outfitTokenCount++;
      }
      return Object.keys(map).length > 0 ? map : undefined;
    };

    const normal = await buildDimension("standing", 0);
    if (!normal) {
      missing.push(id);
      continue;
    }

    // 顔絵 (face) dimension — `顔絵_服_{expr}_{id}` in 顔.xml, backed by
    // `{id}_顔.webp`. rect is the XML param (NOT inferred from image size — the
    // face sheet is a different grid). Absent → no `face` → render falls back
    // to 立絵.
    const face = await buildDimension("face", 0);

    const hasConfiguredCounts = Object.prototype.hasOwnProperty.call(variantCounts, String(id));
    const configuredCounts = variantCounts[String(id)];
    const discovered = {
      standing: new Set<number>(),
      face: new Set<number>(),
    };
    for (const name of byName.keys()) {
      const match = /^(別立ち|別顔)(\d*)_[^_].*_(\d+)(?:_|$)/u.exec(name);
      if (!match || Number(match[3]) !== id) continue;
      const dimension = match[1] === "別立ち" ? "standing" : "face";
      discovered[dimension].add(match[2] ? Number(match[2]) : 1);
    }
    const discoveredCounts: VariantCounts = {
      standing: Math.max(...discovered.standing, 0),
      face: Math.max(...discovered.face, 0),
    };
    const counts = configuredCounts ?? discoveredCounts;
    const configuredMax = Math.max(counts.standing, counts.face, 0);
    // CFLAG is authoritative when the generated character table is present.
    // Discovery is only a compatibility fallback for a checkout whose chara
    // bundle has not been built yet; it must not expose extra debug/resource
    // prefixes as player-selectable packages.
    const maxPack = hasConfiguredCounts
      ? configuredMax
      : Math.max(discoveredCounts.standing, discoveredCounts.face, 0);
    const packs: PortraitPack[] = [];
    for (let packId = 1; packId <= maxPack; packId++) {
      const standing = await buildDimension("standing", packId);
      const facePack = await buildDimension("face", packId);
      // **换装图不构成一个包存在的理由。** 只有换装图、没有本体立绘的包，
      // 玩家选上去什么都看不到（基包回退会把它画成普通立绘），会变成
      // 选择器里一个永远等于「没变化」的选项。上游 `GET_BASESTYLE`
      // 找不到表示形式时同样退回 `立絵`。所以判空只看本体两维。
      if (!standing && !facePack) continue;
      // 只有活下来的包才找换装图 —— 死包的换装图玩家永远看不到，
      // 提前跳过连文件都不用复制。
      const outfits = await buildOutfits(packId);
      packs.push({
        id: packId,
        label: `替换立绘包 ${packId}`,
        ...(standing ? { standing } : {}),
        ...(facePack ? { face: facePack } : {}),
        ...(outfits ? { outfits } : {}),
      });
    }

    const baseOutfits = await buildOutfits(0);

    bundle[String(id)] = {
      ...normal,
      ...(face ? { face } : {}),
      variantCount: availabilityOf(packs),
      ...(packs.length > 0 ? { packs } : {}),
      ...(baseOutfits ? { outfits: baseOutfits } : {}),
    };
  }

  // Art that does not come from the upstream XML indexes: authored residents
  // (stable `role:` key, so old-save slot adoption cannot orphan them), new
  // artist sets, and player imports. All of it is declared in
  // `user-assets/packs/*.json` — nothing about a pack is hand-coded here.
  const copiedPackImages = new Set<string>();
  for (const { file, manifest, imageDir } of userPacks) {
    if (bundle[manifest.key]) {
      throw new Error(
        `build-portraits: pack ${file} declares key "${manifest.key}", which is already ` +
          `in the bundle (upstream roster or another pack). Keys must be unique.`,
      );
    }

    const copyPackImage = async (image: string): Promise<string> => {
      const outputName = outputNameFor(`user-assets/sheets/${image}`);
      if (!copiedPackImages.has(outputName)) {
        await fs.copyFile(path.join(imageDir, image), path.join(outDir, outputName));
        copiedPackImages.add(outputName);
      }
      return outputName;
    };

    // Sprite names follow upstream's `<basestyle>_<clothes>_<expression>_<tail>`
    // so an authored pack is addressable by the same kind of name as upstream
    // art (portraitForSpriteName matches on it). The manifest's `sprite` is
    // the authoritative default; the rest are derived from it.
    const parts = manifest.sprite.split("_");
    if (parts.length < 4) {
      throw new Error(
        `build-portraits: pack ${file} has sprite "${manifest.sprite}", which does not ` +
          `follow <basestyle>_<clothes>_<expression>_<tail> (e.g. 立絵_服_通常_霖之助).`,
      );
    }
    const tail = parts.slice(3).join("_");
    const composeSprite = (basestyle: string, clothes: string, expression: string): string =>
      `${basestyle}_${clothes}_${expression}_${tail}`;

    const buildPackSlot = async (
      slot: PackSlot | undefined,
      basestyle: string,
      defaultSprite: string,
    ): Promise<PortraitImageSource | null> => {
      if (!slot) return null;
      const build = async (crop: PackCrop | undefined, sprite: string): Promise<PortraitCrop | null> => {
        if (!crop) return null;
        const outputName = await copyPackImage(crop.image);
        emitted.add(outputName);
        const rect = await resolveCropRect(crop, imageDir);
        return { sprite, src: `portraits/${outputName}`, rect };
      };
      const clothed = await build(slot.clothed, defaultSprite);
      const naked = await build(slot.naked, composeSprite(basestyle, "裸", parts[2]!));
      // A slot with only a naked crop is still a slot: keep it and let the
      // clothed path fall back to the default package, which is what upstream
      // does. Publishing the NUDE crop into the clothed position is the bug
      // this guards against.
      if (!clothed && !naked) return null;
      const variants: Partial<Record<PortraitExpressionKey, PortraitCrop>> = {};
      for (const [expression, crop] of Object.entries(slot.variants ?? {})) {
        const label = manifest.expressionNames?.[expression] ?? expression;
        const built = await build(crop, composeSprite(basestyle, "服", label));
        if (built) variants[expression as PortraitExpressionKey] = built;
      }
      const commandImages: Record<string, PortraitCommandImageSet> = {};
      for (const [commandNo, crop] of Object.entries(slot.commands ?? {})) {
        const built = await build(crop, `${basestyle}_服_COM${commandNo}_${tail}`);
        if (built) commandImages[commandNo] = { clothed: built };
      }
      return {
        ...(clothed ?? naked!),
        ...(clothed && naked ? { nude: naked } : {}),
        ...(Object.keys(variants).length > 0 ? { variants } : {}),
        ...(Object.keys(commandImages).length > 0 ? { commandImages } : {}),
      };
    };

    const standingBase = parts[0]!;
    const faceBase = standingBase === "立絵" ? "顔絵" : standingBase;
    const standing = await buildPackSlot(manifest.standing, standingBase, manifest.sprite);
    const face = await buildPackSlot(manifest.face, faceBase, composeSprite(faceBase, parts[1]!, parts[2]!));
    const packs: PortraitPack[] = [];
    for (const entry of manifest.packages ?? []) {
      const suffix = entry.id > 1 ? String(entry.id) : "";
      const packStanding = await buildPackSlot(entry.standing, `別立ち${suffix}`, composeSprite(`別立ち${suffix}`, parts[1]!, parts[2]!));
      const packFace = await buildPackSlot(entry.face, `別顔${suffix}`, composeSprite(`別顔${suffix}`, parts[1]!, parts[2]!));
      if (!packStanding && !packFace) continue;
      packs.push({ id: entry.id, label: `替换立绘包 ${entry.id}`, ...(packStanding ? { standing: packStanding } : {}), ...(packFace ? { face: packFace } : {}) });
    }

    const base = standing ?? face;
    if (!base) throw new Error(`build-portraits: pack ${file} produced no crops`);
    bundle[manifest.key] = {
      ...base,
      ...(face ? { face } : {}),
      variantCount: availabilityOf(packs),
      ...(packs.length > 0 ? { packs } : {}),
    };
  }

  await fs.mkdir(path.dirname(bundleFile), { recursive: true });
  await fs.writeFile(bundleFile, JSON.stringify(bundle, null, 2) + "\n", "utf-8");

  // A crop is copied while a dimension is still being DISCOVERED, but the
  // dimension can still be discarded afterwards (e.g. a pack that ships only
  // 裸 art is dropped by buildDimension, leaving its sheet copied but
  // unreferenced). Prune those so the output directory is exactly the set the
  // bundle references — that exactness is what the roster-integrity test
  // asserts, and it is what keeps a discarded art set from lingering on disk.
  const referenced = new Set<string>();
  (function collect(node: unknown): void {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach(collect);
      return;
    }
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (key === "src" && typeof value === "string") {
        referenced.add(value.replace(/^portraits\//, ""));
      } else {
        collect(value);
      }
    }
  })(bundle);

  const pruned: string[] = [];
  for (const file of emitted) {
    if (referenced.has(file)) continue;
    await fs.rm(path.join(outDir, file), { force: true });
    emitted.delete(file);
    pruned.push(file);
  }

  // The manifest makes the output directory auditable: it is exactly the set
  // this generator wrote, so `bundle refs == manifest == disk` is checkable by
  // the roster-integrity test. Written last so a failed run never claims a
  // file it did not emit.
  await fs.writeFile(
    manifestFile,
    JSON.stringify([...emitted].sort(), null, 2) + "\n",
    "utf-8",
  );

  // eslint-disable-next-line no-console
  console.log(
    `build-portraits: copied ${emitted.size} files for ${Object.keys(bundle).length} portrait sources ` +
      `(${BUNDLED_IDS.length} roster + ${userPacks.length} external pack manifest(s)) -> ${outDir}` +
      `\n  换装图: ${outfitTokenCount} 个 (角色,服装词,表示形式) 组合落了图` +
      `（IR 里有 ${[...outfitTokens.values()].reduce((n, t) => n + t.length, 0)} 个候选，其余上游也没图）` +
      (pruned.length ? `\n  pruned ${pruned.length} unreferenced: ${pruned.join(", ")}` : "") +
      (missing.length ? `\n  no立绘 for: ${missing.join(", ")} → silhouette fallback` : ""),
  );
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
