import { paint } from "./plates.mjs";
import { drawTreeHouse } from "./tree-house.mjs";
import { drawShipDeck } from "./ship-deck.mjs";
import { drawStoreRoom } from "./store-rooms.mjs";
import { drawQuiet } from "./quiet.mjs";
import { veranda } from "./veranda.mjs";

export const shrineRooms = [
  [drawQuiet, "forest", "reimu-room"],
  [veranda, "roka"],
  [drawStoreRoom, "closet", "onsen-dressing", "small-warehouse", "warehouse",
    "kaiko-hut", "large-warehouse", "dressing"],
  [drawTreeHouse, "fairy-hallway", "fairy-kitchen", "fairy-bath", "fairy-basement"],
  [drawShipDeck, "ruins-hallway2", "ruins-archive2", "ruins-toilet", "ruins-dining", "ruins-bath"],
].flatMap(([draw,...ids]) => ids.map(id => ["shrine-"+id, id, key => {
  const art = paint(key, undefined, draw);
  if(key==="forest") art.weatherWindows=[[0,0,199,71]];
  return art;
}]));
