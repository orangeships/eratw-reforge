// Drafting tools. Top planes are projected from a front baseline.
// Keeping one silhouette for the visible print and the weather cutout
// lets a cup, curtain or crossing rail erase the view behind it.
import { storeKit } from "./storeroom-furniture.mjs";
import { paint } from "./shrine/plates.mjs";

export function inks(extra={}) {
  const hex={
    night:"22304a",slate:"475d76",steel:"829db3",ice:"cfe6ec",cyan:"70caca",
    shade:"422f32",bark:"775348",wood:"b58257",oak:"e7b976",light:"ffe1a2",
    red:"d96d45",wine:"8f433f",plum:"935b82",pearl:"ffddcb",rose:"efa58d",
    pine:"204745",jade:"3a8475",leaf:"8cad6c",mint:"94d5bc",violet:"746ca3",
    ...extra
  };
  return Object.fromEntries(Object.entries(hex).map(([name,value])=>[name,value.match(/../g).map(pair=>parseInt(pair,16))]));
}
// Keep the edges of streams and most pond reflections on the stationary
// layer. Change motion tags only, leaving the complete still intact.
function steadyWater({g, grain}) {
  const {t, W} = g;
  let surface = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === 3 || t[i] === 4) surface++;
    if (t[i] !== 5) continue;
    let end = i + 1;
    while (end % W && t[end] === 5) end++;
    const core = (i + end) >> 1;
    for (let j = i; j < end; j++) if (j !== core) t[j] = 0;
    i = end - 1;
  }
  // Small reflections (e.g. a cup) keep every animated mark.
  if (surface <= 52) return;
  const keep = Math.max(.23, 52 / surface);
  for (let i = 0; i < t.length; i++) {
    if ((t[i] === 3 || t[i] === 4) && grain(i % W, Math.floor(i / W), 113) > keep) t[i] = 0;
  }
}

export function paintScene(id, draw, palette) {
  const art = paint(id, undefined, (key, tools) => {
    draw(key, tools);
    steadyWater(tools);
  }, palette);
  // Thin large steam plumes without changing the position or timing of individual wisps.
  if (art.sways.length > 60) {
    art.sways = art.sways.filter((_, i) => i % 3 === 0 || i % 6 === 5);
  }
  return art;
}

export function plate(id,fn,palette=inks(),open=false) {
  return [id,id,key=>{
    const art=paintScene(key,fn,palette);
    if(open)art.weatherWindows=[[0,0,199,71]];
    return art;
  }];
}

