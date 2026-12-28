import { joinery } from "./joinery.mjs";
import { fixtures } from "./fixtures.mjs";
import { park } from "./park.mjs";
import { terrain } from "./terrain.mjs";
const {abs,round:R,sin,cos,sqrt,PI,max,min}=Math;
export function borders(n,k){
  const {put:P,text:S,stamp:D,fill:F,line:L,stroke:U,tone:T,blend:M,field:q,grain:g}=k;
  const j=joinery(k,n);
  const {architecture,view,panel,beam,desk,bedding,seat,books,jar,rack,teapot,cup,lamp,tray,post,chest,caseBox,trim,reel,bonsai}=j;
  const {passage,curtain,incense,drop,bath,spout,towel,kotatsu,cabinet}=fixtures(k,j);
  const {bough,cloudlet,spray,paper,pavilion,tree}=park(k);
  function knot(x,y,c){
    D(x-6,y-2,[" .---. .---. ","(   .-@-.   )"," '---' '---' ","    /   \\    ","   /     \\   ","  V       V  "],[c,c,T(c,.91),T(c,.82),T(c,.73),T(c,.71)]);
    P(x,y-1,"@","oak");
  }
  function parasol(x,y,r,c){
    // Deliberately low canopy, scalloped gores and the hook below the lower edge.
    const h=R(r*.45);
    L(x,y-h-2,x,y+13,"oak");
    for(let i=-r;i<=r;i++){
      const u=abs(i/r),a=R(h*(1-sqrt(max(0,1-u**1.36)))),bottom=h-R(1.4*cos((i/r)*PI*4));
      for(let j=a;j<=bottom;j++){
        const v=j/h,fold=i/r*4.5/max(.08,v**.59),rib=abs(fold-R(fold))<.1;
        const top=j===a;
        const ch=top?"_":j===bottom?"~":rib?abs(i)<1?"|":i<0?"/":"\\":cos(PI*fold)>.47?":":".";
        P(x+i,y-h+j,ch,T(top?"pearl":rib?"ice":c,top?.93:rib?.76:1-.28*v-.2*i/r));
      }
      if(i%R(r*.5)===0)P(x+i,y-h+bottom+1,"v",T(c,.85));
    }
    D(x-1,y+12,[" |    |"," \\____/"],"oak");S(x-1,y-h-2,"(o)","oak");
  }
  function sandals(x,y){
    for(const i of [0,10])D(x+i,y,["  .---.  "," /  o  \\ "," | / \\ | "," |/   \\| "," | . : | "," '-----' "],["wood","oak","light","oak","wood","wood"]);
  }
  function bell(x,y){
    L(x,0,x,y-7,"wood");
    D(x-6,y-6,["      o      ","    _| |_    ","  .'     '.  "," /  .     :\\ ","|          :|","|===========|","(  o----o   )"," \\         / ","  '-------'  "],["oak","oak","light","oak","oak","light","wood","oak","wood"]);
    S(x-3,y,"o----o","light",1);
  }
  function ball(x,y,r,c){
    const h=R(r*.65);
    for(let j=-h;j<=h;j++){
      const w=R(r*sqrt(1-(j/(h+.21))**2));
      for(let i=-w;i<=w;i++){
        const edge=abs(i)===w,u=i/r,v=j/h;
        const winding=sin((u+v*.71+.19*v*v)*9);
        const ch=abs(j)===h?"-":edge?abs(v)<.42?i<0?"(":")":i*j<0?"/":"\\":
          abs(u-.5*v)<.29?"\\":winding>.64?"/":winding<-.63?" ":".";
        P(x+i,y+j,ch,T(c,.88-.18*u-.27*v));
      }
    }
  }
  function scroll(x,y,w,h,c){
    S(x-2,y,"@"+ "=".repeat(w+2)+"@",T(trim,.98));
    for(let j=1;j<h;j++)for(let i=0;i<w;i++){
      const border=i===0||i===w-1,edge=i===2||i===w-3;
      P(x+i,y+j,border||edge?"|":i%3?".":":",T(c,border?.93:edge?.64:.34));
    }
    S(x-2,y+h,"@"+ "=".repeat(w+2)+"@",T(trim,.98));
    const u=x+R(w/2);
    U([[x,y],[u,y-4],[x+w,y]],T(trim,.87));S(u-1,y-4,"(o)","oak");
  }
  function abacus(x,y,w){
    const edge=y-11;
    F(x,edge,w,11);S(x-1,edge,"["+"=".repeat(w)+"]","oak");
    S(x-1,y,"["+"=".repeat(w)+"]","wood");S(x,edge+4,"-".repeat(w),"wood");
    for(const x0 of [x,x+1,x+w-2,x+w-1])L(x0,edge+1,x0,y-1,"wood");
    for(let i=4;i<w-3;i+=4){
      const a=x+i,v=R(g(i,w)*4);
      L(a,edge+1,a,y-1,T("steel",.83));
      S(a-1,edge+((i/4)%3===1?1:3),"(o)","oak");
      for(let j=0;j<4;j++)S(a-1,edge+5+j+(j<v?0:2),"<>",T("oak",1-.09*j));
    }
  }
  function starChart(x,y){
    for(let i=0;i<2;i++){
      const r=i?10:16;
      for(let t=0;t<2*PI;t+=.035){
        const a=R(r*cos(t)),b=R(.6*r*sin(t));
        P(x+a,y+b,abs(b)<r*.26?a<0?"(":")":"-",T("steel",.92));
      }
    }
    for(const [dx,dy] of [[2,-5],[-13,-6],[-5,3],[10,2],[3,8],[10,-7]])P(x+dx,y+dy,"*","ice",2);
    U([[x-12,y+4],[x-4,y+1],[x+3,y-3],[x+8,y-2],[x+14,y-5]],"oak");
    for(const [a,b] of [[-12,4],[-4,1],[3,-3],[8,-2],[14,-5]])P(x+a,y+b,"o","light",2);
    P(x,y,"+","pearl");
  }
  function noodles(x,y){
    D(x-16,y-8,["      .-----------------.       ","   .-'  ~~~ =oo= ~~~     '-.    ","  (---------~---~-----------)   ","   \\::::.               .../    ","    \\ :  .   .   .   . .: /     ","     \\::::::::::::::::::/       ","       '--------------'         ","         '----------'           "],["steel","oak","ice","steel","ice","steel","ice","steel"]);
    for(const i of [0,4])L(x+i,y-7,x+7+i,y-17,"oak");
    k.mist(x-7,y-9,7);
  }
  function chess(x,y){
    for(let j=0;j<7;j++){
      const a=x-R(j*.51);
      for(let i=0;i<9;i++){
        const u=a+i*3;
        P(u,y-j,"+",T("wood",.85));if(i!==8)S(u+1,y-j,"--",T("wood",.61));
        if(g(i,j,38)>.68)P(u,y-j,i%2?"o":"*",i%2?"ice":"steel");
      }
    }
    S(x,y+1,"=".repeat(25),"oak");S(x-3,y-7,"_".repeat(25),"wood");
    L(x-3,y-6,x,y,"wood");L(x+21,y-6,x+24,y,"wood");
  }
  switch(n){
    case 630:{
      architecture(23,176,45,7,78,25,"wood");
      panel(37,11,41,32,.75,"violet",8);
      view(80,10,64,34,"open","maple");
      panel(146,11,24,32,.85,"violet",8);
      // Raised threshold frames the stone porch. The sandals stay below the step.
      for(let i=0;i<9;i++){
        const a=R(33-i*2.2);
        S(a,44+i,(i%3===0?"=":i%3===1?"-":".").repeat(170-2*a),T("wood",.92-.04*i));
      }
      beam(12,53,154,"wood");
      desk(16,44,40,11,"wood",4);
      for(const x of [22,34])jar(x,42,4,"violet");
      parasol(132,34,22,"violet");D(119,43,[" .--------------------. ","(======================)"," | | | | | | | | | | |  "," | | | | | | | | | | |  "," | | | | | | | | | | |  "," | | | | | | | | | | |  "," '-------------------'  "],["wood","oak","wood","wood","wood","wood","oak"]);
      sandals(66,59);sandals(91,60);
      drop(61,15);lamp(181,40,"pearl",true);
      break;
    }
    case 631:{
      // Looking around the corner. The near return hides the far shutters;
      // the cord marks the turn and occupies the same plane as the side posts.
      const {heavens,ridge,water,stone}=terrain(k);
      heavens(991,38);ridge(29,23,12);
      tree(23,43,37,1,32,.75,false);
      pavilion(90,41,26,18,"slate",.62,2);
      for(let i=0;i<8;i++)stone(6+i*16,43,9+i%4,4+i%3,"slate");
      water(44,45,"slate",.86,64);
      for(let y=0;y<64;y++)k.windowSpan(0,y,132);
      // Open side of the walk, sloping down towards the camera on the left.
      for(let i=0;i<=132;i++){
        const t=i/132,top=R(2+10*t),foot=R(64-19*t),height=R(15-8*t);
        F(i,0,1,top);F(i,foot,1,72-foot);
        for(let j=0;j<=3;j++){
          P(i,top+j,j===1?"=":"-",T(trim,.94-j*.1));
          P(i,foot-j,j===1?"=":"-",T(trim,.91-j*.1));
        }
        P(i,foot-height,"=",T("violet",.99));P(i,foot-height+1,"-",T("wood",.82));
        if(i%11===0)L(i,foot-height,i,foot-3,"wood");
        if(i%18===0)L(i,top,i-15,0,T("violet",.43));
      }
      for(const a of [12,64,101,129]){
        const top=R(2+10*a/132),b=R(64-19*a/132),w=R(7-4*a/132);
        post(a,top,b+1-top,T(trim,.97),w);
      }
      F(133,0,67,72);
      panel(139,17,58,25,.78,"plum",9);
      beam(132,12,68,"violet");beam(132,43,68,"wood");
      for(const a of [136,165,196])post(a,14,31,T("wood",.79),3);
      S(160,31,"(o)","oak");S(170,31,"(o)","oak");
      for(let j=0;j<=7;j++)L(133+j*10,12,142+j*10,0,T("slate",.96));
      for(let j=0;j<=8;j++){
        const x=131+15*j;
        L(x,46,x-R(45-j*5),71,T("steel",.46));
      }
      for(const y of [47,50,55,63]){
        const at=R(130-(y-46)*6.8);
        S(max(0,at),y,"-".repeat(200-max(0,at)),T("steel",.44));
      }
      L(10,66,129,46,T("wood",.73),"_");
      for(let i=0;i<=49;i++){
        const y=R(8+i*.08+6*sin(i/49*PI));
        P(16+i,y,"8",T("oak",.94));P(16+i,y+1,"'",T("wood",.72));
      }
      drop(41,28,"ice");knot(41,17,"rose");lamp(151,12,"violet");
      break;
    }
    case 633:{
      // A raised alcove rather than a floor mat. The bed fittings pick up
      // the same tied ribbon as the bell just outside this room.
      architecture(12,183,47,7,72,28);
      view(24,11,65,29,"arch","maple",true,.57);
      panel(112,11,58,27,.43,"plum");
      beam(98,7,87,"violet");
      for(const a of [101,177])post(a,9,39,"wood",4);
      curtain(102,10,34,33,1,"plum");curtain(181,10,34,33,-1,"plum");
      for(let i=0;i<67;i++){
        const v=abs(i-33)/33,h=R(5*sin(v*PI));
        for(let t=0;t<=h;t++)P(108+i,10+t,t===h?"_":i%5===0?":":".",T("violet",t===h?1.22:.69));
      }
      knot(141,12,"rose");
      F(113,34,56,14,":",T("plum",.47));
      beam(111,33,60,"violet");beam(106,56,73,"wood");
      for(const a of [110,169])post(a,57,5,"wood",5);
      bedding(114,38,54,"violet");
      for(let x=106;x<=176;x++){
        const t=(x-106)/70;
        P(x,55,t<.1||t>.9?"|":"-",T("violet",.83));
      }
      knot(141,49,"rose");
      desk(10,55,79,10,"wood",7);incense(64,51,"violet");books(39,52,16,3);
      parasol(27,38,22,"violet");lamp(93,15,"pearl");
      break;
    }
    case 634:{
      architecture(31,188,47,9,144,26);
      view(51,14,48,23,"oct","maple");
      panel(118,12,60,31,.71,"steel");
      bedding(122,47,43,"violet",true);chest(26,54,38,12,"wood");
      seat(71,55,28,"steel");lamp(108,15,"ice");
      break;
    }
    case 635:{
      architecture(24,175,44,7,76,26,"wood");
      view(102,12,57,28,"oval","maple");
      // A loft, the two thick stringers meet the beam. A hanging bell and the
      // slack end of a ball of yarn are the only bright accents on the floor.
      post(30,13,34,"wood",5);post(80,13,34,"wood",5);
      panel(35,10,45,15,.56,"wood",8);
      beam(21,25,71,"wood");beam(21,12,71,"wood");
      seat(48,20,22,"wine");seat(52,18,18,"oak");
      j.ladder(16,59,19,35);
      bell(90,20);bedding(109,42,45,"oak");
      seat(59,49,23,"wine");ball(76,59,8,"rose");
      U([[78,64],[88,66],[96,64],[102,62],[113,66],[119,64]],"rose","~");ball(59,61,6,"mint");
      break;
    }
    case 636:{
      architecture(16,178,45,8,67,24,"wood");
      view(72,13,87,24,"rail","maple");
      const [a,b]=rack(27,13,35,[9,11],"wood");
      towel(34,a-6);jar(41,b,7,"steel");
      bath(86,36,90,26,"violet");spout(88,48,1,"wood");
      desk(19,55,50,10,"wood",5);towel(26,53);jar(55,52,6,"jade");
      // A cedar board spans one end of the pool. The handle sits above the waterline.
      for(let i=0;i<4;i++)S(88-i,54+i,(i===3?"=":i===0?"_":i===2?"-":".").repeat(87+2*i),T("wood",i===3?.88:i===0?1.2:.53));
      D(149,44,["  .----.  "," /      \\ ","|        |","|        |"],["oak","wood","wood","bark"]);
      k.barrel(147,48,"wood");
      D(108,52,["  .------------.  "," /    .         \\ ","|_ _ _ _ _ _ _ _| "," |         .  ' | "," |--------------| "," |______________| "],["steel","ice","steel","ice","steel","steel"]);
      for(const [x,y] of [[123,48],[134,45],[131,50]]){
        S(x-2,y-1,"  ^~",T("leaf",1.16));
        S(x-2,y,"(o**)",T("oak",1.03));S(x-3,y+1,"~-==--~",T("steel",.95),4);
      }
      lamp(167,11,"violet");
      break;
    }
    case 637:{
      architecture(27,176,46,9,79,29,"wood");
      view(97,12,65,21,"wide","maple");
      const [a,b]=rack(34,13,49,[11,12],trim);
      jar(48,a,8,"jade");jar(69,a,6,"steel");caseBox(44,b,17,9);jar(70,b,6,"plum");
      // Lacquered stove and kettle; hooks for the different paddles and ladle.
      cabinet(97,37,70,12,"wood");
      D(112,24,["         _______            ","       .'       '.          ","      /   .-o-.   \\         ","     /  .-------.  \\        "," __  |.(=========).|        "," \\ \\_(             )        ","  \\  |   ~~~~~   .:|        ","   '-|  ^     ^  .:|        ","     (   ~~~~~   .:)        ","      \\___________/         ","       '---------'          "],["steel","steel","wood","wood","oak","steel","steel","steel","steel","steel","steel"]);
      k.mist(112,27,8);
      beam(84,9,38,"wood");
      for(const [x,dy] of [[89,18],[96,22],[104,16]]){
        L(x,11,x,dy,"wood");D(x-2,dy,[" .-. ","( o )"," '-' "],"steel");
      }
      desk(21,57,82,10,"wood",8);noodles(53,54);tray(72,54,21,"oak");cup(82,54,"mint");seat(58,65,30,"violet");
      k.barrel(163,51,"wood");lamp(19,14,"oak");break;
    }
    case 638:{
      architecture(17,173,46,7,95,28);
      scroll(30,12,43,27,"violet");starChart(51,25);
      view(82,12,46,23,"oct","hills","sliver",.57);
      const [a,b]=rack(136,12,31,[12,12],trim);
      for(const x of [143,151,158])reel(x,a,"steel");
      books(142,b,19,4);
      bedding(130,44,32,"oak",true);
      desk(28,54,90,13,trim,7);abacus(48,51,36);books(91,52,17,3);seat(65,64,28,"violet");
      lamp(16,13,"oak");break;
    }
    case 639:{
      architecture(26,165,44,6,78,27);
      view(75,11,73,24,"wide","maple");
      panel(29,10,41,31,.63,"violet",10);
      kotatsu(41,49,78,"violet");tray(59,46,38);
      for(const [x,y] of [[74,43],[79,43],[83,43],[76,41],[81,41]])D(x-2,y,[" .v. ","(###)"," '-' "],["leaf","oak","wood"]);
      cup(89,46);lamp(19,11,"pearl");bell(53,21);
      seat(143,59,32,"plum");desk(132,51,57,7,"wood",9);
      chess(144,49);cup(172,48,"pearl");
      break;
    }
    default:throw Error(n);
  }
}
