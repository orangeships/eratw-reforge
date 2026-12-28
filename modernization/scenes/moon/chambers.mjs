import {villa} from "./villa.mjs";
import {sky} from "./sky.mjs";
import {orchard} from "./peach.mjs";
import {furniture} from "./furniture.mjs";
const {abs,round:r,min,max,PI,sin,cos,atan2,sqrt}=Math;
export function chambers(n,k){
  const {put:p,text:s,fill,stamp:d,stroke:u,line:l,grain:g,field:f,tone:t,blend:m}=k;
  const vx=({32:126,33:83,41:112,42:72,43:112})[n];
  const trim=n===41?"plum":n===43?"wood":"steel";
  const {stage,rail,view,shoji,drape,beam,post,rack,jar,books,bedding,postLantern,chest,caseBox,ash}=villa(k,vx,trim);
  const {desk,bed,cup,bowl,cushion,platter,candle,folded,robe,flask}=furniture(k,vx);
  const {lantern}=sky(k);
  const {fruit}=orchard(k);

  function fan(x,y){
    // The pivot and every rib share one centre. A scalloped double border is laid
    // against the paper; the open part at the foot remains free of ink.
    for(let j=1;j<=17;j++){
      for(let i=-29;i<=29;i++){
        const a=atan2(i*.6,j),q=sqrt((i*.6)**2+j*j),b=a*6.3/PI;
        const rib=abs(b-r(b))<.084;
        const radius=16.5+.62*cos(b*PI*2);
        if(abs(a)>1.006||q>radius)continue;
        const c=abs(a)>.963||rib||q<4;
        if(q<6&&!c)continue;
        const ch=c?abs(a)<.33?"|":a<0?"\\":"/":q>radius-1?"_":q<7?"-":q>12.6&&q<13.6?"*":q>10?":":".";
        const color=c?"brass":q>radius-1?"light":q>12.6&&q<13.6?"pearl":m("violet","rose",.54+.42*sin(a*10));
        p(x+i,y-j,ch,color);
      }
    }
    for(let i=-3;i<=3;i++){
      const a=i*PI/9.5;
      l(x,y,x+r(26*sin(a)),y-r(15.6*cos(a)),"brass");
    }
    d(x-3,y-1,[" \\ o / ","[=====]"],["light","wood"]);
  }
  function swordRack(x,y){
    const w=62;
    for(const a of [x+17,x+45]){
      for(let i=-1;i<=1;i++)l(a+i,y-19,a+i,y-1,i===-1?"steel":"tide");
      for(const b of [y-15,y-7]){
        s(a-3,b,"\\_____/","brass");s(a-3,b+1," '---' ","wood");
      }
    }
    for(const [z,len,dir] of [[y-16,61,1],[y-8,49,-1]]){
      const base=dir===1?x:x+w-4;
      for(let i=0;i<len;i++){
        const a=base+dir*i,b=z-(i>len-6?2:i>len-12?1:0);
        if(i<13){
          p(a,z-1,i===0?"[":"=","brass");p(a,z,i%2?"x":"X","celadon");
        }else if(i===13){
          l(a,z-3,a,z+1,"brass");p(a,z-3,"o","oak");
        }else{
          p(a,b-1,"_",i<17?"brass":"ice");p(a,b,i>len-5?"-":"=",i>len-5?"oak":"steel");
          if(i===len-6||i===len-12)p(a,b-2,dir===1?"/":"\\","ice");
        }
      }
    }
    s(x+7,y-1,"[==============================================]","steel");
    s(x+3,y,"["+"_".repeat(54)+"]","tide");
    d(x+12,y-14,["8@8","| \\","|  |","v  |","   v"],"rose");
  }
  function ink(x,y){
    for(const [a,b] of [[-2,-8],[1,-10],[4,-7]]){
      l(x,y-6,x+a,y+b-6,"wood");p(x+a,y+b-6,"#","ice");
    }
    d(x-4,y-7,[".-------.","|-------|","|  :    |","|  :   :|","|     . |","'-------'","========="],["steel","brass","celadon","celadon","celadon","tide","steel"]);
  }
  function scroll(x,y){
    for(let j=0;j<9;j++){
      const a=x-r(j*.42);
      s(a,y+j,j===0||j===8?"_".repeat(43):"|"+" ".repeat(41)+"|","steel");
      if(j>1&&j<7)s(a+5,y+j,"--  ---    --   ----    --".slice(0,15+r(10*f(j,4,3))),t("ice",.73));
      p(a+36,y+j,j<2||j>6?" ":"|","brass");
    }
    for(let j=0;j<3;j++)s(x-6,y+j+8,"("+"-".repeat(46)+")",j===1?"brass":"steel");
  }
  function standingBooks(x,y,n){
    for(let i=0;i<n;i++){
      const h=8-r(2*g(x,i));
      for(let j=0;j<h;j++)s(x+i*4,y-j-1,j===h-2||j===1?"---":"|:|",j===h-2?"brass":["celadon","jade","steel","wood"][i%4]);
    }
  }
  switch(n){
    case 32:{
      // A small dispatch desk and a bed built against the low transom.
      stage(28,185,45,7,"board");
      view(104,13,67,24,"square","town",3);
      shoji(32,9,42,31,"celadon",false,3);
      beam(30,31,57,"steel");post(84,9,37,"steel");
      bed(40,52,63,"violet");
      d(69,35,["  /|  /|  "," ( | ( |  ","  \\|_\\|   "," /    \\   ","( .  . )  "," \\_oo_/   ","( /  \\ )  ","(______)  "],["pearl","pearl","rose","ice","ice","steel","steel","celadon"]);
      // Folded letter with a small wax seal.
      desk(108,52,65,10,8,"steel");books(113,48,17,3);ink(160,49);
      d(134,45,[".---------------.","|\\.           ./|","|  '----o----'  |","|               |","'---------------'"],["ice","steel","rose","steel","ice"]);
      cushion(119,64,35,"iris");
      postLantern(30,54);
      lantern(98,12,4,5);break;
    }
    case 33:{
      stage(14,155,47,7);
      view(29,14,59,24,"square","peach",2);
      shoji(97,9,51,34,"steel",false,4);
      post(92,8,40,"steel");
      bed(91,53,75,"slate");
      desk(30,49,38,7,6,"steel");books(39,47,21,2);
      cushion(32,60,31,"jade");postLantern(78,51);
      break;
    }
    case 41:{
      // Sheltered alcove with a curtain, a feather fan and peaches on the tea table.
      stage(18,177,45,6);
      view(31,9,88,33,"arch","sea-night",0,-1);
      rail(32,36,85,28);
      shoji(128,10,43,32,"rose",false,3);
      drape(20,8,30,38,1,"plum");drape(122,8,25,38,-1,"plum");
      beam(19,6,106,"steel");
      bedding(46,42,61,"plum");
      desk(117,57,66,8,8,"wood");
      fan(149,49);
      platter(133,56,24,"brass");fruit(127,50,2);fruit(136,51,2);
      cup(173,55);postLantern(22,58,"pearl");lantern(115,12,4,4,"rose");
      break;
    }
    case 42:{
      stage(24,191,44,8,"board");
      view(35,11,53,29,"oct","peach");
      shoji(136,11,45,28,"steel",false,3);
      beam(94,13,33,"wood");robe(110,14,"ice");
      bed(89,53,87,"cobalt");
      swordRack(18,58);
      d(43,62,["  _____________  "," /------o------\\ ","/---------------\\","[===============]"],["steel","steel","tide","brass"]);
      lantern(181,12,4,4);
      break;
    }
    case 43:{
      stage(14,172,47,7,"board");
      view(76,11,57,30,"circle","garden");
      const [a,b,c]=rack(19,8,52,[9,9,9],"wood");
      standingBooks(25,a,5);books(47,a,15,3);
      books(27,b,22,3);standingBooks(52,b,3);
      standingBooks(29,c,8);
      const [d1,d2]=rack(140,11,29,[12,13],"wood");
      caseBox(145,d1,18,8,"steel");flask(154,d2,"celadon");
      desk(54,57,94,7,12,"wood");
      scroll(73,45);ink(130,53);candle(62,52);
      books(33,57,19,4);cushion(86,65,33,"jade");
      lantern(125,12,4,5);
      break;
    }
  }
}

