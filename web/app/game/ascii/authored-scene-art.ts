import type { NativeSceneMotion } from "./native-scene-motion.js";
import moonlitTitle from "../../../../modernization/scenes/title-moonlit-approach/background.svg?url";
import animatedMoonlitTitle from "../../../../modernization/scenes/title-moonlit-approach/background.motion.svg?url";
import moonlitTitleMotion from "../../../../modernization/scenes/title-moonlit-approach/background.motion.json";

import shrineAliases from "../../../../modernization/scenes/shrine/art-aliases.json";
import villageAliases from "../../../../modernization/scenes/village/art-aliases.json";
import banquetManifest from "../../../../modernization/scenes/banquet/manifest.json";
import type { BanquetView } from "../../../../modernization/runtime/world/banquet-view.js";

const aliases: Readonly<Record<string, string>> = { ...shrineAliases, ...villageAliases };
export function artworkId(sceneId: string): string {
  return Object.hasOwn(aliases, sceneId) ? aliases[sceneId] : sceneId;
}

// Limit eager discovery to compiled plates. Source sketches never enter the player.
const root = "../../../../modernization/scenes/";
const banquetPlates = import.meta.glob<string>("../../../../modernization/scenes/banquet/*.png",
  { eager: true, query: "?url", import: "default" });

/** Different gatherings can share a room. Invitations never dress the scene. */
export function banquetArtwork(location: string, event?: Pick<BanquetView, "onsite" | "venue" | "templateId">) {
  if (!event?.onsite || event.venue !== location) return;
  const entry = banquetManifest.find(row => row.templateId === event.templateId && row.venue === location);
  return entry && banquetPlates[root + "banquet/" + entry.plate + ".png"];
}

const plates = import.meta.glob<string>("../../../../modernization/scenes/{shrine,shrine-*,village,village-*,koumakan,koumakan-*,forest,forest-*,sanroku,sanroku-*,sanchou,sanchou-*,chitei,chitei-*,tikurin,tikurin-*,reiten,reiten-*,meikai,meikai-*,moon,moon-*,home,lake,bamboo}/background{,.motion}.svg",
  { eager: true, query: "?url", import: "default" });
const animations = import.meta.glob<NativeSceneMotion>("../../../../modernization/scenes/{shrine,shrine-*,village,village-*,koumakan,koumakan-*,forest,forest-*,sanroku,sanroku-*,sanchou,sanchou-*,chitei,chitei-*,tikurin,tikurin-*,reiten,reiten-*,meikai,meikai-*,moon,moon-*,home,lake,bamboo}/background.motion.json",
  { eager: true, import: "default" });

/** Vite packages the exact colored glyph art for both Browser and Tauri.
 * These SVGs contain ASCII text, never a raster-to-ASCII reconstruction.
 */
export function authoredSceneArtwork(sceneId: string, animated = false): string | undefined {
  switch (sceneId) {
    case "title-moonlit-approach": return animated ? animatedMoonlitTitle : moonlitTitle;
    default: {
      const prefix = root + artworkId(sceneId) + "/background";
      return (animated && plates[prefix + ".motion.svg"]) || plates[prefix + ".svg"];
    }
  }
}

export function authoredSceneMotion(sceneId: string): NativeSceneMotion | undefined {
  switch (sceneId) {
    case "title-moonlit-approach": return moonlitTitleMotion as unknown as NativeSceneMotion;
    default: return animations[root + artworkId(sceneId) + "/background.motion.json"];
  }
}
