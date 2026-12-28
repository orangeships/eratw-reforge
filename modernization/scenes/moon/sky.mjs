// Receding roofs and water share the same world-space horizon.
// Functions receive positions in character cells, with a 6:10 pixel aspect.
export function sky(k){
  const {put:p,text:s,fill,stamp:d,stroke:u,line:l,grain:g,field:f,tone:t,blend:m}=k;
  const {round:r,abs,min,max,sqrt,PI,sin,cos,exp}=Math;
  const A=5/3;
  function stars(y=37,count=82,seed=21){
    for(let i=0;i<count;i++){
      const x=r(g(i,seed)*199),a=r(g(seed,i,5)*y),v=g(x,a,seed);
      p(x,a,v<.04?"+":v<.105?"*":".",t(v<.1?"ice":"steel",(.6+.66*g(i,4))*(1-a*.48/y)),v<.36?2:0);
    }
  }
  function earth(x,y,h,sun=1){
    for(let j=-h;j<=h;j++){
      const w=r(A*sqrt((h+.15)**2-j*j));
      for(let i=-w;i<=w;i++){
        const a=i/(A*h),b=j/h,z=sqrt(max(0,1-a*a-b*b));
        const q=f(a*2.46+.8,b*2.06-.6,55);
        const sunward=-sun*a*.49-b*.65+.48*z;
        const cloud=sin(1.8*j+sin(.27*i)+i*.15)>.42 && q>.36;
        const edge=abs(i)===w;
        const sea=cloud?m("ice","snow",q):q<.48?m("cobalt","cyan",.37+q):m("celadon","mint",q);
        const ch=abs(j)===h?"-":edge?i<0?"(":")":sunward<-.18?".":cloud?"=":q<.5?"#":"*";
        const c=edge||abs(j)===h?"ice":sea;
        p(x+i,y+j,ch,t(c,.32+.79*max(0,sunward)));
      }
    }
  }
  function clouds(x,y,w,c="slate",z=1){
    for(let j=-3;j<=4;j++){
      for(let i=0;i<w;i++){
        const fade=sin(PI*i/w),b=f(i/12,j/1.5,z);
        const a=abs(j+sin(i/19)*1.3);
        if(a>3.7*fade*b||f(i/6,j*3,z+11)<.33)continue;
        p(x+i,y+j,b>.54?"-":b>.34?".":"~",t(c,.3+.5*fade));
      }
    }
  }
  function ridge(y,h,c="slate",z=1){
    for(let x=0;x<200;x++){
      const j=r(y-h*(f(x/38,1,z)*.65+f(x/13,3,z)*.32+f(x/5,4,z)*.1));
      for(let v=j;v<=y;v++){
        const a=v-j;
        const ch=a===0?"_":a<2?":":a<4||x%4===0?".":" ";
        p(x,v,ch,t(c,a===0?1.2:a<2?.83:.5));
      }
    }
  }
  function water(y,centers=[],from=0,to=199){
    for(let j=y;j<72;j++)for(let x=from;x<=to;x++){
      const b=j-y,F=f(x/(4+b*.27),j*1.41,44),Q=f(x/21,j*1.87,79);
      let i=0,color="ice";
      for(const [cx,w,c="ice",v=1] of centers){
        const z=x-cx+3*sin(.7*j+cx),front=exp(-((z/(w+b*.18))**2))*(F*.57+.58*Q)*v;
        if(front>i){i=front;color=c;}
      }
      const ch=i>.64?"=":i>.41?"-":F>.7?"~":F>.57?"-":F>.5?".":" ";
      p(x,j,ch,m(t("tide",.6+Q*.68),color,min(.95,i*1.12)),(i>.36||F>.74)&&g(x,j)<.27?3:0);
    }
    s(from,y,"_".repeat(to-from+1),"slate");
  }
  // Reflect the actual marks above a bank. The far bank and pier are then drawn over the waterline.
  function mirror(y,x0,x1,depth,q=.55,mask=()=>true){
    for(let j=1;j<=min(71-y,depth);j++){
      const shift=r(sin(j*1.9)*min(1.6,.11*j)+.53*sin(j*.87));
      for(let x=x0;x<=x1;x++){
        const a=x+shift,b=y+j;
        if(!mask(a,b)||a<0||a>=200||f(x/9,j*1.3,17)<.16)continue;
        const ix=x+200*(y-j),c=k.g.c[ix];
        if(!c||c===" "||!k.g.f[ix])continue;
        const ch=c==="/"?"\\":c==="\\"?"/":c==="_"?"-":c;
        p(a,b,ch,t(m(k.g.f[ix],"tide",.18),q*(1-j/depth*.64)),g(x,j,7)<.13?4:0);
      }
    }
  }
  function roof(cx,y,a,b,h,light=1,cap=true){
    // Taper tile spacing along the two hips only. Lift the terminal tiles on each side.
    const far=t("steel",light),edge=t("ice",light),shadow=t("tide",light);
    for(let j=0;j<=h;j++){
      const v=j/h,w=r(a+(b-a)*v**1.45);
      for(let i=-w;i<=w;i++){
        const d=abs(i),purlin=d<=a?d:a+r((d-a)*.74);
        const hip=abs(d-a-(b-a)*v*.31)<1;
        const rim=d>=w-min(3,r((b-a)/h*(.55+v)));
        const lift=r(2*max(0,(d/b-.69)/.31)**3*v);
        const ch=j===h?"_":rim?i<0?"/":"\\":hip?"|":purlin%3===0?d<a?"|":i<0?"/":"\\":purlin%3===1?":":"'";
        const c=j===h||rim||hip?m(edge,far,v*.79):t(m(far,shadow,v),(.78+.14*sin(i*.14))*(purlin%3===0?1:.65));
        p(cx+i,y+j-lift,ch,c);
      }
    }
    if(cap){
      s(cx-a-1,y-1,"{"+"=".repeat(a*2+1)+"}",far);
      s(cx-a,y-2,"_".repeat(2*a+1),edge);
      for(const sign of [-1,1])s(cx+sign*(a+1)-1,y-2,"-o-",t("oak",light));
    }
    for(let i=-b;i<=b;i++){
      const q=r(2*max(0,(abs(i)/b-.69)/.31)**3);
      p(cx+i,y+h+1-q,abs(i)===b?"o":"=",abs(i)===b?t("oak",light):far);
      p(cx+i,y+h+2-q,i%4===0?"|":"'",t("tide",light));
    }
    return y+h+2;
  }
  // A distant tower has one legible rhythm of flared roofs, with a changing
  // width and number of lit bays. The bottom is inclusive.
  function tower(cx,y,w,n,light=.75,warm=true){
    const bright=t("steel",light),c=t("tide",light),gold=t(warm?"oak":"ice",light*.87);
    const h=w>=13?8:w>=9?6:4;
    for(let z=0;z<n;z++){
      const b=y-z*h,mw=max(4,w-r(z*w/(n+2))),bays=max(3,mw-3),rise=r(h*.45);
      fill(cx-bays,b-h+1,bays*2+1,h);
      for(let j=0;j<h-rise;j++){
        for(let i=-bays;i<=bays;i++){
          const lit=j!==0&&i%4!==0&&g(Math.floor(i/4),z,cx)>.33;
          p(cx+i,b-j,j===0?"=":i%4===0?"|":lit?i%2?"#":"*":".",lit?gold:i%4===0?bright:c,lit&&g(i,j+z)<.23?1:0);
        }
      }
      for(let j=0;j<rise;j++){
        const a=r(mw*(1-(j/(rise-.35))*.72)),top=b-h+rise-j;
        for(let i=-a;i<=a;i++)p(cx+i,top,abs(i)===a?i<0?"/":"\\":j===0?"_":i%3===0?"|":":",abs(i)===a||j===0?bright:c);
      }
      for(const i of [-mw,mw])p(cx+i,b-h+rise-1,"'",bright);
    }
    const z=y-n*h;
    l(cx,z-4,cx,z,bright);s(cx-1,z-2,"-+-",bright);p(cx,z-5,"*",gold);
  }
  function horizon(y,groups,c=.47){
    ridge(y,8,"deep",91);
    for(const [cx,w,n,lum=1] of groups)tower(cx,y,w,n,c*lum);
  }
  function lantern(x,y,n=5,cord=3,col="oak"){
    if(cord)l(x,y-cord,x,y,"wood");
    const h=n+2;
    for(let j=0;j<=h;j++){
      const w=r(n*(.56+.44*sin(j/h*PI)**.7));
      for(let i=-w;i<=w;i++){
        const rim=abs(i)===w;
        const ch=j===0||j===h?"=":rim?j<=1?i<0?"/":"\\":j>=h-1?i<0?"\\":"/":"|":j===2||j===h-2?"-":i%4===0?":":"#";
        const glow=m(col,"light",.83-abs(i/n)*.64);
        p(x+i,y+j,ch,j===0||j===h?"brass":rim?"wood":glow,ch==="#"&&abs(i)<3?1:0);
      }
    }
    s(x-1,y+h+1,"[o]","wood"); l(x,y+h+2,x,y+h+3,"brass");
  }
  function stone(x,y,w,h,c="slate",tilt=0){
    const left=r(.31*w),seed=x*3+w;
    for(let j=0;j<h;j++){
      const d=r(w*(.29+.21*sin((j+1)/(h+1)*2.35)));
      const a=r(x+tilt*(j/h-1));
      for(let i=-d;i<=d;i++){
        const rim=abs(i)===d,joint=i+r(left*(1-j/h));
        const ch=j===0?"_":rim?j<h*.59?i<0?"/":"\\":i<0?"|":"\\":j===h-1?"-":j===1&&joint>0?"'":joint<0?":":f(i/4,j/2,seed)>.61?".":" ";
        p(a+i,y-h+j+1,ch,t(c,j===0?1.63:rim?.92:joint<0?1.22-j/h*.5:.75));
      }
    }
  }
  return {stars,earth,clouds,ridge,water,mirror,roof,tower,horizon,lantern,stone};
}

