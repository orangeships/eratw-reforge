import { park } from "./park.mjs";
import { terrain } from "./terrain.mjs";

const {abs,round:R,sin,cos,min,max,floor,sqrt,PI}=Math;
export function fixtures(k,j){
  const {put:P,text:S,fill:F,stamp:D,line:L,stroke:U,tone:T,blend:M,field:q,grain:g}=k;
  const {post,beam,desk,trim,dark,view,panel,lamp}=j;
  const {paper,pavilion,cloudlet}=park(k);
  const {stone}=terrain(k);
  function passage(vx,side,topic,c){
    const vy=28,hw=22,l=vx-hw,r=vx+hw,top=12,bottom=40;
    const at=(x,y)=>R(vy+(y-vy)*abs(x-vx)/hw);
    // Side openings taper to the far bay. Paint the floor and eaves over them,
    // including blank cells, so precipitation cannot cross the timber.
    const a=side===1?r:l;
    const wx=side===1?r+2:0,ww=side===1?198-r:l-2;
    view(wx,0,ww,67,"open",topic,topic==="sakura"?"sliver":false,side>0?.62:.34);
    for(let x=wx;x<wx+ww;x++){
      const start=max(0,at(x,15)),end=min(67,at(x,38));
      if(start>0)F(x,0,1,start);
      if(end<=69)F(x,end,1,71-end);
    }
    for(let x=0;x<200;x++){
      if(x>l&&x<r)continue;
      const wall=(x-vx)*side<0,dist=abs(x-vx)/hw;
      for(const y of [top-1,top+1,top+3,bottom-2,bottom]){
        const z=at(x,y);
        if(z>=0&&z<72)P(x,z,signSlope(x,z,vx,vy),T(c,.86));
      }
      if(!wall){
        for(const y of [33,36]){
          const z=at(x,y);
          P(x,z,"=",T(c,1.16));P(x,z+1,"-",T("wood",.9));
        }
        if(R(dist*hw)%11===2)L(x,at(x,33),x,at(x,38),"wood");
      }else{
        for(let y=max(0,at(x,top+2));y<min(72,at(x,bottom-2));y++){
          const u=x-vx,h=R((y-vy)/dist),i=R(90/dist);
          const band=i%20===0,edge=i%20===2;
          const ch=band||edge?"|":h%6===0?"-":q(u/5,y/19,52)>.48?".":" ";
          const ink=band||edge?c:dark;P(x,y,ch,T(ink,band?.86:.57));
        }
      }
    }
    for(let y=0;y<72;y++){
      const ceiling=y<top,floor=y>bottom;
      if(!ceiling&&!floor)continue;
      const z=(y-vy)/((floor?bottom:top)-vy),edge=R(z*hw);
      const ridge=R(29/z)!==R(29/(z+(floor?1/12:1/16)))&&R(29/z)%3===0;
      for(let i=-edge;i<=edge;i++){
        const u=i/(7*z),seam=abs(u-R(u))<.7/(7*z);
        const mark=seam?abs(i)<5?"|":signSlope(vx+i,y,vx,vy):ridge?"_":q(i/16,y/7,28)>.7?".":" ";
        P(vx+i,y,mark,T(c,(seam?.69:ridge?.49:.34)*(ceiling?.73:.87)));
      }
    }
    for(const sign of [-1,1])for(const v of [1,1.43,2.11,3.26,5.08]){
      const x=R(vx+sign*hw*v);
      if(x<0||x>=200)continue;
      const y=at(x,top),h=at(x,bottom)-y+1;
      post(x-R(v),y,h,T(c,1.14-.061*v),R(v*2+1));
      if(sign!==side&&v>=1.4){
        S(x+sign*R(4*v)-2,vy+3,"(o)",T("oak",.8));
      }
    }
    F(l+2,top+1,2*hw-3,bottom-top-1);
    panel(l+2,top+1,2*hw-3,bottom-top-1,.79,c,7);
    paper(l+3,top+3,2*hw-5,7,.68,6,"oak");
    beam(l-2,top-2,2*hw+5,c);
    beam(l+1,bottom-1,2*hw-1,T(c,.8));
  }
  function signSlope(x,y,vx,vy){
    return abs(x-vx)>2.4*abs(y-vy)*1.67?"-":(x-vx)*(y-vy)>0?"\\":"/";
  }
  function curtain(x,y,w,h,side,c){
    const inset=t=>R(w*(.96-.69*sin(t*PI*.74)**1.78));
    for(let d=0;d<h;d++){
      const v=d/h,a=inset(v);
      for(let i=0;i<a;i++){
        const f=sin(i/a*5.5*PI+v*.43);
        const hem=d>=h-2,edge=i===0||i===a-1;
        const ch=hem?"-":edge?"|":f>.83?"|":f>.34?":":f<-.64?" ":"."; 
        P(x+side*i,y+d,ch,T(c,edge?1.1:hem?.97:.69+.32*f));
      }
    }
    const yr=y+R(.67*h),xr=x+R(w*.31)*min(0,side);
    S(xr-1,yr,"=".repeat(R(w*.32)+2),"oak");S(xr+R(w*.18)-2,yr,"<@>","light");
    L(xr+R(w*.18),yr+1,xr+R(w*.18)+side*2,yr+5,"wood");
  }
  function incense(x,y,c){
    D(x-6,y-7,["     ()      ","  .------.   "," /^^^^^^^^\\  ","(==========) ","(  '    .::) "," '--------'  ","  V      V   "],["oak",c,c,"oak",c,c,c]);
    k.mist(x-3,y-8,8);
  }
  function drop(x,y,c="cyan"){
    L(x,0,x,y-5,"wood");
    D(x-5,y-5,["     o     ","   .---.   ","  /   .:\\  "," (_____.:) ","  '-----'  ","     |     ","   .---.   ","   | * |   ","   | : |   ","   | v |   ","   '---'   "],["oak",c,c,c,"steel","oak","wood",c,c,c,"wood"]);
    P(x,y+2,"*","ice",2);
  }
  function bath(x,y,w,h,c,round=false){
    const edge=(j,side)=>{
      const v=j/h,t=abs(v-.5);
      const radius=round?.5*w*sqrt(max(.06,1-((v-.5)/.555)**2)):.5*w-.12*w*(1-v);
      return R(x+w*.5+side*radius);
    };
    for(let j=0;j<=h;j++){
      const a=edge(j,-1),b=edge(j,1),v=j/h;
      for(let i=a;i<=b;i++){
        const tint=q((i-x)/9,j*1.9,51),rim=j===0||j===h||i-a<4||b-i<4;
        const up=j===1||j===h-1;
        const ch=rim||up?j===0||j===h?"_":up?"-":i===a?"/":i===b?"\\":":":tint>.73?"~":tint>.49?"-":" ";
        if(rim||up){P(i,y+j,ch,T(c,i===a||i===b||j===0||j===h?1.27:.72));continue}
        // The high sill reflections break on the same surface as the spout.
        const u=(i-x)/w+.019*sin(j*1.7),light=c==="steel"?[.234,.453,.69]:round?[.22,.39,.65]:[.34,.58];
        const d=min(...light.map(z=>abs(z-u)));
        const glint=d<.043*(1+v)&&tint+.14*sin(1.5*j)>.48;
        const depth=.7+.26*cos(j*.34);
        const ink=glint?M("cyan","ice",tint*.72):M("pine","steel",tint*.91);
        P(i,y+j,glint?"=":ch,T(ink,glint?(.66+.36*tint)*(1-.38*v):depth),glint&&i%4===0?4:ch==="~"&&i%6===0?3:0);
      }
    }
    for(let i=0;i<=w;i++){
      let b=h;
      while(b>0&&(x+i<edge(b,-1)||x+i>edge(b,1)))b--;
      if(!b)continue;
      for(let j=1;j<=9;j++){
        const ch=j===2||j===7?"=":j===9?"-":i%8===0?"|":(i+2)%8===0?":":".";
        P(x+i,y+b+j,ch,T(c,(.63+.17*sin(i*.08))*(j===2||j===7?1.17:i%8===0?1:.56)));
      }
    }
    for(const u of [.31,.67])k.mist(R(x+w*u),y+R(h*.6),12);
  }
  function spout(x,y,side,c="jade"){
    for(const [dx,z] of [[-2,.57],[-1,1],[0,1.29],[1,1.02],[2,.67]])L(x+dx,y-17,x+dx,y-5,T(c,z));
    for(const v of [y-18,y-7])S(x-3,v,"(=====)",T(c,.93));
    const a=x+side*16;
    for(let i=0;i<4;i++)L(x,y-17+i,a,y-13+i,T(c,[.88,1.22,.77,.47][i]));
    S(a-1,y-13,"(.)","ice");
    for(let j=y-12;j<y;j++)S(a-1,j,j%2?"|:":"||",j%2?"steel":"cyan",5);
    S(a-5,y,"~--**---~","ice",3);
    S(a-8,y+1,".---~~~~~~~~---.","cyan",4);
    S(a-10,y+2,"'-.             .-'",T("steel",.86));
    S(a-5,y+3,"----===---","steel",4);
  }
  function towel(x,y){
    D(x,y,[" .--------------. ","|                |","|   ''  .  ''    |","|              .:|","|----------------|","|_=_=_=_=_=_=_=__|"],["ice","steel","ice","steel","ice","steel"]);
  }
  function kotatsu(x,y,w,c){
    for(let j=0;j<=16;j++){
      const a=x-R(j*1.18),len=w+2*R(j*1.18);
      for(let i=0;i<len;i++){
        const t=i/len,f=sin(30*t+1.36*sin(j*.16))+sin(t*18-j*.12)*.38;
        const edge=i===0||i===len-1,border=j===13||j===15||i===4||i===len-5;
        const ch=edge?i<2?"/":"\\":border?j===15?"=":"-":j===16?"_":f>.83?":":f<-.77?" ":".";
        P(a+i,y+j,ch,T(border?"oak":c,edge||border?.88:.58+.3*f));
      }
    }
    for(let a=x+9;a<x+w;a+=21)D(a,y+7,["   .   "," .-+-. ","<  o  >"," '-+-' ","   '   "],[T(c,1.23),T(c,1.33),"pearl",T(c,1.27),T(c,1.19)]);
    for(let j=0;j<=7;j++){
      const a=x+j,len=w-j*2;
      S(a,y-j,(j===0?"=":j===7?"_":j%3===0?"-":".").repeat(len),T("wood",j===0||j===7?1.17:.62));
      P(a,y-j,"/","oak");P(a+len-1,y-j,"\\","oak");
    }
    S(x,y+1,"["+"-".repeat(w-2)+"]","wood");
  }
  function cabinet(x,y,w,h,c=trim){
    F(x,y,w,h);
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const a=i%R(w/3),b=j%R(h/3);
      const ch=i===0||i===w-1||a===0?"|":b===0||j===h-1?"-":b===2&&a<5?".":" ";
      P(x+i,y+j,ch,T(c,.64));
    }
    for(let j=0;j<3;j++)for(let i=0;i<3;i++){
      const a=x+R((i+.5)*w/3),b=y+R((j+.5)*h/3);
      S(a-2,b,"[o]",T("oak",.88));
    }
    beam(x-2,y-2,w+4,T(c,.9));beam(x-1,y+h-1,w+2,T(c,.69));
  }
  return {passage,curtain,incense,drop,bath,spout,towel,kotatsu,cabinet};
}
