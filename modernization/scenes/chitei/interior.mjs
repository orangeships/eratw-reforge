import { viewpoint } from "../koumakan/perspective.mjs";

// Eye and vanishing line vary with the visitor's position: upper gallery,
// foot of the stairs, hearth, low tatami seats, entrance to a workshop.
const views = {
  904:[-4,2,-2,.31,42,112], 905:[-1.85,1.65,-1,.18,41], 906:[3.1,2.5,1,-.41,28],
  909:[-4,3.1,-1,.37,25], 911:[-4,2.7,-1,.42,33],
  912:[3.4,3.15,0,-.27,23], 913:[-4,3.1,0,.43,25], 914:[2.4,3,0,-.36,28],
  917:[-3.7,2.2,1,.47,32], 918:[4,1.8,-1,-.48,39],
  919:[-2,3.25,.5,.16,24], 920:[3.3,3.26,-.6,-.39,27], 921:[-3,3.5,-.4,.34,24],
  922:[3.8,2.4,.5,-.46,32], 933:[-4.4,2.13,-1,.39,36], 934:[4.6,3,-1,-.45,27],
  935:[-3.8,1.82,0,.35,37], 936:[3.5,2.6,-1,-.31,31], 937:[-4.2,2.35,1,.47,33],
  938:[-1,4,-1,.13,19], 940:[4.2,2.1,-.5,-.45,35], 941:[-4,2.8,-.5,.52,29],
  942:[2.7,3.3,0,-.21,22], 943:[-3.6,1.9,.5,.47,36],
};
export const rooms=Object.keys(views).map(Number);

