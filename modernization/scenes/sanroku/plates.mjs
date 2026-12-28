import { paint } from "../shrine/plates.mjs";
import { drawTrail, drawShelter } from "./trails.mjs";
import { drawHouse, houses } from "./houses.mjs";

// Moonlit indigo, moss and the pale straw of the rice terraces.
const ink = {
  night:"263650", slate:"536882", steel:"91a9c0", ice:"c8e3ed", cyan:"79ccd2",
  shade:"46373a", bark:"795644", wood:"b6875d", oak:"e1b97b", light:"ffebba",
  red:"bb664b", wine:"834842", plum:"946582", pearl:"f7ddce", rose:"dc9185",
  pine:"1d464a", jade:"428876", leaf:"94b760", mint:"b2e3b7", violet:"8981b4",
};
const palette = Object.fromEntries(Object.entries(ink).map(([key, hex]) =>
  [key, hex.match(/../g).map(pair => parseInt(pair, 16))]));

// P736 has no explicit room flag. The entrance therefore remains outdoors.
// The second group all have a roof, including the tunnels under Asama.
const trails = [701,702,703,705,707,708,710,715,730,731,732,735,736,738,739,741,743,745,747,749];
const shelters = [711,712,751,752,755,756,757,758,759];
export const sanrokuPlates = [
  [trails, drawTrail], [shelters, drawShelter], [houses, drawHouse],
].flatMap(([ids, draw]) => ids.map(id => [
  id === 701 ? "sanroku" : "sanroku-" + id + "-room",
  id,
  key => {
    const art = paint(key, undefined, draw, palette);
    if (draw === drawTrail) art.weatherWindows = [[0, 0, 199, 71]];
    return art;
  },
]));
