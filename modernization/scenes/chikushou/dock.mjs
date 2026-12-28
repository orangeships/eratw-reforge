import {studio} from "../studio.mjs";
import {fittings} from "../domestic.mjs";
import {metropolis} from "./waterfront.mjs";
import {outside} from "../outside.mjs";
const {round:R,sin,cos,abs,PI,sqrt}=Math;
export function dock(n,k){
  const {put:P,text:S,line:L,stroke:U,fill:F,stamp:D,tone:T,blend:M,mist,stars}=k;
  const v=studio(k,n===654?77:127,"steel","slate");
  const {shell,post,beam,centre,strip,desk,view,lantern,board,vessel}=v;
  const f=fittings(k,v);
  const {horizon,block}=metropolis(k);
  const {ripples}=outside(k);
  function boats(x,y,w,h){
    const b=y+R(h*.66);
    stars(x+1,y,w-3,h-8,39);
    horizon(x,b,w-4,h*.28,1);
    for(const a of [x+12,x+19]){
      F(a,b-10,4,10,"|","slate");strip(a-1,b-10,6,"wood","=");
      S(a,b-11," ++","red",2);
    }
    if(n===653)D(x+20,b-6,["          |          ","         _|_         ","       _|###|__      "," ____.'-------'---./ ","  \\:::::::::::::::/  ","   '============='   "],["steel","steel","oak","steel","slate","steel"]);
    if(n===654){
      k.moon(x+35,y+8,4,true);
      block(x+27,b+1,13,7,"slate","oak",0,.66);
    }
    ripples(x,x+w,b,y+h-b-1,()=>true,"slate",x+27);
  }
  function pipe(x,y,w,h){
    for(let j=0;j<h;j++){
      const rim=j%16===3||j%16===5;
      if(rim)S(x-1,y+j,"["+"=".repeat(w)+"]","wood");
      else for(let i=0;i<w;i++){
        const a=sin((i+1)/w*PI+.39);
        P(x+i,y+j,i===0||i===w-1?"|":i===2?":":".",T("wood",.39+.72*a));
      }
    }
  }
  function gauge(x,y){
    D(x-9,y-6,[
      "     .------.     ",
      "   .'   |    '.   ",
      "  /  .      .  \\  ",
      " |  '      / '  | ",
      " | -     /    - | ",
      " |     (o)      | ",
      " |  '        '  | ",
      "  \\    ----    /  ",
      "   '.        .'   ",
      "     '------'     "
    ],["oak","steel","steel","oak","ice","oak","steel","steel","wood","oak"]);
    centre(x,y+4,"[===]","wood");
  }
  function cooking(){
    shell({l:17,r:174,foot:44,top:5,panel:16,type:"tiles"});
    view(98,10,66,27,"wide",boats,{bars:16,c:"steel"});
    pipe(21,0,8,46);
    // A cast-iron stockpot sits on a two-door range.
    F(39,36,49,17);
    beam(36,36,55,"steel");beam(36,51,55,"slate");
    for(const x of [39,64]){
      post(x,36,18,"slate",3);
      D(x+4,40,[" .---------------. "," |       o       | "," |  .---------.  | "," |  |         |  | "," |  |         |  | "," |  '---------'  | "," '---------------' "],"steel");
      for(let j=0;j<2;j++)S(x+9,43+j,j?"**#@##***":" .^** ^  ","red",1);
    }
    post(86,36,18,"slate",3);
    vessel(63,36,[18,19,19,19,19,19,19,18,18,17,16,15,13,12],"steel",2);
    centre(63,21,".----------------------------------.","ice");
    for(const x of [39,82])D(x,24,[".----.","|    |","'----'"],"oak");
    L(73,22,89,10,"oak");L(74,22,90,10,"wood");
    for(const a of [49,61])mist(a,20,8);
    beam(29,6,38,"wood");
    for(const [x,h] of [[34,12],[45,9],[57,8]]){
      L(x,8,x,8+h,"steel");
      D(x-3,8+h,[".-----.","(  .  )"," '---' "],"steel");
    }
    lantern(169,12,"oak","square",3);
    // Low table: big rice bowl, chopsticks, flask and the ladle.
    v.rug(90,70,98,16,"wine","diamond");
    desk(94,55,82,9,"wood",9);
    f.bowl(116,51,21,"ice");D(110,44,["  ..---...  ",".':'.''.:'. "],"pearl");
    L(119,46,129,36,"oak");L(122,46,134,36,"wood");
    vessel(148,51,[2,2,2,2,3,5,6,6,6,5,5],"jade",6);
    f.bowl(161,54,12,"wood");
    v.cushion(62,66,27,"wood",6);
  }
  function quarters(){
    shell({l:9,r:172,top:6,foot:45,panel:0,eye:30});
    for(let x=10;x<172;x+=20){
      for(let y=8;y<43;y+=6)P(x,y,"o",T("steel",.54));
      L(x+1,7,x+1,43,T("slate",.68));
    }
    view(100,8,54,26,"round",boats,{c:"oak"});
    // Rivets follow the porthole, never cross its aperture.
    for(let i=0;i<16;i++){
      const a=PI*i/8;
      P(127+R(cos(a)*31),21+R(sin(a)*15),"o","wood");
    }
    pipe(174,0,6,46);
    for(const i of [18,86])post(i,2,46,"wood",5);
    // Two suspended slings. The upper blanket is rolled away.
    for(const [b,fold] of [[17,4],[36,6]]){
      for(let i=0;i<=66;i++){
        const depth=sin(PI*i/66),lift=R(depth*fold);
        for(let j=0;j<=R(depth*6);j++){
          const ch=j===0?"_":j===R(depth*6)?"=":(i+j)%6===0?"\\":":";
          P(22+i,b+lift+j,ch,T(j===0?"oak":"jade",.97+.19*cos(i*.29)+j*.045));
        }
      }
      for(const i of [21,87])S(i-1,b,"(8)","oak");
    }
    f.pillow(37,43,21,"ice");f.pillow(53,22,19,"steel");f.towel(64,42,16,12,"steel");
    v.ladder(10,56,10,40);
    v.chest(109,58,51,16,"wood");
    v.books(139,41,17,2,"steel");
    v.vessel(117,41,[3,4,5,6,6,5],"jade",5);
    lantern(42,4,"oak","square");
    D(36,57,["    ___       ___ "," .-'  _|   .-'  _|","(   .__|  (   .__|"," '-----'   '-----'"],"wood");
  }
  function engine(){
    shell({l:13,r:188,foot:43,eye:26,panel:9,type:"tiles"});
    for(const x of [22,36,145,174])pipe(x,5,x===36?5:8,39);
    for(let i=0;i<3;i++)strip(41,11+i*2,104,T("wood",.86-i*.21),i===0?"=":"-");
    // Cylindrical water heater, two controls and an L-shaped outlet.
    for(let j=0;j<35;j++)for(let i=-15;i<=15;i++){
      const q=cos((i+4)*.145),belt=j===0||j===3||j===31||j===34;
      const ch=abs(i)===15?"|":belt?"=":i===-8||i===-9?":":i>5?".":" ";
      P(159+i,13+j,ch,T(belt?"oak":"wood",belt?.81:.73+.42*q));
    }
    gauge(160,24);centre(160,37,"(+)    (+)","oak");
    pipe(110,11,7,21);
    for(let j=0;j<4;j++)strip(108,31+j,38,j===0?"oak":"wood",j===0||j===3?"=":":");
    beam(105,34,17,"wood");
    f.ovalTub(45,64,88,"oak","wood",18,12);
    for(let j=37;j<46;j++)S(111,j,"||||","ice",5);
    S(106,46,"~~=~~==-~~=-","mint",3);
    f.towel(55,49,13,13,"ice");
    f.pail(168,65);
    desk(12,56,24,8,"wood",5);
    vessel(24,54,[2,2,3,4,4,4,4,4],"jade",2);
    lantern(70,18,"oak","orb",15);
  }
  if(n===653)cooking();else if(n===654)quarters();else engine();
}
