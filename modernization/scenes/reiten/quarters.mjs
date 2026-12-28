import {joinery} from "./joinery.mjs";
export function quarters(id,k){
  const {put:p,text:s,line:l,stroke:u,fill:F,stamp:d,tone:t,blend:m,grain:g,field:f,mist,box,oval}=k;
  const {round:r,abs,sin,cos,sqrt,PI}=Math;
  const {outside,wood,chamber,panel,vista,desk,stool,hanging,scripture,note,brush,bottle,candle,lampStand,post,
    beam,rack,jar,books,lamp,chest,bedding,caseBox,ash,gold}=joinery(k,false,id==="sei"?60:id==="tanuki"?110:93);
  function bundle(x,y,w,c="jade"){
    for(let j=0;j<2;j++){
      const a=x+j*2,b=y+j*4,h=w-4*j;
      s(a,b-4,"  ."+"-".repeat(h-6)+".  ",c);
      s(a,b-3," /"+" ".repeat(h-4)+"\\ ",t(c,1.12));
      s(a,b-2,"("+".".repeat(h-2)+")",c);
      s(a,b-1,"'"+ "_".repeat(h-2)+"'",t(c,.85));
      d(a+2,b-3,["/---\\","  @ )","'---'"],c);
    }
  }
  function highBed(x,y,w,c){
    // A folded quilt on a raised bench. The side returns to the same
    // vanishing point as the tatami borders under the bed.
    desk(x,y,w,5,wood,4);
    bundle(x+6,y-5,w-12,c);
  }
  function mirror(x,y){
    for(let j=-10;j<=10;j++){
      const w=r(14*sqrt(1-(j/10.36)**2));
      for(let i=-w;i<=w;i++){
        const edge=abs(i)>=w-1||abs(j)===10,shine=abs(i+j+5)<1||abs(i+j+1)<1;
        const ch=edge?abs(j)>8?"-":i<0?"(":")":shine?"/":i>w*.58?".":" ";
        p(x+i,y+j,ch,edge?i<0?"light":"oak":shine?"ice":"steel");
      }
    }
    for(const a of [x-16,x+16])post(a-1,y-2,15,"wood",3);
    s(x-18,y+13,"\\______________=====______________/",gold);
    s(x-16,y+14,"---".repeat(11),"wood");
  }
  function pin(x,y){
    u([[x,y],[x+17,y-3]],"light");
    d(x+16,y-5,[" .o. ","o * o"," 'o' "],["rose","pearl","rose"]);
    l(x+20,y-3,x+20,y+1,"oak");
  }
  function ship(x,y) {
    const mast=x+25;
    l(mast,y-25,mast,y-5,"wood");l(x+7,y-2,mast,y-23,"bark");
    l(x+44,y-5,mast,y-23,"oak");
    d(mast+1,y-25,["|----. ","|---'  "],"red");
    for(let j=0;j<15;j++){
      const start=mast-4-r(j*.91),w=mast-start-1;
      const inner=mast+3,b=r(13*sin(j/17*PI*.9)+4);
      s(start,y-21+j,"/".padEnd(w,j===14||j===5||j===10?"-":j%2?".":" "),t("ice",.92-j*.011));
      s(inner,y-21+j,"|"+(j===14?"_":j===6||j===11?"-":j%2?".":" ").repeat(b)+")",t("ice",.77+j*.009));
    }
    for(let j=0;j<6;j++){
      const a=x+j*3,w=55-j*6;
      s(a,y-6+j,"\\"+(j===4||j===0?"=":j===2?"-":":").repeat(w-2)+"/",t(j===0?"oak":"wood",1-j*.08));
      if(j===2)for(let i=5;i<w-5;i+=6)p(a+i,y-4,"o","ice");
    }
    s(x+11,y,"=".repeat(31),"oak");s(x+14,y+1,"-".repeat(25),"wood");
  }
  function anchor(x,y) {
    d(x-8,y,["      .---.      ","      ( o )      ","      '---'      ","        |        ","  o=====+=====o  ","        |        ","        |        ","        |        "," /\\     |     /\\ "," \\      |      / ","  '-.   |   .-'  ","     '==+=='     ","        v        "],["ice","steel","steel","ice","steel","steel","steel","steel","ice","steel","ice","steel","steel"]);
  }
  function birdCage(x,y){
    l(x,1,x,y,"oak");s(x-1,y-1,"(o)","light");
    for(let j=0;j<22;j++){
      const a=j>=9?17:r(17*sqrt(1-((j-9)/9.25)**2));
      for(let i=-a;i<=a;i++){
        const ring=j===0||j===8||j===19||j===21,rib=i%6===0||abs(i)===a;
        const c=ring?"=":rib?j<7?i<0?"/":"\\":"|":" ";
        p(x+i,y+j,c,t("oak",ring?1.02:rib&&abs(i)<a?.74:.95));
      }
    }
    s(x-16,y+16,"-".repeat(33),"wood");
    d(x-8,y+10,["       .--.   ","       (o )>  ","    .-'   )   ","  <___   /    ","  /  '--'     "," /    ||      "],["mint","light","mint","mint","jade","oak"]);
    s(x-18,y+22,"=".repeat(37),"steel");s(x-14,y+23,"-".repeat(29),"slate");
  }
  function rope(x,y){
    for(let j=0;j<8;j++){
      const w=r(12*cos((j-4)/6));
      s(x-w,y+j,"8".repeat(1),t("oak",.87));
      s(x+w,y+j,"8",t("oak",.87));
    }
    d(x-10,y-2,["   .-88888888888-.  ","  88             88 "," 88               88"],"oak");
    d(x-10,y+7,[" 88               88 ","  88             88  ","   '-88888888888-'   "],"oak");
    l(x-1,y+9,x-2,y+18,"oak","8");l(x+2,y+9,x+3,y+15,"wood","8");
  }
  function telescope(x,y) {
    // The optical axis rises to the right. End rings and telescoping
    // sections are normal to that axis in six-by-ten-pixel cells.
    const dx=47,dy=-14,slope=dy/dx;
    for(const a of [-23,4,26]){
      l(x+19,y-1,x+19+a,y+24,"steel");
      l(x+20,y-1,x+20+a,y+24,"slate");
      s(x+17+a,y+25,"[___]","oak");
    }
    for(let i=-2;i<=dx+7;i++)for(let j=dy-6;j<4;j++){
      const q=(i+j*slope*2.78)/(1+slope*slope*2.78);
      const v=j-slope*q,w=q<7?1.2:q<21?2:q<38?3:4;
      if(q<0||abs(v)>w+.15||q>dx+3.4*sqrt(1-(v/4.3)**2))continue;
      const lens=q>=dx-1.6*sqrt(1-(v/4.3)**2);
      const band=abs(q-7)<.8||abs(q-21)<1||abs(q-24)<.62||abs(q-38)<.89||abs(q-42)<.65;
      const ch=lens?abs(v)>3?"-":q>dx+2.4?")":"/":band?"\\":abs(v)>w-.86?"-":v<-1?"'":v<0?":":".";
      p(x+i,y+j,ch,lens?(q<dx+.25?"ice":"steel"):band?"light":t("oak",.93-v*.112));
    }
    d(x+16,y-3,[" [o] ","  |  ","--+--"],["oak","wood","steel"]);
  }
  function biwa(x,y){
    const cx=x+9;
    u([[cx,y-10],[cx+7,y-31],[cx+12,y-33]],"oak");
    for(let j=0;j<19;j++){
      const b=y-19+j,a=r((j<12?.27+.73*sin(j/12*PI*.5):sqrt(1-((j-12)/6.15)**2))*11),pos=cx+3-r(j*.22);
      for(let i=-a;i<=a;i++){
        const edge=abs(i)===a;
        const ch=edge?i<0?"(":")":j===18?"-":j===14?"=":abs(i)<2&&j<14?"|":i<0?":":".";
        p(pos+i,b,ch,edge?gold:abs(i)<2?"ice":t("oak",.81-i*.022));
      }
    }
    for(let i=0;i<3;i++)l(cx+2+i,y-18,cx+6+i,y-31,i===1?"ice":"wood");
    for(let i=0;i<3;i++)s(cx+4+i,y-28-i*2,"o---o","oak");
    for(const d of [-1,1])s(cx-1+5*d,y-9,"()","oak");
    s(cx-5,y,"/_______\\","wood");
  }
  switch(id){
    case "betsu":{
      chamber(15,167,44,8);
      vista(26,13,88,24,"square","temple",true);
      hanging(140,11,26,"steel","lotus");
      bedding(37,44,56,"mint");lampStand(123,54,19);
      desk(136,55,43,6);k.tea(143,47);
      break;
    }
    case "joen":{
      chamber(32,185,43,6);
      vista(41,10,52,29,"round","bamboo");
      panel(99,10,26,29);
      desk(121,44,62,9,"plum",4);
      mirror(155,27);bottle(132,43,"rose");
      bedding(34,44,51,"plum");
      lamp(105,11);
      desk(97,60,57,7,"wood",7);caseBox(127,57,17,8,"plum");pin(104,58);
      break;
    }
    case "hakuren":{
      chamber(21,168,42,7,"wood");
      const [a,b]=rack(28,9,62,[9,11]);
      scripture(35,a,20,2);books(61,a,20,3);
      k.books(34,b,7);scripture(60,b,22,3);
      hanging(106,10,27,"plum","lotus");
      vista(126,13,37,19,"square","bamboo");
      desk(56,55,80,7,wood,7);note(80,53);scripture(105,52,22,2);brush(70,52);
      highBed(141,48,47,"violet");lampStand(34,61,21,"rose");stool(83,68,30,"plum");
      break;
    }
    case "ichirin":{
      chamber(13,168,41,6,"wood");
      panel(40,11,18,25);vista(102,10,59,24,"square","ridge",true);
      beam(61,10,36,wood);rope(78,15);
      bedding(116,41,40,"steel");
      // Striking post with wrapped pads and staggered practice arms.
      post(30,15,44,"oak",7);
      for(const [a,b,w] of [[13,25,22],[38,31,18],[18,41,14]])beam(a,b,w,"oak");
      for(const j of [18,22,36,40])s(29,j,"=========","steel");
      s(21,59,"/_______________________\\","wood");
      desk(59,55,48,7);k.tea(68,46);stool(79,66,31,"steel");lamp(180,13);
      break;
    }
    case "musashi":{
      chamber(26,183,44,8,"wood");
      hanging(43,10,27,"steel","map");
      vista(119,11,53,23,"round","pond");
      desk(32,53,75,8,wood,5);ship(48,49);
      bedding(127,45,44,"steel");lamp(108,10);
      l(108,22,108,29,"wood");anchor(108,29);
      jar(116,64,7,"steel","wood");break;
    }
    case "naizin":{
      chamber(15,182,43,7);
      const [a,b]=rack(24,10,65,[12,10]);
      for(const [x,c] of [[35,"mint"],[54,"violet"],[75,"ice"]])bottle(x,a,c);
      k.books(31,b,6);books(56,b,21,3);
      vista(111,13,57,21,"square","ridge",true);
      highBed(124,47,56,"leaf");
      desk(55,57,66,7);books(66,55,19,4);bottle(95,54,"rose");bottle(108,55);mist(108,44,7,"mint");
      lamp(97,12);
      // Bent search rods and their handles.
      desk(17,58,34,7,wood,4);
      for(const [x,dir] of [[25,1],[44,-1]]){
        l(x,42,x+dir*18,50,"ice");l(x+dir*18,50,x+dir*18,57,"oak","|");
      }
      break;
    }
    case "nohemi":{
      chamber(22,182,45,7,"wood");
      panel(32,12,21,28,"violet");
      vista(59,11,61,28,"square","stars",true);
      birdCage(151,11);
      bedding(40,45,64,"violet");
      lampStand(23,56,20,"violet");
      chest(127,58,50,12,"slate");books(142,45,22,2,"violet");
      break;
    }
    case "sei":{
      chamber(16,152,45,6,"wood");
      hanging(34,11,26,"steel","sky");
      vista(61,9,84,31,"square","stars");
      telescope(83,36);
      desk(18,53,57,7);scripture(28,50,18,1);candle(61,50);note(42,51);
      chest(144,55,44,12,"slate");bundle(149,39,35,"steel");
      break;
    }
    case "tanuki":{
      chamber(40,161,45,10,"wood");
      for(const a of [18,34,52,72,91,116,139,161,183]){
        const x=a<100?a+23:a-23;
        for(let i=0;i<3;i++)l(a,11+i,x,0,t("wood",i===0?.81:.48));
      }
      beam(9,9,181,wood);
      vista(56,14,49,24,"round","ridge");
      // Broad travelling hat and the plaited chin cord below it.
      for(let j=0;j<9;j++){
        const w=3+j*2;
        for(let i=-w;i<=w;i++)p(135+i,16+j,abs(i)===w?i<0?"/":"\\":j===8?"=":i%4===0?"|":":",t("oak",.9-i*.016));
      }
      u([[125,25],[133,34],[145,25]],"wood");
      chest(113,53,55,13,"wood");jar(143,39,9,"jade","oak",true);
      bedding(26,42,48,"wood");desk(60,59,55,7);
      k.tea(71,51);lampStand(179,57,19);
      // Sake jar with a small leaf emblem.
      jar(132,67,10,"wood","oak");d(127,59,[" \\   ___ ","  \\.'  / ","  /__.'  "],"leaf");
      break;
    }
    case "youko":{
      chamber(20,170,43,6);
      vista(76,10,76,25,"square","temple",true);
      panel(27,10,37,28);
      biwa(35,54);highBed(98,46,67,"jade");
      desk(77,58,66,6);note(91,55);
      s(114,54,"(===o=o=o=o=o==)","oak");
      lampStand(68,55,18);stool(87,68,34,"jade");
      break;
    }
    default:throw Error(id);
  }
}
