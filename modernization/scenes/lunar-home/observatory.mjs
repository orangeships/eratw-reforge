import {studio} from "../studio.mjs";
import {fittings} from "../domestic.mjs";
import {courtArt} from "./garden.mjs";
const {round:R,sin,cos,abs,sqrt,max,min,PI}=Math;
export function chambers(n,k){
  const {put:P,text:S,line:L,stroke:U,stamp:D,fill:F,tone:T,blend:M,grain:N,field}=k;
  const v=studio(k,n===1071?134:69,"wood","slate");
  const f=fittings(k,v),court=courtArt(k);
  const {strip,centre,beam,post,desk,view,rug,books,vessel}=v;
  function fall(x,y,h){
    // Hanging paper with an actual painted branch, not a text label.
    F(x,y,27,h);
    for(let j=0;j<h;j++){
      for(let i=0;i<27;i++)P(x+i,y+j,i===0||i===26?"|":i<3||i>23?":":j%2?".":" ",T("oak",i===0||i===26?.93:.37));
    }
    for(const j of [y,y+h])S(x-2,j,"o"+"=".repeat(29)+"o","oak");
    U([[x+6,y+h-2],[x+10,y+h-10],[x+7,y+14],[x+19,y+6]],"wood");
    U([[x+10,y+12],[x+9,y+8],[x+4,y+5]],"wood");
    for(const [a,b] of [[7,7],[17,7],[12,10],[10,17],[19,14]]){
      D(x+a-2,y+b-1,[" .o. ","( * )"," 'o' "],["rose","pearl","plum"]);
    }
  }
  function quiet(){
    v.shell({l:13,r:182,foot:46,top:6,type:"mats",panel:12});
    // Old Chinese canopy bed. The narrow folding fan above the headboard
    // repeats the gilt edge of the paper and the skirt of the wooden frame.
    F(24,8,83,42);fall(114,10,23);
    view(148,14,33,22,"oct",court.landscape,{c:"wood"});
    v.rug(15,69,105,18,"wine","diamond");
    f.bed(30,58,70,"wine","petal","wood",-1);
    post(22,9,52,"wood",5);post(104,9,52,"wood",5);
    f.drape(27,10,24,48,"plum",1);f.drape(103,10,24,48,"plum",-1);
    for(let i=-17;i<=17;i++)for(let j=0;j<11;j++){
      const a=i/20,d=j/10;
      if(d>.26*abs(a)&&a*a+d*d<.98&&j>abs(i)*.27)
        P(65+i,29-j,j>7?"-":i%3?".":":",T("wood",.57+.15*cos(i)));
    }
    for(let i=0;i<50;i++){
      const theta=PI*(.15+.7*i/49),a=65+R(20*cos(theta)),b=29-R(10*sin(theta));
      if(i%6===0)L(65,29,a,b,T("oak",.91));
      P(a,b,"_","oak");P(a,b+1,"'",T("rose",.88));
    }
    centre(65,29,"(o)","oak");
    beam(19,7,92,"wood");beam(21,12,89,"wood");
    for(let i=25;i<=100;i+=13)S(i,11,"[=o=]<>[=o=]","oak");
    // Inkstone, brushes, a partly open scroll and books.
    desk(114,54,74,10,"wood",9);
    books(164,50,18,3,"plum");vessel(128,49,[4,4,4,4,4,4],"jade",1);
    for(let i=0;i<3;i++){
      const dx=(i-1)*6;
      L(128+R(dx*.3),43,128+dx,37-i,"oak");P(128+dx,36-i,"^","steel");
    }
    for(let j=0;j<6;j++){
      S(140-j,47+j,"|                     |","wood");
      strip(141-j,47+j,21,T("pearl",.76),j===0||j===5?"-":".");
      if(j>0&&j<5)S(145-j,47+j,"-- ...  -  -","slate");
    }
    v.cushion(129,68,33,"plum",6);v.lantern(13,10,"oak","long",4);
  }
  function stone(x,y,r,c){
    for(let j=-r;j<=r;j++){
      const w=R(sqrt((r+.1)**2-j*j)*1.66);
      for(let i=-w;i<=w;i++){
        const edge=abs(i)===w,q=(.54-i/w*.28-j/r*.26);
        const ch=abs(j)===r?"-":edge?abs(j)<r*.42?i<0?"(":")":i*j>0?"/":"\\":
          q>.78?"#":field(i/6,j/3,8)>.51?"*":q>.53?"+":".";
        P(x+i,y+j,ch,T(c,.37+.97*q),!edge&&q>.85?2:0);
      }
    }
  }
  function hangingPlanets(){
    v.shell({l:21,r:161,foot:43,top:4,type:"tiles",panel:0});
    view(90,9,60,23,"arch",(x,y,w,h)=>{
      k.stars(x,y,w,h,52);
      for(const [i,j] of [[19,4],[33,9],[39,5],[45,10],[29,15]]){
        P(x+i,y+j,"*","ice",2);S(x+i-1,y+j+1," . ","slate");
      }
    },{c:"violet"});
    for(const a of [85,151])post(a,5,42,T("violet",.97),5);
    // Suspended model of three worlds. Both supports of the suspension
    // meet the same little brass beam; the middle weight hangs lowest.
    L(49,0,49,7,"wood");L(52,0,52,7,"wood");
    U([[25,12],[49,6],[76,12]],"steel");
    for(const [x,y,r] of [[26,23,6],[52,31,7],[75,19,4]]){
      const start=x===52?7:12;
      for(let j=start;j<y-r;j++)P(x,j,j%2?"o":"|","oak");
      centre(x,y-r-1,"_o_","oak");
      if(x===52)court.earth(x,y,r);else stone(x,y,r,x===75?"rose":"steel");
    }
    v.rug(80,68,100,18,"violet","diamond");
    f.bed(94,60,59,"violet","star","wood",0);
    desk(16,52,56,11,"wood",8);
    books(23,49,20,3,"violet");
    vessel(56,49,[3,3,4,6,6,6,6,5],"plum",3);
    // Small side rack of books. A fine strip of silver separates the volumes.
    const [a,b]=v.rack(162,11,32,[11,11],"steel");
    for(let i=0;i<5;i++){
      const h=[8,7,9,8,6][i];
      const x=167+i*4;
      S(x,a-h,"___","steel");
      for(let j=1;j<h;j++)S(x,a-j,j===3?"===":"|:|",i%2?"violet":"wood");
    }
    books(168,b,19,3);
    // A spread with the spine nearer than the page corners.
    D(64,63,["  .--------..--------.    "," / . -- .. | ... --   \\   ","/ --.. --- | --.. -- . \\  ","'--------._|_.---------'  "],["oak","pearl","steel","wood"]);
  }
  if(n===1071)quiet();else hangingPlanets();
}

