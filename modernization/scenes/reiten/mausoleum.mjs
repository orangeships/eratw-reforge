import {joinery} from "./joinery.mjs";
export function mausoleum(id,k) {
  const {put:p,text:s,fill:F,line:l,stroke:u,oval,stamp:d,box,tone:t,blend:m,mist,grain:g,field:f,windowSpan}=k;
  const {round:r,abs,sin,cos,PI,sqrt}=Math;
  const vx={rouka:84,doujou:110,jasen:128,yudou:124,shuurou:79}[id]??88;
  const {wood,outside,floor,chamber,panel,vista,desk,stool,kotatsu,hanging,candle,note,scripture,brush,bottle,
   lampStand,beam,post,rack,jar,books,lamp,chest,bedding,caseBox,ash,gold}=joinery(k,true,vx);
  function emblem(x,y,h=7) {
    const rx=h*1.67;
    for(let j=-h;j<=h;j++){
      const w=r(rx*sqrt(1-(j/(h+.24))**2));
      const a=r(rx*.5*sqrt(1-((abs(j)-h*.5)/(h*.5+.08))**2))*(j>0?-1:1);
      for(let i=-w;i<=w;i++){
        const edge=abs(i)===w||abs(j)===h;
        const ch=edge?abs(j)===h?"-":i<0?"(":")":i<=a?i%2?"#":"*":i%3?".":":";
        p(x+i,y+j,ch,edge?"ice":i<=a?m("steel","mint",.56):"slate");
      }
    }
    for(const a of [-1,1])s(x-1,y+r(a*h*.5),a>0?"(o)":" . ",a>0?"light":"night");
  }
  function drape(x,y,w,h,dir,c="violet") {
    for(let j=0;j<h;j++){
      const q=r(w*(.35+.61*abs(cos((j/h)*PI*.83))));
      for(let i=0;i<=q;i++){
        const hl=.68+.34*cos(i/q*PI*5);
        const ch=j===h-1||j===h-3?"=":i===0||i===q?"|":hl>.82?":":hl>.63?".":" ";
        p(x+dir*i,y+j,ch,t(c,hl));
      }
    }
    for(let j=0;j<2;j++)s(dir===1?x-1:x-r(w*.38)-1,y+r(h*.59)+j,"=".repeat(r(w*.38)+3),"oak");
  }
  function standingScroll(x,y,c="mint"){
    l(x,7,x,y-1,"oak");
    s(x-6,y,"o===========o","oak");
    F(x-4,y+1,9,18,":",t(c,.41));
    for(const a of [x-5,x+5])l(a,y+1,a,y+18,c);
    d(x-3,y+3,["   ^   ","  /+\\  "," < | > ","  \\|/  ","   +   ","  --+  ","  / |  "," /  V  ","   :   "],c);
    s(x-6,y+19,"o===========o","oak");
    for(const a of [x-3,x+3])l(a,y+20,a,y+23,c);
  }
  function swords(x,y,w,n=3){
    const h=6*n+4;
    for(const a of [x+8,x+w-10]){
      post(a,y-h,h,wood,3);
      s(a-3,y,"/_______\\","steel");
    }
    for(let i=0;i<n;i++){
      const a=x+i*2,b=y-5-i*6,wid=w-i*3;
      s(a,b,"#"+"X".repeat(9)+"|"+"_".repeat(wid-12)+"/","oak");
      s(a+10,b-1,"|"+"-".repeat(wid-12)+"/","ice");
      s(a+10,b+1,"|","light");
      for(const x of [a+16,a+wid-6])s(x,b,"[=]","steel");
    }
  }
  function rackRobe(x,y,w=36){
    for(const a of [x+2,x+w-5])post(a,y,32,"steel",3);
    beam(x-1,y,w+2,"oak");
    const mid=x+r(w/2);
    d(mid-3,y+2,["   |   ","  / \\  "," /   \\ "],"wood");
    for(let j=0;j<24;j++){
      const sleeve=j<13,h=sleeve?r(w*.35)+Math.min(j,3):r(w*.2)+r((j-13)*.36);
      for(let i=-h;i<=h;i++){
        if(j>=8&&j<13&&abs(i)>=9&&abs(i)<=12){p(mid+i,y+5+j," ","night");continue;}
        const hem=j>=20&&j<=21,cuff=sleeve&&j>=10&&abs(i)>w*.29;
        const sash=j>=9&&j<=11&&abs(i)<=w*.22,gate=j<8&&abs(i)<r((8-j)*.65);
        const ch=j===0?"_":hem||sash||cuff?"=":abs(i)===h?"|":gate?" ":abs(abs(i)-r((8-j)*.75))===0?i>0?"/":"\\":i%5===0&&j>11?"|":i%5===1?":":i<0&&i%2===0?".":" ";
        p(mid+i,y+5+j,ch,sash||cuff||hem?"oak":j>11?t("plum",1.23-i*.026):m("steel","ice",.78-i*.022));
      }
    }
    s(mid-3,y+15,"\\ {O} /","rose");l(mid,y+16,mid-2,y+21,"oak");
    s(x-2,y+32,"_".repeat(w+4),"steel");
  }
  function stonePost(x,y,h,w=7){
    for(let j=0;j<h;j++){
      for(let i=0;i<w;i++){
        const rim=i===0||i===w-1,belt=j===3||j===5||j===h-5;
        const ch=belt?"=":rim?"|":i===1?"|":i<3?":":i===w-2?".":" ";
        p(x+i,y+j,ch,belt?"oak":t("steel",rim?.92:1.07-i*.1));
      }
    }
    for(const a of [y,y+h-2]){
      s(x-2,a,"["+"=".repeat(w+2)+"]","steel");s(x-1,a+1,"_".repeat(w+2),"slate");
    }
  }
  function gardenPool(){
    chamber(17,182,39,7,"stone");
    vista(32,11,73,24,"oct","moon");
    stonePost(21,7,36);stonePost(110,7,36);stonePost(172,7,36);
    panel(125,10,35,24,wood,false);
    // A wide foreshortened pool. Inner and outer arcs share a centre.
    for(let j=-14;j<=14;j++){
      const w=r(82*sqrt(1-(j/14.38)**2));
      const a=abs(j)<12?r(74*sqrt(1-(j/12.2)**2)):0;
      for(let i=-w;i<=w;i++){
        const edge=abs(i)>=a;
        const v=f(i/8,j*1.3,44),side=i<-52||i>52;
        const ch=edge?abs(i)===w&&side?i<0?"(":")":abs(i)===w||j<=-13||j===14?"_":i%13===0?"|":":":v>.75?"~":v>.5?"-":" ";
        p(105+i,52+j,ch,edge?t("steel",j>0?.93:.72):m("pine","mint",v*.86),!edge&&v>.7&&i%4===0?3:0);
        if(j>0&&abs(i)===w)for(let z=1;z<=3;z++)p(105+i,52+j+z,"|",t("slate",.8));
      }
      if(j>=8)s(105-w,52+j+3,"-".repeat(2*w+1),"slate");
    }
    // Water issues from a channel in the stone plinth.
    d(120,28,["        .-----------.        ","      .'_____________'.      ","      |  |         |  |      ","      |  |    _    |  |      ","     /___|___(_)___|___\\     ","    |___________________|    ","       |      |      |       ","       |      |      |       ","     __|_____/ \\_____|__     ","    /___________________\\    "],"steel");
    for(let i=0;i<5;i++)for(let j=0;j<9;j++)
      p(132+i+r(j*.32),33+j,j<4?"/":j%4===0?".":"|",t("mint",.72+g(i,j)*.32),5);
    s(128,42,"-~---~~~----~---","ice",3);
    for(const [x,y] of [[57,51],[82,48],[147,55]])mist(x,y,10,"steel");
    lamp(10,10,"mint");lamp(183,12,"mint");
    k.barrel(14,52,"steel");l(20,54,30,46,"oak");
  }
  function cauldron(x,y){
    // Handle, lid, swelling belly, pedestal and the three feet.
    s(x-3,y-26," ( O ) ","light");s(x-4,y-25,"=-------=","oak");
    for(let j=0;j<17;j++){
      const w=j<5?5+j*3:j<8?14:r(16+3*sin((j-8)*PI/8));
      for(let i=-w;i<=w;i++){
        const q=Math.exp(-((i/w+.56)**2)/.105);
        const band=j===4||j===7||j===15;
        const edge=abs(i)===w;
        const ch=band?"=":edge?i<0?"(":")":q>.8?":":q>.28?".":" ";
        p(x+i,y-24+j,ch,band?"oak":edge?"mint":m("pine","mint",q*.78));
      }
    }
    for(const q of [-1,1]){
      u([[x+q*16,y-17],[x+q*22,y-20],[x+q*24,y-17],[x+q*17,y-13]],"oak");
      u([[x+q*12,y-8],[x+q*14,y-2],[x+q*17,y-1]],"oak");
    }
    d(x-8,y-7,["    .-------.    ","    |   .   |    ","    |  /|   |    ","    | (  )  |    ","    |_______|    ","   /_________\\   ","  '-----------'  "],["oak","wood","oak","oak","wood","steel","slate"]);
    s(x-1,y-4,"**","light",1);mist(x-8,y-25,9,"mint");mist(x+6,y-25,6,"steel");
  }
  function courtLamp(x,y,h,radius) {
    const a=radius;
    for(let j=0;j<=h;j++){
      const w=j<3||j>h-3?a-1:a;
      for(let i=-w;i<=w;i++){
        const rim=abs(i)===w,cap=j===0||j===h||j===3||j===h-3;
        const ch=cap?"=":rim?"|":j<3||j>h-3?":":i%3===0?"#":"*";
        p(x+i,y+j,ch,rim||cap?"steel":m("mint","ice",.53-i*.06),!rim&&!cap&&j>3&&j<h-3?1:0);
      }
    }
    s(x-3,y+h+1," \\___/ ","oak");l(x,y+h+2,x,y+h+4,"wood");
  }
  switch(id){
  case "tato":{
    chamber(14,182,44,8,"wood");
    vista(57,11,112,31,"square","ridge");
    for(const a of [75,151])post(a,10,32,"steel",3);
    hanging(31,11,22,"leaf","peak");
    drape(58,11,18,29,1,"jade");
    bedding(118,43,51,"jade");
    desk(26,55,72,7);
    jar(49,53,8,"steel","oak");
    for(const [a,b]of [[-9,-5],[5,-8],[9,-4],[-4,-10]])u([[49,43],[49+a,43+b],[50+a*1.5,45+b*.83]],"leaf");
    k.tea(61,47);lamp(102,10,"mint");stool(43,64,25,"leaf");
    break;
  }
  case "doujou":{
    chamber(30,173,39,8,"wood");panel(42,11,29,25,wood);panel(138,11,24,25,wood);
    emblem(106,22,9);
    for(const x of [29,78,129,170])stonePost(x,7,34);
    swords(35,43,53,3);
    for(const a of [143,154,165]){
      l(a,16,a-12,43,"oak");l(a+1,16,a-11,43,"wood");
      l(a-9,43,a+8,43,"steel");
    }
    for(const x of [18,184])lampStand(x,47,23,"mint");
    // The training lane is empty in the middle.
    for(const a of [-1,1]){
      l(103+a*14,45,102+a*33,65,"slate");
      s(97+a*32,65,"-----------","steel");
    }
    break;
  }
  case "futsu":{
    chamber(15,180,44,7,"wood");
    vista(29,11,47,26,"square","bamboo",true);
    panel(87,10,20,29);
    swords(117,42,51,4);
    chest(25,52,57,10,"slate");
    k.cushions(39,33,32,2,"steel");
    stool(38,64,37,"steel");
    desk(104,56,66,7,wood,5);
    // Helmet with a crest and overlapping lamellae.
    d(113,37,["  \\             /  ","   \\    .^.    /   ","    \\__/   \\__/    ","   .'  \\   /  '.   ","  /     \\ /     \\  "," /_______V_______\\ ","|=================|"," \\|  | | | | |  |/ ","  |  | | | | |  |  ","  |  |_______|  |  "," /___|-------|___\\ ","|====|=======|====|","/____|_______|____\\","     |       |     ","    /_________\\    "],["oak","oak","oak","steel","steel","steel","oak","steel","steel","steel","slate","steel","slate","wood","wood"]);
    for(let i=0;i<3;i++)s(143,54-2*i,"(_____________)","ice");
    lamp(96,11,"mint");break;
  }
  case "mikono":{
    chamber(28,181,45,9);
    vista(36,12,54,24,"oct","stars");hanging(112,11,26,"violet","sky");
    rackRobe(132,11,43);
    bedding(37,44,49,"plum");desk(101,55,52,7);
    note(109,53);candle(138,52);stool(118,65,29,"plum");
    lampStand(24,58,20,"violet");break;
  }
  case "kyakuman":{
    chamber(18,172,43,6);
    vista(43,9,106,29,"square","moon",true);
    for(const x of [78,133])post(x,9,30,"steel",3);
    drape(22,9,31,31,1);drape(168,9,31,31,-1);
    kotatsu(51,52,86,"violet");k.tea(72,45);
    d(107,45,[" (oo) o  "," (o) (o) ","\\_______/"," --------"],["oak","oak","ice","steel"]);
    stool(11,60,28,"plum");stool(151,61,28,"plum");
    lampStand(181,54,22,"mint");break;
  }
  case "rouka":{
    // Arcade ribs recede around the lightless inner doorway.
    floor(38,"stone");
    for(let j=0;j<=5;j++){
      const x=vx+(j-2)*12;
      l(x,17,vx+(j-2)*46,0,t("steel",.54));
    }
    F(59,13,51,26);
    panel(63,16,43,23,wood,false);emblem(84,27,5);
    for(const [x,y]of [[54,40],[29,49],[2,64],[109,40],[136,49],[178,64]]){
      stonePost(x,Math.max(0,51-y),Math.min(y,y*2-51),y>55?10:7);
    }
    for(const a of [0,1,2]){
      u([[3,3+a],[54,12+a],[116,12+a],[193,1+a]],a===0?"steel":"slate");
      l(0,65-a,54,39-a,"slate");l(116,39-a,199,68-a,"slate");
    }
    for(const [x,y,h] of [[119,16,25],[142,14,35],[188,12,45]]){
      for(const a of [x,x+8])l(a,y,a,y+h,t("steel",.61));
      s(x+2,y+r(h*.59),"(o)","oak");
    }
    for(const x of [43,125]){
      l(x,9,x,18,"oak");courtLamp(x,17,10,4);
    }
    for(const x of [15,160]){
      l(x,6,x,12,"oak");courtLamp(x,12,14,6);
    }

    break;
  }
  case "chouyaku":{
    chamber(17,186,45,8,"stone");
    const [a,b]=rack(28,10,63,[11,13]);
    for(const [x,c] of [[42,"rose"],[58,"mint"],[75,"steel"]])bottle(x,a,c);
    jar(45,b,8,"slate","oak",true);jar(71,b,8,"jade","oak",true);
    vista(119,12,52,18,"oct","bamboo");
    for(const x of [96,110,176]){
      l(x,7,x,17,"wood");s(x-3,17,"=======","oak");
      for(const q of [-6,-3,0,3,6])l(x,18,x+q,26-r(abs(q)*.4),"leaf");
    }
    desk(27,57,75,7,wood,6);
    books(38,54,21,3);bottle(72,54,"ice");bottle(87,54,"rose");
    cauldron(139,57);break;
  }
  case "yudou":gardenPool();break;
  case "zou":{
    chamber(18,172,44,8,"stone");
    for(const a of [18,165])stonePost(a,6,41);
    const [a,b]=rack(32,11,87,[10,11]);
    scripture(40,a,25,2,"steel");caseBox(81,a,26,9);
    books(39,b,16,3);scripture(67,b,16,3);jar(101,b,7,"jade");
    for(let j=0;j<5;j++)l(122+j*5,13+j,132+j*5,48,"steel");
    beam(123,29,34,"oak");
    chest(105,61,65,19,"wood");
    jar(37,57,13,"steel","oak",true);jar(57,63,11,"jade","wood");
    lampStand(86,56,24,"mint");break;
  }
  case "shuurou":{
    chamber(15,186,46,6,"stone");
    vista(30,12,60,25,"oct","ridge");
    vista(116,12,53,25,"oct","ridge");
    for(const a of [17,106,175])stonePost(a,5,43);
    for(const a of [29,154])post(a,14,41,"oak",6);
    beam(22,13,147,"oak");
    // A row of tuned bells hangs from the same carved beam.
    for(let i=0;i<5;i++){
      const x=49+i*23,h=20-i*2,w=8-r(i*.6);
      l(x,16,x,20,"oak");s(x-2,19,"( O )","light");
      for(let j=0;j<h;j++){
        const v=j/h,a=j<4?r(w*(.43+.46*sqrt(j/4))):r(w*(.82+.17*v+.45*v**6));
        for(let i=-a;i<=a;i++){
          const edge=abs(i)===a,band=j===4||j===h-3||j===h-1;
          const shiny=Math.exp(-((i/a+.45)**2)/.18);
          const ch=band?"=":edge?j<5||j>h-5?i<0?"/":"\\":"|":j===0?"-":shiny>.59?":":i>0?".":" ";
          p(x+i,20+j,ch,edge||band?"oak":m("pine","mint",shiny*.84));
        }
      }
      s(x-2,27,"( * )","light");
      l(x,20+h,x,21+h,"oak");s(x-2,22+h," (o) ","light");
    }
    for(const a of [22,149])s(a,55,"/________________\\","oak");
    desk(78,57,57,6);s(90,55,"(O)==================o","oak");candle(122,55);break;
  }
  case "jasen":{
    chamber(27,181,48,8,"stone");
    vista(88,11,69,31,"oct","stars",false);
    stonePost(77,7,41);stonePost(164,7,41);
    d(113,17,["     /\\     ","  .-'  '-.  "," /        \\ ","<    *     >"," \\        / ","  '-.__.-'  "],"violet");
    standingScroll(99,12);standingScroll(151,14,"violet");
    const [a,b]=rack(31,13,38,[10,10]);
    scripture(38,a,22,2);books(42,b,18,3);
    desk(48,55,86,8);candle(61,53);bottle(84,53,"violet");scripture(103,52,22,2);
    mist(83,42,12,"mint");
    k.cushions(147,54,30,2,"violet");stool(60,67,32,"steel");
    break;
  }
  default:throw Error(id);
  }
}
