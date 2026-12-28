// A broken rhythm of unlit trees and posts, echoed in the paper doors.
export function drawQuiet(id,k) {
  if(id==="forest")grove(k);
  else if(id==="reimu-room")chamber(k);
  else throw Error("Unknown shrine view "+id);
}

function grove({put,text,line,stroke,stamp,fill,tone:T,grain,round:R,motes}) {
  const {sin,cos,abs}=Math;
  // Leave a slim crescent of unbroken ivory above the path.
  for(let j=-6;j<=6;j++)for(let i=-10;i<=10;i++){
    const u=i/10,v=j/6,r=u*u+v*v;
    if(r<=1.02&&(u-.44)**2+(v+.21)**2>.96)
      put(119+i,13+j,r>.85?"-":"=",T("light",.74+.24*r));
  }
  for(const [x,y,w] of [[77,9,36],[87,10,17],[118,15,28],[129,16,22],[59,24,36],[68,25,17]]){
    text(x,y,"-".repeat(w),"slate");
    text(x+2,y,"_".repeat(R(w*.46)),"steel");
  }
  for(let i=0;i<33;i++)put(43+grain(i,7)*116,2+grain(i,4)*21,i%7?".":"+","steel",2);
  stroke([[35,27],[77,17],[81,17],[115,29],[138,22],[170,29]],"slate");
  stroke([[19,28],[67,24],[91,29],[135,26],[175,32]],"pine");
  // Cedars at the ridge have no internal detail. The two framing trees
  // carry just the outer silver edge, a dark return and a few needles.
  function cedar(x,y,w,c,lean) {
    const s=x<110?1:-1;
    for(let j=y;j>=0;j--){
      const u=x+R((y-j)*lean),r=R(w*(.63+.37*(j/y)+.72*(j/y)**12));
      fill(u-r,j,2*r+1,1);
      put(u+s*r,j,"|",T(c,.86+.16*cos(j*.12)));
      if(w>=3)put(u-s*r,j,"|",T(c,.48));
      if(w>=4&&j%18<9)put(u+s*(r-2),j,"|",T(c,.48));
    }
    if(w<3)return;
    for(let i=0;i<4;i++){
      const side=i%2?-s:s, p=R(y-6),len=(i+1)*w;
      stroke([[x+side*i,p],[x+side*R(len*.56),y-1],[x+side*len,y+1]],T(c,i>1?.81:.57));
    }
    for(let i=0;i<3;i++){
      const j=R(y*.51)-i*13+R((grain(x,i)-.5)*9), a=x+R((y-j)*lean)+s*w;
      stroke([[a,j],[a+7*s,j-7],[a+18*s,j-9],[a+23*s,j-13]],T(c,.8));
      for(let t=0;t<5;t++){
        const q=a+s*(17+t*3),v=j-10-R(t*.6+grain(x,t)*2);
        line(q,v,q+s*(3+t),v+3,T("jade",.7+.1*t));
        text(q-6,v+t%2,"------",T("leaf",.71));
      }
    }
  }
  for(let i=0;i<21;i++){
    const x=i*10+R(grain(i,11)*5);
    if(x<83||x>139)cedar(x,39+R(grain(i,8)*6),1,"pine",.04*sin(i));
  }
  for(const [x,y,w,d] of [[57,47,2,-.06],[155,49,2,.07],[29,54,3,.08],[172,56,4,-.09],[71,44,2,-.08],[143,45,2,-.03]])
    cedar(x,y,w,"jade",d);
  // On the far bank only a few strips of the old lantern shrine are lit.
  for(const s of [-1,1]){
    line(111+s*6,27,111+s*19,32,"steel");
    line(111+s*7,27,111+s*16,31,"jade");
    line(111+s*11,33,111+s*11,40,"wood");
    line(111+s*10,33,111+s*10,40,"bark");
    for(let i=1;i<=3;i++)line(111+s*2*i,28,111+s*4*i,32,"pine");
    text(109+s*8,36,"|||","oak",1);
    line(111+s*9,38,111+s*17,38,"oak");
    for(let i=10;i<18;i+=3)put(111+s*i,39,"|","wood");
  }
  text(103,27,"<===============>","ice");
  text(91,32,"\\_____________________________________/","steel");
  text(94,33,"=".repeat(35),"wood");
  stamp(104,34,["=== |\\|/| ===","||| | * | |||","||| | | | |||","=== | | | ==="],"oak");
  for(let i=0;i<3;i++)text(97-i*2,39+i,"=".repeat(29+i*4),T("steel",1-i*.2));
  // Shallow S-bend. The rear stones compress towards the foot of the shrine.
  for(let j=0;j<30;j++){
    const v=j/29,x=111+R(19*sin(v*6.13)-36*v),w=R(5+30*v);
    for(const s of [-1,1]){
      text(x+s*w-2,j+42,"----",s>0?"jade":"slate");
      if(j%3===1)text(x+s*(w+9),j+42,"---","pine");
    }
    if([1,3,6,10,15,21,28].includes(j)){
      text(x-w+3,42+j,"_".repeat(2*w-6),T("steel",.63+.22*v));
      text(x-w+7,43+j,"-".repeat(w-3),"slate");
      put(x,42+j,"|","night");
    }
  }
  for(const [x,y] of [[85,48],[150,53],[117,64]]){
    line(x,y-6,x,y,"steel");
    stamp(x-4,y-9,["   .^.   "," _/___\\_ ","  |:::|  ","  |:::|  ","  '==='  "],["steel","jade","wood","wood","steel"]);
    for(const j of [y-7,y-6])text(x-1,j,"*#*","light",1);
    text(x-4,y,"/_______\\","slate");
  }
  for(const [x,y,w,d] of [[44,59,4,-.12],[161,62,4,.13],[12,67,7,.11],[193,71,8,-.17]])
    cedar(x,y,w,"steel",d);
  for(const [x,y] of [[18,65],[38,57],[133,64],[152,69],[67,48],[182,58],[49,69],[169,52]]){
    for(let i=-2;i<=2;i++){
      const h=R(3+grain(i,x)*4);
      line(x,y,x+i*3,y-h,T(i>0?"jade":"leaf",.64+.11*i));
    }
  }
  for(let i=0;i<25;i++) {
    const x=R(30+grain(i,12)*142),y=R(32+grain(i,14)*28);
    if(abs(x-104)>30)put(x,y,i%3?"'":"*",i%2?"light":"mint",2);
  }
  motes(9,"mint","'.",-.47);
}

