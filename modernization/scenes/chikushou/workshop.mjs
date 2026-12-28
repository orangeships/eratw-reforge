import {studio} from "../studio.mjs";
import {fittings} from "../domestic.mjs";
import {metropolis} from "./waterfront.mjs";
const {round:R,abs,sin,cos,PI,sqrt}=Math;

export function artisan(n,k){
  const {put:P,text:S,fill:F,stamp:D,line:L,tone:T,blend:M,stroke:U,mist}=k;
  const v=studio(k,n===644?80:115,"wood","slate");
  const {shell,rack,post,beam,desk,vessel,centre,strip,view,lantern,cushion,jar,books}=v;
  const {bed,pail,pool,towel}=fittings(k,v);
  const {horizon,block}=metropolis(k);
  function city(x,y,w,h){
    const b=y+h-1;
    k.stars(x,y,w,h-10,17);
    horizon(x,b+1,w,h*.42,3);
    block(x+R(w*.33),b+1,R(w*.34),R(h*.59),"slate","wood",2,.86);
    block(x+R(w*.69),b+1,12,R(h*.35),"jade","steel",1,.87);
  }
  function kiln(x,y){
    F(x-22,y-18,45,19);
    for(let j=0;j<=26;j++){
      const r=R(22*sqrt(1-((26-j)/28)**2));
      const q=j<8?0:R(12*sqrt(1-((26-j)/19)**2));
      for(let i=-r;i<=r;i++){
        const lit=abs(i)<q&&j<26,edge=abs(i)===r||q>0&&abs(i)===q;
        const seam=j%4===2||(i+Math.floor(j/4)*4)%10===0;
        const fire=j>=18&&j<25&&Math.sin(i*.77+j*.33)*3.6>21-j;
        const ch=lit?fire?j>21?"#":"*":" ":edge?j<7?(i<0?"/":"\\"):"|":seam?j%4===2?"-":"|":i%2?".":":";
        const c=lit?M("red","light",.4*sin(i*.86)+.53):T(edge?"oak":"wood",(seam?.83:.57)*(.96+.32*cos((i+10)*.15)));
        P(x+i,y-26+j,ch,c,lit&&fire?1:0);
      }
    }
    F(x-6,y-33,13,9,"|","bark");beam(x-7,y-34,15,"wood");beam(x-24,y,49,"wood");
  }
  function potter(x,y){
    // Potter's wheel with a glazed shoulder and a lash of wet clay.
    post(x-3,y-17,16,"wood",7);
    for(const [b,r] of [[y-3,25],[y-16,21]]){
      for(let j=-3;j<=3;j++){
        const a=R(r*sqrt(1-(j/3.3)**2));
        centre(x,b+j,(j>0?"\\":"(")+(j===3||j===-3?"_":j===2?"-":".").repeat(2*a)+(j>0?"/":")"),
          T(j===3?"oak":"wood",j===3||j===-3?1.14:.77));
      }
    }
    for(let j=0;j<2;j++){
      centre(x,y-15+j,"\\==============================/",T("wood",.84-j*.24));
      centre(x,y-2+j,"\\===================================/",T("wood",.93-j*.18));
    }
    vessel(x,y-16,[5,5,4,4,5,8,10,10,10,9,8,6,6],"oak",6);
    centre(x,y-26,"-+-+-","wood");
    D(x-13,y-10,["  .---."," /    |","(=====|"],"steel");
    L(x-11,y-7,x-10,y-2,"wood");
  }
  function clayBathers(){
    shell({l:16,r:173,foot:44,top:7,type:"tiles",panel:0});
    for(let a=19;a<173;a+=10)L(a,27,a,42,T("jade",.42));
    for(let j=26;j<42;j+=4)strip(19,j,154,T("jade",.54));
    beam(16,25,157,"jade");
    view(28,11,62,24,"arch",city,{c:"steel",bars:14});
    // A small arcaded niche and the bathhouse outlet.
    for(const a of [109,126]){
      F(a,11,15,26);post(a,14,22,"wood",2);post(a+14,14,22,"wood",2);
      U([[a,14],[a+4,11],[a+11,11],[a+14,14]],"oak");
      S(a+4,18,".-----.","oak");S(a+4,19,"| o o |","wood");
      S(a+4,20,"|  o  |","oak");S(a+4,21,"'-----'","wood");
      D(a+3,22,[" /|:::|\\ ","/ |:::| \\","  |:::|  ","  '==='  "],"wood");
      beam(a-1,26,18,"wood");
    }
    lantern(158,13,"oak","long",5);
    pool(18,61,140,20,"steel","jade");
    for(let j=0;j<5;j++)for(let i=0;i<140;i++){
      const tile=(i+5)%15;
      P(18+i,64+j,tile===0?"|":j===4?"_":j===0?"-":tile<4?":":".",T("steel",j===4||tile===0?.79:.47));
    }
    for(let i=0;i<8;i++)S(41+i*14,60,"/","ice");
    for(const a of [119,129]){
      L(a,29,a,38,"wood");
      S(a-1,33,"(+)","oak");
    }
    beam(115,37,20,"wood");
    for(let i=0;i<7;i++)for(let j=0;j<8;j++)
      P(121+i,40+j,"|",i===0||i===6?"ice":"cyan",5);
    S(118,48,"~~=-~~~--=~=","ice",3);
    desk(160,56,34,6,"wood",6);pail(178,53);
    towel(65,59,19,9,"ice");
    for(const x of [24,37])mist(x+18,46,13,"steel");
  }
  function clayMaker(){
    shell({l:19,r:179,foot:46,top:7,eye:29,type:"tiles",panel:0});
    post(64,8,39,"bark",3);
    view(76,12,47,21,"wide",city,{c:"steel",bars:16});
    const [a,b]=rack(24,13,34,[11,11],"wood");
    vessel(35,a,[2,2,4,5,5,5,4,4],"jade",5);
    vessel(48,a,[5,5,4,5,6,6,5,5],"wood",3);
    jar(42,b,7,"oak","wood",true);
    kiln(154,44);
    desk(100,57,53,8,"wood",6);
    vessel(114,54,[5,5,5,5,4,4],"jade",1);
    for(const [i,d] of [[-2,-4],[0,2],[3,4]]){
      L(114+i,48,114+i+d,39+i,"steel");
      P(114+i+d,39+i,"v","oak");
    }
    S(124,51,"       .-----.","oak");
    S(124,52,"       |     |","wood");S(124,53,"------[======]----","oak");
    potter(70,64);
    cushion(21,65,22,"jade",6);
    lantern(65,9,"oak","long",4);
  }
  function guard(){
    shell({l:27,r:188,foot:46,top:6,type:"boards"});
    view(111,9,48,23,"round",city,{c:"steel"});
    // Scale armour on a wooden stand. Disjoint skirt plates and a bow.
    const cx=67;
    post(cx-2,21,34,"wood",5);beam(cx-17,53,35,"wood");
    U([[40,26],[46,21],[89,21],[95,26]],"oak");
    for(const i of [0,1,2])for(let j=0;j<6;j++){
      const a=cx-17+i*12+R((i-1)*j*.5);
      S(a,38+j,j%2?"|:::::::::|":"[=========]",T("jade",j%2?.86:1.24));
    }
    for(let j=0;j<16;j++){
      const w=R(13+2*sin(j*.29));
      for(let i=-w;i<=w;i++){
        const c=abs(i)===w?"|":j%4===0?"=":abs(i)===8&&j%4===2?"o":abs(i)<5?j%4===2?"-":" ":i%3?":":" ";
        P(cx+i,22+j,c,T(c==="o"?"oak":"jade",.86+.32*cos(i*.19)));
      }
    }
    for(const s of [-1,1])for(let j=0;j<8;j++){
      const a=cx+s*(20+R(j*.64));
      centre(a,21+j,j%3===0?"[===========]":"| : : : : : |",j%3?"steel":"oak");
    }
    post(65,18,6,"wood",4);
    D(56,12,["     \\     |     /     ","      \\   _^_   /      ","       \\./_*_\\./       ","     .-'\\  |  /'-.     ","    /    ' V '    \\    ","   /   .:::::::.   \\   ","  /_________________\\  "," '===================' ","    '--._______ .--'   "],["oak","oak","oak","steel","steel","slate","steel","oak","wood"]);
    L(27,13,30,51,"steel");
    U([[27,13],[35,21],[36,34],[34,44],[30,51]],"oak");
    bed(101,63,66,"jade","stripe","wood",2);
    v.chest(61,63,31,9,"wood");
    lantern(98,7,"oak","long",5);
    const [a,b]=rack(172,14,25,[11,10]);
    books(177,b,16,3);
    vessel(184,a,[2,2,3,4,4,3,3],"steel",4);
  }
  if(n===643)clayBathers();
  else if(n===644)clayMaker();
  else guard();
}
