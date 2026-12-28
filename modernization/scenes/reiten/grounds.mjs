import {garden} from "./garden.mjs";
import {storeKit} from "../storeroom-furniture.mjs";

export function grounds(id,k){
  const {put:p,text:s,line:l,stroke:u,fill:F,stamp:d,tone:t,blend:m,grain:g,field:f,post,ledge,mist}=k;
  const {sky,sun,road,moss,rock,turf,pine,spray,fence,toro,shoji,roof,hall,pagoda,pool,lotus}=garden(k);
  const {round:r,sin,cos,abs,sqrt,PI}=Math;
  const {beam,lamp,jar}=storeKit(k,104);

  function foot(x,y,w=9){
    s(x-w,y-2,"["+"=".repeat(2*w-1)+"]","steel");
    s(x-w-1,y-1,"/"+"_".repeat(2*w+1)+"\\","slate");
    s(x-w-1,y,"'"+ "-".repeat(2*w+1)+"'","steel");
  }
  function slab(x,y,h,w,pattern=0){
    const a=r(w*.72),b=y-h;
    for(let j=2;j<=h;j++){
      for(let i=-a;i<=a+3;i++){
        const top=j===2,L=i===-a||i===a;
        const ch=top?"_":L?"|":i>a?":":j<6||i<0&&f(i/6,j/9,3)>.47?".":" ";
        p(x+i,b+j,ch,t("steel",top?1.18:L?1.07:i>a?.34:.78));
      }
    }
    if(pattern){
      d(x-2,b+4,["  ^  "," /o\\ "," '|' ","  +  ","  :  "],"steel");
      s(x-1,b+10,":::","slate");
    }
    foot(x,y,w);
  }
  function lantern(x,y,h=9,c="oak"){
    l(x,y,x,y+3,"wood");
    for(let j=0;j<h;j++){
      const a=3+r(2*sin(PI*j/(h-1)));
      for(let i=-a;i<=a;i++){
        const rim=abs(i)===a||j===0||j===h-1;
        p(x+i,y+3+j,rim?j===0||j===h-1?"=":"|":j===4?"-":abs(i)<3?"#":"*",rim?"wood":m(c,"light",1-abs(i/a)),rim?0:1);
      }
    }
    s(x-2,y+h+3,"\\_|_/","wood");
    l(x,y+h+4,x,y+h+5,c);
  }
  function jizo(x,y,h) {
    // Cowl, eyelids, clasped hands and the skirt have separate profiles.
    const a=r(h*.36),b=r(h*.18),face=y-h+b+1;
    for(let j=-b;j<=b;j++){
      const w=r(a*sqrt(1-(j/(b+.23))**2));
      for(let i=-w;i<=w;i++){
        const ch=abs(j)===b?"-":abs(i)===w?i<0?"(":")":i< -w*.58||j<1-b?":":i>w*.3?".":" ";
        p(x+i,face+j,ch,t("steel",abs(i)===w?1.38:1.03-.32*i/w));
      }
    }
    const e=r(a*.42);
    for(const v of [x-e,x+e])s(v-1,face,"--","ice");
    p(x,face+1,".","steel");
    if(h>15){s(x-1,face+2,"'-'","ice");s(x-1,face-2,".o.","oak");}
    for(let j=face+b;j<y;j++){
      const v=(j-face-b)/(y-face-b),w=r(a*(.9+.45*v));
      for(let i=-w;i<=w;i++){
        const vest=v<.44-abs(i/w)*.15;
        const ch=abs(i)===w?i<0?"/":"\\":vest?v<.09?"=":abs(i/w)>.42?":":"-":v>.82?"'":i<0?".":" ";
        p(x+i,j,ch,t(vest?"red":"steel",abs(i)===w?1.12:.83-.18*i/w));
      }
    }
    if(h>14){
      const palm=face+b+2;
      for(const dir of [-1,1]){
        const off=r(a*.78);
        u([[x+dir*off,palm],[x+dir*(off+1),palm+4],[x+dir*4,palm+6],[x+dir,palm+4]],"steel");
        if(h>20)u([[x+dir*4,palm+6],[x+dir*6,y-5],[x+dir*3,y-3]],"slate");
      }
      d(x-4,palm,["   /|\\   ","  ( | )  ","  /   \\  "," /     \\ "],["pearl","ice","steel","steel"]);
    }
    foot(x,y,a+4);
  }

  switch(id){
  case "reiten": {
    // Lanterns flank a path that turns right below the open doors.
    sky(39,3,true);
    sun(158,11,5,"light");
    moss(40); fence(0,44,59);fence(129,44,71);road(96,40,116,48,-9);
    // A second flight enters the gate in shade. The distant screens
    // are small enough to leave breathing room around the opening.
    F(68,23,49,17);
    shoji(83,28,25,6,"oak",false,.8);
    for(const x of [80,95,108])post(x,25,2,11,"bark");
    s(78,35,"=".repeat(34),"bark");
    s(82,36,"-".repeat(25),"steel");
    s(79,38,"-".repeat(31),"slate");
    spray(78,36,7,4,"jade");spray(111,35,8,4,"jade",8);
    for(const [x,dy] of [[51,3],[69,0],[113,0],[131,3]]){
      foot(x+2,49+dy,7);post(x,22,6,26+dy,"wood");
      s(x-1,28,"[======]","oak");
    }
    for(const a of [56,118]){
      F(a,29,12,18,":","shade");
      for(let i=0;i<12;i+=4)l(a+i,29,a+i,46,"bark");
      for(const y of [30,36,44])s(a,y,"============","wood");
    }
    for(const x of [49,67,111,129]){
      s(x-3,25,"\\___________/","oak");s(x-1,26,"\\_______/","wood");
    }
    beam(45,22,97,"wood");beam(48,26,91,"bark");
    roof(93,8,65,13,39,"oak");
    F(84,18,18,8,":","shade");
    k.box(84,18,18,8,"oak");
    d(87,19,["     /\\     ","  \\ /  \\ /  ","   \\____/   ","   '----'   ","    ----    "],"light");
    for(const x of [60,126])lantern(x,27,8);
    pine(3,60,59,1,"jade",3);pine(193,50,34,-1,"pine",9);
    for(const [x,y,w,h] of [[4,65,18,8],[17,67,12,5],[177,64,13,6],[193,60,15,9]])rock(x,y,w,h);
    toro(39,60);toro(153,55);
    turf(27,66,1.25);turf(148,61,.9);turf(179,70,1.36);
    break;
  }
  case "seita": {
    sky(42,13,true);
    sun(111,13,5,"light");
    moss(41);fence(0,44,200);pagoda(148,46,1.06);
    pine(194,46,35,-1,"jade",8);
    hall(64,42,48);
    for(const x of [110,125,172])spray(x,44,12,5,"jade",x);
    pine(2,47,31,1,"jade",6);
    pool(50,106);
    for(const [x,y,w,h] of [[-3,63,23,10],[18,59,16,8],[34,56,10,5],[198,58,15,4],[185,67,20,10]])rock(x,y,w,h);
    toro(29,51);lotus(51,61);lotus(138,65);lotus(161,60,"pearl");
    for(const [x,y] of [[73,67],[112,64],[152,69],[42,67]])d(x,y,[" .----,----. "," '---.__.--' "],"jade");
    for(const x of [0,7,19,185,193,199])turf(x,71,1.65,"jade");
    break;
  }
  case "okuin": {
    sky(35,5,true);moss(35);fence(0,37,200);
    // Rows run on the diagonal to a wall with a tool shed and bucket.
    for(let j=0;j<3;j++){
      const y=48+j*10,x=12-j*10;
      l(x,y+2,x+88,y-5,"bark");l(x,y+3,x+88,y-4,"wood");
      for(let i=0;i<7;i++){
        const a=x+i*13+r(2*g(i,j)),b=y-r(i*1.05);
        if((i+j*4)%7===2){turf(a+6,b,.6);continue;}
        if(g(i,j)<.4){d(a,b-4,["     |   "," \\  (o) /","  \\ /| / ","    V|/  "],["jade","leaf","jade","pine"]);continue;}
        d(a,b-5,[" _   v   _ ","( \\ / \\ / )"," \\ V . V / ","  \\ \\|/ /  ","   \\_|_/   "],[t("leaf",.77),"jade","jade","leaf","pine"]);
      }
    }
    for(const x of [22,71])post(x,19,4,20,"wood");
    shoji(26,22,45,14,"wood",false,.41);roof(49,9,43,11,23);
    d(38,26,[" __     __ ","/  \\   | | ","|  |   | | ","|  |   | | ","|  |   | | ","|  |   | | "," | |  _|_|_"," | |  \\   /"," |_|   \\_/ "],"steel");
    const cx=139;
    for(const a of [119,155])post(a,27,4,25,"wood");
    roof(cx,16,36,11,16,"wood","jade");
    beam(114,31,50,"oak");
    s(131,30,"   (O)   ","light");
    l(135,31,135,46,"oak");
    d(129,43,["  .----.  "," /      \\ ","=========","\\|: : :|/"," \\_____/" ],"wood");
    for(let j=0;j<10;j++){
      const off=j%6<3?0:5;
      for(let i=-26;i<=26;i++){
        const top=j===0,side=abs(i)===26,ch=top?"=":side?"|":j%3===0?"-":(i+off)%11===0?"|":i<0?":":".";
        p(cx+i,48+j,ch,t("steel",top?1.34:side?.95:.86-i*.008));
      }
    }
    pine(192,59,54,-1,"jade",26);turf(176,59);
    jar(99,59,8,"steel");turf(87,62,.83);
    s(130,46,"~~~~~","steel",3);mist(111,32,7,"slate");
    for(const [x,y] of [[140,64],[111,67],[155,59],[94,71]])rock(x,y,10,3);
    break;
  }
  case "bochi": {
    sky(40,7);sun(66,11,5,"ice");moss(40,8);road(87,39,137,33,-11);
    for(let i=0;i<8;i++){
      const x=108+i*11,y=40+(i%3)*2;
      l(x,y,x-r(g(i,1)*4),y-18,"bark");
      for(let j=0;j<3;j++)s(x-4,y-14+j*2,"=====","wood");
    }
    for(const [x,y,h,w,a] of [[22,40,15,6],[45,42,19,7,1],[69,41,13,5],[118,42,13,6],[155,46,18,8,1],[181,48,13,7],
       [17,51,18,7,1],[51,53,21,9,1],[126,50,17,7],[164,54,15,7],[37,67,24,11],[183,71,24,12,1]])slab(x,y,h,w,a);
    pine(-3,69,68,1,"pine",11);
    for(const [x,y] of [[55,56],[83,41],[128,53],[154,61],[36,69],[172,54]])turf(x,y,.82,"jade");
    toro(71,59);
    for(const [x,y] of [[52,20],[133,24],[142,37]]){
      d(x,y,["   . ","  /  "," ( ) ","  '  "],"mint");
      p(x+2,y+2,"*","cyan",2);mist(x+1,y-1,5,"jade");
    }
    mist(86,53,5,"slate");mist(157,63,5,"slate");
    break;
  }
  case "jizou": {
    sky(42,6,true);moss(41,7);
    road(110,39,64,41,6);hall(110,36,34,"wood");
    pine(0,55,53,1,"pine",18);pine(197,52,48,-1,"jade",19);
    for(const [x,y,h] of [[80,43,11],[60,48,14],[35,55,18],[133,43,11],[154,49,14],[125,59,19],[170,69,26]])jizo(x,y,h);
    for(const [x,y] of [[18,67],[115,62],[191,68],[185,65],[51,56],[76,49]])turf(x,y,1.2);
    toro(13,61);rock(3,70,18,8);
    mist(104,39,7,"steel");
    break;
  }
  case "reitoudai": {
    sky(42,10);moss(41);
    for(let j=0;j<11;j++){
      const y=44+r(j+j*j*.15),a=34+4*j;
      const cx=113-r(j*.6);
      s(cx-a,y,"=".repeat(2*a+1),t("steel",.79+j*.02));
      if(j>3)s(cx-a,y+1,"-".repeat(2*a+1),"slate");
      if(j%2===0){
        const b=cx+r(sin(j*3)*12);
        s(b,y,"     --     ","slate");
      }
      for(const q of [-1,1])rock(cx+q*(a+3),y+1,6,3,"steel");
    }
    F(57,22,111,21,":","night");
    for(const x of [59,77,144,162]){post(x,18,7,26,"steel");foot(x+3,45,8);}
    for(const x of [87,114]){
      k.box(x,23,26,19,"oak",":");
      k.box(x+2,24,22,17,"slate",".");
      for(let i=0;i<3;i++)s(x+4,27+i*6,"o...o...o...o...o","oak");
      const a=x===87?104:122;
      d(a-2,31,[" .^. ","( O )"," \\_/ "],"light");
    }
    roof(113,8,71,12,39,"oak","jade",4);roof(113,5,34,6,15,"oak","steel",2);
    k.box(101,15,24,7,"oak");d(106,16,["      /\\      ","   --(  )--   ","     (  )     ","   --(  )--   ","      \\/      "],"mint");
    for(const [x,y] of [[33,47],[188,53]]){slab(x,y,29,11);s(x-5,y-21," _  /\\  _ ","violet");d(x-3,y-19,["  _+_  ","  \\|/  ","  /|\\  ","   +   "],"mint");}
    for(const [x,y] of [[68,45],[159,45],[41,58],[179,58]]){
      post(x-1,y-7,3,8,"steel");s(x-4,y-8,"\\=======/","oak");
      d(x-3,y-13,["    '  ","   /   ","  (./  "," (  )  ","  --   "],"mint");
      s(x-2,y-10,"*##","cyan",1);mist(x,y-13,6,"jade");
    }
    for(const [x,y,w,h]of [[3,52,14,39],[12,66,17,26],[183,65,15,13],[194,71,19,23]])rock(x,y,w,h,"slate");
    break;
  }
  case "reitohiroba": {
    sky(34,34);sun(51,11,5,"ice",0);
    for(let j=35;j<72;j++){
      const v=j-26,z=(v/12),cross=Math.floor(120/v)!==Math.floor(120/(v+1));
      for(let x=0;x<200;x++){
        const a=(x-122)/z,b=abs(a-r(a/18)*18),side=abs(a)<10;
        const ch=cross?"_":b<.53/z?x>122?"\\":"/":side?".":" ";
        p(x,j,ch,t(side?"jade":"slate",cross?.9:.75));
      }
    }
    hall(131,35,39,"jade");fence(0,36,90,"slate");fence(170,36,30,"slate");
    for(const [x,y,h] of [[64,40,18],[184,48,23],[31,53,34]]){
      slab(x,y,h,6);
      roof(x,y-h-1,13,4,4,"oak","jade",2);
      d(x-3,y-h+5,[" .---. "," | o | "," |___| "],"oak");s(x-1,y-h+6,"###","mint",1);
    }
    pine(1,64,42,1,"pine",5);
    rock(12,70,20,8);
    for(const [x,y]of [[90,40],[161,40],[71,59],[177,60]]){
      const v=y>48?9:5;
      k.ledge(x-v-2,y,2*v+5,2,3,-2,"steel");
      jar(x,y,v,"jade","oak");mist(x,y-r(v*1.16)-3,7,"mint");
    }
    break;
  }
  case "kaisui": {
    sky(32,20,true);
    fence(0,32,200,"slate");F(0,21,200,12,":","night");
    for(let x=0;x<200;x+=26)post(x,20,3,13,"wood");
    for(let j=0;j<3;j++)s(0,18+j,(j===0?"_":j===1?"o":"=").repeat(200),j===0?"steel":j===1?"slate":"wood");
    // Each rake furrow is picked out with the tip of the same short stroke.
    // Let the far bank lose contrast while the rings in front stay legible.
    for(let x=0;x<200;x++)for(let y=33;y<72;y++){
      const b=abs(Math.hypot((x-67)*.61,(y-50)*1.77)-21);
      const a=abs(Math.hypot((x-147)*.62,(y-43)*1.8)-15);
      const q=Math.min(a,b);
      const arc=q<9?abs(q%3.73-1.865)<.59:(y+1)%4===0;
      const ch=arc?(x%13<8||q<9?"-":"."):" ";
      p(x,y,ch,t("steel",q<9?(1.04-.035*q):.52));
    }
    // An uneven crown and three principal faces in the sun. Facet breaks
    // are individually picked so the stones never form repeated pyramids.
    function slab(x,y,path){
      for(let q=1;q<path.length;q++){
        const [j,a,b,c]=path[q-1],[k,e,h,z]=path[q];
        for(let v=j;v<=k;v++){
          const u=(v-j)/(k-j),lo=r(a+(e-a)*u),hi=r(c+(z-c)*u),ridge=r(b+(h-b)*u);
          for(let o=lo;o<=hi;o++){
            const top=v===0,side=o===lo||o===hi;
            const ff=(o-lo)/(ridge-lo+1);
            const edge=o===lo?(a===e?"|":e<a?"/":"\\"):(z===c?"|":z>c?"\\":"/");
            const glyph=top?"_":side?edge:v===1?"'":v===path.at(-1)[0]?"-":
              o===ridge?(h===b?"|":h<b?"/":"\\"):o<ridge?ff<.2?"'":ff<.8?":":".":o>=hi-2?".":" ";
            const bright=top?1.36:side?1.07:v<=2?1-.16*v:o===ridge?.97:o<ridge?.83-v*.009:.52;
            p(x+o,y+v,glyph,t("steel",bright));
          }
        }
      }
    }
    slab(141,33,[[0,-3,1,2],[2,-8,-1,6],[6,-10,-3,10],[12,-12,-8,11]]);
    slab(153,29,[[0,-2,2,3],[4,-5,-1,4],[7,-4,-1,6],[12,-7,-3,10],[17,-9,-6,8]]);
    rock(132,46,7,4,"steel",-.35);
    slab(57,31,[[0,-7,0,2],[2,-10,-2,6],[7,-10,0,9],[13,-16,-5,14],[16,-15,-7,14],[21,-13,-9,19]]);
    slab(79,43,[[0,-4,1,5],[2,-10,-1,9],[6,-15,-9,13],[10,-11,-8,13]]);
    rock(51,54,9,6,"steel",.2);
    for(const [x,y,w] of [[47,49,7],[59,51,12],[78,51,8],[127,44,9],[151,46,9]]){
      for(let i=-w;i<=w;i++){
        const b=r((1-(i/w)**2)*(.6+f(i/5,2,x)*2.2));
        for(let j=0;j<b;j++)p(x+i,y-j,j===b-1?"'":":",t(j===b-1?"leaf":"jade",.79));
      }
    }
    // The teeth are the same width as the furrows in the middle ground.
    l(99,18,113,35,"oak","\\");l(100,18,114,35,"wood","\\");
    s(104,35,"[==================]","wood");
    s(104,36," |  |  |  |  |  |  |","oak");
    s(104,37," '  '  '  '  '  '  '","wood");
    pine(9,43,44,1,"jade",4);pine(191,33,26,-1,"pine",6);
    for(const [x,y]of [[44,53],[92,52],[162,45],[154,40]])turf(x,y,.8,"jade");
    for(const [x,y,w,h]of [[3,64,18,6],[28,68,19,9],[61,70,18,5],[96,71,18,4],[179,68,19,7],[198,64,13,9]])rock(x,y,w,h);
    toro(168,62);mist(10,19,5,"jade");
    break;
  }
  default:throw Error(id);
  }
}


