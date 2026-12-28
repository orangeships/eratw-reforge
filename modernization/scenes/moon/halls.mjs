import {villa} from "./villa.mjs";
import {sky} from "./sky.mjs";
import {furniture} from "./furniture.mjs";
const {round:r,abs,min,max,PI,sin,cos}=Math;

export function halls(n,k){
  const {put:p,text:s,fill,stamp:d,stroke:u,line:l,grain:g,field:f,tone:t,blend:m,windowSpan}=k;
  const vx=({21:122,22:58,23:126,40:154,44:100})[n];
  const {stage,post,beam,view,rail,drape,shoji,postLantern,floorboards,rack,jar,books,chest,ash}=villa(k,vx,"celadon",30);
  const {desk,bowl,cup,cushion,platter,candle,flask}=furniture(k,vx);
  const {lantern,roof,tower}=sky(k);

  function sandals(x,y){
    d(x,y,[" .----.  .----. ","(  o  )(  o   )","| / \\ ||  /\\  |","(     )(      )"," '---'  '----' "],["brass","wood","steel","wood","bark"]);
  }
  function wingedLances(x,y){
    for(const q of [x,x+15]){
      l(q,y-34,q,y,ash);
      l(q+1,y-33,q+1,y,"wood");
      d(q-3,y-42,["   /\\   ","  /: \\  "," / :  \\ "," | :  | ","  \\: /  ","   \\/   "," --==-- ","  '||'  "],["ice","steel","ice","steel","celadon","steel","brass","oak"]);
      for(let j=0;j<6;j++)s(q-2,y-33+j,"|","brass");
    }
    s(x-5,y-10,"[=========================]","wood");
    s(x-5,y,"[_________________________]","steel");
    for(const a of [x-4,x+18])l(a,y-9,a,y-1,"brass");
  }
  function stairs(x,y){
    const n=7;
    for(let i=0;i<n;i++){
      const a=x-5*i,b=y+4*i,w=27+i*8;
      fill(a,b,w,4," ","slate");s(a,b,"_".repeat(w),"steel");
      s(a,b+1,"=".repeat(w),"tide");
      for(const q of [a,a+w-1])l(q,b,q,b+4,"slate");
    }
    for(const side of [-1,1]){
      const a=side===-1?x:x+26,b=a+(side===-1?-31:20);
      for(let j=0;j<4;j++){
        const x1=r(a+(b-a)*j/3);
        post(x1,y+r(j*8)-12,14,t("celadon",.78),3);s(x1-1,y+r(j*8)-13,"[===]","brass");
      }
      l(a,y-11,b,y+13,"oak");l(a,y-10,b,y+14,"wood");
    }
  }
  switch(n){
    case 21:{
      // Formal threshold at eye level, then a raised gallery beyond it.
      stage(21,182,43,8,"stone");
      view(73,11,66,29,"square","garden",4);
      shoji(36,10,37,29,"oak",true,3);shoji(139,10,37,29,"oak",true,3);
      rail(77,33,59,24);
      post(69,8,36,"celadon",4);post(137,8,36,"celadon",4);
      for(let j=0;j<8;j++){
        const a=20-r(2.45*j),w=161+r(4.3*j);
        s(a,41+j,(j===0||j===6?"_":j===7?"=":j%3===0?"-":" ").repeat(w),j===6?"celadon":"tide");
        for(let i=0;i<8;i++)p(a+r(w*i/8),41+j,"'","steel");
      }
      for(let j=0;j<3;j++){
        const w=62+j*12,x=106-w/2;
        s(x,48+j*3,"_".repeat(w),"steel");
        s(x,49+j*3,"=".repeat(w),"tide");
        s(x,50+j*3,"["+"-".repeat(w-2)+"]","slate");
      }
      const [a,b]=rack(21,33,43,[6,7],"wood");
      sandals(28,a-5);sandals(39,b-5);sandals(99,60);
      jar(164,55,11,"jade","celadon");
      for(const [x,dir] of [[162,-1],[167,1]]){
        const u=x+dir*6;
        for(let j=0;j<16;j++){
          const w=r(3.6*j/15),a=x+r(dir*j*.29);
          s(a-w,40-j,"|"+":".repeat(2*w)+"|",t(dir<0?"cobalt":"violet",.75+j*.027));
          if(j===12)s(a-w,40-j,"=".repeat(w*2+2),"wood");
        }
        l(u,26,u,20,"brass");s(u-2,20,".---.","oak");p(u-2,21,"|","wood");
      }
      lantern(105,12,5,4);
      break;
    }
    case 22:{
      // One continuous view opens to the right of the long gallery.
      const vy=29;
      view(77,0,123,55,"square","garden");
      for(let j=0;j<72;j++){
        const delta=j-vy;
        if(abs(delta)<10)continue;
        const h=abs(delta)/10,lo=r(vx-22*h),hi=r(vx+20*h);
        for(let x=max(0,lo);x<=min(199,hi);x++){
          const u=(x-vx)/h;
          const slash=abs(u-r(u/6)*6)<.59/h;
          const join=delta>0&&[40,43,48,56,68].includes(j)||delta<0&&[18,15,11,5].includes(j);
          const ch=join?"-":slash?abs(u)<2?"|":u*delta>0?"\\":"/":" ";
          p(x,j,ch,t("celadon",join?.51:delta>0?.41:.35));
        }
      }
      // Far end and left-hand sliding screens share the same slope as the floor.
      shoji(36,19,42,19,"oak",true,4);
      for(let i=0;i<36;i++){
        const a=r(vy-10*(vx-i)/22),b=r(vy+10*(vx-i)/22);
        for(let j=a;j<=b;j++){
          const u=r(52*Math.log((vx-i)/22)),v=r(30*(j-a)/(b-a));
          const seam=u%13===0||v===0||v===30;
          p(i,j,seam?u%13===0?"|":"-":u%5===0?"|":v%6===0?"-":".",seam?"steel":"slate");
        }
      }
      for(let a=78;a<200;a++){
        const q=(a-vx)/20,t0=r(vy-10*q),b=r(vy+10*q);
        for(let j=0;j<max(1,r(q));j++){
          p(a,t0+j,"=","steel");
          if(q<4.4)p(a,b-j,"-","tide");
        }
        for(const j of [r(vy+4.5*q),r(vy+7.5*q)]){
          p(a,j,"-","brass");p(a,j+1,"-","slate");
        }
      }
      l(78,34,199,62,"brass");l(78,35,199,63,"wood");
      l(78,38,199,84,"steel");
      for(const a of [82,94,110,119,138,153,185]){
        const q=(a-vx)/20;post(a,r(vy+4.5*q),r(5.5*q)+1,t("tide",1.15),2);
      }
      for(const a of [78,87,102,125,167]){
        const q=(a-vx)/20,y=r(vy-10*q),b=r(vy+10*q);
        post(a,y,b-y+1,"celadon",r(2+q));
        s(a-1,b,"["+"=".repeat(r(2+q))+"]","slate");
      }
      lantern(55,17,2,4);lantern(69,7,4,8);
      break;
    }
    case 23:{
      // Sentry room. The two spears stand clear of the shield and the desk lamp.
      stage(32,186,46,8,"board");
      view(78,12,94,20,"oct","street",3);
      beam(76,33,98);
      chest(41,46,29,13,"steel");
      wingedLances(30,52);
      for(let j=0;j<19;j++){
        const a=r(10*(1-(j/18)**3.4));
        for(let i=-a;i<=a;i++){
          const rim=j===0||abs(i)===a;
          p(65+i,37+j,rim?j===0?"_":"|":abs(i)<2?"|":i<0?":":".",rim?"brass":i<0?"jade":"tide");
        }
      }
      d(62,41,[" .--. ","( <> )"," '--' "],"oak");
      desk(93,53,77,8,7,"wood");books(104,51,23,3);
      d(131,44,[" \\ | / ","  \\|/  ","[=====]","|  :  |","|  :  |","'-----'"],["steel","steel","brass","celadon","celadon","steel"]);
      candle(155,51);cushion(115,63,30,"steel");
      lantern(58,13,4,5);break;
    }
    case 40:{
      // A higher landing, looking over overlapping tile planes and the stairwell.
      stage(12,188,44,7,"board");
      view(18,8,164,35,"square","planet");
      roof(56,27,21,44,9,.76);
      roof(111,32,17,39,8,.6);
      beam(14,41,174,"steel");
      rail(16,34,168,32);
      for(const x of [15,78,130,180])post(x,7,38,"celadon",5);
      s(101,8,"_".repeat(23),"wood");
      l(112,8,112,14,"brass");
      d(109,14,["  .-.  "," /   \\ ","(  o  )"," '-+-' ","   |   "," .---. "," | * | "," |   | "," '---' "],["steel","celadon","ice","celadon","brass","oak","brass","wood","wood"]);
      stairs(141,46);
      chest(24,52,42,13,"slate");k.vase(42,30,"rose");lantern(27,10,4,3);
      break;
    }
    case 44:{
      // Two short rows of cushions face a tea setting, with an uninterrupted
      // central aisle. The octagonal reveal frames the landscape.
      stage(18,182,44,5);
      shoji(24,9,33,32,"oak",true,3);shoji(143,9,33,32,"oak",true,3);
      view(63,8,74,32,"oct","garden");
      for(const a of [58,138])post(a,5,40,"celadon");
      beam(57,5,86,"steel");
      drape(21,7,23,38,1,"violet");drape(180,7,23,38,-1,"violet");
      desk(69,56,62,6,9,"wood");k.tea(80,48);platter(117,54,17);
      s(113,50,"(o)(o)(o)","pearl");s(114,51,"(o)(o)","oak");
      for(const x of [36,139]){
        cushion(x+4,49,21,"steel");cushion(x,60,29,"jade");
      }
      for(const x of [54,146])lantern(x,10,5,5,"pearl");
      break;
    }
  }
}

