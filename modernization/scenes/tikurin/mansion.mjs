// 夢幻館. Brass finials and a fanlight recur across the house. Each pane
// gets its own weather opening before the leading and foreground are inked.
import { storeKit } from "../storeroom-furniture.mjs";

export function mansion(id,k) {
  const name=id.slice(8);
  const {put:P,text:S,line:L,fill:F,stamp:D,stroke:U,tone:T,blend:M,windowSpan,stars,moon,motes}=k;
  const {round:R,abs,sin,cos,sqrt,PI}=Math;
  const {room,beam,post,rack,chest,caseBox,jar,books,ladder,bedding,ash,gold}=storeKit(k,100,"steel","slate");
  const dim=T(ash,.48);
  function pane(x,y,r,h,luna=false) {
    const a=R(r*.52);
    for(let j=0;j<h;j++){
      const d=j<a?R(r*sqrt(1-(1-j/a)**2)):r;
      F(x-d-1,y+j,2*d+3,1);
      for(let i=-d;i<=d;i++) {
        const u=x+i,b=R(h*.65+1.6*cos(.13*u)+.9*sin(.31*u));
        if(j>=b)P(u,y+j,j===b?"_":j-b<3?":":".",T("jade",.92-(j-b)*.065));
      }
    }
    stars(x-r+2,y+a,r*2-4,R(h*.32),R(r*.48));
    if(luna)moon(x+R(r*.42),y+a+3,3,true);
    for(let j=0;j<h;j++){
      const d=j<a?R(r*sqrt(1-(1-j/a)**2)):r;
      windowSpan(x-d,y+j,d*2+1);
      for(const s of [-1,1])S(x+s*d-1,y+j,j<a?(s<0?"_/ ":" \\_"):"|:|",T(ash,s<0?.92:.74));
    }
    for(let i=-r;i<=r;i++){
      const v=i/r,t=R(a*(1-sqrt(1-v*v)));
      P(x+i,y+t,abs(v)<.65?"_":v<0?"/":"\\",T("steel",1.16));
      if(abs(v)<.85)P(x+i,y+t-1,"_",dim);
    }
    for(const i of [-1,0,1])L(x,y+a,x+R(i*r*.76),y+R(abs(i)*a*.32),ash);
    for(const i of [-1,0,1])L(x+R(i*r*.5),y+a,x+R(i*r*.5),y+h,ash);
    for(const j of [a,R((a+h)/2)])S(x-r,y+j,"-".repeat(2*r+1),"steel");
    D(x-2,y+a-2,[" .^. ","( * )"," 'v' "],["oak",gold,"wood"]);
    beam(x-r-3,y+h,2*r+7);
  }
  function candle(x,y,h=3) {
    P(x,y-h-2,"'","oak",1);
    P(x,y-h-1,"*","light",1);
    for(let j=0;j<h;j++)S(x-1,y-h+j,"|:|",T("pearl",1-j*.14));
    S(x-2,y,"\\_o_/","oak");
  }
  function chandelier(x,y,n=2) {
    L(x,0,x,y-2,ash);
    for(let j=2;j<y-4;j+=3)P(x,j,"o","wood");
    for(const s of [-1,1])for(let j=1;j<=n;j++){
      const u=x+s*j*8,v=y-j*2;
      U([[x,y],[u-s*4,y+j-1],[u,y+j-3],[u,v]],"wood");
      candle(u,v,2);
      D(u-1,y+j-2,[" | ","<o>"," ' "],["wood",gold,"steel"]);
    }
    D(x-3,y-6,["  .^.  "," ( : ) ","  \\ /  ","  [=]  ","  / \\  "," / : \\ ","(_-o-_)","  \\ /  ","   o   ","   !   ","  <+>  ","   '   "],["oak","wood",gold,"wood"]);
  }
  function rug(x,y,w,h,c) {
    for(let j=0;j<h;j++){
      const r=R(w/2*(1+j/(y-28)));
      F(x-r,y+j,2*r+1,1);
      if([0,2,h-1,h-3].includes(j))S(x-r,y+j,(j===0||j===h-1?"=":"-").repeat(r*2+1),T(c,.83));
      for(const s of [-1,1]){
        P(x+s*r,y+j,s<0?"/":"\\",c);P(x+s*(r-4),y+j,":",T(c,.68));
      }
      if(j===1||j===h-2)for(let i=-r+5;i<r-5;i+=10)S(x+i,y+j,"~o~",M(c,"oak",.34));
    }
  }
  function table(x,y,w,h=12,c="wood") {
    for(const u of [x+2,x+w-4]) {
      post(u,y+2,h,c,3);
      D(u-1,y+3,["(=o=)"," \\ / "," [=] "],[gold,c,c]);
    }
    for(let j=0;j<4;j++)S(x+3-j,y-3+j,(j===0?"_":j===3?"=":".").repeat(w-6+2*j),T(c,j===0||j===3?1.18:.64));
    S(x,y+1,"-".repeat(w),T(c,.84));
    S(x,y+2,"=".repeat(w),T(c,.53));
  }
  function bouquet(x,y,c="rose") {
    for(const [i,j] of [[-9,-10],[10,-12],[5,-15],[-4,-16],[0,-12]]) {
      L(x,y-4,x+i,y+j,"jade");
      S(x+i*.55-3,y+j+4,i>0?"  |__/)":"(\\__|  ","leaf");
      D(x+i-2,y+j-1,[" .*. ","(*o*)"," '*' "],[M(c,"light",.5),c,T(c,.78)]);
      P(x+i,y+j,"@","wood");
    }
    D(x-5,y-8,["  .-----.  ","   \\ : /   ","  .'   '.  "," / '   : \\ ","| :    .. |"," \\ .   : / ","  '-___-'  ","  (=====)  "],["light","oak","ice","steel","mint","steel","steel","oak"]);
  }
  function chair(x,y,w,c) {
    F(x,y,w,14);
    for(let i=0;i<w;i++){
      const u=R(2*cos(i/(w-1)*PI)**2);
      for(let j=u;j<11;j++) {
        const fold=(i+2)%9;
        P(x+i,y+j,j===u?"_":j===u+1?"=":fold===0?"|":fold<3?":":j===5&&fold===5?"o":fold>6?".":" ",
          j===u?"oak":T(c,.94+.26*sin(i*.7)-.021*j));
      }
    }
    for(const i of [-2,w-3]) {
      post(x+i+1,y+8,11,"wood",3);
      D(x+i,y+6,[".---.","( @ )","'---'"," \\ / "],[gold,c,"wood","bark"]);
    }
    for(let j=0;j<5;j++)S(x+2,y+10+j,["_",".","=","-","="][j].repeat(w-4),T(c,1.24-.15*j));
  }
  function door(x,y,w,h) {
    F(x,y,w,h);
    for(const u of [x,x+w-3,x+R(w/2)-1])post(u,y,h,"wood",3);
    for(const u of [x+5,x+R(w/2)+3])for(const [a,b] of [[y+3,y+h-12],[y+h-9,y+h-4]]){
      const r=u+R(w/2)-9;
      U([[u,a+1],[u+2,a],[r-2,a],[r,a+1],[r,b-1],[r-2,b],[u+2,b],[u,b-1],[u,a+1]],"bark");
      L(u+1,a+1,u+1,b-1,"wood",":");
      if(a===y+3)D((u+r)/2-2,a+3,["  |  "," / \\ ","< * >"," \\ / ","  |  "],["bark","wood","oak","wood","bark"]);
    }
    for(const i of [-4,4])D(x+R(w/2)+i-1,y+h-15,[".o.","(@)"," | "],["oak","light","wood"]);
    beam(x-2,y-2,w+4,"wood");beam(x-3,y+h,w+6);
  }
  function bedroom(x,c) {
    const y=38,w=48;
    for(let i=0;i<w;i++){
      const j=R(3*cos(i*PI/w)**2);
      F(x+i,y-10+j,1,11-j);
      S(x+i,y-10+j,"_","oak");
      S(x+i,y-9+j,"=",c);
      if(i%6===0)P(x+i,y-4,"o",c);
    }
    for(const i of [-1,w-2]) {
      post(x+i,22,19,"wood",3);
      D(x+i-1,19,["  ^  "," (o) "," [=] "],["oak",gold,"wood"]);
    }
    bedding(x,y,w,c);
    for(const i of [-10,w+9])post(x+i,y+10,10,"wood");
    beam(x-10,y+13,w+23,"wood");
    if(name==="gengetsu-room"||name==="mugetsu-room"){
      beam(x-4,18,w+8,c);
      for(let i=0;i<w;i++){
        const d=abs(i-w/2)/(w/2);
        const h=R(2+4*(1-d*d)+13*d**12);
        for(let j=0;j<h;j++)P(x+i,21+j,j===h-1?"~":i%7===0?"|":i%7<4?":":".",T(c,j===h-1?1.2:.73+.21*sin(i*.91)));
      }
    }
    D(x+19,26,["  _ .^. _  ","(  \\ * /  )"," '-._V_.-' "],["oak","light",c]);
  }
  function outside(garden) {
    stars(1,1,197,24,75);moon(138,13,6,true);
    for(let x=0;x<200;x++){
      const a=R(24+4*sin(x*.066)+.8*sin(x*.41));
      const b=R(31+2*sin(x*.094)+sin(x*.73));
      for(let j=a;j<b;j++)P(x,j,j===a?"_":j===a+1?":":".",T("steel",.63-.06*(j-a)));
      for(let j=b;j<38;j++)P(x,j,j===b?"^":j-b<2?"|":":",T("jade",.6+.14*sin(x*.35)));
    }
    for(let y=38;y<70;y+=3)for(let x=y%7;x<200;x+=7){
      if(garden&&abs(x-92)<(y-33)*1.7)continue;
      S(x+R(2*cos(x+y)),y+R(sin(x+y)),y<47?"*":"(*)",T("oak",.65+.22*sin(x*.044+y)));
      S(x,y+1,"\\|/",T("leaf",.56));
    }
    if(garden){
      for(const s of [-1,1]){
        L(92+s*11,38,92+s*68,71,"slate");
        for(let y=41;y<=70;y+=5)S(87+s*(y-36),y,"--.___..--","slate");
      }
      for(const [x,y] of [[21,51],[57,44],[125,44],[164,51]]){
        post(x,y-13,13,ash,5);
        beam(x-3,y-14,11);beam(x-3,y-2,11);
        D(x-1,y-18,["  .^.  "," ( : ) ","  \\_/  "," [===] "],["ice","steel","steel","slate"]);
      }
      for(const [x,y] of [[7,53],[34,58],[17,62],[47,67],[152,60],[183,53],[171,65],[196,69]]){
        L(x,y,x-3,72,"jade");
        D(x-6,y-3,["   \\ | /   "," .-.*+*.-. ","--*(@@@)*--"," '-'*+*'-' ","   / | \\   "],["oak","light","oak","oak","wood"]);
        S(x-8,y+4,"(\\___\\|___/)","leaf");
      }
      motes(12,"light","..*+",.1);
      return;
    }
    for(let j=0;j<54;j++)windowSpan(0,j,200);
    for(let x=10;x<200;x+=12){
      D(x-3,44,["(=====)"," \\ : / ","  ) (  ","  | |  "," / : \\ ","( : . )"," \\ _ / ","  | |  ","  | |  "," [===] "],["steel",ash,ash,"slate"]);
    }
    F(0,54,200,18);beam(0,42,200);beam(0,54,200);
    for(const x of [8,183])post(x,0,60,ash,8);
    for(let x=-40;x<240;x+=25)L(100+(x-100)*.62,57,x,72,dim);
    if(name==="veranda"){
      U([[12,14],[54,18],[113,15]],ash);
      for(const [x,y,h,c] of [[20,15,18,"mint"],[41,17,22,"pearl"],[78,17,13,"steel"]]){
        const w=h===22?29:15;
        F(x,y,w,h);
        for(let i=0;i<w;i++){
          const t=sin(i*.6);
          for(let j=0;j<h;j++)P(x+i,y+j,j===0||j===h-2?"=":i===0||i===w-1?"|":t>.6?":":t<-.7?".":" ",T(c,.87+.17*t-j*.009));
        }
        for(const i of [1,w-3])S(x+i,y-1,"[]","oak");
      }
      table(83,52,48,10);jar(96,50,5,"steel");
    } else {
      chair(18,42,32,"jade");table(60,51,58,11);bouquet(79,50,"oak");
      D(94,47,["(    )o"," \\__/  ","------ "],"pearl");
      bouquet(168,63,"rose");
    }
  }

  if(["genmukan-garden","veranda","terrace-genmukan"].includes(name)){
    outside(name==="genmukan-garden");
    return;
  }
  if(name==="genmukan-corridor"){
    room(75,125,37,19);
    pane(100,20,11,13);
    for(const s of [-1,1]){
      for(const d of [31,47,77]){
        const x=100+s*d,y=R(28-.36*d);
        post(x-2,y,57-y*2,ash,d>60?6:4);
        for(const j of [1,3,9])L(x,y+j,x+s*d*.6,y*1.6-17+j,T(ash,.68));
        if(d>45)candle(x+s*6,y+12);
      }
    }
    rug(100,38,24,34,"plum");chandelier(100,13,1);
    return;
  }
  room();
  switch(name){
    case "genkan":
      pane(49,13,13,24);pane(149,13,13,24,true);
      door(71,14,56,31);rug(99,49,52,12,"jade");
      table(11,44,45);bouquet(36,43,"pearl");chest(144,56,44,11,"wood");
      chandelier(99,11);
      break;
    case "genmukan-hall":
      for(const x of [58,100,142])pane(x,11,16,24,x===100);
      for(const s of [-1,1]){
        for(let i=0;i<13;i++){
          const x=s<0?11+4*i:141+4*i,y=31+2*i;
          S(x,y,"_".repeat(41),ash);S(x,y+1,"=".repeat(41),dim);
        }
        for(let i=0;i<7;i++)post(100+s*(84-i*8),21+i*4,10,"wood",3);
        for(let i=0;i<2;i++)L(101+s*84,21+i,101+s*36,45+i,i?"wood":"oak");
        post(99+s*36,44,15,ash,5);
      }
      rug(100,49,40,21,"wine");chandelier(100,16);
      break;
    case "empty-genmukan":
      pane(74,12,21,26,true);
      for(const x of [36,110,158])post(x,9,36,T(ash,.76));
      door(119,15,34,30);
      motes(7,"steel","'..",.14);
      break;
    case "store-genmukan": {
      const [a,b]=rack(43,12,62,[12,14]);
      books(49,a,17,4);caseBox(73,a,24,9,"jade");jar(57,b,9,"steel");books(79,b,16,5);
      ladder(11,56,15,40);chest(38,59,45,14,"wood");caseBox(76,64,32,11,"jade");
      chair(144,31,39,"plum");table(111,44,51,14);jar(147,43,7);
      chandelier(124,18,1);
      break;
    }
    case "living-genmukan":
      pane(68,12,21,25); pane(125,12,21,25,true);
      rug(100,48,89,19,"jade");
      chair(54,30,78,"jade");chair(14,41,41,"steel");chair(142,40,38,"steel");
      table(66,51,69,10);books(76,50,15,2);bouquet(108,50,"rose");
      chandelier(95,17);
      break;
    case "dining-room":
      for(const x of [54,100,146])pane(x,12,17,23,x===146);
      for(const x of [32,67,103,138])chair(x,32,25,"plum");
      table(21,44,157,17);
      for(let j=0;j<11;j++)for(let i=0;i<164;i++){
        const t=cos(i*.32+j*.086);
        P(18+i,44+j,j===0?"=":j===9?"-":j===10?"~":i===0||i===163?"|":t>.75?":":t<-.4?".":" ",T("ice",.98-.026*j+.16*t));
      }
      for(const x of [36,72,113,148])D(x,41,[" .-------. ","( (_____) )"," '-------' "],["pearl","steel","ice"]);
      for(const x of [59,134])candle(x,42,6);
      bouquet(98,43,"rose");chandelier(98,15);
      chair(44,49,32,"plum");chair(123,49,32,"plum");
      break;
    case "bathroom":
      pane(122,11,19,20,true);
      table(13,42,48);jar(27,41,6,"mint");books(39,41,16,2,"pearl");
      for(const x of [85,154])D(x,53,["( )"," | ","(_>"],"oak");
      for(let i=0;i<17;i++){
        const d=R(48*sqrt(1-(i/17)**2*.75)),x=120-d;
        F(x,37+i,d*2,1);
        for(let j=-d;j<d;j++){
          const t=j/d;
          P(120+j,37+i,i<3?"=":i===16?"_":abs(t)>.98?"|":t<-.69?":":t>.4||i>13?".":" ",T("ice",i<3?1.06:.81-i*.021-.21*t));
        }
      }
      for(let j=0;j<5;j++){
        const d=R(47*sqrt(1-((j-2)/2.1)**2));
        S(120-d,34+j,(j===0||j===4?"_":"~").repeat(2*d),j===0||j===4?"ice":T("cyan",.72),j===2?3:0);
      }
      D(78,27,["   .----.  ","  //    \\\\ ","  ||    [] "," -++-      ","  ||       ","  ||       ","  ||       ","  ||       "," _||_      "],["oak","steel","ice"]);
      candle(52,40,5);chandelier(69,15,1);
      break;
    case "wc-genmukan":
      pane(124,12,13,15);door(37,14,38,31);
      table(80,42,38);jar(91,41,4,"jade");
      D(98,36,["   .-.  ","   | |  ",".__|_|__.", "\\       /"," '-----' "],"ice");
      F(129,31,26,21);
      D(129,31,[
        "  .------------------.  ","  |==================|  ","  |  o          .... |  ","  |             .... |  ",
        "  |             .... |  ","  |__________________|  ","  |__________________|  ","    ||            ||    ",
        " .--------------------. ","/   .--------------.   \\","|  (________________)  |","'======================'",
        " \\                  . / ","  \\               .: /  ","   '.__        __.-'    ","       |      .|        ",
        "      /       .:\\       ","     /___________\\      ","    (=============)     ",
      ],["ice","steel","steel","ice"]);
      chandelier(96,16,1);
      break;
    default: {
      const left=["elly-room","mugetsu-room","yuuka-room"].includes(name);
      const c={"elly-room":"wine","kurumi-room":"plum","gengetsu-room":"rose","mugetsu-room":"violet","yuuka-room":"jade"}[name];
      if(!c)throw Error(id);
      const x=left?78:122;
      pane(x,11,21,24,true);
      rug(102,50,66,16,c);
      bedroom(left?35:113,c);
      if(name==="elly-room"){
        chest(103,54,42,12,"wood");
        for(let i=0;i<3;i++)L(151+i,57,171+i,15,["oak","wood","bark"][i]);
        for(let i=0;i<=46;i++){
          const y=R(15+14*(1-i/46)**2),h=R(5*i/46);
          F(126+i,y,1,h+1);
          P(126+i,y,"_","steel");P(126+i,y+h,"_","ice");
          for(let j=1;j<h;j++)P(126+i,y+j,j===1?":":".","steel");
        }
        D(167,16,["/--[=]--","   <o>  ","  /:/   "," /:/    ","/:/     "],"oak");
        chandelier(30,16,1);
      } else if(name==="yuuka-room"){
        table(108,41,60);bouquet(128,40,"oak");jar(155,40,6,"mint");
        bouquet(22,58);bouquet(174,61,"oak");chandelier(42,17,1);
      } else if(name==="kurumi-room"){
        table(24,44,62);books(33,43,13,2,"rose");caseBox(60,43,17,7,"plum");
        D(64,33,["(\\   /)","  >@<  "," /   \\ "],"rose");
        for(let j=-9;j<10;j++){
          const d=R(11*sqrt(1-(j/10)**2));
          for(let i=-d;i<=d;i++)P(51+i,26+j,abs(i+j+6)<2?"/":abs(i+j-2)<3?".":" ",T("steel",.66));
        }
        for(let i=0;i<64;i++){
          const a=2*PI*i/64;P(51+11*cos(a),26+10*sin(a),"o","oak");
        }
        for(const x of [47,53])L(x,36,x,41,"wood");
        S(45,28,"/ /   /","steel");chandelier(85,16,1);
        jar(94,56,6,"rose");
      } else if(name==="mugetsu-room"){
        chair(137,35,37,c);table(97,47,34);books(106,46,16,3,c);
        for(const [u,v] of [[130,15],[151,22],[165,13]]){
          L(u,8,u,v,dim);
          D(u-3,v,["   |   "," --+-- ","  / \\  "],["steel","ice","violet"]);
          P(u,v+1,"*","light",2);
        }
        chandelier(41,14,1);
      } else {
        chair(20,34,42,c);table(66,46,35);candle(81,43,6);
        for(const x of [43,91]) {
          L(x,8,x,16,"wood");
          D(x-5,16,["  .-^^-.  "," / .  : \\ ","( .    : )"," \\ .  : / ","  '-__-'  ","    ||    ","    o     "],["oak","pearl","rose","oak"]);
          P(x,18,"*","light",1);
        }
        bouquet(163,58,"rose");chandelier(155,16,1);
      }
    }
  }
}

