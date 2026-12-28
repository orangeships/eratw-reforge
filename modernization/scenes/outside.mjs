// Outside the rooms: signed slopes, a recessed silhouette, and fragmented
// reflections sampled from the finished architecture rather than a color stripe.
export function outside(k){
  const {g,put:P,text:S,stamp:D,line:L,tone:T,blend:M,grain:N,field,stroke:U}=k;
  const {abs,round:R,sin,cos,sqrt,floor,PI,min,max}=Math;
  function hills(x,y,w,amount=8,col="slate",seed=2){
    let prev;
    for(let u=0;u<w;u++){
      const slope=field((x+u)/24,1,seed)*.78+field((x+u)/10,4,seed)*.22;
      const h=R(amount*slope);
      for(let j=h;j>=0;j--){
        const delta=h-prev;
        const ch=j===h?(delta>0?"/":delta<0?"\\":"_"):j>=h-2?":":(u+floor(j*.4))%3===0?".":" ";
        P(x+u,y-j,ch,T(col,(j===h?1.13:j>=h-2?.71:.66)*(.78+.22*sin(u*.28))));
      }
      prev=h;
    }
  }
  function hillsInMist(x,y,w,h,seed=1){
    for(let i=0;i<floor(w*h*.012);i++){
      const a=x+floor(w*N(i,2,seed)),b=y+floor(h*.54*N(i,3,seed));
      P(a,b,i%16===0?"+":".",i%3?"steel":"ice",2);
    }
    hills(x,y+R(h*.71),w,h*.47,"slate",seed+2);
    hills(x,y+R(h*.76),w,h*.32,"pine",seed+3);
    const f=y+R(h*.75);
    for(let j=f;j<y+h;j++)for(let i=0;i<w;i++){
      const a=field(i/7,j*2,seed);
      const glint=a>.74&&abs(i-w*.5)<w*.26;
      P(x+i,j,glint?"=":a>.64?"-":" ",glint?"steel":"slate",glint?3:0);
    }
  }
  // A row of stepped roofs shares a single base and a continuous spine.
  function pagoda(x,y,r=15,stories=3,col="steel"){
    for(let j=0;j<stories;j++){
      const a=r-j*2,b=y-5*j;
      for(let d=-a;d<=a;d++){
        if(abs(d)<a*.55){
          P(x+d,b-1,d%4===0?"|":":",d%4===0?col:T("oak",.83));
          P(x+d,b,d%4===0?"|":" ",T(col,.6));
        }
        const v=d/a,z=b-2-R(abs(v)**6*2);
        P(x+d,z,"_",T(col,1.08));
        if(abs(d)<a*.82)P(x+d,b-3,abs(v)>.66?d<0?"/":"\\":d%3?"'":"|",T(col,.73));
        if(abs(d)<a*.4)P(x+d,b-4,"_",T(col,.97));
      }
    }
    const t=y-stories*5;
    S(x-2,t,"_/^\\_",col);
    L(x,t-4,x,t-1,col);
    P(x,t-3,"o","oak");
  }
  function spray(x,y,flip=1,size=1,c="jade",tip="mint",seed=3){
    const path=[[0,2],[4,-9],[14,-17],[12,-25],[20,-34],[29,-40]];
    const X=a=>x+R(a*flip*size),Y=b=>y+R(b*size);
    for(let i=0;i<path.length-1;i++){
      const [a,b]=path[i],[d,e]=path[i+1];
      const w=max(1,R((6-i*1.1)*size));
      for(let j=0;j<w;j++){
        const col=j===w-1?M("bark",c,.5):j===0?"slate":T("bark",.52);
        L(X(a)+j*flip,Y(b),X(d)+j*flip,Y(e),col);
      }
    }
    // Needle shelves have a clean sunward lip, then attached shadow clusters.
    function bough(a,b,h,l,rise){
      U([[X(a),Y(b)],[X(a+h*.46),Y(b-rise)],[X(a+h),Y(b-rise-1)]],M("bark",c,.36));
      for(let j=0;j<3;j++){
        const u=a+h*(.53+j*.24),v=b-rise-j*1.7;
        const w=max(3,R((l-j*2)*size));
        L(X(u)-flip*2,Y(b-rise),X(u),Y(v-3),c);
        for(let i=-w;i<=w;i++){
          const z=abs(i)/w,q=field((X(u)+i)/4,j,seed);
          const rows=R((1.35+q*2.5)*sqrt(1-z*z)*size);
          const crest=Y(v)-rows+(q>.75?1:0);
          for(let n=0;n<=rows;n++){
            const ch=n===0?i<0?"/":i===0?"^":"\\":n===1?i%3?":":"*":".";
            P(X(u)+i,crest+n,ch,n===0?T(M(c,tip,.32),.78+q*.23):T(c,n===1?.75:.58));
          }
        }
      }
    }
    bough(9,-12,24,11,4); bough(15,-19,-18,10,4);
    bough(15,-25,27,13,5); bough(18,-31,-11,10,4); bough(25,-37,13,10,4);
  }
  function ripples(left,right,axis,depth,inside,col="slate",spark=110){
    for(let j=1;j<=depth;j++)for(let x=left;x<right;x++){
      const y=axis+j;
      if(!inside(x,y))continue;
      const v=field(x/8,y*2,32),d=abs(x-spark),u=x+R((field(x/13,j*2,4)-.5)*3.3);
      const i=(axis-j+R(sin(x*.16+j*1.48)*.52))*200+u;
      if(g.c[i]&&g.c[i]!==" "&&g.f[i]&&v>.36){
        P(x,y,v>.78?"~":v>.63?"-":g.c[i]==="|"?":":g.c[i],T(M(g.f[i],col,.31),.81-j*.022),v>.69&&x%4===0?4:0);
      }else{
        const glow=v>.56&&d<3+j*.26;
        P(x,y,glow?"=":v>.72?"~":v>.53?"-":" ",glow?M(col,"ice",.6):T(col,v>.66?1:.74),glow&&x%3===0?3:0);
      }
    }
  }
  return {hills,hillsInMist,pagoda,spray,ripples};
}
