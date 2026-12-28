import { viewpoint } from "./perspective.mjs";
import { storeKit } from "../storeroom-furniture.mjs";

// Eye positions, yaw, horizon. A higher eye with a lower horizon looks
// across the furniture, while the low seats take in the upper galleries.
const views = {
  hall:[-3.85,3.65,-2,.26,34,118], library:[3.32,5.6,-1,-.27,20,119],
  "2f-hall":[-2.2,2,0,.14,37], "basement-hall":[2,1.6,0,-.21,43],
  dining:[-5,3.8,-1,.42,21], parlor:[5,3.05,-.5,-.39,29],
  kitchen:[-4,3.2,-1,.34,27], bath:[5,3,-1,-.43,26],
  dressing:[-5,3.1,-1,.46,26], guard:[4,2.5,1,-.44,31],
  empty:[-4,1.9,0,.4,35], "empty-2f":[1,2,1,-.21,34],
  store:[-1.8,4.3,-1,.18,19], cellar:[1.51,2.13,-1,-.16,36],
  "cellar-bed":[-4,2.9,0,.41,29], wc1:[-1,2.55,1,.06,28],
  wc2:[1.8,2.18,2,-.14,31], patchroom:[-4,3.8,-1,.4,23],
  akomamroom:[4.5,2.6,.5,-.47,31], "remilia-room":[-4,2,-1,.32,38],
  "sakiyama-room":[3.7,3,0,-.33,27], servant:[-4,3.2,1,.41,26],
  fairymaid:[3,2.6,-1,-.34,31],
};
export const interiors=Object.keys(views);
const abs=Math.abs, sin=Math.sin, floor=Math.floor;
export function drawInterior(id,k) {
  if(id==="cellar")return vault(k);
  const {solid:B,stamp:S,project,cell}=viewpoint(k,views[id]);
  const {tone:T,blend,grain}=k;
  const is=(...ids)=>ids.includes(id);
  const passage=id.endsWith("hall")&&id!=="hall", tall=is("hall","library");
  const below=is("basement-hall","cellar","cellar-bed","akomamroom","patchroom","library");
  const wet=is("bath","wc1","wc2","dressing");
  const half=passage?3.6:8, end=passage?36:14, height=tall?9:passage?6:6.4;
  const trim=wet?"steel":below?"slate":"wood";
  const fabric=is("patchroom","library")?"violet":wet?"jade":is("guard","servant","empty","fairymaid")?"steel":"wine";

  function pavement(x,y,z,f,i,j,d) {
    const u=x-half, v=z-1, tile=passage?1.5:2;
    if((passage||id==="hall")&&abs(u)<(passage?1.35:2.2)) {
      const a=(passage?1.35:2.2)-abs(u);
      if(a<.09 || abs(a-.28)<.048) return ["=","oak"];
      return [a<.28?"+":":",T("red",.26+.27*abs(sin(u*1.2))+.12*sin(v))];
    }
    const row=floor(v/tile),col=floor(u/tile);
    const seam=abs(u/tile-Math.round(u/tile))<d/300/tile || abs(v/tile-Math.round(v/tile))<d*d/560/tile;
    const light=(.48+.36*(1-abs(u)/half)+.16*sin(v*1.6))*(below?.7:1);
    if(seam) return ["-",T("steel",light*1.36)];
    return (row+col)%2 ? [abs(v%tile)<.12?"-":".",T("slate",light*.75)] : [" ","night"];
  }
  B(-half,-.2,-1,half*2,.2,end+1,pavement);
  B(-half,height,0,half*2,.3,end,"night");
  // Pointed arches, paired lancets and a small tracery roundel. Keep
  // window leads opaque, even where a column cuts through the opening.
  function bay(type,side=false) {
    return (a,b,r,f,i,j,d)=>{
      const x=(side?r:a)-2, u=abs(x), y=b/height;
      const arch=y+.22*Math.pow(u/1.48,1.5);
      if(y<.19 && type!=="door" && type!=="void") {
        if(y<.026 || y>.16) return ["=",T(trim,y>.16?.84:.45)];
        return [u>1.75?"|":":",T(trim,u>1.75?.6:.25)];
      }
      if(type!=="wall"&&arch<.927&&u<1.6) {
        if(arch>.888||u>1.45||(type==="glass"&&y<.23)) return [u>1.45?"|":x>0?"\\":"/",T(trim,.95)];
        if(type==="glass") {
          const ring=Math.hypot(x,(y-.767)*6.4);
          const peak=.738-.24*(abs(u-.72)/.72)**2;
          if(abs(ring-.38)<.075 || abs(y-peak)<.015 || u<.067 && y<.69 || abs(y-.46)<.012)
            return ["+",T("night",.61)];
          if(ring<.31) return [ring<.16?"*":"o", ring<.16?"light":"violet",1];
          if(y>peak && ring>.44) return [":",T("violet",.49)];
          const tint=blend("ice","slate",Math.min(1,.15+(y-.21)*1.45));
          const trees=.26+.087*k.field((side?r:a)*2,2,3);
          if(y<trees) return ["/",T("jade",.72),0,true];
          return [i%6===0?"|":j%6===0?"-":y>.55?":":".",T(tint,.8),0,true];
        }
        if(type==="door") {
          if(abs(y-.22)<.025 && abs(u-.24)<.125) return ["o","light"];
          const frame=u<.074 || abs(u-1.25)<.06 || abs(u-.22)<.052 && y<.6;
          const brace=abs(y-.11)<.015||abs(y-.58)<.015;
          return [frame?"|":brace?"=":":",frame||brace?"wood":T("bark",.78-.28*u)];
        }
        return [" ","night"];
      }
      if(type==="wall" && !below && u<1.36 && y>.35 && y<.78) {
        if(u>1.2 || y<.38 || y>.746) return [u>1.2?"|":"=","wood"];
        if(y<.46+.14*k.field(x*2,1)) return ["/","pine"];
        if(Math.hypot(x-.39,(y-.64)*height)<.24) return ["o","oak"];
        return ["-",blend("night","slate",(.75-y)*3)];
      }
      if(y>.96 || u>1.84) return [y>.96?"=":"|",T(trim,.8-.32*sin(u*9))];
      if(wet) return [abs(b*2-Math.round(b*2))<.08?"-":":",T("slate",.62)];
      return [".",T(below?"slate":"plum",(.21+.13*sin(y*3.14))*(1-.18*u))];
    };
  }
  for(let n=0;n<half*2/4;n++) {
    const type=below?"wall":n===(views[id][0]>0?3:0)&&!wet?"door":"glass";
    B(-half+n*4,0,end,4,height,.2,bay(passage?"door":type));
  }
  for(const sign of [-1,1]) for(let z=end-4;z>=-2;z-=4) {
    const x=sign*half;
    const type=below?passage?"void":"wall":passage&&sign===1?"door":wet||sign<0?"glass":"wall";
    B(x-(sign<0?.2:0),0,z,.2,height,4,bay(type,true));
    const left=x-(sign>0?.41:0);
    B(left,0,z-.17,.41,height,.34,trim);
    for(const h of [0,height*.72,height-.42]) B(left-.1,h,z-.28,.61,.28,.56,trim);
    B(-half,height-.19,z-.14,half*2,.2,.28,trim);
  }
  function chandelier(x,z,h,r=1) {
    const [a,b,d]=project(x,h,z);
    const span=Math.round(11*r*10/d);
    for(let j=0;j<b;j++) cell(a,j,d,j%2?"|":"o","wood");
    for(let i=-span;i<=span;i++) {
      const y=b+Math.round(Math.sqrt(1-(i/span)**2)*span*.26);
      cell(a+i,y,d,"=","oak");
      if(i%Math.max(3,Math.round(span/3))===0) {
        cell(a+i,y-1,d,"I","pearl");
        cell(a+i,y-2,d,"*","light",1);
        cell(a+i,y+1,d,"v","wood");
      }
    }
    if(span>7) {
      for(let p=-span;p<=span;p++) {
        const y=b-Math.round(Math.pow(1-abs(p/span),2)*span*.38);
        cell(a+p,y,d,p<0?"/":"\\","wood");
      }
      for(let m=0;m<4;m++) cell(a,b+m+1,d,"o","oak");
      S(x,h-5*d/75,z,["<*>","v"],"light",1);
    }
  }
  function candle(x,y,z) {
    S(x,y+.56,z,["*","I","_+_"],(i,j)=>j?"oak":"light",1);
  }
  function table(x,z,w,l,h=1.22,col="wood") {
    for(const a of [x+.1,x+w-.26]) for(const b of [z+.1,z+l-.26]) {
      B(a,0,b,.16,h,.16,col);
      B(a-.05,.07,b-.05,.26,.18,.26,trim);
    }
    B(x,h-.3,z,w,.23,l,col);
    B(x-.07,h-.12,z-.06,w+.14,.12,l+.12,(a,b,r,f)=>{
      const rim=Math.min(a,w+.14-a,r,l+.12-r);
      if(f!=="top"||rim<.1) return ["=","oak"];
      const streak=(floor(r*8)%3===0&&sin(a*6+r*2)>-.29);
      return [streak?"-":r<.25||r>l-.12?".":" ",T(col,.69+.29*a/w)];
    });
  }
  function chair(x,z,dir=1,col=fabric,w=1.36) {
    const a=x-w/2;
    table(a,z,w,1,.67,"bark");
    B(a,.64,z,w,.14,1,col);
    const back=z+(dir>0?.84:0);
    B(a,.73,back,w,1.07,.16,col);
    for(const i of [a,a+w-.11]) B(i,.52,back,.11,1.44,.15,trim);
    B(a,1.78,back,w,.1,.16,trim);
  }
  function books(x,y,z,count) {
    for(let i=0;i<count;i++) {
      const a=x+.16*grain(i,1),b=y+i*.15;
      B(a,b,z,1,.15,.62,["wine","jade","plum","steel"][i%4]);
      B(a+.07,b+.036,z-.01,.86,.078,.02,"pearl");
    }
  }
  function shelf(x,z,w,h) {
    B(x,0,z,w,h,.72,"shade");
    for(let b=.24;b<h-.55;b+=.93) {
      B(x,b,z-.12,w,.13,.31,"wood");
      for(let a=.17;a<w-.23;a+=.235) {
        const v=grain(floor(a*10),floor(b*10),floor(x));
        if(v<.11) continue;
        const col=["wine","steel","bark","jade","plum","wood"][floor(v*6)];
        const h=.41+v*.34;
        B(x+a,b+.14,z-.065,.21,h,.14,(u,y,r,f,i,j,d)=>{
          const edge=u<d*.006;
          return [edge?"|":y>h-.08||abs(y-.12)<.025?"-":":",T(col,edge?1.01:.67)];
        });
      }
    }
    for(let a=0;a<w;a+=2) B(x+a,0,z-.18,.13,h,.24,"wood");
    B(x-.12,h,z-.17,w+.24,.23,1,"wood");
  }
  function bed(x,z,col, canopy=false) {
    B(x,0,z,4,.6,5,"bark");
    B(x,.56,z,4,.32,5,"pearl");
    B(x,.82,z,4,.17,3.62,(a,b,r,f)=>{
      if(f!=="top"||r<.14||r>3.24)return ["-",T("pearl",.74)];
      const fold=sin(a*7+r*.48);
      return [a<.18||a>3.82?"|":fold>.5?":":fold<-.4?".":" ",T(col,1.1+.26*fold)];
    });
    B(x,.33,z-.03,4,.55,.1,col);
    B(x,.82,z+4.68,4,1.32,.28,trim);
    for(const a of [x+.24,x+2.14]) B(a,.89,z+3.8,1.6,.27,.74,"pearl");
    for(const a of [x,x+3.82]) for(const b of [z,z+4.8]) {
      B(a,0,b,.18,canopy?4.62:1.37,.2,trim);
      if(canopy) for(let i=0;i<16;i++) {
        const w=.19+1.18*abs(i/16-.38);
        B(a+.1-w/2,.43+i*.25,b,w,.25,.21,col);
      }
    }
    if(canopy) {
      B(x-.25,4.34,z-.2,4.5,.43,5.43,col);
      B(x-.28,4.3,z-.23,4.56,.1,5.49,"oak");
    }
  }
  function cabinet(x,z,w,h=2.4) {
    B(x,0,z,w,h,1.1,"bark");
    B(x-.07,h,z-.06,w+.14,.15,1.22,"wood");
    for(let a=0;a<w-.9;a++) {
      B(x+a+.09,.18,z-.08,.82,h-.31,.1,trim);
      B(x+a+.68,h*.53,z-.15,.13,.15,.1,"oak");
    }
  }
  function clock(x,z) {
    B(x-.7,0,z,1.4,4.34,.81,"bark");
    B(x-.85,4.31,z-.07,1.7,.2,.98,"oak");
    B(x-.49,.46,z-.03,.98,2.16,.1,"night");
    S(x,3.99,z-.08,[" .---. ","(  |  )","(  +/ )"," '---' "],"light");
    S(x,2.55,z-.19,["|","|","|","|","O"],"oak",6);
  }
  function crock(x,y,z,col) {
    B(x-.3,y,z,.6,.54,.49,col);
    B(x-.15,y+.54,z+.1,.3,.3,.3,col);
    B(x-.23,y+.82,z+.04,.46,.09,.4,"oak");
  }
  function bouquet(x,y,z) {
    crock(x,y,z,"jade");
    S(x,y+2,z,[" o  @  o ","@ \\ | / @"," \\ \\|/ / ","  \\ | /  ","   \\|/   "],(i,j)=>j===0||j===1&&i%8===0?"rose":"leaf");
  }
  function tea(x,y,z) {
    crock(x,y,z,"pearl");
    for(const u of [-.84,.84]) S(x+u,y+.28,z-.3,["(_)o","---"],"pearl");
  }
  function stairs(x,z,dir) {
    for(let n=0;n<15;n++) {
      const y=n*.25,a=x+n*.49*dir;
      B(a,0,z,.52,y+.24,2.9,"slate");
      B(a,y+.18,z-.06,.55,.08,3,"pearl");
      B(a,y+.24,z-.06,.12,1,.16,"wood");
      B(a,y+1.18,z-.1,.54,.13,.2,"oak");
    }
  }
  function carpet(x,z,w,l,col) {
    B(x,.01,z,w,.018,l,(a,b,r)=>{
      const u=Math.min(a,w-a,r,l-r);
      return u<.12||abs(u-.5)<.05?["=","oak"]:[u<.5?"-":".",T(col,u<.5?.84:.51)];
    });
  }
  switch(id) {
    case "hall":
      for(const sign of [-1,1]) {
        stairs(sign===1?.32:-.84,8.32,sign);
        for(const z of [4,8,12]) {
          const x=sign*6.6;
          B(x,0,z,.68,height,.68,"steel");
          for(const h of [0,.45,6.4,8.5]) B(x-.16,h,z-.16,1,.3,1,"oak");
        }
      }
      chandelier(-2,5,5.46,1.37);
      for(const x of [-5,5]) { table(x-.55,6,1.1,1.1); bouquet(x,1.22,6.5); }
      break;
    case "library":
      for(const x of [-8,-4,0,4]) shelf(x,13,4,8.5);
      for(const x of [-7,4.4]) for(const z of [5,9]) shelf(x,z,3.6,6.5);
      for(const x of [-7.8,5]) B(x,4,4,2.8,.21,9,trim);
      table(-3,6,5,2);
      for(let a=0;a<4;a++) books(-2.9+a,1.22,6.5,2+a%3*2);
      chair(-.7,8.3); candle(.99,1.22,6.18); chandelier(-2,9,6);
      break;
    case "2f-hall": case "basement-hall":
      for(let z=5;z<end;z+=6) {
        chandelier(0,z,4.16,.51);
        if(below) {
          for(let n=0;n<30;n++) {
            const x=(n-15)*.24;
            B(x,4.93-.125*x*x,z,.25,1.07+.125*x*x,.33,"slate");
          }
        } else {
          table(2.34,z+.24,.94,2);
          crock(2.84,1.22,z+1,"plum");
        }
      }
      break;
    case "dining":
      table(-1.92,3,3.84,9.5);
      B(-.48,1.225,3,.96,.04,9.5,"red");
      for(let n=0;n<5;n++) {
        const z=3.55+n*1.9;
        for(const sign of [-1,1]) {
          const back=sign>0?2.93:-3.09;
          table(sign*2.55-.56,z,1.12,1,.67,"bark");
          B(back,.58,z,.16,1.12,1,"wine");
          B(back,1.67,z,.16,.12,1,"wood");
          S(sign*1.25,1.35,z,["(___)"],"pearl");
        }
        if(n%2===0) candle(0,1.28,z); else tea(0,1.28,z);
      }
      cabinet(3.5,12,4); chandelier(0,8,4.67);
      break;
    case "bath":
      B(-5,.02,3.6,10,.18,8,"steel");
      B(-4.67,.2,4,9.34,.02,7.19,(x,y,z,f,i,j)=>{
        const r=k.field(i*.08,j*1.6);
        return [r>.63?"~":r>.46?"-":" ",blend("pine","ice",r*.84),r>.64?3:0];
      });
      for(const x of [-5.48,4.8]) {
        for(const z of [4,11]) B(x,0,z,.65,height,.65,"steel");
        B(x,.3,11,.71,1.45,.68,"oak");
      }
      for(const x of [-3,3]) {
        B(x,0,11.4,.85,1.4,1,"slate");
        B(x,1.32,10.5,.85,.23,1.41,"steel");
        S(x+.45,1.32,10.45,Array(7).fill("|||"),"ice",5);
      }
      break;
    case "kitchen":
      cabinet(-7.5,12,5,1.35); cabinet(2,12,5,1.35);
      B(-2.4,0,11.5,4.4,5,2.5,"slate");
      B(-1.9,0,11.45,3.4,2.28,.11,"night");
      B(-2.7,2.3,11.18,5,.31,2.7,"steel");
      S(-.2,1.45,11.38,["    (  )   ","  ) ) ( (  "," ( ( ) ) ) "," /#######/ "],"oak",1);
      table(-4,5.5,7,2.25);
      for(const x of [-3.5,-2.45,1.46]) crock(x,1.22,6.12,"wood");
      for(let i=0;i<6;i++) {
        const x=-3+i;
        B(x,4.43,7,.09,2,.12,"wood");
        S(x,4.49,6.96,i%2?["   |   ","   |   ","   |   "," .-+-. ","(  :  )"," \\___/ "]:["  |  ","  |  ","  |  ","  |  ","(   )"," \\_/ "],"oak");
      }
      break;
    case "parlor": case "servant": case "fairymaid":
      carpet(-4,3.5,8,8,fabric);
      for(const x of [-2,0,2]) chair(x,9.4,1,fabric,2);
      chair(id==="parlor"?-2:2,4.75,-1,fabric,1.7);
      table(-2.55,6,5.1,2.6,.94);
      if(id==="servant") {
        B(-2,.94,6.2,4,.03,2.21,"jade");
        for(let a=0;a<14;a++) for(const z of [6.5,8]) B(-1.6+a*.24,.97,z,.19,.22,.14,"pearl");
      } else tea(-.4,.94,7);
      if(id==="parlor") { clock(-5,12); cabinet(3,12,4); bouquet(5.4,2.55,12.27); }
      else if(id==="fairymaid") {
        cabinet(2.4,12,5,3.3);
        for(let i=0;i<7;i++) S(-6+i*.94,4.25,12,[" /| ","[_]"],"pearl");
        for(let i=0;i<6;i++) S(2-i*.76,1.09,6.3+i%2,["<>"],"cyan",2);
      } else shelf(-7,12,5,4.1);
      chandelier(0,7,4.5);
      break;
    case "wc1": case "wc2": case "dressing":
      for(let a=-7.5;a<7;a+=3) cabinet(a,11.8,3,id==="dressing"?3.7:1.01);
      if(id==="dressing") {
        table(-4,6,8,1,.68);
        for(let i=0;i<4;i++) B(-3,.68+i*.16,6,1.83,.14,1,"pearl");
        shelf(4.6,7,3,4);
      } else {
        const s=id==="wc1"?1:-1;
        for(const x of [-5,-2,1]) {
          B(s*x-1,1.7,11.88,2,2.41,.12,"oak");
          B(s*x-.86,1.89,11.85,1.72,2.06,.04,"steel");
          B(s*x-.81,1.19,11.5,1.62,.26,.94,"pearl");
          S(s*x,2.12,11.43,[" .--. "," |  ' ","=o===o="],"ice");
          S(s*x,3.57,11.59,["  // "," //  ","/   /","   / "],"ice");
        }
        for(const z of [4,7,10]) B(5.4*s-1.65,0,z,3.3,3.44,.16,"slate");
      }
      chandelier(0,7,4.68,.57);
      break;
    case "store":
      for(let n=0;n<4;n++) for(const side of [-1,1]) {
        const x=side===1?2.45:-7.26,z=4.7+n*2.26;
        for(let i=0;i<2;i++) for(let j=0;j<1+(i+n+(side+1)/2)%3;j++) {
          const a=x+i*2.2,b=j*1.37;
          B(a,b,z,2.12,1.3,2,"bark");
          for(const y of [b,b+1.18]) B(a,y,z-.05,2.12,.12,2.05,"wood");
          for(const u of [.25,1.75]) B(a+u,b,z-.08,.13,1.3,2.09,"oak");
          S(a+1,b+.97,z-.11,["[===]","| o |","'---'"],"oak");
        }
      }
      chandelier(-.2,8,4.48,.65);
      storeKit(k,100).chest(113,65,38,13,"wood");
      break;
    case "empty": case "empty-2f":
      if(id==="empty") table(3,10,3,1);
      else { carpet(-3,5,7,5,"plum"); cabinet(-7,12,3,1.37); }
      chandelier(0,7,4.45,.6);
      break;
    case "guard":
      table(-4,6,6,2);
      books(-3.48,1.22,6.4,3); candle(1.46,1.22,6.6);
      chair(-1.27,8.1); bed(3,8,"jade");
      for(let i=0;i<4;i++) {
        const x=-6+i*.44;
        B(x,0,12,.1,3.8,.1,"wood"); S(x,4.23,12,["^","V"],"ice");
      }
      break;
    default: {
      const left=is("akomamroom","sakiyama-room");
      const royal=id==="remilia-room", study=is("patchroom","akomamroom");
      carpet(-4,3.5,8,8,royal?"red":fabric);
      bed(left?-6.5:2,7.8,royal?"red":study?"violet":"steel",royal||id==="patchroom");
      const x=left?1:-5.7;
      if(study) {
        shelf(x-1,12,6,5.19);
        if(!left) shelf(4,12,4,4.8);
        for(let i=0;i<4;i++) books(x+i*.98,0,8,4+(i*7)%9);
      } else {
        cabinet(x,12,4,1.64);
        if(id==="sakiyama-room") clock(6,10.5);
      }
      table(x,5.23,4.12,1.97);
      if(study) books(x+.3,1.22,5.74,6); else tea(x+1.5,1.22,6);
      candle(x+3.42,1.22,5.8);
      chair(x+2,7.21);
      if(id==="cellar-bed") chandelier(-1,9,4.42,.73);
      if(royal) {
        chandelier(0,7,4.98);
        bouquet(x+1.34,1.78,12.5);
        for(const z of [6.9,11.63]) {
          table(6.54,z,1,1);
          candle(7,1.22,z+.42);
        }
      }
      break;
    }
  }
}

