// Coordinates are cells. Shelves sit behind the counter, so keeping the
// painting order also masks the view of the weather through the shop window.
export const shops = ["sakaya","cafe","suzunan","hanaya","shokuryo","kashiten","koryori","yaoya","geidontei"];

export function drawShop(id, kit) {
  const { room, opening, screen, hanging, shadow, post, ledge, table, barrel,
    books, mist, motes, sprig, tea, canopy, cushions, line, stroke, fill, put,
    stamp, text, box, oval, tone, blend, grain, pick, round } = kit;

  // Width of each course, from lip to foot. Keep the narrow reflected
  // edge opposite the highlight even in the deepest shadow.
  function turned(x, y, profile, glaze, pattern) {
    profile.forEach((r,j) => {
      const c=typeof glaze==="function"?glaze(j):glaze;
      for(let i=-r;i<=r;i++) {
        const u=i/r;
        const spec=Math.exp(-((u+.51)**2)/.038);
        const light=.32+.53*(1-u*u)-.18*u+.37*spec+(u>.88?.35:0);
        const edge=j===0 || j===profile.length-1;
        const side=profile[j-1]===r?"|":(r>profile[j-1])===(i<0)?"/":"\\";
        const ch=pattern?.(i,j,r) ?? (edge?"-":Math.abs(i)===r?side:spec>.65?"#":u<.15?":":" ");
        put(x+i,y+j,ch,tone(c,Math.round(light*6)/6*(j===0?1.34:j===profile.length-1?.86:1)));
      }
    });
  }
  function jar(x,y,c) {
    turned(x,y,[4,3,5,6,6,6,5,4],j=>j<2?"wood":c);
    text(x-3,y+2,"-------","wood");
    stamp(x-1,y+3,["[_]"," : "],["oak","wood"]);
  }
  function flask(x,y,c) {
    turned(x,y,[3,2,2,2,2,3,5,6,6,6,6,6,5],j=>j===2||j===7||j===11?"oak":c);
    text(x-2,y+9,"<(*)>","light");
  }
  function rack(x,w,rows,draw) {
    shadow(x,47,w,3);
    fill(x,10,w,38);
    ledge(x-2,9,w+4,2,0,0,"wood");
    const height=Math.floor(36/rows);
    for(let j=0;j<rows;j++) {
      const y=47-height*j;
      draw(x+3,y-1,j);
      ledge(x,y,w,2,0,0,"bark");
      line(x,y,x+w-1,y,"wood","=");
    }
    for(const a of [x,x+w-3]) post(a,10,3,39,"wood");
  }
  function counter(x,y,w,c="wood") {
    shadow(x,y+10,w,5);
    ledge(x,y,w,12,x<60?6:-6,-4,c);
    for(let i=3;i<w-15;i+=14) {
      box(x+i,y+3,13,8,tone(c,.88));
      for(let k=2;k<=10;k+=2) line(x+i+k,y+4,x+i+k,y+9,tone(c,.46),"|");
      text(x+i+4,y+4,"o---o","oak");
    }
    ledge(x-2,y-1,w+4,3,0,0,c);
  }
  function shade(x,y,c) {
    line(x,0,x,y,"steel","|");
    turned(x,y,[2,3,5,7,9,11,12],c);
    text(x-9,y+6,"===================","light",1);
    text(x-4,y+7,"'##@@@##'","light",1);
  }
  function noren(x,y,n,c) {
    ledge(x-3,y-1,n*16+5,2,0,0,"oak");
    for(let k=0;k<n;k++) for(let i=0;i<15;i++) {
      const h=13+round(Math.sin(i*.38+k));
      const color=tone(c,.82+.28*Math.sin(i*.65+k));
      for(let j=1;j<=h;j++) put(x+k*16+i,y+j,j===h?"-":i%6===0?"|":" ",color);
      put(x+k*16+i,y+h-2,"-",tone("pearl",.74));
    }
  }
  function cellar() {
    opening(85,14,51,28);
    rack(18,62,4,(a,y,j)=>{
      for(let i=0;i<4;i++) jar(a+6+i*14,y-7,["jade","slate","steel","bark"][(j+i)%4]);
    });
    screen(141,11,24,34,"steel",true);
    line(154,0,154,13,"oak","|");
    canopy([[154,16,11,7]],["pine","jade","leaf"],27);
    stamp(152,21,["[\\/]"," \\/ "," /\\ ","/  \\"],"oak");
    hanging(30,6,"wood");
    for(const [x,y] of [[139,42],[156,42],[148,35],[170,49],[131,48],[159,55]]) barrel(x,y);
    counter(10,47,64);
    flask(35,33,"steel"); jar(55,38,"jade");
    turned(23,42,[4,3,2],"ice");
  }
  function coffee() {
    opening(37,12,79,31);
    rack(122,46,3,(x,y,j)=>{
      for(let i=0;i<3;i++) {
        const a=x+6+13*i;
        if(j===1) jar(a,y-7,"steel");
        else cup(a,y);
      }
    });
    shade(47,13,"jade"); shade(138,9,"slate");
    table(39,43,32,"bark",5);
    cup(49,46); cup(64,45);
    cushions(50,54,17,1,"slate");
    counter(124,47,63,"bark");
    // Crank, copper hopper and square drawer of a hand grinder.
    ledge(156,39,14,7,-3,-2,"wood");
    box(157,40,12,5,"oak"); text(161,42,"(o)","light");
    turned(162,33,[7,7,6,4,3,4],"oak");
    line(162,30,162,33,"steel"); line(162,30,174,28,"steel","=");
    text(172,27,"(@)","wood");
    cup(136,45); mist(134,40,7);
    table(12,57,46,"wood",6);
    cup(46,60); mist(44,55,9);
    oval(25,60,9,1,"steel","=",true);
    turned(25,56,[3,5,6,6],"oak");
  }
  function cup(x,y) {
    stamp(x-5,y-4,[".-------.  ","|       |-."," \\:    /-' ","  '---'    ","-----------"],["ice","steel","steel","slate","steel"]);
    text(x-4,y-3,"'-----'","wood");
  }
  function library() {
    opening(86,13,43,28);
    for(const x of [15,135]) rack(x,61,4,(a,y)=>{
      books(a,y+1,8); books(a+28,y+1,8);
      post(a+24,y-7,3,8,"wood");
    });
    hanging(116,8,"wood");
    table(24,48,55,"bark",8);
    function pile(x,y,n) {
      for(let i=0;i<n;i++) {
        const a=x+round(2*Math.sin(i*2)),b=y-3*i;
        ledge(a,b,19,3,a<100?4:-4,-2,pick(["jade","steel","wood","slate"]));
        text(a+2,b+1,"|-----=-------|","oak");
      }
    }
    pile(21,51,4); pile(12,65,3);
    // Writing desk in the light from the side of the sash.
    for(const d of [-1,1]) for(let i=0;i<=12;i++) {
      const k=round(2*Math.sin(i*.22));
      for(let j=0;j<=8;j++) {
        const x=60+d*(i+round(j*i/40)), y=47+j-k;
        const type=i>1 && i<11 && i%2===0 && j>0 && j<6;
        put(x,y,j===8?"-":j===0?"_":type?"|":":",
          j===8?"jade":type?"shade":tone("light",.55+k*.14));
      }
    }
    cushions(48,63,23,1,"jade");
    counter(141,52,45);
    pile(151,48,4);
    motes(17,"oak",".+'",.09);
  }
  function bouquet(x,y,c) {
    sprig(x,y-5,-8,-11,c,.65); sprig(x,y-5,9,-9,c,.65);
    for(const d of [-1,1]) for(const n of [5,8,12]) {
      const a=x+d*n,b=y-7-round(grain(n,x)*10);
      line(x,y-4,a,b,"jade");
      stamp(a-2,b-1,[" .o. ","(*@*)"," 'o' "],[c,"pearl",c]);
    }
    turned(x,y-6,[8,8,7,7,6,6,5],"steel");
  }
  function flowers() {
    opening(46,12,111,31);
    for(const x of [44,137,170]) {
      for(const dx of [-7,0,7]) line(x,1,x+dx,13,"oak");
      for(let dx=-6;dx<7;dx+=4) for(let i=0;i<6+grain(dx,x)*7;i++)
        text(x+dx+round(Math.sin(i)),13+i,i%2?"v/":"\\v",pick(["jade","leaf","pine"]));
      turned(x,13,[7,7,5,4,3],"wood");
      canopy([[x,13,11,5]],["pine","jade","leaf"],x);
    }
    table(25,41,49,"wood",5);
    bouquet(36,43,"plum"); bouquet(65,44,"pearl");
    counter(122,44,62);
    bouquet(140,42,"light"); bouquet(169,42,"steel");
    for(const [x,y,c] of [[16,56,"leaf"],[43,61,"plum"],[155,60,"leaf"],[182,65,"pearl"]]) bouquet(x,y,c);
    motes(12,"pearl","o,.'",.16);
  }
  function produce(x,y,c) {
    for(let j=0;j<2;j++) for(let k=0;k<=j+2;k++) {
      const a=x+5+(k+.5-j*.5)*7,b=y+j*3;
      turned(a,b,[2,3,3,2],i=>tone(c,1.22-i*.12));
      text(a-1,b-1,"\\|/","leaf");
      put(a-1,b+1,"o","light");
    }
    ledge(x,y+6,31,6,4,-3,"wood");
    for(let i=0;i<3;i++) text(x+4,y+7+2*i,"=---------------------=","oak");
    for(const a of [x+2,x+28]) post(a,y+6,2,6,"bark");
  }
  function grocery() {
    opening(96,14,67,26);
    rack(21,69,3,(x,y,j)=>{
      for(let i=0;i<4;i++) {
        const a=x+i*16;
        if(j===0) barrel(a,y-7);
        if(j===1) jar(a+7,y-7,"jade");
        if(j===2) {
          turned(a+7,y-8,[4,3,4,6,7,7,7,7,6],"oak");
          text(a+3,y-7,"===X===","bark");
          text(a+4,y-3,"[###]","slate");
        }
      }
    });
    shade(110,8,"slate");
    counter(130,44,59,"bark");
    post(155,28,3,13,"oak");
    turned(156,40,[3,5,7],"wood");
    line(139,30,173,30,"light","=");
    text(155,30,"(o)","ice");
    for(const x of [139,173]) {
      for(const d of [-1,1]) line(x,30,x+d*7,37,"oak",d>0?"\\":"/");
      turned(x,37,[8,7,5,3],"oak");
    }
    for(const x of [21,46]) {
      turned(x,44,[9,9,9,10,10,10,10,10,10,9,9,8,8],"oak",
        (i,j)=>j%4===0?"-":i%5?" ":"|");
      oval(x,44,10,2,"light","=",true);
      for(let j=-4;j<=1;j++) {
        const r=9-round(j*j*.43);
        for(let k=-r;k<=r;k++) put(x+k,44+j,Math.abs(k)===r?"_":":",tone("light",.72-.035*j-k*.009));
      }
    }
    produce(43,52,"leaf"); produce(151,51,"wood");
  }
  function market() {
    opening(56,14,91,28);
    noren(20,6,3,"jade"); noren(133,6,3,"jade");
    hanging(98,5,"oak");
    for(const [x,y] of [[23,30],[57,31],[132,31]]) {
      for(let d=-9;d<=9;d+=6) sprig(x+15,y+2,d,-10,"leaf",.6);
      produce(x,y,x===57?"oak":"leaf");
    }
    for(const [x,y,c] of [[8,41,"leaf"],[41,44,"oak"],[126,42,"jade"],[159,44,"wood"],[16,54,"jade"],[150,56,"leaf"]]) produce(x,y,c);
    for(const x of [26,33,40]) {
      for(const d of [-1,1]) sprig(x,51,6*d,-6,"leaf",.45);
      turned(x,51,[2,3,3,3,3,3,2,2,1],j=>j<5?blend("leaf","ice",j*.22):"ice");
    }
    motes(9,"light","'..",.12);
  }
  function sweets() {
    opening(49,12,70,31);
    screen(128,11,36,33,"steel",true);
    noren(126,5,3,"slate");
    shade(33,10,"steel"); shade(151,9,"jade");
    table(125,46,43,"bark",6);
    tea(133,44);
    cushions(132,59,21,1,"jade");
    // The display case leaves a clear aisle from the entry to the tea corner.
    counter(11,47,76,"bark");
    box(14,29,70,18,"steel");
    ledge(12,27,74,3,2,-2,"oak");
    for(const x of [26,49,72]) {
      turned(x,42,[2,1,1,5],"ice");
      oval(x,41,9,1,"mint","=",true);
    }
    for(const x of [22,28]) {
      line(x,32,x,41,"oak","|");
      for(const [y,c] of [[32,"wood"],[35,"pearl"],[38,"leaf"]]) turned(x,y,[1,2,1],c);
    }
    turned(49,36,[7,7,7,7,7,7],j=>["pearl","wood","light","bark","light","oak"][j]);
    for(const x of [45,49,53]) turned(x,33,[1,2,1],"wood");
    for(const [x,y] of [[72,34],[68,38],[76,38]]) {
      turned(x,y,[2,3,3,2],j=>j===2?"wood":"light");
    }
    for(const x of [14,37,60,82]) post(x,30,2,17,"wood");
    for(const x of [21,57,79]) for(let j=0;j<5;j++) {
      put(x-j,30+j,"/","ice",6); put(x+3-j,30+j,"/","steel",6);
    }
  }
  function kitchen() {
    opening(91,13,68,29);
    screen(36,11,35,34,"steel",true);
    noren(18,5,4,"jade");
    shade(126,10,"slate");
    counter(116,47,65);
    for(const x of [129,148,166]) {
      for(let i=0;i<3;i++) turned(x,41-i*2,[6,5,4,3],j=>j===1?"steel":"ice");
    }
    for(const x of [122,151]) cushions(x,61,19,1,"slate");
    // Small iron pot over the hearth to the left of the service aisle.
    ledge(19,57,59,4,7,-7,"slate");
    for(const d of [-1,1]) for(let i=0;i<3;i++)
      line(49-d*17,50+i,49+d*17,54+i,i?"bark":"wood","=");
    for(let i=0;i<26;i++) {
      const h=round(grain(i,6)*4+1);
      for(let j=0;j<h;j++) put(36+i,53-j,pick("~*%#"),j<2?"light":j<4?"oak":"wood",1);
    }
    post(48,0,3,31,"bark");
    for(let j=1;j<32;j+=5) text(47,j,"[===]","oak");
    stamp(47,31,[" || "," || ","(_/ "],"steel");
    for(const d of [-1,1]) {
      stroke([[49,33],[49+d*8,33],[49+d*14,37],[49+d*14,42]],"steel");
      mist(47+5*d,38,9,"ice");
    }
    turned(49,40,[15,15,14,14,14,13,13,12,10,8],j=>
      j===0||j===2?"ice":j<6?"slate":blend("slate","wood",(j-6)/4));
    oval(49,40,15,2,"steel","=",true);
    for(let j=-1;j<=1;j++) for(let i=-14+3*j*j;i<=14-3*j*j;i++)
      put(49+i,40+j,pick("~o.:*"),pick(["wood","oak","leaf"]),grain(i,j)>.72?3:0);
    for(const d of [-1,1]) text(48+d*14,42,"[O]","ice");
    barrel(8,45); barrel(66,41);
  }
  function tavern() {
    opening(36,14,31,23,true); opening(135,14,29,23);
    stroke([[163,15],[155,21],[144,20],[138,18]],"wood");
    stroke([[155,21],[151,24],[144,25]],"bark");
    canopy([[143,18,8,4],[154,18,9,4],[146,25,9,3]],["pine","jade","mint"],36);
    // Indigo noren painted with a breaching whale over breaking waves.
    noren(69,6,4,"slate");
    stamp(77,7,[
      "               .-. .-.                           ",
      "              '   V   '             __      __   ",
      "           _______|_____            \\ '----' /   ",
      "       .-'@@@@@@@@@@@@@@'-._         '-.  .-'    ",
      "     .'@@@@@*@@@@@@@@@@@@@@@'-._       / /       ",
      "    /@@@@@@@@@@@@@@@@@@@@@@@@@@@'-----' /        ",
      "   |=====.___@@@@@@@@@@@\\@@@@@@@_____,-'         ",
      "    \\||||||||'--------.__\\@@\\_.-'                ",
      "     '-.__|||||||||||||||'\\@@\\                   ",
      "          '--------------' '--'                  ",
    ],["ice","ice","mint","mint","mint","mint","ice","ice","ice","steel"]);
    for(let i=0;i<4;i++) text(70+16*i,17,"._/\\_,._/\\_,.","ice");
    counter(37,37,127);
    for(const x of [46,61,81,119,139,154]) jar(x,28,x%2?"jade":"steel");
    for(const x of [24,176]) hanging(x,13,"wood");
    for(const x of [7,126]) {
      table(x+7,50,53,"wood",10);
      if(x===7) {
        flask(x+18,44,"ice");
        tea(x+29,49);
      } else {
        flask(x+53,42,"jade");
        oval(x+24,56,20,3,"ice","=",true);
        stamp(x+9,51,[
          "                _/\\_       __,",
          "      .----====/====\\_    / / ",
          "    .' o )   / / / /  '--' /  ",
          "   <_____)__/_/_/_/____.--.\\  ",
          "       '---._______/       \\_\\",
        ],["steel","ice","oak","wood","steel"]);
        sprig(x+34,58,4,-2,"leaf",.4);
      }
      for(const a of [x+8,x+36]) cushions(a,65,20,1,"slate");
    }

  }
  room();
  const painter = {
    sakaya: cellar, cafe: coffee, suzunan: library, hanaya: flowers, shokuryo: grocery,
    kashiten: sweets, koryori: kitchen, yaoya: market, geidontei: tavern,
  };
  painter[id]();
}
