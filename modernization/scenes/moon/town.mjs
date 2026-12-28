import {villa} from "./villa.mjs";
import {furniture} from "./furniture.mjs";
import {sky} from "./sky.mjs";
const {round:r,abs,min,max,cos,sin,PI}=Math;

export function town(n,k){
  const {put:p,text:s,fill,stamp:d,stroke:u,line:l,grain:g,field:f,tone:t,blend:m,windowSpan}=k;
  const vx=({5:119,6:90,7:84,8:116,9:86,10:125,11:105,12:63,13:127})[n];
  const trim=n<=6||n===9?"steel":n===11?"plum":"wood";
  const {beam,post,stage,view,shoji,drape,postLantern,rail,rack,jar,books,bedding,chest,caseBox,ash}=villa(k,vx,trim);
  const {desk,cushion,bed,cup,bowl,flask,platter,skewer,candle,kettle,folded,gunny}=furniture(k,vx);
  const {lantern}=sky(k);
  // Quill worked in three inks, not a flat white disc.
  function quill(x,y,side=1){
    l(x,y,x+side*13,y-16,"steel");
    for(let j=0;j<14;j++){
      const w=r(4*sin((j+.47)/14*PI)**.6),a=x+side*r((j+4)*.84),b=y-j-4;
      for(let i=-w;i<=w;i++){
        const ch=i===0?side>0?"/":"\\":i===w||i===-w?"'":i>0?"-":"\\";
        p(a+i*side,b,ch,t("ice",i<0?1.05:i===0?.53:.74));
      }
    }
  }
  function stove(x,y,w=36,c="slate"){
    for(let j=0;j<13;j++){
      const a=j===0||j===12;
      s(x,y-13+j,a?"["+"=".repeat(w-2)+"]":"|"+(j%4===0?"-":".").repeat(w-2)+"|",t(c,a?1.22:.83));
    }
    for(let j=0;j<8;j++){
      const z=x+r(w/2),a=j<4?6+j:9;
      s(z-a,y-9+j,"|"+" ".repeat(a*2-1)+"|","tide");
      if(j===0)s(z-a,y-9,"-".repeat(2*a),"steel");
      if(n!==7&&j>=4)s(z-5,y-9+j,["  )    (   "," / )  ( \\  ","(***)(***) ","===###====="][j-4],"oak",1);
    }
    s(x-1,y-14,"_".repeat(w+2),"steel");
  }
  function stackedCups(x,y){
    for(let j=0;j<4;j++)bowl(x,y-j*2,15,j%2===0?"steel":"ice");
  }
  function banner(x,y,w,h,c,emblem){
    for(let j=0;j<h;j++){
      for(let i=0;i<w;i++){
        const slot=i===r(w*.5)&&j>4,edge=i===0||i===w-1||j===h-2;
        const q=sin(i*.28+j*.047);
        p(x+i,y+j,slot?" ":edge?j===h-2?"-":"|":q>.62?"|":q>.12?":":q<-.63?".":" ",t(c,edge?1.05:.55+.36*q));
      }
    }
    s(x-2,y-1,"o"+"=".repeat(w+2)+"o","brass");
    if(emblem)d(x+r(w/2)-7,y+3,emblem,"ice");
  }
  function cask(x,y,w=24,h=16){
    for(let j=0;j<h;j++){
      const a=r(2*(1-sin(j/(h-1)*PI))),rim=j===2||j===h-4;
      for(let i=a;i<w-a;i++){
        const v=i/w;
        const ch=j===0||j===h-1?"_":rim?"=":i===a||i===w-a-1||i%4===0?"|":i%2?":":".";
        const c=rim?"celadon":t("wood",.55+.6*sin(PI*v+.39));
        p(x+i,y-h+j,ch,c);
      }
    }
    d(x+r(w/2)-4,y-h+4,["  .---.  "," /  *  \\ ","( -*+*- )"," \\  *  / ","  '---'  "],["steel","ice","light","ice","steel"]);
  }
  function box(x,y,w,h,col="wood"){
    for(let j=0;j<h;j++){
      const seam=j===0||j===h-1||j===r(h*.5);
      for(let i=0;i<w;i++)p(x+i,y+j,i===0||i===w-1?"|":seam?"-":i<4||i>=w-4?":":i%7===0?"'":" ",t(col,seam?.95:.62));
    }
    for(const a of [x+1,x+w-3])s(a,y+1,"[]","brass");
    s(x+r(w*.5)-4,y+1,"[------]","wood");
  }
  function basket(x,y,w,kind){
    const a=x+3;
    fill(x,y-7,w,8);
    s(x,y-7,"[="+"-".repeat(w-4)+"=]","brass");
    const veg=kind===0?["  \\|/  ","  .-.  "," ( ' ) ","  '-'  "]:
      kind===1?["  \\|/  "," /---\\ "," \\  :/ ","  \\ /  ","   V   "]:
      [" .^^^. ","( /|\\ )","( \\|/ )"," '---' "];
    // A sloping bed of straw connects the two rows of produce to the crate.
    for(let j=0;j<7;j++)for(let i=1;i<w-1;i++){
      const edge=j===6||j===0;
      p(x+i,y+j-7,edge?"-":g(i,j,x)>.47?"'":".",edge?"wood":"bark");
    }
    const z=kind===1?5:4;
    for(let row=0;row<2;row++){
      const count=row===1?4:kind===2?2:3;
      for(let i=0;i<count;i++){
        const q=i*8+(row===0?(kind===2?8:5):0)+r(1.6*g(x,i,row));
        const hue=kind===0?m("red","rose",g(i,x,row)):kind===1?m("oak","ice",g(i,x,row)*.76):m("leaf","mint",g(i,x,row));
        d(a+q,y-z-(row===0?3+r(1.8*g(x,i,113)):0),veg,["leaf",hue,t(hue,.91),t(hue,.76),hue]);
      }
    }
    box(x-2,y,w+4,7);
    l(x,y-7,x-2,y,"wood");l(x+w-1,y-7,x+w+1,y,"wood");
  }
  switch(n){
    case 5:{
      // Sagume's living room. Low quilted kotatsu and plum-coloured sky.
      stage(15,168,43,7);
      shoji(20,10,36,29,"ice",false,3);view(66,10,57,28,"circle","planet");
      post(57,7,36,ash);beam(131,22,31);beam(131,32,31);
      books(134,32,24,3);flask(144,22,"celadon");
      chest(135,47,28,9,"steel",-3);postLantern(30,52);
      // Side stove inset in the wall.
      stove(166,54,30);bowl(181,40,22,"celadon",true);k.mist(179,29,8);
      for(let j=0;j<11;j++){
        const a=60-r(j*.89),w=73+2*r(j*.89);
        for(let i=0;i<w;i++){
          const fold=sin((i/w)*21+j*.14),ch=j===10?"_":i===0?"/":i===w-1?"\\":j===7?"-":j===8?"=":fold>.62?":":fold<-.62?".":" ";
          p(a+i,j+49,ch,t("violet",.87+fold*.26));
        }
      }
      desk(57,47,80,4,7,"wood");
      k.tea(69,39);books(105,46,19,1);
      quill(104,43);
      d(101,41,[".----.","(____)", "======"],["brass","tide","steel"]);
      cushion(80,63,30,"steel");break;
    }
    case 6:{
      // Pale sash, a folded wing and the city seen above the daybed.
      stage(35,187,47,6,"board");
      view(101,8,79,33,"square","street",2);rail(101,38,78,25);
      shoji(39,8,45,34,"pale",false,3);
      drape(37,7,27,41,1,"steel");drape(184,7,18,41,-1,"steel");
      beam(31,5,159,ash);
      bed(74,54,84,"celadon");
      desk(34,55,33,9,5,"steel");
      candle(56,53);flask(44,53,"ice");quill(44,42,-1);
      d(143,63,["  /---\\  /---\\ "," /     \\/     \\","| -o-  || -o- |","|      ||     |"," \\____/  \\___/ "],["steel","ice","steel","steel","tide"]);
      lantern(93,10,4,3,"pearl");break;
    }
    case 7:{
      // Recessed second room, threshold and a broom. No personal belongings.
      stage(29,177,43,9,"board");
      shoji(34,11,36,28,"slate",false,3);
      fill(72,10,54,31);view(83,14,31,17,"square","town",2);
      for(let j=0;j<5;j++)s(72,35+j,"-".repeat(54),t("tide",.71-j*.11));
      post(70,8,36);post(123,8,36);beam(69,40,58);
      for(let a=0;a<2;a++)beam(133,15+10*a,39);
      stove(144,50,32,"slate");
      lantern(76,12,4,4,"celadon");
      d(152,30,["     ___     ","____/___\\____","\\           /"," | :       | "," | :       | "," '---------' "],["ice","steel","celadon","steel","steel","slate"]);
      // Bristles fan out along the floor; the long handle rests against a post.
      for(let i=0;i<3;i++)l(29+i,49,45+i,16,["wood","brass","bark"][i]);
      for(let i=-7;i<=7;i++)l(30+r(i*.4),46,25+i,56,i%2?"wood":"bark");
      s(25,46,"[=======]","oak");
      folded(80,53,"steel",31);k.motes(7,"steel","..'",-.11);
      break;
    }
    case 8:{
      stage(20,183,45,7);
      view(96,12,76,24,"arch","peach",2);
      const [y,z]=rack(28,10,53,[11,12]);
      jar(43,y,7,"celadon","jade");stackedCups(65,y);
      flask(46,z,"leaf");books(57,z,17,2);
      bed(103,51,74,"leaf");
      desk(29,57,68,8,8,"wood");
      platter(58,56,34);for(let i=0;i<3;i++)skewer(50+i*8,54,["rose","pearl","oak"][i]);
      s(45,54,"[========================]","wood");
      cup(82,55);k.mist(80,50,7);
      lantern(89,13,6,6);
      cushion(49,63,28,"jade");
      d(129,61,[" .----.  .----. ","(  /\\ )(  /\\ )"," \\____/  \\____/ "],"steel");
      break;
    }
    case 9:{
      stage(34,177,44,8,"board");
      shoji(111,10,58,30,"celadon",false,4);
      view(41,12,53,26,"oct","garden");
      bedding(39,44,46,"cobalt");
      postLantern(104,48,"pearl");
      // A mallet rests on the stone lip of a hollow mochi mortar.
      for(let j=0;j<13;j++){
        const a=r(15+3*cos(j*PI/7)),x=137;
        for(let i=-a;i<=a;i++){
          const ch=j===0||j===12?"_":j===1?"=":abs(i)===a?"|":i<-6?":":i>8?".":" ";
          p(x+i,49+j,ch,t("steel",1-.26*i/a-.27*j/13));
        }
      }
      d(120,45,["      .--------------------.      ","  .--'                      '--.  "," /   .----------------------.   \\ ","(   (________________________)   )"," '------------------------------' "],["steel","ice","steel","slate","steel"]);
      for(let i=0;i<2;i++)l(133+i,43,167+i,29,i===0?"brass":"wood");
      for(let i=0;i<8;i++)l(123+i,37,131+i,48,i===0||i===7?"oak":"wood");
      s(122,37,"[=======]","oak");s(129,48,"[========]","wood");
      bowl(172,58,17,"ice");break;
    }
    case 10:{
      // Low tables and the steaming pass at the back share a staggered perspective.
      stage(18,166,41,6,"board");
      shoji(22,8,25,30,"oak",true,3);
      view(124,9,37,27,"square","street",2);
      fill(53,11,63,25);
      banner(54,10,60,12,"cobalt",["  _  _  _     "," (  (  (      ","  '  '  '     ","------------- "," \\_________/  ","    '---'     "]);
      beam(51,34,68,"wood");post(51,9,32,"wood",3);post(115,9,32,"wood",3);
      stackedCups(67,34);flask(100,34,"celadon");bowl(83,34,12,"ice");
      lantern(40,12,5,6);lantern(151,12,4,6);
      desk(113,46,59,6,6,"wood");bowl(131,45,16,"ice",true);cup(151,45);
      cushion(134,54,27,"jade");
      desk(21,55,78,7,8,"wood");
      bowl(46,53,23,"celadon");k.mist(43,45,10);cup(66,53);flask(80,52,"mint");
      l(31,53,53,55,"wood");l(31,54,53,56,"brass");
      cushion(43,65,33,"slate");
      break;
    }
    case 11:{
      // Confectioner's counter, with an arched window into the orchard.
      stage(25,182,43,6,"board");
      view(31,10,79,31,"arch","peach");
      shoji(120,10,53,30,"rose",false,4);
      drape(27,8,22,37,1,"plum");
      lantern(103,11,6,5,"rose");
      // Lacquered tiers with dumplings. A single pedestal below each tier.
      desk(17,55,163,15,9,"wood",true);
      const x=139;
      fill(x-2,27,5,27,"|","bark");
      s(x-5,54,"[=========]","brass");
      for(const [z,w,a] of [[49,49,7],[38,36,5],[27,23,3]]){
        s(x-(w>>1),z,"("+"=".repeat(w-2)+")","brass");
        s(x-(w>>1)+2,z+1,"-".repeat(w-4),"wood");
        for(let i=0;i<a;i++){
          const q=x+(i-r(a/2)+1)*6;
          const confection=z===27?[" /o\\ ","( * )","(   )","'---'"]:z===38?[" .-. ","( + )","( : )","'---'"]:["  o  ",".---.","| . |","'---'"];
          d(q-2,z-4,confection,["pearl","rose","leaf"][(i+a)%3]);
        }
      }
      for(let i=0;i<3;i++)skewer(43+i*9,51,["rose","pearl","mint"][i]);
      s(34,51,"[==================================]","oak");
      kettle(88,53,"celadon");cup(106,54);
      break;
    }
    case 12:{
      stage(15,175,45,7,"board");
      const [a,b]=rack(26,9,66,[14,14],"wood");
      for(const [x,c] of [[38,"ice"],[52,"jade"],[65,"celadon"],[78,"mint"]])flask(x,a,c);
      jar(39,b,8,"jade","bark",true);jar(61,b,9,"celadon","brass",true);flask(78,b,"steel");
      view(102,11,61,27,"square","town",3);
      // A cedar ball hangs from the crossbeam above the serving counter.
      l(135,7,135,15,"wood");s(130,15,"[=========]","brass");
      for(let j=-6;j<=6;j++){
        const q=r(1.66*Math.sqrt(39-j*j));
        for(let i=-q;i<=q;i++){
          const mark=f(i/3,j/2,18);
          p(135+i,22+j,abs(i)===q?i<0?"(":")":mark>.69?"*":mark>.4?":":".",t("leaf",.91-j*.066-i*.014));
        }
      }
      d(132,28,[" \\|/  ","--@-- "," / \\  "],"oak");
      lantern(99,12,5,5);
      desk(89,54,89,12,8,"wood",true);flask(120,51,"celadon");cup(135,52);cup(145,52);jar(162,52,9,"steel","wood",true);
      cask(23,49);cask(49,49,25,13);cask(38,63,28,17);jar(76,63,8,"steel","brass",true);
      break;
    }
    case 13:{
      stage(10,190,41,6,"stone");
      shoji(16,10,37,28,"jade",false,3);
      view(55,7,119,31,"square","street",2);
      for(const x of [23,37,51]){
        const dy=x===37?5:0;
        l(x,6,x,15+dy,"brass");
        for(let i=0;i<3;i++){
          const z=i===0?x-5:i===1?x-2:x+1;
          d(z,14+dy+i*3,[" \\|/ ","( o )"," '-' "],["leaf","light","brass"]);
        }
      }
      lantern(150,11,6,5);
      desk(39,47,119,12,5,"wood",true);
      basket(66,39,37,2);basket(110,39,37,0);
      for(const a of [22,66,110])basket(a,52,39,a===22?0:a===66?1:2);
      gunny(169,55,"wood");gunny(161,62,"leaf");
      break;
    }
    default:throw Error("Unpainted interior "+n);
  }
}

