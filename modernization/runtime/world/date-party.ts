import type { GameState } from "../state/game-state.js";
import { BASE_ID, CFLAG_ID } from "../state/settlement.js";
import { locationToRoomId } from "./room-id-location.js";
import { villageZoneOf } from "./odekake-village.js";

/**
 * `DATE_PARTY(location)` from COMF610. The upstream predicate evaluates the
 * ODEKAKE zone id, not merely the map id. Modern play keeps detailed room
 * strings, so built maps are folded back into the same four eligible zones.
 */
export function datePartyAt(location: string, state?: GameState): boolean {
  if (villageZoneOf(location) === "商家町") return true;

  // P218 小料理屋 and P933 酒場 are upstream's two otherwise-dead IN_HOME arms.
  if (location === "人間之里:小料理屋" || location === "人間の里:小料理屋") return true;

  // MAP_SEARCH_REPLACEMENT_4 CASEELSE → 竹林入口 (built live rooms).
  if (["迷途竹林", "迷途竹林:夜雀的小攤", "迷途竹林:祠"].includes(location)) {
    // COMF610:193. If Mystia is still at work, the stall is closed.
    const vendor = state?.charas[28]?.state;
    return !(vendor && (vendor.BASE[BASE_ID.工作量] ?? 0) > 3000 && vendor.CFLAG[CFLAG_ID.行动] === 5);
  }

  const roomId = locationToRoomId(location);
  // P601 中有之道; P931..P939 → 旧地獄街道.
  return roomId === 601 || (roomId !== null && roomId >= 931 && roomId <= 939);
}
