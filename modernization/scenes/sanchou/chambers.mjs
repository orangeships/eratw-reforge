import { mountainView } from "../sanroku/mountain-view.mjs";
import { furnish } from "./furnishings.mjs";

// Looking down from a beam, along a threshold or across a low table.
// The ceiling runs higher in the sanctuary and the two reception halls.
export const views = {
  807:[-1.1,4.18,0,.14,18], 808:[3.8,3.7,0,-.39,22], 809:[-3,3,-1,.23,25],
  810:[4,2.91,1,-.44,32], 812:[-1.2,1.6,-1,.11,40], 816:[-2.4,2.6,0,.22,32],
  817:[-5,2.5,-1,.44,30], 818:[4,2.7,1,-.4,31], 819:[-.6,3.8,0,.1,23],
  820:[3,2.3,1,-.25,35], 821:[-3,2.3,-1,.31,36], 822:[-5,3.2,1,.45,28],
  823:[5,1.5,0,-.41,39], 824:[-2,2.1,1,.2,33], 825:[4.8,3.8,0,-.42,24],
  826:[2,1.9,0,-.19,38],
  834:[3.4,3,-1,-.29,28], 835:[-5,2.8,1,.46,31], 836:[4,3.8,-1,-.37,22],
  837:[-2,3.1,0,.18,27], 838:[5,2.5,0,-.45,35], 839:[-4,1.6,0,.34,39],
  840:[3,2.7,0,-.23,32], 841:[-5,3,.5,.48,29],
  851:[-.6,2.2,-1,.12,34], 852:[-4,4,-.4,.35,19], 853:[5,2.7,1,-.46,33],
  860:[2,2.6,-1,-.25,31], 861:[3,2.2,-1,-.18,36], 862:[-3.8,3.7,-1,.41,23],
  863:[1.2,3.8,.8,-.15,23], 864:[2.2,2.5,1,-.2,31], 865:[3.9,2.9,0,-.41,31],
  866:[-.9,2.4,-1,.12,32], 868:[-1.4,3,0,.13,29], 869:[-4.6,3.2,-1,.43,26],
  870:[4,3.9,-1,-.35,21], 871:[5,3.2,1,-.46,27], 872:[-3,2.5,0,.21,33],
  873:[3,3.6,-1,-.27,23],
};
export function chambers(id,k) {
  const cam=views[id], v=mountainView(k,cam), {solid:B,stamp:S,cell,project}=v;
  const {tone:T,blend,grain,field}=k, {abs,sin,cos,round,floor}=Math;
  const has=(...ids)=>ids.includes(id);
  const loft=id>=830&&id<=842, manor=id>=860, hut=has(807,808,809,810,851,852,853);
  const passage=has(816,826,860,868), wet=has(824,825,837,864,866,870);
  const wide=has(812,835,861), stone=wet||has(821,834,822,836,863);
  const half=passage?3.8:8,end=passage?33:14,height=wide?8:6.3;
  const trim=loft?"oak":manor?"wood":hut?"bark":"wood";
  const accent=wet?"cyan":loft?"violet":manor?"steel":hut?"leaf":"jade";
  const mat=loft?"plum":manor?"slate":hut?"bark":"jade";
  const side=cam[0]>0?-1:1;
  const seam=(x,r)=>abs(x-r*round(x/r));
  B(-half,-.28,-2,2*half,.28,end+2,(x,y,z,f,i,j,d)=>{
    const u=x-half,a=z-2;
    const edge=seam(u,stone?1.6:passage||hut?1.58:3.4)<d*.005;
    // Half a projected row, keeping distant seams visible at a low eye height.
    const thickness=Math.min(.17,.006*d*d/cam[1]);
    const cross=seam(a+(floor(u/1.6)%2)*.8,1.6)<thickness;
    const joint=stone?cross:!passage&&!hut&&seam(a,3.4)<thickness;
    const col=stone?"slate":hut?"wood":passage?"wood":mat;
    const light=.52+.3*cos(u*1.4)+.16*sin(a*2.4);
    if(joint||edge) return [joint?"-":v.floorSeam(u),T(col,.87+.38*light)];
    if(manor&&passage&&abs(abs(u)-1.72)<.04)return ["|","oak"];
    return [" ","night"];
  });
  B(-half,height,-2,half*2,.25,end+2,()=>[" ","night"]);
  const glass=(u,b,width,roundFrame,skyHigh,offset)=>{
    const lower=wet?2.3:passage?.58:1.15, top=height-1.16;
    const a=u-width/2, h=b-(lower+top)/2;
    const border=roundFrame?Math.hypot(a/(width*.43),h/((top-lower)*.5))-1
      :Math.max(.32-u,u-width+.32,lower-b,b-top);
    if(border>.14) return;
    if(border>0) return [roundFrame?"o":abs(a)>width/2-.33?"|":"=","oak"];
    if(!roundFrame && (seam(a,manor?.98:1.42)<.048||abs(h-.88)<.06||abs(h+.95)<.05))
      return [abs(h)>.82?"-":"|",T(trim,1.16)];
    const t=u+offset;
    const ridge=lower+.24+(top-lower)*(.08+.39*field(t*.69,id))+sin(t*4)*.1;
    const moon=skyHigh && ((a-.63)**2+(h-.47)**2)<.136;
    const lit=ridge-b;
    if(moon) return ["#","light",0,true];
    if(lit>0) return [lit<.13?"_":lit<.32?".":" ",blend(loft?"violet":"steel","pine",lit/1.5),0,true];
    const star=grain(round(t*10),round(b*6),id)>.989;
    return [star?"+":" ",star?"ice":"night",star?2:0,true];
  };
  function panels(type,w,offset,sideWall=false,skyHigh=false) {
    return (a,b,r,f,i,j,d)=>{
      const u=sideWall?r:a;
      if(type==="window"||type==="moon") {
        const pane=glass(u,b,w,type==="moon",skyHigh,offset);
        if(pane) return pane;
      }
      if(type==="door" && b<height-1.25) {
        if(abs(u-w*.5)<.09||abs(u-.35)<.08||abs(u-w+.35)<.08) return ["|",trim];
        if(abs(abs(u-w*.5)-.33)<.12 && abs(b-1.76)<.2) return ["o","oak"];
        if(b<.95) return [b>.76?"-":" ",T(trim,.63)];
        const joint=seam(u,1.34)<.04||seam(b,1.72)<.06;
        return [joint?seam(u,1.34)<.04?"|":"-":" ",T(loft?"pearl":"oak",.56)];
      }
      if(type==="slats") return [seam(u,1.44)<.04?"|":" ",T(trim,.6)];
      return [" ","night"];
    };
  }
  const alcove=has(812,817,821,834,835,861,871);
  const bays=passage?1:3;
  for(let n=0;n<bays;n++) {
    const w=2*half/bays,x=-half+w*n;
    const center=passage||n===1;
    const windowSide=n===(side>0?2:0);
    const type=passage?id===826?"door":"window":center?
      alcove?"slats":wet||has(818,819,838,840,862,873)?"moon":"window"
      :windowSide||wide||wet?"window":"door";
    B(x,0,end,w,height,.22,panels(type,w,x,false,alcove?windowSide:center));
    B(x-.17,0,end-.25,.34,height,.34,trim);
    if(type==="window"||type==="moon") B(x+.21,wet?2.15:.96,end-.26,w-.42,.15,.3,trim);
  }
  for(const h of [0,height-1.24,height-.4]) B(-half,h,end-.39,half*2,.27,.42,trim);
  for(let z=end;z>0;z-=4) {
    B(-half,height-.39,z-.17,half*2,.4,.34,trim);
    for(const s of [-1,1]) {
      const x=s*half,inner=x-(s>0?.4:0);
      const type=passage?s===side&&id!==826?"window":"door":
        s===side&&z>5?loft||id===873?"moon":"window":hut?"slats":"wall";
      B(x-(s<0?.2:0),0,z-4,.2,height,4,panels(type,4,z-4,true));
      B(inner,0,z-.25,.4,height,.43,trim);
      for(const h of [0,height-1.25,height-.3]) {
        B(inner,h,z-4,.4,.28,4,trim);
        B(inner-.14,h+.25,z-.39,.67,.24,.72,trim);
      }
    }
  }
  function lantern(x,h,z) {
    const [a,b,d]=project(x,h,z);
    const r=Math.max(2,round(42/d)), tall=round(r*1.38);
    for(let j=0;j<b;j++) cell(a,j,d,"|","wood");
    for(let j=0;j<=tall;j++) {
      const edge=!j||j===tall;
      for(let i=-r;i<=r;i++) {
        if(abs(i)===r&&edge) continue;
        const frame=edge||abs(i)===r||i===0;
        cell(a+i,b+j,d,edge?"=":frame?"|":j%3===1?"-":"#",frame?"oak":T("light",1-.33*abs(i)/r),frame?0:1);
      }
    }
    cell(a,b+tall+1,d,"v","oak");
  }
  if(passage) {
    for(let z=7;z<end;z+=6) lantern(0,4.84,z);
    for(let z=4;z<end;z+=4) {
      B(side>0?half-.63:-half,.85,z,.63,.15,4,"wood");
      if(id===868 || id===816) B(side>0?half-.51:-half,.37,z,.46,.1,4,"oak");
    }
  } else {
    lantern(-side*3.8,wide?5.54:4.78,10.5);
    if(wide||has(835,819,862)) lantern(side*3.8,wide?5.54:4.78,10.5);
  }
  furnish(id,k,v,{trim,accent,loft,manor,side,passage});
}
