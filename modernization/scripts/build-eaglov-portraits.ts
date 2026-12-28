/**
 * EagloV 立绘离线烘焙器（编排层）。
 *
 * 流程：
 * 1. 只读解析 `resources/EagloV/*.xml`（+ `resources/HIDENORI`）→ `name → sprite`
 *    （`lib/eaglov-sprites.ts`）；
 * 2. 用**运行时同一份**图层规则（`runtime/state/eaglov-layers.ts`）枚举每个角色
 *    可达的全部「体图 / 表情」组合，以及全部特效 sprite；
 * 3. 生成 bake plan，交给 `bake-eaglov-layers.py`（PIL）合成并打包成图集；
 * 4. 写出 `web/app/game/eaglov-portraits.bundle.json`（运行时唯一入口）。
 *
 * 上游目录全程只读；产物只进 `web/public/eaglov/` 与 `web/app/game/`。
 *
 * 运行：`pnpm build-eaglov-portraits`（在 `web/` 下）。
 * 只看规模不烘焙：`EAGLOV_DRY_RUN=1 pnpm build-eaglov-portraits`。
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { spawnSync } from "node:child_process";
import { loadEagloVSprites, type EagloVSprite } from "./lib/eaglov-sprites.js";
import {
  EAGLOV_BELLIES,
  EAGLOV_BUSTS,
  EAGLOV_CLOTHINGS,
  EAGLOV_EXPRESSIONS,
  eaglovBodyIndex,
  eaglovBodySprites,
  eaglovFaceIndex,
  eaglovFaceSprites,
  type EagloVBodyInput,
} from "../runtime/state/eaglov-layers.js";
import {
  EAGLOV_CHARACTER_NAMES,
  EAGLOV_DERIVED_SPRITES,
} from "../runtime/state/eaglov-character-hooks.js";
import { EAGLOV_EFFECT_SPRITE_NAMES } from "../runtime/state/eaglov-effects.js";
import { EAGLOV_DISPATCH } from "../runtime/state/eaglov-dispatch.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");
const outDir = "web/public/eaglov";
const planFile = path.resolve(repoRoot, "modernization/out/eaglov-bake-plan.json");
const manifestFile = path.resolve(repoRoot, "modernization/out/eaglov-bake-manifest.json");
const bundleFile = path.resolve(repoRoot, "web/app/game/eaglov-portraits.bundle.json");
const charaBundleFile = path.resolve(repoRoot, "web/app/game/charas.bundle.json");
const bakerScript = path.resolve(here, "bake-eaglov-layers.py");

/** 单张图集的像素预算（约 4096×2900），超出就换下一张。 */
const ATLAS_AREA_BUDGET = 12_000_000;

async function exists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

/** 与 `build-portraits.ts` 同口径：优先 `ERA_TW_PROJECT_ROOT`，否则用仓库内快照。 */
async function resolveProjectRoot(): Promise<string> {
  const configured = process.env.ERA_TW_PROJECT_ROOT;
  if (configured && (await exists(path.join(configured, "resources")))) return configured;
  const inRepo = path.join(repoRoot, "eratw-sub-modding-main");
  if (await exists(path.join(inRepo, "resources"))) return inRepo;
  throw new Error("找不到上游工程根（设置 ERA_TW_PROJECT_ROOT 或保留 eratw-sub-modding-main）");
}

interface PlanLayer {
  file: string;
  rect: [number, number, number, number];
  dest: [number, number];
}

interface PlanEntry {
  key: string;
  atlas: string;
  canvas: [number, number];
  layers: PlanLayer[];
}

interface CharacterBuild {
  charaNum: number;
  canvas: [number, number];
  faceRect: [number, number, number, number];
  /** 运行时 `RM_RESOURCECHECK` 的等价物。 */
  spriteNames: string[];
  /** 索引名 / sprite 名 → 参与合成的 sprite 名序列（可能含派生名）。 */
  recipes: Map<string, string[]>;
  /** 派生 sprite（上游运行时 `SPRITECREATE`）名 → 底层 sprite 序列。 */
  derived: Map<string, readonly string[]>;
  /** 名字 → plan key（每角色唯一）。 */
  planKeys: Map<string, string>;
}

/**
 * 把一层层名字展开成**底层 sprite**。
 *
 * 派生 sprite（`EAGLOV_DERIVED_SPRITES`）在 XML 里没有条目，必须递归展开；
 * 任何一层找不到底层 sprite 就整条放弃（fail-closed：少一张图，而不是画错）。
 */
