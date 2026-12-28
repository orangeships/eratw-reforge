// Roof and blossom construction, shared by the distant palace and foreground gardens.
const {abs,round:R,sin,cos,max,min,PI,sqrt}=Math;
export function park(k){
  const {put:P,text:S,fill:F,stamp:D,line:L,stroke:U,tone:T,blend:M,field:q,grain:g}=k;
  function roof(x,y,a,b,h,c="slate",d=1,finial=false){
    let prev=a;
    for(let j=0;j<=h;j++){
      const t=j/h,r=R(a+(b-a)*t**1.6);
      for(let i=-r;i<=r;i++){
        const u=abs(i),rim=u===r||u>prev;
        const ch=u===r?i<0?"/":"\\":rim?"_":i%3===0?"|":j%2===0?":":"'";
        P(x+i,y+j,ch,rim?T("ice",d*(.93-.3*t)):T(c,d*(1.43-t*.86)*(i%3===0?1.17:.69)*(i<0?1:.87)));
      }
      prev=r;
    }
    for(let i=-b;i<=b;i++){
      const z=y+h-R(min(3,h*.25)*(i/b)**8);
      P(x+i,z,i%2?"o":"=",T(c,1.45*d));
      P(x+i,z+1,"=",T("wood",1.04*d));
      P(x+i,z+2,i%5===0?"V":"'",T("wood",(i%5?.62:1.23)*d));
      for(let u=z+3;u<=y+h;u++)P(x+i,u," ","shade");
    }
    S(x-a-2,y-1,"{"+"=".repeat(2*a+3)+"}",T(c,d*1.54));
    S(x-a-1,y-2,"_".repeat(2*a+3),T("ice",d));
    if(finial)for(const side of [-1,1])D(x+side*(a+2)-2,y-4,["  .  ",side<0?" /|  ":"  |\\ ","/ o \\","  V  "],[T(c,d),T("ice",d),T("steel",d),T("wood",d)]);
  }
  function paper(x,y,w,h,d=1,lattice=5,col="oak",mod=0){
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const vx=i===w-1||i%lattice===0,vy=j===h-1||j%3===0;
      const shadow=(i/w-.52)**2*1.3+abs(j/h-.5)*.35;
      const f=d*(1.06-shadow+.11*q(i/4,j/4,14));
      const ch=vx?vy?"+":"|":vy?"-":f>.56?"#":f>.38?"*":":";
      P(x+i,y+j,ch,vx||vy?T("bark",.47+d*.51):T(col,f),!vx&&!vy&&(i+j*17+mod)%19===0&&f>.65?1:0);
    }
  }
  function pavilion(x,y,r,h,c="slate",d=1,style=0){
    const he=R(h*.5),pediment=y-h+he,w=r-5;
    F(x-w,pediment,w*2+1,y-pediment);
    for(let i=-w;i<=w;i++){
      if(i%3===0)for(let j=pediment+2;j<y-1;j++)P(x+i,j,":",T("bark",d*.51));
    }
    const cap=pediment+3,height=y-cap-2,bay=R((w-3)/3);
    for(const s of [-1,1])for(const b of [0,1,2]){
      const a=s<0?x-(b+1)*bay:x+b*bay;
      if(style===1&&b===0)continue;
      paper(a,cap,bay+1,height,d*(b===0?1.04:b===1?.73:.46),5,style===2?"mint":"oak",a);
    }
    for(const i of [-w+1,-bay*2,-bay,0,bay,2*bay,w-1]){
      if(!i&&style===1)continue;
      F(x+i,cap,2,height+2,"|",T("bark",.77*d));F(x+i,cap,1,height+2,"|",T("wood",d));
      S(x+i-1,y-2,"[==]",T("steel",.86*d));
    }
    S(x-w-2,y-2,"=".repeat(w*2+5),T("wood",1.14*d));
    S(x-w-2,y-1,"-".repeat(w*2+5),T("steel",.74*d));
    S(x-w,y,"_".repeat(w*2+1),T("slate",d));
    roof(x,y-h,R(r*.46),r,he,c,d,h>19);
    if(h>22){
      for(let j=0;j<5;j++){
        const a=R(4+j*j*.52);
        S(x-a,pediment-7+j," ".repeat(2*a+1),"shade");
        P(x-a,pediment-7+j,"/",T("ice",d));P(x+a,pediment-7+j,"\\",T("ice",d));
        if(j>0)S(x-2,pediment-7+j,j===1?" ___ ":"|:|:|",T("wood",d));
      }
      S(x-4,pediment-8,"_".repeat(9),T("ice",d));
      S(x-13,pediment-2,"=".repeat(27),T("wood",d));
    }
  }
  function lantern(x,y,c="steel",d=1){
    D(x-8,y-15,["       ()       ","      /__\\      ","       ||       ","     ./--\\.     ","  __/======\\__  "," /____________\\ ","    |:    :|    ","    |:    :|    ","    |:    :|    ","   (========)   ","      |:.|      ","      |:.|      ","      |:.|      ","    __|::|__    ","   /________\\   "],
      [T(c,d),T(c,1.08*d),T(c,d),T(c,1.2*d),T(c,d),T(c,1.2*d),T(c,.85*d),T(c,d),T(c,.85*d),T(c,1.05*d),T(c,.85*d),T(c,.7*d),T(c,.66*d),T(c,d),T(c,.79*d)]);
    for(let j=0;j<3;j++)S(x-2,y-9+j,j===1?"####":"*##*",T(j===1?"light":"oak",d),1);
  }
  // The branch strip is tapered along a polyline; a second, irregular edge
  // follows the wood. It keeps an uninterrupted silhouette even on a diagonal.
  function bough(nodes,c="bark",power=1){
    const bark=new Map();
    for(let n=1;n<nodes.length;n++){
      const [x0,y0,r0]=nodes[n-1],[x1,y1,r1]=nodes[n];
      const dx=x1-x0,dy=(y1-y0)*1.66,w=max(r0,r1)+1;
      const u=abs(dx),v=abs(dy);
      if(!r0&&!r1){L(x0,y0,x1,y1,T(c,power));continue;}
      const ch=u>2.5*v?"_":v>2.2*u?"|":dx*dy<0?"/":"\\";
      for(let y=R(min(y0,y1)-w*.6);y<=max(y0,y1)+w*.6;y++)for(let x=min(x0,x1)-w;x<=max(x0,x1)+w;x++){
        const t=min(1,max(0,((x-x0)*dx+(y-y0)*1.66*dy)/(dx*dx+dy*dy||1)));
        const r=max(.8,r0+t*(r1-r0)),bx=x-x0-t*dx,by=(y-y0)*1.66-t*dy;
        const dist=Math.hypot(bx,by);
        if(dist>r)continue;
        const old=bark.get(x+y*200);
        if(!old||old.delta<r-dist)bark.set(x+y*200,{x,y,ch,r,delta:r-dist,a:(bx*.73+by*.64)/r});
      }
    }
    for(const {x,y,ch,r,delta,a} of bark.values()){
      const flute=q(x/2.4,y/8,22),lit=.69-a*.39+flute*.23,rim=delta<.88;
      const mark=rim?ch:a<-.39&&flute>.47?ch:a<-.22||flute>.63?":":a>.47?" ":".";
      P(x,y,mark,T(c,power*(rim?(1.06-.32*a):lit*.87)));
    }
  }
  function cloudlet(x,y,w,h,seed,d=1,spring=true){
    // Small branch-side groups, not a uniform crown. Recesses are continuous.
    const leaf=spring?"rose":"jade",low=spring?"plum":"pine",high=spring?"pearl":"leaf";
    for(let j=-h;j<=h;j++)for(let i=-w;i<=w;i++){
      const u=i/w,v=j/h,s=q(i/5,j/2.5,seed);
      const shape=u*u+(v+.09*sin(u*7))**2;
      const level=1-shape+(s-.48)*.83;
      if(level<.06)continue;
      const petal=q(i/2.4,j/1.7,seed+1);
      const a=.22+.4*s+.29*petal-.31*v-.12*u;
      const ch=spring?(a>.98?"*":a>.84&&petal>.53?"o":a>.71?"*":a>.52?":":a>.38?".":" "):
        (a>.91&&petal>.57?"^":a>.81?u<0?"/":"\\":a>.61?"-":a>.33?".":" ");
      if(ch===" "&&level<.22)continue;
      const ink=a>.94?M(leaf,high,(a-.94)*2):M(low,leaf,(a-.48)*1.7);
      P(x+i,y+j,ch,T(ink,d*(.26+.61*a)));
    }
  }
  function spray(x,y,r,side,seed,d=.8,spring=true){
    const set=seed%3===0?[[0,0,.68],[.64,-.18,.55],[.96,.13,.34],[-.32,.22,.45]]:
      seed%3===1?[[0,0,.63],[.5,.21,.51],[-.25,.26,.43],[-.53,-.04,.42]]:
      [[0,0,.73],[.53,-.23,.45],[.73,.1,.46],[-.48,.25,.43]];
    for(const [u,v,w] of set)cloudlet(x+side*R(u*r),y+R(v*r),R(w*r),max(2,R(w*r*.48)),seed+R(w*191),d*(1-.38*v),spring);
  }
  function tree(x,y,h,side,seed,d=.78,spring=true){
    const convert=([a,b,r])=>[x+side*R(a*h),y-R(b*h),R(r*h)];
    const treeInk=spring?M("bark","steel",.3):"bark";
    const branch=points=>bough(points.map(convert),treeInk,d*.92);
    branch([[0,0,.13],[.06,.07,.09],[.04,.29,.074],[.18,.45,.053],[.11,.67,.04],[.31,.92,.006]]);
    branch([[.1,.36,.062],[-.25,.6,.025],[-.35,.84,0]]);
    branch([[.09,.29,.047],[.41,.53,.034],[.72,.54,.01],[1,.68,0]]);
    branch([[.34,.48,.033],[.46,.74,.011],[.77,.79,0]]);
    branch([[.04,.14,.042],[-.19,.06,.024],[-.31,0,0]]);
    branch([[.04,.14,.05],[.23,.04,.025],[.58,-.02,0]]);
    for(const [a,b,w,z] of [[-.36,.8,.49,0],[.17,.9,.52,1],[.61,.78,.36,2],[.93,.64,.35,3],[.03,.64,.36,4],[-.25,.52,.35,5]]){
      const [u,v,r]=convert([a,b,w]);
      spray(u,v,r,side,seed+z,d*(.87+.18*b),spring);
    }
  }
  return {roof,paper,pavilion,lantern,bough,cloudlet,spray,tree};
}
