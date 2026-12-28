// Floor plans use world coordinates so that paper screens, steam cups,
// hanging cloth and window openings are cut by the same nearest surface.
export function furnish(id,k,v,{trim,accent,loft,manor,side,passage}) {
  const {solid:B,stamp:S,cell,project,rest,crock,tea,cover}=v;
  const {tone:T,grain}=k;
  const {abs,sin,cos,round,floor}=Math;
  const has=(...ids)=>ids.includes(id);
  const cloth=loft?"violet":manor?"steel":"jade";
  function table(x,z,w,l,h=1.16,col="wood") {
    for(const a of [-1,1]) for(const b of [-1,1])
      B(x+a*(w/2-.29)-.11,0,z+b*(l/2-.27)-.11,.23,h,.23,col);
    B(x-w/2+.14,h-.39,z-l/2+.14,w-.28,.32,l-.28,"bark");
    B(x-w/2,h-.18,z-l/2,w,.18,l,col);
    B(x-w/2,h-.07,z-l/2-.05,w,.08,.08,"oak");
  }
  function mat(x,z,w,l,col,h=.25,y=0) {
    cover(x-w/2,y,z-l/2,w,h,l,col);
  }
  function console(x,z,w,h,n=3) {
    B(x-w/2,0,z,w,h,1.43,trim);
    for(let j=0;j<n;j++) {
      const y=j*h/n;
      B(x-w/2+.14,y+.05,z-.12,w-.28,h/n-.1,.14,"wood");
      B(x-.34,y+h/n*.52,z-.24,.68,.1,.17,"oak");
    }
  }
  function volumes(x,y,z,n) {
    const colors=["jade","steel","oak","plum","mint","slate"];
    for(let i=0;i<n;i++) {
      const h=.45+grain(i,x,id)*.48;
      B(x+i*.25,y,z,.23,h,.6,colors[(i+id)%6]);
      B(x+i*.25,y+h*.68,z-.03,.2,.1,.09,"pearl");
    }
  }
  function rack(x,z,w,h,goods="books") {
    const n=round(h/1.15);
    for(const a of [-1,1]) B(x+a*(w-.2)/2-.1,0,z,.2,h,.96,trim);
    for(let j=0;j<=n;j++) {
      const y=j*h/n;
      B(x-w/2,y,z,w,.13,.95,"wood");
      if(j===n) continue;
      if(goods==="books") volumes(x-w/2+.28,y+.13,z+.08,floor((w-.56)/.25)-(j%3)*2);
      if(goods==="vessels") {
        for(let a=x-w/2+.7;a<x+w/2-.5;a+=1.12)
          crock(a,y+.13,z+.19,j+round(a*3),j%2?"mint":"ice");
      }
      if(goods==="crates") for(let a=x-w/2+.27;a<x+w/2-1.16;a+=1.33)
        B(a,y+.13,z+.16,1.18,.81,.74,j%2?"slate":"bark");
    }
  }
  function plant(x,y,z,col=accent) {
    rest(x,y,z,["      /)  ","  \\  /   v"," \\|\\/  _/ ","  |  //   ","  \\ //    ","   Y/     ","   |      "],"jade",0,5);
    rest(x,y,z,["      *  ","  o     *"," *   o   ","        o"],col,0,9);
    rest(x,y,z,["  ===  ","  | |  "," /   \\ ","| *:* |"," \\___/ "],"ice");
  }
  function scroll(x,z,ink=accent) {
    B(x-1.05,1.47,z,2.1,3.6,.1,ink);
    for(const y of [1.39,5.04]) B(x-1.28,y,z-.04,2.56,.14,.18,"oak");
    S(x,4.51,z-.09,["  .--. "," (####)","  '--' "],"pearl");
    S(x,3.12,z-.1,["       /\\","  /\\  /  \\"," /  \\/    ","/    ~~   ","  ----~~  ","  ~~~     "],"ice");
  }
  function bed(x,z,col=cloth,high=manor) {
    const h=high?.72:.2;
    B(x-1.84,0,z-2.69,3.68,h,5.38,trim);
    mat(x,z,3.59,5.28,"pearl",.29,h);
    mat(x,z-.74,3.67,3.96,col,.36,h+.29);
    for(const a of [-1,1]) mat(x+a*.79,z+1.96,1.37,.88,"ice",.28,h+.29);
    if(high) {
      B(x-1.9,0,z+2.69,3.8,2.08,.17,"wood");
      for(const a of [-1,1]) B(x+a*1.88-.1,0,z+2.66,.22,2.38,.26,"oak");
    }
  }
  function books(x,h,z,col="steel") {
    for(let j=0;j<3;j++) {
      B(x-.76+.12*(j%2),h+j*.18,z,1.51,.18,.89,j===1?"oak":col);
      B(x-.68+.12*(j%2),h+j*.18+.05,z-.03,1.35,.08,.04,"pearl");
    }
  }
  function paper(x,h,z) {
    B(x-.84,h,z,1.69,.07,1.22,"ice");
    for(let j=0;j<4;j++) B(x-.58,h+.07,z+.18+j*.24,.89+.11*(j%2),.02,.04,"slate");
  }
  function desk(x,z,w=4.7) {
    table(x,z,w,2.41,1.42);
    paper(x,1.42,z-.67); books(x-1.41,1.42,z-.57);
    rest(x+1.41,1.42,z+.13,[" \\|/ ","  || "," [::]"," '=='"],"oak");
    mat(x,z-2.29,1.97,1.43,cloth);
  }
  function hearth(x,z) {
    B(x-1.73,0,z-1.37,3.46,.42,2.74,"slate");
    B(x-1.42,.42,z-1.17,2.84,.09,2.34,"shade");
    B(x-.06,1.68,z,.12,5,.12,"wood");
    rest(x,.53,z,["   |   ","   |   ","  _n_  "," /   \\ ","/=====\\","|:::::|"," \\___/ "],"steel",0,2);
    rest(x,.53,z-.54,[" *  * ","*#*#**"],"oak",1);
  }
  function screen(x,z,w,h,col) {
    B(x,0,z,w,h,.21,(a,b,r,f)=>{
      if(a<.13||a>w-.13||b<.22||b>h-.22) return [a<.13||a>w-.13?"|":"=",trim];
      const u=a/w,t=b/h;
      if(w>2&&abs(u-.5)<.017)return ["|","wood"];
      if(abs((a-.25*w)**2+(b-h*.73)**2-.12)<.045)return ["*","oak"];
      const rise=h*(.32+.09*sin(u*6)+.18*cos(u*9))-b;
      if(abs(rise)<.12)return [rise<0?"-":"~","mint"];
      if(rise>0&&abs(t-.14)<.024)return ["~",col];
      return [" ","night"];
    });
    for(const a of [x,x+w-.2]) B(a,0,z-.46,.21,.24,1.04,trim);
  }
  function wash(x,z) {
    console(x,z,3.42,1.24,2);
    B(x-1.27,1.24,z+.18,2.54,.38,1,"ice");
    B(x-.85,1.62,z+.27,1.7,.04,.75,"cyan");
    B(x+.42,1.52,z+.74,.12,.82,.13,"steel");
    B(x+.42,2.23,z+.32,.12,.12,.54,"ice");
    B(x-1.18,2.47,z+.95,2.36,2.34,.16,trim);
    B(x-1,2.61,z+.9,2,2,.1,(a,b)=>{
      if(a<.1||a>1.9||b<.13||b>1.87) return [a<.1||a>1.9?"|":"-","steel"];
      return [abs(a-b-.37)<.1||abs(a-b-.63)<.05?"/":" ","ice"];
    });
    B(x+.42,2.06,z+.32,.12,.18,.13,"ice");
  }
  function tub(x,z,w,l,col) {
    B(x-w/2,0,z-l/2,w,1.26,l,col);
    for(const sign of [-1,1]) {
      B(x-w/2-.08,1.26,z+sign*(l/2-.14)-.2,w+.16,.26,.42,col);
      B(x+sign*(w/2-.14)-.2,1.26,z-l/2,.42,.26,l,col);
    }
    B(x-w/2+.27,1.32,z-l/2+.27,w-.54,.06,l-.54,(a,b,r,f,i,j)=>{
      const v=grain(floor(i/6),j,id);
      return [v>.68?"~":" ",T("cyan",.38+.57*v),v>.68?3:0];
    });
    for(let u=-1;u<=1;u++) {
      const [a,b]=project(x+u*w*.23,1.61,z);
      k.mist(a,b,7+u);
    }
    B(x-w/2+.85,0,z-l/2-1,w-1.7,.58,1.03,col);
    B(x-w/2-.08,1.46,z-l/2-.1,w+.16,.07,.42,id===825?"oak":"ice");
  }
  function cook(x,z) {
    console(x,z,6.8,1.63,2);
    for(const a of [-1.67,1.67]) {
      B(x+a-1.26,1.63,z-.02,2.52,.19,1.52,"slate");
      rest(x+a,1.82,z+.54,["   _o_   "," /=====\\ ","(:::::::)"," \\_____/ "],"steel");
      rest(x+a,1.82,z+.54,["  .  "," ~  '","   ~ "],"ice",2,4);
      S(x+a,1.22,z-.29,["[#####]","|*###*|"],"oak",1);
    }
    B(x-3.24,4.37,z,6.48,.28,1.67,"steel");
    B(x-1.32,4.64,z+.27,2.64,1.67,1.12,"slate");
  }
  function banquette(x,z,w) {
    B(x-w/2,0,z-1,w,.63,2,"wood");
    B(x-w/2,.63,z+.73,w,1.34,.4,cloth);
    mat(x,z-.13,w-.14,1.69,accent,.34,.63);
    for(const a of [-1,1]) B(x+a*(w/2-.19)-.19,.63,z-1,.38,.84,2,trim);
  }
  function dining(x,z,w,l,n) {
    table(x,z,w,l,1.6); tea(x,1.6,z);
    const glaze=manor?"oak":"ice";
    for(let i=0;i<n;i++) {
      const a=x+w*((i+.5)/n-.5);
      for(const b of [-1,1]) {
        const q=z+b*(l*.5+.82);
        if(manor) {
          table(a,q,1.42,1.34,.87);
          B(a-.68,.86,q+b*.61-.08,1.36,1.12,.16,"wood");
        } else mat(a,q,1.63,1.22,cloth);
        rest(a,1.6,z+b*(l/2-.43),[".---.","\\___/"," --- "],glaze);
      }
    }
  }
  function hall() {
    if(has(816,868)) {
      for(let z=8;z<33;z+=8) {
        table(-side*2.82,z,1.28,2.38,1.58);
        plant(-side*2.82,1.58,z,id===816?"rose":"mint");
      }
      if(id===868) {
        for(let i=0;i<5;i++) B(-3.6+i*.6,0,22,.31,4,.29,"wood");
        B(-3.61,3.98,21.8,3.64,.25,.58,"oak");
      }
    } else if(id===860) {
      for(let i=0;i<13;i++) B(-3.69,0,10+i*.74,3.17,.39*(i+1),.75,"wood");
      for(let i=0;i<7;i++) B(-.62,i*.78,10+i*1.48,.21,1.72,.31,"oak");
      console(2.57,8,2.1,1.54); plant(2.57,1.54,8.51);
    } else {
      for(let z=7;z<30;z+=8) {
        B(-3.8,4.69,z,7.6,.31,.36,"wood");
        for(let i=-3;i<4;i++) B(i-.38,3.61,z,.85,1.12,.11,"jade");
      }
      console(-2.6,10,2,1.3); books(-2.6,1.3,10.37);
    }
  }
  if(passage) return hall();
  switch(id) {
    case 807: // Mountain patrol: sword stand and strategy board
      bed(5,10,"slate",false); console(-4.9,11.9,4.2,1.45);
      for(const h of [1.87,2.34]) {
        B(-6.57,h,12.37,3.46,.13,.16,"ice"); B(-6.67,h,12.37,.74,.21,.26,"wood");
        B(-5.89,h-.13,12.39,.09,.43,.17,"oak");
      }
      for(const x of [-5.81,-4.14]) B(x,1.45,12.38,.14,1.02,.13,"bark");
      table(.38,6.8,3.2,3.1,.89,"oak");
      // These lines are thinner than a cell in world coordinates. Project
      // their endpoints and join the cells so the grid does not break up.
      B(-.97,.89,5.5,2.7,.04,2.7,()=>[" ","night"]);
      {
        const point=(i,j)=>project(-.97+i*.45,.94,5.5+j*.45);
        function rule([x,y,d],[u,v,e],ch) {
          const count=Math.max(abs(u-x),abs(v-y));
          for(let i=0;i<=count;i++) {
            const t=i/count;
            cell(round(x+(u-x)*t),round(y+(v-y)*t),Math.min(d,e)-.17,ch,T("oak",.85));
          }
        }
        for(let i=0;i<7;i++){
          rule(point(0,i),point(6,i),"-");
          rule(point(i,0),point(i,6),i===0?"|":"\\");
        }
        const pieces=[".......","..X....",".OOXX..","..OX.O.","...OXX.","....O..","......."];
        for(let j=0;j<7;j++) for(let i=0;i<7;i++) {
          const [a,b,d]=point(i,j),piece=pieces[j][i];
          cell(a,b,d-3.15,piece==="."?"+":piece==="O"?"O":"@",piece==="O"?"ice":piece==="X"?"light":"oak");
        }
      }
      mat(-2.8,6.8,1.66,1.94,"jade"); mat(3.66,6.8,1.66,1.94,"jade");
      break;
    case 808: // Editorial table, type cases and camera
      rack(5.42,11.91,4,4.8); bed(-5.28,10.6,"wine",false);
      desk(.16,8,6.8);
      for(let j=0;j<3;j++) books(-2.51,.54*j,6.2);
      for(const dir of [-1,0,1]) {
        const [a,b,d]=project(2.78,2.18,6.33);
        const [u,t,e]=project(2.78+dir*.96,0,dir===0?5.91:6.68);
        for(let j=b;j<=t;j++) {
          const f=(j-b)/(t-b);
          const x=round(a+(u-a)*f);
          const ch=dir===0?"|":dir>0?"\\":"/";
          for(const i of [0,1]) cell(x+i,j,d+(e-d)*f-.09,ch,i?"wood":"oak");
          if(j===t||j===b+4) for(let i=-1;i<3;i++) cell(x+i,j,d+(e-d)*f-.11,"=","steel");
        }
      }
      B(2,2.18,6,1.57,1.04,.79,(a,b,r,f)=>{
        const edge=a<.09||a>1.48;
        if(f==="side")return [r<.1?"|":":","slate"];
        if(f==="top"||b> .93||b<.12)return ["=","steel"];
        if(edge)return ["|","steel"];
        if(a<.38&&b>.71)return ["#","ice"];
        if(a>1.29)return [":","oak"];
        return [".","slate"];
      });
      B(2.48,3.22,6.21,.52,.23,.4,"steel");
      B(2.14,3.22,6.18,.2,.15,.22,"oak");
      S(2.78,3.04,5.92,["  .---.  "," /=====\\ ","| ((O)) |"," \\=====/ ","  '---'  "],"ice");
      break;
    case 809:
      bed(-5.24,10.3,"violet"); rack(-1.5,12.5,3.1,3.44);
      desk(3.45,9.1,5.52);
      for(const x of [2.63,4.44]) {
        B(x-.82,1.45,9.6,1.64,1.42,.2,"slate");
        B(x-.73,1.57,9.52,1.46,1.18,.1,"cyan");
        S(x,2.5,9.43,x<3?[" .---. ---","(  +  ) =="," '---' ---"]:["- ----- ","[ ] --- ","- ====  "],"ice",2);
      }
      table(-.2,5.39,3,1.86,.91); tea(-.2,.91,5.46);
      break;
    case 810:
      hearth(0,7.51);
      for(let i=0;i<3;i++) mat(-3.53,5.8+i*2,1.7,1.6,"bark");
      rack(5.21,12.42,4.48,3.53,"vessels"); console(-4.82,11.94,4.17,1.43);
      plant(-5.26,1.43,12.36,"leaf");
      break;
    case 812: // Altar dais, paired standards and braided rope with paper streamers
      for(let j=0;j<3;j++) B(-5.32+j*.61,j*.34,8+j*.76,10.64-j*1.22,.34,5.42-j*.76,trim);
      table(0,11.9,6.83,2.11,2.23);
      for(const a of [-1,1]) {
        B(a*4.6-.21,0,9.54,.42,6.49,.49,"wood");
        B(a*3.4-.68,2.64,9.61,1.36,3.51,.13,"jade");
        S(a*3.4,5.43,9.51,["   /\\   ","  /  \\  "," < () > ","  \\  /  ","   \\/   "],"mint");
        plant(a*2.16,2.23,11.63,"mint");
      }
      for(let i=-24;i<=24;i++) {
        const h=5.45+(i/24)**2*.86;
        B(i*.19-.11,h,9.31,.22,.24,.21,i%3?"oak":"wood");
        if(i%6===0) S(i*.19,h,9.29,["|/"," /","/|"," ' "],"pearl");
      }
      B(-1,2.21,11.82,2,2,.42,"oak");
      S(0,3.89,11.78,["  .---.  "," / *   \\ ","| ***** |"," \\   * / ","  '---'  "],"ice");
      console(0,5.7,5.5,1,1);
      break;
    case 817:
      bed(-4.91,10.2,"violet"); scroll(0,13.55,"jade");
      table(.4,8.4,4.64,2.89); tea(.21,1.16,8.1); mat(.4,5.53,2.21,1.76,"plum");
      console(5.28,11.56,3.75,2.39); plant(5.27,2.39,12,"rose");
      break;
    case 818:
      bed(-5.27,10.1,"leaf"); table(.49,6.91,4,2.92,.83); plant(.19,.83,7.11,"leaf");
      mat(4.24,7.2,1.97,1.68,"jade"); rack(5.1,12.26,4,3.39,"vessels");
      for(let i=0;i<4;i++) rest(-2+i,0,11,[" ___ ","(_*_)","/   \\"],"jade");
      break;
    case 819:
      console(-5.61,11.61,3.49,1.75); plant(-5.6,1.75,12.37,"rose");
      rack(5,12.4,3.71,3.6,"vessels"); dining(0,8.71,6.23,3.52,3);
      break;
    case 820:
      bed(5.21,10.49,"jade"); desk(-3.58,9.6); rack(1.01,12.47,3.18,3.55);
      plant(-6.34,0,8,"mint"); mat(.56,6,3.1,2.3,"steel",.05); books(.45,.05,6);
      break;
    case 821: case 834:
      B(-7.91,0,9.18,15.82,.57,4.82,trim);
      B(-3.4,0,8.1,6.8,.31,1.1,trim); mat(0,10.3,5.54,1.91,accent,.1,.57);
      if(id===834) {
        scroll(0,13.47); for(const x of [-5,5]) plant(x,.57,10.4,"rose");
        screen(-6.89,6,4.49,3.5,cloth);
      } else {
        rack(-5.24,11.81,3.8,3.5,"crates"); plant(5.3,.57,11);
        for(let i=0;i<3;i++) for(const a of [-.24,.24]) B(-1.35+1.17*i+a,0,6.26,.36,.21,1.11,"wood");
      }
      break;
    case 822: case 836: case 863:
      cook(id===822?-3.8:id===836?3.8:0,11.9);
      rack(id===822?5:-5.21,12.46,4.12,4.63,"vessels");
      if(manor) rack(5.52,12.48,3.73,3.44,"crates");
      table(loft?-1:1,7.54,loft?7.6:5.88,2.62,1.58);
      tea(loft?-2.2:1.77,1.58,7.5);
      for(let i=0;i<3;i++) rest((loft?1:-1)+i*.44,1.58,7.12,["\\|/","(o)"],i%2?"leaf":"rose");
      if(id===822) hearth(4.31,8.5);
      break;
    case 823:
      mat(4.46,10.51,3.46,1.81,"mint",.24);
      mat(4.46,10.51,3.46,1.81,"slate",.24,.24);
      break;
    case 824: case 864:
      wash(-side*4.34,11.75);
      for(let i=0;i<2;i++) screen(side===1?.08+i*3.37:-6.69+i*3.37,9.13,3.3,4.28,cloth);
      plant(side*5.71,0,6.92,"leaf"); mat(-side*3.97,9.97,3.21,1.44,"steel",.09);
      if(manor) rack(6,12,2.22,3.39,"crates");
      break;
    case 825: case 837: case 866: case 870:
      tub(id===866?0:side*2.78,id===870?8:9.68,id===866?8.34:6.57,id===837?6:4.65,id===825?"wood":"steel");
      if(id===870) wash(4.2,11.58);
      else {
        rack(-side*5.58,12.41,3.53,3.37,"vessels");
        for(let i=0;i<3;i++) mat(-side*4.6,7.51,2.3,1.29,i%2?"steel":"ice",.2,i*.2);
      }
      if(id===837) plant(-4.22,0,8.6,"rose");
      if(id===825) { table(4.55,6,2.8,1.81,.75); crock(4.55,.75,5.54,2,"oak"); }
      if(id===866) screen(4.57,6.38,3.2,3.69,"jade");
      break;
    case 835:
      scroll(0,13.5); banquette(0,11.48,6.64); table(.7,7.91,5.3,2.8);
      tea(.88,1.16,7.81);
      for(const x of [-5.53,5.53]) { table(x,10,2.58,2,1.43); plant(x,1.43,10.26,"rose"); }
      break;
    case 838:
      screen(3.7,10.22,3.6,3.66,"plum"); banquette(-2.5,10,6);
      table(-2.36,6.63,4.1,2.43); books(-3.2,1.16,6.61,"plum");
      tea(-1.33,1.16,6.52); plant(1.91,0,10.4,"rose");
      break;
    case 839:
      table(-.69,8.59,4.63,2.43,.74); tea(-.89,.74,8.51);
      for(const x of [-4.42,3.1]) mat(x,8.5,1.68,1.84,"plum");
      screen(-6.81,12.7,4,4,"plum"); plant(-5.9,0,11.69,"rose");
      break;
    case 840:
      bed(4.93,10.27,"plum"); screen(-6.93,10,3.36,3.81,"slate");
      table(-1.04,7.64,4.87,2.59); plant(-2.54,1.16,8.12,"rose");
      rest(-.2,1.16,7.61,[" v  v  v ","(o)(o)(o)","\\_______/"],"rose");
      mat(-1.12,5.52,2.2,1.44,"violet");
      break;
    case 841:
      bed(-5.02,10.22,"violet");
      for(let i=0;i<4;i++) {
        const x=1.7+i*1.42,z=11-.36*i;
        B(x,0,z,1.43,4.26,.39,(a,b)=>{
          if(a<.09||a>1.34||b<.17||b>4.09)return [a<.09||a>1.34?"|":"=","wood"];
          const wave=b-2-.91*sin(a+i*1.43);
          if(abs(wave)<.12)return ["~","ice"];
          return [wave<-.21&&wave>-.67?":":" ","violet"];
        });
      }
      table(1.23,6.98,4.63,2.39,.99);
      for(let i=0;i<4;i++) mat(2.35,7.1,1.78,1,i%2?"violet":"pearl",.19,.99+.19*i);
      books(0,.99,6.57);
      break;
    case 851:
      rack(-5.48,12.36,3.87,3.61,"vessels"); bed(5.11,10.06,"pearl");
      desk(-1.12,8.82); plant(-5.81,0,7,"oak"); plant(2.97,0,10.41,"rose");
      break;
    case 852:
      bed(-5.16,10.23,"wine"); console(4.16,11.79,5.6,1.86);
      mat(.42,8,6.46,4.79,"jade",.44);
      for(let i=0;i<6;i++) {
        rest(-1.72+i*.87,.44,7.91,[".---.","|   |",i%2?"| * |":"| o |","|   |","'---'"],(j,r)=>r===2&&j===2?"rose":"ice");
      }
      for(let i=0;i<3;i++) mat(-2.03+i*2.39,4.77,1.56,1.38,"plum");
      break;
    case 853:
      bed(5.1,10,"steel"); rack(-5.28,12.49,4.13,4.36,"crates");
      table(-1.48,7.99,6.84,2.84,1.24);
      for(let i=0;i<5;i++) {
        const x=-3.91+i*1.21;
        B(x-.45,1.24,7.34,.9,.26,.86,"slate");
        rest(x,1.5,7.69,[" /\\ ","<##>"," \\/ "],["rose","cyan","violet","jade","oak"][i],2);
      }
      break;
    case 861:
      scroll(0,13.61); banquette(0,11,7.17); table(-.3,7.24,5.21,2.47);
      tea(-.83,1.16,7.2); books(1.13,1.16,7.01);
      banquette(-5.31,7.91,3.11); plant(5.15,0,9.52,"mint");
      break;
    case 862:
      dining(0,8.41,9.37,3.44,4); rack(-5.12,12.37,4.16,4.48,"vessels");
      console(5.23,11.89,3.62,1.88); plant(5.25,1.88,12.54,"mint");
      break;
    case 865:
      bed(-3.77,9.96); console(3.78,11.82,4.44,2.11);
      table(2.6,6.94,3.62,2.15); tea(2.64,1.16,6.8);
      break;
    case 869:
      bed(4.75,10.47,"jade"); console(1.22,11.44,2.49,1.27,2); plant(1.22,1.27,12.04);
      screen(-6.99,11.41,4.16,3.65,"jade"); desk(-2,7.51);
      break;
    case 871:
      for(const x of [-5.32,0,5.32]) rack(x,12.57,4.43,4.72);
      desk(-1,7.79,7.27);
      for(let i=0;i<3;i++) books(1.69,1.42+i*.54,7.34,"jade");
      console(5.33,8.28,3.29,2.61); plant(5.44,2.61,8.77,"mint");
      break;
    case 872:
      bed(-4.93,10.06,"oak"); desk(3.9,9.52);
      table(-.51,5.92,3.11,1.76,.86); tea(-.46,.86,5.93);
      plant(1.15,0,11.84,"pearl");
      break;
    case 873:
      bed(4.33,10.61,"violet"); console(-4.9,12,4.37,2.1);
      plant(-4.91,2.1,12.52,"mint"); banquette(-2.92,8.74,5.07);
      table(-2.91,5.61,3.9,2.14); books(-3.93,1.16,5.41); tea(-2.12,1.16,5.63);
      break;
    default: throw Error("Missing summit floor plan: "+id);
  }
}
