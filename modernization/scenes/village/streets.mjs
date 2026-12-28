// Roofs share a ridge profile across the close views, street perspectives
// and the lookout. All coordinates are in the same 200 x 72 character grid.
export const streets = ["gate","plaza","south","east","north","west","ryujin","nagaya","ryobo","well"];

export function drawStreet(id,kit) {
  const {put,text,stamp,fill,line,stroke,post,ledge,roof,screen,box,canopy,cherry,moon,stars,
    grain,field,blend,tone,round,motes,mist,hanging,barrel,sprig,shadow,pine}=kit;
  const leaves=["pine","jade","leaf"];
  function hills(x,y,r,high=false) {
    stars(0,0,200,24,45);
    moon(x,y,round(.54*r),id==="north"||id==="east");
    for(let k=0;k<3;k++) for(let a=0;a<200;a++) {
      const ridge=round((high?14:23)+5*k+6*Math.sin((a+x)/20+k*2)+5*field(a/11,k,22));
      for(let b=ridge;b<43;b++) {
        const n=grain(a,b,6), crest=b===ridge, light=field((a+b*2)/6,b/5,k);
        put(a,b,crest?"_":n<.76?" ":light>.61?"/":".",
          blend(k===2?"pine":"night",["violet","steel","jade"][k],crest?.49:.34*light));
      }
    }
    for(let a=0;a<208;a+=13) pine(a,42,round(6+11*grain(a,32)),"pine");
  }
  // Stone pavers. Transverse joints spread apart towards the camera.
  function road(cx=100) {
    for(let y=42;y<72;y++) {
      const z=y-35;
      for(let x=0;x<200;x++) {
        // Stagger paving joints along the street. Keep the distant stones
        // softer than the foreground so horizontal seams don't read as stairs.
        const u=(x-cx)/z, lane=round(u/1.02+.5), offset=grain(lane,12);
        const row=Math.floor(115/z+offset), seam=row!==Math.floor(115/(z+1)+offset);
        const joint=Math.abs(u-(lane-.5)*1.02)<.48/z, n=grain(x,y);
        const warm=Math.abs(u)>1.45 && Math.abs(u)<2.53 && id==="south";
        const c=blend("night",warm?"oak":"steel",.26*field(x/16,y/3)+.29*grain(lane,row)+.12);
        const lit=1.25-.46*Math.min(1,Math.abs(u)/3);
        const ch=joint?(u<0?"/":u>0?"\\":"|"):seam?"_":n>.95?"-":" ";
        put(x,y,ch,tone(c,lit*(joint?.96:seam?.84:.63)));
      }
    }
  }
  function facade(x,y,r,light,wall="wood") {
    fill(x-r,y-13,2*r+1,14);
    for(const d of [-1,1]) {
      screen(x+(d<0?1-r:6),y-10,r-6,9,light,true);
      post(x+d*(r-1)-1,y-12,2,12,wall);
      post(x+d*5-1,y-12,2,12,wall);
    }
    for(let i=-3;i<=3;i++) line(x+i,y-11,x+i,y-1,i%2?"shade":"bark","|");
    text(x-r,y,"=".repeat(2*r+1),wall);
    roof(x,y-18,r-6,r+5,5,wall);
  }
  function ridgeTown() {
    for(const [x,y,r,c] of [[12,43,16,"wood"],[43,42,14,"oak"],[74,43,17,"wood"],
      [121,42,15,"steel"],[152,43,16,"oak"],[188,44,19,"wood"]]) facade(x,y,r,c);
  }
  function tower(x,y) {
    line(x,y-24,x,y-18,"oak");
    text(x-1,y-23,"<O>","light");
    for(let i=0;i<3;i++){
      const r=4+i*2,b=y-15+i*6;
      screen(x-r,b,r*2+1,6,"wood");
      roof(x,b-3,r-2,r+6,3,"pine");
    }
  }
  function bed(x,y,w) {
    const blobs=[];
    for(let i=0;i<w;i+=7) blobs.push([x+i,y-2,10,4+grain(i,y)*3]);
    canopy(blobs,leaves,x);
    for(let i=0;i<w;i+=4) {
      const b=round(y-2-4*grain(i,x)),c=["steel","light","pearl","violet"][i/4%4];
      text(x+i-1,b,"*o*",c);
      text(x+i,b+1,"v","leaf");
    }
    ledge(x-3,y,w+4,3,3,-1,"wood");
  }
  function gate() {
    hills(146,11,8);
    road(99);
    tower(108,39);
    facade(74,43,16,"wood"); facade(135,43,15,"steel");
    // The postern opens onto a second, narrower street.
    for(const x of [0,133]) {
      fill(x,32,67,18);
      for(const j of [1,13,14]) text(x,33+j,"-".repeat(67),tone("wood",.56-j*.021));
      for(let i=0;i<66;i+=12) post(x+i,32,3,18,"bark");
      roof(x+33,26,28,41,5);
    }
    for(const x of [60,122]) {
      for(let i=0;i<18;i++) {
        line(x+i,24,x+i,49,tone("wood",.38+.55*Math.sin(i/6)),i%5?i%5===1?":":" ":"|");
        for(const y of [31,39,47]) put(x+i,y,i%4?"=":"O",i%4?"shade":"wood");
      }
      for(const a of [x-1,x+14]) {
        post(a,24,5,27,"red");
        ledge(a-1,50,7,2,2,-1,"slate");
        for(let j=0;j<2;j++) ledge(a-1-j*2,27-j*2,7+j*4,2,1,1,j?"wood":"bark");
      }
    }
    ledge(55,21,91,4,2,1,"bark");
    ledge(60,26,79,2,2,1,"wood");
    roof(100,12,31,55,10,"wood");
    box(93,23,15,5,"oak",":");
    text(95,25,"<-- (o) -->","steel");
    hanging(77,30,"steel",27);
    cherry(8,57,1);
    for(const x of [162,175,187]) pine(x,55,x-145,"jade");
    for(const d of [-1,1]) {
      for(let i=0;i<5;i++) {
        const x=99+d*(46+i*11), y=52+i*4;
        canopy([[x+9*d,y-3,20,8]],leaves,i);
        post(x,y-6,3,8,"slate");
        if(i<4) line(x,y-4,x+11*d,y,"wood");
      }
    }
    motes(9,"leaf","',.",.15);
  }
  // Project a row of merchant houses from a vanishing point just below
  // eye level. Each lot has its own slope, lattice, awning and return.
  function shops(cx,d,cloth,light,low) {
    const lots=[12,20,34,58,104,145];
    for(let k=0;k<lots.length-1;k++) {
      const start=lots[k], end=lots[k+1], h=low?.29:.37+.08*(k%2);
      const litShop=k>=2 && (k+(d>0?1:0))%2===0;
      for(let i=start;i<end;i++){
        const x=cx+d*i, base=round(35+.28*i), eave=round(35-h*i), awning=round(35-.115*i);
        const beam=i-start<Math.ceil(i/38), u=(i-start)/(end-start);
        for(let y=eave;y<=base;y++) {
          const v=(y-35)/i;
          let c="shade",ch=" ";
          if(beam) {c=i===start?"wood":"shade"; ch="|";}
          else if(y===base || y===base-1) {c=y===base?"shade":tone("wood",.88); ch="=";}
          else if(v>-.08 && v<.18 || v<-.18 && v>-.29) {
            const bar=i%6===0||Math.abs(v*12-round(v*12))<6/i;
            const lit=.29+.81*Math.sin(u*Math.PI)*Math.sin((v+.13)*9);
            ch=bar?(i%6?"-":"|"):v<0?" ":litShop&&lit>.68?"#":":";
            c=bar?tone("wood",.62):tone(litShop?light:"steel",v<-.18?.38:litShop?lit:lit*.72);
          }
          put(x,y,ch,c);
        }
        for(let j=0;j<=round(i*.12);j++){
          const tile=round(i+j*d*.42)%4===0;
          put(x,eave+j,tile?(d<0?"\\":"/"):j===0?"_":j%2?"'":":",
            tone("steel",(j===0?1.24:tile?1.08:.69)-j/i*4));
        }
        for(const y of [round(eave+.12*i),awning]) {
          put(x,y,"_",tone("wood",1.08)); put(x,y+1,i%8?"-":"|","shade");
        }
        if(k>1 && !beam && u<.92) {
          const fold=(i-start)%8;
          for(let y=awning+2;y<35+.009*i;y++)
            put(x,y,fold===0?"|":fold<4?":":" ",tone(cloth,.65+.57*Math.sin(.74*fold)));
        }
      }
    }
  }
  function lane() {
    const [cx,a,b,c]={
      south:[111,"pine","slate","oak"], east:[82,"steel","jade","oak"],
      north:[124,"pine","slate","steel"], west:[85,"pine","jade","wood"],
      nagaya:[66,"steel","bark","wood"],
    }[id];
    hills(cx-6,10,7);
    road(cx);
    if(id==="north") facade(cx,41,19,"steel","pine");
    else if(id==="nagaya") {
      facade(cx,43,21,"wood");
    } else if(id==="east") {
      facade(cx-12,40,17,"wood");
      pine(cx+6,41,18,"jade");
    } else if(id==="west") {
      for(let i=0;i<4;i++) pine(cx+i*4,41,10+i*4,"jade");
      canopy([[cx-8,39,8,5]],leaves,32);
    } else tower(cx,41);
    shops(cx,-1,a,c,id==="north"||id==="west");
    shops(cx,1,b,c,id==="nagaya");
    if(id==="south") {
      hanging(45,24,"steel",18);
      for(const x of [2,19,163,180]) barrel(x,55,"oak");
      for(const x of [10,172]) barrel(x,48,"wood");
      // A noren with a sake brewer's split diamond crest.
      stamp(10,33,["   /\\   ","  /  \\  "," / /\\ \\ "," \\ \\/ / ","  \\  /  ","   \\/   "],"light");
      mist(49,29,15); mist(172,23,12);
    } else if(id==="east") {
      cherry(186,51,-1);
      // Confectioner's stand with a small ribbed parasol.
      post(29,35,2,23,"wood");
      for(let j=0;j<=6;j++){
        const r=round(19*Math.sin((j+1)*.22));
        for(let i=-r;i<=r;i++){
          const u=i/r,v=round(6*u),rib=Math.abs(6*u-v)<3/r;
          put(30+i,31+j,rib?(u<0?"/":"\\"):"#",rib?"steel":blend("jade","pine",.48+.46*u+j*.02));
        }
      }
      text(28,30,"_||_","oak");
      ledge(10,51,35,5,5,-3,"wood");
      for(let i=16;i<42;i+=7) {
        for(let j=0;j<3;j++) text(i,47+j,"(o)",["steel","pearl","leaf"][j]);
        text(i+1,46,"|","oak");
      }
      bed(151,60,48); motes(21,"steel","'.*",.21);
    } else if(id==="north"){
      for(const x of [7,24,41,54,68]) {
        const base=round(68-x*.32), height=round(61-x*.55);
        pine(x,base,height,"jade");
        for(let j=3;j<height*.85;j++) {
          const span=round((j%6*.9+j*.36)*.86);
          for(let i=0;i<4;i++) put(x+span-i,base-height+j,i%2?"%":"\\",tone("mint",1-.14*i-.22*j/height));
        }
      }
      for(const x of [161,186]) {
        post(x,37,4,round(x*.25-23),"slate");
        box(x-4,30,12,8,"steel");
        screen(x-3,31,10,6,"oak");
        text(x-1,34,"*#@#*","light",1);
        roof(x+1,26,2,8,4);
      }
      for(let i=0;i<4;i++) canopy([[i*17,62-i*5,18,7]],leaves,i);
    } else if(id==="west") {
      cherry(4,51,1);
      for(let i=0;i<3;i++) {
        bed(41-i*17,48+i*7,18+i*4);
        bed(125+i*21,49+i*6,19+i*7);
      }
      for(const x of [16,24,46,172,181]) sprig(x,59,8,-13,x%3?"steel":"light");
      mist(149,14,12); motes(22,"steel","',.*",.16);
    } else {
      hanging(101,30,"slate",25);
      line(106,22,196,11,"oak");
      for(const [x,w,h,col] of [[111,13,9,"steel"],[127,15,12,"pearl"],[148,18,15,"jade"],[171,21,19,"ice"]]) {
        for(let i=0;i<w;i++) {
          const y=round(22-(x+i-106)*.122);
          for(let j=1;j<h;j++) put(x+i,y+j,j===h-2?"=":i%4?"#":"|",tone(col,.71+.23*Math.sin(i*.83)+.08*j/h));
          if(i===1||i===w-2) text(x+i,y,"U","oak");
        }
      }
      barrel(175,57); bed(9,58,28);
    }
  }
  // Circular masonry with an elliptical rim. The stone face is lit from
  // the left. The front edge and blocks cover the lower part of the pool.
  function basin(x,y,r,h) {
    shadow(x-r,y+h+2,r*2,6);
    for(let i=-r;i<=r;i++) {
      const u=i/r, rise=round(Math.sqrt(1-u*u)*r*.16);
      const c=blend("night","steel",.43+.38*Math.cos(u*3+1.4));
      for(let j=-rise;j<=rise;j++){
        const n=grain(i,j,2),rim=Math.abs(j)===rise;
        put(x+i,y+j,rim?"=":n<.62?".":"~",rim?"ice":blend("pine","cyan",n*.78),!rim&&n>.72?3:0);
      }
      for(let j=1;j<=h;j++) {
        const seam=round(Math.asin(u)*r)%12===0;
        put(x+i,y+j+rise,j===1?"#":seam?"|":j===h?"=":grain(i,j)>.61?"%":":",tone(c,seam?.38:j===1?1.7:j===h?.54:1));
      }
    }
  }
  // Corner houses and stone railings frame the common square.
  function corner(x,d) {
    facade(x,50,24,"steel");
    for(let i=0;i<4;i++) {
      const u=x+d*(22-i*9), v=52+i*4;
      post(u,v-6,3,8,"slate");
      if(i<3) for(const j of [2,5]) line(u,v-j,u-9*d,v+4-j,"steel");
    }
  }
  function plaza() {
    hills(53,12,7); road(98); tower(142,38); ridgeTown();
    corner(15,1); corner(181,-1);
    cherry(6,52,1);
    const x=75;
    basin(x,49,25,3);
    post(x-2,40,5,10,"steel");
    basin(x,38,12,2);
    for(const d of [-1,1]) {
      for(let i=0;i<=17;i++) {
        const y=round(38-6*(i/17)+16*(i/17)**2);
        put(x+d*(3+i),y,"*","ice",5);
        put(x+d*(3+i),y-1,"#","steel");
      }
      for(const i of [9,11]) for(let j=40;j<=49;j++) put(x+d*i,j,"|",i===9?"cyan":"ice",5);
      for(let i=0;i<=9;i++) put(x+d*i,round(32-4*(i/9)+9*(i/9)**2),"*","ice",5);
      for(let j=0;j<9;j++) put(x+d,j+29,"|","cyan",5);
    }
    for(const [a,b] of [[130,48],[153,58]]) {
      ledge(a,b,21,2,4,-2,"wood"); post(a+2,b+2,3,3,"bark"); post(a+18,b+2,3,3,"bark");
    }
    bed(2,66,35); bed(166,66,32); motes(10,"leaf","',.",.15);
  }
  function well() {
    hills(81,11,7); road(); ridgeTown();
    corner(11,1); cherry(14,53,1);
    for(const x of [29,57,173,192]) canopy([[x,49,23,8],[x-8,46,11,8]],leaves,x);
    basin(135,49,21,6);
    for(const x of [111,155]) {
      post(x,34,5,21,"wood");
      ledge(x-1,54,7,3,2,-2,"slate");
      for(let i=0;i<2;i++) line(x+2,40+i,x<125?125:144,33+i,i?"bark":"oak");
    }
    ledge(108,31,55,3,2,1,"wood");
    roof(135,23,15,33,8,"wood",true);
    ledge(109,39,56,2,1,1,"wood");
    for(let i=129;i<=139;i++) {
      for(let j=0;j<5;j++) put(i,37+j,"/",tone("oak",(.4+.67*Math.sin((j+.9)*.71))*(i%2?.76:1)));
    }
    line(139,42,139,49,"light","%");
    text(136,49,"~=-.~-=","ice",3);
    post(164,39,2,6,"oak"); ledge(164,44,7,1,2,-1,"wood");
    barrel(102,51); stroke([[102,52],[105,47],[114,47],[116,52]],"oak");
    bed(6,62,35); bed(168,60,32);
    motes(10,"leaf","',.",.15);
  }
  function dragon() {
    hills(132,11,8); road(); ridgeTown(); corner(186,-1);
    for(const x of [5,17]) pine(x,49,round(22+17*grain(x,2)),"jade");
    shadow(26,16,65,33);
    shadow(33,54,57,5);
    ledge(33,52,55,4,5,-3,"slate");
    ledge(37,49,47,3,3,-2,"jade");
    // Overlapping coils of cast bronze. Elliptical cross sections follow
    // the body centreline; small alternating arcs pick out the scales.
    const spine=[[30,31],[33,39],[41,44],[66,46],[79,42],[77,38],[68,37],[52,43],[44,46],[61,47],[66,43],[49,37],[45,32],[50,29]];
    const nearest=new Map();
    let step=0;
    for(let k=1;k<spine.length;k++) {
      const [x,y]=spine[k-1], [u,v]=spine[k], n=round(Math.hypot(u-x,(v-y)*1.65));
      for(let i=0;i<n;i++,step++) {
        const a=x+(u-x)*i/n, b=y+(v-y)*i/n,r=Math.min(3.5,1+step*.09);
        for(let j=-6;j<=6;j++) for(let l=-10;l<=10;l++) {
          const q=((l/1.65)**2+j*j)/(r*r);
          if(q>1) continue;
          // Shade by the nearest point on this coil. A later turn of
          // the body crosses in front and starts a fresh cross section.
          const cell=round(a+l)+200*round(b+j), prev=nearest.get(cell);
          if(prev && step-prev.step<12 && q>prev.q) continue;
          nearest.set(cell,{step,q});
          const lit=.65-.46*j/r+.09*Math.sin(step*.22), scale=(round(a+l)+2*(round(b+j)%2))%4;
          const c=lit>.55?blend("jade","mint",(lit-.55)*2.2):blend("night","jade",lit*1.75);
          const lip=q>.77&&j<0;
          const ch=lip?"~":q>.84?"_":scale===0&&lit>.43?"v":scale===2?":":" ";
          put(a+l,b+j,ch,lip?"mint":q>.84?"jade":tone(c,scale===0?1.18:.82));
        }
      }
    }
    // Side profile, antlers and streaming whiskers.
    for(const x of [49,55]) {
      stroke([[x,26],[x-6,22],[x-12,20],[x-14,17]],"oak");
      line(x-6,22,x-7,18,"wood");
    }
    stamp(40,23,[
      " __     __    __   __ ",
      " \\ '---.\\ '-./  '-' /",
      "  >%%%##%\\___%%%%%  \\ __..-.",
      " <::%%##\\_@_> \\%%%'--'.:o /",
      "  /%%###%%%###% '--------'",
      " /::%%%##% ___'--.  V  V ",
      "  /::::%%% \\__   '----'",
      " /_.::%%##%.__'------'",
      "   /_.:%###%\\ '-.\\",
    ],["mint","leaf","mint","mint","jade","leaf","jade","mint","jade"]);
    text(50,26,"@","light",1);
    stroke([[66,26],[77,26],[85,30],[82,33],[78,32]],"oak");
    stroke([[65,27],[75,31],[77,35]],"steel");
    bed(2,60,27); bed(163,64,31);
    motes(8,"light","..*+",-.08);
  }
  function lookout() {
    hills(136,9,7,true);
    // Tiny shrine beyond the treeline.
    for(let i=0;i<7;i++) pine(16+i*10,32,11+i%3*4,"pine");
    screen(39,20,22,8,"wood"); roof(50,15,6,16,5,"slate");
    for(const x of [62,71]) post(x,23,2,8,"slate");
    text(59,22,"================","slate"); text(61,24,"============","pine");
    for(let k=0;k<5;k++) {
      const r=7+k*3;
      for(let x=-k*8;x<222;x+=2*r+4) {
        const y=31+7*k+round(4*grain(k,x));
        screen(x-r,y,2*r,9,grain(x,k)>.43?"oak":"wood");
        roof(x,y-k-2,r-4,r+5,k+2,"bark",grain(x,k)>.71);
      }
    }
    for(const [x,y] of [[84,33],[166,42],[29,47]]) mist(x,y,14);
    fill(0,62,200,10,"-","shade");
    for(let x=-10;x<220;x+=22) {
      post(x,49,5,16,"wood"); line(x,65,x-7,71,"wood");
    }
    ledge(0,48,200,4,3,-2,"wood"); ledge(0,58,200,2,1,-1,"bark");
    for(const x of [4,185]) {
      post(x,0,11,67,"wood"); ledge(x-2,65,15,3,3,-2,"bark");
      line(x+4,20,x===4?46:151,0,"oak");
      line(x+4,22,x===4?46:151,2,"wood");
    }
    hanging(166,13,"slate",0);
  }
  switch(id) {
    case "gate": return gate();
    case "plaza": return plaza();
    case "well": return well();
    case "ryujin": return dragon();
    case "ryobo": return lookout();
    default: return lane();
  }
}
