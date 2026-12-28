import { mountainView } from "./mountain-view.mjs";
import { lilies } from "./lilies.mjs";

// Positions around the thresholds, tatami and galleries. Eye height changes
// from a seated guest to the landing above the entrance.
const views = {
  704:[-4.8,3.2,0,.42,26],706:[3.7,2.2,0,-.32,35],
  716:[5.1,3.6,1,-.49,22],717:[-4.8,2.7,0,.41,28],718:[1.7,1.92,.5,-.13,36],719:[4.3,2.5,.5,-.32,29],
  720:[-3.6,3.1,1,.32,26],721:[4.4,3.3,-1,-.43,25],722:[-1.7,2,0,.14,37],
  723:[4.7,2.5,0,-.46,33],724:[-5.1,3.7,0,.44,21],725:[3.8,2,1,-.31,39],
  726:[-3.7,2.4,-1,.34,32],727:[3.2,3.2,0,-.3,26],728:[-2.4,1.8,.5,.16,36],
  729:[4.9,3.7,-1,-.38,21],733:[-4.5,2.2,1,.35,34],734:[4.4,2.9,0,-.46,26],
  737:[-4.2,3.4,.5,.37,22],740:[4.1,2.5,0,-.34,32],742:[-3.4,2.9,0,.32,26],
  744:[4.9,2.1,.5,-.4,32],746:[-4.7,3.8,-1,.42,23],748:[3.3,2.1,1,-.23,35],
  750:[-2.8,3.3,1,.2,23],753:[-4.8,2.6,0,.43,31],754:[3.5,3.1,.5,-.35,27],
  760:[-1.5,2.2,0,.09,33],761:[-4.6,3.1,1,.41,26],762:[4.8,1.8,0,-.45,38],
};
export const houses=[709,...Object.keys(views).map(Number)];
const {abs, sin, cos, round, floor, hypot}=Math;
export function drawHouse(id,k) {
  if(id===709)return lilies(k);
  const {solid:B,stamp:S,project,cell,floorSeam,rest,crock,cover,tea}=mountainView(k,views[id]);
  const {tone:T,blend,field,grain}=k;
  const is=(...a)=>a.includes(id);
  const cellar=id>750||id===733, loft=id>=720&&id<=729, farm=id>=716&&id<=719;
  const wet=is(721,761), stone=cellar||wet||is(704,716,729);
  const trim=wet?"steel":cellar?"slate":loft?"jade":farm?"wood":is(704,750)?"steel":"bark";
  const silk=is(706,744,727)?"rose":cellar?"violet":farm?"oak":loft?"mint":is(742,748)?"leaf":"cyan";
  const h=loft||is(746,760)?6.6:5.3, span=14, end=12;
  const centre=is(706,719,723,725,727,728,742,744);
  const axis=centre?(views[id][0]<0?2.2:-2.2):0;
  const gap=(x,size)=>abs(x-size*round(x/size));

  B(-7,-.25,-1,span,.25,end+1,(a,b,r,f,i,j,d)=>{
    const u=a-7,v=r-1, stride=stone?2:2.7;
    const cross=gap(v,stone?2:4.8)<d*d*.002;
    const glint=Math.exp(-(((u-axis+.28*v)*.23)**2));
    if(cross||gap(u,stride)<d*.005)
      return [cross?"-":floorSeam(u),T(stone?"steel":trim,.62+.44*glint)];
    return [" ","night"];
  });
  B(-7,h,-1,14,.3,end+1,(x,y,z)=>gap(x,1.75)<.048?["|",trim]:[" ","night"]);
  // Landscape beyond the opening is sampled in world coordinates. Only
  // visible spans between the muntins receive an outdoor weather mask.
  function panel(side) {
    return (a,b,r,f,i,j,d)=>{
      const u=side?r-6:a-7, x=u-axis, v=b-h*.53;
      const ring=hypot(x,v), roundWindow=!side&&centre;
      const hole=roundWindow?ring<2.15:abs(u)<(side?3.4:4.8)&&b>1.2&&b<h-1;
      if(!cellar && hole && (!side||is(718,721,722,725,726,728,742,748))) {
        const arbor=roundWindow?ring>1.97:gap(u,1.2)<.063 || abs(v)<.093 || b<1.38 || b>h-1.16;
        if(arbor) return [roundWindow?(abs(v)<.85?"|":abs(x)<.85?"-":v*x>0?"\\":"/"):abs(v)<.093?"=":"|",T("oak",1.09)];
        const trees=.7+field(u*.6,2,id)+field(u*2,1,id)*.74;
        if(b<trees) return [trees-b<.18?"/":" ","jade",0,true];
        const ridge=2.45+.53*sin(u*1.3)+field(u,8,id)*.48-b;
        if(ridge>0) return [ridge<.19?"-":ridge<.42?".":" ","steel",0,true];
        if(!side && id%3!==0 && (x-.3)**2+(v-.85)**2<.24) return ["#","light",0,true];
        return [grain(i,j,id)<.008?".":" ","steel",0,true];
      }
      if(!side && cellar && abs(u)<2.36 && b>1.65 && b<4.6) {
        const rim=abs(u)>2.18||b<1.8||b>4.4;
        if(rim) return ["=","oak"];
        if(hypot(u-(id%2?.85:-.85),b-3.6)<.44) return ["o","light"];
        return abs(b-2.6-.49*cos(u*2+id))<.13?["-",silk]:[" ","night"];
      }
      if(gap(u,3.5)<.12 || b<.23||b>h-.3||abs(b-1)<.09)
        return [gap(u,3.5)<.12?"|":"-",T(trim,.83+.15*cos(b))];
      if(b>1.12&&b<h-1.22&&side&&abs(u)<3.36) {
        const frame=gap(u,1.62)<.04||gap(b,1.26)<.045;
        return [frame?gap(u,1.62)<.04?"|":"-":" ",T(trim,.65)];
      }
      return [" ","night"];
    };
  }
  B(-7,0,end,14,h,.14,panel(false));
  for(const d of [-1,1]) B(d===1?7:-7.25,0,0,.25,h,end,panel(true));
  for(const z of [3.8,7.8,11.65]) {
    B(-7,h-.36,z,14,.37,.4,trim);
    for(const x of [-6.98,6.55]) {
      B(x,0,z,.43,h,.38,trim);
      for(const y of [.05,h-.72]) B(x-.12,y,z-.09,.68,.3,.56,"oak");
    }
  }
  B(-7,h-.97,11.65,14,.32,.31,trim);
  B(-7,.97,11.71,14,.16,.27,"wood");

  function lamp(x,z,b=3.6,col="light") {
    const [a,u,d]=project(x,b,z);
    const w=round(39/d), r=round(38/d);
    for(let j=0;j<=u;j++) cell(a,j,d,"|","oak");
    for(let j=0;j<=2*r;j++) {
      const m=round(w*sqrtArc(j/r-1));
      for(let i=-m;i<=m;i++) {
        const frame=abs(i)===m||j===0||j===2*r;
        const wick=abs(i)<2&&abs(j-r)<2;
        cell(a+i,u+j,d,frame?(abs(i)===m?"|":"="):wick?"#":j%4===0?"-":abs(i)<m*.6?"+":":",frame?"wood":T(col,wick?1:.94-.39*abs(i)/m),wick?1:0);
      }
    }
    S(x,b-(2*r+1)*d/75,z,["|","v"],"oak");
  }
  function sqrtArc(t) {return Math.sqrt(1-.53*t*t);}
  function bench(x,z,w,l,b=1,col="wood") {
    for(const a of [x+.08,x+w-.3]) for(const c of [z+.08,z+l-.3]) B(a,0,c,.21,b,.21,col);
    B(x,b-.26,z,w,.24,l,col);
    B(x-.07,b-.06,z-.08,w+.14,.11,l+.16,col);
  }
  function serving(x,y,z) { tea(x,y,z,silk); }
  function blossom(x,y,z) {
    rest(x,y,z,["*       *"," '*    / *","   \\  /* ","    \\/   ","","","","",""],silk);
    rest(x,y,z,["  ===  ","  |.|  "," /  :\\ ","(* * :)"," \\___/ "],"ice");
  }
  function cushion(x,z,c=silk) {
    cover(x-.88,.04,z,1.76,.22,1.4,c);
  }
  function sitting(x,z,dir=1) {
    bench(x-2.3,z,4.6,2.6,.86);
    serving(x,.92,z+.86);
    cushion(x-1,z-1.7); cushion(x+1.15,z+2.88);
    cushion(x+dir*3.41,z+.5);
  }
  function chest(x,z,w=3,col=trim) {
    B(x,0,z,w,1.9,1.24,col);
    B(x-.05,1.9,z-.06,w+.1,.08,1.36,"oak");
    for(let j=0;j<3;j++) {
      B(x+.09,.13+j*.58,z-.06,w-.18,.49,.07,"bark");
      rest(x+w*.5,.34+j*.58,z-.13,["o===o"],"oak");
    }
  }
  function shelf(x,z,w,kind="book",count=3) {
    const height=1.18*count+.36;
    for(const a of [x,x+w-.13]) B(a,0,z,.13,height,.84,"wood");
    for(let j=0;j<=count;j++) {
      const y=.15+j*1.18;
      B(x,y,z,w,.15,.84,"wood");
      if(j===count) continue;
      if(kind==="book") {
        for(let i=.2;i<w-.3;i+=.31) {
          const u=grain(round(i*10),j,id);
          if(u<.14) continue;
          B(x+i,y+.15,z+.08,.28,.55+.4*u,.65,[silk,"wood","steel","plum"][floor(u*4)]);
        }
      } else for(let i=.57;i<w-.25;i+=1.09)
        if(kind==="jar") crock(x+i,y+.15,z+.19,j+round(i*2),j%2?silk:"oak");
        else rest(x+i,y+.15,z+.19,["  \\/  "," (oo) ","\\____/"],j%2?"leaf":"oak");
    }
  }
  function bed(x,z,c=silk) {
    B(x,0,z,3.5,.22,5,"wood");
    B(x+.08,.22,z+.06,3.34,.19,4.85,"ice");
    cover(x,.39,z,3.5,.31,3.72,c);
    B(x,.7,z+3.52,3.5,.06,.27,"pearl");
    cover(x+.76,.41,z+4,1.9,.28,.72,"pearl");
  }
  function hearth(x,z) {
    B(x-1.8,.03,z-1.25,3.6,.27,2.5,"wood");
    B(x-1.58,.3,z-1.04,3.16,.04,2.08,"night");
    B(x-.045,1.8,z,.09,h-1.8,.09,"wood");
    rest(x,.3,z-.29,["   ^  ^  ","  *##**  "," *##*##* ","========="],"oak",1);
    rest(x,.93,z,["    __|__    ","   /  o  \\   ","  /=======\\  "," (| '    :|) ","  \\     :/   ","   '----'    "],"steel");
    for(const sign of [-1,1]) cushion(x+sign*2.94,z-.6);
  }
  function stove(x,z) {
    B(x,0,z,5,1.56,2,"slate");
    B(x-.1,1.56,z-.1,5.2,.12,2.2,"steel");
    for(const a of [x+1.25,x+3.75]) {
      rest(a,.29,z-.06,[" .-------. "," |  ^_^  | "," | ^*#*^ | "," | *###* | "," '-------' "],(i,j)=>j===0||j===4||i===1||i===9?"oak":"light",1);
      rest(a,1.68,z+.8,["      _o_      ","   .-'---'-.   ","  /=========\\  "," (_) '    :(_) ","   \\     ::/   ","    '-----'    "],"ice");
    }
  }
  function bath(x,z,col) {
    B(x,.01,z,7.5,1.15,4.5,col);
    B(x-.12,1.13,z-.12,7.74,.22,4.74,"steel");
    B(x+.21,1.35,z+.21,7.08,.02,4.08,(a,b,r,f,i,j)=>{
      const q=field(a*2,r*2);
      return [q>.66?"~":q>.56&&j%3===1?"-":" ",blend("jade","ice",q),q>.66?3:0];
    });
    for(const a of [x-.07,x+7.32]) B(a,1.33,z-.12,.27,.12,4.74,"wood");
    for(const a of [z-.08,z+4.35]) B(x-.1,1.33,a,7.7,.12,.26,"oak");
    for(let i=1;i<7;i+=2) {
      const [a,b]=project(x+i,1.36,z+2);
      k.mist(a,b,9);
    }
  }
  function stand(x,z,b) {
    B(x-.7,0,z-.45,1.4,.23,.9,"bark");
    B(x-.13,.2,z-.13,.26,b,.26,"wood");
    B(x-1.3,b,z-.19,2.6,.21,.38,"oak");
  }
  function banner(x,z,c) {
    B(x-.9,h-3.47,z,1.8,3.01,.09,c);
    for(const b of [h-3.54,h-.5]) B(x-1.06,b,z-.1,2.12,.14,.24,"oak");
    S(x,h-1.26,z-.04,["  /\\  "," / o\\ ","<  * >"," \\o / ","  \\/  "],"light");
  }

  switch(id) {
    case 704: // The river station displays a cutaway of a paddle wheel.
      shelf(-6.3,10.5,4.7,"jar"); bench(-4.8,5.8,7.7,1.7,1.76,trim);
      rest(-2.35,1.82,6.36,["/=======\\","| + o o |","|-------|","'======='"],"cyan");
      chest(2.5,8.7,3.8); lamp(-2.6,7.1,4.4);
      for(let j=0;j<100;j++) {
        const t=j*Math.PI/50;
        S(4.2+1.58*cos(t),3.7+1.58*sin(t),9.12,["#"],"steel");
        if(j%10===0) for(let r=.06;r<1.5;r+=.08)
          S(4.2+r*cos(t),3.7+r*sin(t),9.12,["+"],"wood");
      }
      break;
    case 706:
      banner(-4.95,10,"wine"); banner(4.96,10,"plum");
      chest(2.4,8.1,3.8); blossom(4.1,2,8.5);
      sitting(-1.8,5.9); lamp(-4.63,7.66,4.6);
      for(const x of [-1.36,-.5,.28]) rest(x,.92,8.32,[" o ","-+-","/ \\","==="],"pearl");
      break;
    case 716:
      stove(-6,8.67); shelf(2.1,10.5,4,"jar");
      bench(-2.94,4.45,5.6,2.1,1.55); serving(.59,1.6,5.42);
      for(let j=0;j<8;j++) {
        const x=-4.9+j*.74;
        S(x,4.8,8,[" | "," | ","/|\\","(o)","(o)"," V "],"oak");
      }
      lamp(2.4,6.5,4.4);
      break;
    case 717:
      bed(-4.6,5.55,"oak"); bed(.3,5.55,"wine");
      chest(4.9,8.5,1.5); shelf(-6.32,10.53,3.4,"jar",2); lamp(1,9.4,4.1);
      banner(5.45,10.1,"wood");
      break;
    case 718:
      hearth(.5,6.1); shelf(-6.6,10.4,3.8,"jar"); chest(3,9.5);
      serving(4.46,2,10.11); lamp(-2.8,7.8,4.26);
      break;
    case 719:
      chest(-5.8,9.4); blossom(-4.4,2,9.87); sitting(.41,6.41,-1);
      banner(5.17,10.2,"wood"); lamp(3.4,7.3,4.1);
      B(-5,0,5.3,2.1,3.2,.2,"wood"); B(-2.9,0,5.3,1.83,3.2,.2,"bark");
      break;
    case 720:
      shelf(-6.3,10.68,3.9,"jar",4); stove(1.1,8.33);
      bench(-4.29,5.35,5.6,2.7,1.6); serving(-1.63,1.7,6.47);
      for(let i=0;i<3;i++) B(-3.6,1.7+.18*i,6.2,1.02,.16,.7,"ice");
      lamp(-2.63,6.9,4.84);
      break;
    case 721:
      bath(-5.7,5.7,"wood"); bench(3.1,7.6,3.44,1.42,.82);
      blossom(4.4,.94,8.4); lamp(3.2,9,4.56);
      B(-4,1.1,9.97,.7,1.92,.46,"wood");
      B(-4,3,9.1,.7,.35,1.39,"oak");
      for(let i=0;i<14;i++) S(-3.68,3-i*.12,9.12,["||"],"cyan",5);
      break;
    case 722:
      for(const x of [-5.43,5.43]) {
        banner(x,11.38,"jade"); lamp(x,8.66,4.67);
        for(let j=0;j<2;j++) {
          const z=5+j*2.1,b=1.59+j*.67;
          stand(x*.8,z,b);
          B(x*.8-1.44,b+.21,z-.12,2.72,.09,.18,"ice");
          B(x*.8-.92,b+.15,z-.17,.12,.31,.26,"oak");
          B(x*.8-1.53,b+.2,z-.16,.63,.15,.23,"plum");
        }
      }
      cover(-2.54,.02,3.6,5.08,.05,6.5,"jade");
      for(let i=0;i<=3;i++) B(-2.54,.07,3.61+i*2.14,5.08,.02,.09,"mint");
      break;
    case 723:
      sitting(-1.2,7.1); banner(5.41,10.85,"slate"); chest(3.03,8.01);
      lamp(-3.54,5.7,4.4); blossom(4.15,1.98,8.53);
      bench(-6.3,4.3,2.26,4.8,.86); cushion(-5.1,5);
      break;
    case 724:
      shelf(-6.1,10.56,4.82,"book",4); shelf(1.9,10.52,4.41,"book",4);
      bench(-3.21,5.43,7.21,2.71,1.26); cushion(-1.17,3.66);
      for(let i=0;i<5;i++) B(-2.8,1.32+i*.15,6.12,1.4,.15,.82,["mint","wood","slate"][i%3]);
      B(-.35,1.33,5.81,2.12,.04,1.31,"pearl");
      rest(2.21,1.32,6.37,[" /|/"," \\|/"," |X|"," \\_/"],"oak"); lamp(2,6,4.27);
      break;
    case 725:
      stand(-3.29,7.47,3.08); stand(3.9,9.5,1.98); stand(.24,9.12,1.53);
      rest(-3.29,3.29,7.47,["     .--.     ","   _/ o  \\    ","  '-.  .-:|   ","    / /.: \\   ","   ( (//:  |  ","    \\ ):/ /\\  ","     YY--'\\ \\ ","    -^^-   \\_>"],"ice");
      for(let j=0;j<6;j++) B(2.55+j*.52,0,6.33,.14,4.48,.14,"wood");
      B(2.55,4.47,6.3,2.81,.19,.2,"oak");
      B(2.55,0,6.3,2.81,.18,.2,"wood"); lamp(-.42,6.2,5.11);
      break;
    case 726:
      sitting(1.15,5.89); shelf(3.72,10.45,2.65,"jar",3);
      bench(-5.46,9.45,4.23,1.34,.76); blossom(-4.2,.86,10.04);
      lamp(-3.74,7.4,4.42); lamp(4.03,9.31,4.73);
      break;
    case 727:
      bed(1.78,5.81); chest(-6.1,9.06,3.57); blossom(-5.1,2,9.7);
      bench(-3.49,5.5,3.21,1.58,1); serving(-1.95,1.06,6.18);
      cushion(-1.8,3.85); banner(5.26,10.91,"plum"); lamp(2.13,8.3,4.54);
      break;
    case 728:
      bench(-6.27,9.92,4.29,1.32,.62); blossom(-4.77,.72,10.4);
      for(let i=0;i<3;i++) B(3.74,.04+i*.29,8.56,2.36,.27,1.46,i%2?"steel":"mint");
      lamp(3.8,7.8,4.97);
      break;
    case 729:
      for(let i=0;i<10;i++) B(-6.18,0,4.6+i*.64,3.39,.46*(i+1),.64,"wood");
      B(-7,4.59,10.99,7,.32,1.01,trim);
      B(-2.73,0,7,9.69,.5,5,"wood"); chest(3.6,8.29,2.46);
      lamp(1.19,7.1,5.24); banner(4.47,10.21,"jade");
      break;
    case 733:
      for(let i=0;i<4;i++) B(-5.99+i*.7,4.77-i*.36,7.28,.71,.55+.36*i,3.79,"wood");
      chest(2.54,9.66); shelf(-5.9,10.54,3.47,"book",2); bed(-3,4.99,"violet");
      banner(4.65,10.8,"slate"); lamp(.72,6.7,3.64);
      break;
    case 734:
      hearth(-1.73,6.26); shelf(-6.04,10.72,4.34,"jar",2); bed(2.44,6.21,"wood");
      lamp(-3.36,8.68,4.41); break;
    case 737:
      bench(-5.8,5.71,7.8,2.1,1.63); shelf(-6.5,10.5,4.75,"jar"); chest(2.6,9.78);
      banner(4.6,10.91,"jade"); lamp(-3.12,7.13,4.35);
      for(let i=0;i<5;i++) rest(-4.59+i*1.34,1.69,6.51,["/\\_/\\","(o.o)]"," /O\\ |","(===)'"],i%2?"oak":"ice");
      break;
    case 740:
      for(const x of [-5.62,5.62]) banner(x,10.8,"jade");
      shelf(1.6,10.49,4.91,"book",3); bench(-1.66,5.8,7.55,1.86,1.67);
      bench(-5.9,8.58,3.62,1.5,1.23); lamp(3,6.5,4.4);
      for(let i=0;i<4;i++) {
        B(i*1.49,1.73,6.33,1.13,.5+i*.13,.95,"wood");
        rest(i*1.49+.54,1.81,6.29,[["[-o-]","|:::|"],[".---.","( @ )"," --- "],[" + + ","[o o]"," === "],[" | | ",".---.","|o *|","|===|"]][i],"ice");
      }
      break;
    case 742:
      stand(-4.36,7.86,2.51); stand(3.55,9.36,2.9); sitting(.1,5.76);
      for(let n=0;n<=112;n++) {
        const t=n/112;
        S(-4.36+t*7.91,2.7+t*.39+2.05*sin(t*3.14),7.86+1.5*t,n%14===7?["~","\\|/"," V "]:["~"],"leaf");
      }
      shelf(-6.1,10.55,2.66,"fruit",2); lamp(3.4,6.14,4.25);
      break;
    case 744:
      bed(-5.74,6.22); bench(1.06,6.41,4.45,2.32,1.32);
      for(let i=0;i<3;i++) blossom(1.81+1.36*i,1.4,7+i%2);
      banner(5.18,11.52,"plum"); lamp(-3.98,6.95,4.6); cushion(3.68,4.49);
      break;
    case 746:
      bench(-2.25,3.63,4.5,6.56,1.33);
      for(const x of [-3.68,3.68]) {
        for(let j=0;j<3;j++) cushion(x,4.13+1.85*j);
        lamp(x,8.63,4.63);
      }
      serving(.05,1.4,5.22); blossom(-.38,1.4,8.35);
      shelf(-6.4,10.46,3.75,"jar",4); chest(3.15,9.2); banner(4.74,10.82,"wood");
      break;
    case 748:
      hearth(.51,5.59); bed(-6.3,6.31,"wood"); stand(5.4,9.14,2.3);
      for(let j=0;j<9;j++) S(-6+j*.6,5.15,8,[" | "," | ","/|\\","V|V"," V "],"leaf");
      break;
    case 750:
      shelf(-6.21,10.63,3.6,"fruit"); chest(3.11,8.96,3.41);
      for(const x of [-3.72,3.46]) {
        stand(x,7.49,1.81);
        rest(x,2.02,7.49,["  .^^.    "," <o  '-.  ","  \\ (:_/\\ ","   '--' \\>","    ^^    "],"ice");
      }
      bench(-1.97,6.46,3.9,2.33,.76); serving(.2,.81,7.64); cushion(-.05,4.82);
      lamp(.35,9.26,4.35);
      break;
    case 753:
      bed(-5.83,5.68); banner(-5.47,11.03,"violet"); chest(2.57,9.49);
      bench(1.35,5.64,4.3,1.67,1.37); blossom(3.61,1.45,6.3);
      lamp(-2.45,7,4.37,"ice"); lamp(5.57,8.4,4,"ice"); break;
    case 754:
      chest(2.94,9.18,3.27,"slate"); cushion(-2.45,8.27,"steel"); lamp(-3.43,6.99,4.03);
      bench(-6.6,9.55,3.8,1.7,.81,"slate"); break;
    case 760:
      for(const x of [-4.63,4.63]) {banner(x,10.91,"violet"); lamp(x,7.37,4.87);}
      bench(-2.34,9.35,4.67,1.82,1.37); serving(0,1.47,10.19);
      for(const x of [-1.66,1.66]) blossom(x,1.45,10.14);
      for(const z of [3.87,6.11]) cushion(.06,z);
      break;
    case 761:
      bath(-1.84,5.52,"slate"); shelf(-6.08,10.51,3.31,"jar",2);
      lamp(-3.92,7.16,4.46,"ice"); bench(-5.99,5.53,2.79,1.48,.85);
      break;
    case 762:
      chest(2.92,9.56,3.26); lamp(2.5,7.81,4.25,"ice");
      for(let i=0;i<3;i++) B(-5.26,.03+i*.26,8.48,3.52,.24,1.71,i%2?"violet":"slate");
      break;
  }
}