// The wine vault is seen from the bottling bench. Head hoops face
// the viewer, with an unbroken aisle under the keyed stone arch.
function vault(k) {
  const {room,post,lamp,beam}=storeKit(k,109,"slate");
  const {text:S,put:P,stamp:D,line:L,tone:T,fill:F}=k;
  room(38,173,45,5);
  for(const d of [-1,1]){
    post(105+30*d,19,27,"steel",5);
    for(let i=0;i<32;i++){
      const y=5+Math.round(15*(1-Math.sqrt(1-i*i/1024)));
      for(let j=0;j<4;j++)P(107+d*i,y+j,j===0||j===3?"_":i%7?":":"|",T("steel",j===0?.87:.64));
    }
    D(105+d*6,33,[".---.","| O |","'---'"],"oak");
  }
  L(107,22,107,44,"slate");lamp(107,11);
  function cask(x,y,r) {
    for(let j=-r;j<=r;j++){
      const w=Math.round(r*1.55*Math.sqrt(1-(j/(r+.2))**2));
      for(let i=-w;i<=w;i++){
        const edge=Math.abs(i)>w-2||Math.abs(j)===r;
        P(x+i,y+j,edge?Math.abs(j)>r*.72?"=":j===0?"|":i*j>0?"/":"\\":i%5===0?"|":i<0?":":".",
          T(edge?"steel":"wood",.91-j/r*.17-i/(r*6)));
      }
    }
    S(x-3,y,"--(o)--","oak");
    D(x-2,y+Math.round(r*.6),["[=o=]","  v  "],"light");
  }
  for(const [x,y,r,dx] of [[5,19,8,28],[143,17,7,25]]) {
    for(let j=0;j<2;j++){
      const row=y+j*(2*r+6);
      for(let i=0;i<2;i++)cask(x+dx*i+Math.floor(dx/2),row,r);
      beam(x,row+r+1,dx*2+5,"wood");
    }
  }
  for(const x of [14,75])post(x,55,11,"wood");
  F(10,49,72,9,".","bark");beam(10,57,72,"wood");
  for(const [x,col] of [[16,"jade"],[30,"steel"],[47,"wine"]])D(x,43,[
    "  [==]  ","  |::|  ","  |::|  "," /    \\ ","| '  ::|","| [**] |","| '--' |","|   .::|","'------'"
  ],col);
  D(61,48,["\\~~~~~/"," '._.' ","   |   ","   |   "," __|__ "],"rose");
  cask(157,54,12);
}
