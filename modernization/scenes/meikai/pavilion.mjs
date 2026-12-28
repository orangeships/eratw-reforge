import { joinery } from "./joinery.mjs";
import { fixtures } from "./fixtures.mjs";
import { park } from "./park.mjs";
import { terrain } from "./terrain.mjs";
const {abs,sin,cos,PI,round:R,min,max,sqrt}=Math;
export function pavilion(n,k){
  const {put:P,text:S,fill:F,stamp:D,line:L,stroke:U,tone:T,blend:M,field:q,grain:g,windowSpan}=k;
  const j=joinery(k,n);
  const {architecture,view,panel,beam,desk,bedding,seat,books,jar,rack,teapot,cup,lamp,tray,post,chest,caseBox,trim,reel,bonsai}=j;
  const {passage,curtain,incense,drop,bath,spout,towel,kotatsu,cabinet}=fixtures(k,j);
  const {bough,cloudlet,spray,paper,pavilion:building}=park(k);
  const {heavens,ridge,stone,grasses,water,shine,spirit}=terrain(k);
  function sprayVase(x,y){
    D(x-6,y-10,["  .-------.  ","   \\     /   ","   /     \\   ","  /  o  .:\\  "," / *    .::\\ ","(   o   ..::)","(      ...::)"," \\ ......::/ ","  '-------'  ","   '-----'   "],["ice","steel","steel","ice","ice","ice","steel","steel","ice","steel"]);
    U([[x,y-10],[x-1,y-16],[x-7,y-19],[x-10,y-29]],"wood");
    U([[x,y-10],[x+3,y-20],[x+8,y-23],[x+10,y-27]],"wood");
    for(const [dx,dy] of [[-10,20],[-7,25],[-11,28],[2,20],[10,26],[6,23],[7,17]]){
      const a=x+dx,b=y-dy;
      L(x+dx*.75,y-dy+2,a,b,"bark");
      D(a-2,b-1,[" .*. ","(*+*)"," '*' "],["rose","pearl","plum"]);
    }
  }
  function fan(x,y,r){
    // Opaque arc, pivot and ten independent ribs. The painted paper is not a luminous window.
    F(x-r-1,y-R(.63*r)-1,r*2+3,R(.63*r)+3);
    for(let i=-r;i<=r;i++)for(let h=0;h<=R(.64*r);h++){
      const u=i/r,v=h/r*1.67,a=Math.atan2(u,v),d=Math.hypot(u,v);
      if(abs(a)>1.24||d>1.015||d<.41)continue;
      const angle=(a+1.24)/2.48*8,fold=angle-Math.floor(angle),rim=d>.954;
      const ch=rim?"_":d<.47?"-":fold<.42?":":".";
      P(x+i,y-h,ch,T(rim?"pearl":"rose",rim?.97: d*.46+.26+.54*fold));
    }
    for(let i=-4;i<=4;i++){
      const u=i*.31,a=x+R((r-1)*sin(u)),b=y-R((r-1)*cos(u)*.6);
      const h=R(y-b);
      if(abs(i)>2){L(x,y,a,b,T("oak",abs(i)===4?1.08:.93),"-");continue;}
      for(let t=1;t<=h;t++){
        const z=R(x+(a-x)*t/h);
        P(z,y-t,abs(i)===0?"|":i<0?"\\":"/",T("oak",.87+.19*t/h));
      }
    }
    D(x-4,y-R(r*.49),[" .     . ","  \\ v /  ","   >@<   ","   / \\   "],["pearl","steel","ice","steel"]);
    S(x-2,y,"-(o)-","light");L(x,y+1,x,y+6,"oak");S(x-1,y+6,"\\|/","rose");
  }
  function sword(x,y,w,side,c){
    const h=R(.26*w),b=x+side*(w-1);
    for(let i=0;i<w;i++){
      const a=x+i*side,oy=i>=w-3?-2:i>=w-9?-1:0;
      if(i<h){
        P(a,y,i%3===1?"X":"=",i%3===1?"oak":c);P(a,y+1,"-",T(c,.81));
      }else{
        P(a,y+oy,i===w-9||i===w-3?side>0?"/":"\\":"_",T("ice",.91));
        P(a,y+oy+1,i===w-1?side>0?">":"<":"-",T("steel",1.03));
      }
    }
    const guard=x+side*h;
    L(guard,y-2,guard,y+2,"oak");S(guard-1,y-2,"(o)","light");S(guard-1,y+2,"(_)","oak");
    L(x,y-1,x,y+1,"oak");P(b,y-2,".",T("ice",1.2));
  }
  function stove(x,y,w){
    for(let j=0;j<13;j++)for(let i=0;i<w;i++){
      const edge=i===0||i===w-1,joint=j%4===0||((i+R(j/4)*8)%15===0);
      P(x+i,y+j,edge?"|":joint?j%4?"|":"-":".",T("steel",edge?1.08:joint?.65:.38));
    }
    for(const a of [x+R(.28*w),x+R(.73*w)]){
      D(a-8,y+5,["    .-------.    ","  .'         '.  "," /     o       \\ ","|  .  /|\\   .  | ","|   )/   \\ (   | ","|  (*)*#*#(*)  | ","'---------------'"],["wood","wood","slate","slate","wine","red","steel"]);
      S(a-4,y+10,"*##*#*#*","oak",1);
    }
    S(x-1,y-1,"["+"=".repeat(w)+"]","steel");
  }
  function steamer(x,y){
    D(x-13,y-15,["          .---.           ","       .-'-----'-.        ","    .-'   :::::   '-.     "," .-'_________________'-.  ","(=======================) ","  |:::..           .:|    ","  |: :   :    :    : |    ","  |==================|    ","  |:::..           .:|    ","  |: :   :    :    : |    ","  |==================|    ","  |:::..           .:|    ","  |: :   :    :    : |    ","  '------------------'    ","   '----------------'     "],["oak","wood","wood","oak","wood","wood","oak","oak","wood","oak","oak","wood","oak","oak","wood"]);
    k.mist(x-2,y-16,9);
  }
  function bun(x,y,c){
    D(x-4,y-4,["  .-^-.  "," /  '  \\ ","(______:)"," '-----' "],[c,c,T(c,.94),T(c,.73)]);
  }
  switch(n){
    case 622:{
      // Side-on veranda. The paper interior is out of frame to the left;
      // the same bank under the building appears here as a shallow crop.
      heavens(224,37);ridge(33,7,14,"slate");
      for(const [x,y,w] of [[2,29,37],[36,24,25],[69,31,21],[179,29,36]])spray(x,y,w,x<100?1:-1,x,.69,true);
      building(124,40,39,22,"slate",.73);
      for(let x=0;x<200;x++)for(let y=41;y<=46;y++){
        const t=q(x/13,y*1.4,74);
        P(x,y,t>.71?"~":t>.53?"-":" ",T("steel",.71),t>.77&&x%4===0?3:0);
      }
      for(let y=9;y<=46;y++)windowSpan(0,y,200);
      for(let a=3;a<205;a+=16)post(a,39,9,T("wood",.87),2);
      beam(0,38,200,"wood");beam(0,46,200,T(trim,.82));
      for(const a of [6,78,162,192])post(a,7,47,trim,6);
      F(0,0,200,8);beam(0,6,200,trim);
      for(let a=0;a<220;a+=16){
        L(a,6,a-14,-4,T("wood",.84));L(a+1,6,a-13,-4,"bark");
      }
      for(let j=49;j<72;j++){
        if([50,52,57,64].includes(j))S(0,j,"-".repeat(200),T("wood",.63));
        for(let a=-130;a<140;a+=36){
          const i=R(112+a*((j-31)/18));
          P(i,j,i<110?"/":"\\",T("wood",.67));
        }
      }
      drop(49,20,"ice");lamp(179,13,"pearl");desk(118,58,74,8,"wood");
      tray(139,55,36);teapot(140,55,"pearl");cup(165,55);
      break;
    }
    case 623:{
      architecture(13,180,47,7,133,29);
      view(96,10,75,32,"oval","sakura",true,.58);
      panel(20,10,70,31,.48,"violet",11);
      fan(53,32,30);
      bedding(35,45,67,"rose");
      D(57,53,["  .-.   .-.  "," (   \\ /   ) ","  '-. V .-'  ","   .- * -.   ","  (._/ \\_.)  "],["pearl","steel","pearl","ice","steel"]);
      desk(114,55,68,10,"wood",7);
      tray(129,52,39,"rose");bun(138,52,"pearl");bun(149,52,"mint");cup(157,52,"ice");
      lamp(15,42,"pearl",true);
      break;
    }
    case 624:{
      architecture(22,175,44,8,68,27,"wood");
      view(34,11,58,22,"wide","sakura");
      panel(108,10,58,32,.46,"jade",11);
      for(const a of [119,155]){
        post(a,19,18,"wood",3);S(a-1,17,"\\___/","oak");S(a-1,25,"\\___/","oak");
      }
      sword(106,17,61,1,"jade");sword(159,25,48,-1,"mint");
      beam(110,37,52,"wood");
      bedding(109,43,51,"jade");desk(8,46,63,10,"wood");bonsai(38,43);
      lamp(98,14,"mint");seat(49,61,31,"jade");
      break;
    }
    case 625:{
      architecture(23,164,46,8,114,27);
      panel(27,11,59,32,.79,"steel",10);view(90,11,24,32,"open","sakura");
      panel(118,11,42,32,.62,"rose",10);
      bedding(46,44,37,"rose",true);
      desk(125,49,38,5,trim,4);sprayVase(143,47);
      lamp(18,15,"pearl");break;
    }
    case 626:{
      architecture(18,180,44,8,83,27,"wood");
      view(24,12,55,17,"rail","sakura");stove(20,35,69);steamer(38,34);
      D(56,26,["        ___        ","      _|___|_      ","    .'-------'.    ","  .============.   ","=|             |=  ","  \\           /    ","   \\_________/     ","    '-------'      "],["steel","ice","steel","steel","wood","steel","steel","steel"]);
      const [a,b]=rack(124,11,42,[11,12],"wood");
      jar(136,a,7,"steel");jar(151,a,4,"jade");
      jar(138,b,7,"jade");books(148,b,12,2);
      for(const x of [98,105,113]){
        L(x,8,x,20,"oak");S(x-2,20,"( o )","steel");S(x-1,21,"'-'","steel");
      }
      desk(64,56,82,11,"wood",8);tray(80,54,38);
      for(let a=0;a<3;a++)bun(87+a*11,54,a===1?"pearl":"ice");
      D(123,49,[" .-----------. ","(-------------)"," \\           / ","  \\         /  ","   '-------'   "],["ice","steel","ice","steel","steel"]);
      k.barrel(159,54,"wood");lamp(86,13,"oak");
      break;
    }
    case 627:{
      architecture(17,182,43,8,80,24,"wood");
      view(43,10,106,25,"rail","sakura");
      for(const [a,r,h] of [[47,10,7],[59,7,5],[71,8,3],[103,9,6],[121,12,8],[135,9,4]])stone(a,40,r,h,"slate");
      bath(24,39,117,21,"wood",true);
      // A few drifting clusters catch the light. Keep a still channel by the bucket.
      for(const [x,y] of [[70,48],[85,45],[104,51],[115,48],[74,54],[92,56],[122,53]]){
        S(x-1,y,"*o.",T("rose",1.07));
        P(x+2,y-1,"'",T("pearl",.97));P(x-4,y+1,".",T("rose",.82));
        S(x-3,y+1,"-~--",T("steel",.88),4);
      }
      spout(35,49,1,"jade");lamp(164,15,"pearl");
      desk(150,53,40,8,trim,5);towel(162,50);
      k.barrel(134,56,"wood");
      break;
    }
    case 628:{
      architecture(24,179,46,7,122,25);
      view(33,11,90,26,"rail","sakura","sliver",.59);
      cabinet(134,25,38,17,"wood");books(139,23,16,2);jar(163,23,5,"plum");
      kotatsu(67,51,78,"rose");tray(89,48,37,"wood");
      teapot(90,48);cup(115,48,"pearl");
      seat(40,49,24,"rose");seat(147,50,29,"plum");
      lamp(20,14,"pearl");drop(140,11,"pearl");break;
    }
    default:throw Error(n);
  }
}
