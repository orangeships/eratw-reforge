import { terrain } from "./terrain.mjs";
import { park } from "./park.mjs";
const {round:R,abs,sin,cos,min,max}=Math;

export function river(n,k){
  const {put:P,text:S,stamp:D,fill:F,line:L,stroke:U,field:q,grain:g,tone:T,blend:M}=k;
  const {heavens,ridge,disk,shine,water,earth,cairn,stone,grasses,lily,flowers,spirit}=terrain(k);
  const {pavilion,roof,tree,lantern,bough}=park(k);
  function way(vx,y,w,drift,bend){
    for(let j=0;j<72-y;j++){
      const u=j/(71-y),a=R(vx+drift*u+bend*sin(u*4)),r=R(4+w*(u**1.13));
      const v=R(37/(1.12+u*2.64)),next=R(37/(1.12+(u+.025)*2.64));
      for(let i=-r;i<=r;i++){
        const t=i/r,edge=abs(i)===r;
        const seam=v!==next||abs(t*2-.65-v%2-R(t*2-.65-v%2))<.92/r;
        const ch=edge?t<0?"/":"\\":seam?(v!==next?"_":t<0?"/":"\\"):q(i/12,j*1.5,v)>.69?".":" ";
        P(a+i,y+j,ch,T("steel",edge?.87:seam?.56:.39));
      }
    }
  }
  function wayside(x,y,w,h,sign,side){
    const top=y-h,edge=x+side*(w-3);
    F(x-w,top,w*2,h);
    for(let i=-w+1;i<w;i++)for(let j=1;j<h-2;j++){
      const b=side*i<w-9;
      P(x+i,top+j,i%7===0?"|":j%7===0?"-":b?":":".",T("bark",b?.79:.47));
    }
    const sill=y-R(h*.32);
    for(const u of [x-w,x+w-2]){
      F(u,top,3,h,"|","bark");L(u,top,u,y-1,"wood");
      S(u-1,y-1,"[===]","slate");
    }
    for(let j=1;j<h*.49;j++)for(let i=-w+4;i<=w-4;i++){
      const b=q(i/9,j/8,x),line=i%6===0||j%4===0;
      P(x+i,top+j,line?i%6?"-":"|":b>.44?"#":":",line?"shade":T("oak",(.86-.26*j/h)*(.55+.56*b)),!line&&b>.5&&i%5===0?1:0);
    }
    for(let j=0;j<6;j++){
      const z=top+j;
      S(x-w+3,z,".".repeat(2*w-5),side>0?"pine":"plum");
      for(let i=-w+4;i<=w-3;i+=R(w*.47))P(x+i,z,"|",side>0?"jade":"violet");
    }
    for(let i=-w+3;i<=w-3;i++)if(i%8!==0)P(x+i,top+5,"-","mint");
    S(x-w-2,sill,"=".repeat(w*2+5),"wood");
    S(x-w,sill+1,"-".repeat(w*2),"bark");
    if(side>0){
      for(let i=-w+3;i<=w-9;i+=11)D(x+i,sill-3,["  .o.  "," /___\\ "," '---' "],["oak","pearl","steel"]);
    }else{
      for(let i=-w+4;i<=w-9;i+=14){
        const a=x+i;
        D(a,sill-5,["  .==.  ","  |  |  "," /   :\\ ","(    .:)"," '----' "],["oak","steel","steel","jade","steel"]);
      }
    }
    roof(x,top-R(h*.41),R(w*.64),w+7,R(h*.41),"slate",.84);
    const hook=edge+side*5;
    L(edge,top+1,hook,top+1,"wood");L(hook,top+1,hook,top+3,"bark");
    D(hook-3,top+3,[" .===. ","/     \\","|     |","\\     /"," '===' ","   V   "],["wood","wood","wood","wood","oak","oak"]);
    for(let j=0;j<3;j++)S(hook-2,top+4+j,"*###*","light",1);
    if(sign){
      const u=edge-side*8;
      D(u-3,y-8,[" .---. "," | ^ | "," |( )| "," | v | "," |---| ","/ | | \\","  | |  ","  |_|  "],["oak","light","oak","light","wood","bark","wood","wood"]);
    }
  }
  function ferry(x,y,d=1){
    const gold=T("oak",d),wood=T("wood",d),trim=T("steel",d);
    for(let j=0;j<5;j++){
      const r=R(32-3.3*j);
      S(x-r,y+j-5,(j===0?"_":j===2?"-":j===4?"=":".").repeat(r*2+1),T(wood,j===0?1.2:.88));
      P(x-r,y+j-5,"\\",trim);P(x+r,y+j-5,"/",trim);
    }
    U([[x-32,y-5],[x-36,y-8],[x-29,y-6],[x-13,y-6]],trim);
    U([[x+30,y-4],[x+35,y-10],[x+24,y-6],[x+15,y-6]],trim);
    const u=x-7;
    F(u-12,y-15,25,10);
    for(let i=-12;i<13;i++)for(let j=0;j<7;j++)P(u+i,y-13+j,i%5===0?"|":i<-3?":":" ",T(trim,i%5===0?.94:.68));
    D(u-18,y-18,["         ___________________         ","      .-':::::::::::::::::::'-.      ","   .-'-------.:::::::::::::::-'-.    ",".-'___________'------------------'-. "],[trim,wood,wood,gold]);
    for(const a of [-12,12])L(u+a,y-14,u+a,y-6,wood);
    S(u-13,y-6,"=".repeat(27),wood);
    S(u-10,y-13,"------","wood");S(u-10,y-12,"-#*#*-","oak",1);S(u-10,y-11,"------","wood");
    L(x+20,y-7,x+20,y-16,gold);
    S(x+16,y-15,"----+","wood");
    D(x+14,y-14,[" (o) ","(   )"," '-' "],["wood","oak","wood"]);S(x+15,y-13,"###","light",1);
    L(x+5,y-10,x-7,y+3,gold);
    D(x-11,y+1,["  //"," // ","//  "],["oak","steel","steel"]);
  }
  function bank(x0,y0,slope,seed,c="slate"){
    for(let x=0;x<200;x++){
      const b=R(y0+slope*(x-x0)+5*q(x/18,4,seed)+3*q(x/8,2,seed));
      for(let y=b;y<72;y++){
        const v=q(x/12,y*.76,seed);
        P(x,y,y===b?"_":y===b+1?"-":v>.64?".":" ",T(c,y===b?1.32:.7));
      }
    }
  }
  function pier(x,y,w){
    for(let j=0;j<=8;j++){
      const left=x-R(8*j/9);
      S(left,y+j,(j===8?"=":j%2===0?"_":".").repeat(w),T("wood",j%2===0?.92:.6));
      for(let a=0;a<w;a+=18)P(left+a,y+j,"/","bark");
    }
    for(let i=3;i<w;i+=22)D(x+i-8,y+7,[" __ ","|::|","|::|","|__|"],["wood","wood","bark","bark"]);
  }
  switch(n){
    case 601:{
      // A market road bends behind the far lantern; keep the sky over its bend open.
      heavens(601);disk(120,15,6,"pearl",.51);
      ridge(35,14,14,"slate");ridge(40,9,10,"pine");
      earth(39,61);way(113,39,57,-23,12);
      pavilion(74,39,24,15,"slate",.65);
      wayside(42,45,18,14,false,1);wayside(159,47,22,16,false,-1);
      wayside(12,61,32,26,true,1);wayside(196,64,34,27,false,-1);
      k.barrel(172,58,"wood");
      lantern(67,56,"steel",.83);lantern(145,60,"steel",.88);
      for(const x of [49,61,138,150])stone(x,64+R(3*sin(x)),6+(x%3),4,"slate");
      flowers(54,67,.87);flowers(159,70,.78);
      for(const [x,y] of [[105,31],[115,38],[126,45]])spirit(x,y,4);
      break;
    }
    case 602:{
      // Cold water dominates. The awning and oar are reflected, not outlined twice.
      heavens(7,43);disk(68,23,8,"pearl");
      ridge(30,771,9,"slate");ridge(36,1,6,"pine");
      water(36,17);
      ferry(121,46);water(46,13,"slate",.91,71,.86);shine(67,36,34,17);
      L(150,43,176,47,"wood");pier(168,45,54);
      bank(75,64,.15,11);
      for(const [x,y,r,h] of [[10,58,11,7],[34,64,9,5],[53,65,8,4],[76,69,6,4],[105,71,3,2]])stone(x,y,r,h,"slate");
      cairn(38,65,9,5,"steel",.87);cairn(16,64,6,4,"steel",.78);
      grasses(8,66,14,17);grasses(57,67,7,10);flowers(86,72,.76);
      spirit(151,24);spirit(163,30,4);
      break;
    }
    case 603:{
      heavens(22,29);ridge(28,18,13,"slate");ridge(34,92,10,"pine");
      water(33,26);shine(39,34,17,17);
      bank(93,49,-.17,3);
      cairn(161,46,6,4,"steel",.52);cairn(182,48,9,5,"steel",.6);
      cairn(96,58,11,5,"steel",.77);cairn(78,62,7,4,"steel",.75);
      for(const [x,y,r,h] of [[49,64,6,3],[75,66,9,4],[175,58,13,7],[196,62,7,5],[155,63,15,8]])stone(x,y,r,h,"slate");
      const peak=cairn(130,64,18,6,"steel",1.08);
      L(120,peak+19,137,peak+17,"wine");
      D(131,peak+17,["    .    ",".->@<-.  ","'-/|\\-'  "," / | \\   ","/  |  \\  ","   V   v "],"red");
      for(const x of [106,112,124,148,153,158,189])stone(x,67+R(3*cos(x)),3+x%5,2+x%3,"slate");
      spirit(48,24);spirit(62,37);spirit(24,43);
      flowers(15,70,.91);grasses(66,66,10,12);grasses(181,70,13,16);flowers(164,68);
      break;
    }
    case 604:{
      heavens(35,38);disk(51,20,7,"pearl");
      ridge(36,7,13,"slate");ridge(39,2,8,"pine");
      pavilion(114,37,22,13,"slate",.57);pavilion(162,37,22,13,"slate",.58);
      pavilion(138,38,32,21,"slate",.88);
      water(39,25,"slate",.87,46);shine(51,39,8,14);
      earth(47,3,"pine");
      for(let j=0;j<150;j++){
        const x=R(g(j,17)*199),y=R(48+g(22,j)*13);
        const v=q(x/34,y/7,32);
        if(v>.38)S(x,y,j%5===1?"v'":"*-",T("wine",.24+v*.84));
      }
      way(138,39,35,-62,-10);
      for(const [x,y,r] of [[28,57,.68],[70,55,.63],[130,60,.69],[165,56,.71],[196,61,.86],[53,64,.89],[18,72,1.12],[137,69,1.03],[175,71,1.21]])flowers(x,y,r);
      for(const [x,y] of [[71,29],[101,41],[114,49]])spirit(x,y,5);
      break;
    }
    case 605:{
      heavens(891,23);disk(94,22,8,"red");
      ridge(38,76,18,"wine");ridge(44,126,19,"shade");
      water(44,14,"wine",.68);shine(95,44,28,21,"red");
      for(const side of [-1,1]){
        const x=side<0?0:199;
        for(let i=0;i<64;i++){
          const y=R(1+i*.5+q(i/13,9,10+side)*17);
          for(let j=y;j<72;j++){
            const v=q(i/11,j/13,31),rim=i%11===0&&v>.32;
            P(x+side*-i,j,j===y?"_":rim?"|":v>.73?":":v>.44?".":" ",T(rim?"wine":"slate",j===y?1.39:.31+.46*v));
          }
        }
      }
      const cx=103;
      F(79,22,49,20);
      for(const x of [81,119]){
        F(x,18,7,27,"|","bark");F(x+1,18,2,27,"|","red");
        S(x-1,39,"[=======]","steel");S(x-1,44,"[=======]","steel");
      }
      for(let i=-14;i<=14;i++)for(let y=26;y<44;y++){
        const hue=T("red",.42+.78*(y-26)/18);
        P(cx+i,y,i%4===0?"|":y>41-q(i/5,y/3)*8?"*":":",i%4===0?"slate":hue,i%4&&y>37&&i%3===0?1:0);
      }
      roof(cx,13,13,37,10,"slate",.91,true);
      for(let j=0;j<28;j++){
        const z=j/28,w=R(14+67*z),x=R(cx-8*z*z);
        S(x-w,44+j,(j<7||j%3===0?"_":j%3===1?"-":" ").repeat(2*w+1),T("wood",.53+.27*z));
        for(const d of [-1,1])P(x+d*w,44+j,d<0?"/":"\\","oak");
      }
      for(const side of [-1,1]){
        const x=side<0?87:119;
        const px=j=>R(x+side*j*2.45-j*j/108);
        for(const j of [0,5,13,23,32]){
          const a=px(j),h=R(7+j*.29);
          F(a-1,43+j-h,3,h,"|","steel");
          S(a-2,43+j-h,"[===]","oak");
        }
        for(let j=0;j<34;j++){
          const a=px(j),b=R(37+j*.71+1.5*abs(sin((j<5?j/5:j<13?(j-5)/8:j<23?(j-13)/10:(j-23)/9)*Math.PI)));
          S(a-1,b,"8o8",T("steel",.96));S(a-1,b+4,"---","bark");
        }
        for(let i=0;i<18;i++){
          const x=99+side*(24+i*4),y=R(12*sin(i/8)+i*.7)-3;
          D(x-3,y,[".---.","(-=-)","'---'"],["steel","slate","slate"]);
          if(i>0)S(x-2*side,y,"8","steel");
        }
      }
      break;
    }
    default:throw new Error("No crossing "+n);
  }
}
