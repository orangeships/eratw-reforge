import { stoneReleaseHeightQ, STONE_WORLD_WIDTH_Q } from "../../../modernization/runtime/state/stone-contest-physics.js";

/** One uniform scale for polygons, centres, the platform and pointer input. */
export function stoneContestViewport(width: number, height: number, pileHeightQ = 0) {
  // Reserve the HUD plus room for the largest rotated candidate above
  // the current release line. Pointer input uses this exact scale too.
  const releaseQ = stoneReleaseHeightQ(pileHeightQ);
  const top = Math.min(height * .27, width <= 760 ? 64 : 88);
  const floorY = height * .76;
  const scale = Math.max(.0001, Math.min(width / STONE_WORLD_WIDTH_Q, (floorY - top) / (releaseQ + 1_850)));
  const worldWidth = STONE_WORLD_WIDTH_Q * scale;
  const left = (width - worldWidth) / 2;
  return { releaseQ, scale, left, worldWidth, floorY, x: (xQ: number) => left + xQ * scale };
}
