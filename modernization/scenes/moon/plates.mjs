// Lunar capital and Watatsuki estate. 200 x 72, six by ten pixels per cell.
// Visual interpretations of ROOMSETTING_10. All atmosphere is drawn in glyphs.
import { plate } from "../studio.mjs";
import { exterior } from "./exteriors.mjs";

import {town} from "./town.mjs";
import {halls} from "./halls.mjs";
import {commons} from "./commons.mjs";
import {service} from "./service.mjs";
import {chambers} from "./chambers.mjs";
import {palette} from "./palette.mjs";
const outdoors=[1,2,3,4,14,15,16,35];
const groups=[
  [town,[5,6,7,8,9,10,11,12,13]],
  [halls,[21,22,23,40,44]],
  [commons,[24,25,26,27,28]],
  [service,[29,30,31]],
  [chambers,[32,33,41,42,43]],
  [exterior,[...outdoors,20,36]],
];
export const plates=groups.flatMap(([draw,ids])=>ids.map(n=>{
  const id=n===1?"moon":"moon-"+(1000+n)+"-room";
  return plate(id,(_,k)=>draw(n,k),palette,outdoors.includes(n));
}));

