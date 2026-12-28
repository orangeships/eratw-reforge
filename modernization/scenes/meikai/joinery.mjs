import { storeKit } from "../storeroom-furniture.mjs";
import { terrain } from "./terrain.mjs";
import { park } from "./park.mjs";
const {abs,round:R,sin,cos,min,max,floor,sqrt,PI}=Math;

export function joinery(k,n){
  const {put:P,text:S,fill:F,stamp:D,line:L,stroke:U,tone:T,blend:M,field:q,grain:g,windowSpan}=k;
  const {disk,stone,grasses,water}=terrain(k);
  const {bough,cloudlet,spray,paper}=park(k);
  const isCourt=n>=610&&n<620, blush=n>=620&&n<630, border=n>=630;
  const trim=isCourt?M("steel","jade",.51):blush?M("wood","pearl",.24):border?M("violet","wood",.34):"wood";
  const dark=M(trim,"night",.69);
  const kit=storeKit(k,107,trim);
  const {post,beam,jar}=kit;
  function architecture(x=24,right=177,foot=45,top=7,vx=104,vy=27,floorType="mat"){
    // One vanishing point controls side boards, beams, floor and ceiling joints.
    const span=right-x;
    for(let a=x;a<=right;a++){
      const u=(a-x)/span;
      for(let j=top;j<foot;j++){
        const groove=(a-x)%13===0,flute=q(a/5,j/15,n);
        const ch=groove?"|":flute>.76?":":flute>.53?".":" ";
        const lum=.49+.18*sin(u*PI)+.16*sin(j/20);
        P(a,j,ch,T(dark,groove?lum:lum*.78));
      }
    }
    for(const [side,a] of [[-1,x],[1,right]]){
      const slope=(foot-vy)/abs(a-vx);
      for(let j=0;j<6;j++){
        const b=top+j*(foot-top)/5;
        L(a,b,a+side*68,b+68*(b-vy)/abs(a-vx),T(trim,j===0||j===5?.63:.27));
      }
      for(const dist of [49,21,0]){
        const h=R(dist*(vy-top)/abs(a-vx)),b=R(dist*slope);
        post(a+side*dist-2,top-h-1,foot-top+2+b+h,T(trim,dist===0?.77:.53));
      }
      for(let j=1;j<4;j++)L(a,foot-j,a+68*side,foot-j+68*slope,T(trim,.27+j*.11));
    }
    for(let i=x+16;i<right;i+=22)L(i,top,i+(i-vx)*.54,top-(vy-top)*.54,T(dark,.74));
    for(const j of [1,2,4])if(j<top-1)S(0,j,"-".repeat(200),T(dark,.64));
    beam(x-2,top-2,span+5,T(trim,.86));
    beam(x+2,foot-2,span-3,T(trim,.63));
    for(let j=foot+1;j<72;j++){
      const z=(j-vy)/(foot-vy),left=R(vx+(x-vx)*z),edge=R(vx+(right-vx)*z);
      const width=floorType==="wood"?14:floorType==="stone"?24:36;
      const band=R(25/z),step=band!==R(25/(z+1/(foot-vy)));
      const join=step&&band%(floorType==="mat"?8:5)===0;
      for(let i=max(0,left+2);i<=min(199,edge-2);i++){
        const u=(i-vx)/z/width;
        const a=u+(floorType==="mat"&&band>16?.5:0);
        const seam=abs(a-R(a))<.69/(width*z);
        const ch=join?"_":seam?abs(i-vx)<17?"|":i<vx?"/":"\\":
          floorType==="wood"&&sin(4*u+q(i/16,j/11,9))>.96?"'":
          floorType==="mat"&&j%3===1&&q(i/23,j/2,n)>.68?"-":" ";
        P(i,j,ch,T(floorType==="stone"?"steel":trim,(join?.52:seam?.51:.28)*(.9-.23*abs((i-vx)/100))));
      }
    }
  }
  function view(x,y,w,h,shape="wide",topic="hills",moon=false,dx=.51){
    // The landscape is drawn only on the pane. The same row spans are weather apertures.
    const cx=x+R(w*dx),cy=y+R(h*.32),radius=min(6,R(h*.19)),end=y+h;
    F(x,y,w,h);
    for(let i=1;i<w;i+=4)P(x+i,y+1+R(g(i,n)*h*.47),".",T("steel",.89),2);
    if(moon)disk(cx,cy,radius,blush?"pearl":"ice",moon==="sliver"?.52:0);
    const v=(topic==="lava"?"wine":"slate");
    for(let i=0;i<w;i++){
      const z=R(h*(.75-.19*q(i/16,n,21)-.1*q(i/7,n,18)));
      for(let j=z;j<h;j++)P(x+i,y+j,j===z?"_":j-z<2?":":i%3?".":" ",T(v,(j===z?1.24:.78)*(1-.46*(j-z)/h)));
    }
    if(topic==="sakura"||topic==="maple"||topic==="pine"){
      const leaves=topic==="sakura",side=dx<.5?-1:1;
      const edge=side>0?x+1:x+w-2,base=end-4;
      const arm=R(w*.2);
      bough([[edge,base,1],[edge+side*R(arm*.4),base-R(h*.32),1],[edge+side*arm,base-R(h*.49),0]],"wood",.86);
      const c=arm/2;
      for(const [a,b,r] of [[1.25,.44,.65],[.73,.55,.62],[.55,.33,.54]]){
        cloudlet(edge+side*R(arm*a),base-R(h*b),R(r*arm),R(r*h*.25),n+R(a*43),.77,leaves);
      }
    }
    if(topic==="river"||topic==="sakura"||topic==="maple"||topic==="lava"){
      for(let j=R(h*.75);j<h;j++)for(let i=0;i<w;i++){
        const shine=moon&&abs(x+i-cx)<4+g(j,7)*7&&q(i/9,j*1.8,n)>.48,t=q(i/7,j*1.34,n+5);
        const ch=shine?"=":t>.71?"~":t>.53?"-":" ";
        P(x+i,y+j,ch,topic==="lava"?"red":shine?"steel":T("slate",.92),ch!==" "&&i%4===0?3:0);
      }
    }
    if(n===608&&topic==="river"){
      const u=x+37,b=y+h-3;
      D(u,b-7,["          .------.    |    ","        .'________'.  |=o  ","        | :##:  :  |  |    ","\\       | :##:  :  |  |   /"," '-----------------------' ","   '-------------------'   ","    .......     .          "],["steel","steel","wood","wood","oak","steel","slate"]);
      S(u+11,b-5,"#*","oak",1);S(u+11,b-4,"**","wood",1);
      L(u+4,b-5,u+10,b,"wood");L(u+5,b-5,u+11,b,"wood");
    }
    if(topic==="city"){
      for(const [a,b] of [[.08,.22],[.38,.11],[.71,.27]]){
        const r=R(b*w/2),z=x+R(a*w)+r;
        for(let j=0;j<7;j++){
          const half=j<3?r+j-2:r-2;
          for(let i=-half;i<=half;i++)P(z+i,end-7+j,j<2?"|":j===2?"=":i%4?":":"|",j===2?"wood":j<2?"slate":T("oak",.64));
        }
      }
    }
    const inset=j=>{
      const v=2*(j+.5)/h-1;
      if(shape==="oval")return R(w*.5*(1-sqrt(max(0,1-v*v))));
      if(shape==="oct")return max(0,R((abs(v)-.51)*h*.75));
      if(shape==="arch"&&v<-.4)return R(w*.5*(1-sqrt(max(0,1-((v+.4)/.61)**2))));
      return 0;
    };
    for(let j=0;j<h;j++){
      const a=inset(j),run=max(1,j===0||j===h-1?w/2-a:inset(j-1)-a,inset(j+1)-a);
      windowSpan(x+a,y+j,w-a*2);
      if(a){F(x,y+j,a,1);F(x+w-a,y+j,a,1);}
      for(const side of [-1,1]){
        const i=side<0?x+a:x+w-1-a;
        for(let t=0;t<run;t++)P(i-side*t,y+j,run>1||j===0||j===h-1?"_":a===0?"|":side*(j-h/2)<0?"\\":"/",T(trim,1.2));
      }
    }
    if(shape==="wide"||shape==="rail"){
      for(let i=1;i<w;i+=14)if(!moon||abs(x+i-cx)>radius*1.7+2)L(x+i,y,x+i,end-1,T(trim,.6));
      S(x,y+2,"-".repeat(w),T(trim,.8));
      if(shape==="rail")for(let i=0;i<w;i++)P(x+i,end-5,"=",T(trim,.86));
    }
    if(shape!=="oval")beam(x-2,end,w+4,T(trim,.95));
    else S(x+R(w*.25),end,"-".repeat(R(w*.5)),T(trim,.66));
  }
  function panel(x,y,w,h,bright=.6,c=trim,mesh=9){
    F(x,y,w,h);
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const a=i%mesh===0||i===w-1,b=j%5===0||j===h-1;
      const z=bright*(.51+.37*sin(i/w*PI)+.14*cos(j/h*PI));
      const ch=a?b?"+":"|":b?"-":z>.79?"*":z>.64?":":z>.43?".":" ";
      P(x+i,y+j,ch,a||b?T(c,.58):T(c,z*.83));
    }
    S(x-1,y+h,"=".repeat(w+2),T(trim,.72));
    if(w>21){
      L(x+R(w*.5),y,x+R(w*.5),y+h,T(c,.85));
      S(x+R(w*.5)-2,y+R(h*.54),"()|()",T(c,.97));
    }
  }
  // y is the height of the front edge, not the footing. Items sit at y-2 ... y-depth.
  function desk(x,y,w,h=9,c=trim,depth=6){
    const dx=R(depth*min(1.1,max(-1.1,(99-x-w/2)/47)));
    for(const a of [x+3,x+w-7]){
      post(a+dx+(a<x+w/2?depth:-depth),y-depth,h,T(c,.48));
      post(a,y,h,T(c,.93));
    }
    for(let j=0;j<=depth;j++){
      const a=x+j+R(j*dx/depth),len=w-j*2;
      S(a,y-j,(j===0?"=":j===depth?"_":j%3===0?"-":".").repeat(len),T(c,j===0?1.03:j===depth?.9:j%3===0?.68:.42));
      P(a,y-j,dx<=-depth?"|":"/",T(c,.88));P(a+len-1,y-j,dx>=depth?"|":"\\",T(c,.8));
    }
    S(x,y+1,"["+"-".repeat(w-2)+"]",T(c,.7));
    S(x+5,y+2,"_".repeat(w-10),T(c,.6));
  }
  function seat(x,y,w,c="slate"){
    for(let j=0;j<5;j++){
      const a=x-j,b=w+j*2;
      S(a,y+j,(j===0?"_":j===3?"=":j===4?"-":".").repeat(b),T(c,j===3?.84:.71));
      P(a,y+j,"/",T(c,1.17));P(a+b-1,y+j,"\\",T(c,1.06));
    }
  }
  function lamp(x,y,c="oak",stand=false){
    if(!stand){L(x,0,x,y,"wood");S(x-2,y-1,"-(o)-",T(c,.85));}
    else{
      F(x-1,y+8,3,7,"|",T("wood",.85));S(x-6,y+15,"[===========]",T("wood",1.06));
      S(x-5,y+14,".---------.","bark");
    }
    for(let j=0;j<10;j++){
      const width=j===0||j===9?4:j===1||j===8?5:6;
      for(let i=-width;i<=width;i++){
        const rim=abs(i)===width,band=j===0||j===9||j===2||j===7;
        const ink=rim||band?T(trim,1.14):M(c,"light",1-abs(i)/5);
        P(x+i,y+j,band?j===0||j===9?"=":"-":rim?"|":i%4===0?":":abs(i)<4?"#":"*",ink,!rim&&!band&&i%2===1?1:0);
      }
    }
    if(!stand)D(x-1,y+10,[" V "," | "," : "],[c,trim,trim]);
  }
  function reel(x,y,c="wood"){
    D(x-4,y-10,[" .-----. ","(=======)"," | :  |  "," | :  |  "," | .  |  "," |====|  "," | :  |  "," | :  |  "," | :  |  "," '----'  "],[c,"oak",c,c,c,"oak",c,c,c,c]);
  }
  function teapot(x,y,c="ice"){
    D(x,y-8,["          _o_          ","        .-----..--.    "," __   /'-------\\   \\   "," \\ \\_/  '     .:\\   |  ","  \\   .        :|  /   ","   '-(        .:|-'    ","      \\________/       ","       '------'        "],[trim,c,c,c,c,c,c,T(c,.78)]);
    k.mist(x+1,y-7,6);
  }
  function cup(x,y,c="ice"){
    D(x,y-4,[" .----. ","(------)"," \\   :/ ","  '--'  "],[c,T(c,.76),c,c]);
  }
  function tray(x,y,w,c="wood"){
    S(x,y,"(".padEnd(w-1,"_")+")",c);S(x+1,y+1,"-".repeat(w-2),T(c,.7));
  }
  function bedding(x,y,w,c="jade",folded=false){
    const h=folded?9:18;
    for(let j=0;j<h;j++){
      const v=j/h,a=x-R(v*8),b=w+R(v*15);
      for(let i=0;i<b;i++){
        const edge=i===0||i===b-1;
        const t=i/b,fold=cos(9*PI*t-.83*v)+.46*cos(39*t+v);
        const band=j===h-1||j===h-3||j===0||j===4||j===5;
        const ch=edge?i<2?"/":"\\":band?j===4||j===h-3?"=":"_":j<4?".":fold>.71?":":fold<-.3?".":" ";
        const ink=edge?"ice":band?j===0||j===4?"ice":c:j<4?"steel":c;
        P(a+i,y+j,ch,T(ink,(edge?.93:band?.83:.66+.24*fold)*(1-.19*t)));
      }
    }
    if(!folded){
      for(const a of [x+3,x+w-9])D(a,y+9,[" \\ / "," -o- "," / \\ "],[T(c,1.03),"pearl",T(c,1.03)]);
      D(x+R(w*.5)-12,y-2,["    .--------------.    ","  .'        .       '.  "," /  '              .: \\ ","(______________________)"," '--------------------' "],["steel","ice","ice","ice","steel"]);
    }else{
      D(x+R(w*.5)-9,y-3,[" .--------------. ","(     :    :     )"," '--------------' "],["steel","ice",c]);
    }
  }
  function bonsai(x,y,c="jade"){
    const u=x-14;
    D(u,y-5,[".-------------------------.", " \\:::::::::::::::::::::::/ ", "  \\_____________________/  ", "   '-------------------'   ", "    [_]             [_]    "],[trim,c,T(c,.9),trim,trim]);
    bough([[x,y-6,2],[x-5,y-11,1],[x+4,y-15,1],[x+6,y-19,0]],"wood");
    bough([[x-5,y-10,1],[x-13,y-12,0]],"wood");
    for(const [a,b,w] of [[5,-18,9],[-11,-13,7],[10,-12,6]])cloudlet(x+a,y+b,w,3,x+a,1.54,false);
  }
  return {...kit,trim,dark,architecture,view,panel,desk,seat,lamp,reel,teapot,cup,tray,bedding,bonsai};
}
