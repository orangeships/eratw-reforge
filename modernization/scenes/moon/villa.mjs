// Timber joinery, paper and apertures. Geometry in cells; z is the rear sill.
// Weather travels through genuinely open cells only. A wall, sash, binding, prop,
// or opaque stamp painted after the view occludes precipitation at the same depth.
import {paintScene} from "../studio.mjs";
import {storeKit} from "../storeroom-furniture.mjs";
import {sky} from "./sky.mjs";
import {orchard} from "./peach.mjs";
import {palette} from "./palette.mjs";
const {abs,sin,cos,round:r,floor,sqrt,max,min,PI,exp}=Math;
const clamp=(x,a,b)=>max(a,min(x,b));

export function villa(k,vx=104,wood="wood",vy=28){
  const {g:grid,put:p,text:s,fill,stamp:d,stroke:u,line:l,grain:g,field:f,tone:t,blend:m,windowSpan}=k;
  const kit=storeKit(k,vx,wood);
  const {beam,post,ash}=kit;
  const cedar=m("tide",wood,.48);
  function floorboards(z=44,kind="mat"){
    const mats=kind==="mat",stone=kind==="stone",gap=mats?31:stone?17:12;
    for(let y=z+1;y<=71;y++){
      const depth=(y-vy)/(z-vy);
      const v=(y-z)/depth;
      const cross=(y===z+1||mats&&[8,21].includes(y-z)||!mats&&[4,10,21].includes(y-z));
      for(let x=0;x<200;x++){
        const a=(x-vx)/depth,ix=floor(a/gap);
        const joint=abs(a-r(a/gap)*gap)<.55/depth;
        const local=a-ix*gap,vert=(ix%2===0)===(y-z>8&&y-z<21);
        const near=min(1.09,.73+.34*v/10);
        const light=.71+.26*sin(x*.026+.32);
        let ch=" ";
        if(cross&&(mats||stone||(y+ix*17)%3===0))ch="-";
        else if(joint)ch=abs(a)<9?"|":a<0?"/":"\\";
        else if(mats){
          if(vert&&r(local)%5===0&&r(y+ix*2)%6<3)ch=":";
          if(!vert&&y%4===0&&r(a+1000+ix*2)%8<4)ch=".";
        }else if(!stone&&r(local)%6===3&&r(y+ix*4+78)%12<4)ch="'";
        else if(stone&&f(x/5,y/3,41)>.82)ch=".";
        const c=mats?m("tide","jade",.32):stone?"steel":ash;
        p(x,y,ch,t(c,(ch==="-"||joint?1:.48)*near*light));
      }
    }
  }
  function stage(x0=20,x1=174,z=44,y0=7,kind="mat"){
    for(let x=x0;x<=x1;x++){
      const face=(x-x0)%22,glow=.56+.43*exp(-(((x-vx)/60)**2));
      for(let y=y0;y<=z;y++){
        const q=f(x/12,y/9,5);
        const ch=face===0?"|":face===1?":":q>.66?x%3===0?"'":".":q<.31&&x%3===0?":":" ";
        p(x,y,ch,t(cedar,glow*(face===0?.87:.36)));
      }
    }
    floorboards(z,kind);
    for(const [a,dir] of [[x0,-1],[x1,1]]){
      const edge=dir<0?-1:200;
      const rise=(edge-a)/(a-vx),yT=y0+rise*(y0-vy),yB=z+rise*(z-vy);
      for(let x=a;x!==edge&&x>=0&&x<200;x+=dir){
        const distance=(x-a)/(a-vx);
        const lo=r(z+distance*(z-vy)),hi=r(y0+distance*(y0-vy));
        for(let y=hi;y<=lo;y++)p(x,y,x%8===0?"|":x%5===0?":":" ",t(cedar,.42));
      }
      if((dir<0&&a>0)||(dir>0&&a<200)){
        for(let i=0;i<3;i++){
          l(a,y0+i,edge,yT+i,t(ash,.62));
          l(a,z-i,edge,yB-i,t(ash,.65));
        }
        if(abs(a-edge)>21){
          const offset=r(abs(a-edge)*.67),ratio=offset/abs(a-vx),y=r(y0+(y0-vy)*ratio);
          post(a+dir*offset-2,y,r(z+(z-vy)*ratio)-y+1,t(ash,.66));
        }
      }
    }
    for(let x=x0+16;x<x1;x+=24)l(x,y0-1,vx+(x-vx)*(vy+1)/(vy-y0),-1,t(cedar,.8));
    if(y0>6)s(0,2,"-".repeat(200),t("tide",.61));
    beam(x0-2,y0-2,x1-x0+5,ash);
    beam(x0-2,z-2,x1-x0+5,t(ash,.86));
    for(const x of [x0-1,x1-2])post(x,y0,z-y0+1,t(ash,.85));
  }
  function shoji(x,y,w,h,c="steel",bright=false,panes=4){
    const bar=t(wood,.79),pitch=w/panes;
    for(let v=0;v<h;v++)for(let i=0;i<w;i++){
      const dx=abs(i-r(i/pitch)*pitch);
      const frame=dx<.77||i===w-1||v===h-1||v===0;
      const ledge=v%7===0||v===h-4;
      const q=f((x+i)/9,(y+v)/12,11);
      const light=exp(-(((i-w*.38)/(.48*w))**2+((v-h*.57)/(.46*h))**2));
      const ch=frame?i===0||i===w-1||dx<1?"|":"=":ledge?"-":bright&&light>.32?light>.71?"#":"*":q>.59?":":light>.51?".":i%4===0?"'":" ";
      const color=frame?bar:ledge?cedar:t(c,(.29+.45*light+.21*q)*(bright?.86:.71));
      p(x+i,y+v,ch,color,bright&&ch==="#"&&g(i,v)<.35?6:0);
    }
    s(x-1,y+h,"=".repeat(w+2),ash);
    if(w>26){
      for(const j of [r(x+w/2)-3,r(x+w/2)+2])p(j,y+r(h*.68),"o","brass");
    }
  }
  // Each view is painted in a local, same-grid buffer. The shape below controls
  // BOTH the visible vista and the rain aperture. No character changes outside it.
  function view(x,y,w,h,shape="arch",scene="town",bars=0,offset=0){
    const roll=paintScene("moon-view",(_,q)=>{
      const {stars,earth,water,roof,tower,ridge,mirror}=sky(q);
      const {tree}=orchard(q);
      const bottom=y+h-1,horizon=y+r(h*.72),cx=x+r(w*(.45+.1*offset));
      stars(y+h,155,26+offset);
      if(scene==="sea"||scene==="sea-night"){
        if(scene==="sea-night")earth(cx,y+r(h*.31),min(5,r(h*.17)));
        ridge(horizon,6,"slate",5);water(horizon+1,[[cx,5,"ice",.82]]);
        tower(x+w-6,horizon,6,2,.52);
      }else if(scene==="peach"||scene==="garden"){
        ridge(bottom,6,"slate",3);
        const a=x+r(w*.72);
        if(scene==="garden"){
          tower(a,horizon,7,2,.53);
          water(horizon+1,[[a,5,"oak",.57]]);mirror(horizon+1,x,x+w-1,bottom-horizon,.54);
        }
        tree(x+r(w*.17),bottom-2,h/65,1,.76,false);
        if(scene==="peach")tree(x+w-2,bottom,h/79,-1,.53,false,1);
      }else if(scene==="street"){
        ridge(horizon,8,"slate",12);
        tower(x+r(.69*w),horizon,9,2,.67);
        for(let j=0;j<=5;j++)q.text(x,horizon+1+j,"-".repeat(w),t("tide",.8-.12*j));
      }else{
        if(scene==="planet")earth(cx,y+r(h*.28),min(5,r(h*.16)));
        ridge(bottom,8,"slate",12);
        if(w>39){
          tower(x+6,bottom,8,2,.71);
          tower(x+w-8,bottom,8,2,.54);
        }
        if(scene!=="planet")tower(cx,bottom,7,2,.68);
      }
    },palette).g;
    const inset=j=>{
      const a=2*(j+.5)/h-1;
      return shape==="circle"?r(.5*w*(1-sqrt(1-a*a))):
        shape==="oct"?max(0,r(min(h*.28,w*.17)-min(j,h-j-1))*2):
        shape==="arch"?r(w*.48*(1-sqrt(max(0,1-(min(0,a)**2))))):0;
    };
    for(let j=0;j<h;j++){
      const z=inset(j),line=y+j;
      const left=x+z,right=x+w-1-z;
      for(let a=left;a<=right;a++){
        const ix=a+line*200;
        p(a,line,roll.c[ix],roll.f[ix]||"night",roll.t[ix]||0);
      }
      windowSpan(left,line,right+1-left);
      const above=j===0?r(w/2):inset(j-1),below=j===h-1?r(w/2):inset(j+1);
      const thick=max(1,max(above,below)-z);
      for(const side of [-1,1]){
        const edge=side===-1?left:right;
        for(let a=0;a<thick;a++){
          const ch=thick>2||j===0||j===h-1?"_":above===below?"|":(above>below)===(side===-1)?"/":"\\";
          p(edge-a*side,line,ch,side===-1?"celadon":"steel");
        }
      }
    }
    if(shape!=="circle"){
      s(x-2,y+h,"=".repeat(w+4),ash);
      s(x-2,y+h+1,"-".repeat(w+4),cedar);
    }
    for(let a=1;a<=bars;a++){
      const dx=r(a*w/(bars+1));
      for(let j=1;j<h-1;j++)if(inset(j)<dx&&inset(j)<w-dx-1)p(x+dx,y+j,"|",cedar);
    }
  }
  function postLantern(x,y,col="oak"){
    const bottom=y-1;
    l(x,bottom-3,x,bottom,"brass");
    s(x-6,bottom,"[===========]","wood");
    for(let j=0;j<14;j++){
      const rim=j===0||j===13;
      for(let i=-5;i<=5;i++){
        const edge=abs(i)===5;
        const ch=edge?"|":rim?"=":j%4===2?"-":abs(i)<=2?"#":":";
        p(x+i,bottom-16+j,ch,rim||edge?"brass":m(col,"light",.72-.12*abs(i)),ch==="#"&&g(i,j)<.41?1:0);
      }
    }
    s(x-6,bottom-17,"[===========]","wood");
    s(x-2,bottom-18,"--o--","brass");
  }
  function drape(x,y,w,h,dir=1,color="violet"){
    for(let j=0;j<h;j++){
      const z=j/h,half=z<.59?r(w*(1-.7*sin(z*2.55))):r(w*(.31+.45*(z-.59)*2));
      for(let i=0;i<half;i++){
        const v=i/half,fold=sin(v*18+z*1.54)+.32*sin(v*24);
        const tie=abs(z-.58)<.035;
        const ch=tie?"=":i===0||i===half-1?"|":j===h-1?"_":fold>.84?"|":fold>.24?":":fold>-.6?".":" ";
        p(x+dir*i,y+j,ch,tie?"brass":t(color,.62+.27*fold+.26*(i===half-1)));
      }
    }
  }
  function rail(x,y,w,spacing=24){
    for(const j of [0,5]){
      s(x,y+j,"_".repeat(w),"celadon");
      s(x,y+j+1,"=".repeat(w),"slate");
    }
    for(let a=x+4;a<x+w;a+=spacing){
      post(a,y-2,11,"tide",3);s(a-1,y-3,"[===]","steel");s(a,y-4,"(o)","brass");
    }
  }
  return {stage,view,rail,drape,shoji,floorboards,postLantern,...kit};
}

