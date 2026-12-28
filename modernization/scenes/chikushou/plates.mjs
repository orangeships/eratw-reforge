import {plate,inks} from "../studio.mjs";
import {artisan} from "./workshop.mjs";
import {canalHouse} from "./canal-house.mjs";
import {ranch} from "./ranch.mjs";
import {dock} from "./dock.mjs";
import {waterfront} from "./waterfront.mjs";

const river=inks({night:"202f45",slate:"455e70",steel:"779fb3",ice:"cbe5dc",jade:"479690",mint:"a7e7ce",
  wood:"a76b4c",oak:"efb263",light:"ffe0a4",bark:"71483c",wine:"8b3938",red:"d06349"});
const groups=[
  [[640,641,642],waterfront,river],
  [[643,644,645],artisan,river],
  [[646,647,648],canalHouse,inks({jade:"478d81",wood:"a57e59",oak:"e1bd80",mint:"b6e1c6"})],
  [[650,651,652],ranch,inks({slate:"45536a",steel:"7894a7",wood:"ad7653",oak:"e6b172",wine:"9d5152",jade:"487469"})],
  [[653,654,655],dock,inks({steel:"819eac",jade:"447c77",slate:"47576b",wood:"aa7046",oak:"e9b677",wine:"865444"})]
];
export const plates=groups.flatMap(([rooms,draw,palette])=>rooms.map(n=>
  plate("meikai-"+n+"-room",(_,k)=>draw(n,k),palette,n===640||n===641)));
