import { paint } from "../shrine/plates.mjs";
import { interiors, drawInterior } from "./interiors.mjs";
import { grounds, drawGround } from "./grounds.mjs";
import { water, drawWater } from "./water.mjs";
import { ruins, drawRuin } from "./ruins.mjs";

const ink = {
  night:"2c314a", slate:"545e80", steel:"93a6c8", ice:"ccedff", cyan:"6acfe4",
  shade:"47313e", bark:"805357", wood:"b47a59", oak:"e3b677", light:"fff0af",
  red:"be4759", wine:"792d47", plum:"986490", pearl:"f4dcdc", rose:"e89194",
  pine:"204656", jade:"438581", leaf:"89b679", mint:"b4e5cb", violet:"9184cd",
};
const palette = Object.fromEntries(Object.entries(ink).map(([key, hex]) =>
  [key, hex.match(/../g).map(pair => parseInt(pair, 16))]));
const exposed = new Set(["gate", "garden", "backyard", "lakeside", "lake"]);

export const koumakanPlates = [
  [interiors, drawInterior],
  [grounds, drawGround], [water, drawWater], [ruins, drawRuin],
].flatMap(([ids, draw]) => ids.map(id => [
  id === "gate" ? "koumakan" : "koumakan-" + id,
  id,
  key => {
    const art = paint(key, undefined, draw, palette);
    if (exposed.has(key)) art.weatherWindows = [[0, 0, 199, 71]];
    return art;
  },
]));
