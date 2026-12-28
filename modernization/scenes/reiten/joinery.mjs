import {storeKit} from "../storeroom-furniture.mjs";
import {garden} from "./garden.mjs";

export function joinery(k,tao=false,vx=93){
  const {put:p,text:s,fill:F,line:l,stroke:u,stamp:d,tone:t,blend:m,grain:g,field:f,windowSpan,box,mist}=k;
  const {round:r,abs,sin,cos,PI,sqrt}=Math;
  const wood=tao?m("slate","violet",.38):m("wood","oak",.13);
  const trim=tao?"steel":"wood";
  const kit=storeKit(k,vx,trim,tao?"steel":"slate");
  const {beam,post,ash,gold}=kit;
  const outside=garden(k);

  function floor(y,kind="tatami"){
    F(0,y,200,72-y);
    const horizon=y-19;
    for(let j=y;j<72;j++){
      const v=(j-horizon)/(y-horizon),z=j-y;
      for(let x=0;x<200;x++){
        const a=(x-vx)/v,b=x<vx?"/":"\\",slant=abs(a)>9?b:"|";
        if(kind==="stone"){
          const q=abs(a-r(a/22)*22),tile=184/(j-horizon);
          const edge=Math.floor(tile)!==Math.floor(184/(j+1-horizon));
          if(edge||q<.69/v)p(x,j,edge?"_":slant,t("steel",edge?.66:.5));
          else if(f(a/6,z/5,3)>.72&&g(x,j)<.32)p(x,j,".","slate");
        }else if(kind==="wood"){
          const q=abs(a-r(a/13)*13);
          if(q<.59/v)p(x,j,slant,t(wood,.62));
          if(f(a/1.4,z/7,12)>.73&&q>2&&z%5===0)p(x,j,"'",t(wood,.65));
        }else{
          const q=abs(a-r(a/32)*32);
          const upright=Math.floor(a/32)%2===0;
          const edge=z===8||z===22||q<1.05/v;
          const weave=upright?(z===13||z===18||z===5):(r(a)%4===1&&z%2===0);
          if(edge||weave)p(x,j,edge?(z===8||z===22?"-":slant):upright?"-":".",t(edge?"jade":"leaf",edge?.86:.34+.15*cos(a*.17)));
        }
      }
    }
  }
  function chamber(left=20,right=177,y=44,ceiling=7,kind=tao?"wood":"tatami"){
    floor(y,kind);
    for(let x=left;x<=right;x++){
      const i=(x-left)%13;
      for(let j=ceiling;j<y;j++){
        if(i===0||i===1||i===10&&sin(j*.18+x*.33)>.45)
          p(x,j,i===0?"|":":",t(wood,(i===0?.5:.27)*(.76+.24*cos(x*.08))));
      }
    }
    for(const a of [left,right]){
      const sign=a<vx?-1:1,h=y-ceiling;
      const factor=Math.max(1,abs(a-vx));
      const end=sign===-1?-2:201;
      for(let j=ceiling;j<y+1;j+=7){
        const d=(j-(y-19))/factor;
        l(a,j,end,j+r(abs(end-a)*d),t(wood,.42));
      }
      const bottom=y+r(abs(end-a)*19/factor);
      for(let j=0;j<3;j++)l(a,y-j,end,bottom-j,t(wood,j?.55:.75));
      post(a-2,ceiling,h+1,t(wood,.8),5);
      if(abs(end-a)>20){
        const off=r((end-a)*.58),q=y+r(abs(off)*19/factor);
        post(a+off-2,0,q+1,t(wood,.6),6);
      }
    }
    for(let x=left+6;x<right;x+=20)l(x,ceiling,x+(x-vx)*.55,0,t(wood,.42));
    beam(left-3,ceiling-2,right-left+7,t(wood,.89));
    beam(left-2,y-2,right-left+5,t(wood,.68));
    if(ceiling>5){
      s(0,1,"_".repeat(200),t(wood,.47));
      s(0,2,"=".repeat(200),t(wood,.39));
    }
  }
  function panel(x,y,w,h,c=wood,lit=false){
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const a=i%9===0||i===w-1,b=j%5===0||j===h-1;
      const angle=.45+.43*cos(i/w*PI*.8)+.16*sin(j/h*PI);
      const fill=lit?angle>.89?"#":angle>.68?":":".":angle>.6&&g(i,j)<.69?".":" ";
      const ch=a&&b?"+":a?"|":b?"-":fill;
      p(x+i,y+j,ch,a||b?t(c,lit?.61:.82):t(lit?"oak":"steel",angle*.63),lit&&i%4===0&&ch==="#"?6:0);
    }
    for(const a of [x-1,x+w-1])post(a,y-1,h+2,t(wood,.92),2);
    for(const a of [y-1,y+h])s(x-1,a,"=".repeat(w+2),t(c,.91));
  }
  function vista(x,y,w,h,shape="square",view="ridge",bars=false){
    // Sky and the far bank are behind the sightline. Each solid muntin,
    // scroll end and sill clears its cells from the rain mask.
    for(let j=0;j<h;j++){
      const q=(2*j+1)/h-1;
      const dx=shape==="round"?r(w*(1-sqrt(1-q*q))/2):
        shape==="oct"?Math.max(0,r((abs(q)-.54)*h*.85)):0;
      for(let i=dx;i<w-dx;i++){
        const row=h-r(3+(h*.21)*f(i/8,2,x)+h*.17*f(i/20,4,y));
        const sea=view==="pond"&&j>h*.79;
        const distant=j===row?"_":j>row?j<row+2?":":".":" ";
        const mark=sea?f(i/6,j*3,31)>.53?"-":" ":distant;
        p(x+i,y+j,mark,sea?"jade":distant==="_"?"steel":"slate",sea&&mark==="-"&&i%4===0?3:0);
      }
    }
    if(view==="moon"||view==="pond"||view==="stars"){
      const n=r(w*h*(view==="stars"?.017:.007));
      for(let i=0;i<n;i++){
        const a=g(i,2,x),v=g(i,8,y),q=view==="stars";
        const X=x+r(w*(q?.035+.92*a:.23+.51*a));
        const Y=y+r(h*(q?.05+.54*v:.16+.36*v));
        p(X,Y,q&&g(i,1)>.93?"*":".",i%3?"ice":"steel",2);
      }
      if(view!=="stars"&&h>16)outside.sun(x+r(w*(view==="pond"?.56:.63)),y+r(h*.36),Math.min(5,r(h*.16)),"ice");
    }
    if(view==="bamboo"||view==="pond"){
      for(const i of [w*.23,w*.33,w*.81]){
        const a=x+r(i);
        l(a,y+4,a,y+h-4,"jade");
        for(let b=7;b<h-3;b+=6){
          s(a,y+b,"=","leaf");
          const dir=i>w*.5?-1:1;
          l(a,y+b,a+dir*5,y+b-3,"jade");l(a+dir*3,y+b-2,a+dir*5,y+b+1,"leaf");
        }
      }
    }else if(view==="temple"){
      const a=x+r(w*.41),b=y+r(h*.58);
      F(a-10,b,20,5,":","shade");
      outside.shoji(a-7,b,15,4,"oak",false,.78);
      outside.roof(a,b-6,14,4,7,"wood","steel",1);
    }else if(view==="ridge"){
      for(const i of [w*.22,w*.67,w*.76])outside.spray(x+r(i),y+h-6,7,3,"jade",r(i));
    }
    const inset=j=>{
      const q=(2*j+1)/h-1;
      return shape==="round"?r(w*(1-sqrt(1-q*q))/2):shape==="oct"?Math.max(0,r((abs(q)-.54)*h*.85)):0;
    };
    for(let j=0;j<h;j++){
      const dx=inset(j),a=x+dx,b=x+w-1-dx;
      if(dx){F(x,y+j,dx,1);F(x+w-dx,y+j,dx,1);}
      windowSpan(a,y+j,b-a+1);
      const run=shape==="square"?1:j===0||j===h-1?r(w*.5)-dx:Math.max(1,inset(j-1)-dx,inset(j+1)-dx);
      for(let i=0;i<run;i++)for(const dir of [-1,1]){
        p(dir<0?a+i:b-i,y+j,run>1?"_":shape==="square"||abs(j/h-.5)<.23?"|":dir*(j-h*.5)>0?"/":"\\",dir<0?"oak":wood);
      }
    }
    if(shape==="square"){
      s(x,y,"=".repeat(w),wood);beam(x-2,y+h,w+4,wood);
    }else s(x+4,y+h,"_".repeat(w-8),wood);
    if(bars&&shape==="square"){
      for(let j=0;j<2;j++)for(const i of [x+3+j*5,x+w-4-j*5])l(i,y,i,y+h-1,wood);
      for(const j of [y+4,y+h-4])s(x,j,"-".repeat(w),wood);
    }
  }
  function lampStand(x,y,h=18,c="oak"){
    // Floor lamp with a single bright paper face and a shaded return.
    s(x-7,y-1," [___________] ",wood);
    s(x-5,y-2,"/_________\\",wood);
    for(const j of [-1,0,1])l(x+j,y-h+8,x+j,y-3,j?wood:"bark");
    for(let j=0;j<10;j++){
      const w=6-(j===0||j===9?1:0);
      for(let i=-w;i<=w;i++){
        const rim=abs(i)===w||i===3||j===0||j===9;
        const ch=rim?j===0||j===9?"=":"|":j===4?"-":i<3?"#":":";
        p(x+i,y-h+j,ch,rim?wood:m(c,"light",.89-.56*abs(i/6)),ch==="#"&&i%2===0?1:0);
      }
    }
    s(x-3,y-h-1,"/--o--\\",wood);
  }
  function desk(x,y,w,h=8,c=wood,depth=6){
    // y is the near bevel. Accessories stand on y-1 to y-4.
    const dx=r((vx-(x+w*.5))*.083);
    for(const a of [x+4,x+w-8])post(a,y,h,t(c,.86),4);
    for(let j=0;j<=depth;j++){
      const a=x+r(j*dx/depth)+j,b=w-2*j;
      for(let i=0;i<b;i++){
        const edge=i===0||i===b-1;
        p(a+i,y-j,j===depth?"_":edge?(i===0?"/":"\\"):j===0?"=":j%3===0?"-":j<3?"'":" ",t(c,j===0?1.21:edge?1.1:j===depth?.91:.52));
      }
    }
    s(x+1,y+1,"-".repeat(w-2),t(c,.72));
    for(const a of [x+4,x+w-8])s(a,y+1,"[__]",c);
  }
  function stool(x,y,w=27,c="jade"){
    for(let j=0;j<5;j++){
      const a=x+r((4-j)*1.28),b=w-r((4-j)*2.56);
      s(a,y-6+j,(j===0?"_":j===3?"-":":").repeat(b),t(c,j===0?1.22:.63));
      p(a,y-6+j,"/",c);p(a+b-1,y-6+j,"\\",c);
    }
    s(x,y-1,"("+ "_".repeat(w-2)+")",c);
  }
  function kotatsu(x,y,w,c="plum"){
    for(let j=0;j<=11;j++){
      const a=x-r(j*1.1),b=w+2*r(j*1.1);
      for(let i=0;i<b;i++){
        const q=sin(i*.32+j*.42),edge=i===0||i===b-1;
        const ch=edge?i===0?"/":"\\":j===11?"-":j===9||j===2?"=":q>.63?":":q<-.6?".":" ";
        p(a+i,y+j,ch,t(c,(j===9?1.33:.85)+.26*q));
      }
      if(j===4)s(a+r(b/2)-4,y+j,"  .^.^.  ","pearl");
      if(j===5)s(a+r(b/2)-4,y+j," <  *  > ","rose");
      if(j===6)s(a+r(b/2)-4,y+j,"  'v.v'  ","pearl");
    }
    desk(x-2,y,w+4,2,wood,7);
  }
  function hanging(x,y,h=24,col="steel",pattern="peak"){
    const a=y+h-1;
    F(x-10,y,21,h,".","night");
    for(const i of [x-10,x+10])l(i,y,i,a,col);
    for(const j of [y,a])s(x-12,j,"o=======================o",col);
    if(pattern==="lotus"){
      outside.lotus(x,y+r(h*.43),col);
      s(x-6,a-4,"-  -------   -","jade");
      s(x-4,a-3,"----  --","jade");
    }else if(pattern==="peak"){
      outside.sun(x+4,y+5,2,"pearl");
      u([[x-8,a-6],[x-1,a-14],[x+3,a-9],[x+5,a-11],[x+8,a-6]],col);
      s(x-8,a-5,"----   ---------","slate");
      s(x-5,a-3,"----  ----","steel");
    }else if(pattern==="sky"){
      const points=[[x-7,a-11],[x-4,a-9],[x-1,a-10],[x+1,a-8],[x+5,a-8],[x+8,a-13],[x+3,a-14]];
      u(points,"slate");
      for(const [a,b] of points)p(a,b,"*","ice",2);
    }else if(pattern==="map"){
      u([[x-7,y+6],[x-4,y+3],[x+1,y+7],[x-4,y+12],[x-1,y+14],[x-8,y+18]],"leaf");
      d(x+1,y+11,["  +    "," /|\\   ","--o--  "," \\|/   ","  +    "],"steel");
      s(x-6,a-4," .  --   -  --","jade");
    }
  }
  function candle(x,y){
    d(x-4,y-10,["    ,    ","   /|    ","  (  )   ","   ||    ","   ||    ","   ||    ","  _||_   "," (____)  ","   ||    "," ======  "],["light","oak","oak","ice","ice","ice","oak","wood","wood","oak"]);
    p(x,y-8,"#","light",1);p(x-1,y-8,"*","light",1);
  }
  function note(x,y,col="ice"){
    d(x,y-5,[".----------------.","|  ----   ---    |","|  ---    -----  |","|  -----    --   |","'----------------'"],col);
  }
  function scripture(x,y,w=19,n=2,c="oak"){
    for(let i=0;i<n;i++){
      const a=x+(i%2)*2,b=y-i*3,h=w-i*2;
      s(a,b-3,"."+"-".repeat(h-2)+".",c);
      s(a,b-2,"(o)"+" ".repeat(h-6)+"(o)",i%2?"steel":"pearl");
      s(a,b-1,"'"+"-".repeat(h-2)+"'",t(c,.8));
      p(a+r(h*.46),b-3,"|",c);p(a+r(h*.46),b-2,"X","oak");p(a+r(h*.46),b-1,"|",c);
    }
  }
  function brush(x,y){
    l(x-4,y-11,x,y-2,"oak");l(x+2,y-12,x+1,y-3,"steel");
    d(x-3,y-5,[" .----. "," |:   | "," |:  .| "," |...:| "," '----' "],"jade");
  }
  function bottle(x,y,c="ice"){
    d(x-5,y-10,["   .---.   ","   '---'   ","    | |    ","   /  :\\   ","  / '  :\\  "," / '    :\\ ","(       .:)"," \\      :/ ","  \\    :/  ","   '---'   "],["oak","wood",c,c,c,c,c,c,c,c]);
  }
  return {...kit,wood,trim,outside,floor,chamber,panel,vista,lampStand,desk,stool,kotatsu,hanging,candle,note,scripture,brush,bottle};
}
