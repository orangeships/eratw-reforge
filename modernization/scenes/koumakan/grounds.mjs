// The approach, parterre, herb garden and four sheltered lookouts.
// Draw scenery first. Everything on this side of the gallery then cuts the rain.
export const grounds = ["gate","garden","backyard","e-balcony","w-balcony","terrace","balcony"];

export function drawGround(id,kit) {
  const {put,text,line,fill,stroke,tone,blend,round,grain,field,stars,moon,post,ledge,windowSpan} = kit;
  const {abs,sin,cos,PI,max,min,sqrt} = Math;
  const lerp=(a,b,t)=>a+(b-a)*t;
  const seed=grounds.indexOf(id)*7;
  const sky=(horizon,rose=false)=>{
    stars(0,0,200,horizon-6,48);
    for(let layer=0;layer<3;layer++) for(let x=0;x<200;x++) {
      const h=round((.27+.73*field(x/30,layer,seed)+.14*field(x/7,layer,seed+1))*(20-layer*6));
      for(let i=0;i<h;i++) {
        const k=i/h;
        const c=rose?blend("slate","rose",.62-layer*.23):blend("slate","jade",layer*.41);
        put(x,horizon-i,i===h-1?"_":i%2?":":".",tone(c,.38+k*.62));
      }
    }
  };
  function water(horizon,rose=false) {
    for(let y=horizon+1;y<=64;y++) for(let x=0;x<200;x++) {
      const v=field(x/11,y,seed),sun=rose&&abs(x-67)<(v+.2)*(y-horizon+3);
      if(v<.45&&!sun) continue;
      put(x,y,v>.65?"-":".",tone(sun?"rose":"steel",v*.86),v>.66?3:0);
    }
  }
  // Cypress crowns use long vertical strokes. Leaves only break the outline.
  function cypress(x,y,h) {
    const w=h*.24;
    line(x,y,x,y-h,"bark");
    for(let j=0;j<h-2;j++) {
      const t=j/h,r=1+w*(.42*t+.6*sin(PI*t))*(.81+.29*grain(x,j));
      for(let i=-round(r);i<=round(r);i++) {
        const u=i/r,lit=.48-.36*u+.22*field((x+i)/3,j/3,7);
        put(x+i,y-h+j,abs(u)>.86?":":u<-.32?"/":"|",tone("jade",lit*(1.16-.65*t)));
      }
    }
  }
  function hedge(cx,y,w,h,flowers=false) {
    for(let i=-w;i<=w;i++) {
      const u=i/w,d=round(h*sqrt(1-u*u)),top=y-d+round(field(i/3,cx,seed)*1.4);
      for(let j=top;j<=y+round(d*.27);j++) {
        const light=.85-.27*u-(j-top)/h*.54+field(i/4,j/2,seed)*.35;
        const bud=flowers && j<=top+2 && grain(i,j,cx)>.81;
        put(cx+i,j,bud?"*":j===top?"o":j<=top+2?"%":":",
          bud?blend("red","pearl",grain(j,i)):tone("jade",light));
      }
    }
  }
  // Sloping cornices, continuous mansard roof, alternating deep and lit bays.
  function wing(x0,x1,y0,y1,h0,h1,count,levels=2) {
    for(let x=x0;x<=x1;x++) {
      const t=(x-x0)/(x1-x0),h=round(lerp(h0,h1,t)),b=round(lerp(y0,y1,t)),top=b-h;
      const p=t*count*h0/lerp(h1,h0,t), u=abs((p%1)-.5)*2;
      const c=blend("slate","steel",.22+.45*t);
      const roof=round(h*.33);
      for(let i=0;i<=roof;i++) {
        const k=i/roof;
        put(x,top-i,!i?"=":i===roof?"_":u>.88?"|":"/",
          !i?"steel":i===roof?"rose":tone("wine",.43+.77*k));
      }
      for(let j=1;j<=h;j++) {
        const v=(j/h*levels)%1;
        const sill=v>.79 && v<.88;
        const window=u<.46 && v>.14+u*.43 && v<.79;
        const lit=grain(Math.floor(p),Math.floor(j/h*levels),seed)>.46;
        const col=window?(u<.08||abs(v-.47)<.044?"shade":lit?blend("oak","light",v):tone("ice",.64)):
          sill||v===0?"steel":u>.91?"slate":tone(c,(.36+.47*v)*(u>.53?.93:.45));
        const behindGate=id==="gate" && top+j>=26;
        put(x,top+j,window?(u<.08?"|":"#"):sill||!v?"-":u>.66?"|":":",
          behindGate?tone(col,.4):col,window&&lit&&!behindGate?6:0);
      }
    }
  }
  // Round towers have an illuminated bevel on the left and a dark return.
  function tower(x,y,r,h,clock=false) {
    const e=y-h, a=round(r*1.58);
    for(let j=0;j<=h;j++) for(let i=-r;i<=r;i++) {
      const u=i/r,v=j/h,belt=j===h||j===0||j===round(h*.54);
      const lit=.68-.3*u+.25*cos(u*PI);
      const win=abs(u+.14)<.22 && ((v>.16+abs(u+.14)*.5&&v<.42)||(v>.67+abs(u+.14)*.5&&v<.9));
      put(x+i,e+j,belt?"=":win?"#":abs(u)>.87?"|":u>.26?":":"|",
        win?blend("oak","light",v):tone("steel",lit*(belt?1.2:j<3?.4:.83)),win?1:0);
    }
    for(let j=1;j<=a;j++) {
      const w=round((r+2)*(1-j/a)**1.26);
      for(let i=-w;i<=w;i++) {
        const u=i/(w+1);
        put(x+i,e-j,j===1?"=":i<0?"/":"\\",
          j===1?"rose":tone(u<0?"red":"wine",(.68+.28*cos(PI*u))*(1.22-.6*j/a)));
      }
    }
    line(x,e-a,x,e-a-4,"oak");
    put(x,e-a-4,"+","light");
    if(clock) {
      const cy=e+round(h*.28);
      for(let j=-5;j<=5;j++) for(let i=-8;i<=8;i++) {
        const q=(i/8)**2+(j/5)**2;
        if(q<1.05) put(x+i,cy+j,q>.76?"o":q>.58?".":" ",q>.76?"oak":"pearl");
      }
      line(x,cy,x-4,cy-2,"light");line(x,cy,x+2,cy-3,"light");put(x,cy,"o","light");
    }
  }
  function lamp(x,y) {
    text(x-1,y-4,".^.","oak");
    text(x-3,y-3,"/=====\\","steel");
    for(let j=0;j<3;j++) {
      text(x-2,y-2+j,"|   |","oak");text(x-1,y-2+j,"*#*","light",1);
    }
    text(x-2,y+1,"'==='","steel");
  }
  // Two leaves of a close-set iron gate with a scalloped crown.
  function fence(start,end,base,height,gate=false) {
    for(let x=start;x<=end;x++) {
      const u=(x-start)/(end-start),b=round(base(x));
      const h=round(height*(gate?.77+.23*cos(PI*(u-.5)*2):1));
      const bar=(x-start)%4===0,frame=x===start||x===end||gate&&abs(u-.5)<.025;
      for(let j=0;j<=h;j++) {
        const rail=j===h||j===h-3||j===0||j===round(height*.42);
        const panel=gate&&j<height*.42;
        if(!frame&&!bar&&!rail&&!panel) continue;
        put(x,b-j,rail?"=":panel&&!bar?":":"|",rail?(gate?"oak":"steel"):frame?"rose":
          gate?tone("red",bar?1.23:.42+.55*j/height):"slate");
      }
      if(bar) {
        put(x,b-h-1,"|","steel");put(x,b-h-2,"^",gate?"light":"ice");
      }
    }
    if(gate && height>12) {
      const mid=round((start+end)/2),y=round(base(mid)-height*.64);
      for(const d of [-1,1]) {
        stroke([[mid,y-5],[mid+9*d,y],[mid,y+5]],"oak");
        text(mid+d*4-1,y,"<o>","light");
      }
    }
  }
  function pier(x,y,h) {
    post(x-4,y-h,9,h,"steel");
    for(const j of [y-h,y-h+4,y-4,y-1]) ledge(x-5,j,11,2,1,-1,"steel");
    lamp(x,y-h-2);
  }
  // A fan of paving stones, mapped between two trapezoid edges.
  function path(y,x,to,w,r) {
    for(let j=y;j<72;j++) {
      const t=(j-y)/(72-y),cx=round(lerp(x,to,t)),s=round(lerp(w,r,t));
      const z=116/(j-y+7),seam=Math.floor(z)!==Math.floor(116/(j-y+8));
      for(let i=-s;i<=s;i++) {
        const edge=abs(i)>=s-1;
        const tile=round((i/s+1)*4);
        const joint=abs(i-round((tile/4-1)*s))<.6;
        put(cx+i,j,edge?"=":seam?"-":joint?"/":" ",tone("steel",edge?.85:seam?.55:.31));
      }
    }
  }
  if(id==="gate") {
    sky(38);
    wing(63,192,35,32,15,11,15);
    tower(140,36,9,16);tower(73,36,8,15);tower(106,37,9,17);
    for(const x of [9,23,39,50,161,171,186,199]) cypress(x,47,18+round(grain(x,0)*24));
    for(let i=0;i<12;i++) hedge(i*19,49,14,7);
    path(41,111,60,15,65);
    const base=x=>64-x*.107;
    fence(0,57,base,19);fence(57,128,base,26,true);fence(128,199,base,16);
    for(const x of [8,57,128,173]) pier(x,round(base(x)),round(34-x*.057));
    hedge(12,69,27,11,true);hedge(39,65,13,7);hedge(162,59,32,9,true);hedge(199,63,27,13);
    hedge(153,70,27,8);hedge(185,71,17,11,true);
    return;
  }
  if(id==="garden") {
    sky(41);
    tower(76,44,7,22);tower(190,44,9,20);
    wing(25,93,42,47,17,23,7);
    wing(93,200,47,40,23,16,10);
    tower(29,44,8,21);tower(94,48,11,24,true);tower(166,45,8,21);
    for(const x of [3,15,42,153,178,195]) cypress(x,49,x<20?32:x>170?39:15);
    for(let i=0;i<10;i++) if(i!==4) hedge(i*23,49,15,6,i%2);
    for(let i=-7;i<=7;i++) {
      const h=7+round(sqrt(49-i*i)*.47);
      for(let j=0;j<=h;j++) put(94+i,47-j,j===h?"=":"|",
        j===h||abs(i)===7?"oak":i===0?"wood":"wine");
    }
    path(47,94,159,10,40);
    // Low clipped hedges around a sunken oval basin.
    for(let i=0;i<2;i++) {
      const x=i?139:0;
      for(let j=0;j<(i?6:8);j++) hedge(x+j*12,54,10,5,true);
    }
    for(let j=-7;j<=7;j++) for(let i=-51;i<=51;i++) {
      const q=(i/51)**2+(j/7)**2;
      if(q>1.02) continue;
      const rim=q>.76;
      const wave=!rim&&grain(round(i/5),j)>.65;
      put(62+i,60+j,rim?"=":wave?"-":".",
        rim?tone("ice",.74-j*.032):blend("slate","cyan",field(i/9,j,6)),wave?3:0);
    }
    for(let i=-3;i<=3;i++) {
      for(let j=-14;j<=14;j++) {
        const y=round(47+abs(i)*.8+j*j*.043);
        put(62+j+i*3,y,"'","ice",5);
      }
    }
    post(59,48,7,12,"steel");
    ledge(54,46,17,2,1,-1,"ice");ledge(56,57,13,3,1,-1,"steel");
    for(const x of [9,24,46,75,103]) hedge(x,72,18,7,true);
    hedge(197,59,17,9,true);
    return;
  }
  if(id==="backyard") {
    sky(36);
    wing(118,199,39,48,12,24,8);tower(128,41,7,18);
    for(const x of [3,20,34,54,75,93,108]) cypress(x,42,16+round(24*grain(x,3)));
    fence(0,131,()=>42,10);
    for(let i=0;i<13;i++) hedge(i*17,45,12,6);
    path(43,127,62,9,24);
    // Raised beds and three tiers of herbs sweep past a trellised walk.
    for(let n=0;n<3;n++) {
      const y=[49,58,70][n],r=10+n*3;
      for(const side of [-1,1]) {
        const end=round(127-(y-43)*2.3+side*(14+n*10));
        const start=side<0?0:end,stop=side<0?end:199;
        for(let x=start;x<=stop;x+=r) {
          hedge(x,y-2,r,4+n,n!==1);
          if(n===1) for(let d=-3;d<4;d++) {
            const top=y-8-round(cos(d*.58)*4);
            line(x+d,y-4,x+2*d,top,"leaf");
            for(let j=0;j<3;j++) put(x+d*2,top-j,"*",j===2?"pearl":"violet");
          }
        }
        ledge(start,y,stop-start+1,2+n,6,-2,"wood");
      }
    }
    for(const [x,y,h,w] of [[114,50,21,38],[88,59,28,58],[53,70,39,79]]) {
      for(const d of [-1,1]) post(x+d*round(w*.5),y-h,4,h,"wood");
      for(let i=0;i<=w+4;i++) {
        const j=round(y-h-h*.37*sin(i/(w+4)*PI));
        text(x-round(w*.5)+i,j,"=","oak");put(x-round(w*.5)+i,j+1,"-","wood");
        if(i%5===0) hedge(x-round(w*.5)+i,j,5,4,true);
      }
    }
    for(let i=0;i<4;i++) lamp(134+i*17,34+i);
    return;
  }

  const east=id==="e-balcony",west=id==="w-balcony",privateDeck=id==="balcony";
  if(east) {
    sky(31);water(31);
    for(let x=90;x<203;x+=7) cypress(x,42+round((x-90)*.09),5+round((x-90)*.12*grain(x,0)));
    for(let i=0;i<6;i++) hedge(102+i*18,46+i,16,7);
    tower(167,53,11,25);
  } else if(west) {
    sky(35,true);water(35,true);kit.disc(67,18,6,"rose");
    wing(86,199,50,52,12,20,10);
    tower(110,51,8,20);tower(174,53,13,25);
    for(let x=0;x<52;x+=8) cypress(x,47,8+round((56-x)*.38));
  } else if(privateDeck) {
    sky(32);water(32);moon(132,12,5,true);
    for(let j=0;j<3;j++) for(let i=0;i<25;i++) {
      const x=8*i+round(6*grain(i,j)),y=33+3*j+round(2*grain(j,i));
      if(x>100&&x<149) continue;
      text(x,y-1,"/^\\","slate");text(x,y,"|*|","oak",1);
    }
    for(let x=0;x<71;x+=11) cypress(x,50,12+round((76-x)*.38));
    for(let i=0;i<9;i++) hedge(i*26,49,16,7);
  } else {
    sky(23);water(23);
    for(let x=0;x<207;x+=9) cypress(x,32,4+round(9*grain(x,1)));
    path(30,125,82,6,42);
    fence(0,116,()=>32,4);fence(116,137,()=>32,7,true);fence(137,199,()=>32,4);
    for(let i=0;i<4;i++) {
      const y=35+round(4*i+i*i*.64);
      for(const d of [-1,1]) {
        const x=125-(y-30)+d*(12+(y-30));
        for(let j=0;j<9;j++) hedge(x+j*d*11,y,7+i,2+i,true);
      }
    }
    wing(0,58,57,45,21,11,5);
    tower(43,53,9,21);tower(9,59,13,29);
    wing(163,200,45,60,11,21,4);
    tower(173,52,7,17);
  }

  // The rail is closer to the eye at the end beside the entrance.
  const floor=x=>round(east?64-x*.108:west?43+x*.102:privateDeck?51+((x-100)/28)**2:56);
  for(let x=0;x<200;x++) {
    const b=floor(x);
    for(let j=0;j<b;j++) windowSpan(x,j,1);
    for(let y=b;y<72;y++) {
      const z=y-b,band=z===0||z===1||z===6||z===16;
      const seam=round((x-(west?36:145))/(y-26)*80)%71===0;
      put(x,y,band?"-":seam?x<100?"/":"\\":" ",band?"slate":"night");
    }
    const h=round((b-25)*.45),t=b-h;
    for(const y of [t,b-2]) {
      put(x,y,"=","ice");put(x,y+1,"-","slate");put(x,y+2,"=","steel");
    }
    if(x%9===0) {
      for(let y=t+3;y<b-2;y++) {
        const v=(y-t-3)/(h-5),r=round(2-1.58*sin(v*PI*1.38)**2);
        for(let i=-r;i<=r;i++) put(x+i,y,"|",tone("steel",1-i*.26));
      }
    }
  }
  function column(x,w) {
    const y=floor(x);
    post(x-round(w*.5),0,w,y+2,"steel");
    for(const j of [3,6,y-6,y-2,y+1]) ledge(x-round(w*.5)-2,j,w+4,3,2,-1,"steel");
  }
  const supports=east?[12,59,100]:west?[93,150,193]:privateDeck?[6,190]:[8,192];
  for(let i=1;i<supports.length;i++) {
    const a=supports[i-1],b=supports[i];
    for(let x=a;x<=b;x++) {
      const u=(x-a)/(b-a),h=round(2+22*(1-sqrt(1-(2*u-1)**2)));
      for(let j=0;j<h;j++) put(x,j,j===h-1?"=":j===h-3?"-":":",j===h-1?"steel":j===h-3?"oak":"night");
    }
  }
  for(const x of supports) column(x,x===100||x===93?7:12);
  if(east||west) {
    const x=east?36:171,y=east?17:14;
    line(x,0,x,y-3,"oak");lamp(x,y);
    for(let i=0;i<4;i++) hedge((east?0:161)+i*13,62,13,10,true);
    ledge(east?0:158,62,43,6,5,-2,"wood");
  } else if(privateDeck) {
    post(48,53,5,15,"wood");
    ledge(38,67,25,2,1,-1,"oak");
    ledge(28,52,45,3,6,-3,"wood");
    kit.tea(47,50);
    lamp(36,49);
    for(let j=0;j<4;j++) hedge(161+j*12,61+j*2,14,11,true);
  } else {
    for(const x of [28,170]) {
      post(x-5,41,11,16,"steel");ledge(x-7,40,15,3,2,-1,"ice");lamp(x,39);
    }
  }
}

