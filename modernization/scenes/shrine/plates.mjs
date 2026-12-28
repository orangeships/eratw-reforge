// Hakurei plates. Coordinates are character cells, 6 by 10 pixels.
// A plate is painted back to front. Spaces in stamps cut out the plate below.
// Tags 1..6 are lamp, star, ripple, reflection, falling water and panel light. Sways are drawn above the base.
export const plates = [
  "approach", "niwa", "torii", "keidai", "aunn-home", "moriya-branch", "plaza", "temizuya", "saisenbako",
  "annex", "player-room", "washitsu", "doma", "bath", "toilet",
  "predecessor-hut", "ruined-hut", "inchling-room",
  "luna-room", "star-room",
  "ruins-front", "ruins-bridge", "ruins-corridor", "ruins-archive1", "ruins-lab",
  "ruins-kitchen", "ruins-warehouse", "ruins-washroom",
  "yumemi-room", "chiyuri-room",
];

const ink = {
  night:"233347", slate:"415873", steel:"718ca6", ice:"b7deeb", cyan:"60e4ef",
  shade:"422b2a", bark:"764337", wood:"b86a42", oak:"df9a58", light:"ffe4a2",
  red:"ed4b3b", wine:"8d2931", plum:"a06194", pearl:"ffd4d7", rose:"f18caa",
  pine:"16434a", jade:"327469", leaf:"7eaf74", mint:"acedd2", violet:"7974bb",
};
const shrinePalette = Object.fromEntries(Object.entries(ink).map(([key,hex]) =>
  [key, hex.match(/../g).map(pair => parseInt(pair,16))]));

