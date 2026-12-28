// Air, water and stone. Coordinates in cells; a circular arc is 5:3 on this grid.
const {abs,round:R,sin,cos,sqrt,max,min,PI}=Math;
export function terrain(k){
  const {put:P,text:S,fill:F,stamp:D,line:L,stroke:U,tone:T,blend:M,field:q,grain:g}=k;
  function disk(x,y,h,c="pearl",cut=0){
    for(let j=-h;j<=h;j++){
      const w=R(1.667*sqrt((h+.2)**2-j*j));
      for(let i=-w;i<=w;i++){
        const edge=abs(i)===w, t=(i/(1.667*h))**2+(j/h)**2;
        const shade=q(i/5,j/3,926);
        const ch=abs(j)===h?"-":edge?abs(j)<.5*h?i>0?")":"(":i*j>0?"\\":"/":shade>.71?"+":"#";
        const eclipse=cut&&((i/h/1.667-cut)**2+(j/h+.3)**2<1.07||i>0&&j<0||i>h*.56);
        P(x+i,y+j,eclipse?" ":ch,M("steel",c,1-t*.28-shade*.28));
      }
    }
  }
  function heavens(id,count=48,until=26){
    for(let i=0;i<count;i++){
      const x=R(198*g(id,i)),y=R(1+until*g(i,id));
      P(x,y,i%9===7?"+":".",T(i%3?"steel":"ice",.95-.51*y/until),2);
    }
    for(let j=0;j<5;j++){
      const x=R(g(id,j,42)*157),y=R(g(j,id,2)*18+7);
      for(let a=0;a<62;a++)for(let b=0;b<4;b++){
        const f=q(a/13,b/2,id+j)*sin(PI*a/62);
        if(f>.43)P(x+a-7*b,y+b,f>.62?"-":".",T("steel",.28+.4*(f-.43)));
      }
    }
  }
  function ridge(top,seed,height,c="slate",left=0,w=200){
    let old;
    for(let i=0;i<w;i++){
      const x=left+i;
      const y=R(top-height*(q(x/36,1,seed)*.65+q(x/13,1,seed+11)*.27+q(x/4,2,seed+117)*.08));
      for(let j=0;j<=top-y;j++){
        const s=.44*q(x/15,j/7,seed)+.58-.44*j/height;
        const ch=j===0?"_":j===1?":":s>.65&&i%3!==0?".":" ";
        P(x,y+j,ch,T(c,(j===0?1.13:.74)*s));
      }
      if(old!==undefined&&old!==y)P(x,Math.max(old,y),old<y?"\\":"/",T(c,.93));
      old=y;
    }
  }
  // Full-width quiet plane. Reflect the real cells, never a second drawing of the building.
  function water(y,seed,c="slate",reflection=1,last=71,speed=.79){
    for(let j=0;j<=last-y;j++){
      const t=j/(last-y+1),drift=R(sin(j*1.5)*(1+t*2));
      for(let x=0;x<200;x++){
        const z=q((x+drift)/11,j*1.59,seed),gx=x+drift,gy=y-1-R(j*speed);
        const source=k.g.c[gx+gy*200], col=k.g.f[gx+gy*200];
        const mirrored=reflection&&col&&source!==" "&&gx>=0&&gx<200&&gy>=0&&z>.21+t*.16;
        if(mirrored){
          const ch=source==="/"?"\\":source==="\\"?"/":"#@+%".includes(source)?"=":"|[]()".includes(source)?"|":z>.53?"-":".";
          P(x,y+j,ch,T(col,reflection*(.64-t*.35)*(.56+.53*z)),(ch==="="&&x%4===0)?4:0);
        }else{
          const ch=z>.80?"~":z>.69?"-":z>.56?".":" ";
          P(x,y+j,ch,T(c,(.49+.38*z)*(.73+.32*t)),z>.79&&x%3===0?3:0);
        }
      }
    }
  }
  // Long exposures pick out a narrow, broken vertical band below the light.
  function shine(x,y,h,r,c="steel"){
    for(let j=0;j<h;j++){
      const u=R(r*(.32+j/h*.7)), center=x+R(2*sin(j*1.7));
      for(let i=-u;i<=u;i++){
        const p=q((i+u)/6,j*1.3,121)+.34-.5*abs(i/u);
        if(p>.53)P(center+i,y+j,p>.9?"=":"-",T(c,(p-.08)*(1-.43*j/h)),i%4===0?3:0);
      }
    }
  }
  function earth(base,seed,c="slate"){
    for(let y=base;y<72;y++){
      const t=(y-base)/(72-base);
      for(let x=0;x<200;x++){
        const v=q(x/(5+14*t),y*.93,seed);
        P(x,y,v>.85?"-":v>.62?".":" ",T(c,v*.84));
      }
    }
  }
  function stone(x,y,r,h,c="steel",light=1,seed=x){
    // y is the supporting plane, top facets lean into the light.
    const skew=g(seed,24)-.5;
    for(let j=0;j<h;j++){
      const v=j/max(h-1,1);
      const a=R(r*(.68+.34*sin(PI*(v*.9+.04)))+skew*v),dx=R(r*(1-v)*skew*.45);
      for(let i=-a;i<=a;i++){
        const u=i/a;
        const edge=i===-a||i===a;
        const cap=v<.31+u*.135;
        const facet=u<-.63+.34*v;
        const ch=j===0?"_":edge?j<h*.44?i<0?"/":"\\":j<h*.65?"|":i<0?"\\":"/":
          j===h-1?"_":cap?v<.24?"-":".":facet?":":u<.42?".":" ";
        const ink=(j===0?1.27:edge?1.12:cap?1.14:facet?.87:.44)*(1-.24*v-.22*u);
        P(x+dx+i,y-h+j+1,ch,T(c,light*ink));
      }
    }
  }
  function pebble(x,y,r,h,c,light,seed){
    // Top and bottom ledges follow the silhouette; no loose diagonal ends.
    const skew=g(seed,5)-.5,tilt=R(skew*r*.56),offset=R((g(seed,36)-.5)*r*.45);
    const rows=[];
    for(let j=0;j<h;j++){
      const v=(j+.45)/h*2-1;
      const arc=sqrt(max(0,1-v*v));
      const a=R(r*(.28+.72*arc));
      const dx=R(v*tilt);
      rows.push([dx-a,dx+R(a*(.89+skew*v*.39))]);
    }
    for(let j=0;j<h;j++){
      const [l,u]=rows[j],v=j/(h-1);
      for(let i=l;i<=u;i++){
        const a=(i-l)/(u-l);
        const cap=i<(rows[j-1]?.[0]??50)||i>(rows[j-1]?.[1]??-50);
        const foot=i<(rows[j+1]?.[0]??50)||i>(rows[j+1]?.[1]??-50);
        const edge=i===l||i===u;
        const t=v+.26*a+.1*sin(i*.22+seed)-.07*cos(seed);
        const ch=j===0?"-":j===h-1?"_":edge?v<.33?i===l?"/":"\\":v>.67?i===l?"\\":"/":i===l?"(":")":
          cap?"_":foot?"-":t<.28?"-":a<.22?":":a<.55?".":" ";
        const lit=cap?1.03:edge?1.05:foot?.68:t<.29?.79:.34+.43*(1-a);
        const tint=cap?M(c,"ice",.29):c;
        P(x+i+offset,y-h+j+1,ch,T(tint,light*lit*(1.17-.28*v-.18*a)));
      }
    }
  }
  function cairn(x,y,r,n,c="steel",light=1){
    let top=y;
    for(let i=0;i<n;i++){
      const w=max(3,R(r*(1-i*.79/n)*(i%3===1?.84:1))),h=max(3,R(w*(i%3===1?.81:.47+g(i,x)*.13)));
      pebble(x+R(r*.11*sin(i*3.5)),top,w,h,c,light,x+i);
      top-=h;
    }
    return top;
  }
  function grasses(x,y,r,h,c="jade",seed=x){
    for(let j=0;j<r;j++){
      const v=R((g(seed,j)-.5)*r*1.8);
      const a=x+R(v*.48),dy=R(h*(.35+.65*g(j,seed)));
      U([[a,y],[a+R(v*.3),y-R(dy*.72)],[a+v,y-dy]],T(c,.56+.5*g(v,j)));
      if(j%4===1&&dy>6)S(a+v-1,y-dy-1,v<0?"//":"\\\\",T("oak",.72));
    }
  }
  function lily(x,y,h=9,shade=1){
    const a=x+R(2*cos(x*.7)),b=y-h;
    L(x,y,a,b,T("jade",.91*shade));
    if(h>6){
      D(a-4,b-3,[" .\\   /. ","( -. .- )"," '-*#*-' ","   \\|/   "],["wine",T("red",shade*.88),T("red",shade*1.15),T("wine",shade)]);
      S(a-1,b-2,"\\|/",T("oak",.86*shade));
      if(h>=8){S(a-5,b-1,"{*~",T("red",1.17*shade));S(a+3,b-1,"~*}",T("red",1.14*shade));}
      S(a-2,b,"\\*/\\/",T("wine",1.03*shade));
    }else S(a-2,b,"\\*+*/",T("red",.86*shade));
  }
  function flowers(x,y,scale=1){
    for(const [dx,dy,h] of [[-6,-2,6],[4,-1,12],[11,1,5],[-2,0,8]])lily(x+dx,y+dy,R(h*scale),scale*(.96+.18*sin(x+dy)));
    grasses(x+1,y,7,4,"pine");
  }
  function spirit(x,y,h=5){
    const a=R(sin(x)*2);
    U([[x,y-2],[x+a+1,y-4],[x+a-1,y-h-1],[x+a+2,y-h-3]],T("cyan",.62));
    D(x-2,y-2,["  .  "," /+\\ ","( * )"," '-' "],["mint","cyan","ice","steel"]);
    P(x,y,"*","ice",2);
  }
  return {disk,heavens,ridge,water,shine,earth,stone,cairn,grasses,lily,flowers,spirit};
}
