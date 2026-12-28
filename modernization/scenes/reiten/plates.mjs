import {plate} from "../studio.mjs";
import {temple} from './temple.mjs';
import {quarters} from './quarters.mjs';
import {mausoleum} from './mausoleum.mjs';
import {grounds} from "./grounds.mjs";

const ink={
  night:"23354a",slate:"476078",steel:"87a4b4",ice:"c3e3e6",cyan:"72d5e2",
  shade:"3e2c26",bark:"684837",wood:"a6754d",oak:"e0ac68",light:"fff0bd",
  red:"be6355",wine:"894444",plum:"a7799f",pearl:"ffdfdf",rose:"e39ba9",
  pine:"1e4b4c",jade:"428573",leaf:"adc582",mint:"b8efe0",violet:"a3a0d9",
};
const convert=obj=>Object.fromEntries(Object.entries(obj).map(([a,b])=>[a,b.match(/../g).map(x=>parseInt(x,16))]));
const lotus=convert(ink),taoInk=convert({...ink,shade:"2e2e40",bark:"514250",wood:"987563",oak:"dcaf6a",steel:"8facc3",slate:"47657e",jade:"4c978f",light:"efdfb1"});
const open=["reiten","seita","okuin","bochi","jizou","reitoudai","reitohiroba","kaisui"];
const tao=new Set(["reitoudai","reitohiroba","kaisui","shuurou","jasen","chouyaku","futsu","doujou","kyakuman","mikono","rouka","tato","yudou","zou"]);
export const plates=[
 [grounds,open],
 [mausoleum,["tato","doujou","futsu","mikono","kyakuman","rouka","chouyaku","yudou","zou","shuurou","jasen"]],
 [quarters,["betsu","joen","hakuren","ichirin","musashi","naizin","nohemi","sei","tanuki","youko"]],
 [temple,["hondou","koudou","keizou","doma","living","sourou","sourou2","daiba","furo","koubou","hantsuurou"]],
].flatMap(([draw,keys])=>keys.map(short=>{
  const id=short==="reiten"?short:"reiten-"+short;
  return plate(id,(_,k)=>draw(short,k),tao.has(short)?taoInk:lotus,open.includes(short));
}));
