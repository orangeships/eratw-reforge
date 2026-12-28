// The near edge of each piece rests at (x, y). Tall end boards go
// behind the mattress. Water and bedding both hide the floor they cover.
const {round:R,sin,cos,PI,abs,sqrt,min,max}=Math;
export function fittings(k,v){
  const {put:P,text:S,fill:F,line:L,stamp:D,stroke:U,tone:T,blend:M,field,mist}=k;
  const {strip,centre,post,beam,board}=v;
  function pillow(x,b,w,c){
    for(let j=0;j<5;j++){
      const off=[3,1,0,0,2][j],n=w-off*2;
      for(let i=0;i<n;i++){
        const rim=i===0||i===n-1,fold=(i===4||i===n-5)&&j===2;
        const ch=j===0?"_":rim?j===3?(i?"\\":"/"):j===2?i?")":"(":".":
          j===4?"-":fold?"'":j===3?".":" ";
        P(x+i+off,b-5+j,ch,T(c,j===4?.76:rim?1.03:.91));
      }
    }
    strip(x+4,b-1,w-8,T(c,.79),"_");
  }
  function bed(x,y,w,c="jade",kind="stripe",frame="wood",shift=5){
    const top=y-20,front=y-6;
    for(const q of [x+3,x+w-8])post(q,front+1,6,frame,5);
    const l=x+shift+7,r=x+w+shift-8;
    F(l,top-7,r-l+1,9);
    for(let i=l;i<=r;i++){
      const curve=sin((i-l)/(r-l)*PI);
      for(let j=0;j<8;j++){
        const lift=R(2*curve);
        P(i,top-6+j-lift,j===0?"_":j===1?"=":i%5===0?"|":":",T(frame,j===0?1.27:j===1?.97:i%5===0?.7:.44));
      }
    }
    for(const q of [l,r-3]){
      post(q,top-7,10,frame);S(q,top-8,"(oo)",M(frame,"oak",.67));
    }
    // The hem folds over the foot of the bed; pleats continue below it.
    for(let j=0;j<19;j++){
      const z=max(0,1-j/14),a=x+R(z*(7+shift)),n=w-R(z*14);
      for(let i=0;i<n;i++){
        const q=i/n,fold=cos(q*PI*9+j*.079)+.48*cos(q*PI*21);
        const rim=i===0||i===n-1,band=i===4||i===n-5;
        const light=j<5?"steel":c;
        const ch=j===0?"_":rim?j>14?"|":i?shift>=7?"|":"\\":shift<=-7?"|":"/":
          j===4||j===14||j===17?"-":band&&j>=6?"|":j===5?"=":j===18?"_":
          j<5?j%2?" ":".":j>=15?fold>.81?":":".":
          kind==="stripe"&&(j===8||j===11)?"-":kind==="star"&&j%4===1&&i%12===4?"*":
          kind==="waves"&&j%3===1&&cos(q*32+j*.46)>.2?"~":fold>.72?":":fold<-.95?".":" ";
        const gain=rim?1.04:band?1.12:j===0||j===5?1:j>14?.51+.13*fold:j===4||j===14?.93:.78+.19*fold;
        P(a+i,top+j,ch,T(j===5||band&&j>5?M(c,"ice",.39):light,gain));
      }
    }
    const a=x+shift+11,b=top+4;
    pillow(a+R((w-22)*.17),b,R((w-22)*.65),M(c,"ice",.73));
    if(kind==="star"||kind==="petal"){
      const q=R(x+w*.51+shift*.25);
      D(q-5,top+8,kind==="star"?["     /\\    ","  --'  '-- ","   / /\\ \\  ","  '-'  '-' "]:
        ["   .-o-.   ","  (o * o)  ","  '._o_.'  ","     |     "],[M(c,"light",.64)]);
    }
    strip(x,front+5,w,T(frame,1.08),"=");
    for(const q of [x,x+w-6])S(q,front+5,"[o==o]",M(frame,"oak",.67));
  }
  function drape(x,y,w,h,c,side){
    // side = 1 falls inward from the left jamb, -1 from the right.
    for(let j=0;j<h;j++){
      const z=j/h,fold=abs(z-.59);
      const a=R(w*(.25+(z<.59?1.65:1.1)*fold**1.35));
      const shift=R(sin(z*PI)*3);
      for(let i=0;i<a;i++){
        const stripe=cos((i+shift)*18/a-.67*z);
        const rim=i===a-1||i===0;
        const ch=j===h-1?"_":rim?"|":stripe>.77?":":stripe>.1?".":" ";
        P(x+side*(i+shift),y+j,ch,T(c,rim?1.15:.67+.28*stripe));
      }
    }
    const tx=x+side*3,b=y+R(h*.59),tw=R(w*.25);
    S(tx+(side<0?-tw-1:-1),b,"8"+"=".repeat(tw)+"8","oak");
    U([[tx,b],[tx-side*3,b+3],[tx-side*3,b+6]],"wood");
    P(tx-side*3,b+6,"v","oak");
  }
  function bowl(x,y,w=19,c="ice"){
    const r=R(w/2);
    for(let j=0;j<6;j++){
      const a=r-R(j*j/5);
      for(let i=-a;i<=a;i++){
        const ch=j===0?"_":j===1?"-":j===5?"=":abs(i)===a?i<0?"\\":"/":i<-a*.52?":":i>a*.55?".":" ";
        P(x+i,y+j-6,ch,T(c,(j===0?1.22:.9)-i/a*.21));
      }
    }
  }
  function water(x,y,w,h,c="steel",reflect=.33,round=false){
    for(let j=0;j<h;j++){
      const t=(j+.5)*2/h-1;
      const inset=round?R(w*.5*(1-sqrt(1-t*t))):R((h-j-1)*1.13);
      for(let i=inset;i<w-inset;i++){
        const n=field((x+i)*.11,j*1.7,22),bright=abs(i-w*reflect)<w*.11&&n>.42;
        const ch=bright?n>.63?"=":"-":n>.74?"~":n>.57?"-":n>.42?".":" ";
        P(x+i,y+j,ch,bright?M(c,"ice",n*.66):T(c,.52+n*.32),
          ch!==" "&&n>.61&&i%5===1?3:0);
      }
    }
  }
  function ovalTub(x,y,w,c="ice",tile="steel",raised=12,depth=13){
    const h=y-raised,b=R(depth/2);
    for(const a of [x+13,x+w-20])post(a,y-6,7,T(tile,.78),5);
    // The side varies in both the horizontal and the vertical direction.
    for(let i=0;i<w;i++){
      const z=(i+.5)*2/w-1,t=sqrt(1-z*z);
      const start=h-R(t*b),end=h+R(t*b);
      const bottom=h+R((raised-5)*(.52+.48*t));
      for(let j=end;j<=bottom+1;j++){
        const glow=cos((z+.5)*3.2);
        const ch=j===bottom?"=":j===bottom+1?"-":j===end?"_":abs(z)>.95||i%11===3?"|":
          glow>.82||z>.54?":":glow>.19?".":" ";
        P(x+i,j,ch,T(tile,(j===bottom?1.13:ch==="|"?1.1:.89)*(.92+.34*glow)));
      }
      strip(x+i,start,1,c,"_");P(x+i,start+1,"-",T(c,.97));
      P(x+i,end,"_",c);P(x+i,end+1,"=",T(c,.95));
    }
    water(x+4,h-b+2,w-8,b*2-3,"jade",.55,true);
    for(const i of [.28,.59,.81])mist(x+R(i*w),h-2,9+R(i*4),"steel");
  }
  function pool(x,y,w,h,c="steel",waterInk="jade"){
    board(x,y,w,h,c,1.12,0,"stone");
    water(x+7,y-h+3,w-14,h-6,waterInk,.47);
    strip(x+6,y-2,w-12,T(c,1.17),"_");
    strip(x,y+1,w,c,"=");strip(x,y+2,w,T(c,.66),"-");
    for(const i of [.23,.68,.8])mist(x+R(w*i),y-h+4,10+R(i*5),"steel");
  }
  function towel(x,y,w,h,c="ice"){
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const q=cos(i*.45-j*.05);
      const ch=j===0?"_":i===0||i===w-1?"|":j===h-3?"=":j===h-1?"-":q>.35?":":q<-.54?".":" ";
      P(x+i,y+j+(i===0?1:0),ch,T(c,(i===0||i===w-1||j===h-3?1:.71)+.16*q));
    }
  }
  function pail(x,y,c="wood"){
    v.vessel(x,y,[9,9,9,9,8,8,8,8,7],c,2,false);
    for(const i of [-6,-3,0,3,6])L(x+i,y-5,x+i,y-2,T(c,.79));
    U([[x-8,y-6],[x-7,y-12],[x-4,y-14],[x+4,y-14],[x+7,y-12],[x+8,y-6]],"steel");
    strip(x-4,y-14,9,"oak","=");
  }
  function robe(x,y,c="steel",sash="oak"){
    centre(x,y-2,".o.","oak");centre(x,y-1,"_./|\\._","steel");
    for(let j=0;j<23;j++){
      const r=j<2?10+j*4:j<13?16-R(j*.14):9+R((j-13)*.24);
      for(let i=-r;i<=r;i++){
        const lapel=j<10&&(abs(i-6+j)===0||abs(i+6-j)===0);
        const seam=j>4&&j<13&&abs(i)===9;
        const ch=j===0||j===22?"_":abs(i)===r||seam?"|":lapel?i===6-j?"/":"\\":
          abs(i)<9&&(j===10||j===11)?"=":abs(i)>9&&j===12?"_":cos(i*1.36+j*.01)>.46?":":" ";
        P(x+i,y+j,ch,lapel||ch==="="?sash:T(c,ch==="|"?1:.68+.23*cos(i*.63)));
      }
    }
  }
  return {pillow,bed,drape,bowl,water,ovalTub,pool,towel,pail,robe};
}