function chamber({put,text,line,stroke,stamp,fill,tone:T,round:R,box,disc,sprig,mist}) {
  // Seen low over the tea table. The left-hand panel slides towards the
  // bedding alcove. All light outside is filtered by closed paper screens.
  const beam=T("wood",.87);
  for(const y of [0,6,9,42,44]){
    const x=53, side=R((y-28)*.61);
    line(0,y+side,x,y,"bark");
    text(x,y,"=".repeat(147),y===9||y===42?beam:"bark");
  }
  for(let i=0;i<6;i++)line(51+i*31,6,32+i*36,-2,"bark");
  for(let i=-4;i<6;i++){
    const a=88+i*21;
    line(a,45,88+i*57,72,T("wood",.73));
  }
  for(const y of [49,57,70])text(0,y,"-".repeat(200),"shade");
  for(const x of [55,101,155]){
    line(x,44,x+R((x-88)*1.59),71,"jade");
  }
  for(const x of [0,19,34,46]){
    const t=R((53-x)*.19);
    line(x,7-t,x,42+t*2,"wood");
    line(x+1,7-t,x+1,42+t*2,"bark");
  }
  for(const y of [15,21,27,33,39])line(0,y+R((y-28)*.61),52,y,T("steel",.64));
  for(const x of [52,94,127,188]){
    fill(x,0,4,44);
    for(let i=0;i<3;i++)line(x+i,0,x+i,44,i===0?"oak":i===1?"bark":"shade");
  }
  for(const y of [13,40])text(58,y,"-".repeat(65),"bark");
  for(const x of [60,91,98,122])line(x,13,x,40,"wood");
  for(const x of [86,101])text(x,27,"(o)","oak");
  stamp(78,14,[".---.","| + |","|/|\\|","|=+=|","| o |","'---'"],"light");
  // Lacquer frame, ink branch and a small seal in the corner.
  box(137,12,43,14,"wood");
  disc(167,17,3,"wine");
  sprig(139,24,21,-9,"rose",.8);
  text(175,23,"[]","red");
  for(let j=3;j>=0;j--) {
    const a=128+(j%2)*2,b=31+3*j;
    const c=["ice","plum","steel","violet"][j];
    if(!j)for(let i=4;i>=0;i--)text(a+i,b-i,"_".repeat(46),i===4?c:T(c,.36));
    stamp(a,b,["/--------------------------------------------\\","(                                           @)","'--------------------------------------------'"],[c,T(c,.74),T(c,.5)]);
    for(const x of [5,7,37,39])put(a+x,b+1,"|",c);
    for(let i=0;i<5;i++)put(a+46+i,b+1-i,"/",T(c,.75));
  }
  // Hanging rice-paper lantern and flame.
  line(48,0,48,13,"wood");
  for(let j=-5;j<=5;j++){
    const r=R(6.8-j*j*.14);
    text(48-r,17+j,"("+"-".repeat(2*r-1)+")",j%2?"wood":"oak");
    if(Math.abs(j)<4)text(46,17+j,j%2?":::::":"=====","light",1);
  }
  text(46,23,"'==='","wood");
  line(48,24,48,27,"oak");
  // Near edges of the zaisu, table leaves and lacquer tea tray.
  for(const x of [30,130]){
    for(let j=0;j<8;j++)text(x-j,52+j,j===0||j===7?"-".repeat(35):"("+ " ".repeat(33)+")",j<5?"jade":"pine");
  }
  for(const x of [57,112]) {
    fill(x,55,4,10);
    line(x,56,x,64,"wood");line(x+3,56,x+3,64,"bark");
  }
  for(let j=0;j<=12;j++){
    const x=69-R(j*1.47),width=47+2*j;
    text(x,46+j,j===0||j===12?"_".repeat(width):"/"+" ".repeat(width-2)+"\\",j===12?"oak":"wood");
  }
  text(51,59,"=".repeat(71),"bark");
  text(51,60,"-".repeat(71),"wood");
  stamp(70,49,["  _____________________  "," /                    /  ","/____________________/   "],"jade");
  stamp(74,44,["    .-.   ","  ./(*)\\.  "," /=======\\7","(         )"," '\\_____/' "],"ice");
  for(const x of [67,88])stamp(x,48,[".---.","\\___/"],"oak");
  stamp(101,50,["  .----------."," / -----    /","/______.o._/"],"steel");
  line(111,49,108,51,"oak","/");
  mist(77,43,8);
}