function expandLayers(
  names: readonly string[],
  derived: ReadonlyMap<string, readonly string[]>,
  sprites: ReadonlyMap<string, EagloVSprite>,
): PlanLayer[] | null {
  const out: PlanLayer[] = [];
  const visit = (name: string, depth: number): boolean => {
    const sprite = sprites.get(name);
    if (sprite) {
      out.push({ file: sprite.file, rect: sprite.rect, dest: sprite.dest });
      return true;
    }
    const sub = derived.get(name);
    if (!sub || depth > 4) return false;
    for (const child of sub) {
      if (!visit(child, depth + 1)) return false;
    }
    return true;
  };
  for (const name of names) {
    if (!visit(name, 0)) return null;
  }
  return out.length > 0 ? out : null;
}

function main(): Promise<void> {
  return run();
}

async function run(): Promise<void> {
  const projectRoot = await resolveProjectRoot();
  const sprites = await loadEagloVSprites(projectRoot);
  const charaBundle = JSON.parse(await fs.readFile(charaBundleFile, "utf-8")) as Record<string, unknown>;
  const roster = new Set(Object.keys(charaBundle).map((key) => Number(key)).filter(Number.isFinite));

  /** `EAGLOV_ONLY=11,49` → 只烘焙这些角色（调试用；bundle 写到 out/，不覆盖正式包）。 */
  const only = (process.env.EAGLOV_ONLY ?? "")
    .split(",")
    .map((token) => Number(token.trim()))
    .filter((value) => Number.isFinite(value) && value > 0);

  const dispatched = Object.keys(EAGLOV_DISPATCH)
    .map((key) => Number(key))
    .filter((charaNum) => Number.isFinite(charaNum))
    .filter((charaNum) => only.length === 0 || only.includes(charaNum))
    .sort((a, b) => a - b);

  const builds: CharacterBuild[] = [];
  const skipped: string[] = [];

  for (const charaNum of dispatched) {
    if (!roster.has(charaNum)) {
      skipped.push(`${charaNum}: 不在现代版角色表`);
      continue;
    }
    const prefix = `EagloV${charaNum}_`;
    const own = [...sprites.values()].filter((sprite) => sprite.name.startsWith(prefix));
    if (own.length === 0) {
      skipped.push(`${charaNum}: 没有 EagloV sprite`);
      continue;
    }
    // 没有裸躯就没有体图 —— 这类角色不进 EagloV 包。
    if (!sprites.has(`${prefix}裸躯_躯干`) && !sprites.has(`${prefix}裸躯_膨腹_躯干`)) {
      skipped.push(`${charaNum}: 缺裸躯 sprite`);
      continue;
    }

    const globalNames = [...sprites.values()]
      .filter((sprite) => sprite.name.startsWith("EagloV_"))
      .map((sprite) => sprite.name);
    const derived = new Map<string, readonly string[]>();
    for (const entry of EAGLOV_DERIVED_SPRITES[charaNum] ?? []) {
      derived.set(entry.name, entry.layers);
    }
    const available = new Set<string>([
      ...own.map((sprite) => sprite.name),
      ...globalNames,
      ...derived.keys(),
    ]);
    const has = (name: string): boolean => available.has(name);

    const sizeSprite = sprites.get(`${prefix}立绘尺寸`);
    const canvas: [number, number] = sizeSprite
      ? [sizeSprite.rect[2], sizeSprite.rect[3]]
      : [300, 300];
    const faceSprite = sprites.get(`${prefix}颜像范围`);
    const faceRect: [number, number, number, number] = faceSprite
      ? [faceSprite.dest[0], faceSprite.dest[1], faceSprite.rect[2], faceSprite.rect[3]]
      : [-60, 0, 180, 180];

    const recipes = new Map<string, string[]>();
    // 派生 sprite 必须**先**登记：它们的名字与表情索引名同构
    // （`EagloV表情_{表情}_{N}`），而按部件枚举出来的同名 recipe 只会是空序列。
    for (const [name, layers] of derived) recipes.set(name, [...layers]);

    const names = EAGLOV_CHARACTER_NAMES[charaNum] ?? {
      clothes: [],
      underwear: [],
      effects: [],
      bareTorsoEffects: [],
      expressions: [],
    };
    const v2 = EAGLOV_DISPATCH[charaNum]?.version === "EagloV2";
    const underwearSpecials = names.underwear.flatMap((name) => [
      { name, kind: 1 as const },
      { name, kind: 2 as const },
    ]);
    const specialsByClothing: Record<string, { name: string; kind: 0 | 1 | 2 }[]> = {
      服: [{ name: "", kind: 0 }, ...names.clothes.map((name) => ({ name, kind: 0 as const }))],
      内衣: [{ name: "", kind: 0 }, ...underwearSpecials],
      胸罩: [{ name: "", kind: 0 }, ...underwearSpecials],
      胖次: [{ name: "", kind: 0 }, ...underwearSpecials],
      裸: [{ name: "", kind: 0 }],
    };

    for (const belly of EAGLOV_BELLIES) {
      for (const bust of EAGLOV_BUSTS) {
        for (const clothing of EAGLOV_CLOTHINGS) {
          const penisOptions: ("" | "丁日")[] =
            clothing === "裸" || clothing === "胸罩" ? ["", "丁日"] : [""];
          for (const penis of penisOptions) {
            for (const special of specialsByClothing[clothing]!) {
              for (const bareTorsoEffect of ["", ...names.bareTorsoEffects]) {
                const index = eaglovBodyIndex({
                  charaNum,
                  belly,
                  bust,
                  penis,
                  clothing,
                  special: special.name,
                  specialKind: special.kind,
                  bareTorsoEffect,
                });
                if (recipes.has(index)) continue;
                const input: EagloVBodyInput = {
                  charaNum,
                  clothing,
                  belly,
                  bust,
                  penis,
                  special: special.name,
                  specialKind: special.kind,
                  bareTorsoEffect,
                  v2,
                  has,
                };
                const layers = eaglovBodySprites(input);
                if (layers.length > 0) recipes.set(index, layers);
              }
            }
          }
        }
      }
    }

    const expressions = new Set<string>([...EAGLOV_EXPRESSIONS, ...names.expressions]);
    for (const expression of expressions) {
      const index = eaglovFaceIndex({ charaNum, expression });
      if (recipes.has(index)) continue;
      const layers = eaglovFaceSprites({ charaNum, expression, has });
      if (layers.length > 0) recipes.set(index, layers);
    }

    // 特效 / 裸躯特效 / 全部底层 sprite：一律按 sprite 名直接登记（单层）。
    const singleNames = new Set<string>([
      ...EAGLOV_EFFECT_SPRITE_NAMES,
      ...names.effects,
      ...names.bareTorsoEffects,
      ...own.map((sprite) => sprite.name),
      ...globalNames,
    ]);
    for (const name of singleNames) {
      if (!recipes.has(name)) recipes.set(name, [name]);
    }

    builds.push({
      charaNum,
      canvas,
      faceRect,
      spriteNames: [...available].sort(),
      recipes,
      derived,
      planKeys: new Map<string, string>(),
    });
  }

  // ---- 生成 bake plan（同一角色内同一 sprite 序列只烘焙一次） ----
  const entries: PlanEntry[] = [];
  const atlasNames: string[] = [];
  /** 全局 sprite（`EagloV_*`）跨角色共享：按画布尺寸分图集，只烘焙一次。 */
  const sharedSignatureToKey = new Map<string, string>();
  const sharedAtlases = new Map<string, { name: string; area: number; index: number }>();

  for (const build of builds) {
    const signatureToKey = new Map<string, string>();
    const [canvasW, canvasH] = build.canvas;
    const entryArea = canvasW * canvasH;
    const canvasKey = `${canvasW}x${canvasH}`;
    let atlasIndex = 0;
    let atlasArea = 0;
    let atlasName = `${build.charaNum}-eaglov-0`;

    for (const [name, layerNames] of build.recipes) {
      const layers = expandLayers(layerNames, build.derived, sprites);
      if (!layers) continue;
      const signature = `${canvasKey}|${layers
        .map((layer) => `${layer.file}:${layer.rect.join(",")}:${layer.dest.join(",")}`)
        .join(">")}`;

      if (name.startsWith("EagloV_")) {
        const existing = sharedSignatureToKey.get(signature);
        if (existing) {
          build.planKeys.set(name, existing);
          continue;
        }
        let slot = sharedAtlases.get(canvasKey);
        if (!slot || (slot.area > 0 && slot.area + entryArea > ATLAS_AREA_BUDGET)) {
          const index = slot ? slot.index + 1 : 0;
          slot = { name: `shared-${canvasKey}-${index}`, area: 0, index };
          sharedAtlases.set(canvasKey, slot);
        }
        const key = `shared|${canvasKey}|${name}`;
        sharedSignatureToKey.set(signature, key);
        build.planKeys.set(name, key);
        slot.area += entryArea;
        if (!atlasNames.includes(slot.name)) atlasNames.push(slot.name);
        entries.push({ key, atlas: slot.name, canvas: build.canvas, layers });
        continue;
      }

      const bakedKey = signatureToKey.get(signature);
      if (bakedKey) {
        build.planKeys.set(name, bakedKey);
        continue;
      }
      if (atlasArea > 0 && atlasArea + entryArea > ATLAS_AREA_BUDGET) {
        atlasIndex += 1;
        atlasArea = 0;
        atlasName = `${build.charaNum}-eaglov-${atlasIndex}`;
      }
      // plan key 必须带角色号：名字在角色间可能重复，而烘焙器要求 key 全局唯一。
      const key = `${build.charaNum}|${name}`;
      signatureToKey.set(signature, key);
      build.planKeys.set(name, key);
      atlasArea += entryArea;
      if (!atlasNames.includes(atlasName)) atlasNames.push(atlasName);
      entries.push({ key, atlas: atlasName, canvas: build.canvas, layers });
    }
  }

  await fs.mkdir(path.dirname(planFile), { recursive: true });
  await fs.writeFile(
    planFile,
    JSON.stringify(
      {
        sourceRoot: projectRoot,
        outRoot: repoRoot,
        outDir,
        atlasWidth: 4096,
        entries,
      },
      null,
      1,
    ),
    "utf-8",
  );

  const totalArea = entries.reduce((sum, entry) => sum + entry.canvas[0] * entry.canvas[1], 0);
  console.log(
    `bake plan: ${entries.length} entries / ${builds.length} characters / ` +
      `${atlasNames.length} atlases / ${(totalArea / 1_000_000).toFixed(1)} Mpx`,
  );
  for (const build of builds) {
    const count = [...build.planKeys.keys()].length;
    console.log(`  ${build.charaNum}: ${count} images @ ${build.canvas.join("x")}`);
  }
  if (skipped.length) console.log(`skipped: ${skipped.join(" | ")}`);

  if (process.env.EAGLOV_DRY_RUN === "1") {
    console.log("dry run：不烘焙");
    return;
  }

  // 全量烘焙前清掉旧图集：分片数量随枚举变化，残留的旧文件会变成死资源。
  if (only.length === 0) {
    const outRoot = path.resolve(repoRoot, outDir);
    try {
      for (const file of await fs.readdir(outRoot)) {
        if (file.toLowerCase().endsWith(".webp")) await fs.unlink(path.join(outRoot, file));
      }
    } catch {
      // 目录不存在 = 首次烘焙。
    }
  }

  const bake = spawnSync("python", [bakerScript, planFile, manifestFile], {
    stdio: "inherit",
    cwd: repoRoot,
  });
  if (bake.status !== 0) {
    throw new Error(`bake-eaglov-layers.py 失败（exit ${bake.status}）`);
  }

  const manifest = JSON.parse(await fs.readFile(manifestFile, "utf-8")) as {
    entries: Record<string, { file: string; rect: [number, number, number, number] }>;
  };

  const bundle: Record<string, unknown> = {};
  for (const build of builds) {
    const images: Record<string, { src: string; rect: [number, number, number, number] }> = {};
    for (const [name] of build.recipes) {
      const planKey = build.planKeys.get(name);
      if (!planKey) continue;
      const image = manifest.entries[planKey];
      if (image) images[name] = { src: image.file, rect: image.rect };
    }
    bundle[String(build.charaNum)] = {
      canvas: build.canvas,
      faceRect: build.faceRect,
      sprites: build.spriteNames,
      images,
    };
  }

  const target =
    only.length > 0
      ? path.resolve(repoRoot, "modernization/out/eaglov-bundle.partial.json")
      : bundleFile;
  await fs.writeFile(target, `${JSON.stringify(bundle, null, 1)}\n`, "utf-8");
  console.log(`bundle: ${Object.keys(bundle).length} characters -> ${target}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
