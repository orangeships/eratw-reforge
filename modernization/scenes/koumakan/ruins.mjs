export const ruins = [
  "abandoned-entrance", "abandoned-hall", "abandoned-kitchen", "abandoned-bath",
  "abandoned-2f", "luna-room", "melan-room", "lilyca-room",
];

// The abandoned villa has lancets in pairs, green patina on the brass
// and a missing pane here and there. Paint the glass before the mullions.
export function drawRuin(id, kit) {
  const {put,text,line,stroke,round,tone,blend,windowSpan,grain,field,ledge,post,
    shadow,oval,box,books,chest} = kit;
  const stamp=(x,y,rows,col)=>rows.forEach((row,i)=>text(x,y+i,row,col));
  const hall=id==="abandoned-hall", entry=id==="abandoned-entrance";
  const corridor=id==="abandoned-2f", bath=id==="abandoned-bath";
  const warm=blend("light","steel",.3), cold=blend("ice","jade",.54);
  const bronze=blend("wood","slate",.48), dark=tone("slate",.61);
  const trim=blend("steel","bark",.48);
  const key=id==="luna-room"?"violet":id==="melan-room"?"mint":"rose";
  const eye=corridor?31:entry?34:hall?29:32;
  // Projection of a vertical through the far wall (z=1). Side walls
  // get taller as they approach, all courses meet at eye height.
  function shell(a,b,depth,openings) {
    const scale=x=>1+Math.max(a-x,x-b,0)*depth;
    const Y=(x,y)=>round(eye+(y-eye)*scale(x));
    const floor=hall?45:44;
    for(let x=0;x<200;x++) {
      const y=Y(x,floor);
      const beam=[a,b].includes(x);
      for(const [v,c,ch] of [[7,"slate","="],[8,dark,"#"],[9,trim,"-"],[10,"slate","_"],
        [35,"slate","_"],[36,trim,"="],[43,trim,"-"],[44,cold,"="]]) put(x,Y(x,v),ch,c);
      if(beam) line(x,8,x,y,cold);
      for(let j=y+1;j<72;j++) {
        const z=j-eye;
        const u=(x-(a+b)/2)/z;
        const seam=Math.abs(u-Math.round(u/1.16)*1.16)*z<.57;
        const across=bath?Math.floor(200/z)!==Math.floor(200/(z+1)):[47,52,60,71].includes(j);
        if(seam||across) put(x,j,seam?u<0?"/":"\\":"-",tone("slate",across?.59:.82));
        else if(field(x/19,j*.81,7)>.69) put(x,j,"-",dark);
      }
    }
    for(let x=-4;x<205;) {
      const w=round(12*scale(x));
      line(x,Y(x,36),x,Y(x,43),trim);
      if(bath) {
        line(x,Y(x,18),x,Y(x,35),dark);
        for(let y=18;y<=34;y+=4) line(x,Y(x,y),x+w,Y(x+w,y),dark);
      }
      x+=w;
    }
    for(const [x,r] of openings) {
      for(let i=-r-3;i<=r+3;i++) {
        const X=x+i;
        if(X<0||X>=200) continue;
        const u=Math.abs(i)/r, h=Y(X,34), t=Y(X,12+7*(1-Math.sqrt(Math.max(0,1-u**1.5))));
        const top=Math.max(0,t);
        for(let j=top;j<=h;j++) {
          const v=(j-t)/(h-t);
          const n=j-t;
          if(u>=1||n<2) {
            put(X,j,n<2?"=":"|",u>1.14||n===1?trim:cold);
          } else {
            const fret=Math.abs(i)<1||j===Y(X,23)||j===Y(X,30);
            const d=1-Math.abs(2*u-1);
            const crown=j<=Y(X,21-d*3);
            if(fret||crown&&j>Y(X,18)&&u>.12&&u<.91) {
              put(X,j,fret?i===0?"|":"=":"o",fret?cold:trim);
              continue;
            }
            const branch=field(X/6,j/6,x);
            const hedge=v>.66+.31*branch;
            const cut=(x+i*2)%23===1&&j%5===2;
            const ink=hedge?tone("jade",.42+branch*.6):blend("slate","ice",v*.86+.12);
            const lead=i%6===0;
            put(X,j,hedge?(branch>.53?"^":"."):cut?"*":lead?"|":v<.33?":":".",
              cut?"ice":tone(ink,lead?.87:.74),cut?2:0);
            windowSpan(X,j,1);
          }
        }
        put(X,h+1,"=",warm);
      }
      for(const d of [-1,1]) {
        const k=x+d*(r+3);
        post(k-1,Y(k,10),3,Y(k,36)-Y(k,10),cold);
      }
    }
    for(const x of [a,b]) if(x>0&&x<199) {
      post(x-2,8,5,floor-7,"slate");
      for(const y of [9,11,42]) ledge(x-3,y,7,2,0,0,cold);
    }
  }
  function candle(x,y) {
    put(x,y-3,"*","light",1);
    text(x-1,y-2,"[|]",warm);
    text(x-2,y-1,"'vVv'",bronze);
    put(x,y,"|",warm);
  }
  function chandelier(x,y,s) {
    line(x,0,x,y-5,bronze);
    for(let j=1;j<y-5;j+=3) put(x,j,"o",warm);
    for(let i=0;i<2;i++) {
      const r=s-7*i;
      for(let u=-r;u<=r;u++) {
        const t=u/r;
        put(x+u,y+round(4-6*t*t)-i*5,"=",i?bronze:warm);
      }
      for(const d of [-1,1]) {
        candle(x+d*r,y-2-i*5);
        const k=x+d*round(.7*r);
        line(k,y+1-i*5,k,y+3-i*5,cold);
        put(k,y+4-i*5,"V","ice",2);
      }
    }
    line(x,y-8,x,y+6,bronze);
    stamp(x-2,y-2,[" (o) ","[===]"," \\_/ ","  |  "],warm);
    text(x-1,y+6,"<*>","ice",2);
  }
  function web(x,y,d) {
    for(const [a,b] of [[23,1],[18,5],[14,9],[7,12],[1,15]]) line(x,y,x+a*d,y+b,"slate");
    for(const r of [1,.64,.34]) {
      stroke([[x+d*21*r,y+1],[x+d*14*r,y+4*r],[x+d*11*r,y+7*r],
        [x+d*6*r,y+9*r],[x+d,y+14*r]],cold,".");
    }
  }
  function desk(x,y,w) {
    shadow(x-2,y+11,w+10,5);
    for(const i of [x+2,x+w-5]) {
      post(i,y+2,3,10,bronze);
      ledge(i-1,y+11,5,1,2,-1,warm);
    }
    ledge(x+2,y+1,w-4,3,3,-2,"bark");
    ledge(x,y,w,2,6,-3,warm);
  }
  function portal(x,y,r,open=false) {
    const foot=45, ink=blend("jade","slate",.53);
    for(let i=-r;i<=r;i++) {
      const u=i/r, top=y+round(10*(1-Math.sqrt(1-u*u)));
      const X=x+i;
      for(let j=top;j<=foot;j++) {
        const frame=Math.abs(i)>=r-2||j<top+3;
        const exterior=open&&i>-r*.42&&i<r*.64;
        if(frame) {
          put(X,j,j<top+3?"=":"|",j===top||Math.abs(i)===r?warm:trim);
        } else if(exterior) {
          const grass=j>=foot-3-6*field(i/5,2);
          const shrub=j>=foot-7-12*field(i/11,5);
          put(X,j,grass?i%2?"/":"|":shrub?"^":j>foot-17?":":" ",
            grass?ink:shrub?"pine":"slate");
          windowSpan(X,j,1);
        } else {
          put(X,j,i%7?"|":"#",tone(ink,.41+.27*Math.cos(i*.86)));
        }
      }
      if(open&&Math.abs(i)<11&&i%5===0) line(X,foot,X+i*.52,foot-8,"leaf");
    }
    for(const d of [-1,1]) {
      post(x+r*d-2,y+10,5,foot-y-9,cold);
      const a=x+d*(r-4), b=open?x+d*(r-16):x;
      for(const v of [y+13,foot-7,foot]) line(a,v,b,v+(open?3:0),bronze,"=");
      line(b,y+11,b,foot+(open?3:0),warm);
    }
    ledge(x-r-4,foot+3,r*2+8,2,4,-2,trim);
  }
  function balustrade(x,y,X,Y,n) {
    for(let i=0;i<=n;i++) {
      const a=round(x+(X-x)*i/n), b=round(y+(Y-y)*i/n);
      post(a-1,b,3,10,bronze);
      text(a-1,b+4,"(o)",warm);
      text(a-1,b+8,"[_]",bronze);
    }
    for(let i=0;i<2;i++) line(x,y+i,X,Y+i,i?bronze:warm,"=");
    line(x,y+10,X,Y+10,trim,"=");
  }
  function bench(x,y,w,col) {
    for(const i of [x,x+w-4]) post(i,y+4,4,11,bronze);
    for(let i=0;i<w;i++) {
      const h=round(2-2*Math.cos((i/w-.5)*Math.PI));
      for(let j=h;j<12;j++) {
        put(x+i,y+j,j===h?"_":j===8?"=":i%7===0?"|":":",
          j===h?warm:tone(col,j<8?.9-.065*j:j===8?1.2:.54));
      }
    }
    for(const u of [x-2,x+w-5]) ledge(u,y+6,7,6,4,-2,col);
    ledge(x,y+11,w,2,3,-2,bronze);
  }

  if(entry) {
    shell(38,132,.015,[[17,12],[53,8],[114,8],[166,17]]);
    portal(83,11,20,true);
    for(const i of [-1,1]) {
      line(83+i*19,48,83+i*57,71,trim);
      line(83+i*22,48,83+i*63,71,cold);
    }
    web(132,9,-1);
    bench(139,42,42,"jade");
    for(const x of [19,31,35,53,128,138,185,197]) {
      const y=53+round(9*grain(x,1));
      for(let i=-4;i<=4;i++) line(x,y,x+i*2,y-3-9*grain(i,x),i%3?"pine":"jade");
    }
    chandelier(85,7,13);
  } else if(hall) {
    shell(85,175,.012,[[10,16],[54,13],[102,10],[190,10]]);
    for(let i=0;i<15;i++) {
      const x=168-5*i,y=18+2*i;
      ledge(x,y,48,3,-4,-2,trim);
      line(x,y,x+47,y,cold,"_");
    }
    balustrade(114,34,181,7,12);
    post(111,32,6,15,bronze);
    oval(114,31,3,2,warm,"o",true);
    chandelier(72,20,24);
    bench(14,40,48,"violet");
    web(16,41,1);
    desk(44,50,45);
    candle(62,49);
    web(85,9,-1);
  } else if(corridor) {
    shell(111,149,.019,[[10,20],[62,13],[95,8],[172,13]]);
    portal(130,13,13);
    for(const d of [-1,1]) for(const w of [17,20]) line(130+d*w,48,130+d*round(w*2.4),71,w===17?trim:cold);
    for(const x of [23,74,104,163,197]) {
      const r=x>150?149:111;
      const z=1+Math.abs(r-x)*.019;
      post(x-3,0,7,round(31+13*z),"slate");
      ledge(x-4,round(29+13*z),9,3,0,0,warm);
    }
    chandelier(130,9,13);
    balustrade(0,59,102,36,13);
    web(149,10,-1);
  } else if(bath) {
    shell(27,116,.013,[[52,14],[92,14],[150,14]]);
    for(const [x,y] of [[8,24],[70,33],[124,18],[176,29]]) {
      stroke([[x,y],[x+5,y+2],[x+2,y+5],[x+7,y+6],[x+6,y+9]],"slate");
      line(x+2,y+5,x-4,y+6,trim);
    }
    const cx=101;
    for(const x of [74,128]) post(x,57,4,6,bronze);
    for(let j=0;j<14;j++) {
      const w=round(46-j*.74);
      for(let i=-w;i<=w;i++) {
        const u=i/w;
        put(cx+i,46+j+round(4*(1-u*u)),j===13?"=":i%3===0?"#":"|",
          tone("steel",.37+.42*Math.sin(4+4.6*u)+.24*(1-j/14)+.33));
      }
    }
    oval(cx,46,47,6,"steel","=",true);
    oval(cx,45,44,5,"ice","-",true);
    oval(cx,45,39,4,cold,"_",true);
    stroke([[67,43],[67,35],[72,33],[76,33],[76,36]],warm);
    candle(25,44);
    desk(14,45,23);
    web(115,10,-1);
  } else if(id==="abandoned-kitchen") {
    shell(67,161,.014,[[14,14],[47,10],[139,14],[183,14]]);
    ledge(82,9,18,14,6,-3,trim);
    for(let i=0;i<=9;i++) ledge(82-i*2,17+i,18+i*4,1,4,-2,trim);
    ledge(62,26,60,2,4,-2,warm);
    for(const x of [71,82,97,107]) {
      const j=32+round(3*grain(x,4));
      line(x,28,x,j,warm);
      oval(x,j,4,2,bronze,"#",true);
    }
    ledge(61,41,59,13,7,-3,bronze);
    for(const x of [65,84,103]) {
      box(x,44,14,8,trim);
      text(x+5,46,"(o)",warm);
      text(x+4,49,"=====",bronze);
    }
    ledge(60,40,61,2,6,-3,cold);
    desk(135,45,49);
    candle(159,44);
    desk(18,52,55);
    for(const x of [28,53]) stamp(x,44,["      o      ","   .-===-.   "," /_________\\ ","o|::::::.. |o"," |::::::.. | ","  '======='  "],warm);
    web(67,10,-1);
  } else {
    const violin=id==="luna-room", trumpet=id==="melan-room";
    const l=violin?74:trumpet?25:43, r=violin?174:trumpet?113:135;
    shell(l,r,violin?.014:.012,violin?[[11,15],[50,12],[150,15]]:
      trumpet?[[44,10],[87,13],[179,18]]:[[18,14],[72,15],[109,11],[171,17]]);
    const x=violin?113:trumpet?49:82, y=violin?46:trumpet?50:48;
    // A curved headboard, quilt draped over the foot of the bed.
    const bx=violin?14:135;
    bench(bx+6,32,44,key);
    for(let i=0;i<10;i++) {
      const a=bx+5-round(i*.56);
      for(let u=0;u<47;u++) put(a+u,41+i,i===0||i===8?"=":u%9===0?"|":":",
        i<3?"steel":tone(key,.51+.35*Math.sin(u*.41)+.21*(i/9)));
    }
    ledge(bx,51,47,5,7,-8,bronze);
    for(const a of [bx,bx+43]) post(a,44,4,14,warm);
    chandelier(violin?86:trumpet?127:54,15,16);
    web(r,9,-1);
    if(violin||trumpet) {
      desk(x-26,y,49);
      books(x-22,y,4);
      candle(x+17,y-1);
      if(violin) {
        stamp(x-4,y-20,[
          "     _o_     ","    o|#|o    ","    o|#|o    ","     |||     ","     |||     ",
          "     |||     ","     |||     ","  .--|||--.  "," /  :|||:  \\ "," | . ||| . | ",
          "  )  |||  (  "," ( f ||| f ) "," /   ===   \\ ","/    |||    \\","|   :|||:   |",
          "\\    \\|/    /"," '.___V___.' ","     /|\\     ","   _/ | \\_   ","  '======='  ",
        ],warm);
        line(x+10,y-20,x+4,y-1,"steel");
      } else {
        stamp(x-8,y-13,[
          "                        /|","                      .':|","        T T T       .':::|",
          "   .----|-|-|------':::::|",">==o====H=H=H======.:::::|","   |    U U U   |   '.:::|",
          "    '==========='     '.:|","            |           \\|","            |             ",
          "           /|\\            ","         _/ | \\_          ","       '========='        ",
        ],warm);
      }
    } else {
      ledge(x-35,y-17,65,19,6,-3,"slate");
      box(x-32,y-14,59,13,bronze);
      for(const d of [-1,1]) {
        candle(x+d*24,y-18);
        oval(x+d*19,y-8,6,4,warm,"o");
        post(x+d*29-2,y,4,12,bronze);
      }
      ledge(x-37,y,68,4,5,-3,warm);
      for(let i=0;i<61;i++) {
        put(x-34+i,y,i%2?"|":"#","ice");
        put(x-34+i,y-1,[1,3,7,9,11].includes(i%14)?" ":"#","pearl");
      }
      box(x-11,y-10,18,8,"steel");
      for(let j=0;j<3;j++) text(x-9,y-8+j*2,"-o----o- -o--o",warm);
      bench(x-17,y+6,25,"plum");
    }
    if(!trumpet) chest(violin?166:9,40,23,trim);
  }
}