export function paint(id, base, draw, palette=shrinePalette, outline=!draw&&!base&&id!=="niwa") {
  const W=200, H=72, size=W*H;
  const g=base?.g ?? {W,H,c:Array(size).fill(" "), f:Array(size), t:Array(size).fill(0)};
  g.t ??= Array(size).fill(0);
  const sways=base?.sways ?? [], particles=[], weatherWindows=[];
  // Mark glass at its depth. Stamps painted later occlude weather too.
  const glass = new Uint8Array(size);
  function windowSpan(x,y,w) {
    glass.fill(1,y*W+x,y*W+x+w);
  }
  let seed=167;
  const rand=()=> (seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296;
  const pick=s=>s[Math.floor(rand()*s.length)];
  const round=Math.round;
  function put(x,y,ch,col,tag=0) {
    x=round(x); y=round(y);
    if(x<0 || x>=W || y<0 || y>=H) return;
    if(!Array.isArray(rgb(col)) || ch.length!==1) throw Error(id+" invalid ink "+col+" "+ch);
    const i=x+y*W;
    glass[i]=0;
    g.c[i]=ch; g.f[i]=rgb(col); g.t[i]=tag;
  }
  function text(x,y,s,col,tag=0) {
    for(let i=0;i<s.length;i++) put(x+i,y,s[i],col,tag);
  }
  function stamp(x,y,lines,col) {
    lines.forEach((s,i)=>text(x,y+i,s,Array.isArray(col)?col[i%col.length]:col));
  }
  function fill(x,y,w,h,ch=" ",col="shade") {
    for(let j=0;j<h;j++) text(x,y+j,ch.repeat(w),col);
  }
  function line(x,y,u,v,col,ch) {
    const n=Math.ceil(Math.max(1,Math.abs(u-x),Math.abs(v-y))*2);
    ch??=direction(u-x,v-y);
    for(let i=0;i<=n;i++) put(x+i*(u-x)/n,y+i*(v-y)/n,ch,col);
  }
  // As on the approach and at Eientei, colors belong to individual
  // characters. Quantize small variations so SVG can batch the ink per row.
  const rgb=c=>palette[c]??c;
  const blend=(a,b,t)=>rgb(a).map((v,i)=>round((v+(rgb(b)[i]-v)*Math.max(0,Math.min(1,t)))/8)*8);
  const tone=(a,k)=>rgb(a).map(v=>Math.min(255,round(v*k/8)*8));
  function grain(x,y,s=0) {
    let h=Math.imul(x,374761393)^Math.imul(y,668265263)^Math.imul(s,1442695041);
    h=Math.imul(h^(h>>>13),1274126177);
    return ((h^(h>>>16))>>>0)/4294967296;
  }
  function field(x,y,s=0) {
    const i=Math.floor(x),j=Math.floor(y),u=x-i,v=y-j;
    return (grain(i,j,s)*(1-u)+grain(i+1,j,s)*u)*(1-v)
         + (grain(i,j+1,s)*(1-u)+grain(i+1,j+1,s)*u)*v;
  }
  function direction(dx,dy) {
    const slope=Math.abs(dy*10/(dx*6));
    return slope<.414?"-":slope>2.414?"|":dx*dy>0?"\\":"/";
  }
  function stroke(points,col,ch) {
    for(let i=1;i<points.length;i++) line(...points[i-1],...points[i],col,ch);
  }
  // A lit upper edge, recessed front and dark return face. Keep the top
  // visible above eye level by changing the sign of the vertical offset.
  function ledge(x,y,w,h,dx,dy,col) {
    const side=dx<0?x:x+w-1;
    for(let j=0;j<=Math.abs(dy);j++) {
      const t=j/Math.max(1,Math.abs(dy)), off=round(t*dx);
      const row=y+(dy>0?h-1:0)+j*Math.sign(dy);
      for(let i=0;i<w;i++) {
        const edge=i===0||i===w-1;
        put(x+i+off,row,edge?direction(dx,dy):j===Math.abs(dy)?"_":outline?" ":i%7?"'":"|",
          tone(col,edge?1:j===Math.abs(dy) ? 0.9:dy>0 ? 0.3:.65));
      }
    }
    for(let i=1;i<=Math.abs(dx);i++) {
      const xx=side+i*Math.sign(dx), yy=y+round(dy*i/Math.abs(dx));
      for(let j=0;j<h;j++) put(xx,yy+j,j===0||j===h-1?"-":i%3?":":"|",tone(col,i===Math.abs(dx) ? 0.65:.32));
    }
    for(let j=0;j<h;j++) {
      const c=tone(col,j===0?1.28:j===h-1 ? 0.48:.73);
      text(x,y+j,(j===0?outline?"-":"=":j===h-1?"-":outline?" ":":").repeat(w),c);
      for(const a of [x,x+w-1]) put(a,y+j,j===0?"+":"|",col);
    }
  }
  function post(x,y,w,h,col) {
    for(let i=0;i<w;i++) {
      const u=i/(w-1);
      const c=tone(col,.36+.75*Math.exp(-((u-.22)**2)/.06)+(i===w-1 ? 0.28:0));
      for(let j=0;j<h;j++) {
        const ch=i===0||i===w-1?"|":outline?i===1?":":" ":j%14===2?"-":u<.45?"#":u<.7?"|":":";
        put(x+i,y+j,ch,tone(c,j<3 ? 0.57:j>=h-2 ? 0.65:1));
      }
    }
  }
  function canopy(blobs,colors,s) {
    const left=Math.floor(Math.min(...blobs.map(([x,,r])=>x-r)));
    const right=Math.ceil(Math.max(...blobs.map(([x,,r])=>x+r)));
    const top=Math.floor(Math.min(...blobs.map(([,y,,r])=>y-r)));
    const bottom=Math.ceil(Math.max(...blobs.map(([,y,,r])=>y+r)));
    for(let y=top;y<=bottom;y++) for(let x=left;x<=right;x++) {
      let d=0,lit=0;
      for(const [cx,cy,rx,ry] of blobs) {
        const u=(x-cx)/rx,v=(y-cy)/ry,f=1-Math.sqrt(u*u+v*v);
        if(f>d) {d=f;lit=-.32*v-.14*u;}
      }
      const rough=.7*field(x/3.6,y/2.2,s)+.3*field(x/1.8,y/1.1,s+1)-.5;
      if(!d || d+rough*.75<.13+grain(x,y,s+3)*.12) continue;
      const b=Math.min(.999,Math.max(0,.23+d*.4+rough*.95+lit));
      const c=b<.55?blend(colors[0],colors[1],b/.55):blend(colors[1],colors[2],(b-.55)/.45);
      if(outline&&d>.31&&b<.68)continue;
      put(x,y,d<.19?".":".:,;*o%@#"[Math.floor(9*b)],c);
    }
  }
  function cherry(x,y,d) {
    for(let k=0;k<6;k++) {
      stroke([[x+k,y],[x+d*3+k,y-16],[x+d*19+k,y-28],[x+d*29+k,y-39]],k<2?"wood":"shade");
    }
    for(const [a,b,u,v] of [[4,18,2,36],[19,29,44,34],[28,38,49,43],[12,25,18,44]]) {
      stroke([[x+a*d,y-b],[x+(a+9)*d,y-b-5],[x+u*d,y-v]],"bark");
      stroke([[x+a*d+1,y-b],[x+(a+9)*d+1,y-b-5],[x+u*d+1,y-v]],"wood");
    }
    const blossoms=[[78,28,58],[202,66,116],"pearl"];
    canopy([[x+d*7,y-35,16,8],[x+d*20,y-41,21,8],[x+45*d,y-42,23,6],
      [x+41*d,y-35,13,5],[x+23*d,y-32,8,4],[x+6*d,y-28,12,5]],blossoms,53);
  }
  function moon(cx,cy,r,crescent=false) {
    for(let j=-r;j<=r;j++) for(let i=-2*r;i<=2*r;i++) {
      const u=i/(r*1.66),v=j/r, q=u*u+v*v;
      if(q>1.02 || crescent && (u-.48)**2+(v+.25)**2<.95) continue;
      const crater=field(i/4,j/2,83);
      const ch=q>.85?(Math.abs(v)>.86?"-":Math.abs(v)<.3?"|":u*v<0?"/":"\\"):crater>.61?"%":crater<.35?"*":"#";
      put(cx+i,cy+j,ch,blend("steel","light",1.12-q*.38-crater*.26));
    }
  }
  function screen(x,y,w,h,c="oak",sil=false) {
    for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
      const a=i%5===0||i===w-1,b=j%3===0||j===h-1;
      const cast=sil && i<w*.43 && j>h*.54+Math.sin(i)*1.6;
      const k=.82+.22*Math.sin(i/w*Math.PI)-.26*Math.abs(j/h-.45)+grain(i,j)*.08;
      put(x+i,y+j,a&&b?"+":a?"|":b?"-":cast?".":outline?" ":"#",a||b?tone(c,outline?.89:.54):cast?tone(c,.29):tone(c,k));
    }
  }
  // Project the hips by successive spans. The underscores are the part
  // exposed below the preceding row, not a staircase of isolated diagonals.
  function roof(cx,y,top,span,h,trim="wood",green=false) {
    let last=top;
    for(let j=0;j<=h;j++) {
      const v=j/h,r=round(top+(span-top)*v**1.52);
      for(let i=-r;i<=r;i++) {
        const a=Math.abs(i),hip=a>last,flute=round(i/(1+.3*v));
        const edge=a===r||hip;
        const ch=a===r?(i<0?"/":"\\"):hip?"_":flute%3===0?"|":j%3===0?"-":flute%2?"'":":";
        const tile=blend(green?"jade":"steel",green?"pine":"night",v);
        put(cx+i,y+j,outline&&!edge&&flute%5!==0?" ":ch,edge?blend("ice",trim,v*.65):tone(tile,(flute%3===0?1.26:.68)*(i>0 ? 0.88:1)));
      }
      last=r;
    }
    text(cx-top-2,y-1,"{"+ "=".repeat(top*2+3)+"}","steel");
    text(cx-top-1,y-2,"_".repeat(top*2+3),"ice");
    for(let i=-span;i<=span;i++) {
      const j=y+h-round(2*(i/span)**10);
      put(cx+i,j,"o",i%2?"slate":"steel");
      put(cx+i,j+1,"=",trim);
      put(cx+i,j+2,i%3?"'":"V",i%3?"bark":"oak");
    }
  }
  function box(x,y,w,h,col,inside=" ") {
    fill(x,y,w,h,inside,"night");
    for(const k of [y,y+h-1]) text(x,k,"+"+"-".repeat(w-2)+"+",col);
    for(const k of [x,x+w-1]) fill(k,y+1,1,h-2,"|",col);
  }
  function oval(x,y,a,b,col,ch="o",solid=false,tag=0) {
    for(let j=-b;j<=b;j++) {
      const r=round(a*Math.sqrt(1-(j/(b+.25))**2));
      if(solid) fill(x-r,y+j,2*r+1,1," ","night");
      for(const d of [-1,1]) {
        const width=Math.max(1,round(a*Math.abs(j)/(b*b*Math.sqrt(1-(j/(b+.25))**2))));
        text(x+d*r-Math.floor(width/2),y+j,ch.repeat(width),col,tag);
      }
    }
  }
  function motes(n,col,chars,vy) {
    particles.push({chars,sway:.16,seeds:Array.from({length:n},()=>({
      x:rand()*W,y:vy>0?0:69,vx:vy*.28,vy:vy*(.6+rand()),ph:rand()*6,color:palette[col],
    }))});
  }
  function mist(x,y,n,col="steel") {
    for(let j=0;j<n;j++) for(let k=0;k<3;k++)
      sways.push([x+k*2+Math.sin(j*.6)*2,y-j,pick("~.,'"),palette[col],1+j*.16,1.2,j*.42+k]);
  }
  function hanging(x,y,col="red",hook=0) {
    line(x,hook,x,y,"bark");
    stamp(x-5,y,[" .=======. ","/ : : : : \\","| : : : : |","| : : : : |","\\ : : : : /"," '=======' ","    \\|/    "],col);
    for(let i=1;i<5;i++) text(x-3,y+i,"*#@#@#*","light",1);
    for(let i=0;i<4;i++) sways.push([x,y+7+i,i===3?"V":"|",palette[col],.6+i*.4,1.45,x]);
  }
  function stars(x,y,w,h,n) {
    for(let i=0;i<n;i++) put(x+Math.floor(rand()*w),y+Math.floor(rand()*h),pick(".....'++*"),pick(["slate","steel","ice"]),2);
  }
  function disc(x,y,r,col,crescent=false) {
    for(let j=-r;j<=r;j++) {
      const a=round(1.65*Math.sqrt(r*r-j*j));
      for(let i=-a;i<=a;i++) {
        const cut=crescent && ((i-r*.72)/1.65)**2+(j+r*.27)**2<(r*.92)**2;
        put(x+i,y+j,cut?" ":pick("%@#*"),col);
      }
    }
  }
  function sprig(x,y,dx,dy,col="rose",size=1) {
    line(x,y,x+dx,y+dy,"wood");
    for(let i=1;i<=8;i++) {
      const a=x+dx*i/8,b=y+dy*i/8,dir=i%2?1:-1;
      line(a,b,a+dir*4*size,b-2*size,"bark");
      for(let k=0;k<11*size;k++) put(a+dir*4*size+(rand()-.5)*7*size,b-2*size+(rand()-.5)*3*size,pick("*%o+,:."),pick([col,col,"pearl","plum"]));
    }
  }
  function pine(x,y,h,col) {
    line(x,y,x,y-h,"bark");
    for(let j=0;j<h*.88;j++) {
      const span=round((j%6*.9+j*.36)*.86);
      for(let i=-span;i<=span;i++) if(rand()>.15) put(x+i,y-h+j,pick(":/|%+,'"),rand()<.12?"jade":col);
    }
  }
  function floor(y,tech=false,stone=false) {
    // Inverse depth contracts paving joints toward a single vanishing point.
    const vx=stone?94:100,vy=y-(stone?9:13);
    for(let b=y;b<72;b++) {
      const z=b-vy,v=(b-y)/(72-y),step=stone?160:194;
      const row=Math.floor(step/z),end=row!==Math.floor(step/(z+1));
      for(let a=0;a<200;a++) {
        const u=(a-vx)/z,n=grain(a,b,9);
        if(stone && Math.abs(u)>1.42) {
          const lawn=Math.abs(u)>2.5+field(a/8,b/3,12)*2.3;
          put(a,b,n<.91?" ":lawn?"v,.'w"[Math.floor(n*13)%5]:n>.97?"o":".",
            lawn?blend("pine","leaf",n*v):blend("slate","steel",.3+v*n*.66));
          continue;
        }
        const period=stone ? 0.92:tech ? 0.97:1.36;
        const seam=u/period+(stone?row%2*.5:0);
        const joint=Math.abs(seam-round(seam))<.52/(period*z),rim=stone&&Math.abs(u)>1.35;
        const shine=field(a/12,b/2,30)*.34+grain(Math.floor(seam),row)*.18;
        const color=stone?blend("slate","ice",shine):tech?blend("night","steel",shine*.75):blend("shade","oak",shine*.54);
        const ch=rim||joint?direction(u,1):end?"_":" ";
        put(a,b,ch,tone(color,rim?1.6:joint ? 0.84:end?1.12:.75));
      }
    }
  }
  function landscape() {
    stars(0,0,200,25,30);
    for(let y=0;y<34;y++) for(let x=0;x<200;x++) {
      const k=field(x/18,y/1.5,11)+field(x/9,y/2,39)*.36;
      if(k>1.04) put(x,y,"-",blend("night","plum",(y/34)**2));
    }
    if(id==="plaza") moon(123,10,6,true);
    if(id==="keidai") moon(162,10,8);
    if(id==="moriya-branch") moon(51,10,6,true);
    if(id==="ruins-front") moon(56,9,6);
    if(id==="torii") moon(172,18,7);
    for(let k=0;k<3;k++) for(let x=0;x<200;x++) {
      const ridge=round(20+6*k+6*Math.cos(x*.069+2*k)+4*field(x/7,k));
      for(let y=ridge;y<=43;y++) put(x,y,y===ridge?"_":y===ridge+1?".":" ",
        y===ridge?["slate","steel","jade"][k]:["night","slate","pine"][k]);
    }
    for(let i=0;i<14;i++) {
      const x=round(rand()*200),h=round(8+rand()*13);
      for(let j=0;j<h;j++) {
        const w=Math.max(0,round(j*.47-(j%4===0 ? 0.9:0)));
        for(let a=-w;a<=w;a++) put(x+a,42-h+j,a===-w?"/":a===w?"\\":j%6===5?"-":" ",
          a===-w?"jade":blend("pine","night",j/h));
      }
    }
    floor(43,false,true);
    for(const x of [0,192]) canopy([[x,40,18,7],[x+10,45,17,7],[x-11,44,16,6]],["pine","jade","leaf"],27);
    cherry(5,43,1);
    if(id==="aunn-home" || id==="temizuya") {
      for(let j=15;j<41;j++) windowSpan(25,j,146);
    } else if(id!=="saisenbako") weatherWindows.push([0,0,199,71]);
    motes(id==="saisenbako"?7:19,"rose","',.*",.19);
  }
  function rope(x,y,w,drop) {
    for(let i=0;i<=w;i++) {
      const j=round(y+drop*(1-(2*i/w-1)**2));
      put(x+i,j,i%3?"/":"%","oak");
      put(x+i,j+1,i%3?"'":".","wood");
      if(i%13===6) stamp(x+i-1,j+1,[" |","/ "," >","/ "],"ice");
    }
  }
  function torii(x,y,r,h) {
    const offset=round(r*.67),w=Math.max(5,round(r*.126));
    for(const d of [-1,1]) {
      const a=x+offset*d-Math.floor(w/2);
      post(a,y+1,w,h-4,"red");
      post(a-1,y+h-4,w+2,5,"slate");
      ledge(a-3,y+h,w+6,2,-d*3,-1,"steel");
      ledge(a-2,y+3,w+4,2,-d*2,1,"wine");
      text(a-1,y+h-4,"-".repeat(w+2),"oak");
    }
    for(let i=-r;i<=r;i++) {
      const j=y-round(3.5*(i/r)**6);
      put(x+i,j-1,"_","ice");put(x+i,j,"=","slate");
      put(x+i,j+1,"#","red");put(x+i,j+2,"=","wine");
      if(Math.abs(i)<r-6) put(x+i,j+3,"-","shade");
    }
    ledge(x-r+7,y+8,2*r-13,3,0,0,"red");
    box(x-5,y+1,11,10,"oak");
    stamp(x-3,y+3,["  /\\  "," /++\\ ","==||=="," [++] "," /||\\ ","  ||  "],"light");
    rope(x-offset+round(w/2),y+11,2*offset-w,4);
  }
  function temple(x,y,r,green=false) {
    const trim=green?"jade":"red",span=r-9,center=round(r*.24);
    fill(x-span,y+13,span*2+1,22);
    roof(x,y,round(r*.47),r,13,trim,green);
    const peak=y+3;
    for(let j=0;j<=11;j++) {
      const w=round(center*1.32*(j/11)**1.38);
      text(x-w,peak+j,(j%2?"-":":").repeat(2*w+1),"bark");
      text(x-w,peak+j,"/_","light");text(x+w-1,peak+j,"_\\","oak");
    }
    text(x-4,peak+7,"<((@))>","oak");
    ledge(x-span-2,y+16,span*2+5,2,0,0,trim);
    for(const d of [-1,1]) {
      const wing=span-center-7,start=d<0?x-span+3:x+center+4;
      screen(start,y+19,wing,10,green?"mint":"oak",d===1);
      for(let j=0;j<11;j++) {
        const xx=x+(d<0?-center+3:1);
        for(let i=0;i<center-3;i++) put(xx+i,y+21+j,j%5===0?"-":i%2?"|":":",j%5===0?"wood":i%2?"bark":"shade");
      }
      for(const a of [x+d*span,x+d*center]) {
        post(a-2,y+17,5,17,trim);
        ledge(a-4,y+17,9,2,0,0,"wood");text(a-2,y+32,"[===]","oak");
      }
      for(let i=0;i<wing;i++) {
        const a=start+i;
        put(a,y+30,"=","oak");put(a,y+32,i%4?"-":"|",trim);
        if(i%4===0) put(a,y+31,"|",trim);
      }
    }
    rope(x-center,y+18,center*2,2);
    ledge(x-span-3,y+34,span*2+7,2,0,0,"wood");
    for(let i=-span;i<=span;i++) {
      for(let j=0;j<4;j++) put(x+i,y+36+j,j===3?"_":i%9===0?"|":".",j===3?"slate":"night");
      if(i%13===0) post(x+i,y+36,3,3,"bark");
    }
    for(let j=0;j<4;j++) {
      const a=center+j*3;
      text(x-a,y+36+j,(j%2?"_":"=").repeat(2*a+1),j%2?"steel":"bark");
      for(const d of [-1,1]) text(x+d*a-2,y+36+j,"[===]","oak");
    }
  }
  function toro(x,y) {
    stamp(x-9,y,["         ^","        (o)","       _/ \\_","    .-'====='-."," <=============>","    | +---+ |","    | |   | |","    | |   | |","    |_+---+_|","   /_________\\","      |:::|","      |:::|","      |:::|","     _|:::|_","   /_________\\"],["steel","ice","slate"]);
    for(let j=6;j<=7;j++) text(x-2,y+j,"#@#","light",1);
  }
  function water(x,y,w,h) {
    for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
      const bright=Math.abs(i-w*.62+Math.sin(j)*4)<w*.12;
      put(x+i,y+j,rand()<.52?" ":pick("~=-_."),bright?pick(["mint","ice","jade"]):pick(["pine","jade","slate"]),rand()<.08?4:0);
    }
  }

  // back garden, looking over the pond from ground level.
  function garden() {
    function shrub(x,y,rx,ry) {
      canopy([[x,y,rx,ry],[x+rx*.35,y-ry*.45,rx*.5,ry*.6]],["pine","jade","leaf"],45);
    }
    function rock(x,y,w,h) {
      for(let j=-h;j<=0;j++) {
        const r=round(w*(1-.65*(j/h)**2));
        for(let i=-r;i<=r;i++) {
          const sun=j===-h || i<=-r+1;
          put(x+i,y+j,sun?pick("=_-."):pick(".: ,'/"),sun?"steel":i<0?"slate":"night");
        }
      }
      text(x-w,y,"_".repeat(2*w),"slate");
      text(x-w+2,y-h+1,"v.,,*","leaf");
    }
    // Distant mountain gap and wind-stretched threads of cloud.
    for(const [x,y,n] of [[52,5,33],[64,7,22],[92,11,23],[136,5,32],[119,7,40],[75,15,16]]) {
      text(x,y,"_".repeat(n),"slate");
      text(x+6,y-1,"-".repeat(round(n*.47)),"steel");
    }
    for(let k=0;k<3;k++) for(let x=0;x<200;x++) {
      const ridge=round(15+k*5+3*Math.sin(x*.12+k)+2*Math.sin(x*.29)+rand()*1.3);
      for(let y=ridge;y<34;y++) {
        const edge=y===ridge;
        put(x,y,edge?pick("/\\_-"):pick(" .': "),edge?["steel","slate","jade"][k]:["night","slate","pine"][k]);
      }
    }
    for(let x=1;x<200;x+=5) pine(x,36,round(8+rand()*11),"pine");
    // Moss and patches of sun. The right-hand bank drops towards the viewer.
    for(let y=35;y<H;y++) for(let x=0;x<W;x++) {
      const light=Math.cos(x*.18+y*.86)+Math.sin(x*.09-y*.33)+rand();
      put(x,y,rand()<.42?pick(".,'-:v"):" ",light>2.1?"leaf":light>1?"jade":"pine");
    }
    // Hip roof in three-quarter view. The end wall recedes under the
    // right slope; deck boards follow the same direction into the yard.
    for(let i=0;i<24;i++) {
      const top=23+round(i*.10),bottom=39-round(i*.29);
      for(let j=top;j<=bottom;j++) {
        const stud=i%7===0;
        put(87+i,j,stud?"|":j===bottom?"_":j%3?"'":"-",
          stud?blend("wood","bark",i/23):j===bottom?"wood":"shade");
      }
    }
    roof(64,11,26,49,12,"wood",true);
    stroke([[88,11],[86,17],[83,23]],"ice");
    for(let j=0;j<11;j++) {
      const start=88-round(j*.45);
      for(let i=1;i<6+round(j*1.44);i++) {
        put(start+i,11+j,i%3?"'":"\\",tone("pine",i%3 ? 0.8:1.56));
      }
    }
    fill(25,26,62,14,":","shade");
    ledge(23,25,66,2,0,0,"bark");
    for(let i=0;i<4;i++) {
      const x=26+i*15;
      if(i===2) {
        fill(x,27,15,10);
        text(x+3,31,".___.","bark");text(x+3,32,"|###|","oak");
        text(x+3,33,"'---'","wood");text(x+5,34,"|","bark");
        text(x+1,35,"====+======","wood");
      } else screen(x,27,16,10,i===1?"oak":blend("wood","oak",.4),i===0);
      post(x,26,2,13,"wood");
    }
    post(86,25,3,14,"wood");
    for(let i=0;i<22;i++) {
      const yy=39-round(i*.28);
      text(89+i,yy,"=","wood");
      put(89+i,yy+1,"-","bark");
    }
    ledge(21,39,70,2,3,-2,"wood");
    for(let i=23;i<90;i+=11) post(i,41,3,2,"bark");
    for(let j=0;j<3;j++) text(56-j*2,41+j,"=".repeat(17+j*4),j%2?"wood":"oak");
    // Dark nooks under bushes, leaf clusters breaking the hard wall line.
    canopy([[114,29,10,5],[108,34,16,6],[122,35,8,4]],["pine","jade","leaf"],31);
    // Bamboo drying poles with two loose towels; pins stay fixed in the wind.
    for(const x of [127,173]) {
      line(x,39,x,24,"oak","|");line(x+1,39,x+1,24,"wood","|");
      text(x-2,39,"/____\\","steel");
      text(x-1,26,"XXX","oak");
    }
    line(121,26,179,26,"oak","=");
    for(const [x,w,h] of [[132,15,9],[153,12,7]]) {
      for(let j=0;j<h;j++) {
        for(let i=0;i<w;i++) {
          const ch=j===0?"=":j===h-1?"_":i%6===0?"|":i%6===1?":":"#";
          const col=blend("steel","ice",.6+.36*Math.sin(i*1.15+j*.07));
          put(x+i,27+j,ch,col);
          if(j>1) sways.push([x+i,27+j,ch,col,j*.26,1.45,x+j*.12]);
        }
      }
      for(const a of [x+1,x+w-2]) put(a,26,"X","wood");
    }
    // Water, reflections broken by the breeze, and carp below the bridge.
    for(let y=40;y<H;y++) {
      const left=round(119-1.7*(y-40)+10*Math.sin(y*.37));
      const right=round(160+1.5*(y-40)+6*Math.cos(y*.63));
      for(let x=left;x<=right;x++) {
        const lit=Math.abs(x-137+Math.cos(y*2)*6)<11;
        const col=lit?pick(["mint","jade","steel"]):pick(["pine","jade","night"]);
        put(x,y,rand()<(lit ? .72 : .34)?pick("~=--_."):" ",col,rand()<.055?4:0);
      }
      for(const i of [left,right]) text(i-2,y,"-..","leaf");
    }
    for(const [x,y,dir] of [[115,59,1],[131,64,-1],[165,54,-1]]) {
      text(x,y,dir===1?"><((o>":"<o))><","red");
      text(x+1,y+1,"-~=~","mint",3);
    }
    for(const [x,y,w,h] of [[164,43,7,4],[175,46,8,6],[183,49,6,4],[92,58,7,4],[85,62,8,5],[78,65,6,3],[184,70,14,7]]) rock(x,y,w,h);
    // Build up the bank under the far landing and tie it to the clothesline.
    for(let y=40;y<54;y++) {
      const start=145+round((y-48)**2*.32);
      for(let x=start;x<178;x++) put(x,y,pick("., v:"),pick(["jade","pine","leaf"]));
    }
    for(const [x,y,w] of [[166,41,5],[163,44,5],[158,47,6],[152,50,7]]) {
      text(x-w,y,"=".repeat(w*2),"steel");
    }
    rock(148,53,6,2);rock(158,52,7,3);shrub(171,45,7,3);
    // A low, slightly arched footbridge. Draw through the rail gaps.
    for(let i=0;i<=63;i++) {
      const j=round(5*Math.sin(Math.PI*i/63)), x=83+i;
      for(let k=0;k<5;k++) put(x,47+k-j,i%4?"-":"|",k===4?"wine":i%4?"wood":"oak");
      for(const k of [42,45]) put(x,k-j,"=","red");
      put(x,41-j,"_","oak");
      if(i%9===0) {
        line(x,41-j,x,51-j,"red","#");
        put(x,40-j,"o","light");
        put(x+1,41-j,"=","oak");
        line(x,52-j,x,54-j,"slate",":");
      }
    }
    // The front fascia casts a broken reflection below the arch.
    for(let i=0;i<=63;i++) {
      const x=83+i,y=51-round(5*Math.sin(Math.PI*i/63));
      put(x,y,"=","oak");
      put(x,y+1,"#","wine");
      if(i%9<2) post(x,y-10,2,11,"red");
      for(let j=2;j<6;j++) if(grain(i,j)<.62 && x>100 && x<144)
        put(x+round(Math.sin(j+i)),y+j,"-",blend("pine","wine",.75-j*.095),4);
    }
    // Stones widen and separate towards the camera.
    for(const [x,y,w] of [[66,44,5],[72,46,6],[77,49,7],[71,52,8],[58,55,9],[45,59,11],[38,64,14],[44,70,18]]) {
      const h=w>9?2:1;
      for(let j=-h;j<=h;j++) {
        const r=round(w*(1-.35*(j/h)**2));
        text(x-r,y+j,(j===h?"=":j===-h?"_":".").repeat(r*2),j===h?"slate":j===-h?"ice":"steel");
      }
    }
    for(const [x,y,w] of [[31,43,8],[40,44,5],[83,61,5],[109,42,4]]) rock(x,y,w,3);
    cherry(8,50,1);
    canopy([[7,7,25,10],[22,4,23,7],[46,5,14,5]],[[78,28,58],[202,66,116],"pearl"],72);
    for(const [x,y,r] of [[10,54,17],[29,48,12],[191,35,18],[181,39,10],[190,58,13],[67,69,10],[5,67,19]]) shrub(x,y,r,5);
    for(const x of [4,16,64,74,164,176,193]) {
      for(let j=0;j<12;j++) line(x,71,x+round(rand()*19-10),round(62+rand()*8),j%2?"jade":"leaf");
      for(let j=0;j<4;j++) text(x+round(rand()*9-5),round(62+rand()*6),pick(["\\*/","v*V"]),pick(["violet","pearl","plum"]));
    }
    motes(12,"rose","',.*",.125);
    weatherWindows.push([0,0,199,71]);
  }
  function courtyard() {
    landscape();
    switch(id) {
      case "approach": {
        // First glimpse from the slope, before stepping through the torii.
        moon(151,11,5,true);
        torii(112,15,35,26);
        for(let y=43;y<72;y++){
          const depth=(y-43)/28, a=round(90-depth*78), w=round(43+depth*82);
          text(a,y," ".repeat(w),"night");
          if([43,45,48,52,57,63,70].includes(y)){
            text(a,y,"_".repeat(w),"steel");text(a+2,y+1,"-".repeat(w-3),"slate");
          }
          for(const x of [a,a+w])text(x-1,y,"/|","slate");
        }
        for(const [x,y] of [[57,36],[150,40],[16,52],[165,53]])toro(x,y);
        stroke([[198,0],[186,11],[185,25],[174,37]],"wood");
        stroke([[186,11],[166,16],[149,14]],"bark");
        for(const [x,y] of [[179,13],[163,16],[155,14],[184,21]]){
          text(x,y,"\\|/","wood");text(x-3,y+1,"'-.v.-'","red");
        }
        break;
      }
      case "torii":
        temple(94,17,38); torii(94,7,84,56);
        toro(15,49);toro(174,49);break;
      case "keidai":
        temple(93,9,68);toro(28,39);toro(162,39);
        line(173,35,157,57,"oak");
        line(174,35,158,57,"bark");
        for(let j=0;j<8;j++) line(157,56,148+j*2,64,"wood");
        break;
      case "plaza":
        // Bare gravel opening onto the lane, with a low pavilion on the left.
        for(let j=43;j<72;j++) for(let i=10;i<191;i++) {
          const n=grain(i,j,34);
          put(i,j,n<.95?" ":n<.99?".":"o",blend("slate","oak",.16+field(i/12,j/3)*.42));
        }
        roof(39,25,15,37,10,"wood");
        for(const x of [11,29,51,69]) post(x,37,3,11,"wood");
        ledge(7,47,70,3,3,-2,"wood");
        for(const [x,y,r] of [[108,32,7],[134,34,9],[165,36,11]]) {
          for(const d of [-1,1]) {
            line(x,y,x+d*(r-4),y+r+3,"wood");
            text(x+d*(r-4)-2,y+r+3,"[===]","bark");
          }
          oval(x,y,r,round(r*.6),"oak","#",true);oval(x,y,r-3,round(r*.4),"ice","-");
          oval(x,y,3,2,"red","o");text(x-1,y,"###","light");
        }
        for(let r=44;r<=46;r++) oval(94,59,r,9,"oak","=");
        for(const x of [0,193]) canopy([[x,65,26,11],[x,54,10,7]],["pine","jade","leaf"],12);
        break;
      case "aunn-home":
        torii(99,18,40,31);
        for(const x of [0,176]) {
          post(x,0,23,61,"wood");
          ledge(x-2,57,28,5,x<100?4:-4,-2,"steel");
        }
        ledge(0,0,200,10,0,0,"bark");
        rope(1,9,197,5);
        for(let j=50;j<72;j++) {
          const r=round((j-50)*1.3);
          for(let i=23-r;i<=176+r;i++) put(i,j,j%7===0?"-":i%29===0?"|":" ",j%7===0?"wood":"shade");
        }
        for(let j=0;j<5;j++) oval(59,61-j,35,6,j===0?"bark":"wood","%",true);
        for(let r=5;r<33;r+=4) oval(59,57,r,round(r*.16),"oak","~");
        cushions(38,54,40,1,"jade");
        table(133,54,32);tea(137,53);
        break;
      case "moriya-branch":
        temple(101,12,46,true);
        for(const x of [34,162]) {
          fill(x-6,9,13,47,"|","wood");
          post(x-6,9,13,47,"wood");
          for(let j=0;j<3;j++) fill(x-8,17+j*2,17,1,"%","oak");
          line(x-6,8,x+6,8,"light","=");
        }
        rope(33,21,129,6);toro(59,42);toro(139,42);break;
      case "saisenbako":
        for(let x=25;x<180;x+=19) box(x,6,19,46,"bark");
        for(let x=25;x<177;x+=19) screen(x+1,14,17,19,blend("wine","oak",.36),true);
        ledge(13,35,170,4,0,0,"wood");
        for(const x of [13,174]) post(x,0,12,55,"wine");
        hanging(40,14);hanging(158,14);rope(16,5,167,6);
        for(let j=0;j<30;j++) text(97,j,j%2?"///\\\\\\":"\\\\\\///","oak");
        stamp(93,28,["  .-======-."," /   (  )   \\","|------------|"," \\___.::.____/","     ||||","    /||||\\"],"light");
        shadow(43,63,115,6);
        ledge(48,43,104,22,7,-4,"wood");
        box(49,44,102,20,"oak");
        for(let j=0;j<9;j++) {
          const w=88+2*j;
          text(100-w/2,36+j,"<"+(j%2?" ":"=").repeat(w)+">",j%2?"bark":"oak");
          for(const d of [-1,1]) text(100+d*w/2-1,36+j,"[#]","wood");
        }
        for(let x=52;x<=148;x+=4) fill(x,46,1,16,"|","wood");
        for(let y=47;y<62;y+=3) line(50,y,149,y,"bark","-");
        oval(100,54,12,7,"oak","%",true);
        stamp(95,51,["  .----.  "," /  @   \\ ","|    .--'|","|---'    |"," \\   @  / ","  '----'  "],"red");
        for(const x of [54,137]) fill(x,65,9,3,"#","wood");
        break;
      case "temizuya":
        for(const x of [8,174]) {
          post(x,0,13,65,"wood");ledge(x-2,62,17,4,x<100?4:-4,-2,"slate");
          for(let j=0;j<7;j++) line(x+6,22+j,x<100?48:144,5+j,"bark");
        }
        ledge(0,3,200,5,0,0,"wood");
        for(let j=0;j<20;j++) text(j*10,8,"[=v=]","oak");
        rope(11,9,174,4);
        // Chipped granite lip with a broad top, honed face and bevels.
        for(let j=0;j<14;j++) {
          const a=round(j*.92);
          for(let i=40-a;i<=159+a;i++) {
            const light=field(i/6,j/2,27);
            put(i,36+j,j===0?"_":j===12?"-":" ",blend("slate","ice",light*.8));
          }
          if(j>1&&j<12) water(47-a,36+j,105+a*2,1);
          for(const d of [1,-1]) put(d===1?159+a:40-a,36+j,d===1?"\\":"/","ice");
        }
        for(let j=0;j<15;j++) for(let i=28;i<172;i++) {
          const edge=i<31||i>=169,k=field(i/6,j/4,10);
          const c=blend("night","steel",.18+k*.5);
          put(i,50+j,j===0?"=":edge?"|":j===14?"_":j===2?"-":" ",j===0?"ice":edge?"slate":c);
        }
        for(let i=34;i<165;i+=10) text(i,65,"'-------'","night");
        for(let j=0;j<6;j++) line(111,16+j,176,11+j,["mint","leaf","jade","jade","pine","pine"][j],"=");
        for(const a of [123,149,170]) {
          const y=round(16-(a-111)/13);
          line(a,y-1,a+1,y+5,"leaf","|");
          line(a+1,y,a+2,y+5,"pine","|");
        }
        oval(112,19,4,3,"mint","o",true);
        for(let j=22;j<43;j++) text(111,j,"|:|","ice",5);
        for(let r=5;r<23;r+=8) oval(112,43,r,1,"mint","~",false,3);
        for(const x of [48,70]) {
          for(let j=0;j<2;j++) line(x,46+j,x+35,57+j,j?"wood":"light",j?"=":"#");
          stamp(x-7,42,["   .--------.  "," .'  .----.  '.","(   (______)   )","|'-..______..-'|","|:|| : :: : ||:|"," \\::________::/ "],["light","oak","wood","light","wood","oak"]);
        }
        break;
    }
  }
  function opening(x,y,w,h,night=false,view) {
    // A deep reveal: frame, landscape, foreground rails, then the sill.
    box(x-3,y-2,w+6,h+4,"bark");
    box(x-1,y-1,w+2,h+2,"oak");
    stars(x,y,w,h,round(w*h*(outline ? .009 : .035)));
    if(night) moon(x+round(w*.65),y+8,6,true);
    const sill=y+h-1;
    for(let i=0;i<w;i++) {
      const a=x+i,rise=round(h*(.25+.21*field(i/10,4,12)));
      for(let j=0;j<rise;j++) {
        const hatch = !outline && grain(i,j) > .33;
        put(a,sill-j,j===rise-1?"_":hatch?".":" ",j===rise-1?"steel":"slate");
      }
    }
    const greenery=[];
    for(let i=6;i<w-3;i+=8) greenery.push([x+i,sill-3,Math.min(6,w-i),3+round(grain(i,7)*3)]);
    if(greenery.length) canopy(greenery,night?["night","jade","mint"]:["pine","jade","leaf"],51);
    view?.(x,y,w,h);
    for(let j=0;j<h;j++) windowSpan(x,y+j,w);
    // Sliding paper leaves stack to one side of an unobstructed view.
    const panel=w>40?Math.min(17,round(w/4)):0;
    if(panel) {
      screen(x,y,panel,h,night?"steel":"wood",true);
      post(x+panel,y,2,h,"bark");
      text(x+panel-1,y+round(h*.6),"[]","oak");
    }
    for(const a of [x-2,x+w]) post(a,y-1,2,h+2,"wood");
    for(let i=panel+3;i<w;i+=8) line(x+i,sill-4,x+i,sill,"bark");
    line(x+panel,sill-4,x+w-1,sill-4,"wood","=");
    ledge(x-4,sill+1,w+8,2,2,-1,"wood");

    if(view) return; // Guest views project their own light across the floor.
    // Light on the floor is interrupted by the wall posts and then by props.
    for(let j=48;j<72;j++) for(let i=0;i<200;i++) {
      const u=(i-100)/(1+(j-48)*.017)+100+(j-48)*.55-x;
      if(u<panel || u>=w || u%10<1.25 || j%7===0) continue;
      const n=grain(i,j,44);
      if(j%5===0&&n>.18) put(i,j,"-",tone(night?"ice":"oak",.85-(j-48)*.018));
    }
  }
  function room() {
    floor(48);
    // The short walls and beams converge on (100, 29). Side panels get
    // wider towards the camera. No uniformly spaced full-height grid.
    for(let i=30;i<170;i++) for(let j=9;j<47;j++) {
      if(i%26===0) put(i,j,"|",tone("bark",.53));
    }
    for(const x of [32,166]) post(x,7,3,42,"wood");
    for(const d of [-1,1]) {
      for(let k=0;k<=32;k++) {
        const x=d<0?32-k:167+k, t=round(8-k*.32), b=round(48+k*.29);
        for(let j=t;j<=b;j++) {
          const z=round((j-29)/(1+k/67));
          const grainLine=z%12===0;
          if(grainLine||k%12===0)put(x,j,grainLine?"-":"|",tone(d<0?"wood":"bark",.63));
        }
        for(const j of [t,t+2,b-1,b]) put(x,j,"-",j===t||j===b?"oak":"wood");
      }
      for(const k of [0,11,28]) post(d<0?30-k:166+k,round(7-k*.32),k===28?5:3,42+round(k*.61),"bark");
    }
    for(let i=-5;i<=5;i+=2) {
      const x=100+i*14;
      for(let j=0;j<4;j++) line(x+j,7,100+i*19+j,0,j===0?"wood":"shade");
    }
    ledge(30,6,140,3,0,0,"wood");
    ledge(31,46,138,2,0,0,"wood");
    for(let i=33;i<164;i+=8) text(i,9,"[v]","bark");
    // Front jambs frame the room, rather than ending at the back wall.
    for(const x of [0,194]) {
      post(x,0,6,61,"wood");
      text(x,60,"[====]","oak");
    }
  }
  function shadow(x,y,w,h) {
    for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
      const a=round(x+i+j*.9),b=y+j;
      if(a<0||a>=W||b<0||b>=H) continue;
      const k=b*W+a;
      if(g.f[k]) g.f[k]=tone(g.f[k],.2+j*.45/h);
    }
  }
  function chest(x,y,w,col="wood") {
    shadow(x-1,y+15,w+8,4);
    ledge(x,y,w,16,x<100?7:-7,-3,col);
    for(let j=0;j<4;j++) {
      const a=y+j*4;
      box(x+1,a,w-2,4,tone(col,.75));
      for(let i=2;i<w-2;i++) text(x+i,a+2,i%5?"-":"'",tone(col,.4+grain(i,j)*.12));
      text(x+round(w/2)-3,a+1,"o---o","light");
      for(const i of [x+2,x+w-4]) text(i,a+1,"[]","oak");
    }
  }
  function cushions(x,y,w,n,col) {
    shadow(x-2,y+n*3,w+6,3);
    for(let j=0;j<4;j++) {
      const a=x+6-j*2;
      for(let i=0;i<w-4+j*2;i++) {
        const edge=j===0 || i===0 || i===w-5+j*2;
        put(a+i,y-4+j,edge?"_":(i+j*2)%7===0?"+":outline?" ":":",tone(col,edge?1.25:.82));
      }
    }
    for(let i=0;i<n;i++) {
      const a=x+(i%2)*2,b=y+3*i;
      for(let k=0;k<w;k++) {
        const fold=k>w-7||k<4;
        put(a+k,b,fold?".":"-",tone(col,1.13));
        put(a+k,b+1,fold?"(":k%7===1?"*":outline?" ":":",tone(col,.56+.24*field(k/6,i)));
        put(a+k,b+2,fold?"'":"=",tone(col,.47));
      }
      text(a+w-5,b+1,"(@))",col);
    }
  }
  function table(x,y,w,col="wood",h=7) {
    const metal=col==="steel" || col==="ice" || col==="slate";
    const left=x-h,right=x+w+h;
    shadow(left,y+h+1,right-left,8);
    for(const a of [left+3,right-6,x+4,x+w-7]) post(a,y+h,4,a===x+4||a===x+w-7?4:7,col);
    for(let j=0;j<h;j++) {
      const a=x-j,b=x+w+j;
      for(let i=a;i<=b;i++) {
        const edge=i===a||i===b;
        const n=field(i/16,j*2,7);
        const ch=edge?(i===a?"/":"\\"):j===0?"_":j%4===0?"-":outline?" ":grain(i,j)<.52?".":":";
        put(i,y+j,ch,tone(col,edge||j===0?1.32:.38+n*.41));
      }
    }
    ledge(left,y+h,right-left+1,3,0,0,col);
    for(const i of [left+4,right-8]) text(i,y+h+1,metal?"[o]":"<*>",metal?"cyan":"oak");
  }
  function books(x,y,n) {
    for(let i=0;i<n;i++) {
      const h=4+Math.floor(rand()*5),col=pick(["jade","wine","steel","oak","wood"]);
      for(let j=1;j<=h;j++) {
        put(x+i*3,y-j,"|",tone(col,1.35));put(x+i*3+1,y-j,":",col);put(x+i*3+2,y-j,"|",tone(col,.52));
      }
      text(x+i*3,y-h+1,"--","light");
      if(h>6) text(x+i*3,y-2,"--","oak");
    }
  }
  function scroll(x,y,col) {
    box(x,y,24,27,col);
    for(const j of [y,y+26]) text(x-2,j,"o==========================o","oak");
    disc(x+14,y+7,3,"red");
    sprig(x+4,y+24,9,-10,"plum",.75);
  }
  function vase(x,y,col) {
    sprig(x,y,-8,-10,col); sprig(x,y,7,-8,col);
    stamp(x-5,y,["   _____","   \\   /","  .'   '."," / *   * \\","| *  *  * |"," \\  *  * /","  '====='"],"ice");
  }
  function tea(x,y) {
    stamp(x,y,["       _o_","   ___/===\\___","_  /  :*:.   \\--.","\\V/  *   *    | |"," \\   :*:*:   /--'","  '========='"],"mint");
    stamp(x+21,y+3,[".------."," \\____/","--------"],"ice");
    mist(x+8,y-1,8);
  }
  function barrel(x,y,col="wood") {
    for(let i=0;i<15;i++) {
      const c=tone(col,.38+.74*Math.sin(.25+i*.21));
      for(let j=0;j<6;j++) put(x+i,y+1+j,j===1||j===4?"=":i%3?"|":"#",j===1||j===4?"steel":c);
    }
    text(x+1,y+7,"'-----------'","bark");
    oval(x+7,y+1,7,1,"oak","-",true);
    text(x+3,y+1,".::::::::","wood");
  }
  function living() {
    room();
    switch(id) {
      case "player-room":
        opening(42,13,61,26,true);scroll(126,11,"oak");
        cushions(122,42,50,4,"steel");chest(6,37,32);books(9,37,8);
        table(56,46,54);tea(60,45);
        stamp(91,46,[" .-------.-------."," | :---. | ---:. |"," | ----- | ----. |"," '-------^-------'"],"light");
        cushions(65,65,32,1,"jade");
        // Satchel at the near end of the bedding.
        shadow(145,65,28,3);
        ledge(144,56,26,10,-4,-2,"bark");
        stamp(144,52,["        .--------.","       / .------. \\","      / /        \\ \\","_____/ /__________\\ \\_____"],"oak");
        text(145,60,"----------[o]-----------","oak");
        for(const x of [148,164]) post(x,56,2,9,"wood");
        break;
      case "washitsu":
      case "annex": {
        const dark=id==="annex";
        opening(dark?40:90,12,71,29,dark);
        scroll(dark?128:59,10,dark?"violet":"light");
        table(dark?115:32,42,40);vase(dark?133:38,38,dark?"plum":"rose");
        if(dark)for(let x=16;x<185;x+=50)cushions(x,61,30,1,"plum");
        else for(const [x,y] of [[14,58],[55,62],[118,60],[155,56]])cushions(x,y,28,1,"wine");
        if(dark) {chest(6,39,38);books(10,39,11);}

        break;
      }
      case "predecessor-hut":
      case "ruined-hut": {
        const old=id==="ruined-hut";
        opening(45,14,41,21);chest(119,33,46);
        cushions(120,27,42,2,old?"bark":"rose");barrel(146,51);
        table(54,48,57);tea(71,47);
        for(let j=0;j<4;j++) line(20+j*3,32,8+j*3,56,"oak");

        if(old) {
          for(let i=0;i<4;i++) line(36,12+i,95,32+i,"bark","#");
          for(let i=0;i<3;i++) line(92,14+i,41,30+i,"wood","=");
          // A worn stove, split firewood and the broken end of the lintel.
          box(9,37,27,18,"steel",":");
          box(14,44,17,9,"bark");
          for(let j=0;j<3;j++) text(17,49+j,"(%)^^(%)^^","red",1);
          oval(22,35,11,4,"slate","#",true);
          text(12,32,"==========o==========","ice");
          mist(19,30,10);
          for(let j=0;j<4;j++) text(6+j*2,56+j*2,"(o)============(o)","wood");
          sprig(176,6,6,10,"leaf");
        }
        else scroll(176,12,"red");
        break;
      }
      case "doma":
        opening(63,9,74,37);
        for(let j=0;j<3;j++) ledge(0,47+j*3,200,3,0,0,"wood");
        floor(56,false,true);chest(8,34,42);vase(24,27,"rose");
        for(const [x,y] of [[48,61],[61,61],[87,63],[100,62],[137,60],[151,61]]) {
          shadow(x-4,y+4,10,3);
          oval(x,y+1,5,6,"bark","%",true);
          for(let j=-5;j<=5;j++) {
            const w=round(4*Math.sqrt(1-(j/6)**2));
            text(x-w,y+j,(j%2?"-":"=").repeat(w*2+1),"wood");
          }
          oval(x,y,5,6,"oak","%");
          stamp(x-3,y-4,["   |","   |","  / \\"," /   \\","/     \\"],x>120?"jade":x>70?"wine":"light");
        }
        break;
      case "bath":
        opening(48,12,101,24);
        shadow(35,58,131,7);
        // The shell and both hoops follow the same elliptical rim.
        for(let i=-69;i<=69;i++) {
          const a=Math.sqrt(1-(i/69)**2),lip=round(45+a*7);
          for(let j=0;j<=11;j++) {
            const stripe=j===3||j===9;
            const c=stripe?"steel":blend("bark","oak",.18+.6*a-.18*i/69);
            put(100+i,lip+j,stripe||j===11?"-":i%9===0?"|":" ",tone(c,j===11?.55:.94));
          }
        }
        oval(100,45,69,7,"light","=",true);
        for(let j=-6;j<=6;j++) {
          const r=round(65*Math.sqrt(1-(j/6.4)**2));
          water(100-r,45+j,2*r,1);
        }
        for(const x of [53,87,131]) mist(x,45,17);
        ledge(9,56,34,4,5,-3,"wood");
        post(12,60,4,6,"wood");post(37,60,4,6,"wood");
        barrel(18,49);
        stamp(155,53,["  .-----------."," / : : : : : /|","/___________/ |","| : : : : : | |","|           | |","| : : : : : | /","|___________|/"],["ice","steel","mint"]);
        break;
      case "toilet":
        opening(42,13,30,16);box(85,10,50,38,"wood");
        for(let i=88;i<135;i+=4) line(i,11,i,46,"bark");
        text(123,30,"[==o]","light");
        table(30,39,43);oval(53,38,14,4,"ice","=",true);
        water(44,37,19,3);vase(149,37,"leaf");
        stamp(48,31,[" .----."," |    |"," |    '","_|___ :"],"ice");
        text(161,13,"o====================o","oak");
        box(165,13,13,12,"pearl");
        text(166,23,"--+--+--+--","jade");break;
      case "inchling-room":
        opening(39,13,122,31);
        for(let x=24;x<=180;x+=13) fill(x,5,1,50,"|","wood");
        for(const j of [5,10,53,55]) line(22,j,178,j,"oak","=");
        shadow(56,57,65,5);
        ledge(66,57,42,3,0,0,"wine");
        for(let j=0;j<14;j++) {
          const r=round(31*Math.sqrt(1-(j/16)**2));
          for(let i=-r;i<=r;i++) {
            const u=i/r,lit=Math.max(0,.22+.78*Math.exp(-((u+.46)**2)/.135)-j/32);
            const c=blend([66,14,26],"red",lit);
            put(85+i,44+j,Math.abs(i)===r?"|":lit>.78?"-":Math.abs(i)===r-2?":":" ",c);
          }
        }
        oval(85,44,31,5,"oak","=",true);
        cushions(69,41,32,1,"pearl");
        cushions(70,37,13,1,"jade");
        for(let i=0;i<5;i++) text(63+i*3,48+i,"~*~","oak");
        for(let k=0;k<3;k++) line(101+k,39,145+k,56,k?"wood":"light","#");
        for(let j=0;j<12;j++) {
          const c=blend("wine","red",Math.sin(Math.PI*j/12));
          text(135,48+j,"#".repeat(21),c);
          for(const dx of [3,16]) text(135+dx,48+j,"||","oak");
        }
        oval(155,54,4,6,"light","o",true);
        oval(155,54,2,4,"red","#");
        break;
    }
  }

  function fairy() {
    room();
    for(const x of [10,46,148,181]) canopy([[x,2,12,6],[x+8,6,7,5]],["pine","jade","leaf"],x);
    const luna=id==="luna-room", col=luna?"ice":"violet", x=luna?62:135;
    oval(x,27,27,17,col,"#",true);
    for(let j=-15;j<=15;j++) {
      const a=round(25*Math.sqrt(1-(j/16)**2));
      stars(x-a,27+j,2*a,1,6);
    }
    if(luna) moon(x,26,10,true);
    else {
      for(const [a,b,c,d] of [[-18,1,-8,-5],[-8,-5,0,0],[0,0,14,-8],[0,0,5,8],[5,8,18,3]]) {
        line(x+a,27+b,x+c,27+d,"slate",".");
        for(const [i,j] of [[a,b],[c,d]]) text(x+i-1,27+j,"+*+","light",1);
      }
    }
    for(let j=-15;j<=15;j++) {
      const a=round(25*Math.sqrt(1-(j/16)**2));
      windowSpan(x-a,27+j,2*a+1);
    }
    const bed=luna?102:16;
    for(const a of [bed,bed+69]) {
      line(a,18,a,53,"oak");text(a-1,17,"(o)",col);
      for(let j=0;j<24;j++) text(a-4,19+j,j<15?"\\|:|:|:|/":" /|:|:|\\ ",col);
    }
    ledge(bed,50,70,3,4,-2,"wood");
    for(const x of [bed+1,bed+63]) post(x,53,4,4,"wood");
    for(let j=0;j<9;j++) {
      for(let i=0;i<67;i++) {
        const h=round(6*Math.abs(Math.sin(i*Math.PI/22)));
        if(j<=h) put(bed+i,18+j,j===h?"o":i%3===0?"|":":",tone(col,j===h?1:.48));
      }
    }
    line(bed,19,bed+69,19,"wood","=");
    for(let i=0;i<69;i++) put(bed+i,20+4*Math.abs(Math.sin(i*Math.PI/23)),"%",col);
    cushions(bed+3,38,26,1,"pearl");cushions(bed,41,68,3,col);
    const a=luna?38:118;
    table(a,48,42);
    if(luna) {
      books(a,48,5);tea(a+15,47);
      stamp(a+5,38,[" /\\","/  \\","|  |","|  |","@  @"],"light");
    } else {
      for(const dx of [-10,0,10]) line(a+18,42,a+18+dx,54,"steel");
      for(let i=0;i<6;i++) line(a+5,45+i,a+33,34+i,i%2?"slate":"ice","=");
      for(let j=0;j<3;j++) line(a+3,48+j,a-4,51+j,j?"oak":"light","=");
      for(let i=0;i<3;i++) line(a+19+i,39,a+23+i,45,"oak","|");
      oval(a+33,36,3,4,"oak","o",true);text(a+32,36,"***","cyan",1);
    }

  }
  function consolePanel(x,y,w) {
    const dx=round((100-x-w/2)*.044);
    ledge(x,y,w,10,dx,-2,"slate");
    box(x+2,y+1,w-4,8,"night");
    // A waveform display beside the switches gives the console a clear scale.
    if(w>=30) {
      box(x+3,y+2,16,6,"steel");
      for(let i=0;i<14;i++) {
        put(x+4+i,y+round(4.6+1.4*Math.sin(i*.95+x)),"~","mint",6);
        put(x+4+i,y+6,".","jade");
      }
    }
    for(let i=w>=30?21:4;i<w-6;i+=7) {
      text(x+i,y+2,"[===]","slate");
      text(x+i,y+4,"oo oo",i%2?"cyan":"oak",6);
      text(x+i,y+6,"// //","steel");
    }
  }
  function hull() {
    floor(48,true);
    for(let x=16;x<183;x+=24) {
      box(x,5,24,44,"night");
      box(x+3,9,18,30,"slate");
      for(let j=0;j<3;j++) text(x+5,35+j,"////////////","night");
      for(const y of [11,32]) text(x+5,y,"o           o","steel");
      ledge(x+2,5,20,3,0,0,"slate");
      text(x+6,7,"===========","cyan",6);
      text(x+6,45,"//  -  //","slate");
    }
    for(const d of [-1,1]) {
      const x=d<0?15:184;
      for(const k of [0,1,8]) {
        const a=x+d*k,c=k===0?"steel":k===1?"ice":k===8?"slate":"night";
        stroke([[a-d*21,0],[a,11],[a,41],[a-d*16,49]],c);
        line(a,49,a+d*54,71,"slate");
      }
      for(let i=0;i<4;i++) {
        const a=d<0?0:190;
        box(a,12+i*8,10,7,"slate");text(a+3,15+i*8,"====","cyan",6);
      }
    }
    for(let i=0;i<9;i++) line(3+i*24,0,30+i*18,5,"slate");
    for(const y of [5,42,48]) line(17,y,182,y,"steel","=");
    for(const x of [53,147]) for(let j=0;j<23;j++) {
      const a=round(x+(x-100)*j/13);
      text(a,49+j,"//",j%4===0?"cyan":"slate",j%4===0?6:0);
    }
  }
  function space(x,y,w,h) {
    box(x,y,w,h,"steel");box(x+2,y+1,w-4,h-2,"slate");
    for(let i=0;i<w-9;i+=10) text(x+5+i,y,"o","ice");
    stars(x+4,y+2,w-8,h-4,round(w*h/22));
    for(const d of [0,1]) {
      const a=d?x+w-1:x;
      for(let i=0;i<4;i++) {
        const color=i===3?"steel":"night";
        line(a,y+6+i,a+(d?-12:12),y+i,color);
        line(a,y+h-6-i,a+(d?-12:12),y+h-1-i,color);
      }
    }
  }
  function planet(x,y,r) {
    // Foreshorten the bands at the limb. The far half of the ring vanishes
    // behind the sphere, while its shadow cuts across the illuminated side.
    function ring(front) {
      for(let i=-3*r;i<=3*r;i++) {
        const v=Math.sqrt(1-(i/(3*r))**2);
        const b=round(y-i*.16+(front?1:-1)*v*r*.27);
        put(x+i,b,"-",front?"oak":"bark");
        if(front) put(x+i,b+1,".",i>0?"light":"wood");
      }
    }
    ring(false);
    for(let j=-r;j<=r;j++) for(let i=-2*r;i<=2*r;i++) {
      const u=i/(r*1.66),v=j/r,q=u*u+v*v;
      if(q>1.015) continue;
      const z=Math.sqrt(Math.max(0,1-q));
      const lit=Math.max(0,-.83*u-.32*v+.22*z);
      const band=field(i/9,(j+i*.11)/1.82,17);
      const tint=blend("night",band>.56?"mint":"steel",lit*.95);
      const edge=q>.88&&lit>.3;
      put(x+i,y+j,edge?"*":".:-=+%#"[Math.min(6,Math.floor((.65*lit+.35*band)*7))],edge?blend("cyan","ice",lit):tint);
    }
    ring(true);
  }
  function bridge() {
    space(7,2,186,38);planet(129,19,13);
    for(const a of [11,59,152,195]) {
      const d=a<100?1:-1;
      for(let i=0;i<6;i++) {
        const x=a-i*d;
        line(x,2,x+12*d,39,i===0?"steel":i===1?"slate":"night");
        line(x,2,x+d*11,6,i===0?"steel":"night");
      }
    }
    for(const x of [27,75,123]) consolePanel(x,37,49);
    for(const d of [-1,1]) {
      for(let j=0;j<25;j++) {
        const w=round(j*1.52),a=100+d*(64+w),b=100+d*(40+round(j*.76));
        for(let x=Math.min(a,b);x<=Math.max(a,b);x++) {
          const edge=x===a||x===b;
          const display=j%6<3 && Math.abs(x-b)>6 && Math.abs(x-a)>5;
          put(x,41+j,edge?direction(d,1):display?pick("_-:"):".",
            edge?"ice":display?(j%2?"cyan":"steel"):"slate",display&&x%5===0?6:0);
        }
        line(b,42+j,b,50+j,"night","|");
      }
    }
    consolePanel(66,50,69);
    // Deep seat with a tapered back, headrest, arm consoles and a pedestal.
    shadow(74,66,53,5);
    oval(100,67,21,3,"steel","=",true);
    post(94,61,12,7,"steel");
    for(let j=0;j<21;j++) {
      const half=round(13+4*Math.sin(j*.2));
      for(let i=-half;i<=half;i++) {
        const rim=half-Math.abs(i);
        put(100+i,43+j,rim===0?"|":rim<3?"#":j%4===0?"-":":",
          rim===0?"ice":rim<3?"steel":rim===4?"slate":"night");
      }
    }
    ledge(87,40,27,5,3,-2,"steel");
    text(93,42,"-------o-------","night");
    ledge(83,61,35,3,0,0,"slate");
    for(const x of [72,117]) {
      ledge(x,55,12,7,x<100?5:-5,-4,"slate");
      text(x+2,56,"[o] [o]","cyan",6);
    }
  }
  function ship() {
    if(id==="ruins-front") {
      landscape();
      // Hull ribs turn away toward both ends. A recessed lock sits
      // behind the outer ring, reached by a narrowing ramp.
      for(let j=-17;j<=13;j++) {
        const r=round(76*Math.sqrt(1-(j/18)**2));
        for(let i=-r;i<=r;i++) {
          const u=i/r,q=Math.sqrt(Math.max(0,1-u*u));
          const depth=.2+.45*q-.32*j/18-.25*u;
          const rib=round(Math.asin(u)*18)%4===0;
          const c=blend("night","steel",depth);
          put(100+i,27+j,rib?"|":j%4?"'":"-",tone(c,rib?1.12:.72));
        }
      }
      for(let i=0;i<3;i++) oval(100,29+i,82,7,i===1?"cyan":"steel","=",false,6);
      for(let i=-6;i<=6;i++) text(98+10*i,22-round((i/4)**2),"[##]","cyan",6);
      for(const x of [36,151]) {
        post(x,37,11,12,"steel");
        ledge(x-4,48,19,3,3,-2,"slate");
      }
      for(let j=0;j<5;j++) box(78+j*3,26+j*2,45-j*6,18-j*2,j%2?"steel":"slate");
      line(100,35,100,43,"cyan");
      for(let j=0;j<20;j++) {
        const w=11+round(1.36*j);
        text(100-w,44+j,(j%3?"-":"=").repeat(2*w),j%3?"slate":"steel");
        for(const d of [-1,1]) {
          const x=100+d*w;
          text(x-1,44+j,"||","ice");
          if(j%4===0) line(x,39+j,x,44+j,"steel");
        }
      }
      for(const d of [-1,1]) line(100+d*11,39,100+d*37,58,"cyan");
      return;
    }
    hull();
    switch(id) {
      case "ruins-bridge": bridge();break;
      case "ruins-corridor":
        fill(0,0,200,49);
        for(const x of [0,199]) for(const y of [0,12,53,71]) line(x,y,100,32,"steel");
        for(const w of [97,76,58,44,32,23,16]) {
          const h=round(w*.37);
          box(100-w,34-h,w*2,h*2,"slate");
          for(const d of [-1,1]) {
            const x=100+d*w;
            line(x,36-h,x,30+h,"steel","|");
            for(const y of [37-h,30+h]) text(x-1,y,"###","cyan",6);
            for(let j=0;j<5;j++) line(x-d*j,35-h+j,x-d*(9+j),28-h+j,"slate");
          }
          text(100-round(w/3),35-h,"=".repeat(2*round(w/3)),"ice",6);
        }
        for(const x of [0,27,58,142,173,199]) {
          line(x,71,100,34,"steel");
          if(x===27 || x===173) line(x+1,71,100,34,"cyan","=");
        }
        for(const y of [41,44,48,54,63]) {
          const a=(y-34)*3;
          line(100-a,y,100+a,y,"slate","-");
        }
        for(const x of [6,174]) {
          consolePanel(x,31,20);
          for(let i=0;i<3;i++) line(x+i*6,17,x+i*6,26,"slate");
        }
        box(88,30,24,10,"steel",":");line(100,31,100,38,"ice");
        break;
      case "ruins-archive1":
        for(const x of [7,55,103,151]) for(let j=0;j<4;j++) {
          ledge(x,9+j*10,43,11,x<90?4:-4,-2,"slate");
          box(x+1,10+j*10,41,10,"steel");
          if((x+j)%4===0){
            for(let n=0;n<3;n++)text(x+4+n,17+j*10-2*n,"(===========]",n%2?"cyan":"steel");
            books(x+26,19+j*10,4);
          }else books(x+2+(j%2)*17,19+j*10,5+(x+j)%3);
          text(x+17,19+j*10,"[====]","ice");
        }
        line(157,12,129,59,"oak");line(173,12,145,59,"oak");
        for(let i=0;i<11;i++) line(157-2.4*i,12+4*i,173-2.4*i,12+4*i,"wood","=");
        table(38,49,68,"steel");consolePanel(51,42,35);break;
      case "ruins-lab":
        for(const x of [18,80,142]) {
          ledge(x,10,40,34,round((80-x)/10),-3,"steel");box(x+1,11,38,33,"night");oval(x+20,14,18,3,"ice","=");
          for(let j=15;j<40;j++) {
            for(const dx of [2,4,36,38]) put(x+dx,j,"|","cyan");
            for(let k=0;k<2;k++){
              const r=x===80?12*Math.sin(j*.44):x===18?8*Math.cos(j*.2):12*Math.sin(j*.86);
              put(x+20+(k?-1:1)*r,j,x===80?"@":"+",x===18?"ice":x===80?"mint":"oak",6);
            }
            if(j%3===0) line(x+10,j,x+30,j,"jade",".");
          }
          oval(x+20,40,18,3,"ice","=");consolePanel(x,43,40);
        }
        table(69,54,62,"slate");
        stamp(74,46,["   ===","   | |","   | |"," .-' '-.","(       )","|~~~~~~~|"," \\:::::/","  '---'"],"ice");
        stamp(112,48,[" =   =   = "," |   |   | ","-+---+---+-"," :   :   : "," U   U   U ","==========="],"oak");
        stamp(92,47,["   ___","   | |","   | |","  /   \\"," /~~~~~\\","/ o  o  \\","'======='"],"mint");
        break;
      case "ruins-kitchen":
        for(const x of [13,56,99,142]) {
          box(x,10,43,14,"steel");box(x+3,12,37,9,"slate");
          for(let i=0;i<3;i++) oval(x+9+12*i,17,5,3,"ice","o");
          consolePanel(x,40,43);
        }
        for(const x of [47,108]) {
          box(x,32,32,8,"steel");oval(x+16,32,16,2,"ice","=");
          mist(x+15,30,10);
        }
        table(36,54,122,"slate");tea(94,51);
        stamp(40,44,["           ___          ","       .--'---'--.      ","    .-'           '-.   ","   (=================)  "," /-|::               |-\\"," '-|::               |-'","   |::               |  ","   |::               |  ","    \\::............./   ","     '============='    "],["steel","ice","ice","oak","steel","steel","steel","steel","steel","ice"]);
        mist(51,43,9);
        for(let i=0;i<3;i++)stamp(127,51-3*i,[".--------------------."," \\                  / ","  '================'  "],["ice","steel","cyan"]);
        stamp(114,47,[" .--.    ","(::::)   "," '---\\\\   ","      \\\\  ","       \\\\ "],"oak");break;
      case "ruins-warehouse": {
        // Chain block and lifting slings over the receiving aisle.
        function cargo(x,y,w,h,ink) {
          const dx=x<90?4:-4;
          ledge(x,y,w,h,dx,-2,ink);
          box(x,y,w,h,ink);
          for(const a of [x+3,x+w-5]) {
            fill(a,y+1,2,h-2,":","steel");
            for(const b of [y+2,y+h-3])text(a,b,"[]","ice");
          }
          line(x+5,y+1,x+w-6,y+h-2,"slate");
          line(x+5,y+h-2,x+w-6,y+1,"slate");
          text(x+7,y+2,"// //","oak");
          text(x+w-13,y+h-3,"[:::]","steel");
        }
        for(const x of [18,131])post(x,2,4,48,"steel");
        ledge(17,3,119,3,0,0,"steel");
        for(const x of [81,85])fill(x,6,1,9,"8","oak");
        stamp(79,14,[".-------.","|// O //|","'---+---'","    |  , ","    '._/ "],"oak");
        cargo(63,29,45,14,"wood");
        for(const x of [67,102])line(84,19,x,29,"ice");
        for(const [x,y,w,h] of [[18,36,37,16],[22,22,31,14],[9,52,44,15],[132,35,41,16],[142,21,31,14]])cargo(x,y,w,h,"steel");
        for(let i=0;i<3;i++){
          const x=104+21*i;
          ledge(x,51,19,13,-2,-2,"slate");
          box(x,51,19,13,"steel");
          for(const y of [53,60])text(x+1,y,"=================","slate");
          text(x+6,56,"[ + ]","cyan",6);
        }
        break;
      }
      case "ruins-washroom":
        ledge(9,42,181,11,0,-6,"steel");
        for(const x of [14,76,138]) {
          ledge(x,10,48,26,x<76?5:-5,-2,"slate");box(x+2,11,44,24,"steel");
          for(let j=0;j<4;j++) line(x+8+j*4,28,x+24+j*4,15,"slate");
          stamp(x+17,31,["  .----.","  |    |","  |    |","--+--  v"],"ice");
          oval(x+24,40,21,4,"ice","=",true);water(x+11,37,27,5);
          text(x+19,44,"---------","steel");
          box(x,46,47,7,"slate");text(x+18,47,"[-------]","ice");
          for(let j=34;j<40;j++) put(x+24,j,"|","cyan",5);
        }
        stamp(60,32,["   .==.","   |   "," .-^-. "," |   | "," | + | "," '---' "],"jade");
        stamp(128,32,[" | / | "," |/  | ",".-----."," \\   / ","  '-'  "],"ice");
        break;
      case "yumemi-room":
      case "chiyuri-room": {
        const blue=id==="chiyuri-room",col=blue?"steel":"wine";
        space(blue?28:110,11,61,24);planet(blue?60:135,23,8);
        const x=blue?106:17;
        for(let i=0;i<3;i++) {
          box(x,10+i*10,72,11,col);
          if(!blue) {
            books(x+2,20+i*10,5+i*2);
            books(x+49,20+i*10,6-i);
            for(let j=0;j<=i;j++)text(x+30+j,18+i*10-j*2,"(===========]","slate");
          }
          else consolePanel(x+4,11+i*10,64);
        }
        cushions(blue?18:110,39,66,4,col);
        table(x,48,68,"steel");consolePanel(x+15,40,38);books(x,48,4);
        if(!blue) vase(x+61,42,"rose");
        else stamp(x+53,40,["    ()","    ||"," ---++---","    ||","\\   ||   /"," '======'"],"ice");
        break;
      }
    }
  }

  // Detail passes on the imported plates, after fitting to the player grid.
  // Keep highlights in the glyphs: no translucent shapes behind the ink.
  function restore() {
    function shine(x,y,rx,ry,col,amount) {
      for(let i=0;i<amount;i++) {
        const a=round(x+(rand()-.5)*2*rx), b=round(y+(rand()-.5)*2*ry);
        if(((a-x)/rx)**2+((b-y)/ry)**2>1 || g.c[b*W+a]!==" ") continue;
        put(a,b,pick("..,'"),col);
      }
    }
    switch(id) {
      case "kitchen":
        // The kettle, steam and window are kept in the imported grid.
        // Preserve the open worktop between the herbs and the fire.
        text(11,15,"_".repeat(31),"wood");
        for(const x of [17,27,38]){
          line(x,16,x,20,"bark");
          stamp(x-3,20,["  )|("," / | \\","'  v  '","  / \\"],x===27?"leaf":"jade");
        }
        for(const x of [6,16,26])stamp(x,56,["  ____  "," (____) "," |    | "," '----' "],["wood","oak","bark","wood"]);
        stamp(145,24,[".----.","| /\\ |","|<++>|","| \\/ |","'----'"],"wood");
        break;
      case "ima":
        hanging(70,17,"red",10);
        shine(70,21,11,9,"wood",70);
        sprig(195,22,-36,-6,"rose",1.1);
        for(let j=0;j<5;j++) text(76,53+j,"+::+".repeat(17),j%2?"wine":"bark");
        text(77,58,"~^~^".repeat(17),"red");
        for(let j=0;j<3;j++) text(76,50+j,"._.".repeat(22),"wine");
        stamp(92,38,["  .---.  "," / =+= \\ "," |_____| "],"mint");
        break;
      case "hondou":
        for(const x of [58,141]) {
          shine(x,29,10,7,"wood",120);
          for(let j=0;j<4;j++) text(x-1,24+j,j===0?" ' ":"(%)","light",1);
        }
        rope(70,18,60,4);
        for(const x of [84,114]) {
          stamp(x,38,["  _^_"," /___\\","(_____)","  [_]"],"light");
        }
        break;
      case "storehouse":
        // Sunlit motes in the beam from the high vent.
        for(let j=0;j<38;j++) {
          const y=round(29+rand()*28), x=round(125+rand()*16-(y-29)*.8);
          if(g.c[y*W+x]===" ") put(x,y,"*","oak",2);
        }
        for(const [x,y] of [[25,58],[35,52],[69,39],[95,40],[165,30],[166,43]]) {
          stamp(x,y,[".---.","| + |","| = |","'---'"],"oak");
        }
        barrel(79,55);barrel(96,55);barrel(88,59,"oak");
        for(const x of [106,120,136]) line(x,48,x-18,69,"bark",".");
        break;
      case "sunny-room":
        disc(88,23,5,"oak");
        for(let i=0;i<16;i++) {
          const a=Math.PI*i/8;
          line(88+11*Math.cos(a),23+7*Math.sin(a),88+16*Math.cos(a),23+10*Math.sin(a),"light","*");
        }
        vase(128,44,"rose");
        for(let i=0;i<28;i++) {
          const a=i*Math.PI/14;
          put(88+13*Math.cos(a),23+8*Math.sin(a),"*","light",2);
        }
        for(let i=0;i<6;i++) sways.push([129+i,39+i%2,"*",palette.rose,1.3,1,.1*i]);
        break;
      case "fairy-hall":
        sprig(183,18,-42,-11,"leaf",1.4);
        for(let i=0;i<5;i++) {
          const x=38+i*12,y=14+round(4*Math.sin(i*.8));
          line(x,7,x,y,"bark");
          stamp(x-2,y,["  *  "," <+> ","  v  "],pick(["rose","light","mint"]));
          sways.push([x,y+3,"*",palette.light,2,1.1,i]);
        }
        for(let j=16;j<20;j++) text(113,j,"#@#@#@#","light",1);
        mist(110,51,8);
        break;
    }
  }
  if(base) {
    restore();
    base.sways=sways;
    return base;
  }
  // Guest plates share this cell buffer, ink palette and depth-aware weather mask.
  if(draw) draw(id, {
    g, pick, round, put, text, stamp, fill, line, blend, tone, grain, field, stroke,
    ledge, post, canopy, cherry, moon, screen, roof, box, oval, motes, mist, stars,
    disc, sprig, pine, opening, windowSpan, planet,
    room, shadow, chest, cushions, table, books, scroll, vase, tea, barrel,
  });
  else if(id==="niwa") garden();
  else if(id.startsWith("ruins-") || ["yumemi-room","chiyuri-room"].includes(id)) ship();
  else if(["luna-room","star-room"].includes(id)) fairy();
  else if(["approach","keidai","torii","moriya-branch","aunn-home","plaza","temizuya","saisenbako"].includes(id)) courtyard();
  else living();
  for(let y=0;y<H;y++) {
    let start;
    for(let x=0;x<=W;x++) {
      if(x<W && glass[y*W+x]) start??=x;
      else if(start!==undefined) {
        if(x-start>=3) weatherWindows.push([start,y,x-1,y]);
        start=undefined;
      }
    }
  }
  // Cloth is present on the complete still. Its moving cells need a clear base.
  let motionBase;
  if(id==="niwa") {
    motionBase={...g,c:g.c.slice()};
    for(const [x,y] of sways) motionBase.c[x+y*W]=" ";
  }
  return {g, motionBase, CW:6, CH:10, FONT:"bold 11px monospace", particles, fireflies:[], sways, weatherWindows};
}
