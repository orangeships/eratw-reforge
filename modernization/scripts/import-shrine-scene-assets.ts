/**
 * Import the supplied Hakurei Shrine scene art into the authored scene tree.
 *
 * The incoming filenames use the upstream place number (P01, P02, ...),
 * while the modern scene tree uses stable ASCII-safe scene ids. Keep this
 * mapping explicit so a similarly named room can never receive the wrong
 * backdrop by accident.
 */

import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

interface ShrineAssetMapping {
  source: string;
  sceneId: string;
  ascii?: string;
}

const ASSETS: ShrineAssetMapping[] = [
  { source: "P01_鳥居.webp", sceneId: "shrine-torii", ascii: "P01_鳥居_w400_cut235.txt" },
  { source: "P02_境内.webp", sceneId: "shrine-keidai", ascii: "P02_境内_w400_cut255.txt" },
  { source: "P03_賽銭箱.webp", sceneId: "shrine-saisenbako", ascii: "P03_賽銭箱_w400_cut255.txt" },
  { source: "P04_本堂.webp", sceneId: "shrine-hondou", ascii: "P04_本堂_w400_cut196.txt" },
  { source: "P05_手水舎.webp", sceneId: "shrine-temizuya", ascii: "P05_手水舎_w400_cut239.txt" },
  { source: "P06_庫房.webp", sceneId: "shrine-storehouse", ascii: "P06_庫房_w400_cut239.txt" },
  { source: "P07_土間.webp", sceneId: "shrine-doma", ascii: "P07_土間_w400_cut239.txt" },
  { source: "P08_廚房.webp", sceneId: "shrine-kitchen", ascii: "P08_廚房_w400_cut248.txt" },
  { source: "P09_居間.webp", sceneId: "shrine-ima", ascii: "P09_居間_w400_cut248.txt" },
  { source: "P10_走廊.webp", sceneId: "shrine-roka", ascii: "P10_走廊_w400_cut236.txt" },
  { source: "P11_庭.webp", sceneId: "shrine-niwa", ascii: "P11_庭_w400_cut236.txt" },
  { source: "P13_風呂.webp", sceneId: "shrine-bath", ascii: "P13_風呂_w400_cut239.txt" },
  { source: "P14_廁所.webp", sceneId: "shrine-toilet", ascii: "P14_廁所_w400_cut255.txt" },
  { source: "P15_霊夢私室.webp", sceneId: "shrine-reimu-room", ascii: "P15_霊夢私室_w400_cut243.txt" },
  { source: "P16_破舊小屋.webp", sceneId: "shrine-ruined-hut", ascii: "P16_破舊小屋_w400_cut248.txt" },
  { source: "P17_小的倉庫.webp", sceneId: "shrine-small-warehouse", ascii: "P17_小的倉庫_w400_cut248.txt" },
  { source: "P19_大的倉庫.webp", sceneId: "shrine-large-warehouse", ascii: "P19_大的倉庫_w400_cut248.txt" },
  { source: "P21_守矢神社分社.webp", sceneId: "shrine-moriya-branch", ascii: "P21_守矢神社分社_w400_cut255.txt" },
  { source: "P22_参道.webp", sceneId: "shrine-sando", ascii: "P22_参道_w400_cut226.txt" },
  { source: "P23_温泉・脱衣所.webp", sceneId: "shrine-onsen-dressing", ascii: "P23_温泉・脱衣所_w400_cut168.txt" },
  { source: "P24_温泉.webp", sceneId: "shrine-onsen", ascii: "P24_温泉_w400_cut185.txt" },
  { source: "P25_鎮守之森.webp", sceneId: "shrine-forest" },
  { source: "P27_三妖精之家・大廳.webp", sceneId: "shrine-fairy-hall" },
  { source: "P29_三妖精之家・廚房.webp", sceneId: "shrine-fairy-kitchen" },
  { source: "P30_三妖精之家・風呂.webp", sceneId: "shrine-fairy-bath" },
  { source: "P31_三妖精之家・二階廊下.webp", sceneId: "shrine-fairy-hallway" },
  { source: "P32_桑尼私室.webp", sceneId: "shrine-sunny-room" },
  { source: "P33_露娜私室.webp", sceneId: "shrine-luna-room" },
  { source: "P34_斯塔私室.webp", sceneId: "shrine-star-room" },
  { source: "P35_三妖精之家・地下室.webp", sceneId: "shrine-fairy-basement" },
  { source: "P36_夢幻遺跡前.webp", sceneId: "shrine-ruins-front" },
  { source: "P37_夢幻遺跡・一階通路.webp", sceneId: "shrine-ruins-corridor" },
  { source: "P38_夢幻遺跡・洗面所.webp", sceneId: "shrine-ruins-washroom" },
  { source: "P39_夢幻遺跡・浴室.webp", sceneId: "shrine-ruins-bath" },
  { source: "P40_夢幻遺跡・廁所.webp", sceneId: "shrine-ruins-toilet" },
  { source: "P41_夢幻遺跡・食堂兼談話室.webp", sceneId: "shrine-ruins-dining" },
  { source: "P42_夢幻遺跡・調理室.webp", sceneId: "shrine-ruins-kitchen" },
  { source: "P43_夢美私室.webp", sceneId: "shrine-yumemi-room" },
  { source: "P44_千百合私室.webp", sceneId: "shrine-chiyuri-room" },
  { source: "P46_夢幻遺跡・二階通路.webp", sceneId: "shrine-ruins-hallway2" },
  { source: "P47_夢幻遺跡・艦橋.webp", sceneId: "shrine-ruins-bridge" },
  { source: "P48_夢幻遺跡・第一資料室.webp", sceneId: "shrine-ruins-archive1" },
  { source: "P49_夢幻遺跡・研究室.webp", sceneId: "shrine-ruins-lab" },
  { source: "P51_夢幻遺跡・倉庫.webp", sceneId: "shrine-ruins-warehouse" },
  { source: "P52_別屋.webp", sceneId: "shrine-annex" },
  { source: "P53_倉庫.webp", sceneId: "shrine-warehouse" },
  { source: "P55_和室.webp", sceneId: "shrine-washitsu" },
  { source: "P56_阿吽の棲家.webp", sceneId: "shrine-aunn-home" },
  { source: "P69_先代巫女的小屋.webp", sceneId: "shrine-predecessor-hut" },
];

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");
const incomingRoot = path.join(repoRoot, "modernization/incoming-bgi/by-shrine-1080p");
const scenesRoot = path.join(repoRoot, "modernization/scenes");
const publicScenesRoot = path.join(repoRoot, "web/public/scenes");

