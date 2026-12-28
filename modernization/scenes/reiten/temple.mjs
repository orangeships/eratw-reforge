import {joinery} from "./joinery.mjs";

export function temple(id,k){
  const {put:p,text:s,stamp:d,fill:F,line:l,stroke:u,box,oval,mist,tone:t,blend:m,grain:g,field:f,windowSpan}=k;
  const {round:r,sin,cos,PI,sqrt,abs}=Math;
  const vx={hondou:101,koudou:78,sourou2:141,doma:70,koubou:135,hantsuurou:126}[id]??98;
  const {wood,outside,floor,chamber,panel,vista,desk,stool,kotatsu,hanging,candle,note,scripture,brush,bottle,
    lampStand,beam,post,rack,lamp,chest,caseBox,jar,books,ladder,ash,gold}=joinery(k,false,vx);

  function rail(x,y,w,c="wood"){
    for(let i=0;i<w;i+=13)post(x+i,y,11,c,3);
    beam(x-2,y,w+4,c);s(x,y+6,"=".repeat(w),t(c,.69));beam(x-2,y+10,w+4,t(c,.72));
  }
  function dais(x,y,w){
    for(let i=0;i<6;i++){
      const a=x-i*2;
      if(i===0)s(a,y,"_".repeat(w),"oak");
      else s(a,y+i,(i%2?"=":"-").repeat(w+4*i),t(i%2?"wood":"bark",1-i*.06));
    }
    for(let i=0;i<=3;i++)post(x+3+i*r((w-9)/3),y+6,4,"wood",4);
  }
  function lotusSeat(x,y){
    s(x-24,y,"_".repeat(49),"oak");
    for(let i=-4;i<=4;i++){
      const a=x+i*5;
      d(a-2,y+1,["\\ : /"," \\ / ","  v  "],["light","oak","wood"]);
    }
    beam(x-21,y+4,43,"oak");
  }
  function shrine(x,y) {
    // Mandorla behind a gilt, seated image. The face is kept spare
    // enough to read the shut eyes at the player's normal width.
    for(let i=0;i<=64;i++){
      const a=PI*i/64;
      p(x+r(27*cos(a)),y-8-r(18*sin(a)),".",t("oak",1.05));
      p(x+r(25*cos(a)),y-8-r(17*sin(a)),i%2?"'":"*","wood");
    }
    const statue=[
      "       .--.       ",
      "     .oOOOOo.     ",
      "    (::::::::)    ",
      "    /--.  .--\\    ",
      "  .|    o     |.  ",
      "  || --    -- ||  ",
      "  (|    :     |)  ",
      "   '   .-.    '   ",
      "    \\________/    ",
      "     |      |     ",
      "  _.-'      '-._  ",
    ];
    for(let j=0;j<statue.length;j++)s(x-9,y-22+j,statue[j],j<3?"wood":gold);
    for(let j=0;j<12;j++){
      const a=r(10+7*sin(j*.15));
      for(let i=-a;i<=a;i++){
        const q=i+6-j;
        const ch=abs(i)===a?i<0?"/":"\\":q===0||q===4?"\\":q<0?i%4?":":".":q>7?".":" ";
        p(x+i,y-11+j,ch,t("oak",abs(i)===a?1.03:q<0?.72:q<6?1.1:.55));
      }
    }
    d(x-7,y-11,["      /|\\      ","     / | \\     ","    (  |  )    ","    /     \\    ","  ./       \\.  "],["light",gold,gold,gold,"oak"]);
    for(let i=0;i<5;i++){
      const a=18+r(4*sin(i*.8));
      const line=i===0?"_":i===3?"-":i===4?"=":":";
      s(x-a,y-4+i,line.repeat(2*a+1),t("oak",i===0?.91:i===4?.82:.62));
      p(x-a,y-4+i,"(","oak");p(x+a,y-4+i,")","oak");
    }
    lotusSeat(x,y);
  }
  function bell(x,y){
    // A temple bell is wider at its lip. Raised bands, nail bosses and
    // the striking panel follow the same silhouette as the body.
    d(x-6,y-5,["    ( O )    ","   _| | |_   ","  / o---o \\  "," (___: :___) ","    /===\\    "],["oak","wood","oak","wood","oak"]);
    for(let j=0;j<=27;j++){
      const a=j<8?r(9+11*sqrt(j/8)):j<23?20:20+r((j-22)**1.41*.63);
      for(let i=-a;i<=a;i++){
        const v=i/a;
        const bright=Math.exp(-((v+.45)**2)/.11);
        const band=[0,2,6,14,15,23,25,26,27].includes(j);
        const nail=j>=8&&j<=12&&j%2===0&&abs(i)%5===2;
        const edge=i===-a||i===a;
        const rib=j>6&&j<24&&abs(i)===13;
        const ch=band?j===27?"-":"=":edge?j<7?(i<0?"/":"\\"):"|":nail?"o":rib?"|":bright>.75?":":v>.35?".":bright>.15?"'":" ";
        const c=m("pine","mint",.1+.41*bright);
        p(x+i,y+j,ch,band||nail||rib?t("oak",.84+.18*bright):edge?"mint":c);
      }
    }
    d(x-5,y+16,["  .----.  "," /  .   \\ ","(  (o)   )"," \\      / ","  '----'  "],[gold,"oak","oak","wood","wood"]);
  }
  function gong(x,y,w){
    for(const a of [x+8,x+w-8]){
      l(a-3,8,a,y,"oak");l(a,8,a+3,y,"bark");
    }
    for(let j=0;j<6;j++){
      s(x,y+j,(j===0?"_":j===5?"-":j===2?":":".").repeat(w),t("wood",j===0?1.22:.85));
      for(const a of [x+7,x+10,x+w-8,x+w-5])p(a,y+j,"|","oak");
    }
    d(x-3,y,["  .-. "," / : \\","( (o) )","(   : )"," \\   /","  '-' "],["oak","oak","wood","wood","wood","bark"]);
    s(x+w-1,y+1,")","wood");s(x+w,y+2,")","wood");s(x+w,y+3,")","wood");s(x+w-1,y+4,")","wood");
    u([[x+w-10,y+6],[x+w-13,y+15],[x+w-8,y+19],[x+w-3,y+14],[x+w-7,y+6]],"oak");
  }
  function hearth(x,y){
    for(let j=0;j<12;j++){
      s(x,y-j,":".repeat(53),t("steel",.38+j*.03));
      for(let i=0;i<53;i++)if(j%4===0||i===0||i===52||(i+(j>4?4:0))%9===1)p(x+i,y-j,j%4===0?"-":"|","slate");
    }
    beam(x-2,y-13,57,"steel");
    F(x+10,y-9,19,9);
    d(x+10,y-9,["   .-----------.   ","  /             \\  "," |               | "," |               | "," |               | "," |               | "," |               | "," |               | "," |_______________| "],"steel");
    for(const [a,h] of [[14,3],[18,6],[21,4],[24,3]])for(let i=0;i<h;i++)
      s(x+a+(i%2),y-2-i,i===h-1?"'":"#*",i<2?"red":"oak",1);
    s(x+11,y-1,"====---====----==","bark");
    d(x+6,y-21,["             _              ","            (o)             ","     _______/ \\_______      ","  .-'_________________'-.   ","(o|                     |o) ","  (  ''             ::: )   ","   \\               ::: /    ","    \\_________________/     ","     '---------------'      "],["oak","oak","wood","oak","ice","steel","steel","steel","slate"]);
    mist(x+23,y-22,9,"steel");
    d(x+38,y-18,["  .------.  ","  |:    .|  ","  |:  ...|  ","  \\   .. /  ","   '----'   ","  --------  "],"jade");
  }
  function bowls(x,y){
    for(let j=0;j<3;j++){
      s(x-6,y-j*2-1,"\\__________/","steel");
      s(x-7,y-j*2-2,"--------------","mint");
    }
  }
  function curtain(x,y,w,h,c){
    for(let j=0;j<h;j++){
      for(let i=0;i<w;i++) {
        const ch=i===0||i===w-1?"|":j===0||j===h-1?"=":j===h-3?"-":i%7===0?":":cos(i)>.54?".":" ";
        p(x+i,y+j,ch,t(c,(j===h-1?.82:1)*(.83+.17*sin(i*.74))));
      }
    }
  }
  switch(id){
  case "hondou":{
    chamber(18,182,47,8,"wood");
    for(const x of [28,145])panel(x,12,27,30,"oak",true);
    for(const x of [20,59,137,175])k.post(x,6,5,42,"wood");
    beam(14,7,174,"oak");
    dais(59,43,85);
    shrine(101,36);
    for(const x of [48,154])lamp(x,11,"oak");
    for(const x of [69,133])candle(x,43);
    desk(73,55,57,7,wood,4);
    d(90,47,["    ___        ___    ","   /   '.____.'   \\   ","  (o.___________.o)   ","    \\    . .    /     ","     '._______.'      ","     /_\\     /_\\      "],["oak","oak","light","wood","oak","wood"]);
    for(const x of [97,102,105])l(x,43,x+1,48,"oak");
    mist(98,42,9,"steel");stool(47,65,29);stool(128,65,29);
    break;
  }
  case "koudou":{
    chamber(11,161,41,7,"wood");
    vista(99,12,48,21,"square","temple",true);
    hanging(59,10,24,"leaf","lotus");panel(19,9,18,27,wood);
    dais(30,38,61);desk(41,34,36,5,wood,4);note(50,33);
    lamp(85,12);
    for(const [x,y,w]of [[19,50,42],[91,50,43],[142,50,33],[4,64,49],[106,64,52]]){
      desk(x,y,w,6,wood,4);
      if(w>35)scripture(x+8,y-1,18,1);
      else books(x+8,y-1,18,2);
    }
    brush(145,63);break;
  }
  case "keizou":{
    chamber(12,172,48,6,"wood");
    for(const [x,w] of [[18,52],[73,43],[119,47]]){
      const bases=rack(x,8,w,[8,8,8]);
      for(const [i,y]of bases.entries()){
        if(x===73&&i===0){caseBox(x+9,y,23,7);continue;}
        if(i===2&&x===18){k.books(x+6,y,5);scripture(x+24,y,13,2,"steel");continue;}
        if(i===2&&x===73){books(x+8,y,25,3,"wood");continue;}
        if(i===1&&x===119){caseBox(x+8,y,25,7);continue;}
        if(i===0&&x===119){k.books(x+7,y,7);continue;}
        if(i===1&&x===18){books(x+6,y,19,2);scripture(x+28,y,14,2,"jade");continue;}
        scripture(x+6,y,14,2,i===2?"steel":"oak");books(x+w-20,y,13,2+i%2);
      }
    }
    ladder(152,60,-15,48);desk(36,58,76,8,wood,6);
    note(44,55);scripture(78,56,24,2);candle(69,57);
    break;
  }
  case "doma":{
    chamber(43,115,38,13,"stone");
    vista(53,15,51,18,"square","ridge");
    for(const [x,y,w,h]of [[123,10,26,35],[155,5,36,49],[8,6,27,43]])panel(x,y,w,h,wood,false);
    for(const [x,y] of [[38,46],[117,45],[151,51],[193,60]])post(x,0,y,wood,5);
    lamp(136,11);
    s(158,29,"<o>","oak");s(184,29,"<o>","oak");
    for(const x of [18,28]){
      d(x,52,["  .----. "," /  o   |"," | / \\  |"," |/   \\ |"," |     / "," |    /  "," '---'   "],["wood","steel","oak","oak","wood","wood","bark"]);
    }
    jar(167,62,10,"jade","oak",true);
    break;
  }
  case "living":{
    chamber(27,185,44,7);
    vista(34,12,51,23,"square","pond",true);
    panel(91,11,38,29);
    chest(132,50,42,10);k.vase(154,32,"rose");
    lamp(111,12);kotatsu(54,53,67,"jade");k.tea(70,44);
    stool(13,63,26,"plum");stool(139,67,31,"plum");
    k.cushions(31,38,27,2,"steel");
    break;
  }
  case "sourou":{
    // The open long edge is seen broadside. Moon, far shore and tower
    // are outside. Only the boards, laundry and rail mask precipitation.
    outside.sky(34,8);outside.sun(74,17,6,"ice");
    outside.hall(147,39,32);outside.pine(22,46,37,1,"pine");
    outside.moss(43);floor(48,"wood");
    for(let j=6;j<47;j++)windowSpan(0,j,200);
    for(let j=0;j<6;j++)s(0,j,(j===4?"=":j%2?".":"-").repeat(200),t("wood",j===4?.93:.52));
    rail(0,36,200);
    for(const x of [7,53,112,184])post(x,3,46,wood,5);
    beam(0,5,200,wood);
    l(12,11,55,11,"oak","=");
    curtain(17,12,11,17,"steel");curtain(33,12,15,14,"mint");
    for(const x of [19,25,35,45])p(x,11,"X","light");
    desk(112,57,64,7);k.tea(130,51);
    break;
  }
  case "sourou2":{
    // One-point view, shortened panels at right. Low lamps outline the
    // turn into the guest annex. The little courtyard lies to the left.
    outside.sky(46,21,true);outside.pine(13,48,37,1,"jade");outside.fence(0,48,110,"slate");
    for(let j=0;j<72;j++){
      const near=Math.min(114,Math.floor((j-4)*114/12),Math.floor((70-j)*114/28));
      // The actual triangular opening stops at the beam and the floor,
      // including near the two cropped corners of the viewpoint.
      F(Math.max(0,near),j,115-Math.max(0,near),1);
      if(near>=3)windowSpan(0,j,near);
    }
    const vy=29;
    for(let j=0;j<72;j++){
      const z=(j-vy)/11;
      const a=r(vx-26*abs(z)),b=r(vx+28*abs(z));
      for(let x=Math.max(0,a);x<Math.min(200,b);x++){
        const u=(x-vx)/Math.max(.1,abs(z));
        const line=abs(u-r(u/6)*6)<.52/Math.max(.1,abs(z));
        p(x,j,line?(abs(u)<3?"|":u*z>0?"\\":"/"):" ",t(wood,j<vy?.68:.86));
      }
    }
    F(114,17,57,25);
    panel(117,19,48,19,wood,true);
    for(let j=0;j<72;j++)for(let i=170;i<200;i++){
      const z=(i-vx)/28,h=(j-vy)/z;
      if(abs(h)>11)continue;
      p(i,j,abs(h)<.3||abs(h-5)<.31||abs(h+5)<.31?"-":i%12===1?"|":i%7===3?":":" ",t(wood,.73));
    }
    for(let j=0;j<4;j++)l(0,j,114,16+j,t(wood,j===0?.82:.5));
    u([[0,4],[114,16],[169,16],[199,4]],wood);
    u([[0,70],[114,42],[169,42],[199,56]],wood);
    for(const x of [114,96,65,13]){
      const dist=vx-x;
      const a=Math.max(0,vy-r(.49*dist)),b=vy+r(.46*dist);
      post(x,a,b-a,wood,r(2+dist*.048));
      if(x<114)l(x,b-11,114,36,wood);
    }
    for(const x of [168,185])post(x,vy-r(.49*(x-vx)),r(.94*(x-vx)),wood,4);
    lampStand(81,61,18);lampStand(108,49,14);
    break;
  }
  case "daiba":{
    chamber(15,188,44,7,"wood");
    vista(73,11,51,18,"square","ridge",true);
    const [a,b]=rack(134,9,47,[11,11]);
    for(const y of [a,b]){
      bowls(149,y); if(y===a)bottle(167,y);else bowls(167,y);
    }
    for(const i of [22,37,52]){
      l(i,9,i,15,"oak");d(i-5,16,["  .----.   "," /   .  \\  ","(  .    :) ","(      ::) "," \\    . /  ","  '----'   "],["oak","steel","ice","steel","steel","slate"]);
    }
    beam(17,8,46,wood);
    hearth(38,53);
    desk(98,55,79,10,wood,7);
    k.barrel(150,44,"oak");bowls(119,52);bottle(136,53,"mint");
    jar(23,63,11,"steel","wood",true);
    break;
  }
  case "furo":{
    chamber(27,172,39,6,"stone");
    box(54,10,94,24,"steel");
    for(let j=25;j<33;j++)for(let x=55;x<147;x++){
      const a=f(x/6,j*2,9);
      p(x,j,a>.75?"~":a>.5?"-":" ",t("jade",.82));
    }
    outside.sun(125,16,4,"light");
    for(const [x,y,c] of [[75,25,"pearl"],[95,21,"rose"],[130,28,"rose"]])outside.lotus(x,y,c);
    for(const [x,y] of [[58,21],[108,26],[84,26]]){
      l(x,y+4,x+2,y,"jade");
      d(x,y-3,["  /\\ "," (  )","  \\/ "],["pearl","rose","jade"]);
    }
    panel(33,10,12,22);panel(155,10,12,22);
    lamp(24,10);lamp(173,10);
    for(let j=0;j<=22;j++){
      const a=37-r(j*1.4),w=126+2*r(j*1.4);
      for(let i=0;i<w;i++){
        const rim=i<5||i>w-6||j<2||j>19;
        const q=f(i/7,j*1.3,8);
        const ch=rim?j===0||j===21?"=":i<5?"/":i>w-6?"\\":"-":q>.74?"=":q>.5?"-":" ";
        p(a+i,38+j,ch,rim?t("steel",j===0?1.13:.79):m("pine","mint",q*.9),!rim&&q>.71&&i%5===1?3:0);
      }
    }
    for(let i=0;i<5;i++)s(6,61+i,(i===4?"_":i%3?".":"-").repeat(188),t("steel",.63));
    for(const x of [56,88,135])mist(x,47,11);
    k.barrel(163,49);l(168,54,179,46,"oak");
    break;
  }
  case "koubou":{
    chamber(10,179,43,6,"wood");
    vista(118,9,51,29,"square","temple");
    const [a,b]=rack(22,7,79,[12,13]);
    caseBox(30,a,26,9);scripture(63,a,25,3);jar(40,b,8,"steel");books(55,b,16,4);bottle(85,b,"mint");
    chest(16,57,46,12);chest(127,55,55,13);
    caseBox(145,41,24,9);
    for(const x of [78,96])k.barrel(x,52,"wood");
    lamp(109,14);ladder(4,59,18,43);
    break;
  }
  case "hantsuurou":{
    outside.sky(43,16);
    outside.sun(128,19,6,"ice");outside.fence(0,45,200,"slate");
    outside.pine(3,48,39,1,"pine");outside.pine(197,44,33,-1,"pine");
    outside.moss(46);floor(52,"wood");
    for(let y=6;y<51;y++)windowSpan(0,y,200);
    rail(0,41,200);
    for(const x of [22,173])post(x,1,54,wood,7);
    for(let j=0;j<4;j++)beam(0,j*2,200,j===3?wood:t(wood,.5));
    bell(64,13);gong(96,29,63);
    break;
  }
  default:throw Error(id);
  }
}