export function interior(id,k) {
  const {tone:T,blend,mist,grain}=k;
  const {solid:B,cell,stamp:S,project:P,floorSeam}=viewpoint({
    ...k, tone:(ink,shade)=>T(ink,shade*1.26+.09),
  },views[id],true);
  const {abs,sin,cos,round:R,floor,min,max,PI}=Math;
  const is=(...ids)=>ids.includes(id);
  const town=id>=933, gallery=is(905,914), bath=is(921,934), wash=is(906,917);
  const high=is(904,938);
  const half=gallery?4:8, end=gallery?30:14, H=high?9:town?5.9:6.6;
  const oak=town?"wood":wash||bath?"steel":"slate";
  const trim=town?"oak":"steel";
  const accent=is(914,918,940,934)?"jade":is(912,935,919)?"plum":is(911,933,936)?"wood":town?"bark":"violet";
  const seam=(v,w)=>abs(v-R(v))<w;

  B(-half,-.24,-1,half*2,.24,end+1,(x,y,z,f,i,j,d)=>{
    const u=x-half, v=z-1, a=abs(u);
    const runner=gallery?1.22:id===904?2.29:0;
    if(a<runner){
      const t=runner-a;
      if(t<.07||abs(t-.23)<.03)return ["=","oak"];
      return [t<.23?".":" ",T(accent,.8)];
    }
    const side=seam(u/2,d/540), cross=seam(v/(town?1.2:2),d*d/920);
    const q=.72+.18*cos(u*.81)+.1*sin(v*1.2);
    if(cross||side&&!town)return [cross?"-":floorSeam(u),T(trim,q*1.13)];
    return [" ","night"];
  });
  B(-half,H,-1,2*half,.2,end+1,"night");
  // Two families of wall: copper tracery and rose glass at the palace,
  // timber lattice and plaster above a continuous sill in the old capital.
  function bay(x,z,side,kind) {
    B(x,0,z,side?.22:4,H,side?4:.22,(a,b,r,f,i,j,d)=>{
      const t=(side?r:a)-2,u=abs(t),v=b/H;
      if(u>1.86||v<.06||v>.94)return [u>1.86?"|":"=",T(oak,.92)];
      if(kind==="door"&&u<1.48&&v<.78){
        if(v>.746||u>1.38||u<.065)return [v>.746?"=":"|",trim];
        if(abs(v-.36)<.042&&abs(u-.25)<.09)return ["o","light"];
        const rail=abs(v-.25)<.02||abs(v-.64)<.02;
        return [rail?"-":" ",T(town?"wood":"jade",.85)];
      }
      if(v<.19||kind==="wall"||kind==="door"){
        const rail=abs(v-.16)<.02;
        return [rail?"-":v<.19&&seam(t,.08)?"|":" ",T(oak,.86)];
      }
      if(town){
        if(u>1.5||v<.27||v>.81)return [abs(v-.27)<.02||abs(v-.81)<.02?"-":" ",T("wood",.72)];
        const bar=seam(t,.064), slat=abs(v-.57)<.014;
        const hue=blend("bark",accent==="jade"?"mint":"oak",.46+.34*cos(t*2.3+v*3.6));
        return [bar?"|":slat?"-":v<.32||v>.73?".":" ",bar||slat?"wood":T(hue,1.1)];
      }
      const arch=v+.18*(u/1.62)**2;
      if(arch>.91||u>1.63||v<.24)return [" ","night"];
      if(arch>.879||u>1.51||v<.276)return [u>1.51?"|":"=","steel"];
      const h=(v-.665)*H, r0=Math.hypot(t,h);
      if(r0<1.03){
        // Four panes meet a lozenge. Keep the tracery continuous in oblique bays.
        const cut=abs(h)+u, lead=min(abs(h),u)<.073;
        if(r0>.87)return [abs(h)>.77?"-":u>.77?"|":t*h>0?"/":"\\",T("steel",.92)];
        if(cut<.24)return ["*","mint",1];
        if(abs(cut-.68)<.095)return [t*h>0?"\\":"/",T(accent,1.28)];
        return [lead?u<.073?"|":"-":".",T(accent,lead?.99:.48)];
      }
      const lead=abs(u-.8)<.063, band=abs(v-.41)<.013;
      return [lead?"|":band?"-":" ",lead?"slate":accent,band&&!lead?6:0];
    });
  }
  for(let x=-half;x<half;x+=4)bay(x,end,false,x===(views[id][0]>0?0:-4)||gallery?"door":"glass");
  for(const s of [-1,1])for(let z=end-4;z>=-2;z-=4){
    const x=s*half-(s<0?.2:0);
    const open=id===914&&s===-1;
    if(!open)bay(x,z,true,gallery&&s>0?"door":!town&&z===6&&!gallery?"wall":"glass");
    else {
      bay(x-5,z,true,"glass");
      B(x-3,0,z,.3,H,.4,"slate");
      B(x,1.24,z,.24,.14,4,"oak");
      for(let j=0;j<9;j++)B(x,0,z+j*.47,.13,1.24,.13,"steel");
    }
    const a=s>0?x-.46:x;
    B(a,0,z-.19,.5,H,.38,oak);
    for(const h of [0,H*.74,H-.5])B(a-.08,h,z-.29,.66,.29,.58,trim);
    B(-half,H-.22,z-.18,half*2,.24,.36,oak);
  }
  function lamp(x,h,z,broad=false) {
    const [a,b,d]=P(x,h,z);
    for(let j=0;j<b-2;j++)cell(a,j,d,j%2?"|":"o","wood");
    const width=broad?max(5,R(125/d)):0;
    for(let i=-width;i<=width;i++)cell(a+i,b+R(2*cos(i/width*PI*.5)||0),d,"=","oak");
    for(const i of broad?[-width,0,width]:[0]){
      const yy=b+(broad&&i===0?2:0);
      if(d>14){
        S(x+i*d/126,h,z,[" | ","[*]"," v "],"oak",1);
      }else {
        [" ___ ","/:::|","|###|","|###|","'==='","  v  "].forEach((row,j)=>{
          [...row].forEach((ch,col)=>{
            if(ch!==" ")cell(a+i+col-2,yy+j-2,d-.02,ch,ch==="#"?"light":"oak",ch==="#"?1:0);
          });
        });
      }
    }
  }
  function steam(x,h,z) {
    const [a,b]=P(x,h,z);
    if(a>5&&a<195&&b<71&&b>10)mist(a,b,8);
  }
  function bench(x,z,w,l,h=.95,c="wood"){
    for(const a of [x+.08,x+w-.28])for(const b of [z+.07,z+l-.27])B(a,0,b,.21,h,.21,c);
    B(x,h-.18,z,w,.18,l,(a,b,r,f)=>{
      if(f==="top"){
        const edge=min(a,w-a,r,l-r)<.1;
        const runner=l>5&&abs(a-w/2)<.56;
        return [edge?"-":runner?":":".",T(runner?"jade":c,(edge?1.25:runner?.66:.47)+.12*cos(a*.86))];
      }
      return ["=",T(c,f==="side"?.58:1.26)];
    });
    B(x,h-.36,z,.99*w,.18,.12,(u,v)=>[v<.09?"-":":",T(c,.74+.36*sin(PI*u/w))]);
  }
  function seat(x,z,c=accent){
    bench(x,z,1.14,1.06,.62,oak);
    B(x+.04,.6,z,1.06,.14,.95,c);
    for(const i of [0,.99])B(x+i,.6,z+.91,.14,1.01,.13,oak);
    B(x+.06,.84,z+.9,1,.72,.14,(a,b)=>[
      b>.57||b<.12?"=":abs(a-.5)+abs(b-.36)<.14?"+":":",T(c,.73+.45*sin(PI*a))
    ]);
  }
  function bookcase(x,z,w,h,kind="book"){
    B(x,0,z+.93,w,h,.2,"shade");
    for(const i of [0,w-.21])B(x+i,0,z,.21,h,1,oak);
    const n=R(h/.97);
    for(let j=0;j<=n;j++){
      const y=h*j/n;
      B(x-.06,y,z-.06,w+.12,.13,1.25,j===n?trim:oak);
      if(j===n)break;
      if(kind==="book"){
        for(let i=.29;i<w-.5;i+=.31){
          const v=grain(R(i*50),j,R(x*10));
          if(v<.24||i>w*.72&&j%2===0)continue;
          const color=["jade","wood","plum","steel","bark"][floor(v*5)];
          const height=.45+v*.36;
          B(x+i,y+.1,z+.14,.29,height,.52,(a,b,r,f)=>{
            const gilt=v>.62&&abs(b-height*.69)<.08;
            return [gilt?"-":a<.09?"|":":",gilt?T("oak",.81):T(color,f==="front"?1-.95*a:.53)];
          });
        }
      }else if(kind==="jar"){
        for(let i=.7;i<w-.49;i+=1.13){
          if(j%3===2&&i>w*.67)continue;
          const v=grain(R(i*5),j,R(x*3));
          object(x+i,y+.14,z+.12,v>.46?["  =  "," _|_ ","/   \\","|:- |","'---'"]:[" ___ "," / \\ ","(:. )"," '--'"],(u,v)=>T(v===0?"oak":j%2?"jade":"wood",1.26-.14*u));
        }
      }else for(let i=.24;i<w-1.05;i+=1.06){
        B(x+i,y+.13,z+.06,.97,.67,.82,(a,b)=>{
          const edge=min(a,.97-a,b,.67-b);
          return [edge<.09?(b<.09||b>.58?"-":"|"):".",T(town?"wood":"steel",edge<.09?.91:.59)];
        });
        B(x+i+.41,y+.45,z+.03,.18,.08,.08,"light");
      }
    }
  }
  function bed(x,z,c=accent) {
    B(x,.08,z,3.6,.5,4.7,(a,b,r,f)=>[b>.32?"=":":",T(trim,f==="side"?.48:.71)]);
    B(x,.57,z,3.6,.32,4.61,"ice");
    B(x,.53,z,3.72,.48,3.36,(a,b,r,f)=>{
      const fold=.94+.25*cos((f==="side"?r:a)*6);
      if(f==="top"){
        const border=r<.16||r>3.2||abs(r-2.79)<.08;
        const petal=abs(abs(a-1.86)+abs(r-1.66)-.51)<.07;
        return [border?"-":petal?"+":r>2.79?":":".",border||petal?"steel":T(c,fold*.93)];
      }
      return [b>.37?"-":b<.11?"=":":",T(c,fold*(f==="side"?.87:1.12))];
    });
    for(const a of [.21,3.16])B(x+a,1,z,.15,.04,3.38,trim);
    B(x,0,z+4.54,3.65,1.96,.21,(a,b)=>[b>1.76?"=":".",T(trim,b>1.76?1.13:.68)]);
    for(const a of [.35,1.93])B(x+a,.89,z+3.61,1.37,.36,.74,(u,v,r,f)=>[
      f==="top"?min(u,1.37-u,r,.74-r)<.12?"-":".":v>.2?"=":":",T("pearl",f==="top"?1.22:.92)
    ]);
    for(const a of [0,3.48])B(x+a,.15,z+4.49,.18,2.25,.2,"wood");
  }
  function cask(x,z,h=1.5){
    B(x,0,z,1,h,1,(a,b,r,f)=>[f==="top"?"-":seam((f==="side"?r:a)*3,.13)?"|":":",T("wood",f==="top"?1:.78+.34*cos(a*4))]);
    for(const y of [.1,h*.77,h-.05])B(x-.03,y,z-.03,1.06,.09,1.06,"steel");
    S(x+.5,h*.56,z-.04,["(o)"],"oak");
  }
  // Small silhouettes stand on the projected surface, even at low eye levels.
  function object(x,h,z,rows,ink,tag=0){
    const [a,b,d]=P(x,h,z);
    rows.forEach((row,j)=>[...row].forEach((ch,i)=>{
      if(ch!==" ")cell(a+i-floor(row.length/2),b+j-rows.length+1,d,ch,ink(i,j),tag);
    }));
  }
  function teapot(x,h,z) {
    object(x,h,z,["     o      ","  .--^--.   "," /       \\_/","( |:    | / "," '\\::.../   ","   '---'    "],(i,j)=>j<2?"oak":i<5?"mint":"steel");
    object(x+.61,h,z-.19,[".___.","\\___/","-----"],()=>"ice");
    steam(x,h+.76,z);
  }
  function bouquet(x,h,z,c="rose"){
    object(x,h,z,["    *    "," *  |  * ","  \\ | /  ","   \\|/   ","  .---.  ","   ) (   ","  /:  \\  ","  \\:../  ","   '-'   "],
      (i,j)=>j<2?c:j<4?"jade":i<4?"ice":"cyan");
  }
  function dial(x,h,z,r,col){
    const [a,b,d]=P(x,h,z);
    for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++){
      const q=Math.hypot(i,j/.6)/r;
      if(q>1.05)continue;
      const edge=abs(j)>.49*r?"-":abs(i)>.8*r?"|":i*j>0?"\\":"/";
      cell(a+i,b+j,d,q>.79?edge:!j||!i?"+":".",q>.79?col:T("steel",.62));
    }
    for(let j=0;j<r*.65;j++)cell(a+R(j*.6),b-R(j*.4),d,"/","light");
    cell(a,b,d,"*","oak",1);
  }
  function hearth(x,z,w) {
    B(x,0,z,w,.38,2,(a,b,r,f)=>[f==="top"?"=":":",T("slate",b+.81)]);
    B(x+.28,.38,z+.21,w-.56,.06,1.58,"bark");
    object(x+w/2,.44,z+.63,["    (   )   (   ","  (  ) (  (  )  ","  ) / *  ) * )  "," *##@#@####@@#* "," ==============="],(i,j)=>j===4?"wood":j<2?"oak":"light",1);
    const [a,b,d]=P(x+w/2,2.06,z+.58);
    for(let j=0;j<b;j++)cell(a,j,d,"|","wood");
    S(x+w/2,2.06,z+.58,["        |        ","      ./^\\.      ","    ./     \\.    ","  .====o======.  "," <|:         |>  ","  \\::....... /   ","   '========'    "],(i,j)=>j<4?"steel":i<6?"ice":"slate");
  }
  if(id===904) {
    // Twin stairs turn towards a raised gallery over the central door.
    for(const s of [-1,1]){
      for(let i=0;i<12;i++){
        const h=(i+1)*.28,x=s===1?2.7:-6.46,z=6.7+i*.49;
        B(x,0,z,3.76,h,.52,"slate");
        B(x,h,z,3.76,.06,.51,"steel");
        const rail=x+(s<0?3.56:0);
        B(rail,h,z,.13,1.04,.12,"wood");
        B(rail,h+1,z,.21,.11,.6,"oak");
      }
      for(const z of [5,11]){
        B(s*6.67,0,z,.71,9,.78,"jade");
        for(const h of [0,6.9,8.4])B(s*6.67-.16,h,z-.14,1,.39,1.1,"steel");
      }
      lamp(s*2.4,4.3,9);
    }
    B(-7,3.3,12.45,14,.19,1.45,"steel");
    for(let i=-6;i<=6;i+=.4)B(i,3.46,12.44,.09,1.02,.09,"steel");
    B(-7,4.48,12.39,14,.12,.12,"oak");
    lamp(0,5.71,9,true);
  }
  if(gallery){
    for(const z of [6,11,16,21,26]){
      lamp(0,4.14,z);
      if(id===905){
        bench(-3.56,z,1.3,1.3,1.15,oak);bouquet(-2.96,1.15,z+.58);
      }else {
        bench(2.62,z,1,2.65,.61,oak);
        B(2.71,.6,z,.86,.16,2.61,"jade");
      }
    }
  }
  if(wash) {
    const x=id===906?-6.55:.5;
    for(let i=0;i<3;i++){
      const a=x+2*i;
      B(a,0,9,.15,3.7,4,"steel");
      B(a+.15,.33,9.03,1.85,3.21,.11,(u,v)=>{
        const edge=min(u,1.85-u,v,3.21-v);
        return [v>2.49&&v<2.96&&u>.44&&u<1.41?"=":edge<.11?u<.11||u>1.74?"|":"-":".",T("jade",edge<.11?1.16:.61+.18*cos(u*2))];
      });
      S(a+.55,1.78,8.96,["[==o]"],"oak");
      B(a+.38,1.65,9,.17,.14,.09,"oak");
    }
    B(x+6,0,9,.15,3.7,4,"steel");
    const sink=id===906?1:-5;
    bench(sink,7,4,1.46,1.14,"steel");
    for(const a of [sink+.5,sink+2.46]){
      B(a,1.18,8.24,1.2,2.36,.13,"slate");
      B(a+.07,1.35,8.21,1.06,2.08,.05,(u,v)=>{
        const gleam=abs(v-2*u-.25)<.1||abs(v-2*u-.62)<.064;
        const edge=min(u,1.06-u,v,2.08-v)<.09;
        return [gleam?"/":edge?u<.09||u>.97?"|":"=":".",T("cyan",gleam?1.22:edge?.92:.41)];
      });
      B(a,1.13,7.21,1.2,.27,.92,(u,v,r,f)=>[f==="top"?"-":v>.14?"=":":",T("ice",.54+v)]);
      object(a+.59,1.38,7.61,["    .==.   ","    |  '   "," .--'----. ","(_________)"],(i,j)=>j<2?"steel":"ice");
    }
    bouquet(sink+2,1.14,7.61); lamp(sink+1.91,4.18,7);
  }
  if(id===909){
    bookcase(-6.94,12,4.1,4.2,"jar");
    B(2.3,0,10,4,1.16,2.4,"slate");
    for(const x of [2.3,4.5]){
      B(x,1.17,10.2,1.71,.7,1.72,(a,b)=>[b>.56?"=":":",T("steel",.89+.39*cos(a*2))]);
      object(x+.84,1.94,10.2,["    ___    "," .--' '--. ","==========="],()=>"ice");
      B(x-.09,1.86,10.14,1.88,.11,1.8,"ice");
      S(x+.81,.71,9.98,["*(@@)*","======"],"oak",1);
      steam(x+.8,2,10.45);
    }
    B(2,3.6,10,4.71,.42,2.8,"steel"); B(3.56,4,10.7,1.6,2.6,1.3,"slate");
    bench(-4.61,5.72,6.21,2,1.19);
    for(const x of [-4,-3.4,-2.8])B(x,1.18,6.62,.41,.63,.41,"jade");
    teapot(-.1,1.19,6.4);lamp(-1,4.4,8,true);
  }
  if(id===922){
    for(const x of [-7,-3,2.5])bookcase(x,12,3.9,3.6,"drawer");
    bench(-3.56,6.81,7,1.16,.66);
    for(let i=0;i<4;i++) B(-2.4,.67+i*.13,6.84,1.4,.13,1.11,i%2?"steel":"ice");
    for(const x of [-.24,1.51])object(x,.68,7.16,["    .-------.    "," .--'-------'--. ","(===============)"," \\ : : : : : : / ","  \\-----------/  ","   '========='   "],(i,j)=>j<2?"ice":j%2?"wood":"oak");
    for(const a of [-5.6,4.3]){
      B(a,0,6,.12,3.63,.12,"steel");
      B(a,3.45,6,1.6,.14,.12,"wood"); B(a+.44,1.8,6,.78,1.68,.09,"jade");
    }
    lamp(0,4.36,9,true);
  }
  if(is(911,912,918,919,935)){
    const left=is(911,919,935);
    bed(left?-6.42:2.19,id===912?6.9:7.94);
    lamp(left?-1.32:1.53,4.18,8.65);
    if(id===911){
      bench(.22,6.9,5.7,1.9,1.12,"slate");
      for(let i=0;i<3;i++){
        const x=.64+i*1.56;
        B(x,1.11,7.66,1.44,1.32,.36,"steel");
        dial(x+.69,1.87,7.63,7,"oak");
        for(let j=0;j<3;j++)B(x+j*.42,1.14,7.01,.25,.15,.21,j%2?"red":"jade");
      }
      seat(1.1,5.3); bookcase(3.2,12,3.3,3.84,"drawer");
      for(const x of [-5,-3])dial(x,3.58,12.77,8,"wood");
    }
    if(id===912){
      bookcase(-6,11.5,4.11,3.25,"drawer");
      for(let i=0;i<3;i++){
        B(-5+i*.43,.3+i*.91,7,.24,1,.24,"wood");
        B(-5.65+i*.43,1.24+i*.91,6.61,1.71,.16,1.27,"plum");
      }
      bench(-1.6,5.8,2.3,1.27,.6);
      teapot(-.43,.61,6.27);
      for(const x of [-1.7,1])B(x,.05,4.52,1.56,.32,1.3,"plum");
    }
    if(id===918){
      bench(-5.7,7.78,4.3,1.78,1.11,"jade");
      for(let j=0;j<3;j++)bouquet(-4.97+j*1.33,1.11,8.04+j%2,j%2?"rose":"light");
      seat(-2.39,6.6);
      for(const x of [2,5.99]){
        B(x,0,7.81,.15,4.01,.15,"jade");
        B(x,3.84,7.81,.12,.16,4.64,"jade");
        B(x,1.42,7.85,.64,2.54,.08,"mint");
      }
      B(2,3.83,7.83,4.14,.21,.11,"wood");k.motes(11,"mint","'..",-.42);
    }
    if(id===919){
      bookcase(.8,12.45,5.31,4.5);
      bench(-.8,6,5.61,1.93,1.16,"bark");
      B(.69,1.16,6.36,1.68,.03,1.19,"pearl");
      for(let j=0;j<4;j++)B(3,1.16+j*.16,6.6,1.21,.15,.84,j%2?"plum":"oak");
      bouquet(-.19,1.16,6.69);seat(1.21,8.12);
    }
    if(id===935){
      for(let j=0;j<3;j++)B(4+j*.72,0,7+j*.55,.86,3.82,.24,j%2?"bark":"plum");
      bench(-.42,6.2,3.4,2,.57);teapot(1.71,.57,7);bouquet(.12,.57,7.45);
      for(const x of [-1,3.21])B(x,.05,5.61,1,.21,1.23,"plum");
      lamp(3.6,3.58,11);
    }
  }
  if(id===920){
    for(let i=0;i<3;i++)bookcase(-7.6+4.98*i,12.55,4.89,5.8);
    for(const z of [5,8.7])bookcase(-6.8,z,3.1,4.2);
    bench(-.61,5.42,5.47,2.25,1.14); seat(.92,8);
    for(let j=0;j<6;j++)B(.11,1.14+j*.13,6.25,1.04,.12,1.14,j%2?"wood":"jade");
    for(const x of [1.66,2.62])B(x,1.15,5.95,.93,.06,1.19,"light");
    lamp(2.8,3.68,6.55);lamp(-3,4,11);
  }
  if(id===913||id===938){
    const long=id===913;
    for(const x of long?[0]:[-3.7,3.7]){
      bench(x-1.46,4.57,2.92,7.1,long?1.11:.64);
      for(let i=0;i<4;i++) {
        const z=5.26+1.73*i,h=long?1.12:.65;
        for(const s of [-1,1]){
          if(long)seat(x+s*2.26-.57,z-.5);
          else B(x+s*2.32-.63,.05,z-.56,1.26,.32,1.21,"bark");
          object(x+s*.98,h,z,["  ( )  ",".-----.","\\_____/"," ----- "],(i,j)=>j?"ice":"oak");
        }
        if(i%2)teapot(x,h,z);
        else if(long)bouquet(x,h,z);
        else S(x,h+.5,z,["(oo)"],"oak");
      }
      lamp(x,long?4.62:5.39,8,true);
    }
    if(long)bookcase(2.5,12,4,3,"jar");
    else for(let j=-2;j<=2;j++)cask(j*1.22,12,1.87);
  }
  if(bath) {
    const x=town?-6.2:-3.6;
    B(x,0,5.4,9,.68,6.2,(a,b,r,f)=>{
      const rim=b>.49||b<.13, joint=seam((f==="side"?r:a)*1.2,.068);
      return [rim?"=":joint?"|":":",T(trim,rim?.98:.51+.16*cos(a*3))];
    });
    B(x+.29,.681,5.68,8.42,.03,5.64,(a,b,r,f,i,j)=>{
      const crest=sin(a*2.9+j)+cos(r*5-a*4)>.96;
      return [crest?"~":" ",T(crest?"cyan":"jade",.78+.18*sin(a*2+j*.4)),crest?3:0];
    });
    for(const i of [0,1,2]){
      const a=x+1+i*2.82;
      steam(a,1.17,7.64+i%2);
      if(i===1||!town){
        B(a,.64,10.7,.61,1.21,.31,"steel");
        B(a,1.8,10,.61,.21,1.01,"ice");
        S(a+.31,1.76,10,["::","||","::","||","::","||","::"],"cyan",5);
      }
    }
    for(let i=0;i<3;i++)cask(town?4.23:-5.4,5.8+i*1.7,.8);
    for(const a of [-4,4])lamp(a,3.6,9);
  }
  if(id===933) {
    for(let i=0;i<3;i++)bookcase(-7.43+i*4.87,12,4.78,4.39,"jar");
    B(-5.6,0,7.92,11.2,1.34,1.59,"bark");B(-5.77,1.34,7.81,11.54,.18,1.8,"oak");
    for(let i=-2;i<=2;i++){
      const x=i*2.21;
      bench(x-.5,6.2,1,1,.86);
      S(x,1.96,8.5,[" i   ","[o] u","'-'  "],"mint");
      if(i%2===0)lamp(x,3.74,8);
    }
    cask(5.23,6.12);cask(4.36,4.97);
  }
  if(id===936||id===943) {
    const x=id===936?-.24:-2;
    hearth(x-1.55,6.4,3.1);
    if(id===936){
      for(let i=0;i<4;i++)for(let j=0;j<3-i;j++)cask(-6.81+1.18*j,7.22+1.44*i,1.93);
      bench(2.38,7.8,3.81,1.91,.65);teapot(3.27,.66,8.16);
      for(let i=0;i<3;i++)B(-1+i*1.54,.05,9.4,1.19,.26,1.25,"bark");
    }else{
      bed(2,8,"bark");
      for(let i=0;i<5;i++)B(-5.6,.24*i,10,3.22,.23,1,"wood");
      bench(1.34,6,2.27,1,.45);S(2.41,.95,6.36,[" __ ","(==)"],"steel");
      for(const z of [5.3,6.7,8.1])cask(-5.4,z,1.06);
    }
    lamp(x+2.2,3.51,10.4);
  }
  if(id===937){
    for(let i=0;i<4;i++){
      const x=-6+i*.4;
      B(x,0,10-i*.18,.39,2.41+i*.61,.17,"bark");
    }
    for(let j=0;j<6;j++)B(1+j*.17,.16*j,6+j*.09,3.62,.15,.27,"bark");
    for(const a of [0,1,2])B(3+a*.61,0,11,.51,3.2,.14,"slate");
    k.motes(19,"steel",".'",.73);
    lamp(-1.1,3.41,8.5);
  }
  if(id===940){
    for(let j=0;j<4;j++){
      const z=6+j*1.47;
      B(-5.1,0,z,.19,3.85,1.22,j%2?"jade":"pine");
      B(-5,3.8,z,.18,.09,1.47,"wood");
    }
    bench(-2.41,6.6,4.8,2,.67);
    teapot(-.49,.68,7.77);bouquet(1.62,.68,7.24,"mint");
    for(const a of [-3.76,2.71])B(a,.06,7,1.2,.27,1.38,"jade");
    bed(3.33,8.59,"jade");lamp(-.6,3.7,7.66);
  }
  if(id===941){
    // Loom, warp threads, cloth beam and a rack of coloured spools.
    for(const x of [-4.4,-.7])B(x,0,6,.19,3.57,.22,"wood");
    for(const h of [.34,1.29,3.4])B(-4.5,h,6,4.02,.18,.2,"oak");
    for(let i=0;i<13;i++)B(-4.11+i*.26,1.46,6.09,.06,1.94,.06,i%4?"steel":"pearl");
    B(-4.1,.54,5.99,3.21,1.46,.12,(a,b)=>{
      const lozenge=abs(abs(a-R(a-.5)-.5)+abs(b-.73)-.37)<.07;
      return [lozenge?"+":b<.14||b>1.32?"=":":",lozenge?"oak":T("plum",.95+.31*cos(a*8))];
    });
    object(-2.42,1.96,5.8,["   __________   ","<==[::::::::]==>","   '--------'   "],(i,j)=>j===1?"oak":"wood");
    bench(-3.31,4.78,1.53,.66,.63);
    bookcase(2,11.73,4,4.52,"drawer");
    bench(1.46,7.1,3.4,1.56,1.09);
    for(let i=0;i<5;i++)B(1.8+i*.57,1.09,7.54,.44,.76,.45,["rose","jade","mint","violet","oak"][i]);
    lamp(.76,4.08,7.31);
  }
  if(id===942){
    for(const [x,z,h] of [[-5,8,1.43],[-3,11,2.44],[2,8,1.99],[4,10,2.8]]){
      B(x,h,z,1.47,1.26,1.55,(a,b,r,f)=>{
        const u=f==="side"?r:a;
        return [f==="under"?"-":seam(u*3,.12)?"|":":",T("wood",f==="side"?.64:.87+.26*cos(u*3))];
      });
      object(x+.74,h+.36,z-.02,[" .----. ","(======)"," '----' "],()=>"oak");
      for(const s of [0,1.38]){
        B(x+s,h,z,.06,H-h,.06,"oak");
        B(x-.04,h+s*.78,z-.04,1.54,.12,1.63,"steel");
      }
    }
    for(const x of [-5.18,-3.85,3.92])cask(x,5.97,1.12);
    bench(-1.4,6,3,1.51,.68);teapot(-.67,.69,6.41);
    lamp(-1.5,4.12,9.71);
  }
}
