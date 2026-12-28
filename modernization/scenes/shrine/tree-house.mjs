import { viewpoint } from "../koumakan/perspective.mjs";

// All four views look out from the stairwell around the heartwood.
// The landing has one door on each return and a moon door at its end.
const views = {
  "fairy-hallway": [-.42,2.37,-1.92,-.017,34,114],
  "fairy-kitchen": [-3.64,3.04,-.6,.36,26,123],
  "fairy-bath": [4.16,3.82,-.34,-.48,21,127],
  "fairy-basement": [3.1,2.1,-.7,-.29,36,121],
};
const {abs, sin, cos, floor, round, hypot, max, min, PI} = Math;
const seam=(x,period)=>abs(x-period*round(x/period));

export function drawTreeHouse(id,k) {
  const hall=id==="fairy-hallway", bath=id==="fairy-bath", cellar=id==="fairy-basement";
  const {tone:T,blend,grain,field,mist}=k;
  const {solid,stamp:S,project:P,cell,floorSeam}=viewpoint(k,views[id]);
  const H=cellar?5.38:6.6, Z=hall?16:12;
  const wood=cellar?"bark":bath?"jade":"wood", rim=cellar?"wood":bath?"mint":"oak";
  // Pick out only the exposed edges of joinery. Empty faces still occlude
  // the night beyond, including the dark side of every projecting beam.
  function B(x,y,z,w,h,l,ink) {
    if(typeof ink==="function")return solid(x,y,z,w,h,l,ink);
    solid(x,y,z,w,h,l,(a,b,r,f,i,j,d)=>{
      const side=f==="side", edge=side?min(r,l-r):min(a,w-a);
      const lip=d*.0082;
      if(f==="top"||f==="under"){
        if(r<lip*3||l-r<lip*3)return ["-",T(ink,f==="top"?1.17:.48)];
        return [edge<lip?floorSeam(a+x):" ",T(ink,.69)];
      }
      if(h-b<lip*1.72||b<lip*1.24)return [h-b<lip*1.72?"=":"-",T(ink,(side?.74:1)*(b<h*.5?.65:1.18))];
      if(edge<lip*.95)return ["|",T(ink,side?.71:1.16)];
      return [" ","night"];
    });
  }

  function boards(a,b,r,f,i,j,d) {
    const x=a-6,z=r-1;
    const light=.56+.19*cos(x*.94)+.11*sin(z*2);
    if(hall && abs(x)<1.15) {
      const edge=abs(x);
      if(abs(edge-1.09)<.052)return [floorSeam(x),"oak"];
      return [abs(edge-.84)<.04?floorSeam(x):" ","jade"];
    }
    if(cellar) {
      const course=floor(z/1.4);
      const mortar=seam(x+(course%2)*1.3,2.6)<d*.006||seam(z,1.4)<d*d*.002;
      return [mortar?"-":" ",T("steel",light)];
    }
    const cross=seam(z+floor(x/1.85)*2.3,7.3)<d*d*.0013;
    if(cross||seam(x,1.85)<d*.005)return [cross?"-":floorSeam(x),T(wood,light+.26)];
    return [" ","night"];
  }
  B(-6,-.24,-1,12,.24,Z+1,boards);
  B(-6,H,-1,12,.25,Z+1,"bark");

  // Carve circular openings into the planks. The depth test marks the
  // night view alone, so leaf stems, shelving and lead work all stay dry.
  function wall(kind,side=false){
    return (a,b,r,f,i,j,d)=>{
      const u=(side?r:a)-2,t=abs(u),v=b-H*.52;
      if(t>1.83||b<.25||b>H-.32)return [" ","night"];
      if(kind==="glass"||kind==="moon"){
        const radius=hypot(u,v);
        if(radius<1.8) {
          if(radius>1.65)return [abs(v)>t?"-":"|",T(rim,.94+.24*cos(3*u))];
          if(kind==="moon" && hypot(u+.24,v-.47)<.61 && hypot(u-.02,v-.69)>.59)
            return ["#", "light",0,true];
          if(kind==="glass"&&(t<.056||abs(v+.48)<.063))
            return [t<.056?"|":"-","steel"];
          const mountain=-.32+.26*cos(u*3.5)+.11*sin(u*8);
          if(abs(v-mountain)<.1)return ["-","steel",0,true];
          if(v<mountain)return [abs(v+1)<.08?"-":" ","jade",0,true];
          return grain(i,j,8)>.985?["*","ice",2,true]:[" ","night",0,true];
        }
      }
      if(["sun","luna","star"].includes(kind)) {
        const accent=kind==="sun"?"oak":kind==="luna"?"ice":"violet";
        const arch=max(t/1.51,b/4.74+.19*(t/1.51)**2);
        if(arch<1.02) {
          if(arch>.935||b<.19)return [t>1.4?"|":"=",accent];
          if(hypot(u-.98,b-1.61)<.15)return ["o","light"];
          if(abs(t-1.18)<.048||abs(b-.5)<.055||abs(b-3.75)<.072)
            return [t>1.11?"|":"-",T(accent,.55)];
          return [" ","night"];
        }
      }
      if(cellar&&b<2.26) {
        const mortar=seam(b,.65)<.053||seam(u+floor(b/.65)*.94,1.88)<.055;
        return [mortar?"-":" ",T("slate",.72)];
      }
      return [" ","night"];
    };
  }
  const bays=hall?["glass","luna","glass"]:bath?["glass","moon",""]:cellar?["","",""]:["","moon",""];
  for(let n=0;n<3;n++)B(n*4-6,0,Z,4,H,.2,wall(bays[n]));
  for(let z=Z-4;z>=0;z-=4) {
    for(const s of [-1,1]) {
      const a=s===1?6:-6.2;
      const door=hall&&(s<0?z===4:z===8);
      const aperture=!hall&&!cellar&&z===4&&s===(bath?-1:1);
      B(a,0,z,.2,H,4,wall(door?s<0?"sun":"star":aperture?"glass":"",true));
      const x=s===1?5.66:-6.04;
      B(x,0,z-.19,.38,H,.38,wood);
      for(const h of [.1,H-.82])B(x-.09,h,z-.26,.56,.23,.53,rim);
    }
    B(-6,H-.34,z-.17,12,.36,.34,wood);
  }
  for(const x of [-5.99,-2.12,1.87,5.68])B(x,0,Z-.3,.31,H,.32,wood);
  B(-6,H-.9,Z-.21,12,.25,.28,wood);
  B(-6,.2,Z-.26,12,.24,.26,wood);

  function vine(x,y,z,n,dir=1) {
    const [a,b,d]=P(x,y,z);
    for(let j=0;j<n;j++){
      const i=round(a+dir*(sin(j*.43)*1.4+.13*j));
      cell(i,b+j,d,"|",cellar?"bark":"jade");
      if(j%3===0) {
        const s=j%2?1:-1;
        cell(i+s,b+j,d,s===1?"/":"\\",cellar?"wood":"leaf");
        cell(i+s*2,b+j-1,d,s===1?">":"<",cellar?"bark":"jade");
      }
    }
  }
  function branch(x,y,z,dir,length) {
    const [a,b,d]=P(x,y,z);
    for(let j=0;j<length;j++) {
      const tip=round(b-17*(1-(1-j/length)**2));
      const thick=round(4*(1-j/length));
      for(let t=0;t<=thick;t++)cell(a+dir*j,tip+t,d,t===0?"-":t<thick?" ":dir>0?"/":"\\",T("wood",.92-.12*t));
      if(!cellar&&j>length*.48&&j%4===1){
        for(let q=-2;q<=3;q++){
          const n=round(3+sin(j*.53)*1.5);
          for(let h=-n;h<n;h++){
            if(abs(q)+abs(h)>n+1)continue;
            if(abs(q)+abs(h)===n+1)cell(a+dir*j+q,tip+h,d-.08,h<0?"'":",",T("jade",1.02-.12*h));
          }
        }
      }
    }
  }
  function lantern(x,y,z) {
    const [a,b,d]=P(x,y,z);
    for(let j=P(x,H,z)[1];j<b;j++)cell(a,j,d,"|","wood");
    const r=d>12?2:3;
    for(let i=-r;i<=r;i++) {
      const edge=abs(i)===r;
      for(let j=0;j<6;j++){
        const band=!j||j===5;
        cell(a+i,b+j,d,band?"=":edge?"|":i===0?"@":"#",band||edge?"wood":abs(i)<2?"light":"oak",band||edge?0:1);
      }
    }
    cell(a,b+6,d,"v","oak");
  }
  // A foreshortened hoop, rounded staves and a rolled lip, used for
  // everything from small pails to the broad soaking tub.
  function vessel(x,y,z,r,height,color,water=false) {
    const [a,b,d]=P(x,y+height,z), bottom=P(x,y,z)[1];
    const rx=max(4,round(views[id][5]*r/d)),ry=max(1,round((b-views[id][4])*r/d));
    for(let i=-rx;i<=rx;i++){
      const u=i/rx,arc=Math.sqrt(1-u*u), h=round(arc*ry);
      const f=d-r*arc, end=bottom+round(arc*ry*1.48);
      const tint=.54+.45*cos((u+.34)*2.41);
      for(let j=b+h;j<=end;j++){
        const hoop=j===end-2||j===b+h+2;
        const stave=abs(i)===rx||i%6===0;
        cell(a+i,j,f,j===end?"-":hoop?"=":stave?"|":" ",T(hoop?"steel":color,tint+.16));
      }
      for(let j=-h;j<=h;j++){
        const edge=abs(j)===h, ripple=water&&field(i/7,j*2)>.79;
        cell(a+i,b+j,f,edge?"=":ripple?"~":" ",edge?rim:"cyan",!edge&&ripple?3:0);
      }
    }
  }
  function shelf(x,z,w,y) {
    B(x,y,z,w,.16,1,wood);
    B(x+.15,y-.36,z+.25,.16,.36,.55,wood);
    B(x+w-.29,y-.36,z+.25,.16,.36,.55,wood);
  }
  function bowl(x,y,z,count) {
    for(let i=0;i<count;i++)S(x,y+.32+.15*i,z,["\\===/"," '-' "],i%2?"steel":"ice");
  }
  function steam(x,y,z) {
    const [a,b]=P(x,y,z);
    mist(a-2,b-2,8,"steel");
  }
  if(hall){
    // The three emblems sit on the door panels, not on the rail below.
    S(-5.17,3.43,5.05,["    |    "," \\ .-. / "," -(@@@)- "," / '-' \\ ","    |    "],"light");
    S(0,3.68,15.72,[" .-^-.","/##'  ","|##   ","\\##.  "," '---'"],"ice");
    S(5.18,3.43,8.55,["    *    ","   / \\   ","--'   '--"," \\  ^  / ","  '   '  "],"pearl");
    for(const z of [7.4,12.4])lantern(-1.35,5.53,z);
    for(const s of [-1,1]) {
      branch(5.81*s,4.4,9.1,-s,29);
      vine(4.79*s,5.86,9.21,12,-s);
      vine(3.8*s,6.26,8.9,7,-s);
    }
    // The last turn on the stair rises to the runner on the left.
    B(-4.64,.08,4.16,3.46,.13,.14,"wood");
    for(let j=0;j<8;j++){
      const x=-4.64+.43*j,z=4.16;
      B(x,0,z,.11,1.37,.14,"wood");
      B(x,1.32,z-.05,.44,.16,.24,"oak");
    }
    B(-1.29,0,4.06,.24,1.7,.3,"wood");
    B(-1.38,1.7,4,.42,.18,.44,"oak");
    for(let j=0;j<4;j++){
      const z=3.85-j*.5;
      B(-1.29,0,z,.15,1.31,.16,"wood");
      B(-1.34,1.28,z-.21,.24,.16,.56,"oak");
    }
  }
  if(bath){
    for(const s of [-1,1]) {
      branch(s*5.9,4.14,10.61,-s,31);
      vine(s*4.75,5.28,10.55,16,-s);
      vine(s*4.2,5.81,10.36,9,-s);
    }
    vessel(-1.34,0,7.97,2.26,1.14,"wood",true);
    steam(-1.89,1.09,8.36);steam(-.04,1.09,7.23);
    B(-3.85,0,8.54,.35,2.06,.32,"jade");
    B(-3.86,1.95,8.54,1.32,.29,.31,"leaf");
    const [a,b,d]=P(-2.59,1.92,8.52);
    for(let j=b;j<P(-2.59,1.15,8.52)[1];j++)for(let i=0;i<2;i++)cell(a+i,j,d,"|","cyan",5);
    for(const x of [2.11,5.08])B(x,0,8.53,.21,3.1,.23,"wood");
    B(2,2.92,8.5,3.49,.21,.29,"oak");
    for(const [x,h,c] of [[2.47,1.35,"steel"],[3.81,1.85,"jade"]]){
      B(x,3.07-h,8.42,.97,h,.16,c);
      B(x,3.27-h,8.4,.97,.1,.17,"ice");
    }
    shelf(2.1,7.89,3.1,.48);
    for(let j=0;j<3;j++)B(2.38,.64+j*.11,8.02,1.21,.12,.73,j%2?"slate":"ice");
    vessel(4.28,0,6.84,.43,.62,"wood");
    vessel(2.76,0,6.32,.49,.88,"wood");
    lantern(3.52,4.63,9.53);lantern(-3.15,5.16,10.25);
  }
  if(id==="fairy-kitchen"){
    for(const h of [1.82,3,4.36]){
      shelf(-5.67,10.52,3.82,h);
      bowl(-4.99,h+.18,10.91,3);bowl(-4.34,h+.18,10.93,2);
      for(const x of [-3.62,-2.82])S(x,h+.91,10.88,[" = ","/o\\","|:|","'='"],x<-3?"jade":"oak");
    }
    for(const x of [-5.56,-2.21])B(x,0,10.68,.21,4.44,.21,"wood");
    B(1.72,0,8.48,3.7,1.44,2.69,"slate");
    B(1.59,1.44,8.34,3.97,.17,2.94,"steel");
    B(1.74,3.89,8.48,3.75,.26,2.74,"steel");
    for(let i=0;i<7;i++)B(1.89+i*.15,4.15+i*.16,8.58+i*.11,3.46-i*.3,.16,2.55-i*.19,"slate");
    B(2.9,5.21,9.24,1.41,1.4,1.34,"slate");
    for(const x of [2.65,4.55]){
      B(x-.55,.16,8.45,1.11,.96,.08,"shade");
      S(x,.89,8.41,["  ( )  "," ((*)) ","#@#@#@#"],"oak",1);
      vessel(x,1.62,9.47,.72,x<3?.89:.52,"steel");
      steam(x,2.54,9.35);
    }
    // Pots, stacked bowls, loose crockery and a small cutting board.
    B(-4.71,1.14,5.95,5.36,.23,1.69,(a,b,r,f)=>{
      if(f==="top"){
        if(r<.12||r>1.58)return ["-","oak"];
        if(a<.12||a>5.24)return [floorSeam(a-4.71),"wood"];
        return [seam(r,.62)<.13?"-":" ",T("wood",.63+.25*sin(a))];
      }
      return [b>.12?"=":"-","wood"];
    });
    for(const x of [-4.52,.22])for(const z of [6.12,7.21])B(x,0,z,.21,1.15,.2,"wood");
    B(-4.22,1.37,6.23,1.65,.11,.96,"oak");
    S(-3.51,1.71,6.47,["<===[o]"],"steel");
    bowl(-1.84,1.44,6.71,4);bowl(-1.08,1.44,6.49,2);
    S(-.15,2.05,6.94,["    /"," | / ","[:::]","'---'"],"mint");
    B(-4.66,4.43,7.42,4.42,.13,.21,"wood");
    for(let j=0;j<3;j++){
      const x=-4.1+j*.87;
      S(x,4.42,7.41,[" | "," | "," | ","(o)","'-'"],j%2?"oak":"steel");
    }
    branch(-5.79,4.37,9.75,1,29);
    vine(-3.51,6.09,9.61,9);vine(-4.85,5.35,9.66,14);
    lantern(.11,5.26,6.16);
  }
  if(cellar){
    // The stairs rise back to the hatch. Exposed roots grow into the
    // masonry behind the jars, and only the two lanterns move.
    for(let j=0;j<15;j++){
      const z=5.22+j*.414,h=(j+1)*.356;
      B(-5.68,0,z,3.18,h,.42,"bark");
      B(-5.72,h,z,3.3,.081,.44,"wood");
      B(-2.62,h,z,.14,1.09,.11,"bark");
      B(-2.66,h+1,z,.22,.12,.42,"oak");
    }
    for(let i=0;i<3;i++){
      const y=.53+1.18*i;
      shelf(-.31,10.31,5.3,y);
      for(let j=0;j<6;j++)S(.19+j*.83,y+.91,10.79,[" = ","/ \\","[#]","'-'"],["jade","wood","steel"][(i+j)%3]);
    }
    for(const x of [-.31,4.78])B(x,0,10.27,.21,3.23,.17,"bark");
    for(const [x,z,r,h] of [[4.71,8.09,.83,1.76],[3.17,7.66,.59,1.33],[4.26,5.78,.84,1.84]])
      vessel(x,0,z,r,h,"wood");
    for(const [x,z] of [[-.91,8.11],[.52,6.81]]){
      B(x,0,z,1.87,1.43,1.36,"bark");
      for(const i of [.19,1.53])B(x+i,0,z-.02,.14,1.47,1.4,"wood");
      S(x+.93,.91,z-.03,["[o]"],"oak");
    }
    branch(5.97,2.6,9.86,-1,46);
    branch(5.78,3.34,7.13,-1,29);
    branch(-5.97,2.24,7.01,1,31);
    lantern(-1.55,3.95,8.8);lantern(4.11,4.52,6.67);
  }
}
