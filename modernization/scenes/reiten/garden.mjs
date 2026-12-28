// Garden pieces. y is the foot of stone, tree and building. The same
// sill, roof and horizon calculations are used when seen from a window.
export function garden(k) {
  const {g,put:p,text:s,line:l,fill,stroke:u,tone:t,blend:m,grain:grain,field:f,stamp:d,windowSpan}=k;
  const {round:r,abs,sin,cos,sqrt,PI}=Math;
  function sky(y,seed,dawn=false){
    if(!dawn)k.stars(11,2,176,20,42);
    for(let i=0;i<8;i++){
      const x=r(grain(i,seed)*173),b=5+r(grain(seed,i)*19);
      s(x,b,"---   "+"-".repeat(r(grain(i,2)*23)+7),t("steel",dawn?.47:.33));
    }
    // A ridge edge, thin mist and one darker band of foothills.
    for(let layer=0;layer<2;layer++){
      for(let x=0;x<200;x++){
        const v=f(x/39,layer,seed)*.67+f(x/12,layer,seed+4)*.22+f(x/5,layer,seed)*.11;
        const a=y-r((layer?19:25)*v+2+(layer?0:4));
        for(let j=a;j<=y;j++){
          const edge=j===a,col=layer?"pine":"slate";
          const mark=edge?"_":j===a+1?":":(x%4===0||j-a<4)&&j<y-2?".":" ";
          p(x,j,mark,t(col,edge?1.27:j===a+1?.97:.71));
        }
      }
    }
    for(let j=0;j<4;j++)for(let a=0;a<4;a++){
      const w=r(18+grain(j,a,seed)*24);
      s(a*52+r(grain(a,j)*21),y-1-j,"-".repeat(w),t(j===2?"steel":"jade",.41));
    }
  }
  function sun(x,y,h,c="light",cut=0){
    for(let j=-h;j<=h-cut;j++){
      const w=r(sqrt((h+.15)**2-j*j)*1.68);
      for(let i=-w;i<=w;i++){
        const a=f(i/6,j/3,5), col=m("steel",c,.99-a*.47-.13*j/h);
        const ch=abs(j)===h?"-":abs(i)===w?i<0?"(":")":a<.31?"*":"#";
        p(x+i,y+j,ch,col);
      }
    }
  }
  function road(x,y,end,width,bend=0){
    for(let j=y;j<72;j++){
      const z=(j-y)/(72-y),a=r(x+(end-x)*z+bend*sin(z*PI)),w=r(width*(.23+.77*z));
      const gap=1/(.16+.84*z)*3.25;
      const run=Math.floor(gap)!==Math.floor(3.25/(.16+.84*(z+1/(72-y))));
      for(let i=-w;i<=w;i++){
        const b=(i/w+(Math.floor(gap)%2)/3)*1.5;
        const seam=abs(b-r(b))<.79/w,side=abs(i)===w;
        const ink=side?"steel":run?"slate":seam?"steel":"night";
        p(a+i,j,side||seam?abs(i/w+(end-x)/width)<.3?"|":i/w+(end-x)/width<0?"/":"\\":run?"_":f(i/9,j/3,22)>.65?".":" ",t(ink,seam?.64:.92));
      }
      for(let i=1;i<=4;i++)for(const q of [-1,1])p(a+q*(w+i),j,i===4?":":" ","slate");
    }
  }
  function moss(y,seed=2){
    for(let j=y;j<72;j++){
      const v=(j-y)/(72-y);
      for(let x=0;x<200;x++){
        const a=f(x/21,j/4,seed),b=f(x/2,j/3,seed+4);
        const ch=a>.66&&b>.48?v>.55?"'":".":a>.56&&b>.44?".":" ";
        p(x,j,ch,t(a>.71?"jade":"pine",.71+.31*v));
      }
    }
  }
  function rock(x,y,w,h,c="slate",lean=.18) {
    // Lean the crown and break its far arris. A stone has three planes,
    // with no uniform "bevel" lines running around its silhouette.
    const a=sin(x*2.71),b=sin(y*3.46);
    for(let j=0;j<h;j++){
      const v=j/h,w0=.31+.69*Math.pow(sin((.018+v*.67)*PI),.44);
      const mid=x+r(w*(1-v)*(lean+.31*a));
      const left=r(w*(w0+.07*cos(v*11+b))),right=r(w*(w0-.11*sin(v*7+a)));
      const facet=r(w*((.27+a*.19)-(1+b*.42)*v*.76));
      for(let i=-left;i<=right;i++){
        const cap=j===0,side=i===-left||i===right;
        const ch=cap?"_":side?i<0?"/":"\\":j===h-1?"-":j===1?"'":i===facet?"/":i<facet?(i%4?":":"."):i>right*.67?".":" ";
        p(mid+i,y-h+j+1,ch,t(c,cap?1.51:side?1.17:j===1?1.04:i===facet?.92:i<facet?.87-v*.23:.56));
      }
    }
  }
  function turf(x,y,q=1,c="jade"){
    for(const [dx,dy] of [[-5,-3],[-2,-4],[1,-5],[4,-3],[5,-1]])l(x,y,x+dx*q,y+dy*q,t(c,dx>0?.75:1));
  }
  function spray(x,y,w,h,tint="jade",seed=4) {
    // Needles follow branch pads. Gaps are wider at the shaded root.
    for(let i=-w;i<=w;i++){
      const a=i/w,b=r(h*(1-a*a)*(.52+.63*f(i/6,7,seed))),d=r(1+f(i/4,1,seed)*2);
      for(let j=-b;j<d;j++){
        const cool=f(i/7,j/3,seed);
        if(j>=0&&cool<.41)continue;
        const ch=j===-b?(i%3?"_":"-"):j===1?"'":j>-b+1&&i%3?".":i%4?":":"'";
        p(x+i,y+j,ch,t(tint,j===-b?1.19:j===-b+1?.87:.42+.3*cool));
      }
    }
  }
  function pine(x,y,h,dir=1,tint="jade",seed=1) {
    const v=h/56, A=(a,b)=>[x+r(a*v*dir),y-r(b*v)];
    const trunk=[[0,0],[4,14],[1,24],[11,34],[14,43],[21,50]];
    const branch=[
      [[3,15],[17,26],[28,26],[35,31]],
      [[1,23],[-7,30],[-11,39]],
      [[8,31],[24,35],[28,38],[40,39],[46,43]],
      [[12,36],[5,42],[0,45]],
      [[15,43],[27,45],[32,50]],
    ];
    for(const b of branch){
      u(b.map(([a,b])=>A(a,b)),"wood");
      if(v>.6)u(b.map(([a,b])=>A(a,b-.9)),"bark");
    }
    for(let i=1;i<trunk.length;i++){
      const [a,b]=trunk[i-1],[e,z]=trunk[i];
      for(let j=b;j<z;j++){
        const d=(j-b)/(z-b),w=r(v*7*(1-j/60)), [cx,cy]=A(a+(e-a)*d,j);
        for(let q=-w;q<=w;q++){
          const edge=abs(q)===w,lit=q<0;
          const ch=edge?abs(e-a)<(z-b)*.54?"|":e>a?"/":"\\":q===1&&j%11<6?"|":q<w*.27?":":".";
          p(cx+q*dir,cy,ch,t(edge&&q>0?"wood":"bark",edge?1.05:lit?.52:.84));
        }
      }
    }
    const pads=[[17,50,15,7],[34,49,11,5],[7,46,15,6],[-9,39,14,6],[26,37,13,5],[44,42,17,6],[34,30,14,5],[21,27,10,3]];
    for(const [a,b,w,z] of pads)spray(...A(a,b),Math.max(2,r(v*w)),Math.max(1,r(v*z)),tint,seed+a);
  }
  function fence(x,y,w,col="bark"){
    fill(x,y-7,w,8,":",t(col,.48));
    for(let a=x;a<x+w;a+=7)l(a,y,a,y-9,t(col,.89));
    s(x,y-8,"_".repeat(w),"slate");s(x,y-7,"=".repeat(w),col);
    s(x,y-1,"-".repeat(w),t(col,.78));
  }
  function toro(x,y,lit=true){
    d(x-8,y-16,[
      "       _         ",
      "      (o)        ",
      "     _/ \\_       ",
      "  .-'_____'-.    ",
      "<____.---.____>  ",
      "    |     |      ",
      "    |     |      ",
      "    |_____|      ",
      "  /_________\\    ",
      "     \\___/       ",
      "      |:|        ",
      "      |:|        ",
      "      |:|        ",
      "     _|:|_       ",
      "    /_____\\      ",
      "   /_______\\     ",
      "  '---------'    "
    ],["steel","ice","steel","steel","ice","slate","steel","steel","slate","steel","steel","steel","slate","steel","steel","steel","slate"]);
    for(const j of [y-11,y-10])s(x-3,j,lit?"*###*":" ::: ",lit?"light":"slate",lit?1:0);
  }
  function shoji(x,y,w,h,c="oak",cast=false,dim=.87){
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const hbar=j%4===0||j===h-1,vbar=i%7===0||i===w-1;
      const shadow=cast&&j>h*.56+sin(i*.19)*2;
      const level=.77+.28*sin(i/w*PI)-.24*abs(j/h-.45);
      const ch=vbar&&hbar?"+":vbar?"|":hbar?"-":shadow?":":dim>.75?"#":".";
      p(x+i,y+j,ch,hbar||vbar?t("wood",.79):t(c,dim*level*(shadow?.52:1)),!hbar&&!vbar&&i%3===0&&dim>.75&&!shadow?6:0);
    }
  }
  function roof(x,y,w,h,ridge,trim="oak",tile="steel",lift=2){
    // Continuous lines follow the widening roof rather than the screen grid.
    let last=ridge;
    for(let j=0;j<=h;j++){
      const v=j/h,a=r(ridge+(w-ridge)*v**1.57);
      for(let i=-a;i<=a;i++){
        const q=abs(i),edge=q===a,run=q>last,flute=r(i/(1+.36*v));
        const light=.68+.34*cos(i/a*PI*.5);
        const ch=edge?i<0?"/":"\\":run?"_":flute%3===0?"|":flute%2?"'":":";
        p(x+i,y+j,ch,edge||run?m("ice",tile,v):t(tile,(1.13-.57*v)*(flute%3===0?1.04:.58)*light));
      }
      last=a;
    }
    s(x-ridge-2,y-1,"{"+ "=".repeat(ridge*2+3)+"}",t(trim,.8));
    s(x-ridge-1,y-2,"_".repeat(ridge*2+3),"ice");
    for(let i=-w;i<=w;i++){
      const j=y+h-r(lift*(i/w)**8);
      p(x+i,j,"o",i%2?"slate":tile);
      p(x+i,j+1,"=",trim);
      p(x+i,j+2,i%4?"'":"v",i%4?"shade":trim);
    }
  }
  function hall(x,y,w=52,c="oak"){
    const a=r(w*.72);
    fill(x-a,y-17,2*a+1,17);
    shoji(x-a+2,y-12,2*a-3,10,c,true,.77);
    const posts=[-a,-r(a*.53),-10,9,r(a*.53),a-1];
    for(const j of posts)k.post(x+j,y-17,3,17,"wood");
    fill(x-7,y-13,16,13,":","shade");
    s(x-7,y-13,"=".repeat(16),"oak");
    for(const j of [-6,0,7])l(x+j,y-12,x+j,y-1,"wood");
    s(x-2,y-5,"o o",c);
    k.ledge(x-a-4,y-1,2*a+9,2,0,0,"wood");
    for(let i=0;i<4;i++)s(x-10-i,y+i+1,(i%2?"-":"=").repeat(21+2*i),i%2?"slate":"steel");
    roof(x,y-27,w,10,r(w*.57),c);
    roof(x,y-20,16,5,5,"wood","steel",1);
  }
  function pagoda(x,y,sz=1,c="oak"){
    const a=r(16*sz);
    s(x-a,y,"=".repeat(2*a+1),"slate");
    for(let j=0;j<5;j++){
      const w=r(a*(1-j*.10)), v=y-1-j*7;
      fill(x-w+2,v-6,2*w-3,7,":","shade");
      s(x-w+3,v-1,"-".repeat(2*w-5),"wood");
      for(let i=-w+2;i<=w-2;i+=5)l(x+i,v-6,x+i,v,"wood");
      for(let i=-w+3;i<=w-3;i+=5)s(x+i,v,"##",t(c,.63),1);
      roof(x,v-6,w+4,3,r(w*.4),"wood","steel",1);
    }
    l(x,y-37,x,y-44,"oak");
    d(x-2,y-45,["  ^  ","  |  "," -+- "," -+- "," -+- "," --- "],"oak");
  }
  function pool(y,lit) {
    // Shore masks the top rows. Reflection samples a sheared copy of the
    // actual pagoda, eaves and windows, broken at the ripple troughs.
    for(let row=y;row<72;row++){
      const d=row-y;
      for(let i=0;i<200;i++){
        const n=f(i/8,row*2,37),xx=Math.max(0,Math.min(199,i+r((n-.5)*(2+d*.23)))),yy=y-4-r(d*.92);
        const cell=xx+yy*200;
        const q=g.c[cell],reflect=g.f[cell]&&q!==" "&&n>.19;
        const bright=abs(i-lit)<r(4+n*8)&&n>.54;
        const ch=reflect?(q==="_"?"-":q==="\\"?"/":q==="/"?"\\":q):bright?"=":n>.74?"~":n>.54?"-":" ";
        const ink=reflect?t(g.f[cell],.47-d*.007):bright?t("light",.68):t("jade",.58);
        p(i,row,ch,ink,bright&&i%3===0?3:reflect&&n>.76&&i%4===0?4:0);
      }
    }
    s(0,y,"-".repeat(200),"slate");
  }
  function lotus(x,y,col="rose"){
    d(x-6,y-5,["      ^      ","  \\  / \\  /  "," ( \\/   \\/ ) ","  \\ \\   / /  ","    '---'    ","      |      "],["pearl",col,col,col,col,"jade"]);
    d(x-8,y+1,[" .----.  .----. ","(   ___\\/___   )"," '---.____.---' "],["leaf","jade","pine"]);
  }
  return {sky,sun,road,moss,rock,turf,pine,spray,fence,toro,shoji,roof,hall,pagoda,pool,lotus};
}
