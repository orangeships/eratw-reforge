import { landscape } from "./landscape.mjs";
import { storeKit } from "../storeroom-furniture.mjs";

// All geometry in cells. Low tables use the front edge as the anchor.
// Furniture is composited over the view, including its empty cells.
export function interior(key,k) {
  const id=key.slice(8);
  const {put:p,text:s,line:l,stamp:d,tone:t,fill,grain:g,mist,tea,vase,scroll}=k;
  const {abs,round:r,sin}=Math;
  const {room,post,beam,lamp,rack,chest,caseBox,jar,books,ladder,bedding,ash,gold}=
    storeKit(k,id.length%2?85:118,id.endsWith("house")?"wood":"oak");
  const {screenDoor,vista,rabbit,pool,bamboo,stone}=landscape(k);
  function desk(x,y,w,c=ash,h=9){
    for(const a of [x+4,x+w-7])post(a,y,h,c);
    for(let j=0;j<=7;j++){
      const a=x+j*2,n=w-4*j;
      s(a,y-j,(j===7?"_":j%3?".":"-").repeat(n),t(c,j===7?.98:.54));
      p(a,y-j,"/",c);p(a+n-1,y-j,"\\",c);
    }
    beam(x-1,y,w+2,c);
  }
  function cushion(x,y,c){
    for(let j=0;j<5;j++){
      const a=x-j,w=19+j*2;
      s(a,y+j,j===0?"_".repeat(w):"/"+(j===4?"_":j===2?"'":" ").repeat(w-2)+"\\",t(c,j===2?.54:1.06));
    }
    s(x-4,y+5,"'-------------------------'",t(c,.74));
  }
  function lampStand(x,y){
    for(const a of [-6,6])post(x+a,y-9,10,"wood",2);
    beam(x-8,y-10,18);
    for(let j=0;j<9;j++)s(x-5,y-19+j,j%4?"|*##***##*|":"+---------+",j%4?"light":"wood",j%4?1:0);
    s(x-7,y-20,".=============.","oak");
  }
  function tatami(y=47){
    for(let j=y;j<72;j++){
      const z=1+(j-y)*.047;
      for(let i=0;i<200;i++){
        const a=(i-103)/z+103,b=abs(a-r(a/33)*33);
        const seam=b<.6/z||j===54||j===69;
        const weave=j%3===0&&(r(a)+j)%11<4;
        p(i,j,seam?j===54||j===69?"-":abs(i-103)<19?"|":i<103?"/":"\\":weave?"-":" ",t(seam?"jade":"leaf",seam?.69:.38));
      }
    }
  }
  function back(x,w,style="wide",seed=-8){
    room(19,181,45,7);
    tatami();
    if(w)vista(x,13,w,25,style,seed);
    for(const a of [22,157])if(a+21<x||a>x+w)screenDoor(a,11,22,31);
  }
  function cabinet(x,y,w,n){
    post(x-2,y,n*6+4);post(x+w,y,n*6+4);
    for(let j=0;j<n;j++)for(let i=0;i<w;i+=14){
      const a=x+i,b=y+j*6;
      k.box(a,b,14,6,ash);
      s(a+2,b+1,"--    ---","bark");s(a+5,b+2,"[o]",gold);
      s(a+2,b+4,"'--.  ---","bark");
    }
    beam(x-3,y-2,w+7);beam(x-3,y+6*n,w+7);
  }
  function bottle(x,y,c="ice"){
    d(x-4,y-8,["  .---.  ","  '---'  ","   | |   ","  /   \\  "," / '  :\\ ","(  --- :)"," \\    :/ ","  '---'  "],["wood",gold,c,c,c,c,c,c]);
  }
  function herbs(x,y){
    l(x,6,x,y,"wood");
    for(let i=-4;i<=4;i++){
      const v=x+i*2,b=y+10-abs(i);
      l(x,y,v,b,i%2?"leaf":"jade");
      s(v-1,b,i%3?"v":"*v*",i%3?"jade":"pearl");
    }
    s(x-2,y,"=8=8=","oak");
  }
  function bench(x,y,w){
    for(const a of [x+4,x+w-7])post(a,y,8);
    for(let j=0;j<4;j++)s(x+j,y-j,"-".repeat(w-2*j),t("wood",j===3?1:.6));
    beam(x,y,w);
  }
  function stove(x,y){
    fill(x,y-14,45,15,":","slate");beam(x-2,y-16,49,"steel");
    fill(x+6,y-11,33,11);
    d(x+13,y-10,["   (   )   (     ","    ) (     )    ","    (  /\\  (   ) ","  (  \\/  \\  ) /  ","   \\      \\/ /   ","    \\       (    ","    /        \\   ","   /          )  ","  (___________)  ","  '==========='  "],"wood");
    for(let j=0;j<4;j++)s(x+16+j,y-3-j,"*#".repeat(5-j),j<2?"light":"oak",1);
    d(x+8,y-24,["          .------.       ","        .'        '.     ","       /    _o_     \\    "," __  .----'-----'----.   "," \\ \\(  *         :::  )  ","  \\_|    '        ..  |  ","    (               : )  ","     \\_______________/   ","       '-----------'     "],"ice");mist(x+10,y-25,8);
  }
  function basin(x,y){
    d(x,y-9,["            ___        ","          .'   |       ","        _/     |       "," .-----=--------------.","(_____________________)"," \\:                  / ","  '-----------------'  ","      |::      |       ","      |________|       "],"ice");
    s(x+8,y-5," .  ~ ~","cyan",3);
  }
  function medicineRack(x,y){
    const [a,b,z]=rack(x,y,55,[9,9,9]);
    for(const i of [11,24,37])bottle(x+i,a,i===24?"mint":"ice");
    books(x+8,b,20,4);jar(x+40,b,6,"jade");caseBox(x+7,z,36,7);
  }
  function robe(x,y,c){
    d(x,y,[
      "      ___ ___      "," .---'\\  V  /'---. ","/  .   \\   /   .  \\","|  :    \\ /    :  |",
      "|  :     X     :  |","|  :    / \\    :  |","|__|   /   \\   |__|","   |===========|   ",
      "   |====>o<====|   ","   | /  | |   :|   ","   |/   | |   :|   ","   | .  | | * :|   ",
      "   | :  | |   :|   ","   | :  | |   :|   ","   | *  | |   :|   ","   |____|_|____|   ",
    ],[ash,c,c,c,c,c,c,"oak","light",c,c,c,c,c,c,c]);
  }
  function corridor(vx,vy,side){
    const end=side===0;
    if(!end){
      vista(side>0?0:vx+17,4,side>0?vx-17:183-vx,43,"rail",side>0?-vx:vx);
    }
    for(let j=0;j<72;j++)if(j>vy+7||j<vy-10){
      const z=(j-vy)/8,w=r(abs(z)*17);
      for(let x=Math.max(0,vx-w);x<=Math.min(vx+w,199);x++){
        const a=(x-vx)/z;
        const joint=abs(a-r(a/5)*5)<.58/abs(z);
        p(x,j,joint?abs(a)<1?"|":a<0?"/":"\\":r(23/z)!==r(23/(z+.125))?"-":" ",t(joint?"oak":"wood",j>vy?.62:.43));
      }
    }
    screenDoor(vx-16,vy-10,33,19,true);
    for(const dir of [-1,1]){
      for(let j=0;j<5;j++){
        const a=[16,27,45,75,122,196][j],b=r(a*1.63),x=vx+dir*a;
        if(dir!==-side)for(let z=a;z<b;z++){
          const top=vy-r(z*.66),h=r(z*1.13);
          for(let v=0;v<h;v++){
            const bar=(z-a)%Math.max(5,r(a/4))===0,rail=v%Math.max(4,r(a/6))===0;
            p(vx+z*dir,top+v,bar?"|":rail?"-":v>h*.74||j%2===0?" ":v%4===1?".":" ",t(bar?"wood":j%2?"oak":"steel",bar?.75:.52));
          }
        }
        const top=vy-r(a*.66);
        post(x,top,r(a*1.15),"wood",2+j);
        for(const h of [-.65,.47])l(x,vy+r(a*h),vx+dir*b,vy+r(b*h),ash);
        if(dir===-side)l(x,vy+r(a*.2),vx+dir*b,vy+r(b*.2),"oak","=");
      }
    }
    if(end){for(const [x,y] of [[15,26],[148,28],[46,30],[117,31]])s(x,y,"[o]","oak");lamp(vx-4,5);beam(vx-18,vy+9,37);s(vx-1,vy+1,"()","oak");}
    else lamp(vx-side*43,7);
  }
  switch(id){
    case "corridor": corridor(145,30,1);break;
    case "mid-corridor": corridor(88,35,0);break;
    case "eientei-2f":
      corridor(45,29,-1);
      for(let i=0;i<8;i++)beam(111+i*4,46+i*4,57,"steel");
      post(110,33,23);l(110,33,151,67,"oak");break;
    case "passage":
      room(10,184,47,5);
      vista(12,7,171,39,"rail",5,.72);
      k.roof(48,21,17,35,9);screenDoor(21,33,54,8,true);
      for(const x of [11,82,155,181])post(x,3,46,"wood",5);
      beam(0,39,200);bench(113,55,72);tea(135,46);lamp(94,8);break;
    case "waiting":
      back(38,44);screenDoor(99,11,50,32);scroll(152,13,"wood");
      for(const [x,y] of [[34,45],[77,59]]){
        bench(x,y,73);for(let j=0;j<3;j++)cushion(x+5+j*22,y-6,j===1?"steel":"jade");
      }
      lamp(91,14);vase(157,52,"rose");bench(142,59,34);break;
    case "pharmacy":
      room(25,181);cabinet(26,12,70,5);vista(103,12,32,20,"round");
      medicineRack(141,10);herbs(111,11);lamp(78,9);
      desk(39,56,90,"wood");books(50,53,22,3);
      d(77,41,["           /| ","          / / ","         / /  "," _______/ /__ ","(____________)"," \\::::::::::/ ","  \\        /  ","   '------'   ","    |____|    "],"ice");
      bottle(102,53,"jade");bottle(116,53);jar(146,60,10,"jade","oak",true);break;
    case "clinic":
      back(75,66);medicineRack(17,10);screenDoor(148,10,29,34);
      bedding(112,43,51,"steel");beam(100,59,83);post(103,61,5);post(174,61,5);
      desk(24,55,63);caseBox(38,53,22,10,"ice");s(46,47,"-+-","red");
      bottle(72,52);lamp(87,12);break;
    case "guest-wc":
      back(58,37,"round");screenDoor(110,12,55,33);s(132,30,"(o)","oak");
      bench(45,54,54);basin(61,52);lamp(100,13);break;
    case "eientei-wc":
      room(31,165);screenDoor(45,11,48,32);post(94,10,35);
      d(110,31,["     .--------------.   ","     |  .        :: |   ","     |             o|   ","     |______________|   ","       ||         ||    ","    .----------------.  ","  .'   .--------.     '."," (____'__________'_____)","  \\::::::::::::::     / ","   \\                 /  ","    \\_     ________.'   ","      |    |            ","     _|____|__          "],"ice");
      lamp(148,13);cushion(105,53,"steel");break;
    case "eientei-dressing":
      back(131,34,"round");beam(79,14,47);robe(81,16,"mint");robe(105,16,"steel");
      const levels=rack(25,11,48,[9,9,9]);
      for(const y of levels)for(const x of [33,52])d(x,y-6,["   .------.   "," .----------. ","(____________)"," \\:|:|:|:|:|/ ","  \\:::::::/   ","   '-----'    "],["ice","steel","oak","wood","wood","oak"]);
      bench(71,57,80);books(88,55,26,3);lamp(69,10);break;
    case "eientei-bath":
      back(42,115,"rail",5);
      pool(26,42,148,25,102);
      for(let j=0;j<3;j++){
        s(23-j,39+j,"=".repeat(154+2*j),"wood");s(8-j,66+j,"=".repeat(184+j*2),ash);
      }
      for(const x of [24,175])for(let i=0;i<6;i++)l(x+i,41,x+i+(x>100?12:-12),66,"oak");
      for(const a of [53,86,134])mist(a,49,14);
      k.barrel(158,57,"wood");lamp(33,13);break;
    case "eientei-hall":
      back(83,40,"round");screenDoor(32,12,43,28,true);screenDoor(132,12,43,28,true);
      for(const x of [78,125])post(x,8,39);
      for(const x of [19,182])lamp(x,15);
      for(const x of [38,114]){
        desk(x,55,47,ash,6);if(x===38)tea(x+10,47);else{bottle(128,52);books(136,52,16,2);}cushion(x+11,63,"jade");
      }break;
    case "eientei-living":
      back(29,63,"rail");scroll(145,10,"oak");screenDoor(98,11,37,31);
      for(let j=0;j<12;j++)s(63-j,52+j,"/"+":.  ".repeat(18+r(j/2)).slice(0,72+2*j)+"\\",t("plum",.78));
      desk(61,51,77,"wood",4);tea(83,42);
      cushion(24,58,"jade");cushion(145,56,"plum");lamp(112,13);break;
    case "eientei-kitchen":
      room(14,188);vista(76,13,46,20,"wide",-2);stove(25,51);rack(137,10,50,[11,10,9]).forEach((y,i)=>{
        jar(150,y,6,i?"steel":"jade");jar(172,y,5,i?"wood":"steel");
      });
      desk(89,55,80);tea(101,46);bottle(148,53);herbs(62,11);herbs(78,12);lamp(130,14);break;
    case "eientei-store":
      room(22,164);medicineRack(26,12);ladder(8,58,30,47);
      chest(113,58,59,18);jar(129,38,9,"steel","bark",true);caseBox(145,38,21,10);
      for(const x of [72,93])k.barrel(x,53,"oak");lamp(94,15);break;
    case "eientei-2f-store":
      room(36,170,48,6);screenDoor(76,12,47,23);
      for(let j=0;j<2;j++)chest(21+j*6,61-18*j,43-j*6,14,ash);
      cabinet(122,13,56,5);books(87,54,22,4);jar(141,62,13,"steel","wine",true);lamp(62,12);
      for(let x=0;x<45;x+=4)l(x,0,0,45-x,"slate");break;
    case "eientei-basement":
      room(16,186,46,7);cabinet(88,14,56,4);
      for(let j=0;j<10;j++)beam(52-j*5,17+j*4,32+j*2,"steel");
      for(const j of [1,4,7,10])post(82-j*3,4+j*4,14);l(82,4,52,44,"oak");
      bedding(109,46,47,"slate");lampStand(84,52);books(68,60,21,3);break;
    case "eirin-room":
      back(90,62,"round",1);medicineRack(23,12);scroll(165,9,"steel");
      desk(58,55,79);books(70,51,22,4);bottle(100,52);books(109,53,19,2);
      lampStand(29,57);chest(139,61,39,13,ash);
      for(let j=0;j<3;j++)k.oval(156,38,10-j*3,7,"steel","o");
      s(154,38,"(@)","light");l(156,45,156,47,"oak");break;
    case "kaguya-room":
      back(78,54,"round",2);bedding(57,42,72,"plum");
      for(const a of [39,142]){
        for(let j=0;j<42;j++){
          const w=r(18-10*sin(j/12));
          s(a+(a<100?0:18-w),j+8,"|"+":'.".repeat(7).slice(0,w)+"|",t("rose",.72+.17*sin(j/6)));
        }
        s(a+2,29,"=8=8=8=8=8=8=","oak");
      }
      beam(32,6,138);lampStand(28,58);desk(145,58,47);vase(174,49,"rose");break;
    case "tewi-room":
      back(31,57);bedding(113,40,45,"leaf");chest(20,60,38,14);rabbit(37,45);rabbit(103,61);
      for(const x of [72,86,92]){
        const y=46+x%12;
        d(x,y,["\\ | /"," \\|/ ","(===)"," \\:/ ","  V  "],["leaf","jade","oak","wood","oak"]);
      }
      lamp(145,15);break;
    case "udonge-room":
      back(109,58);cabinet(28,12,56,5);bedding(40,47,43,"violet");
      beam(88,13,18);robe(87,15,"ice");desk(118,55,64);books(127,53,19,3);
      d(150,43,["    .----.    "," .-'      '-. ","(  |      |  )","|  |      |  |","[==]      [==]","'--'      '--'"],"rose");lamp(66,11);break;
    case "empty-eientei":
      back(30,68);screenDoor(112,10,58,34);cushion(102,54,"steel");bench(30,43,53);vase(55,35,"rose");lampStand(153,52);break;
    case "eientei-2f-empty":
      back(105,51,"round");scroll(64,12,"steel");screenDoor(21,10,36,31);
      lampStand(93,47);chest(121,55,43,12);break;
    case "mokou-house":
      room(12,168);vista(116,13,43,22,"rail",23);
      stove(44,51);beam(29,18,61);
      for(const x of [97,107,118])herbs(x,12);
      for(let j=0;j<4;j++)for(let i=0;i<5-j;i++)s(20+i*5+j*2,53-j*2,"(o)","wood");
      desk(107,56,65);tea(122,47);cushion(74,60,"bark");break;
    case "mystia-house":
      room(28,183);vista(45,14,58,18,"wide",-2);
      for(const x of [117,131,145,159])herbs(x,13);
      beam(114,9,58);k.barrel(151,44,"wood");k.barrel(132,44,"oak");
      desk(27,56,86);jar(51,53,8,"jade","wine",true);
      for(let i=0;i<4;i++){
        const x=72+i*8;
        l(x,53,x+2,43,"oak");for(let j=0;j<3;j++)s(x-1,45+j*2,"(*#)","wood");
      }
      lamp(35,15);lamp(112,20);break;
    case "kagerou-house":
      room(16,168);vista(46,11,70,30,"round");bedding(44,43,58,"bark");
      for(let i=0;i<4;i++)l(151+i*4,15,144+i*4,27,"oak","/");
      chest(125,58,50,16,"wood");lampStand(26,57);
      d(118,55,[" /\\ /\\","(  '  )","|:| |:|","|:| |:|","'-' '-'"],"steel");break;
    case "larva-house":
      room(18,175);vista(78,10,82,25,"wide",-3);
      for(let i=0;i<6;i++){
        const x=84+i*13,y=26+(i%2)*3;
        l(x,y,x,34,"leaf");d(x-3,y-2,[" .***. ","(*@@@*)"," '***' "],"oak");
      }
      bedding(25,40,48,"leaf");desk(98,57,74,"wood");vase(123,48,"pearl");
      for(const x of [130,146,154])d(x,41+x%8,["/\\ /\\"," >*< ","\\/ \\/"],"mint");
      lamp(53,15,"jade");break;
    case "medicine-house":
      room(27,163);vista(58,15,47,22,"round",-7);cabinet(121,15,42,4);
      desk(39,54,81,"plum");
      for(const [x,c] of [[61,"mint"],[79,"violet"],[101,"rose"]]){
        bottle(x,51,c);mist(x,42,11,c);
      }
      vase(146,49,"pearl");lamp(114,12,"violet");break;
    case "empty-hut":
      room(24,158);vista(41,17,41,18,"rail",-5);stove(115,49);
      bench(28,57,68);jar(47,54,7,"steel");bottle(76,55);s(132,17,"=o======o=","oak");break;
    case "ruined-house":
      room(29,180);vista(75,10,68,30,"wide",-2);
      for(const [x,y] of [[0,18],[23,47],[69,7],[157,46]]){
        for(let j=0;j<4;j++)l(x,y+j,x+(x===157?42:48),y+(x===69?23:x===0?10:16)+j,j===0?"wood":"bark");
      }
      for(let j=0;j<12;j++)stone(24+j*13,57+r(g(j,1)*11),3+j%5,3);
      bamboo(90,39,31,2,9,"jade",5);lampStand(58,53);cushion(86,49,"bark");break;
    default: throw Error(key);
  }
}
