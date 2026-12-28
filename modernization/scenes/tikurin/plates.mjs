// ROOMSETTING_4. The original gate comes from its hand-authored HTML.
import { paint } from "../shrine/plates.mjs";
import { grove } from "./grove.mjs";
import { interior } from "./interior.mjs";
import { mansion } from "./mansion.mjs";

const ink = {
  night:"243653", slate:"435c79", steel:"81a9c1", ice:"d7f4fa", cyan:"74d9e2",
  shade:"443037", bark:"765341", wood:"ae805d", oak:"e3ab69", light:"ffedb5",
  red:"ca6556", wine:"8e444e", plum:"97648c", pearl:"f4dcd7", rose:"e491af",
  pine:"204b50", jade:"39867a", leaf:"93bc71", mint:"adedd1", violet:"998bd0",
};
const palette = Object.fromEntries(Object.entries(ink).map(([k,v]) =>
  [k,v.match(/../g).map(x=>parseInt(x,16))]));
const open = ["","slant-bamboo","lost-path","well","nameless-hill","sunflower-field",
  "hotspring","shrine-small","eientei-garden","eientei-backyard","genmukan-garden"];
const shelters = ["rabbit-den","yakitori-stall"];
const western = ["bathroom","dining-room","elly-room","empty-genmukan","gengetsu-room","genkan",
  "genmukan-corridor","genmukan-garden","genmukan-hall","kurumi-room","living-genmukan",
  "mugetsu-room","store-genmukan","terrace-genmukan","veranda","wc-genmukan","yuuka-room"];
const rooms = ["empty-hut","ruined-house","mokou-house","kagerou-house","mystia-house",
  "medicine-house","larva-house","clinic","corridor","mid-corridor","waiting","guest-wc",
  "pharmacy","passage","eirin-room","tewi-room","kaguya-room","udonge-room","empty-eientei",
  ...["2f","2f-empty","2f-store","basement","bath","dressing","hall","kitchen","living","store","wc"].map(s=>"eientei-"+s)];
export const bambooPlates = [
  [grove,[...open.filter(s=>!western.includes(s)),...shelters]],
  [interior,rooms], [mansion,western],
].flatMap(([draw,ids])=>ids.map(s=>{
  const id=s?"tikurin-"+s:"tikurin";
  return [id,id,key=>{
    const art=paint(key,undefined,draw,palette);
    if(open.includes(s))art.weatherWindows=[[0,0,199,71]];
    return art;
  }];
}));
