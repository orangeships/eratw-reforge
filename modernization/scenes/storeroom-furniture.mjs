// Sections of timber and fabric are opaque, including the uninked folds.
// y is the supporting surface for loose props. The lamp and shelf take a top y.
export function storeKit(k, vx, trim="wood", dusk="slate") {
  const {put:P,text:S,fill:F,stamp:D,line:L,tone:T,blend:M,windowSpan}=k;
  const {round:R,abs,sin,cos,PI}=Math;
  const ash=M(trim,"steel",.38), gold=M("oak","light",.38);
  const light=x=>.64+.35*cos((x-vx)*.021);
  function beam(x,y,w,c=ash) {
    S(x,y,"_".repeat(w),T(c,1.12));
    S(x,y+1,"=".repeat(w),T(c,.74));
    S(x,y+2,"-".repeat(w),T(c,.39));
    for(const a of [x+1,x+w-3])S(a,y+1,"[]",c);
  }
  function post(x,y,h,c=ash,w=4) {
    for(let i=0;i<w;i++)for(let j=0;j<h;j++) {
      const rim=i===0||i===w-1;
      P(x+i,y+j,rim?"|":(j+i*3)%13<8?":":"'",T(c,i===0?1:i===1?.72:i===w-1?.59:.37));
    }
    S(x-1,y+h-2,"["+"=".repeat(w)+"]",T(c,.82));
    S(x,y+h-1,"_".repeat(w),T(c,.6));
  }
  function room(l=23,r=178,foot=46,top=8) {
    // Floor seams and the returns of both walls meet at (vx,28).
    for(let x=l;x<=r;x++){
      const u=(x-l)%11;
      for(let y=top;y<foot;y++) {
        const h=sin(x*.055+y*.1);
        if(u===0||u===1||u===8&&h>0||u===6&&h>.7)
          P(x,y,u===0?"|":":",T(ash,(u===0?.52:.31)*light(x)));
      }
    }
    for(const x of [l,r]){
      const side=x<vx?-1:1;
      for(let y=top;y<=foot;y+=6)L(x,y,x+side*50,y+R(50*(y-28)/abs(x-vx)),T(ash,.31));
      for(const d of [17,0]){
        const b=R(d*(foot-28)/abs(x-vx)),a=R(d*(28-top)/abs(x-vx));
        post(x+side*d-2,top-a,foot-top+a+b+1,T(ash,d?.52:.76));
      }
      for(let j=0;j<3;j++)L(x,foot+j-2,x+side*50,foot+j-2+R(50*(foot-28)/abs(x-vx)),T(ash,.6-j*.13));
    }
    for(let x=l+14;x<r;x+=24)L(x,top,vx+(x-vx)*1.55,-3,T(ash,.47));
    beam(l,top-2,r-l,T(ash,.73));
    beam(l,foot-2,r-l,T(ash,.53));
    for(let j=1;j<=4;j++)S(0,j,"-".repeat(200),T(ash,[0,.24,.45,.16,.26][j]));
    for(let i=-8;i<=8;i++){
      const a=vx+i*13;
      for(let y=foot+1;y<72;y++){
        const b=vx+R((a-vx)*(y-28)/(foot-28)),s=abs(a-vx)/(foot-28);
        P(b,y,s<.38?"|":a<vx?"/":"\\",T(dusk,.94*light(a)));
        if((i*17+y+120)%19<4)P(b+4,y,"'",T(ash,.79));
        if((y+i*7+99)%29===0)S(b,y,"-".repeat(R(12*(y-28)/(foot-28))),T(dusk,.64));
      }
    }
  }
  function window(x,y,w,h,moon=true) {
    F(x,y,w,h);
    for(let i=0;i<w;i++){
      const a=R(h*.64+1.65*sin(i*.16)+.94*cos(i*.28));
      for(let j=a;j<h;j++)P(x+i,y+j,j===a?"_":j===a+1?":":".",T("steel",.68-(j-a)*.07));
    }
    for(let i=2;i<w;i+=9)P(x+i,y+1+(i*5)%4,".","ice",2);
    // Moon behind the lattice. A cutout facing the ridge leaves a slender crescent.
    if(moon)D(x+10,y+4,[" .**    ","(*      ","(**     "," '****-'"],"ice");
    for(const [u,d] of [[w-5,-1],[3,1]]){
      const a=x+u;
      L(a,y+h-1,a-d*2,y+2,"jade");
      for(const v of [5,9]) {
        L(a,y+v,a+d*6,y+v-3,T("jade",.85));
        L(a+3*d,y+v-1,a+d*7,y+v,"jade");
      }
    }
    if(h>18)for(let i=0;i<w;i+=3) {
      const j=h-4+i%2;
      S(x+i,y+j,"~-",T("jade",.84),3);
      if(i%4===0)S(x+i,y+j+1,"--",T("steel",.76),3);
    }
    for(let j=0;j<h;j++)windowSpan(x,y+j,w);
    for(const a of [x-2,x+w])post(a,y-1,h+2,"steel",2);
    for(let a=x+8;a<x+w-2;a+=9)L(a,y,a,y+h-1,"slate");
    S(x,y+3,"-".repeat(w),"steel");
    beam(x-3,y+h-1,w+6,"steel");
    S(x-2,y-1,"=".repeat(w+4),ash);
  }
  function lamp(x,y,c="oak") {
    L(x,0,x,y+1,ash);S(x-1,y-1,"(o)",c);
    for(let j=0;j<10;j++){
      const r=[4,5,6,7,7,7,7,6,5,4][j];
      for(let i=-r;i<=r;i++){
        const edge=abs(i)===r,cap=j===0||j===9;
        const ch=cap?"=":edge?j<3?i<0?"/":"\\":j>6?i<0?"\\":"/":"|":j===3||j===6?"-":abs(i)<3?"#":abs(i)===4?":":"*";
        P(x+i,y+j,ch,cap?trim:edge?c:M(c,"light",1-abs(i)/r),!edge&&!cap&&j!==3&&j!==6?1:0);
      }
    }
    D(x-1,y+10,[" V "," | "," v "],c);
  }
  function rack(x,y,w,heights,c=ash){
    const h=heights.reduce((a,b)=>a+b+3,3);
    F(x,y,w,h);
    for(let a=x+5;a<x+w-3;a+=8)L(a,y,a,y+h-1,T(c,.23));
    for(const a of [x,x+w-4])post(a,y,h,c);
    let base=y;
    beam(x-2,base,w+4,c);
    return heights.map(n=>{
      base+=n+3;
      beam(x-1,base,w+2,c);
      return base;
    });
  }
  function chest(x,y,w,h,c=trim,dx=x<vx?5:-5) {
    const b=y-h, s=Math.sign(dx), side=x+(s>0?w-1:0);
    for(let j=3;j>=0;j--){
      const a=R(j*dx/3);
      S(x+a,b-j,(j===3?"_":j===1?"-":".").repeat(w),T(c,j===3?1.12:.62));
      for(const u of [0,4,w-5,w-1])P(x+u+a,b-j,s>0?"/":"\\",T(c,1.1));
    }
    for(let i=1;i<=abs(dx);i++){
      const a=side+s*i,d=R(3*i/abs(dx));
      for(let j=0;j<h;j++)P(a,b-d+j,j===0||j===3||j===h-1?"-":i===abs(dx)?"|":":",T(c,j===0?.92:.44));
    }
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const rim=i===0||i===w-1,batten=i===4||i===w-5;
      const join=j===0||j===3||j===h-1;
      const grain=(j===1||j%4===2)&&(i+j*3)%15<10;
      const gleam=i<9||i>w-11||j<3;
      const ch=rim?"|":batten?join?"+":"|":join?j===3?"=":"_":grain?"-":gleam?(i%3===0?":":"."):j%4===0?".":" ";
      P(x+i,b+j,ch,T(c,(rim||batten?1.04:join?1.13:grain?.65:.58)*(1+.16*cos(i*3/w)-j*.013)));
    }
    for(const u of [x+2,x+w-3]){
      L(u,b,u,y-1,"slate");
      for(const v of [b+1,b+h-2])P(u,v,"o","steel");
    }
    D(x+R(w/2)-3,b+2,[".---.","| O |","'---'"],[gold,"light","oak"]);
    if(w>30)S(x+R(w/2)-3,b+6,"\\___/",T("steel",1.05));
    S(x,y,"-".repeat(w),T(c,.57));
    for(const a of [x+2,x+w-6])S(a,y+1,"[__]",T(c,.7));
  }
  function caseBox(x,y,w,h,c=trim) {
    F(x,y-h,w,h);
    for(let j=1;j<h;j++) {
      S(x,y-j,"|:",T(c,.84));P(x+w-1,y-j,"|",T(c,.64));
      if(j===h-2||j===1)S(x+2,y-j,"-".repeat(w-3),T(c,.73));
    }
    for(let i=3;i<w-1;i++){
      if(i%7===0)F(x+i,y-h+3,1,h-5,":",T(c,.58));
      if(i<w/3)P(x+i,y-2,".",T(c,.84));
    }
    S(x-1,y-h,"["+"=".repeat(w)+"]",c);
    S(x+R(w/2)-2,y-h+1,"[o]",gold);
    S(x,y-1,"\\"+"-".repeat(w-2)+"/",c);
  }
  function jar(x,y,r,c="steel",lid="wood",label=false) {
    // Lip, tied fabric cover, shoulder, belly and foot share a profile.
    const h=R(r*(label?1.19:1.11)),neck=R(r*(label?.43:.53));
    let prev=neck;
    for(let j=0;j<h;j++){
      const t=j/h;
      const a=R(r*(.53+.47*sin(PI*t)**.6)),delta=a-prev;
      for(let i=-a;i<=a;i++){
        const u=i/a,lit=Math.exp(-((u+.54)**2)/.105);
        const edge=abs(i)===a;
        let ch=edge?(delta===0?"|":(delta>0)===(i<0)?"/":"\\"):j===h-1?"_":
          t<.36&&lit>.63?"'":lit>.84?":":u>.35&&u<.85?".":" ";
        if((j===1||j===h-2)&&!edge)ch="-";
        P(x+i,y-h+j,ch,T(c,(edge?1.06:lit>.63?1.52:.79)*(1.05-t*.31)));
      }
      prev=a;
    }
    S(x-neck,y-h-2,"."+"-".repeat(neck*2-1)+".",T(lid,1.2));
    S(x-neck-1,y-h-1,"/"+"'".repeat(neck*2+1)+"\\",lid);
    S(x-neck-1,y-h,"=".repeat(neck*2+3),gold);
    if(r>=8)S(x-neck-1,y-h+1," " + "~".repeat(neck*2+1),T(lid,1.2));
    if(r>=10){
      const band=y-h+3;
      S(x-r+2,band,"~".repeat(2*r-3),gold);
      D(x+R(r*.5)-2,band,["8@8","/ \\","  |"],"oak");
    }
    if(label)D(x-2,y-h+R(h*.3),[".---.","| * |","| : |","'---'"],[gold,"light",gold,"oak"]);
  }
  function books(x,y,w,n,c=ash) {
    for(let i=0;i<n;i++){
      const u=x+[0,2,1,3][i%4],l=w-[0,3,2,5][i%4];
      S(u,y-1-i*2,"("+"-".repeat(l-2)+")",T("pearl",.71-i*.045));
      S(u-1,y-2-i*2,"_".repeat(l+2),i%2?c:"steel");
    }
  }
  function ladder(x,y,dx,h) {
    for(let j=2;j<h-1;j+=5){
      const u=x+R(dx*j/h);
      S(u,y-j,"=".repeat(14),T("oak",.83));
      S(u,y-j+1,"-".repeat(14),"bark");
    }
    for(const a of [x,x+13])for(let i=0;i<3;i++)L(a+i,y,a+i+dx,y-h,[ash,"oak","bark"][i]);
  }
  function bedding(x,y,w,c) {
    for(let j=0;j<16;j++){
      const u=x-R(j*.57), l=w+R(j*1.42);
      S(u,y+j,(j<4?".":" ").repeat(l),T("steel",.94));
      P(u,y+j,"/","ice");P(u+l-1,y+j,"\\","steel");
      if(j===0||j===14||j===15)S(u,y+j,(j===14?"=":"_").repeat(l),T("steel",j===15?.65:1.13));
      if(j>4&&j<14){
        const t=j-5;
        for(let i=1;i<l-1;i++){
          const fold=sin(i*.26+t*.24)+.4*cos(.17*i);
          const ch=t<2?"=":i<4||i>l-6?":":fold>.8?":":fold<-.67?".":t%3===0?"-":" ";
          P(u+i,y+j,ch,T(t===0?"ice":M(c,"ice",.35),t<2?.88:.85+.24*fold));
        }
        if(t>2&&t<6)S(u+R(l*.5)-2,y+j,[". ^ .","< + >","' v '"][t-3],"mint");
      }
    }
    for(const u of [x-1,x+w-9])D(u,y+8,[". ^ .","< o >","' v '"],c);
    D(x+R(w*.5)-10,y-1,["  .----------------.  "," /  '          '    \\ ","(____.----------.____)"," '------------------' "],["steel","ice","ice","steel"]);
  }
  return {room,window,beam,post,rack,lamp,chest,caseBox,jar,books,ladder,bedding,ash,gold};
}