const {abs,round:R,cos,sin,sqrt,PI,max,min,floor}=Math;
export function studio(k,vx=105,trim="wood",wall="slate"){
  const {g,put:P,text:S,stamp:D,line:L,stroke:U,tone:T,blend:M,fill:F,grain:noise,field,windowSpan}=k;
  const kit=storeKit(k,vx,trim);
  const {beam,post,ash}=kit;
  const strip=(x,y,n,c,ch="-",tag=0)=>n>0&&S(x,y,ch.repeat(n),c,tag);
  const centre=(x,y,str,c,tag=0)=>S(x-floor(str.length/2),y,str,c,tag);
  const bright=M(trim,"light",.61),dim=T(trim,.49);
  function slat(x,y,w,h,c,step=8) {
    for(let i=0;i<w;i++)for(let j=0;j<h;j++){
      const v=i%step,t=.68+.18*cos(i*.06)+.16*sin(j*.21+i*.16);
      const ch=v===0?"|":v===1||v===step-2?":":v===3&&cos(j*.18+i*.32)>-.3?"'":" ";
      P(x+i,y+j,ch,T(c,(v===0?1:v===1?.59:.39)*t));
    }
  }
  // Sight line at eye. Spacing falls away towards the back of the room.
  function ground(foot,eye,type="boards",c=wall) {
    F(0,foot,200,72-foot);
    for(let y=foot;y<72;y++){
      const scale=(y-eye)/(foot-eye);
      for(let x=0;x<200;x++){
        const z=(x-vx)/scale, depth=(1-1/scale)*(foot-eye);
        const width=type==="boards"?14:type==="mats"?37:22;
        const a=(z+400*width)%width, edge=abs(z)<4?"|":z<0?"/":"\\";
        const band=type==="tiles"?6:type==="mats"?9:21;
        const dist=(depth+(type==="boards"?floor(z/width)*6.4:0)+100*band)%band;
        const ray=a<max(.66,abs(z)/(foot-eye)/1.45)/scale;
        const joint=dist<.75/scale/scale;
        if(ray||joint)P(x,y,joint?"-":edge,T(c,(type==="mats"?1.1:.84)*(1.13-scale*.2)));
        else if(type==="mats"&&floor(z/width)%2===0&&y%3===0&&a>2&&a<width-3)
          P(x,y,".",T(c,.45));
        else if(type==="boards"&&a>3&&a<4.1&&field(z*.2,depth*.23,9)>.54)
          P(x,y,"'",T(c,.5));
      }
    }
  }
  // Return walls, recessed ceiling, a darker skirting board and the threshold.
  function shell({l=26,r=176,foot=45,top=7,eye=27,type="boards",panel=12,base=true}={}){
    ground(foot,eye,type);
    if(panel)slat(l,top,r-l,foot-top,T(wall,.73),panel);
    for(const x of [l,r]){
      const side=x===l?-1:1;
      for(let i=0;i<=max(l,199-r);i++){
        const q=i/abs(x-vx);
        const u=x+side*i,a=R(top+q*(top-eye)),b=R(foot+q*(foot-eye));
        for(let y=a;y<=b;y++){
          const seam=(y-a)/(b-a),v=i%10===2||i%10===3;
          const ch=y===b||y===a?"-":y===b-1?"=":y===b-3?"-":abs(seam-.76)<.01?"-":v?"|":" ";
          P(u,y,ch,T(trim,(ch==="-"?.55:v?.36:.29)*(.82+.16*sin(i*.3))));
        }
      }
      post(x-2,top-1,foot-top+2,T(ash,.85),5);
    }
    for(let i=l+15;i<r;i+=24){
      const t=(eye+3)/(eye-top);
      L(i,top-1,vx+(i-vx)*t,-3,T(wall,.77));
    }
    beam(l-3,top-2,r-l+7,T(ash,.88));
    if(base)beam(l,foot-2,r-l+1,T(ash,.68));
    for(const j of [1,3])strip(0,j,200,j===1?T(ash,.57):T(wall,.63),j===1?"_":"-");
  }
  // Right/left edge of an arch, circle or eight-sided frame for this row.
  function bounds(w,h,j,shape){
    const a=abs(2*(j+.5)/h-1);
    if(shape==="round")return R(.5*w*(1-sqrt(1-a*a)));
    if(shape==="oct")return max(0,R((a-.53)*min(h*.78,w*.38)));
    if(shape==="arch"){
      const b=max(0,1-(j+.5)/min(w*.265,h*.57));
      return R(.5*w*(1-sqrt(1-b*b)));
    }
    return 0;
  }
  function view(x,y,w,h,shape,scenery,options={}){
    const {c=ash,weather=true,bars=0,rail=false,lip=true}=options;
    // A separate small eye-level view. Never let ridges, eaves or branches
    // run across the frame when a round opening narrows near its top.
    const v={c:g.c.slice(),f:g.f.slice(),t:g.t.slice()};
    F(x,y,w,h);
    scenery(x,y,w,h);
    const gap=j=>bounds(w,h,j,shape),b=y+h-1;
    for(let j=0;j<72;j++){
      const off=j-y,m=off>=0&&off<h?gap(off):w;
      if(weather&&m<w/2)windowSpan(max(0,x+m),j,min(200,x+w-m)-max(0,x+m));
      for(let i=0;i<200;i++){
        if(i>=x+m&&i<x+w-m)continue;
        const n=j*200+i;
        g.c[n]=v.c[n];g.f[n]=v.f[n];g.t[n]=v.t[n];
      }
    }
    // Bar spacing belongs to the frame. A tall arch has an uninterrupted crown.
    for(let j=0;j<h;j++){
      const m=gap(j);
      if(bars>0&&j>=floor(h*.26)){
        for(let i=bars;i<w;i+=bars)if(i>=m&&i<w-m)P(x+i,y+j,"|",T(c,.85));
        if(j===floor(h*.26))strip(x+m,y+j,w-2*m,c);
      }
      const curved=shape==="round"||shape==="arch";
      for(const side of [-1,1]){
        const a=side<0?x+m-1:x+w-m;
        const prev=j===0&&curved?floor(w/2):j?gap(j-1):m;
        const next=j===h-1&&shape==="round"?floor(w/2):j<h-1?gap(j+1):m;
        const s=max(prev,next)-m;
        const edge=abs(next-prev)<1?"|":(next<prev)===(side<0)?"/":"\\";
        if(s>1)strip(a+(side<0?0:1-s),y+j,s,T(c,1.26),"_");
        P(a,y+j,edge,T(c,side<0?1.22:.92));
        P(a+side,y+j,edge,T(c,.51));
      }
    }
    if(shape!=="round"&&shape!=="arch"){
      const a=gap(0);
      strip(x+a-2,y-1,w-2*a+4,c,"=");
      strip(x+a-2,y-2,w-2*a+4,T(c,.73),"_");
    }
    if(lip&&shape!=="round")beam(x+gap(h-1)-4,b+1,w-2*gap(h-1)+8,T(c,.85));
    if(rail)balcony(x,b-5,w,6);
  }
  function balcony(x,y,w,h,c=ash){
    for(let a=x+4;a<x+w;a+=15){
      F(a-1,y+1,3,h,"|",T(c,.47));
      L(a-1,y+1,a-1,y+h,c);S(a-1,y-1,"_o_",c);
    }
    strip(x,y,w,T(c,1.17),"_");strip(x,y+1,w,T(c,.73),"=");
    strip(x,y+h,w,T(c,.8));
  }
  function board(x,y,w,depth,c=ash,recede=1,dx=0,kind="wood"){
    for(let j=depth;j>=0;j--){
      const a=R(x+recede*j+dx*j/depth),n=w-2*R(recede*j);
      for(let i=0;i<n;i++){
        const edge=i===0||i===n-1,across=j===0||j===depth;
        let ch=edge?(i===0?"/":"\\"):across?"_":" ";
        const gleam=.96+.14*cos(i*.13+j*.38);
        if(!edge&&!across){
          if(kind==="mat")ch=j===2||j===depth-2||i===3||i===n-4?"-":j%3===1?".":" ";
          else if(kind==="wood")ch=j%4===2&&i>3&&i<n-4&&sin(i*.19-j)>.1?"-":j%2===1?".":" ";
          else if(kind==="stone")ch=i%12<1?"/":j%3===0?".":" ";
        }
        P(a+i,y-j,ch,T(c,gleam*(across?1.08:edge?.92:ch==="-"?.54:.48)));
      }
    }
    return y-depth;
  }
  function desk(x,y,w,h=9,c=trim,depth=7){
    for(const a of [x+depth+4,x+w-depth-7])post(a,y-depth+1,h-1,T(c,.53),3);
    for(const a of [x+3,x+w-8])post(a,y,h,c,5);
    board(x,y,w,depth,c);
    strip(x,y+1,w,T(c,1.15),"=");strip(x+1,y+2,w-2,T(c,.57),"-");
    for(const a of [x+2,x+w-10])S(a,y+2,"[o===o]",T(c,.93));
  }
  function rug(x,y,w,h,c,pattern="line",skew=0){
    board(x,y,w,h,c,1,skew,"mat");
    if(pattern==="line")return;
    for(let j=0;j<h;j++){
      const left=x+R(j+j*skew/h),right=left+w-2*j-1;
      for(const side of [left+4,right-4])P(side,y-j,j%4===1?"+":":",T(c,1.33));
      if(j===floor(h/2)){
        const a=R((left+right)*.5);
        for(let i=-1;i<=1;i++)D(a+i*17-4,y-j-1,["  .---.  ","<  <*>  >","  '---'  "],[T(c,.89),M(c,"light",.38),T(c,.89)]);
      }
    }
  }
  function cushion(x,y,w,c=trim,h=5){
    for(let j=0;j<h;j++){
      const a=R((h-j)*.65),n=w-2*a;
      for(let i=0;i<n;i++){
        const end=i===0||i===n-1;
        const ch=end?i===0?"/":"\\":j===0?"_":j===h-1?"=":j===h-2?"-":i<4||i>n-5?":":".";
        P(x+a+i,y+j-h,ch,T(c,(end||j===0||j===h-1?1.17:j===h-2?.81:.56)*(.96+.17*sin(i*.16))));
      }
    }
    strip(x+2,y,w-4,T(c,.72),"-");
    for(const a of [x,x+w-1])P(a,y-1,"o",M(c,"light",.46));
  }
  // A vessel is described by successive cross sections. Its highlight
  // follows the shoulder. Mouth and foot meet the first and last row.
  function vessel(x,y,profile,c="ice",band,glazed=true){
    const h=profile.length;
    for(let j=0;j<h;j++){
      const a=profile[j],prev=profile[j-1]??a,b=profile[j+1]??a;
      const delta=b-prev;
      for(let i=-a;i<=a;i++){
        const v=i/a,e=abs(i)===a,lit=1-abs(v+.48);
        const ch=e?(delta===0?"|":delta>0===(i<0)?"/":"\\"):j===0||j===h-1?"_":
          j===band?"=":j===band+1&&i%4===0?"o":lit>.87&&glazed?j<.4*h?"'":":":v>.5?":":lit>.6?".":" ";
        const gain=(e?1.14:j===0||j===h-1?1:j===band?1:lit>.87?1.45:.69)*(.93-.14*j/h+.13*cos(v+1));
        P(x+i,y-h+j,ch,T(j===band?"oak":c,gain));
      }
    }
    const neck=profile[0];
    centre(x,y-h,"."+"-".repeat(neck*2-1)+".",M(c,"ice",.25));
    strip(x-profile.at(-1)+1,y-1,2*profile.at(-1)-1,c,"=");
  }
  function tea(x,y,c="mint",cups=1){
    const u=M(c,"ice",.41),a=T(c,.78);
    D(x-12,y-8,[
       "           _o_       ",
       "        __/===\\__    ",
       "  __   /---------.--. ",
       "  \\ '-/ .       : \\  \\",
       "   \\ |  :   <>    |  /",
       "    '|  '      :  |-' ",
       "      \\_.      ._/    ",
       "        '======'      "
    ],[bright,u,c,u,c,c,a,c]);
    for(let i=0;i<cups;i++){
      const b=x+20+i*12,j=y+(i%2);
      D(b-5,j-4,[" .-------. "," \\ .   : / ","  '.___.'  ","'---------'"],[u,c,c,T(c,.72)]);
    }
    k.mist(x-7,y-9,6);
  }
  function shield(x,y,w,h,c=trim,glow=false){
    F(x,y,w,h);
    for(let i=0;i<w;i++)for(let j=0;j<h;j++){
      const a=i===0||i===w-1||i%9===0,b=j===0||j===h-1||j%6===0;
      let v=field(i/18,j/11,2);
      const ch=a&&b?"+":a?"|":b?"-":glow?(v>.6?"*":"#"):i%5===0?":":".";
      P(x+i,y+j,ch,(a||b)?T(c,.88):glow?T(M("wood","light",v*.76),.58+.32*sin(PI*i/w)):T(wall,.53+v*.47));
    }
    for(const i of [0,w-1])post(x+i-1,y,h,c,3);
    strip(x-1,y-1,w+2,T(c,1.17),"=");
    strip(x-1,y+h,w+2,T(c,.94),"_");
  }
  function lantern(x,y,c="oak",shape="long",hook=0){
    const a=shape==="square"?[5,5,5,5,5,5,5,5]:shape==="orb"?[3,5,7,8,8,8,8,7,5,3]:[3,4,5,5,5,5,5,5,5,4,3];
    L(x,hook,x,y,T(c,.69));
    centre(x,y-1,"_o_",bright);
    for(let j=0;j<a.length;j++){
      const w=a[j],rim=j===0||j===a.length-1,rail=j===2||j===a.length-3;
      for(let i=-w;i<=w;i++){
        const end=abs(i)===w,hot=abs(i)<=w*.54;
        P(x+i,y+j,rim?"=":end?"|":rail?"-":hot?"#":Math.abs(i)===w-1?":":"*",
          rim||end?T(trim,1.18):rail?T(c,.8):M(c,"light",1-abs(i)/w),!rim&&!end&&!rail&&hot?1:0);
      }
    }
    D(x-1,y+a.length,[" V "," : "," v "],c);
  }
  function stems(x,y,c="leaf",dir=1){
    for(const [dx,dy,s] of [[-12,-10,-1],[-4,-15,1],[13,-12,1],[4,-19,-1],[10,-6,1]]){
      const a=x+dx*dir,b=y+dy;
      const mx=x+R(dx*dir*.29),my=y+R(dy*.63);
      U([[x,y],[mx,my],[a,b]],T(c,.86));
      for(const j of [0,5]){
        const u=j?mx:a, z=j?my:b,d=s*(j===0?1:-1)*dir;
        for(let i=0;i<8;i++){
          const v=R(sin(i*PI/7)*1.4),p=z-R(i*.42);
          P(u+i*d,p,d===1?"/":"\\",T(c,.9));
          if(v){
            P(u+i*d,p-1,"'",T(c,1.29));
            P(u+i*d,p+1,":",T(c,.61));
          }
        }
      }
    }
  }
  function planter(x,y,c="jade",leaves="leaf"){
    stems(x,y-8,leaves);
    vessel(x,y,[9,9,8,8,7,7,6,6],c,1);
  }
  return {...kit,strip,centre,slat,ground,shell,view,balcony,board,desk,rug,cushion,vessel,tea,
    shield,lantern,stems,planter,bright,dim};
}


