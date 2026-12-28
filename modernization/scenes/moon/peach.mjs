// A small family of low, wind-bent peach trees. Branch and blossom sites
// follow each other under reflection and foreshortening. Positive sign grows to the right.
export function orchard(k){
  const {put:p,text:s,stamp:d,grain:g,field:f,tone:t,blend:m,line:l}=k;
  const {abs,round:r,min,max,ceil,floor,sqrt,sin,cos,PI}=Math;
  function fruit(x,y,h=3,lum=1){
    l(x,y-h,x+1,y-h-2,t("wood",lum));
    s(x-3,y-h-2,"<==-+",t("leaf",lum));s(x+1,y-h-1,"'==>",t("jade",lum));
    for(let j=-h;j<=h;j++){
      const a=r((h+.46)*1.47*sqrt(1-(j/(h+.28))**2)*(1-j/h*.28));
      for(let i=-a;i<=a;i++){
        if(j===-h&&abs(i)<=1){p(x+i,y+j," ", "wood");continue;}
        const ch=abs(i)===a?j===0?i<0?"(":")":i*j>0?"/":"\\":j===-h||j===h?"-":i===1?":":i<0?"*":".";
        p(x+i,y+j,ch,t(m("rose","light",.34-.43*i/a),lum*(.91-.31*j/h)));
      }
    }
  }
  function tree(x,y,size,dir=1,lum=1,ripe=false,type=0){
    const scale=(a,b)=>[x+r(dir*size*a),y+r(size*b)];
    const line=(knots,h,light)=>{
      for(let j=1;j<knots.length;j++){
        const [ax,ay]=scale(...knots[j-1]),[bx,by]=scale(...knots[j]);
        const step=max(1,abs(by-ay),abs(bx-ax));
        for(let a=0;a<=step;a++){
          const v=a/step,x0=r(ax+(bx-ax)*v),y0=r(ay+(by-ay)*v);
          const w=max(0,r(size*h*(1-(j-1+v)/(knots.length-.73))));
          const vertical=abs(bx-ax)*.6<abs(by-ay);
          for(let i=-w;i<=w;i++){
            const ch=abs(i)===w?abs(bx-ax)>.75*abs(by-ay)?abs(bx-ax)>3*abs(by-ay)?"-":bx>ax?"/":"\\":"|":i===w-1?"|":i%2===0?":":".";
            const c=i===-w?t("wood",light):i===w?t("bark",light):i<0?t("shade",light):t("brass",light*.55);
            p(x0+(vertical?i:0),y0+(vertical?0:i),ch,c);
          }
        }
      }
    };
    function blossom(cx,cy,w,h,z,tier=1){
      const seed=z+91+type*17;
      const tint=tier===0?"iris":"plum",light=tier===0?"rose":"pearl";
      for(let v=-h;v<=h;v++)for(let u=-w;u<=w;u++){
        const a=u/(w+.25),b=v/(h+.25),q=f((u+cx)/6,(v+cy)/3.3,seed);
        const edge=1-a*a-b*b+(q-.5)*1.19;
        if(edge<0)continue;
        const curl=f((u+cx)/3,(v+cy)/2,seed+3);
        if(curl<.19&&edge<.59)continue;
        const value=min(1,max(.08,.49-.34*b-.12*a+.44*(q-.53)));
        const ch=edge<.11?"'":curl<.25?".":value>.7?curl>.58?"*":"o":value>.45?"*":curl>.58?":":".";
        const c=m(tint,light,(value-.45)*1.43);
        p(cx+u,cy+v,ch,t(c,lum*(.38+.72*value)*(tier===0?.83:1)));
      }
    }
    const knots=type===1?[[0,0],[-1,-11],[10,-23],[11,-34],[19,-44],[21,-55]]:[[0,0],[-4,-9],[1,-18],[-1,-29],[9,-36],[12,-48],[17,-54]];
    line(knots,5,lum);
    const root=type===1?[10,-23]:[1,-18];
    line([root,[-13,-27],[-19,-35],[-35,-37]],2.1,lum);
    line([root,[16,-24],[26,-33],[48,-35],[59,-42]],2.9,lum);
    line([[25,-33],[36,-41],[38,-47]],1.8,lum);
    line([[9,-36],[1,-44],[-10,-47],[-16,-53]],2,lum);
    line([[-15,-28],[-24,-27],[-35,-32]],1.7,lum);
    line([[11,-44],[23,-47],[28,-55]],1.35,lum);
    line([[47,-35],[51,-28],[55,-27]],1.5,lum);
    const groups=type===1?
      [[-28,-30,13,4],[-14,-36,10,4],[-10,-45,15,4],[3,-46,12,5],[17,-55,14,6],[33,-51,9,5],[38,-43,15,4],[54,-40,12,5],[57,-27,9,4],[22,-34,12,4]]:
      [[-26,-29,14,5],[-19,-37,12,4],[-10,-49,18,6],[10,-46,15,5],[20,-54,16,6],[34,-49,12,5],[43,-39,17,6],[58,-40,10,4],[54,-28,12,5],[24,-32,12,4],[3,-37,13,4]];
    groups.forEach(([a,b,w,h],idx)=>{
      const [xx,yy]=scale(a,b);
      blossom(xx,yy,r(w*size),max(1,r(h*size)),idx,idx%3===0?0:1);
      if(size>.48){
        const [px,py]=scale(a+w*.36,b-2.7);
        blossom(px,py,r(w*size*.55),max(1,r(h*size*.7)),idx+43);
      }
    });
    if(ripe)for(const [a,b,h] of (size<.8?[[39,-30,2.8],[12,-38,3]]:[[40,-31,3],[54,-20,2],[10,-39,2],[-15,-29,2.5],[22,-25,3],[30,-24,2]])){
      const [xx,yy]=scale(a,b);
      if(a===54)l(xx+2,yy-8,xx,yy-4,t("wood",lum));
      if(a===22||a===30)l(xx+(a===22?3:-4),yy-r(9*size),xx+1,yy-r(4*size),t("wood",lum));
      fruit(xx,yy,max(1,r(size*h)),lum);
    }
  }
  return {fruit,tree};
}

