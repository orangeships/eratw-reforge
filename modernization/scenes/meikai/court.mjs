import { fixtures } from "./fixtures.mjs";
import { joinery } from "./joinery.mjs";
import { terrain } from "./terrain.mjs";
import { park } from "./park.mjs";

const {abs,round:R,sin,cos,PI,min,max,sqrt}=Math;
export function cabin(n,k){
  const {put:P,text:S,fill:F,stamp:D,line:L,stroke:U,tone:T,blend:M,field:q,grain:g}=k;
  const {architecture,view,panel,beam,desk,bedding,seat,books,jar,rack,teapot,cup,lamp,tray,post,chest,caseBox,trim}=joinery(k,n);
  const {cairn,stone}=terrain(k);
  const {bough}=park(k);
  function vine(x,y,w,h){
    let prev=0;
    for(let i=0;i<w;i++){
      const a=R(sin(i/w*PI)*h+sin(.26*i)*1.2);
      P(x+i,y+a,prev===a?"~":prev<a?"\\":"/",T("jade",1.07));prev=a;
      if(i%10===4)D(x+i-3,y+a,["  /|\\  "," (/|\\) ","   V   "],["leaf","jade","pine"]);
    }
    for(const i of [9,28,w-13]){
      const a=R(sin(i/w*PI)*h+sin(.26*i)*1.2);
      L(x+i,y+a,x+i,y+a+3,"jade");
      D(x+i-4,y+a+3,["  . . .  "," (o)o(o) "," (o)(o)  ","  (o)o   ","   (o)   ","    o    "],["violet","violet","violet","plum","plum","plum"]);
    }
  }
  function fish(x,y,c){
    L(x,y-8,x,y-1,trim);
    D(x-3,y-1,["\\    / "," \\__/  ","  ||   "," /.:\\  ","( : |> ","( : |  "," \\o /  ","  V    "],[c,c,c,c,T(c,1.31),c,"ice",c]);
  }
  if(n===606){
    architecture(18,170,44,7,87,28,"wood");
    view(85,11,72,25,"arch","hills");
    panel(27,10,48,28,.61,"plum");
    bedding(30,42,47,"violet");desk(101,54,85,11,"wood",7);
    tray(136,51,38);teapot(136,51,M("violet","ice",.41));cup(162,51);
    jar(120,50,9,"violet","wood",true);
    seat(111,63,36,"plum");
    vine(81,6,76,4);
    lamp(170,14,"pearl");lamp(12,42,"violet",true);
  }
  if(n===607){
    architecture(29,172,46,8,117,29);
    panel(38,12,36,31,.66,"wine");panel(123,12,38,31,.66,"wine");
    // Recessed altar. The string of prayer beads hangs from the upper crosspiece.
    beam(76,10,45);desk(76,36,44,10,"wood",4);
    for(const i of [0,1]){
      const x=87+i*23;
      D(x-3,20,["   *   ","  (*)  ","  | |  ","  | |  "," _|_|_ "," \\___/ ","   |   ","   |   ","  _|_  ","/_____\\","'-----'"],["light","oak","pearl","pearl","wood","oak","oak","wood","wood","wood","wood"]);
      P(x,20,"*","light",1);S(x-1,31,"===","wood");
    }
    D(92,27,["   .       ","    |      "," .-----o-. ","(========) "," \\::.... / ","  '-----'  ","  V     V  "],["steel","wood","oak","wood","wood","oak","oak"]);
    k.mist(95,27,8);
    L(99,12,99,15,"wood");D(97,15,[" /o\\ ","( o )"," \\o/ ","  |  "," /|\\ "],["oak","light","oak","wood","wine"]);
    L(51,7,51,13,"oak");S(50,10,"(o)","oak");
    for(let i=0;i<21;i++){
      const x=R(51+11*sin(i/20*2*PI)),y=R(24-11*cos(i/20*2*PI));
      S(x-1,y,"(o)",T("oak",1-.25*sin(i)));
    }
    L(51,35,51,38,"oak");D(49,38,[" /|\\ "," ||| "," VVV "],"red");
    bedding(132,44,38,"wine",true);desk(24,55,55,9,"wood");
    books(49,52,20,3);jar(38,52,6,"plum");
    seat(83,54,30,"wine");lamp(168,14,"oak");
  }
  if(n===608){
    architecture(15,180,45,9,122,28,"wood");
    view(33,12,74,26,"wide","river");
    // The rod is stowed with the net inside the boat shed.
    for(let j=0;j<2;j++)L(16+j,61,39+j,11,"wood");
    U([[39,12],[53,16],[55,27]],"steel");S(54,27,"'J","ice");
    for(let j=0;j<19;j++)for(let i=0;i<29;i++){
      const a=R(i*(1.29-j*.013));
      if((i-j+20)%5===0||(i+j)%5===0)P(125+a,14+j,(i+j)%5===0?"/":"\\",T("steel",.41));
    }
    for(const x of [124,134,143,153])S(x-1,33,"(o)","steel");
    beam(113,11,59);
    for(const [x,c] of [[118,"steel"],[130,"ice"],[141,"jade"],[164,"steel"]])fish(x,20,c);
    bedding(147,43,31,"jade",true);jar(123,48,10,"jade","wood",true);
    desk(39,57,62,9,"wood",7);
    tray(54,54,36);
    D(57,50,["      ______.-----.       /\\ "," .---'   : : :    '--.___/ | ","< o     : : : :    __.---. | "," '------.______..-'       \\/ "],["steel","steel","ice","steel"]);
    lamp(23,15);seat(105,62,22);
    k.barrel(8,58,"oak");
  }
  if(n===609){
    architecture(19,186,45,7,126,27);
    view(75,11,73,25,"oval","river",false);
    const [a,b]=rack(29,10,34,[12,13],"steel");
    cairn(44,a-1,7,3,"steel",.85);
    stone(40,b-1,7,5,"steel");stone(53,b-1,5,4,"jade");
    bedding(149,45,29,"steel",true);
    desk(40,56,99,10,M("steel","wood",.42),8);
    cairn(100,53,9,4,"steel");cairn(122,54,6,3,"jade",.96);
    stone(62,54,9,6,"steel");
    D(73,46,["     +----+ ","     | ## | ","     +----+ ","      /|    ","     //     ","    //      ","   //       ","  //        "],["steel","steel","steel","oak","oak","wood","wood","wood"]);
    lamp(162,12,"ice");seat(69,65,39,"steel");
    D(151,57,["   .-.    ","  /   \\   ","  |   |   "," /-----\\  "," |.:.:.|  "," |:.:.:|  "," |.:.:.|  "," '-----'  "],"oak");
  }
}
export function court(n,k){
  const {put:P,text:S,fill:F,stamp:D,line:L,stroke:U,tone:T,blend:M,field:q,grain:g}=k;
  const j=joinery(k,n);
  const {architecture,view,panel,beam,desk,bedding,seat,books,jar,rack,teapot,cup,lamp,tray,post,chest,caseBox,trim,reel}=j;
  const {passage,curtain,incense,bath,spout,towel,kotatsu,cabinet}=fixtures(k,j);
  const {paper}=park(k);
  function column(x,y,h,w){
    for(let i=0;i<w;i++){
      const v=i/(w-1),shade=.29+.48*sin(.35+v*PI)+.23*cos(v*PI);
      for(let j=0;j<h;j++){
        const edge=i===0||i===w-1;
        P(x+i,y+j,edge||i===2?"|":i%3===0?":":".",T("jade",edge?1.31:shade));
      }
    }
    for(const z of [y,y+3,y+h-5,y+h-2]){
      S(x-2,z,"["+"=".repeat(w+2)+"]","oak");
      S(x-1,z+1,"-".repeat(w+2),"wood");
    }
  }
  function scales(x,y,r){
    const base=y+R(r*.68);
    L(x-1,y-3,x-1,base,"wood");L(x,y-3,x,base,"oak");
    S(x-1,y-4,"(o)","light");
    S(x-r,y,"=".repeat(2*r+1),"oak");S(x-2,y,"<+o+>","light");
    for(const side of [-1,1]){
      const a=x+side*(r-1),w=R(r*.42),b=y+R(r*.43);
      L(a,y+1,a-w,b,"oak");L(a,y+1,a+w,b,"oak");L(a,y+1,a,b,T("wood",.84));
      S(a-w-1,b,"("+"=".repeat(2*w+1)+")","light");
      S(a-w+1,b+1,"\\"+"_".repeat(2*w-3)+"/","oak");
      S(a-1,y,"(o)","ice");
    }
    S(x-4,base-1,".-==*==-.",T("oak",.9));
    S(x-7,base,"[=============]","oak");
    S(x-9,base+1,"-------------------","wood");
  }
  function panelled(x,y,w,h,c){
    F(x,y,w,h);
    for(let i=0;i<w;i++)for(let j=1;j<h;j++){
      const edge=i===0||i===w-1;
      const joint=abs(i-w*.5)<1;
      P(x+i,y+j,edge||joint?"|":j===h-2?"-":i%8===0?":":".",T(c,joint?1.24:edge?1.04:i%8?.41:.73));
    }
    for(const u of [x+R(w*.5)-4,x+R(w*.5)+3]){
      D(u-2,y+R(h*.49),[" ___ ","/ O \\","\\___/","  |  "],["oak","light","wood","wood"]);
    }
    beam(x-1,y-1,w+2,T(c,.83));
    S(x-2,y+h,"=".repeat(w+4),"steel");
  }
  function hourglass(x,y){
    D(x-7,y-14,["==============="," .-----------. "," |\\  .....  /| "," | \\:::::::/ | "," |  \\*****/  | "," |   \\###/   | "," |    \\ /    | "," |    /'\\    | "," |   /   \\   | "," |  /  .  \\  | "," | /  ***  \\ | "," |/#########\\| "," '-----------' ","==============="],["oak","wood","steel","steel","oak","light","wood","wood","steel","steel","oak","oak","wood","oak"]);
    P(x,y-7,".","light",2);
  }
  switch(n){
    case 610:{
      architecture(36,165,40,6,93,22,"stone");
      panelled(77,13,42,28,"jade");
      for(const x of [45,127])view(x,11,23,24,"arch","city");
      for(const i of [0,1]){
        const x=i===0?70:119;
        column(x,5,37,6);
      }
      beam(66,7,63,trim);
      D(88,5,[".------------------.","|    <>  /\\  <>    |","|   -oo- <> -oo-   |","'------------------'"],["wood","oak","light","wood"]);
      for(let j=0;j<8;j++){
        const a=66-j*2;
        S(a,42+j,(j%2?"-":"_").repeat(64+j*4),T("steel",j%2?.73:1.01));
        S(a-1,42+j,"/","steel");S(a+64+j*4,42+j,"\\","steel");
      }
      column(26,1,52,10);column(166,1,52,10);
      for(const x of [48,151])lamp(x,11,"oak");
      desk(109,54,75,13,"jade",7);
      F(115,57,63,8,":",T("jade",.46));S(115,65,"=".repeat(63),"jade");
      books(147,51,20,3);reel(135,51,"jade");D(120,48,["  __  "," /  \\ ","(====)"," ---- "],["wood","oak","oak","wood"]);
      desk(2,57,52,8,"steel",4);seat(55,64,26,"jade");
      break;
    }
    case 612:{
      architecture(19,180,42,5,102,26,"stone");
      for(const left of [36,127])panel(left,9,37,30,.63,"jade",6);
      for(const x of [21,74,120,171])column(x,5,39,7);
      beam(69,6,63,"jade");
      scales(100,19,19);
      for(const x of [52,147])lamp(x,12);
      desk(40,37,120,11,"jade",5);
      F(48,40,104,8,".",T("jade",.64));
      for(let a=48;a<=152;a+=13)L(a,40,a,47,T("wood",.87));
      S(47,47,"=".repeat(107),T("jade",1.06));
      D(93,39,["  .---------.  "," /    /\\     \\ ","(    <  >     )"," \\    \\/     / ","  '---------'  "],["wood","oak","light","oak","wood"]);
      books(60,35,17,2);caseBox(124,35,14,6);
      for(const x of [4,138])desk(x,53,58,10,T("steel",.88),5);
      for(const x of [-9,145])desk(x,68,64,10,T("jade",.83),6);
      for(let i=0;i<2;i++){
        const x=i===0?72:111;
        post(x,50,13,"wood");S(x-1,50,"(====)","oak");
      }
      beam(70,52,47,"wood");beam(72,60,43,T("wood",.65));
      for(let x=80;x<=109;x+=6)L(x,54,x,60,"wood");
      break;
    }
    case 613:{
      passage(63,1,"city","jade");lamp(133,10,"oak");
      L(105,9,105,30,"jade");D(102,30,[" .---. "," | * | "," | + | "," | * | "," \\| |/ ","  \\/  "],["oak","oak","mint","oak","wood","wood"]);
      break;
    }
    case 614:{
      architecture(25,158,44,8,82,28,"stone");
      view(71,11,74,23,"arch","city");panelled(35,11,29,32,"jade");
      desk(69,43,79,6,"wood",4);
      seat(91,37,42,"jade");
      desk(29,55,60,10,"jade");teapot(47,52);cup(73,53);
      desk(120,57,51,10,"steel");hourglass(139,54);books(148,54,14,2);
      seat(26,64,37,"steel");lamp(22,12,"mint");
      break;
    }
    case 615:{
      architecture(21,171,45,7,114,27,"wood");
      const [a,b,c]=rack(29,11,49,[9,9,8],"jade");
      books(36,a,15,3);books(57,a,12,2);caseBox(35,b,19,8);books(56,b,14,4);
      books(42,c,21,2);
      view(89,13,42,21,"oct","hills");
      panel(142,11,23,28,.87,"jade",7);bedding(137,42,36,"jade",true);
      desk(37,55,85,11,"wood",7);
      scales(70,42,12);books(93,52,18,3,"jade");reel(46,53);
      seat(73,64,31,"jade");lamp(18,13,"mint");
      break;
    }
    case 616:{
      architecture(14,172,45,8,77,27,"wood");
      view(25,12,84,26,"wide","river","sliver",.31);
      bedding(29,42,62,"wine");chest(138,52,43,14);
      // Curved blade joins the long handle at the hinge, the head is set on two pegs.
      beam(117,15,46,T("wood",.85));
      for(const dy of [0,1])L(113+dy,54,143+dy,19,"wood");
      U([[143,19],[134,19],[128,20],[119,24],[114,30],[114,33]],"ice");
      U([[143,20],[134,21],[126,24],[121,27],[114,33]],"steel");
      S(141,19,"(o)","oak");D(141,16,[" || "," || ","(.) "],"oak");
      lamp(174,15);
      desk(86,60,60,7,"steel",5);tray(102,57,27);
      jar(110,57,6,"steel");cup(119,57);
      break;
    }
    case 617:{
      architecture(20,175,43,9,128,25,"stone");
      view(44,14,28,16,"arch","pine");view(82,14,28,16,"arch","hills","sliver");view(120,14,28,16,"arch","city");
      for(const x of [27,159])column(x,9,35,9);
      bath(49,39,105,20,"steel");
      // An inset bronze lion-head fountain set into the end of the stone coping.
      D(119,28,[
        "    ________    ",
        "   /________\\   ",
        "  | /\\_.._/\\ |  ",
        "  |( (o  o) )|  ",
        "  |((  \\/  ))|  ",
        "  |( (.__.) )|  ",
        "  | '._/\\_.' |  ",
        "  |__________|  ",
        "  |  .----.  |  ",
        " _|__|____|__|_ ",
        "/______________\\"
      ],["steel","steel","oak","wood","oak","oak","wood","steel","slate","steel","slate"]);
      P(125,31,"o","light");P(128,31,"o","light");
      for(let t=0;t<12;t++){
        const w=t<6?1:2;
        S(127-w,34+t,w===1?"|:|":"|:|:|",T(t%3?"cyan":"ice",.98),5);
      }
      S(122,46,"~--*****--~","ice",3);S(117,47,".---~~~~~~~~~~~~---.","cyan",4);
      S(114,48,"'--.                  .--'","steel");
      S(119,49,"----===---===---","steel",4);
      desk(9,53,38,10,"wood",4);towel(19,51);k.barrel(168,52,"wood");lamp(15,12,"mint");
      break;
    }
    case 618:{
      architecture(30,169,45,7,128,26,"stone");
      view(51,10,63,27,"arch","city");
      curtain(41,9,27,32,1,"jade");curtain(124,9,25,32,-1,"jade");beam(39,7,88,"wood");
      bedding(57,46,41,"steel",true);chest(132,49,31,13,"steel");
      lamp(23,40,"ice",true);break;
    }
    default:throw Error(n);
  }
}
