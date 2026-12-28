// The long road, the court, the blossom estate and the house on the other shore.
// One camera per ROOMSETTING_06 room, 6 x 10 pixel cells on true black.
import { plate } from "../studio.mjs";
import { river } from "./river.mjs";
import { garden } from "./garden.mjs";
import { cabin, court } from "./court.mjs";
import { pavilion } from "./pavilion.mjs";
import { borders } from "./borders.mjs";

const open=new Set([601,602,603,604,605,620,621,629,632]);
const riverInk={
  night:"283552", slate:"495e80", steel:"839eb8", ice:"c4dcea", cyan:"80dcdf",
  shade:"43303c", bark:"725042", wood:"ac7d53", oak:"e2ad6e", light:"ffeab4",
  red:"d45553", wine:"893c4c", plum:"925986", pearl:"ffd9d1", rose:"eb96ad",
  pine:"245459", jade:"549981", leaf:"94ba81", mint:"b7efd3", violet:"9384c1",
};
function palette(inks){
  return Object.fromEntries(Object.entries({...riverInk,...inks}).map(([key,hex])=>
    [key,hex.match(/../g).map(v=>parseInt(v,16))]));
}
const paints=[
  palette({}),
  palette({night:"242f43",slate:"455773",steel:"7498a4",ice:"c3d3d1",wood:"a5805d",jade:"4b9481",oak:"d4ae69",mint:"bee0bd"}),
  palette({night:"2b3551",slate:"536789",steel:"91a5c3",ice:"cee4f1",wood:"ae7c6d",oak:"daa277",bark:"74555a",plum:"a16a86",rose:"f3a8bc",pearl:"ffe2dc"}),
  palette({night:"322e54",slate:"594e7b",steel:"918ab7",ice:"dad9ef",wood:"a87b63",bark:"755264",oak:"e6b87c",pine:"234957",jade:"488881",plum:"985e8b",violet:"b398d8"}),
];
const ids=[
  601,602,603,604,605,606,607,608,609,
  610,612,613,614,615,616,617,618,
  620,621,622,623,624,625,626,627,628,629,
  630,631,632,633,634,635,636,637,638,639
];
export const plates=ids.map(n=>{
  const id=n===601?"meikai":"meikai-"+n+"-room";
  const draw=n<606?river:n<610?cabin:n<620?court:open.has(n)?garden:n<630?pavilion:borders;
  return plate(id,(_,k)=>draw(n,k),paints[Math.floor((n-600)/10)],open.has(n));
});
