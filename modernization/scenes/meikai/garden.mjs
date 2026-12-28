import { terrain } from "./terrain.mjs";
import { park } from "./park.mjs";

const {round:R,abs,sin,cos,floor,PI,min,max}=Math;
export function garden(n,k){
  const {put:P,text:S,fill:F,stamp:D,line:L,stroke:U,tone:T,blend:M,field:q,grain:g}=k;
  const {heavens,disk,water,ridge,earth,shine,stone,grasses,spirit}=terrain(k);
  const {roof,pavilion,paper,tree,bough,cloudlet,spray,lantern}=park(k);
  function wall(x,y,w,h,c="steel",d=1){
    F(x,y-h,w,h);
    for(let i=0;i<w;i++)for(let j=1;j<h;j++){
      const a=i%26;const post=a===0||a===25;
      const ink=post?"wood":j===h-1?"steel":c;
      const ch=post?"|":j===h-1?"=":j===h-2?"-":".";
      P(x+i,y-h+j,ch,T(ink,d*(post?.77:.34+j*.025)));
    }
    S(x-1,y-h-1,"_".repeat(w+2),T("steel",.87*d));
    S(x-1,y-h,"o=".repeat(R((w+2)/2)),T("slate",.94*d));
  }
  function steps(x,y,span,h,shift){
    // Inner and outer coping edges, and their shadow, share the rising vanishing point.
    const pos=(j,d)=>R(x+shift*j/h+d*(span+.84*j));
    for(let j=0;j<=h;j++){
      const a=pos(j,-1),b=pos(j,1);
      const v=j/h,level=floor(31/(1+v*1.5)),next=floor(31/(1+(j+1)/h*1.5));
      const edge=level!==next;
      const f=1-.44*v;
      for(let i=a;i<=b;i++){
        const t=(i-a)/(b-a),joint=abs(t-.27*(level%2?.88:1.5))<.38/(b-a);
        const c=edge?"steel":joint?"slate":"slate";
        const ch=edge?"_":joint?"|":q(i/16,j/2,11)>.7?".":" ";
        P(i,y+j,ch,T(c,(edge?.95:.64)*f*(.71+.53*t)));
      }
      for(const d of [-1,1]){
        const a=pos(j,d),w=R(3+v*7);
        for(let i=0;i<w;i++){
          P(a+i*d,y+j,i===0||i===w-1?d<0?"/":"\\":i===2?"|":":",T("steel",i===0?f*1.25:i===w-1?f*.87:f*.42));
        }
      }
    }
    for(const j of [2,9,19,37]){
      for(const side of [-1,1]){
        const w=R(1+j*.066),cx=pos(j,side)+side*R(2+j*.07),cy=y+j;
        F(cx-w,cy-2*w-1,2*w+1,2*w+1,":","slate");
        F(cx-w,cy-2*w-1,1,2*w+1,"|","steel");
        F(cx+w,cy-2*w-1,1,2*w+1,"|","slate");
        S(cx-w-1,cy-2*w-2,"["+"=".repeat(2*w+1)+"]","ice");
        S(cx-w,cy,"_".repeat(2*w+1),"steel");
      }
    }
  }
  function bridge(x,y,r,h,c="wood",d=1){
    const b=i=>y-R(h*(1-(i/r)**2));
    let prev;
    for(let i=-r;i<=r;i++){
      const a=x+i,v=b(i);
      for(let j=0;j<6;j++)P(a,v+j,j===0||j===4?"_":j===1?"=":j===5?"-":i%6===0?"|":".",T(j===0?"oak":c,(j===0||j===1?1:.67)*d));
      for(let j=0;j<2;j++){
        const z=v-5+j*3;
        P(a,z,v===prev?"=":i>0?"\\":"/",T(j?"wood":"oak",d));
        P(a,z+1,v===prev?"-":"|",T(c,d*.84));
      }
      if(i%8===0){
        F(a-1,v-6,2,6,"|",T(c,d));S(a-1,v-7,"[]",T("oak",d));
      }
      prev=v;
    }
    for(const side of [-1,1]){
      const a=x+side*r;
      F(a-2,y-8,4,14,"|",T(c,d));
      S(a-3,y-9,"[====]",T("oak",d));
      S(a-2,y-10,"(oo)",T("steel",d));S(a-2,y+5,"____",T("wood",d));
    }
  }
  function gate(){
    const x=114;
    wall(0,33,200,7,"slate",.73);
    for(const side of [-1,1]){
      const a=x+side*21;
      F(a-2,15,5,17,"|","bark");
      F(a-2,15,1,17,"|","oak");
      F(a+1,15,1,17,":","shade");
      S(a-3,30,"[=====]","steel");S(a-3,31,"/_____\\","slate");
    }
    F(x-18,14,37,19);
    paper(x-18,19,18,14,.95,5,"oak");paper(x+1,19,18,14,.82,5,"oak",3);
    for(let j=0;j<13;j++){
      const a=R(8-5*j/13);
      S(x-a,20+j," ".repeat(2*a+1),"night");
      if(j>7&&j%2===0)S(x-a+1,20+j,"_".repeat(2*a-1),T("steel",.76));
      P(x-a,20+j,"|","wood");P(x+a,20+j,"|","wood");
    }
    S(x-26,18,"=".repeat(53),"wood");S(x-25,19,"-".repeat(51),"oak");
    roof(x,7,16,35,9,"slate",1,true);
    D(x-5,16,[" .-------. "," | .:*:. | "," '-------' "],["wood","light","oak"]);
    for(const a of [x-28,x+28]){
      L(a,18,a,21,"oak");
      D(a-3,21,[" .===. ","(     )","(     )"," '===' ","   v   "],["wood","rose","rose","wood","oak"]);
      S(a-2,22,"*###*","light",1);S(a-2,23,"*###*","oak",1);
    }
    S(x-29,33,"-".repeat(59),"ice");
  }
  function sacredTree(){
    // Several tonal planes of blossom. Gaps between them show the fan of boughs.
    const crown=(x,y,w,h,s,d)=>cloudlet(x,y,w,h,s,d,true);
    for(const [x,y,w,h,s] of [
      [30,16,30,10,44],[61,18,22,9,33],[86,15,23,10,15],[109,20,26,10,29],
      [148,11,14,5,7],[133,17,22,6,71],[133,26,18,5,62],[15,28,23,5,41],
    ])crown(x,y,w,h,s,.58);
    // Draw the entire tree as one silhouette before marking the folds. Radius
    // is in character widths. It tapers continuously into the six hairline tips.
    const bark=new Map(),wood=M("wood","steel",.36);
    const key=(x,y)=>x+y*200;
    function limb(nodes){
      for(let n=1;n<nodes.length;n++){
        const [x,y,w]=nodes[n-1],[u,v,z]=nodes[n],a=u-x,b=(v-y)*1.667,k=a*a+b*b;
        const r=Math.ceil(max(w,z));
        for(let Y=Math.floor(min(y,v)-r*.6);Y<=max(y,v)+r*.6;Y++){
          for(let X=min(x,u)-r;X<=max(x,u)+r;X++){
            const t=max(0,min(1,((X-x)*a+(Y-y)*1.667*b)/k)),rr=max(.65,w+t*(z-w));
            const dx=X-x-t*a,dy=(Y-y)*1.667-t*b,dist=Math.hypot(dx,dy);
            if(dist>rr)continue;
            const id=key(X,Y),prior=bark.get(id);
            if(prior&&prior.depth>=rr-dist)continue;
            bark.set(id,{x:X,y:Y,depth:rr-dist,d:(dx-.72*dy)/rr,rr});
          }
        }
      }
    }
    limb([[80,51,12],[85,44,11],[84,36,10],[77,29,8],[68,25,6],[54,23,4],[41,16,2],[30,11,.5]]);
    limb([[82,34,7],[94,29,6],[113,26,4],[121,21,2.5],[139,18,1.2],[150,12,.6]]);
    limb([[92,30,5],[111,32,2.5],[132,29,1.4],[142,32,.5]]);
    limb([[109,27,3.5],[112,21,2.4],[108,14,1.5],[113,9,.5]]);
    limb([[79,30,5],[82,23,4],[92,18,3],[95,11,1.5],[104,5,.6]]);
    limb([[79,32,3.5],[77,21,2],[69,16,1.5],[71,7,.6]]);
    limb([[67,25,4],[59,19,2.2],[59,14,1],[53,10,.6]]);
    limb([[56,23,3],[40,25,2.3],[28,22,1],[12,24,.5]]);
    limb([[39,25,1.6],[30,30,1],[22,31,.45]]);
    limb([[79,50,9],[65,53,5],[48,52,2.8],[35,55,.5]]);
    limb([[77,51,8],[67,56,5],[55,58,3],[47,62,1.1],[40,62,.6]]);
    limb([[77,51,8],[74,58,4],[66,62,1.6],[65,65,.5]]);
    limb([[83,50,8],[91,55,5],[96,60,2],[106,63,.6]]);
    limb([[85,49,7],[102,53,4],[119,52,2],[132,57,.5]]);
    limb([[93,53,3.5],[101,57,2.5],[115,58,.5]]);
    const has=(x,y)=>bark.has(key(x,y));
    for(const {x,y,d,depth,rr} of bark.values()){
      const l=has(x-1,y),r=has(x+1,y),b=has(x,y+1),a=has(x,y-1);
      const bright=!r||!a;
      const major=rr>3;
      const rim=!r||!l||!b||!a;
      let ch;
      if(rim){
        const w=(dx,dy)=>has(x+dx,y+dy)?1:0;
        const gx=2*(w(1,0)-w(-1,0))+w(1,-1)+w(1,1)-w(-1,-1)-w(-1,1);
        const gy=2*(w(0,1)-w(0,-1))+w(-1,1)+w(1,1)-w(-1,-1)-w(1,-1);
        if(!a&&!b)ch=l&&r?'-':'.';
        else if(abs(gy)>1.7*abs(gx))ch=!a?'_':'-';
        else if(abs(gx)>3*abs(gy))ch='|';
        else ch=gx*gy>0?'/':'\\';
      }else{
        const v=(x-(y<38?y-38:0)+R(1.8*sin(y*.28)))*.8;
        ch=depth<1.4&&d>.25?':':!major||y<31||y>52?'.':sin(v)>.86?':':sin(v)>.1?'.':' ';
      }
      P(x,y,ch,T(wood,rim?(bright?1.08:.67):.46+.17*d));
    }
    const grain=(points,d)=>U(points,T(wood,d));
    grain([[48,22],[60,25],[69,26],[78,32],[82,38]],.73);
    grain([[85,35],[96,30],[111,28]],.98);
    grain([[88,34],[96,32],[106,32]],.71);
    grain([[76,33],[78,37],[77,45],[73,50],[62,53],[51,53]],.81);
    grain([[81,43],[80,48],[76,52],[69,55],[59,57]],.95);
    grain([[91,43],[90,48],[95,52],[108,54]],.95);
    grain([[87,46],[86,49],[88,53],[94,57]],.65);
    grain([[82,51],[81,55],[77,59]],.85);
    D(82,43,[" /\\ ","(  )"," \\/ "],[T("wood",.65),T("wood",.8),T("wood",.92)]);
    // Sagging rope, folded paper and a central seal.
    const at=x=>R(37.8+2.2*(1-((x-84)/11.5)**2));
    for(let i=73;i<=95;i++){
      const y=at(i);
      P(i,y-1,"_",T("wood",.79));P(i,y,i%2?"%":"8",T("oak",1-.27*abs(i-84)/11));
      P(i,y+1,"'",T("wood",.54));
    }
    for(const x of [74,79,89,94]){
      const y=at(x)+1;
      D(x-1,y,[" /"," \\"," /"],["pearl","ice","steel"]);
    }
    D(81,36,[" .---. "," | * | "," | : | "," | * | "," '---' "],["pearl","oak","light","oak","wood"]);
    // The nearer groups sit in front of the twigs. No glow or solid fill.
    for(const [x,y,w,h,s,d] of [
      [11,21,16,6,41,.89],[27,17,15,7,18,1],[32,9,21,7,9,.94],
      [11,8,17,7,45,.9],[52,6,21,7,85,.98],[65,13,12,5,8,.87],
      [86,4,26,7,11,1.01],[104,10,16,7,84,.94],[115,7,15,5,83,1.05],
      [130,13,16,6,8,.99],[146,8,12,4,6,.89],[152,16,13,6,16,.97],
      [138,23,15,5,9,.94],[25,29,13,6,16,.93],[50,19,9,4,13,.91],
      [120,24,10,4,30,.88],[142,30,11,4,5,.86],[89,19,9,3,67,.9],
    ])crown(x,y,w,h,s,d);
    for(const [x,y,h] of [[14,25,12],[19,30,6],[37,17,8],[48,21,10],[108,13,10],[137,27,9],[151,17,11],[156,16,6]]){
      for(let j=0;j<h;j++){
        const u=x+R(1.3*sin(j*.46));
        P(u,y+j,j%4?":":"*",T("rose",.91-.28*j/h));
        if(j%3===1)P(u-1,y+j,"o",T("pearl",.71-.22*j/h));
      }
    }
    for(const [x,y] of [[14,29],[23,30],[26,13],[44,17],[45,6],[66,10],[75,3],[89,18],[107,8],[121,9],[136,11],[138,19],[141,28],[152,16]]){
      S(x-1,y,"*o*",T("pearl",.84));
      P(x,y-1,"o",T("rose",.95));P(x,y+1,"*",T("rose",.79));
    }
    for(const [x,y] of [[47,57],[53,62],[46,66],[61,66],[75,64],[90,62],[119,61],[106,58],[98,65],[111,60],[63,61],[29,58]]){
      S(x,y,". ' .",T("rose",.87));
      P(x-2,y-1,"*",T("rose",.72));
    }
  }
  switch(n){
    case 620:{
      heavens(14,36);ridge(31,913,9,"slate");
      for(let i=0;i<7;i++)spray(i*31,25+R(5*sin(i)),19,i%2?1:-1,531+i,.52);
      earth(33,161);
      steps(114,34,22,37,-14);
      tree(18,53,53,1,53,.85);tree(202,52,41,-1,9,.81);gate();
      lantern(52,58,"steel",.83);lantern(170,61,"steel",.95);
      for(const [x,y,w] of [[8,68,15],[25,67,8],[45,66,5],[183,70,12],[192,66,13],[34,53,7]])stone(x,y,w,R(w*.47),"slate");
      grasses(15,69,14,9);grasses(186,71,12,8);
      spirit(65,36);spirit(162,41);
      k.motes(13,"rose","*.'",2.1);break;
    }
    case 621:{
      heavens(10,67);disk(137,12,6,"pearl");ridge(36,242,17);
      for(const [x,y,w,side] of [[96,24,16,1],[165,30,25,1],[35,23,24,-1],[4,31,18,1]])spray(x,y,w,side,9+x,.47);
      wall(0,45,200,10,"steel",.7);
      pavilion(36,43,21,14,"slate",.73);pavilion(115,43,20,14,"slate",.74);
      pavilion(74,45,39,26,"slate",.96);
      S(62,46,"[_______________________]","steel");S(59,47,"[_____________________________]","slate");
      for(let i=0;i<11;i++)stone(96+i*10,47,5+(i%4),3+i%3,"slate");
      water(48,377,"slate",.91);shine(137,48,24,10);
      tree(188,53,36,-1,28,.74);tree(5,61,46,1,4,.73);
      lantern(145,49,"steel",.81);
      for(const [x,y,w,h] of [[2,68,17,8],[28,65,14,6],[181,63,24,9],[165,66,13,7],[195,70,12,7]])stone(x,y,w,h,"slate");
      for(const [x,y,w,h] of [[68,49,5,2],[59,53,7,2],[48,59,9,3],[63,65,12,4],[84,71,15,5]])stone(x,y,w,h,"steel",.8);
      grasses(13,69,15,11);grasses(193,69,13,16);
      k.motes(10,"rose","*.'",1.5);break;
    }
    case 629:{
      heavens(991,65);disk(179,17,6,"pearl",.54);ridge(40,531,11);
      wall(0,47,200,10,"steel",.64);
      pavilion(182,46,23,16,"slate",.64);
      earth(48,39);
      for(let j=0;j<5;j++){
        const w=64+j*9,h=10+j*3;
        for(let i=-w;i<=w;i++){
          const y=R(54+h*Math.sqrt(1-(i/w)**2));
          if(y<72&&q(i/4,j/3,16)>.23)P(84+i,y,i%5===0?".":"-",T("steel",.66-j*.06));
        }
      }
      sacredTree();
      for(const [x,y,w,h] of [[11,58,13,9],[25,55,8,7],[125,55,8,4],[133,55,5,3],[44,59,6,5],[168,68,15,7],[191,67,22,12]])stone(x,y,w,h,"slate");
      lantern(148,52,"steel",.79);grasses(174,70,12,13);grasses(21,60,9,6);
      spirit(38,41,4);spirit(110,46,4);
      k.motes(13,"rose","*.'",1.4);break;
    }
    case 632:{
      heavens(87,53);disk(75,12,6,"light",.48);ridge(36,117,16);
      for(const [x,y,r] of [[13,22,22],[74,32,18],[109,28,21],[182,26,15]])spray(x,y,r,1,x,.63,false);
      wall(0,46,200,10,"steel",.71);
      pavilion(142,45,36,25,"slate",.89,2);
      tree(12,46,40,1,15,.86,false);
      tree(188,46,32,-1,91,.71,false);
      for(let i=0;i<11;i++)stone(3+R(19.4*i),49,9+(i%5),4+i%3,"slate");
      lantern(104,47,"steel",.85);bridge(63,46,32,6,"wood",1.23);
      water(52,7,"slate",1,71,.83);
      for(const [x,y,w,h] of [[0,69,15,8],[24,67,11,7],[40,71,13,6],[191,65,17,8],[164,70,9,7]])stone(x,y,w,h,"slate");
      grasses(26,71,12,12);grasses(179,70,14,14);
      for(const [x,y] of [[69,61],[87,66],[129,59]]){
        D(x-4,y,["   .*.   ","(.-*#*-.)"," '-._.-' "],["rose","pearl","jade"]);
      }
      break;
    }
    default:throw new Error("No garden "+n);
  }
}
