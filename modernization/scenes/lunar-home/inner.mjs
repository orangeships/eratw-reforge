import {studio} from "../studio.mjs";
import {fittings} from "../domestic.mjs";
import {courtArt} from "./garden.mjs";
import {outside} from "../outside.mjs";
const {round:R,sin,cos,abs,sqrt,PI,max,min}=Math;
export function inner(n,k){
  const {put:P,text:S,fill:F,line:L,stroke:U,stamp:D,tone:T,blend:M,mist,grain:N}=k;
  const v=studio(k,n===1064?84:128,"wood","slate");
  const {view,centre,strip,desk,rug,beam,post,vessel,cushion}=v;
  const f=fittings(k,v),court=courtArt(k),out=outside(k);
  function flame(x,y){
    for(let j=0;j<10;j++){
      const a=R(1.28*sqrt(9-j)),d=R(sin(j*.54)*2);
      for(let i=-a;i<=a;i++)P(x+i+d,y-j,abs(i)===a?(i<0?"(" :")"):i%3?"*":"#",M("red","light",1-(j+abs(i))/11),1);
    }
    D(x-5,y+1,["[=========]"," \\ .:::: / ","  '.:: .'  ","    |||    ","    |:|    "],["oak","wood","wood","steel","steel"]);
    post(x-1,y+6,16,"steel",3);beam(x-6,y+20,13,"wood");
  }
  function attic(){
    v.shell({l:18,r:175,foot:47,top:5,panel:11});
    // A stitched valance hangs below the rafters. Sloping attic ceiling.
    for(let i=0;i<4;i++){
      L(9,23+i,70,-1+i,T("wood",1-i*.16));
      L(192,29+i,120,-1+i,T("wood",1-i*.16));
    }
    view(109,12,50,23,"round",(x,y,w,h)=>{
      k.stars(x+1,y+1,w-2,h-2,36);court.earth(133,22,6);
      out.hills(109,35,51,6,"slate",9);
    },{c:"steel"});
    for(const a of [36,92])post(a,14,44,"wood");
    beam(30,12,72,"wood");
    for(let j=0;j<12;j++){
      const w=55-R(j*.49);
      strip(39,15+j,w,j%4<2?"wine":"steel",j%4<2?"-":".");
      if(j<8)strip(39,15+j,22,T("violet",.96),":");
      if(j===1||j===4||j===7)for(let i=0;i<4;i++)P(41+i*5,15+j,"*","pearl");
    }
    f.bed(35,54,57,"violet","star","wood",0);
    for(const a of [30,95])post(a,32,31,"wood",5);
    beam(29,53,73,"wood");beam(31,61,69,"bark");
    v.ladder(15,69,18,19);
    flame(171,25);
    v.rug(98,70,69,12,"violet","diamond");
    desk(116,52,40,10,"wood",6);
    // A cone party cap rests on the desk, with an open scrapbook.
    for(let i=0;i<11;i++){
      const a=R(i*.83);
      for(let j=-a;j<=a;j++)
        P(142+j,38+i,abs(j)===a?j<0?"/":"\\":(j+i)%5===0?"*":".",i%4<2?"rose":"steel");
    }
    centre(142,37,"o*o","light");
    centre(142,49,"(=================)","pearl");
    v.books(122,51,13,2,"wine");cushion(90,66,26,"wine",6);
  }
  function lute(x,y){
    // A tilted pear-shaped resonator, fretted fingerboard and paired pegs.
    for(let j=0;j<23;j++){
      const a=R(4+8*sin((j/22)**1.56*PI)**.7),dx=R((22-j)*.33);
      for(let i=-a;i<=a;i++){
        const rim=abs(i)===a;
        const ch=rim?j<11?i<0?"/":"\\":j>17?i>0?"/":"\\":"|":j===22?"_":i<-a*.52?":":i>a*.49?".":" ";
        P(x+i+dx,y+j-22,ch,T("wood",rim?1.25:1-i/a*.29));
      }
    }
    U([[x+6,y-18],[x+11,y-36],[x+10,y-39]],"oak");
    for(const d of [-2,-1,1,2]){
      L(x+d,y-6,x+d+11,y-36,T("oak",d===-1?1.24:.82));
    }
    for(let i=0;i<6;i++)centre(x+6+i,y-22-i*2,"[===]","steel");
    for(const i of [-1,1]){
      L(x+11,y-36,x+11+5*i,y-36,"wood");P(x+11+5*i,y-36,"o","oak");
      S(x+4+7*i,y-13,i<0?"( o":"o )","oak");
    }
    centre(x,y-5,"[=======]","steel");beam(x-12,y+1,26,"wood");
  }
  function store(){
    v.shell({l:21,r:171,foot:47,top:6,type:"tiles",panel:10});
    const [a,b]=v.rack(34,9,65,[12,13],"wood");
    for(const x of [44,53,62]){
      D(x-3,a-10,[" _____ ","(  @  )","|  |  |","|  :  |","|  :  |","|8=8=8|","|  :  |","|     |","|     |","'-----'"],
        ["wood","oak","pearl","steel","steel","oak","steel","steel","steel","wood"]);
    }
    v.caseBox(70,a,21,10,"steel");v.books(41,b,24,4,"wood");
    for(let j=0;j<3;j++)v.caseBox(69+j,b-j*4,21-j*2,4,j===1?"wood":"plum");
    v.chest(106,53,39,13,"wood");
    v.chest(54,63,64,15,"jade");
    v.ladder(15,61,14,42);
    v.jar(141,62,9,"steel","wood",true);
    lute(162,57);v.lantern(108,12,"oak","square",6);
    D(83,43,["   ___      ___  ","  / @ \\____/ @ \\ "," (____)====(____)"],["pearl","wood","oak"]);
  }
  function screen(x,y,flip){
    const w=24,h=32;
    for(let i=0;i<w;i++){
      const d=flip?R(i*.153):R((w-i)*.153);
      for(let j=0;j<h;j++){
        const line=j===0||j===h-1||j===h-5,edge=i<2||i>w-3;
        const ch=line?"=":edge?"|":j>h-5?"-":i%4===0?":":".";
        P(x+i,y+d+j,ch,T(line||edge?"wood":"slate",flip?edge?1.21:.78:edge?.97:.54));
      }
    }
    for(const i of [0,w-3]){
      const u=x+i,b=y+(flip?R(i*.153):R((w-i)*.153))+h;
      post(u,b-1,5,"wood",3);
    }
  }
  function dressing(){
    v.shell({l:18,r:184,foot:45,eye:23,type:"boards",panel:8});
    // A painted folding screen casts four shallow angles on the floor.
    for(let i=0;i<4;i++)screen(24+24*i,11,i%2===0);
    for(const [x,y] of [[31,27],[78,22]]){
      D(x,y,["  __         __ ","    '-.   .-'   ","       \\_/  __. ","       / '--'   ","     --'        "],["ice","steel","ice","ice","steel"]);
    }
    D(55,16,["   /|            ","  / /     .----. "," / /    .'  _.-' ","  \\ '-.'..-'     ","   '.___..--o>   ","  _.--'          "],["steel","ice","ice","steel","ice","slate"]);
    for(let i=0;i<5;i++)U([[103+i*2,36],[105+R(4*sin(i)),33-i],[102+3*i,25-i]],"jade");
    v.lantern(16,11,"oak","long",4);
    post(156,14,39,"wood");beam(129,13,54,"wood");beam(144,51,29,"wood");
    f.robe(150,17,"steel","oak");
    f.towel(169,15,10,15,"plum");
    v.rug(60,69,92,14,T("plum",.73));
    desk(61,57,64,7,"wood",6);
    for(let j=0;j<2;j++)f.pillow(70+j,54-j*3,30,j?"pearl":"rose");
    vessel(112,55,[2,2,3,4,4,3],"jade",3);
  }
  function bath(){
    // Offset view under the pitched roof. Three spillways feed a stone pool.
    v.ground(42,26,"tiles","steel");
    view(12,6,172,34,"wide",court.landscape,{c:"steel"});
    for(const x of [18,66,146,175])post(x,3,42,"wood",5);
    for(let i=0;i<3;i++){
      L(70,20+i,93,6+i,T("wood",.84-i*.17));L(146,20+i,123,6+i,T("wood",.84-i*.17));
    }
    beam(0,3,200,"wood");beam(0,40,200,"steel");
    v.lantern(34,10,"oak","long",5);
    f.pool(40,67,137,26,"slate","steel");
    for(const [x,b,a,h] of [[43,49,23,15],[26,51,16,9],[142,47,15,8],[174,46,20,16],[160,49,14,9]])court.rock(x,b,a,h);
    beam(125,34,55,"wood");
    for(let i=0;i<3;i++){
      const x=129+i*10;
      S(x-1,36,"[====]","steel");S(x,37,"\\__/","oak");
      for(let j=38;j<=49;j++)S(x,j,"||||",i===1?"ice":"cyan",5);
      S(x-2,50+i%2,"-~====~~","ice",3);mist(x,47,12);
    }
    f.pail(24,65,"wood");f.towel(96,63,19,7,"ice");
  }
  if(n===1064)attic();
  if(n===1065)store();
  if(n===1066)dressing();
  if(n===1067)bath();
}
