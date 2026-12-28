import { vault } from "./vault.mjs";
import { paint } from "../shrine/plates.mjs";
import { highlands } from "./highlands.mjs";
import { chambers, views } from "./chambers.mjs";

// P801–874, grouped by shelter in ROOMSETTING_8. The two cave interiors
// face away from the mouth. The station, cascade, office and terrace have
// a marked view past the eaves; their posts and furniture mask it in paint.
const open = [801,802,804,805,811,814,815,830,831,832,833,854,867];
const landscape = [...open,803,806,813,855,856,874];
const pigments = {
  night:"24354b", slate:"4d6d87", steel:"88b4c9", ice:"caedf4", cyan:"80d6e6",
  shade:"423336", bark:"7a5140", wood:"b27e50", oak:"e1b77b", light:"fff1bb",
  red:"b86347", wine:"663743", plum:"8d5574", pearl:"ffe1cf", rose:"ed9fa5",
  pine:"143e40", jade:"378177", leaf:"91b567", mint:"b0eaca", violet:"a491d4",
};
function palette(id) {
  const overrides = id>=830 && id<=842
    ? {night:"302f53",slate:"635f92",steel:"a49dd4",wood:"b07868",oak:"e7c092",jade:"548c99"}
    : id>=854 ? {bark:"704951",wood:"a16048",shade:"3b313e",jade:"397890",pine:"203c51"}
    : {};
  return Object.fromEntries(Object.entries({...pigments,...overrides}).map(([key,hex]) =>
    [key,hex.match(/../g).map(pair=>parseInt(pair,16))]));
}
export const sanchouPlates = [...landscape, 842, ...Object.keys(views).map(Number)].map(id => [
  id===801 ? "sanchou" : "sanchou-"+id+"-room",
  String(id),
  key => {
    const room = Number(key);
    const art = paint(room,undefined,room===842?vault:landscape.includes(room)?highlands:chambers,palette(room));
    if(open.includes(room)) art.weatherWindows=[[0,0,199,71]];
    return art;
  },
]);
