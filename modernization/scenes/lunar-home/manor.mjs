import {studio} from "../studio.mjs";
import {fittings} from "../domestic.mjs";
import {courtArt} from "./garden.mjs";
import {outside} from "../outside.mjs";
const {round:R,abs,sin,cos,sqrt,PI,min,max}=Math;

// The high public rooms and the quieter service rooms use the same wood
// and brass vocabulary. Separate sight lines lead to a single garden.
export function manor(n,k){
  const {put:P,text:S,line:L,stroke:U,fill:F,stamp:D,tone:T,blend:M,mist}=k;
  const v=studio(k,n===1060?128:n===1063?67:115,"wood","slate");
  const f=fittings(k,v),court=courtArt(k),out=outside(k);
  const {post,beam,centre,strip,vessel,shell,view,desk,cushion,shield,board,rug,lantern}=v;
  function ornament(x,y,w,c="oak"){
    strip(x,y,w,T(c,.61),"-");
    for(let i=0;i<w-9;i+=12){
      S(x+i,y-1,".---.  .---.",T(c,.8));
      S(x+i,y,"| o-'<> '-o|",c);
    }
  }
  function runners(x,y,w,depth,c="wine"){
    board(x,y,w,depth,c,1,0,"mat");
    for(let j=0;j<depth;j++){
      for(const a of [x+j+3,x+w-j-4]){
        P(a,y-j,j%4===0?"*":":","oak");P(a+(a<x+w/2?3:-3),y-j,j%5===2?"o":".",M(c,"rose",.44));
      }
    }
  }
  function entry(){
    const vx=128,vy=25;
    // The left return of a deep vestibule is wider than the right.
    F(0,0,200,72);
    v.ground(40,vy,"tiles");
    view(91,8,70,31,"round",court.landscape,{c:"wood",lip:false});
    for(const [u,r] of [[65,86],[165,183]])court.pane(u,11,r-u,29,false);
    for(const x of [62,86,162,183])post(x,8,34,"wood",4);
    beam(60,6,127,"wood");beam(60,39,127,"steel");
    for(const [x,b,w] of [[51,45,5],[193,47,6],[15,57,9]]){
      const d=x<vx?1:-1;
      for(let j=0;j<5;j++)L(x,b-3-j,x+10*d,b-6-j,T("wood",.79-j*.06));
      post(x,0,b,T("wood",x===15?1.06:.77),w);
      S(x-1,b-3,"["+"=".repeat(w)+"]","steel");
    }
    for(let i=0;i<10;i++){
      L(65+i*12,5,vx+R((65+i*12-vx)*1.41),-2,T("wood",.48));
    }
    for(let j=0;j<3;j++)L(0,66-j,61,40-j,T("wood",.88-j*.17));
    for(let j=0;j<7;j++){
      L(25,4+6*j,51,9+R(j*4.21),T("wood",.49));
    }
    beam(0,2,200,T("wood",.86));ornament(58,7,122,"wood");
    lantern(73,13,"oak","long",8);
    lantern(29,7,"oak","square",4);
    // Threshold and the runner on its far side; slate entry on the near side.
    runners(82,53,84,12);
    beam(0,54,200,"wood");strip(0,57,200,T("steel",.65));
    v.chest(26,59,46,14,"wood");
    f.bowl(45,43,20,"jade");
    for(const [x,y] of [[40,36],[46,36],[51,36],[44,34]])D(x-2,y-1,[" .-. ","(o  )"," '-' "],["leaf","oak","wood"]);
    for(const a of [99,112]){
      D(a,60,["  .----.  "," / .  : \\ "," |.___:.| "," |.   : | "," |   .: | "," '------' "],["steel","ice","steel","steel","slate","steel"]);
    }
    vessel(167,62,[10,10,9,9,11,12,12,12,11,11,10,10,10,9,9],"jade",4);
    for(let j=0;j<22;j++){
      const a=167+R((j-3)*.68),r=R(1+3*sin(j/22*PI));
      for(let i=-r;i<=r;i++)P(a+i,46-j,i===-r||i===r?"/":j===11?"=":i===0?"|":":",T(j===11?"oak":"wine",1.3-i*.13));
    }
    L(178,25,182,19,"oak");U([[181,20],[183,18],[186,18],[186,20]],"oak");
  }
  function screenPainting(x,y,w,h){
    F(x,y,w,h);
    out.hills(x,y+h-8,w,h*.67,"slate",4);
    out.hills(x,y+h-5,w,h*.47,"jade",8);
    out.pagoda(x+R(w*.22),y+h-6,10,2,"oak");
    for(let j=1;j<=5;j++)for(let i=2;i<w-3;i++)if(k.field(i/9,j,32)>.61)P(x+i,y+h-j,"-",T("steel",.76));
    k.disc(x+R(w*.806),y+6,3,"red");
    for(const a of [x,x+R(w/3),x+R(w*2/3),x+w])post(a-1,y-1,h+2,"wood",2);
    for(const b of [y-1,y+h])strip(x-2,b,w+4,"oak","_");
  }
  function living(){
    shell({l:27,r:179,foot:46,top:7,type:"mats",panel:0});
    screenPainting(93,13,74,24);
    view(7,9,63,31,"wide",court.landscape,{c:"wood",rail:true});
    shield(4,8,15,34,"wood");shield(61,8,16,34,"wood");
    post(79,4,45,"wood",5);beam(0,5,200,"wood");
    ornament(93,10,74,"wood");
    lantern(44,10,"oak","square",6);
    desk(89,43,71,6,"wood",4);v.vessel(145,41,[4,4,3,6,7,6,4],"jade",4);
    rug(45,69,120,18,"wine","diamond");
    desk(62,57,84,9,"wood",9);
    v.tea(97,54,"ice",2);f.bowl(75,54,16,"wood");
    for(const [x,y] of [[71,47],[77,47],[74,45]])D(x-2,y,[" *__ ","(___)"],["leaf","oak"]);
    cushion(32,61,27,"plum");cushion(147,60,27,"plum");
    v.planter(176,60,"jade","leaf");
  }
  function kitchen(){
    shell({l:21,r:172,top:6,foot:43,eye:26,panel:13,type:"tiles"});
    view(44,11,59,19,"wide",court.landscape,{bars:13,c:"wood"});
    const shelves=v.rack(126,10,47,[12,10],"wood");
    for(const x of [137,151,163])v.jar(x,shelves[0],5,x===151?"steel":"jade","oak");
    for(let i=0;i<2;i++)f.bowl(140,shelves[1]-3*i,17,"ice");
    v.jar(160,shelves[1],6,"wood","wood",true);
    for(const x of [109,117]){
      L(x,6,x,22,"wood");
      for(let j=0;j<4;j++){
        const a=x+(j%2?2:-2);
        D(a-2,10+j*3,["-^-","(o)"," v "],["leaf","red","wine"]);
      }
    }
    // Two fire mouths sharing a plastered stove.
    F(24,41,84,14);
    for(let j=0;j<13;j++){
      strip(24,41+j,84,T("steel",.64),j%4===0?"-":".");
      for(let i=0;i<6;i++)P(27+i*14+R((j%8)/4),41+j,"|","slate");
    }
    board(20,40,92,7,"steel");
    beam(20,40,93,"steel");
    for(const a of [48,87]){
      D(a-8,44,["   .--------.   ","  /   ____   \\  "," | .-'    '-. | "," | |        | | "," | |        | | "," | |        | | "," |_|________|_| "],"steel");
      S(a-4,49,"**#**##*","oak",1);S(a-4,48," /:./\\: ","red",1);
    }
    // Stacked bamboo steamers and a cast-iron wok.
    for(let j=0;j<3;j++){
      const y=24+j*4;
      centre(49,y,".=================.","oak");
      for(let a=1;a<4;a++)centre(49,y+a,"|::.: . . . : .:::|",a===3?"wood":"bark");
    }
    centre(49,23,"___o___","wood");mist(39,24,8);mist(53,22,9);
    f.bowl(91,37,29,"steel");U([[79,32],[73,32],[67,28]],"wood");L(95,30,106,21,"oak");
    desk(118,57,71,10,"wood",11);
    board(124,54,41,6,"oak",1);
    D(137,45,[".---------------.       ","| .             |=======]","'---------------'       "],["steel","ice","steel"]);
    for(let j=0;j<4;j++)centre(138+j*5,51,"(o)","leaf");
    v.vessel(173,54,[3,3,3,4,5,5,5,5,5],"jade",4);
    lantern(19,12,"oak","long",4);
  }
  function empty(){
    shell({l:11,r:146,top:5,foot:43,eye:20,type:"mats",panel:0});
    // Corner view from inside the room, over an open sill into the garden.
    view(15,8,113,32,"wide",court.landscape,{c:"wood"});
    shield(12,7,24,34);shield(117,7,27,34);
    post(143,4,42,"wood",6);post(27,6,40,"wood");
    beam(7,40,141,"wood");beam(0,5,200,"wood");
    for(let a=0;a<4;a++){
      const x=151+a*15;
      post(x,3,42+a*4,"bark",3);
    }
    L(149,13,199,6,"wood");L(149,37,199,46,"wood");
    lantern(157,11,"oak","square",5);
    // A spare rolled bedding set is tied and set to the side, leaving the mats open.
    for(let i=0;i<3;i++)f.pillow(112+i*2,56-i*4,52-i*5,i===1?"violet":"steel");
    for(const x of [129,145])L(x,43,x,55,"wood");
    S(129,48,"-----<=8=>-------","oak");
    for(const [x,y] of [[38,52],[46,54],[58,49]])S(x,y,"'~.","plum");
  }
  [entry,living,kitchen,empty][n-1060]();
}
