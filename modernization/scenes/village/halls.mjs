// Public buildings, the Hieda estate and the inn. Coordinates in 6x10 cells.
export const halls = ["shukaisho", "hieda", "terakoya", "sento", "shukuya", "kashikiri", "toilet", "police"];

export function drawHall(id, kit) {
  const { room, opening, stamp, put, text, fill, line, stroke, oval, disc, box,
    post, ledge, screen, table, shadow, books, chest, barrel, tea, scroll, hanging,
    mist, cushions, sprig, vase, canopy, grain, field, tone, blend, round, pick } = kit;
  room();

  function lamp(x,y,col) {
    shadow(x-8,y,19,3);
    for (const i of [-6,5]) post(x+i,y-9,2,10,"wood");
    for (let j=-6;j<=6;j++) for (let i=-6;i<=6;i++) {
      const k = Math.max(0,1-Math.hypot(i,j*.8)/7);
      put(x+i,y-14+j,Math.abs(i)===6?"|":j%3===0?"-":k>.56?"@":"#",
        j%3===0?tone(col,.55):blend(col,"light",k),k>.4?1:0);
    }
    for (const b of [y-22,y-8]) ledge(x-8,b,17,2,2,-1,"wood");
    text(x-7,y,"'============='","oak");
  }

  // A continuous snow line over two differently lit slopes of the Fuji mural.
  function fuji() {
    box(37,11,126,31,"oak");
    for (let y=12;y<41;y++) for (let x=38;x<162;x++) {
      const u=x-92, v=y-16, ridge=7+1.12*v+.085*v*v, t=Math.abs(u)/ridge;
      let c=blend("slate","steel",(y-10)/35),ch=" ";
      if (v>=0 && t<=1) {
        const facet=field((u+v*.6)/5,v/10);
        const snow=v<4+facet*5+Math.sin(u*1.9);
        const face=u>v*.37-2?"night":"slate";
        c=snow?blend("steel","ice",1.5-t*.6-v/14):blend(face,"steel",facet*.65);
        ch=t>.91?(u<0?"/":"\\"):snow?"#":u%3?" ":u>0?"\\":"/";
      }
      if (v>17+field(x/9,1)*4) { ch=pick("~-=  "); c=blend("jade","ice",grain(x,y)); }
      put(x,y,ch,c);
    }
    disc(133,21,3,"oak");
    for (const [x,y,w] of [[42,18,27],[55,20,20],[125,24,31],[119,26,20]])
      text(x,y,"_".repeat(w),"pearl");
    for (const d of [-1,1]) {
      const x=100+d*59;
      stroke([[x,39],[x-d*4,33],[x-d*17,30]],"bark");
      canopy([[x-d*17,30,15,4],[x-d*5,34,12,5],[x,28,9,5]],["night","pine","jade"],82);
    }
    ledge(36,41,128,2,2,-1,"slate");
  }

  function bath(privateBath) {
    if (privateBath) {
      opening(48,13,70,25,true);
      scroll(132,12,"jade");
      for (let i=0;i<6;i++) {
        const x=8+i*4;
        post(x,16-i%3*4,4,39+i%3*4,"jade");
        for(let j=24+i%3;j<55;j+=9) text(x,j,"====","leaf");
      }
      lamp(171,54,"wood");
    } else {
      fuji();
      for(const x of [20,179]) hanging(x,11,"bark");
      for(const [x,y] of [[147,43],[164,48],[183,53]]) {
        box(x-6,y-18,13,13,"steel",":");
        line(x-4,y-9,x+4,y-16,"ice");
        ledge(x-6,y-3,14,2,2,-1,"slate");
        text(x-3,y-5,"o-|--o","ice");
        text(x-2,y-4,"  |","steel");
      }
    }
    const cx=privateBath?122:89, a=privateBath?39:53, b=privateBath?8:7;
    const edge=privateBath?"oak":"steel";
    shadow(cx-a,55,2*a,8);
    // Curved staves, contact shadow, inner lip, then the broken reflection.
    for(let i=-a;i<=a;i++) {
      const h=round(b*Math.sqrt(1-(i/a)**2)), u=i/a;
      const c=tone(edge,.34+.62*Math.exp(-((u+.45)**2)/.22));
      for(let j=0;j<6;j++) put(cx+i,50+h+j,j===1||j===5?"=":i%5?"#":"|",
        j===1||j===5?"slate":i%5?c:tone(c,.5));
      for(let j=-h;j<=h;j++) {
        const rim=h-Math.abs(j), n=grain(i,j);
        if(rim<2 || Math.abs(u)>.97) {
          put(cx+i,50+j,rim?"=":"_",tone(edge,rim?.75:1.28));
        } else {
          const sheen=Math.abs(i+Math.sin(j*12)*6+20)<10 || Math.abs(i-34+Math.cos(j)*5)<5;
          const ripples=field(i/6,j*3,18);
          put(cx+i,50+j,ripples<.59?" ":sheen?"~":"-",blend("pine",sheen?"ice":"cyan",ripples*(sheen?1:.56)),n>.93?4:0);
        }
      }
    }
    const x=cx-a+6;
    post(x-4,38,5,12,"wood");
    ledge(x-3,38,17,3,2,-1,"oak");
    for(let j=41;j<=49;j++) text(x+11,j,"|:|","ice",5);
    for(let j=0;j<2;j++) oval(x+12,50,6+j*4,1+j,"mint","~",false,3);
    for (const [i,j,r] of [[-7,47,9],[14,53,11],[26,49,7]]) mist(cx+i,j,r,"steel");
    barrel(14,54,"oak");
    line(19,55,7,48,"light");
    table(157,55,28,"bark",4); cushions(161,55,18,1,"ice");
  }

  function page(x,y,w,h,col) {
    fill(x+1,y+1,w,h,":","shade");
    for (let i=0;i<w;i++) for (let j=0;j<h;j++) {
      const mark=i%3===1 && i>1 && j>=1 && j<h-1 && grain(i,j,x)>.2;
      const border=i===0||i===w-1;
      put(x+i,y+j,j===0||j===h-1?"-":border?"|":mark?":":".",
        tone(col,border?.72:mark?.9:.53));
    }
    text(x+round(w/2)-1,y,"@","red");
  }
  function notices(x,y,n) {
    ledge(x,y,n*16+4,28,3,-1,"wood");
    box(x+1,y+1,n*16+2,26,"bark",":");
    for (let i=0;i<n;i++) for (let j=0;j<2;j++)
      page(x+i*16+3,y+3+j*12,11+i%3,8+(i+j)%3,["light","ice","oak"][(i+j)%3]);
  }
  function notebook(x,y) {
    for(const d of [-1,1]) for(let i=0;i<10;i++) {
      const a=x+i*d,b=y-round(1.3*Math.sin(i*.32));
      for(let j=0;j<5;j++) put(a,b+j,j===0?"_":i%3===2 && j<4?":":".",tone("light",.94-.035*j-(i===0?.5:0)));
      put(a,b+5,"=","wine");
    }
  }
  function school() {
    opening(121,14,39,24);
    ledge(36,12,78,26,2,1,"wood");
    box(38,13,74,23,"oak");
    for(let y=14;y<35;y++) for(let x=39;x<111;x++)
      put(x,y,pick(" .:. "),tone("jade",.4+.4*field(x/13,y/5)));
    // Chalk compass construction and multiplication lesson.
    oval(60,24,13,8,"ice","o");
    stroke([[47,24],[66,17],[66,31],[47,24]],"light");
    line(47,24,73,24,"ice");
    text(61,17,"A","mint"); text(44,24,"B","mint"); text(67,31,"C","mint");
    for (let j=0;j<5;j++) text(82,17+j*3,(4+j)+" x  7  =  "+(4+j)*7,"ice");
    ledge(36,36,79,2,2,-1,"oak"); text(86,35,"===   [####]","light");
    table(69,41,42,"bark",4); books(96,43,4); notebook(82,40);
    for (const [x,y,w] of [[32,48,30],[134,48,30],[11,59,43],[143,59,43]]) {
      table(x,y,w,"wood",4); notebook(x+14,y-1);
      text(x+28,y+1,"=====>","light");
    }
    hanging(22,12,"oak");
  }

  function manor() {
    // The garden is visible between two sliding leaves and behind the gallery.
    opening(39,12,121,32,true);
    for (const x of [67,128]) post(x,11,4,34,"wood");
    screen(132,12,28,32,"steel",true);
    sprig(157,40,-24,-18,"rose",1.6);
    sprig(145,32,6,-12,"plum");
    for (const x of [21,178]) hanging(x,11,"plum");
    ledge(34,45,132,3,4,-1,"wine");
    chest(12,39,33,"wine"); vase(27,30,"pearl");
    table(91,47,45,"bark",6);
    tea(93,45); notebook(127,46);
    for(const x of [87,124]) cushions(x,61,24,1,"slate");
    lamp(174,58,"wood");
  }

  function inn() {
    screen(37,12,49,32,"slate",true);
    opening(100,13,58,25,true);
    // Gathered side drapes, gently scalloped across the upper valance.
    for(const d of [-1,1]) for(let j=0;j<57;j++) {
      const width=round(7+13*((35-j)/33)**2);
      for(let i=0;i<width;i++) {
        const k=i/width, fold=.55+.4*Math.cos(k*24+.4);
        put(100+d*(81-i),j,i===width-1?"/":fold>.8?"#":":",
          Math.abs(j-35)<2?"oak":blend("night","violet",fold*(.5+k*.4)));
      }
    }
    for(let x=17;x<=182;x++) {
      const h=round(6+7*Math.abs(Math.sin((x-17)*Math.PI/55)));
      const fold=.68+.23*Math.sin((x-17)*Math.PI/5.5);
      for(let j=0;j<h;j++) put(x,j,j===h-1?"v":fold>.83?"|":fold>.56?":":".",
        j===h-1?"oak":tone("steel",fold*(1-j/h*.45)));
    }
    hanging(93,15,"bark",9);
    cushions(38,48,66,4,"plum");
    for(const x of [44,78]) cushions(x,45,20,1,"pearl");
    table(143,50,30,"bark",5); tea(144,47);
    lamp(22,56,"oak");
  }

  function washroom() {
    opening(42,13,46,15);
    for(const x of [96,132]) {
      ledge(x,11,34,38,2,0,"bark");
      screen(x+2,13,30,9,"steel");
      for(let i=0;i<7;i++) post(x+3+4*i,23,4,25,"wood");
      ledge(x+1,33,32,2,2,-1,"bark"); text(x+4,34,"[o]--","light");
    }
    hanging(179,11,"oak");
    table(25,44,51,"wood",8);
    ledge(49,33,6,12,2,-1,"jade");
    ledge(50,33,17,3,2,-1,"leaf");
    for(let j=36;j<46;j++) put(65,j,"|","ice",5);
    for(let j=0;j<8;j++) {
      const a=24-round(j*j/7);
      for(let i=-a;i<=a;i++) put(53+i,45+j,i%4?"#":"|",tone("steel",1.25-j*.08-i*.014));
    }
    oval(53,45,24,4,"ice","=",true);
    oval(61,45,8,1,"cyan","~",false,3);
    barrel(82,55); vase(22,40,"leaf");
    for(const x of [108,120,146,158]) {
      oval(x,57,4,5,"wood","-",true);
      stamp(x-3,54,["  ___  "," /===\\ ","|:::::|","'-----'"],"oak");
    }
  }

  switch (id) {
    case "sento": return bath(false);
    case "kashikiri": return bath(true);
    case "terakoya": return school();
    case "hieda": return manor();
    case "shukuya": return inn();
    case "toilet": return washroom();
    case "police":
      opening(40,13,50,25);
      notices(94,12,4);
      for(let j=0;j<2;j++) chest(151,41-j*16,34,"slate");
      table(31,45,81,"bark",7); books(38,48,5); notebook(70,46);
      // Brass badge on the counter, peaked cap on the blotter.
      stamp(89,43,["   .-----------.  ",".-'#############'.","\\#####[ * ]######/"," '==============' ","  |____________|  "," /::::::::::::::\\ "," '--------------' "],["steel","slate","oak","wood","steel","slate","steel"]);
      stamp(68,52,["   /\\   "," <(++)> ","   \\/   "],"light");
      lamp(23,57,"oak"); break;
    case "shukaisho":
      opening(128,14,31,23);
      notices(38,12,5);
      hanging(24,12,"wine"); hanging(177,12,"wine");
      for(const x of [35,70]) cushions(x,49,24,1,"jade");
      table(31,49,72,"wood",7); tea(37,47);
      notebook(85,48); chest(150,37,35); books(154,34,7);
      for(const x of [31,73]) cushions(x,64,25,1,"jade");
      break;
    default: throw Error("Unknown hall " + id);
  }
}
