import {villa} from "./villa.mjs";
import {sky} from "./sky.mjs";
import {furniture} from "./furniture.mjs";
const {abs,round:r,sin,cos,PI,max,min,exp,sqrt}=Math;
export function service(n,k){
  const {put:p,text:s,fill,stamp:d,stroke:u,line:l,grain:g,field:f,tone:t,blend:m}=k;
  const vx=n===29?117:n===30?82:104;
  const {stage,view,shoji,drape,beam,post,rack,jar,books,postLantern,chest,caseBox,ash}=villa(k,vx,n===31?"brass":"steel");
  const {desk,platter,candle,folded,robe,flask,cup}=furniture(k,vx);
  const {lantern,stone}=sky(k);

  function basket(x,y,w=30,c="wood"){
    for(let j=0;j<10;j++){
      const v=9-j,a=r(j*.39);
      for(let i=a;i<w-a;i++){
        const rim=j===0||j===1||j===9;
        const ch=rim?j===0?"_":"=":i===a?"\\":i===w-1-a?"/":(i+j)%6===0?"|":(i+r(j/2))%4===0?"-":".";
        p(x+i,y-v-1,ch,t(c,(rim?1.03:.68)*(.78+.28*sin(i/w*PI))));
      }
    }
  }
  function lookingGlass(x,y,a,h){
    for(let j=-h;j<=h;j++){
      const q=r(a*sqrt(1-(j/(h+.34))**2)),z=abs(j)===h?0:r(a*sqrt(1-((abs(j)+1)/(h+.34))**2));
      for(let i=-q;i<=q;i++){
        const rim=abs(i)>=min(z,q),gleam=i+1.5*j;
        const ch=rim?abs(j)>h*.81?"_":abs(j)<h*.35?i<0?"(":")":i*j>0?"/":"\\":abs(gleam)<1||abs(gleam+5)<1?"/":gleam>9&&i%4===0?".":" ";
        p(x+i,y+j,ch,rim?"brass":gleam>9?"tide":"celadon");
      }
    }
    for(const side of [-1,1])l(x+a*side,y,x+a*side,y+h+3,"wood");
    s(x-a-3,y+h+3,"["+"=".repeat(2*a+5)+"]","brass");
  }
  function bath(){
    // A receding rim, dark return, slatted skirt and water share one pair of slopes.
    const far=37,near=58;
    for(let j=0;j<=near-far;j++){
      const left=28-r(j*.88),right=135+r(j*.89),y=far+j;
      for(let x=left;x<=right;x++){
        const h=x-left,a=right-x;
        const ledge=j<3||j>18||h<7||a<7;
        if(ledge){
          const edge=h===0||a===0||h===6||a===6;
          const seam=(j===0||j===2||j===18||j===21);
          const ch=edge?h<a?"/":"\\":seam?j===21?"=":"_":h%13===0?"|":j%3===0?"-":".";
          p(x,y,ch,t(seam?"steel":"wood",edge||seam?1.07:.69));
        }else{
          const q=f(x/9,y*1.81,15),v=exp(-(((x-50+sin(j)*5)/(5+j*.42))**2));
          const ch=v*q>.41?"=":q>.69?"~":q>.54?"-":" ";
          p(x,y,ch,t(m("tide","celadon",v),.74+.54*q),q>.65&&x%4===1?3:0);
        }
      }
    }
    for(let j=0;j<8;j++){
      for(let x=10;x<=153;x++){
        const seam=j===7||j===0||j===2;
        p(x,59+j,seam?j===0?"=":"-":x%9===0?"|":x%9<3?":":" ",t("wood",seam?.79:.48));
      }
    }
    for(const [x,y] of [[45,51],[76,47],[117,50]])k.mist(x,y,13);
  }
  function sphere(x,y,h){
    // Open bronze cage with a stone at its centre, then the near half of the orbits.
    for(let j=-h;j<=h;j++){
      const w=r(h*1.64*sqrt(1-(j/(h+.23))**2));
      const z=abs(j)===h?0:r(h*1.64*sqrt(1-((abs(j)+1)/(h+.23))**2));
      for(let i=-w;i<=w;i++){
        const edge=abs(i)>=min(z,w);
        const a=i/w,b=j/h,q=a*a+b*b;
        const ch=edge?abs(b)>.78?"_":abs(b)<.32?i<0?"(":")":i*j>0?"/":"\\":f(i/6,j/5,11)>.61?":":".";
        p(x+i,y+j,ch,edge?"ice":t(m("tide","cyan",.79-q*.36),.87-.27*a-.26*b));
      }
    }
    let q;
    for(let i=0;i<=94;i++){
      const a=i/94*2*PI,rho=h*2.1;
      const point=[r(x+rho*cos(a)),r(y+rho*.33*cos(a)+h*.51*sin(a))];
      if(q&&(i<48||abs(point[0]-x)>h*1.5))l(...q,...point,"brass");
      q=point;
    }
    d(x-4,y-5,["    |    ","   / \\   ","--< + >--","   \\ /   ","    |    "],"ice");
    p(x,y-3,"*","snow",2);
    s(x-4,y+h+1,"[=======]","brass");
  }
  switch(n){
    case 29:{
      stage(21,180,44,7,"board");
      shoji(82,10,41,30,"celadon",false,3);
      beam(29,13,51);robe(51,14,"pearl");
      lookingGlass(153,25,17,12);
      desk(125,44,56,9,6,"wood",true);
      flask(133,42,"celadon");folded(153,42,"pearl",20);
      lantern(108,11,4,4);
      desk(28,56,81,7,6,"wood");
      basket(34,54,30,"brass");folded(39,45,"ice",20);
      basket(71,54,29,"wood");
      d(77,43,[" .-----------. ","(_____.------' ","|    |   |     ","| :  |   |     ","|    |   |     ","|----|---|     ","'----'---'     "],["ice","pearl","steel","ice","ice","steel","celadon"]);
      break;
    }
    case 30:{
      stage(13,186,42,7,"stone");
      view(24,9,144,30,"square","garden",4);
      for(const x of [21,169])post(x,7,34,"celadon");
      lantern(56,12,5,5);
      bath();
      for(let i=0;i<3;i++)l(15+i,46,15+i,27,"jade");
      for(let j=0;j<3;j++)s(15,27+j,"==============",j===0?"leaf":"jade");
      s(27,27,"(=)","mint");
      for(let j=0;j<15;j++){
        const x=29+r(8*sin(j*.11));
        p(x,30+j,j<5?"\\":"|","celadon",5);
        p(x+1,30+j,":","steel",5);
      }
      s(31,45,"~~--=====--~~","ice",3);
      for(let i=0;i<3;i++)s(33-i*2,46+i,["( --~-- )","(           )","(               )"][i],"celadon",3);
      d(161,50,["  .------------.  "," /  .--------.  \\ ","(____--------____)","|===|=======|===| ","|   |  : :  |   | ","|   |  : :  |   | ","|===|=======|===| "," \\_____________/  "],["steel","wood","brass","steel","wood","wood","steel","wood"]);
      l(169,53,180,43,"brass");
      d(177,39,[" .------.","(_______)", " |     | ","  ----'  "],["oak","brass","wood","bark"]);
      folded(158,64,"ice",25);
      platter(103,53,31,"wood");flask(98,51,"celadon");cup(109,51);
      break;
    }
    case 31:{
      stage(27,176,46,8,"stone");
      const [top,bottom]=rack(31,11,39,[10,12],"steel");
      caseBox(38,top,26,8,"brass");
      jar(49,bottom,9,"jade","brass",true);
      // The armillary is set on a low dais between two locked cabinets.
      desk(76,44,54,7,6,"steel",true);
      sphere(102,27,8);
      s(94,37,"[===============]","steel");
      s(91,38,"=======================","brass");
      chest(135,46,35,17,"steel");
      d(143,16,["          +          ","  /\\     / \\     /\\  "," /  \\   /   \\   /  \\ ","/ o  '-'  *  '-'  o \\"," \\                 / ","  |  <>   <>   <> |  ","  |===============|  ","  [_______________]  "],["light","brass","oak","oak","brass","light","brass","wood"]);
      beam(140,24,28);
      for(const x of [74,132])lantern(x,12,3,4);
      chest(32,61,48,17,"wood");
      chest(119,63,43,11,"brass");
      jar(170,64,8,"jade","brass",true);
      d(88,58,["   (===)      ", " (=====)(---) ", " (=====)(===) ", " (=====)(===) "],["light","brass","oak","brass"]);
      break;
    }
  }
}

