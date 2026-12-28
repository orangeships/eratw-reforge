import {plate,inks} from "../studio.mjs";
import {inner} from "./inner.mjs";
import {chambers} from "./observatory.mjs";
import {manor} from "./manor.mjs";
import {gardens} from "./garden.mjs";
import {dreamHouse} from "./dream.mjs";
const mist=inks({night:"232441",slate:"53557e",steel:"9399cd",ice:"dfedff",cyan:"81c9e4",mint:"aaebe6",
  wood:"a98060",oak:"e1b477",light:"ffe4a7",plum:"88679a",violet:"7164af",rose:"d792b9",wine:"894a70"});
const amber=inks({night:"23283f",slate:"455574",steel:"859ec4",jade:"529985",oak:"f0ba72",wood:"b1835a",light:"ffdd9f",rose:"e49cb3",plum:"915475",wine:"814344"});
const parts=[
  [[1060,1061,1062,1063],manor,amber],
  [[1064,1065,1066,1067],inner,amber],
  [[1068,1070],gardens,amber],
  [[1071,1072],chambers,amber],
  [[1050,1051,1052,1053,1054,1055],dreamHouse,mist]
];
export const plates=parts.flatMap(([rooms,draw,palette])=>rooms.map(n=>
  plate("moon-"+n+"-room",(_,k)=>draw(n,k),palette,n===1068||n===1070)));