function withBackgroundImage(jsonText: string, imagePath: string): string {
  const property = `"backgroundImage": "${imagePath}"`;
  const existing = /"backgroundImage"\s*:\s*"[^"]*"/u;
  if (existing.test(jsonText)) return jsonText.replace(existing, property);

  const newline = jsonText.includes("\r\n") ? "\r\n" : "\n";
  const trailing = jsonText.slice(jsonText.trimEnd().length);
  const trimmed = jsonText.trimEnd();
  const closing = trimmed.lastIndexOf("}");
  if (closing < 0) throw new Error("scene.json has no closing object brace");
  const beforeClosing = trimmed.slice(0, closing);
  if (trimmed.includes("\n")) {
    const content = beforeClosing.replace(/\s+$/u, "");
    const indent = content.match(/\r?\n([ \t]+)"[^\n"]+"\s*:/u)?.[1] ?? "  ";
    return `${content},${newline}${indent}${property}${newline}}${trailing}`;
  }
  return `${beforeClosing},${property}}${trailing}`;
}

async function main(): Promise<void> {
  const incomingEntries = await fs.readdir(incomingRoot);
  const incomingImages = incomingEntries.filter((name) => name.endsWith(".webp")).sort();
  const mappedImages = ASSETS.map((asset) => asset.source).sort();
  if (new Set(mappedImages).size !== mappedImages.length) {
    throw new Error("duplicate source image in shrine asset mapping");
  }
  const missingImages = mappedImages.filter((name) => !incomingImages.includes(name));
  const unmappedImages = incomingImages.filter((name) => !mappedImages.includes(name));
  if (missingImages.length > 0 || unmappedImages.length > 0) {
    throw new Error(
      `shrine asset mapping mismatch: missing=${missingImages.join(",") || "none"}; ` +
      `unmapped=${unmappedImages.join(",") || "none"}`,
    );
  }

  await fs.mkdir(publicScenesRoot, { recursive: true });
  for (const asset of ASSETS) {
    const sourceImage = path.join(incomingRoot, asset.source);
    const publicImageName = `${asset.sceneId}.webp`;
    await fs.copyFile(sourceImage, path.join(publicScenesRoot, publicImageName));

    const sceneDir = path.join(scenesRoot, asset.sceneId);
    const sceneJsonPath = path.join(sceneDir, "scene.json");
    const sceneJson = await fs.readFile(sceneJsonPath, "utf8");
    const nextSceneJson = withBackgroundImage(sceneJson, `scenes/${publicImageName}`);
    if (nextSceneJson !== sceneJson) await fs.writeFile(sceneJsonPath, nextSceneJson, "utf8");

    if (asset.ascii) {
      const sourceAscii = await fs.readFile(path.join(incomingRoot, asset.ascii), "utf8");
      // Trailing padding is invisible in a <pre> but makes every imported
      // asset fail `git diff --check`; internal spaces and the fixed maximum
      // width are preserved.
      const normalizedAscii = sourceAscii
        .replace(/\r\n/g, "\n")
        .split("\n")
        .map((line) => line.trimEnd())
        .join("\n");
      await fs.writeFile(path.join(sceneDir, "background.txt"), normalizedAscii, "utf8");
    }
  }

  console.log(`import-shrine-scene-assets: ${ASSETS.length} images, ${ASSETS.filter((asset) => asset.ascii).length} ASCII backdrops`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
