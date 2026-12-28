import { cellar } from "./cellar.mjs";
import { paint } from "../shrine/plates.mjs";
import { streets, cavern } from "./cavern.mjs";
import { rooms, interior } from "./interior.mjs";

// Mineral blues, oxidised copper and old brass. Even the open streets lie
// under a stone ceiling (09地底/ROOMSETTING_9), so no surface precipitation.
const inks = {
  night:"282940", slate:"545879", steel:"8c93b2", ice:"d6e5ff", cyan:"80ceda",
  shade:"48364a", bark:"865964", wood:"b37a5c", oak:"ebbb7f", light:"fff0b9",
  red:"cd6059", wine:"893648", plum:"9f6588", pearl:"ffe3df", rose:"e993a1",
  pine:"244245", jade:"438682", leaf:"88b285", mint:"b3eed0", violet:"a08acb",
};
const palette = Object.fromEntries(Object.entries(inks).map(([key, hex]) =>
  [key, hex.match(/../g).map(pair => parseInt(pair, 16))]));

export const chiteiPlates = [[streets, cavern], [rooms, interior], [[910,916], cellar]].flatMap(([places, draw]) =>
  places.map(n => [n === 948 ? "chitei" : "chitei-" + n + "-room", n,
    key => paint(key, undefined, draw, palette, true)]));
