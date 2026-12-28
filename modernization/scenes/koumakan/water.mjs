export const water = ["lakeside","lake","lakebottom","retibing","cirno-bing","daiseisei"];

export function drawWater(id,k) {
  const {g,put,text,line,stroke,fill,round,field,grain,tone,blend,stamp,windowSpan} = k;

  // Gabled skyline and a pair of low wings, half lost in the far bank.
  function house(x,y,w,h,spire) {
    const rise=spire?w*2:w*.35;
    for(let i=-w;i<=w;i++) {
      const a=x+i, roof=round((1-Math.abs(i)/w)*(spire?rise:rise*.5)+(spire?0:rise*.5));
      for(let j=-roof;j<h;j++) {
        const pane=j>0&&j%4<3&&(i+w)%4===2;
        put(a,y+j,pane?"#":j===-roof?"_":!j?"=":j<0?"/":"|",
          pane?tone("oak",.9):tone(j<0?"plum":"slate",j===-roof?1.35:i<w*.4?.73:.48),pane?1:0);
      }
    }
    if(spire) {
      line(x,y-rise-2,x,y-rise,"steel");
      text(x-1,y-rise-2,"-+-","ice");
    }
  }
  function lake(shore,inside=false) {
    const horizon=inside?32:shore?36:31, moon=inside?cx:shore?69:144;
    k.stars(0,1,200,20,inside?18:34);
    k.moon(moon,inside?22:11,inside?4:6,shore);
    // Two folds of shoreline. Keep the distant peaks paler and quieter.
    for(let band=0;band<2;band++) for(let x=0;x<200;x++) {
      const d=Math.abs(x-(shore?78:130))/125;
      const height=round(2+(5+d*19)*(field(x/46,band,12)+.27*field(x/11,band,24))*(band?.55:1));
      for(let i=0;i<height;i++) {
        const edge=i===height-1;
        put(x,horizon-i,edge?"_":band?"|":":",tone(band?"pine":"steel",edge?.82:.23+.34*(1-i/height)));
      }
    }
    if(!shore&&!inside) {
      house(66,23,29,8,false);
      for(const [x,w,h] of [[37,4,11],[84,4,12],[49,4,14],[68,6,15],[95,3,9]]) house(x,horizon-h,w,h,true);
    }
    for(let n=0;n<65;n++) {
      const x=round(grain(n,1)*199),h=round(1+grain(n,3)*8*(.35+Math.abs(x-103)/110));
      for(let j=0;j<h;j++) {
        const r=round(j*.42);
        text(x-r,horizon-h+j,"/".repeat(2*r+1),blend("jade","night",.32+j/h*.63));
      }
    }
    // Narrow, horizontal threads of lake mist, turning up before the islands.
    for(let y=horizon-9;y<=horizon;y++) for(let x=0;x<200;x++) {
      const n=field(x/49,y*.67,7);
      if(n>.46+(horizon-y)*.027) put(x,y,n>.72?"=":"-",tone("ice",.36+n*.43));
    }
    for(let y=horizon+1;y<72;y++) for(let x=0;x<200;x++) {
      const z=y-horizon, n=field(x/(4+z*.36),y,16);
      const p=round(x+(n-.45)*z*.39), q=(horizon-z)*200+p;
      const spec=Math.abs(x-moon)<(6+z*.43)*n;
      if(spec&&n>.34) put(x,y,n>.53?"=":"-",tone("ice",.38+n*.83),4);
      else if(p>=0&&p<200&&g.c[q]&&g.c[q]!==" "&&n>.24)
        put(x,y,"-",tone(g.f[q],.75-z*.013),n>.63?3:0);
      else if(n>.61 || z===1) put(x,y,z===1?"=":"-",tone("steel",.31+n*.6),n>.78?3:0);
    }
  }
  function reeds(x,y,h,submerged=false) {
    for(let i=-4;i<=4;i++) {
      const height=round(h*(.54+.46*grain(x,i)));
      for(let j=0;j<height;j++) {
        const t=j/height, a=x+i*(.6+t*t*3)+(submerged?Math.sin(8*t+x)*3:0);
        const c=blend("pine",submerged?"cyan":"leaf",t*.8);
        put(a,y-j,t>.52&&Math.abs(i)>1?(i<0?"\\":"/"):"|",c);
        if(t<.54) put(a+1,y-j,"|",tone(c,.54));
        if(!submerged&&i%3===0&&j>=height-4) put(a,y-j,"#",tone("oak",.8+t*.3));
      }
    }
  }
  function jetty() {
    // The planks run across a diagonal, foreshortened pier.
    let last=0;
    for(let z=0;z<32;z++) {
      const x=round(106-2.9*z),w=round(29+2.45*z),y=43+z, dark=z===last;
      if(dark) last+=2+round(z/6);
      for(let i=0;i<w;i++) {
        const c=dark?"shade":i<2||i>w-3?"oak":tone("wood",.64+.66*field(i/24,y));
        put(x+i,y,dark?"=":i<2||i>w-3?"#":i===6||i===w-7?"o":z+1===last?"=":"-",c);
      }
    }
    for(const d of [0,1]) for(const z of [1,8,19,31]) {
      const x=round(106-2.9*z+d*(29+2.45*z)),y=43+z,r=2+round(z*.096),h=6+round(z*.46);
      k.post(x-r,y-h,2*r+1,h+4,"wood");
      text(x-r,y-h,"("+"=".repeat(2*r-1)+")","oak");
      for(let j=0;j<2;j++) text(x-r-1,y-h+2+j,"=".repeat(2*r+3),j?"bark":"oak");
      text(x-r-1,y+4,"~".repeat(2*r+3),"steel",3);
    }
  }
  if(id==="lakeside"||id==="lake") {
    lake(id==="lakeside");
    if(id==="lakeside") {
      jetty();
      for(const [x,h] of [[9,36],[24,21],[186,24],[197,30],[169,12]]) reeds(x,72,h);
    } else {
      // Drifting oval lily pads, with one cut in the near edge.
      for(const [x,y,r] of [[42,49,5],[28,52,7],[12,58,9],[85,60,8],[61,64,12],[34,68,17],[97,70,10]]) {
        for(let j=-round(r/4);j<=round(r/4);j++) {
          const w=round(Math.sqrt(r*r-(j*3.2)**2));
          for(let i=-w;i<=w;i++) if(j<=0||i<j||i>j*3)
            put(x+i,y+j,j<0?"_":"-",tone("jade",.84-j/r*1.7-i/r*.22));
        }
        text(x-round(r*.7),y+round(r/4)+1,"~".repeat(r),"slate",3);
      }
      for(const [x,y] of [[34,68],[85,60]]) stamp(x-5,y-3,["    /\\    "," \\ /  \\ / ","\\ ' /\\ ' /"," '====== ' "],["pearl","rose","plum","leaf"]);
    }
    return;
  }
  if(id==="lakebottom") {
    // View up through the rippled ceiling. The rock shelf slopes into a trench.
    for(let y=0;y<18;y++) for(let x=0;x<200;x++) {
      const n=field(x/(16-y*.68),y,28), d=Math.abs(x-122)/130+y/28;
      if(n>d*.6) put(x,y,n>.6?"=":"-",blend("cyan","night",d+.3-n*.5),n>.62?3:0);
    }
    for(let x=0;x<200;x++) {
      const y0=round(60-Math.abs(x-128)*.12+field(x/33,1)*9);
      for(let y=y0;y<=71;y++) {
        const n=field((x+y)/14,y*.55,4);
        if(y===y0||n>.42) put(x,y,"-",tone("steel",y===y0?.8:n*.65));
      }
    }
    for(const [x,y,w,h] of [[171,52,6,19],[79,56,8,12],[51,59,10,34],[18,62,15,45]]) {
      k.post(x,y-h,w,h,"jade");
      for(const j of [0,h-4]) k.ledge(x-3,y-h+j,w+6,4,3,-1,"steel");
    }
    for(const [x,y,h] of [[3,70,31],[33,73,20],[66,70,13],[171,71,23],[192,71,39]]) reeds(x,y,h,true);
    for(const [x,y] of [[68,26],[79,30],[104,22],[113,25],[88,23],[152,39],[138,43]])
      stamp(x,y,["  ____ ","><___o>"],["slate","cyan"]);
    for(let i=0;i<24;i++) {
      const x=95+round(grain(i,1)*36),y=54+round(grain(i,7)*6);
      put(x,y,"*",i%3?"cyan":"ice",2);
    }
    k.motes(23,"steel","oO.",-.08);
    return;
  }

  const fairy=id==="daiseisei", nine=id==="cirno-bing";
  const cx=fairy?118:nine?79:105,cy=nine?30:31,rx=fairy?33:nine?26:44,ry=nine?16:21;
  lake(false,true);
  // Cut the room around an elliptical opening. Bend the joints round the
  // shell, bringing the floor seam forward at either side.
  for(let x=0;x<200;x++) {
    const u=(x-cx)/125,base=round(48+u*u*12);
    for(let y=0;y<72;y++) {
      const r=Math.hypot((x-cx)/rx,(y-cy)/ry);
      if(r<.96) continue;
      if(r<1.11) {
        const cost=(y-cy)/ry;
        put(x,y,r<.99||r>1.08?"#":":",tone(fairy?"oak":"ice",.6+.32*cost+(r<.99?.4:0)));
      } else if(y<base) {
        const v=round(y-u*u*10),j=(v+90)%10;
        const i=round(Math.asin(u)*126+(Math.floor(v/10)%2)*15+60)%30;
        if(fairy) {
          const grainX=round(x+10*Math.sin(y/19+u))%13;
          put(x,y,grainX===0?"|":":",tone("wood",(grainX===0?.8:.22)+.16*field(x/7,y/14)));
        } else {
          const col=blend(nine?"cyan":"violet","steel",.2+.5*x/200);
          const edge=i===0||j===0, slope=.36+.38*(1-Math.abs(u))+.23*(j/10);
          put(x,y,i===0?"|":j===0?"_":j===1?"-":":",tone(col,edge?slope*1.35:j===1?.3:slope*.64));
        }
      } else {
        const n=field((x-y)/16,y*.73,5);
        put(x,y,y===base?"=":n>.49?"-":" ",tone(fairy?"oak":"steel",y===base?.92:n*.77));
      }
    }
  }
  for(let j=1-ry;j<ry;j++) {
    const a=round(rx*Math.sqrt(Math.max(0,.96**2-(j/ry)**2)));
    if(a>2) windowSpan(cx-a+1,cy+j,2*a-1);
  }
  if(fairy) {
    for(let i=-3;i<=3;i++) line(cx+i*22,49,cx+i*65,71,"bark");
    for(const d of [-1,1]) {
      k.post(cx+d*15-1,15,3,34,"oak");
      for(const x of d===1?[173,189]:[10,25,38]) {
        line(x,0,x,20,"jade");
        for(let y=1;y<20;y+=4) text(x-2,y,y%8===1?"<)|  ":"  |(>","leaf");
      }
    }
    k.ledge(78,46,77,3,-3,-1,"wood");
    for(const x of [19,56,171]) {
      line(x,0,x,13,"wood");
      stamp(x-5,13,["    _o_    ","  /=====\\  "," /|     |\\ ","  |     |  ","  '====='  "],"oak");
      text(x-2,16,"*###*","light",1);
    }
    k.chest(5,37,40);
    k.vase(22,28,"rose");
    k.books(32,34,4);
    k.table(82,51,43);
    k.tea(87,48);
    k.vase(153,46,"violet");
    for(const x of [6,24,37,177,191]) {
      k.sprig(x,71,6,-16,"rose",.71);
      k.sprig(x,71,-6,-12,"light",.55);
    }
    return;
  }
  // Three clean facets per shard; the narrow return face picks up the sky.
  function ice(x,y,w,h) {
    const dir=Math.sign(h),H=Math.abs(h);
    for(let j=0;j<H;j++) {
      const f=j/H, span=round(w*(1-f**(dir<0?1.6:4)));
      for(let i=-span;i<=span;i++) {
        const edge=Math.abs(i)===span;
        const a=x+i+round(f*(x<100?1:-1)*w*.62);
        const col=edge?"ice":i<-.35*span?"cyan":i<span*.32?"steel":"slate";
        put(a,y-j*dir,edge?"|":i===0?"/":i<-.35*span?"#":":",tone(col,.48+f*.68),edge&&j===H-1?2:0);
      }
    }
  }
  if(nine) {
    for(const [x,w,h] of [[8,7,19],[19,4,10],[139,5,12],[162,8,19],[177,6,14],[194,9,23]]) ice(x,0,w,-h);
    k.ledge(138,22,34,11,-4,-2,"steel");
    for(const x of [141,168]) line(x,8,x,21,"ice");
    stamp(141,24,["#   #  ###        #### ","##  # #   #      #    #","# # # #   #       #####","#  ## #   #           #","#   #  ###   ##   #### "],"ice");
    k.ledge(122,48,52,9,-12,-5,"steel");
    k.cushions(127,44,39,1,"cyan");
    k.table(33,53,34,"ice");
    k.tea(34,49);
    for(const [x,w,h] of [[4,9,32],[18,6,19],[91,4,7],[188,10,32],[173,6,15]]) ice(x,69,w,h);
  } else {
    for(let i=0;i<19;i++) ice(3+11*i,0,3+i%4,-round(3+Math.abs(i-9)*2+grain(i,2)*7));
    for(const [x,w,h] of [[36,8,34],[21,11,44],[170,12,41],[156,5,26]]) ice(x,55,w,h);
    k.ledge(41,51,46,8,10,-6,"slate");
    k.cushions(46,46,36,2,"violet");
    k.table(119,52,29,"steel",5);
    k.vase(141,47,"ice");
    k.books(116,54,4);
    for(const [x,w,h] of [[3,12,54],[22,9,25],[189,13,45],[169,9,21],[154,6,12]]) ice(x,72,w,h);
  }
}
