import { forestStore } from "./stores.mjs";
import { paint } from "../shrine/plates.mjs";
import { woodland } from "./woodland.mjs";
import { cottages, cottage } from "./cottages.mjs";

// The cool edges of the trees reappear in the window glass and timber.
const inks = {
  night:"233048", slate:"435b76", steel:"81a5bc", ice:"c7e9f6", cyan:"71dedd",
  shade:"40333b", bark:"775445", wood:"ba875a", oak:"e7bb71", light:"fbf1b1",
  red:"c86650", wine:"763850", plum:"9e7196", pearl:"f8e1da", rose:"e79299",
  pine:"1a4249", jade:"38887a", leaf:"86b973", mint:"b6ead0", violet:"9683ca",
};
const palette = Object.fromEntries(Object.entries(inks).map(([key,hex]) =>
  [key,hex.match(/../g).map(s=>parseInt(s,16))]));

// 05魔法の森 / ROOMSETTING_5: both the porch and the upstairs balcony
// have a roof. The five dwellings in the old tree are one-room interiors.
const trails = [501,503,506,507,508,509,540];
const verandas = [520,529];
const stores = [515,528,536];
export const forestPlates = [...trails,...verandas,...cottages,...stores].map(room=>[
  room===501 ? "forest" : "forest-"+room+"-room",
  String(room),
  id=>{
    const art = paint(Number(id),undefined,stores.includes(room)?forestStore:cottages.includes(room)?cottage:woodland,palette);
    if(trails.includes(room)) art.weatherWindows=[[0,0,199,71]];
    return art;
  },
]);
