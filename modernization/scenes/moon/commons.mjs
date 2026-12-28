import {villa} from "./villa.mjs";
import {sky} from "./sky.mjs";
import {furniture} from "./furniture.mjs";
const {round:r,abs,min,max,PI,sin,cos}=Math;

export function commons(n,k){
  const {put:p,text:s,fill,stamp:d,stroke:u,line:l,grain:g,field:f,tone:t,blend:m}=k;
  const vx=({24:111,25:78,26:111,27:84,28:84})[n];
  const {stage,post,beam,view,shoji,postLantern,rail,rack,jar,books,chest,caseBox,ladder,ash}=villa(k,vx,n===26?"celadon":"wood",28);
  const {desk,bowl,cup,cushion,platter,candle,flask,folded,kettle,gunny}=furniture(k,vx);
  const {lantern}=sky(k);
  function utensils(x,y,n=3){
    beam(x,y,10*n+3,"wood");
    for(let i=0;i<n;i++){
      const a=x+6+10*i,b=y+8+i%3;
      l(a,y+2,a,b,"steel");
      s(a-1,y+2,"(o)","brass");
      if(i%3===0)d(a-2,b,[" _|_ ","/ : \\","\\___/"],"ice");
      if(i%3===1)d(a-2,b,[" _|_ ","| : |","| : |","'---'"],"celadon");
      if(i%3===2)d(a-1,b,[" | "," | ","/ \\","| |","\\_/"],"steel");
    }
  }
  function steamingBowls(x,y){
    for(let i=0;i<3;i++)bowl(x,y-i*2,16,i%2?"steel":"ice");
    k.mist(x-2,y-10,7);
  }
  function bench(x,y,w,c="wood"){
    desk(x,y,w,5,3,c);
    for(let i=0;i<2;i++)s(x+8+i*r(w*.5),y-1,"-".repeat(r(w*.32)),"steel");
  }
  function headset(x,y){
    d(x-7,y,[
      "  /\\      /\\   "," (  )    (  )  ","  \\ |    | /   ","   \\|____|/    ","   /      \\    ",
      "  |        |   "," [|        |]  "," [|        |]  ","  '        '   "
    ],["steel","ice","ice","celadon","steel","steel","brass","brass","wood"]);
    s(x-1,y+3,"(o)","oak");
  }
  function chess(x,y,w,h){
    desk(x,y,w,5,h,"wood");
    for(let j=0;j<=6;j++){
      const a=x+3+r(j*.79),b=x+w-5-r(j*.79);
      const row=y-1-2*j;
      s(a,row,"-".repeat(b-a+1),t("brass",.83));
      for(let i=0;i<=7;i++){
        const u=r(a+i*(b-a)/7);
        p(u,row,"+","wood");
        if(j!==6)p(u,row-1,"|","bark");
      }
    }
    for(const [i,j,c] of [[1,5,0],[2,3,1],[2,4,0],[4,2,1],[4,4,0],[5,3,0],[6,2,1],[1,2,0],[3,3,1]]){
      const a=x+3+r(j*.79),b=x+w-5-r(j*.79),u=r(a+i*(b-a)/7);
      s(u-1,y-1-2*j,c?"(o)":"[=]",c?"snow":"cobalt");
    }
  }
  switch(n){
    case 24:{
      // Communal mess. Two ranks of benches and a brass service hatch.
      stage(8,184,39,7,"board");
      view(116,11,58,23,"square","street",3);
      fill(22,10,77,24);beam(19,33,83);beam(20,11,81);post(19,10,29,ash);post(98,10,29,ash);
      utensils(27,12);
      steamingBowls(74,33);flask(88,33,"leaf");
      lantern(110,12,4,5);lantern(178,12,4,5);
      for(const [x,y,w] of [[18,44,85],[112,44,61]]){
        desk(x,y,w,6,5,"wood");bench(x+6,y+7,w-13,"bark");
        if(x===18){bowl(43,43,14,"ice");cup(59,43);bowl(82,43,17,"celadon",true);}
        else{k.tea(126,37);}
      }
      desk(41,62,114,8,6,"wood");
      for(const [x,c] of [[70,"celadon"],[117,"ice"]]){
        bowl(x,60,19,c,x===70);cup(x+18,60);
        if(x!==70){s(x-6,53," ._________. ","pearl");k.mist(x-3,51,8);}
      }
      s(59,61,"--------  --------","brass");s(109,61,"--------  --------","brass");
      break;
    }
    case 25:{
      // The duty room between lessons. A game and the sets left on the pegs.
      stage(25,163,44,7);
      view(32,11,55,26,"square","garden",2);
      beam(96,13,58,"steel");
      for(const x of [110,137])headset(x,11);
      desk(96,37,57,8,4,"steel",true);books(101,36,20,3);books(127,35,17,2);
      postLantern(49,48);chess(68,56,55,13);
      cushion(34,52,26,"jade");cushion(133,51,27,"violet");
      desk(70,68,46,4,4,"bark");k.tea(77,61);
      break;
    }
    case 26:{
      // Formal dining in a corner bay, looking past the dishes to the sea.
      stage(39,193,42,6);
      view(47,9,79,28,"arch","sea-night",0,1);rail(47,31,78,25);
      shoji(138,10,44,29,"jade",false,3);
      post(131,6,37,"steel");
      beam(151,30,30,"wood");
      k.vase(166,23,"pearl");
      // Two place settings and a central tray with a serving dish.
      desk(29,57,121,7,13,"wood");
      platter(90,52,33,"celadon");bowl(90,50,20,"steel",true);
      for(const [x,side] of [[54,1],[126,-1]]){
        bowl(x,54,16,"ice");cup(x+side*14,54);
        l(x-8,54,x+9,55,"brass");
      }
      flask(106,48,"mint");
      cushion(41,65,36,"violet");cushion(107,65,36,"violet");
      lantern(43,10,4,4);postLantern(171,56);
      break;
    }
    case 27:{
      stage(16,175,45,8,"stone");
      view(57,10,58,23,"square","peach",3);
      utensils(20,10,3);
      const [a,b]=rack(124,11,45,[10,11]);
      jar(136,a,6,"celadon");jar(154,a,6,"jade","brass");
      bowl(137,b,16,"ice");bowl(137,b-2,16,"steel");bowl(137,b-4,16,"ice");flask(154,b,"mint");
      // Raised hearth with a lidded iron stockpot.
      for(let j=0;j<17;j++){
        const x=19,y=34+j;
        s(x,y,(j%4===0?"-":".").repeat(59),t("slate",j%4===0?.94:.55));
        for(let i=0;i<4;i++)p(x+((i*17+r(j/4)*8)%58),y,"|","steel");
      }
      beam(17,33,63,"steel");
      fill(33,40,28,10);
      d(33,39,["  .----------------------.  "," /                        \\ ","|                          |","|                          |","|                          |","|                          |","|                          |","|                          |","|                          |","|__________________________|"],"slate");
      for(const [x,y] of [[40,45],[46,44],[53,45]]){
        d(x-2,y,["  )  "," ( ) ","(   )"," ' ' "],"red");
        s(x-1,y+2,"**#","oak",1);p(x,y+1,"#","light",1);
      }
      d(31,23,["                _o_               ","          _____/===\\_____         ","       .-'               '-.      ","   .--[=====================]--.  ","   '--|   '              :  |--'  ","      |  '              :   |     ","      |                :    |     ","      (                :    )     ","       \\           ...     /      ","        '-----------------'       "],["brass","steel","steel","celadon","steel","steel","steel","steel","slate","steel"]);
      k.mist(36,24,8);
      lantern(119,13,4,5);
      desk(89,57,92,9,8,"wood",true);kettle(154,54,"steel");bowl(109,55,22,"celadon");
      s(119,54,"(========)------","wood");s(119,55,"(________)","steel");
      break;
    }
    case 28:{
      // A sealed storeroom. Tied provisions, a short ladder, and smaller jars
      // leave a clear path through the centre of the floor.
      stage(18,175,43,7,"board");
      const [a,b]=rack(24,9,64,[12,13]);
      for(const [x,c] of [[39,"celadon"],[60,"steel"],[77,"jade"]])jar(x,a,7,c,"wood",true);
      caseBox(34,b,25,10);jar(72,b,8,"wood","brass");
      chest(117,44,45,13,"wood");
      caseBox(126,29,28,11,"steel");
      for(const x of [119,134,155]){
        l(x,7,x,11,"wood");
        d(x-3,11,["  8@8  ","  /|\\  "," ( | ) ","( :|: )"," ( || )","  V V  "],["brass","wood","leaf","leaf","jade","pine"]);
      }
      lantern(101,11,6,4);
      ladder(5,60,15,51);
      gunny(144,54);gunny(163,56,"brass");gunny(148,65,"wood");gunny(126,61,"leaf");
      jar(60,60,11,"steel","brass",true);jar(80,62,7,"celadon","wood");
      break;
    }
  }
}

