// Form and shadow are carried by the glyphs alone, on a pure black ground.
export function strokes(kit) {
  const {put,text,round,blend,tone,grain,field,line,fill,shadow}=kit;
  const ink=c=>tone(c,1);
  function post(x,y,w,h,c) {
    for(let i=0;i<w;i++) {
      const u=i/(w-1);
      for(let j=0;j<h;j++) {
        const k=.24+1.1*Math.exp(-((u-.18)**2)/.075)+(i===w-1?.27:0);
        put(x+i,y+j,i===0||i===w-1?"|":i===1?":":i===2?"'":" ",
          tone(c,k*(.57+.43*Math.sin(Math.PI*(j+1)/(h+1))**.46)));
      }
    }
  }
  function ledge(x,y,w,h,dx,dy,c) {
    const b=y+h-1;
    kit.ledge(x,y,w,h,dx,dy,c);
    for(let j=1;j<h-1;j++) {
      for(let i=1;i<w-1;i++)
        put(x+i,y+j,j===1?"=":" ",tone(c,.26+.27*(1-i/w)));
    }
    for(let i=1;i<w-1;i++) {
      put(x+i,y,"_",tone(c,1.42-.62*i/w));
      if(h>1) put(x+i,b,"-",tone(c,.56));
    }
  }
  function table(x,y,w,c="wood",h=7) {
    const l=x-h,r=x+w+h;
    shadow(l,y+h+2,r-l,7);
    for(const a of [l+3,r-6,x+4,x+w-7]) post(a,y+h,4,a===l+3||a===r-6?7:4,c);
    for(let j=0;j<h;j++) {
      const a=x-j,b=x+w+j;
      fill(a,y+j,b-a+1,1);
      if(!j) text(x,y,"_".repeat(w),c);
      else for(let i=a+1;i<b;i++) {
        const u=(i-a)/(b-a);
        const k=.35+.57*Math.exp(-((u-.27)**2)/.083)-.18*j/h;
        put(i,y+j,j%4===0?"-":u<.6?".":" ",tone(c,k));
      }
      put(a,y+j,"/",tone(c,1.28)); put(b,y+j,"\\",tone(c,.76));
    }
    ledge(l,y+h,r-l+1,3,0,0,c);
    text(l+3,y+h+1,"[=]","bark"); text(r-5,y+h+1,"[=]","bark");
  }
  function chest(x,y,w,c="wood") {
    shadow(x,y+15,w+5,4);
    ledge(x,y,w,16,x<100?7:-7,-3,c);
    for(let j=0;j<4;j++) {
      const b=y+4*j;
      text(x+1,b,"-".repeat(w-2),tone(c,j?.72:1));
      text(x+round(w/2)-2,b+2,"o--o","oak");
    }
  }
  function books(x,y,n) {
    let a=x;
    for(let i=0;a<x+n*3-2;i++) {
      const w=Math.min(x+3*n-a,3+round(grain(a,y)*3));
      const h=4+round(field(i/2,y,21)*4);
      const c=["jade","steel","wood","slate","bark"][Math.floor(grain(a,y+1)*5)];
      fill(a,y-h,w,h);
      line(a,y-h,a,y-1,tone(c,1.22),"|");
      line(a+1,y-h,a+1,y-1,tone(c,.78),":");
      text(a+1,y-h,"_".repeat(w-2),tone(c,.71));
      if(i%3!==1) text(a+1,y-h+2,"-".repeat(w-2),tone("oak",.88));
      a+=w;
    }
  }
  function screen(x,y,w,h,c="oak",sil=false) {
    const warm=["oak","wood","light"].includes(c);
    const paper=warm?[239,180,104]:ink(c);
    for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
      const a=i%6===0||i===w-1,b=j%4===0||j===h-1;
      const k=Math.sin(i/w*Math.PI)*Math.sin(j/h*Math.PI);
      const cast=sil && i<w*.43 && j>h*.64+Math.sin(i*.45)*1.6;
      put(x+i,y+j,a&&b?"+":a?"|":b?"-":cast?" ":warm?"#":":",
        a||b?tone("wood",.66):tone(paper,(warm?.51:.48)+k*.58));
    }
  }
  function roof(cx,y,top,span,h,trim="wood",green=false) {
    const slope=t=>round(top+(span-top)*t**1.5);
    const tile=green?[153,198,176]:[170,188,221];
    const lip=green?[38,68,58]:[46,58,85];
    for(let j=0;j<=h;j++) {
      const t=j/h,r=slope(t),prev=slope(Math.max(0,(j-1)/h));
      for(let i=-r;i<=r;i++) {
        const edge=Math.abs(i)===r,hip=Math.abs(i)>prev;
        const side=Math.abs(i)>top;
        const ch=edge?(i<0?"/":"\\"):hip?"_":i%2===0?(side?(i<0?"/":"\\"):"|"):j%2?"'":":";
        const k=(i%2===0?1:.57)*(i>top?.64:i< -top?1.14:1);
        put(cx+i,y+j,ch,edge||hip?blend("ice","steel",t):tone(blend(tile,lip,t),k));
      }
    }
    text(cx-top-1,y-1,"_".repeat(2*top+3),"ice");
    for(let i=-span;i<=span;i++) {
      const b=y+h-round(1.6*(i/span)**10);
      put(cx+i,b,"=",tone("steel",.9));
      put(cx+i,b+1,i%7===0?"|":"-",tone(trim,.59));
      put(cx+i,b+2,i%7===0?"V":" ",tone(trim,.76));
    }
  }
  function moon(x,y,r,crescent=false) {
    for(let j=-r;j<=r;j++) {
      const width=round(1.65*Math.sqrt(r*r-j*j+.25));
      for(let i=-width;i<=width;i++) {
        if(crescent&&((i-r*.72)/1.65)**2+(j+r*.27)**2<(r*.93)**2) continue;
        const q=(i*i/2.72+j*j)/(r*r);
        put(x+i,y+j,i===-width?"(":i===width?")":q<.65?"#":"*",
          blend([147,159,175],[251,244,214],1-q*.72));
      }
    }
  }
  // Short directional strokes follow the edge of each cluster. Keep the
  // undersides quiet and separate neighbouring clumps with negative space.
  function canopy(blobs,colors,seed) {
    for (const [cx,cy,rx,ry] of blobs) {
      for(let j=-Math.ceil(ry);j<=ry;j++) for(let i=-Math.ceil(rx);i<=rx;i++) {
        const x=cx+i,y=cy+j,u=i/rx,v=j/ry;
        const f=field(x/4,y/2,seed), d=u*u+v*v+.51*(f-.5);
        if(d>1 || grain(x,y,seed)>.86) continue;
        const b=Math.min(1,Math.max(0,.38-.28*u-.48*v+(f-.5)*.5));
        const c=b<.6?blend(colors[0],colors[1],b/.6):blend(colors[1],colors[2],(b-.6)/.4);
        const ch=d>.85?"'":f<.36?"-":f>.64?(u>0?"\\":"/"):f>.57?"~":b>.48?":":" ";
        put(x,y,ch,tone(c,.72+.39*b));
      }
    }
  }
  function cherry(x,y,d) {
    for(let i=0;i<5;i++) {
      kit.stroke([[x+i,y],[x+3*d+i,y-16],[x+17*d+i,y-30],[x+22*d+i,y-40]],
        tone("wood",i<2?.78:.36));
    }
    for(const [a,b,u,v] of [[3,16,1,30],[8,21,13,38],[17,30,38,34],[21,37,46,40]]) {
      kit.stroke([[x+a*d,y-b],[x+(a+6)*d,y-b-5],[x+u*d,y-v]],"bark");
    }
    canopy([[x+6*d,y-29,14,7],[x+36*d,y-34,16,6],[x+18*d,y-38,22,8],
      [x+43*d,y-41,14,5]],["pine","jade","leaf"],57);
  }
  function pine(x,y,h,c) {
    line(x,y,x,y-h,"bark");
    for(let j=0;j<h*.88;j++) {
      const r=round((j%6*.88+j*.34)*.85);
      for(let i=-r;i<=r;i++) {
        const edge=Math.abs(i)===r;
        if(!edge && grain(x+i,j)<.25) continue;
        put(x+i,y-h+j,edge||i%4===0?(i<0?"/":"\\"):j%3?" ":"-",tone(c,(edge?1.16:.84)*(1-.39*i/(r+1))));
      }
    }
  }
  function barrel(x,y,c="wood") {
    kit.barrel(x,y,c);
    for(const j of [1,3,4,6]) for(let i=1;i<14;i++)
      put(x+i,y+j,i%4?" ":"|",tone(c,1-i/18));
  }
  return {...kit,post,ledge,table,chest,books,screen,roof,moon,canopy,cherry,pine,barrel};
}
