import { paint } from "../shrine/plates.mjs";
import { streets, drawStreet } from "./streets.mjs";
import { shops, drawShop } from "./shops.mjs";
import { homes, drawHome } from "./homes.mjs";
import { halls, drawHall } from "./halls.mjs";
import { strokes } from "./strokes.mjs";

// Weathered cedar, indigo dye, celadon and unbleached paper. Only the
// lacquer and small personal effects use the muted iron-oxide red.
const ink = {
  night:"293948", slate:"506879", steel:"8ba5ae", ice:"cae2de", cyan:"80ced5",
  shade:"423d38", bark:"695e50", wood:"9e896a", oak:"cdb184", light:"f3dfac",
  red:"af634d", wine:"734f4a", plum:"857993", pearl:"e6dacc", rose:"cc9d92",
  pine:"234b47", jade:"578775", leaf:"a5b77a", mint:"b8dbbd", violet:"828db8",
};
const palette = Object.fromEntries(Object.entries(ink).map(([key, hex]) =>
  [key, hex.match(/../g).map(pair => parseInt(pair,16))]));

function villageKit(kit, id) {
  const {line, text, put, blend, tone, round, grain, post, ledge} = kit;
  // Distant tiled roofs and narrow bands of light beyond the gallery.
  // Draw these before the glass mask, so rain can pass in front of them.
  function view(x,y,w,h) {
    if(h<20) return;
    const seed = id.charCodeAt(0)+id.length;
    const horizon = y+h-7;
    // Keep the low hedge in shadow below the roofline.
    for(let i=0;i<w;i++) {
      const rise=round(2+3*kit.field(i/5,1,seed));
      for(let j=1;j<6;j++)
        put(x+i,horizon+j,j===rise?"-":j>rise&&i%4===0?"/":" ",j===rise?"jade":"pine");
    }
    if (["hieda","kashikiri","hanaya","yuki","renko"].includes(id)) {
      for (const u of [.34,.43,.82,.91]) {
        kit.pine(x+round(w*u),horizon+4,7+round(6*grain(x*u,y,seed)),"jade");
      }
      return;
    }
    for(let i=0;i<w;i++) {
      const u=(i+seed)%23, rise=round(3*grain(Math.floor((i+seed)/23),y,seed));
      const top=horizon-4-rise+Math.max(0,Math.abs(u-11)-7);
      for(let j=top;j<=horizon+1;j++) {
        const roof=j<=horizon-rise;
        if (roof) {
          const edge=j===top || j===horizon-rise;
          put(x+i,j,edge?"_":u%3?"'":"|",edge?"steel":"slate");
        } else {
          const lit=(u>3 && u<9 || u>13 && u<19) && u%3;
          put(x+i,j,lit?"#":"|",lit?tone("oak",.56+.1*grain(i,j)):"night");
        }
      }
    }
  }
  function opening(x,y,w,h,night) {
    const panel=w>40?Math.min(17,round(w/4)):0;
    kit.opening(x,y,w,h,night,view);
    if (panel) kit.screen(x,y,panel,h,"steel",true);
    // A few short streaks along the grain of the boards. The window,
    // furniture and posts share one grid, so later strokes hide these.
    for(let y0=49;y0<72;y0++) {
      if([50,54,61,70].includes(y0)) continue;
      const depth=(y0-48)/24;
      for(let i=panel;i<w;i++) {
        const u=(i-panel)/(w-panel);
        if(i%13<3 || kit.field(i/9,y0*.73,17)<.53) continue;
        const k=.94*Math.sin(Math.PI*u)*(1-depth*.8);
        const a=round(x+i+depth*((x+i-100)*.42-12));
        put(a,y0,k>.54?"-":".",tone(night?"ice":"oak",k));
      }
    }
  }
  function hanging(x,y,frame="bark",hook=0) {
    line(x,hook,x,y,"bark");
    text(x-3,y,".=====.",frame);
    for(let j=1;j<=4;j++) for(let i=-3;i<=3;i++) {
      const edge = Math.abs(i) === 3;
      const color = blend("light","wood",Math.abs(i)*.24 + Math.abs(2-j)*.09);
      put(x+i,y+j,edge?"|":i%2?":":"#",edge?tone(frame,.85):color,edge?0:1);
    }
    text(x-3,y+5,"'====='",frame);
  }
  function room() {
    // Light falls from the transoms, leaving the jambs and the underside
    // of the lintel dark. Only the near edges catch the light.
    for (const d of [-1,1]) {
      const a=d<0?0:199,b=d<0?32:167;
      line(a,0,b,8,"wood"); line(a,58,b,48,"wood");
      line(a,59,b,49,"bark");
      post(d<0?0:194,0,6,60,"wood");
      post(d<0?30:166,8,4,41,"wood");
      post(d<0?15:181,4,3,50,"bark");
    }
    for(let i=-3;i<=3;i++) {
      const x=100+i*20;
      line(x,7,100+i*26,0,"bark");
    }
    ledge(30,6,140,3,0,0,"wood");
    ledge(31,46,138,2,0,0,"wood");
    for(const y of [50,54,61,70]) {
      const x=Math.max(0,round(32-(y-48)*3.3));
      line(x,y,199-x,y,tone("bark",.62),"_");
    }
    // Project two banks of high transoms towards the same back wall.
    // Keep the eaves in shadow, with reflected daylight on the reveals.
    for (const d of [-1,1]) for (let i=0;i<24;i++) {
      const x=d<0?29-i:170+i, z=1+i/66;
      const top=Math.round(30-18*z), bottom=Math.round(30-8*z);
      for(let y=top;y<=bottom;y++) {
        const rail=y===top || y===bottom, rib=i%12===0 || i%12===11;
        const light=.86-.38*i/24+.08*Math.cos(i/2);
        put(x,y,rail?"=":rib?"|":i%3===0?"|":y===Math.round(30-13*z)?"-":":",
          rail||rib?"wood":tone(d<0?"steel":"bark",i%3?light:light*.42));
      }
    }
    for (let i=-3;i<=3;i++) {
      const x=100+i*17.68;
      line(x,48,100+i*48.96,71,tone("bark",.84));
    }
  }
  return {...kit, room, opening, hanging};
}

// P201 has no slug. All other plates use the village map's location suffix.
export const villagePlates = [
  [streets, drawStreet], [shops, drawShop], [homes, drawHome], [halls, drawHall],
].flatMap(([ids, draw]) => ids.map(id => [
  id === "gate" ? "village" : "village-" + id,
  id,
  key => {
    const art = paint(key, undefined, (slug, kit) => draw(slug, villageKit(strokes(kit), slug)), palette);
    if (ids === streets) art.weatherWindows = [[0, 0, art.g.W - 1, art.g.H - 1]];
    return art;
  },
]));
