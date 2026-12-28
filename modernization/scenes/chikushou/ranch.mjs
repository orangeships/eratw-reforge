import {studio} from "../studio.mjs";
import {fittings} from "../domestic.mjs";
import {outside} from "../outside.mjs";
const {round:R,abs,cos,sin,sqrt,max}=Math;

// Heavy beams, a high loft and the paddock beyond the fence.
export function ranch(n,k){
  const {fill:F,tone:T,blend:M,line:L,text:S,put:P,stamp:D,stroke:U,stars}=k;
  const v=studio(k,n===650?65:119,"wood","steel");
  const {post,beam,view,strip,centre,desk,cushion}=v;
  const f=fittings(k,v);
  const {hills}=outside(k);
  function shoe(x,y){
    D(x-6,y,[
      ".--.     .--.",
      "| o|     |o |",
      "| :|     |: |",
      "| o|     |o |",
      "\\  '.___.'  /",
      " '. o   o .'",
      "   '-----' "
    ],["oak","steel","steel","ice","steel","steel","oak"]);
  }
  function vista(x,y,w,h){
    stars(x+2,y+1,w-4,h*.54,44);
    const b=y+h-1,span=R(w/7);
    hills(x,b-8,w,h*.56,"slate",8);
    hills(x,b-5,w,h*.43,"jade",7);
    for(let i=x+4;i<x+w-2;i+=span){
      L(i,b-9,i,b,"wood");L(i+1,b-9,i+1,b,"bark");S(i-1,b-10,"____","oak");
      if(i+span<x+w){
        L(i,b-7,i+span,b-7,T("oak",.7));
        L(i,b-3,i+span,b-3,"bark");
      }
    }
    for(let i=x+1;i<x+w;i+=3){
      const h=R(2.3*k.field(i/7,5,17));
      L(i,b,i+1,b-h,T("leaf",.6),"/");
    }
  }
  function barn(cy=19){
    for(const side of [-1,1]){
      const a=92+side*78;
      for(let i=0;i<4;i++)L(a,cy+i,92,-5+i,T("wood",i===0?1:i===1?.56:.41));
      post(a,cy-3,49-cy,"wood",6);
      for(let j=0;j<3;j++)L(a,cy+9+j,a-side*23,cy-4+j,T("wood",.86-j*.14));
    }
    beam(0,cy-6,200,"wood");
    for(const x of [17,169])S(x-3,cy-5,"[o===o]","oak");
  }
  function oilLamp(x,y){
    L(x,0,x,y,"steel");
    D(x-6,y,[
      "     _o_     ",
      "   .'   '.   ",
      "  / /---\\ \\  ",
      " / [=====] \\ ",
      " |  |   |  | ",
      " | (     ) | ",
      " | (     ) | ",
      " |  |   |  | ",
      "  \\[=====]/  ",
      "  / .:::. \\  ",
      "  '-------'  "
    ],["oak","steel","steel","wood","oak","oak","oak","oak","wood","steel","oak"]);
    for(let j=4;j<8;j++)centre(x,y+j,j===4?"*":"#@#",j===7?"red":"light",1);
  }
  function hat(x,y){
    D(x-13,y,[
      "       .-----.___         ",
      "      /  '---'   \\        ",
      "      |    .    :|        ",
      "  __  |__________|  __    ",
      " (  '-|====o=====|-'  )   ",
      "  '._              _.'    ",
      "     '------------'       "
    ],["oak","oak","wood","wood","oak","wood","oak"]);
  }
  function stove(x,b){
    for(const i of [x-9,x+6])post(i,b-6,7,"slate");
    for(let j=0;j<26;j++)S(x-4,b-40+j,"|:  ::|",T("steel",.77));
    F(x-12,b-19,25,15);
    for(let j=0;j<14;j++){
      const w=R(11+sin(j*.245)*2);
      centre(x,b-19+j,j===0||j===13?"["+"=".repeat(w*2-1)+"]":"|::"+" ".repeat(w*2-6)+":::|",T("steel",.93));
    }
    D(x-7,b-16,[" .-----------. "," |           |o"," |           | "," |           | "," |           | "," '-----------' "],"steel");
    for(let a=-4;a<=4;a++){
      const h=R(1.9+1.13*cos(a*1.8));
      for(let j=0;j<h;j++)P(x+a,b-12-j,j===h-1?"^":"#",j?"oak":"red",1);
    }
    beam(x-15,b-20,31,"steel");
  }
  if(n===650){
    v.shell({l:9,r:175,foot:46,top:2,eye:25,panel:11});
    view(25,15,65,27,"wide",vista,{c:"wood"});
    v.shield(96,16,17,28,"wood");
    stove(142,48);barn();
    k.moon(70,23,4,true);
    shoe(77,7);oilLamp(117,9);
    k.barrel(179,42,"wood");k.barrel(166,48,"wood");
    // A broad timber table projects into the foreground.
    v.rug(14,70,143,14,T("wine",.8),"diamond");
    desk(36,58,88,10,"wood",10);v.tea(71,54,"steel",2);
    v.vessel(51,56,[2,2,2,3,4,4,4,4,4,4],"jade",5);
    cushion(131,63,29,"wine",6);
  }
  if(n===651){
    v.shell({l:17,r:181,foot:48,top:4,eye:28,panel:9});
    view(98,15,53,23,"wide",vista,{c:"wood",bars:17});
    barn(18);
    v.rug(25,69,117,16,T("steel",.65));
    f.bed(37,62,76,"steel","stripe","wood",6);
    F(56,22,28,8);D(58,23,["  .-------------------.  "," /  '    __  .   :     \\ ","|    /| /  \\/ \\  _      |","| /\\/  V       \\/ \\__/\\ |","|/_____.:..___________\\|","'-----------------------'"],["wood","steel","steel","ice","slate","oak"]);
    shoe(67,13);
    // Tack hook, broad hat, tall pair of boots, and a low riding trunk.
    beam(139,19,48,"wood");hat(159,19);
    L(179,21,179,38,"oak");L(181,21,181,38,"bark");S(178,38,"\\__/","oak");
    v.chest(141,55,40,12,"wood");
    for(const a of [117,128])D(a,52,[" ______ ","| :  : |","|  :   |","|   .  |","| :    |","|      |","|    :. \\_","| .--.    )","'-'  '----'"],["oak","wood","bark","wood","wood","steel","wood","wood","oak"]);
    oilLamp(31,17);
  }
  if(n===652){
    v.ground(43,24,"boards","slate");
    view(0,1,199,41,"wide",(x,y,w,h)=>{
      vista(x,y,w,h);
      // A wooden water wheel sits at the far end of the pasture.
      const u=135,b=26;
      for(let j=-13;j<=13;j++)for(let i=-22;i<=22;i++){
        const q=sqrt((i/22)**2+(j/13)**2),t=Math.atan2(j/13,i/22);
        if(q>1.03)continue;
        const spoke=abs(sin(t*5))*q<.09;
        const edge=abs(sin(t))>.83?"-":abs(sin(t))<.38?"|":sin(t)*cos(t)>0?"/":"\\";
        const ray=abs(sin(t))<.26?"-":abs(sin(t))>.92?"|":cos(t)*sin(t)>0?"\\":"/";
        if(q>.86||spoke)P(u+i,b+j,q>.86?edge:ray,q>.94?"oak":spoke?T("wood",1.14):"bark");
      }
      for(let j=19;j<41;j++)for(let i=0;i<4;i++)P(157+i,j,"|",i===1?"ice":"steel",5);
      beam(156,16,23,"wood");
      D(u-2,b-1,[".---.","( O )","'---'"],"oak");
      L(u,b,u-7,40,"wood");L(u+2,b,u+9,40,"wood");
    },{c:"wood",lip:false});
    for(const x of [9,84,179])post(x,0,47,"wood",6);
    for(let i=0;i<4;i++){
      L(87,23+i,64,8+i,T("wood",.91-i*.14));
      L(90,23+i,113,8+i,T("wood",.91-i*.14));
    }
    beam(0,6,200,"wood");beam(0,41,200,"wood");
    oilLamp(29,10);
    f.pool(42,60,115,22,"oak","jade");
    for(let i=0;i<115;i++)for(let j=0;j<7;j++){
      const edge=i%10===0,iron=j===1||j===5;
      P(42+i,63+j,iron?"=":edge?"|":i%10<4?":":".",iron?"slate":T("wood",edge?.96:.63+.12*sin(i*.43)));
    }
    f.pail(173,61);desk(9,56,29,8,"wood",5);
    f.towel(16,53,14,9,"steel");shoe(83,6);
  }
}
