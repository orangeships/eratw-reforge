import {studio} from "../studio.mjs";
import {fittings} from "../domestic.mjs";
const {round:R,abs,sin,cos,sqrt,max,min,PI}=Math;

export function dreamHouse(n,k){
  const {put:P,text:S,line:L,fill:F,stroke:U,stamp:D,tone:T,blend:M,stars,mist}=k;
  const v=studio(k,n===1050?81:n===1051?129:96,"steel","slate");
  const {strip,centre,post,beam,shell,view,desk,vessel,cushion,books,caseBox}=v;
  const f=fittings(k,v);
  function sky(x,y,w,h){
    stars(x+1,y+1,w-2,h*.63,R(w*h*.019));
    // Two cloud banks. The scallops are determined by joined arcs,
    // much quieter than filling the aperture with point noise.
    for(const band of [0,1]){
      let last=0;
      const m=R(h*(band===0?.65:.89)),rx=R(w*.14);
      const lumps=[[-.05,.9],[.16,.48],[.39,1],[.55,.52],[.72,.76],[.89,1.2],[1,.8]];
      for(let i=0;i<w;i++){
        let height=0;
        for(const [a,t] of lumps){
          const q=(i-(a+band*.12)*w)/(rx*(t+.41));
          if(abs(q)<1)height=max(height,R(min(6,rx*.45)*sqrt(1-q*q)*t));
        }
        const row=m-height;
        for(let j=row;j<h;j++){
          const ch=j===row?row===last?"_":row<last?"/":"\\":j===row+1?".":j-m===2?"-":" ";
          P(x+i,y+j,ch,T(band===0?"violet":"steel",j===row?.98:j===row+1?.68:.45));
        }
        last=row;
      }
    }
  }
  function softRoom(l,r,foot,top,type){
    shell({l,r,foot,top,panel:0,eye:24,type});
    for(let x=l+4;x<r-3;x++){
      const u=(x-l)%15;
      for(let j=foot-14;j<foot-2;j++)if(u===0||u===1||u===10)
        P(x,j,u===0?"|":":",T("slate",u===1?.63:.75));
    }
    strip(l,foot-15,r-l,"slate","=");strip(l,foot-14,r-l,T("steel",.62));
    for(let a=l+8;a<r;a+=17){
      const off=R(2*cos(a*.47));
      S(a-1,top+5+off," . ",T("violet",.7));
      S(a-2,top+6+off,"'-.-'",T("violet",.73));
      P(a,top+7+off,"'",T("steel",.75));
    }
  }
  function drop(x,y,r,kind="star",from=0){
    const c=kind==="star"?"oak":"steel";
    L(x,from,x,y-r-1,T(c,.82));
    S(x-1,y-r-1,"(o)",c);
    if(kind==="star"){
      D(x-6,y-3,["      ^      ","     /:\\    "," ___/   \\___ "," \\    +    / ","  '..   ..'  ","   /.' '.\\   ","  '       '  "],["oak","light","oak","light","oak","oak","wood"]);
      S(x-1,y,"***","light",1);
    }else{
      for(let j=-r;j<=r;j++){
        const a=max(1,R(1.5*sqrt((r+.19)**2-j*j)));
        for(let i=-a;i<=a;i++){
          const edge=abs(i)===a||abs(j)===r;
          const glint=i<0&&j<0&&abs(i/a+.6)<.16;
          const ch=abs(j)===r?"-":edge?abs(j)<r*.4?i<0?"(":")":i*j>0?"/":"\\":glint?"*":abs(i)<a*.38&&abs(j)<r*.6?"+":i>0?".":" ";
          P(x+i,y+j,ch,edge?c:glint?"ice":M("plum","rose",.49+.38*cos(i*.36+j*.61)),ch==="+"?1:0);
        }
      }
    }
  }
  function crescent(x,y,r){
    for(let i=-r;i<=r;i++){
      const a=R(1.64*sqrt(r*r-i*i)),cut=R(1.64*(.6*r-sqrt(max(0,r*r-(i+.24*r)**2))));
      for(let j=-a;j<=a;j++)if(j<cut)P(x+j,y+i,j===-a?(i<0?"/":"("):i===r?"-":"#",i<0?"light":"oak",1);
    }
  }
  function clock(x,y){
    F(x,y,25,36);
    for(const a of [x,x+21])post(a,y+5,31,"wood",4);
    beam(x-1,y+33,27,"wood");beam(x-1,y+15,27,"wood");
    D(x,y,[
      "       ___o_o_o___        ",
      "     .'    _     '.      ",
      "    /   .-' '-.    \\     ",
      " .-' .-'       '-.  '-.  ",
      "(___/   .-----..  \\____) "
    ],["oak","wood","oak","wood","oak"]);
    for(let i=-6;i<=6;i++){
      const a=R(9*sqrt(1-(i/6.35)**2));
      centre(x+12,y+9+i,i===-6?"_______":i===6?"-------":"("+" ".repeat(2*a-1)+")","oak");
    }
    for(let i=0;i<12;i++)P(x+12+R(7*sin(i*PI/6)),y+9-R(4.5*cos(i*PI/6)),i%3===0?"*":".","ice");
    U([[x+8,y+7],[x+12,y+9],[x+15,y+6]],"light");
    P(x+12,y+9,"o","oak");L(x+12,y+18,x+12,y+26,"wood");
    D(x+8,y+26,[" .----. ","/ .  : \\","|  @@  |","\\    : /"," '----' "],["oak","light","wood","oak","oak"]);
    centre(x+12,y+35,"[=======================]","oak");
  }
  function sofa(x,y,w){
    const b=y-19;
    for(let i=0;i<w;i++){
      const u=i/w,z=R(3.8*sin(u*PI)+.96*cos(u*6*PI)),t=R(3*cos(u*PI));
      for(let j=0;j<15+z;j++){
        const ch=j===0?"_":j===1?"-":i===0||i===w-1?"|":
          (i+3)%10===0&&j===5?"o":j>11?".":cos(i*.32+t*.09)>.91?":":j%2?".":" ";
        P(x+i,b+j-z,ch,j===0?"rose":T("plum",j===1?1.46:ch==="o"?1.55:.84+.21*sin(i*.37)));
      }
    }
    for(const a of [x,x+w-6])post(a,y-6,7,"wood",5);
    cushion(x-3,y-5,w+6,"violet",8);
    for(const s of [0,1]){
      const a=s?x+w-9:x-4;
      D(a,y-17,[
        "  .------.   "," /   __   \\  ","(   /  \\   ) "," \\  \\__/  /  ",
        "  '.___..'   ","  |   ::|    ","  |  . :|    ","  |  . :|    ",
        "  |    :|    ","  |  . :|    ","  |_____|    ","  '====='    "
      ],["rose","rose","plum","rose","rose","violet","violet","plum","plum","plum","rose","wood"]);
    }
    f.pillow(x+12,y-12,22,"rose");
    f.pillow(x+w-31,y-12,21,"steel");
  }
  function sitting(){
    softRoom(18,180,45,7,"boards");
    view(49,10,84,24,"arch",sky,{c:"violet"});
    crescent(101,17,4);
    clock(145,9);
    drop(39,16,3,"star",6);drop(27,23,4,"ball",6);
    sofa(48,52,78);
    v.rug(64,70,113,15,"plum","diamond");
    desk(86,57,65,8,"wood",7);v.tea(111,54,"mint");
    v.planter(22,60,"violet","mint");
  }
  function bedroom(){
    softRoom(10,171,46,6,"boards");
    view(114,11,46,24,"round",sky,{c:"steel"});
    v.rug(13,69,102,17,"violet","diamond");
    // The bed canopy is drawn before its two tied-back drapes.
    F(19,8,83,40);
    for(const a of [23,98])post(a,12,47,"wood",4);
    f.bed(28,61,71,"plum","star","wood",1);
    drop(63,24,6,"ball",11);
    drop(44,25,3,"star",11);drop(82,25,3,"star",11);
    f.drape(23,11,23,47,"violet",1);f.drape(101,11,23,47,"violet",-1);
    for(let i=-44;i<=44;i++){
      const r=R(6*sqrt(1-(i/44)**2));
      for(let j=0;j<r+4;j++){
        const ch=j===0?"_":j===r+3?"=":i%9===0?"|":j===r+1?"-":i%2===0?".":" ";
        P(62+i,12-r+j,ch,T(j===r+3?"oak":"violet",j===0?1.35:.61+.43*cos(i*.46)));
      }
      if(i%11===0)S(61+i,16,"\\o/","oak");
    }
    v.chest(124,55,46,14,"wood");
    books(132,40,17,2,"violet");
    vessel(158,40,[3,3,3,5,6,6,6,5,4],"ice",5);
    for(let i=0;i<2;i++)D(108+11*i,60,[" .----. ","(    : )","|.    :|","|   --.|"," '----' "],["rose","plum","plum","rose","plum"]);
  }
  function storage(){
    softRoom(25,183,46,6,"boards");
    const r=v.rack(74,8,91,[13,12],"steel");
    v.jar(90,r[0],6,"jade","oak",true);
    vessel(110,r[0],[3,3,3,3,4,5,7,8,7,6,4],"steel",7);
    S(107,r[0]-5," . * .","mint",2);
    vessel(129,r[0],[4,4,5,7,7,7,6,6],"violet",2);
    S(126,r[0]-5," . + .","rose",2);
    v.jar(149,r[0],8,"steel","oak");
    S(147,r[0]-5,". * .","mint",2);
    v.books(86,r[1],25,3,"violet");
    for(let i=0;i<2;i++)v.caseBox(116+i*20,r[1],17,10,i?"wood":"slate");
    v.ladder(34,61,32,50);
    drop(39,17,6,"ball",3);
    // Folded counterpanes and an open linen trunk.
    F(87,35,42,24);
    for(const a of [88,127])L(a,35,a,49,"slate");
    D(87,34,[" .--------------------------------------. "," |  .--------------------------------.  | "," |  |                                |  | "],"steel");
    for(const i of [0,1,2]){
      const y=39+i*4;
      f.pillow(89+i%2,y+3,38,i===2?"rose":i?"violet":"steel");
    }
    L(104,38,104,48,"oak");L(110,38,110,48,"oak");S(102,43,"(>-=8=-<)","light");
    v.chest(83,63,51,12,"wood");
    v.chest(141,56,39,14,"steel");
    centre(154,31,".-----.", "oak");vessel(154,41,[3,3,6,8,8,8,8,6,5],"violet",4);
    S(152,37," * .","ice",2);
  }
  // UTILITY_ROOMS
  function mirror(x,y,a,b){
    for(let j=-b;j<=b;j++){
      const r=R(a*sqrt(1-(j/(b+.3))**2));
      for(let i=-r;i<=r;i++){
        const lip=abs(j)===b?r:R(a*sqrt(1-((abs(j)+1)/(b+.3))**2));
        const edge=abs(i)>=min(lip,r-1)||abs(j)===b;
        const streak=i+j*1.36,shine=abs(streak+11)<1.3||abs(streak+6)<.76||abs(streak-13)<2;
        const ch=edge?abs(j)===b||abs(i)<r-1?"-":abs(j)<b*.54?i<0?"(":")":i*j>0?"/":"\\":
            shine?"/":j>b*.54&&i%3?".":" ";
        P(x+i,y+j,ch,edge?i<0?"oak":"wood":shine?T("steel",.77+.16*sin(j*.39)):"slate");
      }
    }
    centre(x,y-b-2," .-<>-. ","oak");
  }
  function vanity(){
    softRoom(16,181,45,6,"tiles");
    view(125,13,38,21,"arch",sky,{bars:12});
    mirror(69,21,25,13);
    drop(108,18,4,"ball",5);
    // Porcelain sink with a curved bronze mixer and a free-standing towel rail.
    for(const x of [41,92]){
      post(x,42,15,"wood",6);
      for(let i=0;i<4;i++)strip(x-1,48+i,8,i%2===0?"steel":"wood","=");
    }
    v.board(31,43,77,6,"steel");
    beam(31,43,77,"wood");f.bowl(68,43,34,"ice");
    U([[62,37],[62,33],[65,31],[70,31],[72,33],[72,35]],"oak");
    S(57,36,"o---o","wood");S(77,36,"o---o","wood");
    vessel(45,42,[2,2,4,4,4,4,3],"plum",4);
    vessel(94,41,[1,1,2,3,3,3,3,3,3],"mint",3);
    for(const a of [127,158])post(a,37,24,"wood",4);
    beam(124,36,41,"wood");f.towel(134,36,19,18,"rose");
    v.rug(40,67,67,9,"violet","diamond");
  }
  function shellBath(){
    softRoom(13,179,42,5,"tiles");
    for(const x of [33,80,127])view(x,9,38,25,"arch",sky,{c:"violet"});
    // Fan-shaped tiles trace a single scallop behind the tub.
    const x=98,y=43;
    for(let i=-32;i<=32;i++){
      const a=i/32,h=R(17*sqrt(1-a*a)*(1+.07*cos(6*PI*a)));
      for(let j=0;j<h;j++){
        const z=9*Math.atan2(i,j*1.88),rib=cos(z)> .87;
        P(x+i,y-j,j===h-1?"_":rib?i>0?"/":"\\":".",j===h-1?"rose":rib?"violet":T("violet",.52));
      }
    }
    // A slipper bath. A raised rolled lip at one end and porcelain feet
    // give the profile a direction distinct from a round Japanese soaking tub.
    for(const a of [66,129])D(a,56,[" .---. ","  \\  \\ ","   |  |","  / . |"," (___/ "],["wood","oak","oak","wood","oak"]);
    for(let i=0;i<108;i++){
      const z=(i+.5)/108,top=46-R(8*(1-z)**8+3*z**7);
      const bottom=top+R(sqrt(1-(2*z-1)**2)*(59-top));
      for(let j=top;j<=bottom;j++){
        const rim=j-top<2||j===bottom,glint=cos(z*22+j*.08);
        const ch=j===top?"_":j===top+1?"=":j===bottom?"-":z<.035?"\\":z>.965?"/":glint>.75?":":glint<-.5?".":" ";
        P(44+i,j,ch,rim?M("steel","ice",.72):T("steel",.84+.25*glint-.21*z));
      }
    }
    U([[47,40],[67,42],[116,42],[137,41],[150,43]],"ice");
    for(let j=0;j<3;j++)for(let i=0;i<57;i++)P(66+i,43+j,i%9===j?"~":"-",T("cyan",.66),i%9===j?3:0);
    for(const a of [76,109])mist(a,43,11,"steel");
    U([[141,43],[141,35],[138,32],[134,32],[131,35]],"oak");
    centre(131,35,"[===]","wood");S(137,39,"--o-o--","oak");
    for(let j=36;j<43;j++)S(130,j,"||","ice",5);
    for(const i of [0,1,2,3]){
      const x=49+i*8,y=40-R(sin(i*2)*5)-i*3;
      if(i%2===0)D(x,y,[" .--.","( .  )"," '--'"],["steel","ice","violet"]);
      else S(x,y,"o","ice",2);
    }
    desk(160,52,33,7,"wood",6);vessel(178,49,[2,2,4,6,6,5],"rose",3);
    f.towel(109,44,18,14,"pearl");
    drop(21,15,4,"star",4);
    f.pail(24,57,"wood");
  }
  function powder(){
    softRoom(39,160,48,9,"tiles");
    view(55,14,32,15,"arch",sky,{bars:9,c:"steel"});
    drop(97,16,3,"star",7);
    // Raised cistern and the long pull, down-pipe behind the bowl.
    F(112,14,31,13);beam(111,13,33,"wood");
    for(const x of [113,140])post(x,15,10,"steel",2);
    strip(113,24,29,"steel","=");strip(114,25,27,"slate","-");
    centre(127,20,".---<>---.","oak");S(125,26,"[===]","steel");
    for(let j=27;j<40;j++)S(125,j,"| : |","steel");
    L(146,16,146,33,"oak");S(145,16,"o--","wood");S(145,34,"(o)","light",1);
    D(103,36,[
      "  .------------------------.   ",
      " (  .--------------------.  )  ",
      "  \\  '------------------'  /   ",
      "   '----------------------'    ",
      "      |    .      .  : |       ",
      "    __|________________|__     "
    ],["steel","ice","steel","ice","slate","ice"]);
    for(let j=0;j<13;j++){
      const r=[17,17,16,15,13,11,9,9,8,9,10,11,12][j],x=120+R(j*.47);
      for(let i=-r;i<=r;i++)P(x+i,42+j,j===0||j===12?"=":j===1||j===11?"-":abs(i)===r?"|":i<-r*.5?":":i>r*.4?".":" ",
        T("steel",j===0||abs(i)===r?1.33:.92-.21*i/r));
    }
    v.rug(86,66,60,8,"violet");
    desk(42,52,39,8,"wood",5);vessel(58,49,[4,4,5,6,6,5,4,3],"violet",4);
    for(const [a,b] of [[50,35],[58,32],[64,36]]){L(58,41,a,b,"jade");S(a-2,b,"(*o*)","rose");S(a-1,b-1,"o*o","pearl");}
    L(84,36,96,36,"oak");D(86,37,[".--------.","| :    o |","| .      |","'-----.__|","  |  . |  ","  '----'  "],"ice");
  }
  [sitting,bedroom,storage,vanity,shellBath,powder][n-1050]();
}
