// The shaft, bridges, old capital and the furnace basin share a silhouette.
// Distance is expressed by quieter hatching and cooler stone, never a wash.
export const streets = [948,901,915,923,925,926,928,929,930,931,932,939,944,945,946,947,949];

export function cavern(id,k) {
  const {put,text,stamp,fill,line,stroke,post,blend,tone,field,grain,ledge,oval,
    canopy,roof,barrel,table,tea,vase,shadow,mist,round:R} = k;
  const {abs,sqrt,sin,cos,PI,max,min,floor} = Math;
  const forge = [928,929,930,947,949].includes(id);
  const warm = forge?"red":"oak", cool = forge?"bark":"slate";
  const noise=(x,s)=>field((x+id)/15,s,id);
  // Unequal facets share a crest. The pale edge faces the water below.
  function cliff(x,y,r,h,down=false,col=cool,light=1) {
    for(let i=-r;i<=r;i++){
      const u=i/r;
      const tip=R(h*(1-abs(u)**.77)*(.81+.28*noise(i+x,y)));
      for(let j=0;j<=tip;j++){
        const q=j/h, a=u/max(.04,1-q), ridge=abs(a+.34-.14*sin(q*6));
        const bevel=tip-j<2 || ridge<.07;
        const tint=bevel?.88:ridge<.39?.53:a>0?.19:.31;
        const color=tone(col,light*tint*(.64+.56*q));
        const ch=bevel?(a>0!==down?"\\":"/"):ridge<.16?":":" ";
        put(x+i,y+(down?j:-j),ch,color);
      }
    }
  }
  function grotto() {
    for(let i=-12;i<225;i+=13) cliff(i,47,21,11+R(noise(i,2)*22),false,cool,.65);
    for(let i=-9;i<220;i+=17) {
      const h=7+R(noise(i,5)*19);
      cliff(i,-1,20,h,true,cool,1.2);
      cliff(i+9,-1,9,R(h*(.47+grain(i,id))),true,cool,1.35);
    }
    for(const dir of [-1,1]){
      const x=100+dir*98;
      cliff(x,56,35,54,false,cool,1.42);
      cliff(x-dir*16,54,14,25,false,cool,1.25);
      cliff(x,0,44,34,true,cool,1.2);
    }
  }
  function chain(x,y,end,col="steel") {
    for(let j=y;j<=end;j++) put(x,j,j%2?"o":"|",tone(col,j%2?.74:.54));
  }
  function lamp(x,y,top=y-4,col="oak"){
    chain(x,top,y-2,"wood");
    stamp(x-2,y-2,[".===.","|:::|","|:::|","'==='","  v  "],[col,"wood","wood",col,"bark"]);
    for(const q of [y-1,y]) text(x-1,q,"#@#",col==="cyan"?"mint":"light",1);
  }
  function festoon(a,b,x,y,sag,n) {
    for(let i=a;i<=x;i++){
      const t=(i-a)/(x-a), j=R(b+(y-b)*t+4*sag*t*(1-t));
      put(i,j,"-","wood");
      if((i-a)%n===Math.floor(n/2)){
        text(i-1,j+1,"[I]","oak");
        put(i,j+1,"#","light",1);
        put(i,j+2,"'","wood");
      }
    }
  }
  function water(y,ink="cyan") {
    fill(0,y,200,72-y);
    for(let j=y;j<72;j++) for(let i=0;i<200;i++) {
      const t=(j-y)/(72-y);
      const a=field(i/(6+t*7),j*1.4,id);
      if(a<.58)continue;
      const b=.35+.85*Math.pow(abs(cos(i*.043+sin(j)*.13+id)),5);
      const crest=a>.72&&b>.85;
      put(i,j,crest?"=":a>.62?"~":a>.51?"-":".",tone(crest?(forge?"oak":"ice"):ink,b*(a+.24)*(1-.42*t)),a>.76?3:0);
    }
  }
  function paving(cx,y,col="slate") {
    fill(0,y,200,72-y);
    for(let j=y;j<72;j++){
      const d=(j-y+5)/39, z=1/d;
      for(let i=0;i<200;i++){
        const a=(i-cx)/(d*36)+.5;
        const seam=abs(z-R(z))<.015*z*z||abs(a-R(a))<.018/d;
        if(seam) put(i,j,abs(z-R(z))<.015*z*z?"-":a<.5?"/":"\\",tone(col,.55+.44*d));
      }
    }
  }
  function railing(x,y,w,step=14){
    for(let i=x;i<=x+w;i+=step) {
      post(i,y,3,14,"slate");
      ledge(i-1,y,5,2,1,-1,"steel");
    }
    ledge(x,y+3,w,2,1,-1,"wood");
    text(x,y+9,"=".repeat(w),"slate");
    for(let i=x+4;i<x+w;i+=4) fill(i,y+5,1,4,"|","steel");
  }
  // Distant storeys: roofs overlap the windows of the tier above.
  function city(y,x0=-4,end=211) {
    for(let tier=0;tier<3;tier++)for(let i=x0;i<end;i+=19+tier*6){
      const j=y-16+8*tier-R(grain(i,tier,id)*7), r=9+3*tier;
      fill(i-r,j,2*r,14);
      for(let l=i-r+2;l<i+r-1;l+=4) {
        fill(l,j,1,11,"|","shade");
        for(let b=0;b<2;b++) {
          const v=grain(l,j,b);
          if(v<.48)continue;
          text(l+1,j+2+b*4,"II",tone(v>.65?"oak":"plum",v*.88+.22),v>.93?1:0);
        }
      }
      for(let a=0;a<4;a++){
        const span=r-7+a*3;
        text(i-span,j-3+a,(a%2?" ":"-").repeat(span*2),tone("steel",.78-.12*a+tier*.07));
      }
      text(i-r-3,j,"\\_"+"-".repeat(2*r+2)+"_/","bark");
    }
  }
  function bridge(cx,y,r,rise) {
    for(let i=-r;i<=r;i++){
      const x=cx+i,t=i/r, top=y+R(rise*t*t);
      const edge=R(y+rise+10-(rise+5)*sqrt(max(0,1-(t*1.13)**2)));
      for(let j=top;j<=edge;j++){
        const rim=edge-j<2;
        put(x,j,j===top?"=":rim?"#":j%4===1?"-":" ",rim?tone("steel",edge===j?.6:.97):j===top?"oak":"slate");
      }
      put(x,top-5,"=","wood");
      put(x,top-3,"-","bark");
      if(i%6===0) {
        fill(x,top-6,1,6,"|","oak");
        put(x,top-6,"o","light");
      }
    }
    for(const s of [-1,1]){
      const x=cx+s*R(.68*r), j=y+R(rise*.46);
      post(x-1,j-9,2,10,"wood");
      lamp(x,j-10,j-11);
    }
  }
  function bank(x,y,d) {
    for(const [a,b,r,h] of [[0,4,45,14],[29,7,20,12],[45,11,23,7],[6,9,28,16]])
      cliff(x+d*a,y+b,r,h,false,"steel",.87);
  }
  grotto();
  if(id===948){
    city(49,39,178);
    water(49);
    bridge(117,41,65,9);
    for(const [x,r,h] of [[13,44,64],[44,20,40],[192,37,57]])cliff(x,71,r,h,false,"steel",.88);
    for(const [x,y] of [[43,29],[169,20],[31,53]])lamp(x,y,0,"cyan");
    // The broken cage of the lift frames the first view of the city.
    for(const x of [10,64,177]) {
      post(x,-1,6,72,"slate");
      for(const j of [8,56])ledge(x-2,j,10,2,2,-1,"steel");
    }
    for(let j=0;j<6;j++)ledge(-4,60+j*2,82+6*j,2,4,-1,"slate");
    railing(-2,49,68);
    chain(157,0,71);chain(161,0,71);
    for(let j=0;j<50;j+=3) text(159,j,"==","slate");
  }
  if(id===945||id===946){
    city(44);
    water(45);
    if(id===945){
      bridge(54,34,79,13);
      bank(191,59,-1);bank(21,68,1);
      for(const x of [165,183]) {
        line(x,23,x,58,"wood");
        lamp(x,24,21);
      }
      festoon(164,22,206,10,5,12);
      mist(93,62,9);mist(112,57,5);
    } else {
      bridge(146,37,54,8);
      bank(0,58,1);
      for(let i=0;i<200;i++){
        const y=R(54+(i-80)**2*.00064);
        for(let j=y;j<72;j++)put(i,j,(i+j)%17===0?"/":j===y?"=":" ",tone("wood",j===y?1:.71));
        for(const off of [3,8])put(i,y-off,"=","oak");
        if(i%12===0)post(i,y-9,3,10,"wood");
      }
      for(const x of [20,150]) {
        post(x,22,5,48,"bark");
        ledge(x-3,21,11,2,1,-1,"wood");
        lamp(x+7,29,21);
      }
      festoon(22,17,152,17,10,19);
    }
  }
  if([931,932,939,944].includes(id)){
    // Each receding shop has its own bay width and eave projection.
    const [cx,hy,span,step] = {
      931:[83,34,55,1.56],932:[132,40,37,1.72],939:[65,29,22,1.54],944:[138,37,76,1.6],
    }[id];
    city(hy+5);
    paving(cx,hy+5);
    for(const d of [-1,1]) {
      if(id===944&&d===1)continue;
      for(let tier=0;tier<7;tier++){
        const a=.22*step**tier, b=a*step, s=span+(tier%2)*4;
        if(a*s>max(cx,200-cx))break;
        const plaster=tier%2?"bark":"slate";
        for(let j=0;j<(b-a)*s;j++){
          const z=a+j/s, x=cx+d*(s*a+j), base=R(hy+22*z), h=R(z*33);
          const u=j/((b-a)*s), frame=u<.08||u>.94||abs(u-.5)<.03;
          for(let t=0;t<2*h;t++){
            const v=t/h, upper=v>1, panel=v%1;
            const lit=(upper||id===931)&&panel>.26&&panel<.78&&!frame;
            const shut=j%7===1;
            const ch=frame?"|":lit?shut?"|":abs(panel-.5)<.035?"-":" ":panel<.05?"-":upper||j%10?" ":"|";
            const c=frame?"wood":lit?shut?"wood":upper?"oak":"light":plaster;
            put(x,base-t,ch,tone(c,(.51+.4*min(1,z))*(lit?.95:.7)),lit&&ch==="-"?1:0);
          }
          for(const f of [1,2]){
            const eave=base-h*f;
            for(let m=0;m<R(5*z);m++)put(x-d*m,eave+m,j%4?"-":"/",tone("steel",.63-.34*m/(5*z)));
            put(x-d*R(5*z),eave+R(5*z),"=","wood");
          }
        }
        const x=R(cx+d*(s-9)*a), y=R(hy-5*a);
        if(a>.56&&id!==939){
          lamp(x,y+4,y-2);
          if(tier%2===1) {
            k.box(x-d*5-3,y+1,7,10,"wood",":");
            stamp(x-d*5-1,y+3,["/|\\","=+="," | ","/o\\","---"],"oak");
          }
        }
      }
    }
    if(id===931){
      festoon(-4,4,202,12,9,16);festoon(18,15,143,19,7,12);
      barrel(14,55);barrel(172,58);
      table(146,53,30);tea(151,52);vase(163,52,"cyan");
    }
    if(id===932){
      for(let i=0;i<4;i++)barrel(5+i*13,55-i*2);
      ledge(85,58,22,9,4,-3,"bark");lamp(117,29,0);
      mist(67,58,10);
    }
    if(id===939){
      for(let j=0;j<4;j++)ledge(127+j*9,52-j*7,38,9,7,-3,"bark");
      for(const x of [22,105]){post(x,7,5,60,"slate");lamp(x+5,23,8,"cyan");}
      ledge(4,6,143,4,3,1,"slate");
      festoon(0,13,157,6,8,25);
      mist(75,53,9);
    }
    if(id===944){
      railing(147,42,52,11);
      for(const x of [182,158,141]){
        const y=x===182?22:x===158?27:31;
        post(x,y,3,79-y*2,"bark");
        ledge(x-5,y-1,10,2,1,-1,"wood");
        lamp(x-5,y+4,y);
      }
      festoon(50,8,184,21,11,16);
      k.chest(11,50,25);barrel(38,53);
    }
  }
  // The palace's pointed copper roof and tall stained panes are also
  // visible in the garden walls. Weather never passes through this glass.
  function pavilion(x,y,r,h,high=false){
    fill(x-r,y-h,2*r,h);
    for(let i=-r+3;i<r-5;i+=10){
      post(x+i-3,y-h,2,h,"slate");
      for(let a=0;a<7;a++){
        const z=abs(a-3), l=y-h+4+z;
        for(let j=l;j<y-4;j++){
          const border=z===3||j===l||j===y-5;
          put(x+i+a,j,border?z===3?"|":"-":a===3?"|":j===l+1?"*":" ",border?"steel":blend(i%3?"violet":"jade","ice",.7*(1-(j-l)/h)),!border&&j===l+1?6:0);
        }
      }
    }
    ledge(x-r-1,y-4,2*r+2,3,1,-1,"slate");
    const H=high?15:7;
    for(let j=0;j<H;j++){
      const w=R((r+4)*(high?((j+1)/H)**1.6:.56+.44*j/H));
      for(let i=-w;i<=w;i++)
        put(x+i,y-h-H+j,abs(i)===w?"#":abs(i)%6===0?"|":" ",
          abs(i)===w?"mint":tone("jade",.85-.32*i/w-.35*j/H));
    }
    ledge(x-r-4,y-h,2*r+8,2,1,-1,"steel");
    if(high)stamp(x-1,y-h-H-4,[" + ","/|\\"," | ","/^\\"],"oak");
  }
  function fountain(x,y,r){
    for(let j=3;j>=0;j--)oval(x,y+j,r,4,j===0?"ice":"slate","=",true);
    for(let i=-r+4;i<r-3;i++)put(x+i,y+(i%3),"~","cyan",3);
    post(x-2,y-13,5,13,"steel");
    oval(x,y-10,12,2,"ice","=",true);
    for(const d of [-1,1]) for(let i=0;i<=12;i++){
      put(x+i*d,y-17+7*(i/12)**2,"'","cyan",5);
      put(x+d*12,y-10+i*.82,":","steel",5);
    }
    stamp(x-2,y-21,["  *  "," <O> "," \\|/ ","  |  "],"ice");
  }
  function roses(x,y,r,h){
    canopy([[x,y,r,h],[x-r*.48,y-3,r*.51,h*.81],[x+r*.58,y+1,r*.53,h]],["pine","jade","leaf"],x+y);
    for(let a=-r+6;a<r-3;a+=6){
      const j=R(y+(grain(a,y,id)-.72)*h);
      text(x+a,j,"(@)",grain(a,y,1)>.55?"rose":"plum");
      put(x+a+1,j-1,"'","pearl");
    }
  }
  if(id===901||id===923||id===925||id===926){
    const cx={901:81,923:146,925:121,926:63}[id];
    paving(cx,42);
    if(id===925||id===923) city(41);
    else for(let x=cx-112;x<233;x+=56) pavilion(x,42,28,17);
    if(id===925){
      for(let i=0;i<8;i++)roses(27*i,37,22,7);
      fountain(cx,40,19);
    }else {
      pavilion(cx,43,22,id===926?18:27);
      if(id!==926)for(const sign of [-1,1])pavilion(cx+sign*38,44,12,21,true);
    }
    for(let j=0;j<4;j++)ledge(cx-18-j*3,42+j*2,36+j*6,2,2,-1,"steel");
    for(const x of [cx-24,cx+24]){
      post(x-1,31,3,18,"steel");
      lamp(x,30,25,"cyan");
    }
    if(id===901){
      k.box(cx-10,26,21,16,"oak",":");
      for(let i=-9;i<10;i+=3)fill(cx+i,27,1,14,"|","wood");
      oval(cx,33,5,3,"oak","+");post(cx-1,27,2,14,"bark");
      for(const [x,s] of [[14,-1],[151,1]]){
        post(x,9,9,58,"slate");
        for(const j of [8,13,60,65])ledge(x-3,j,15,3,2,-1,"steel");
        lamp(x+4-s*9,30,0);
        railing(s===1?x+10:0,45,17);
        roses(x+s*10,59,24,8);
      }
    } else if(id===923) {
      for(let j=0;j<3;j++){
        const x=24+j*51;
        ledge(x,56+3*j,40,5,8,-5,"slate");
        for(let i=0;i<4;i++)k.sprig(x+4+i*10,55+j*3,i%2?4:-4,-8,"mint");
      }
      for(let j=0;j<4;j++)barrel(2+j*11,42+3*j);
      festoon(12,3,182,11,8,24);
    } else if(id===925){
      for(let i=0;i<3;i++){
        const y=45+10*i;
        roses(46-i*16,y,43,6+i*2); roses(176+i*9,y,36,6+i*2);
      }
      for(let i=0;i<3;i++){
        const r=23+i*17;
        for(let x=-r;x<=r;x++){
          const y=31-R((r*.45)*sqrt(1-(x/r)**2));
          put(cx+x,y,"#","jade");put(cx+x,y+1,"-","mint");
        }
        for(const d of [-1,1])post(cx+d*r,31,2,16+8*i,"jade");
      }
      roses(64,22,26,5);roses(175,23,24,6);
      k.motes(12,"rose","'.,",.68);
    } else {
      fountain(93,58,40); 
      for(const x of [13,165]){roses(x,48,25,7);ledge(x-10,57,29,2,4,-2,"steel");}
      mist(108,53,6);
    }
  }
  if(id===915){
    city(55);
    pavilion(164,54,14,23,true);
    railing(0,44,202);
    for(let j=58;j<72;j+=3)text(0,j,"-".repeat(200),"night");
    for(const x of [17,183]){
      post(x,0,8,64,"steel");ledge(x-3,61,14,4,3,-2,"slate");
      lamp(x===17?35:172,17,0,"cyan");
    }
    table(105,55,50,"wood",9);tea(117,54);vase(139,54,"rose");
    k.sprig(141,49,6,-7,"rose");
    roses(17,65,26,6);
  }
  function gantry(x,y,w,h){
    for(let i=x;i<x+w;i+=17){
      for(const j of [0,1]){
        line(i,y+j,i+8,y+6+j,"slate");line(i+8,y+6+j,i+16,y+j,"steel");
      }
    }
    for(const i of [x+5,x+w-10]){
      post(i,y,5,h,"slate");
      ledge(i-2,y+8,9,2,1,-1,"steel");
    }
    for(let i=x;i<x+w;i+=6)fill(i,y-5,1,5,"|","wood");
    for(const j of [-5,-3,0,6])text(x,y+j,"=".repeat(w),j<=-3?"wood":"steel");
  }
  function turbine(x,y,r,ry){
    for(let j=7;j>=0;j--){
      const a=j===0||j===7;
      oval(x,y+j,r,ry,a?"steel":"slate",a?"=":":",true);
    }
    for(const a of [1,.91,.68,.58])oval(x,y,R(r*a),R(ry*a),a===.91?"oak":"steel","=");
    for(let j=0;j<24;j++){
      const u=cos(j*PI/12),v=sin(j*PI/12);
      for(let i=0;i<3;i++)line(x+.64*u*r+i,y+.64*v*ry,x+u*r+i,y+v*ry,i?"slate":"ice","#");
      if(v>0)line(x+u*r,y+v*ry,x+u*r,y+v*ry+7,"steel");
    }
  }
  if(id===928||id===929||id===949){
    water(43,"red");
    for(let j=0;j<5;j++) {
      const x=11+j*42;
      post(x,13+j%3*5,7,37-j%3*5,"bark");
      ledge(x-1,14+j%3*5,9,2,1,-1,"wood");
      mist(x+2,13+j%3*5,9,"bark");
    }
    gantry(-2,38,205,12);
    if(id===928) {
      for(let j=0;j<4;j++){
        const x=72+26*j,y=23+R(sin(j*2)*5);
        for(let t=0;t<6;t++){
          for(let m=y;m<49;m++)put(x+t,m,t%3?":":"|",t===1?"light":"wood",5);
        }
        cliff(x,24,17,7,false,"wood");mist(x,48,6,"oak");
      }
      bank(0,58,1);bank(198,67,-1);
      gantry(-7,54,98,20);
      for(const x of [14,43,180])chain(x,0,71);
    } else {
      const sun=id===929,x=sun?111:76;
      turbine(x,45,sun?42:62,sun?8:15);
      post(x-6,27,13,19,"wood");
      for(let j=30;j<=44;j+=3)ledge(x-9,j,19,2,1,-1,"steel");
      if(sun) {
        for(let j=-9;j<=9;j++)for(let i=-15;i<=15;i++){
          const r=(i/15)**2+(j/9)**2;
          if(r<=1)put(x+i,19+j,r>.85?"*":r>.45?"#":"@",blend("light","red",r*r),r>.77?1:0);
        }
        oval(x,19,28,14,"wood","+");
        oval(x,19,32,6,"oak","-");
        for(const j of [-1,1]) {
          post(x+j*34-2,12,5,29,"steel");
          ledge(x+j*34-5,11,11,3,1,-1,"wood");
          chain(x+j*34,0,11);
        }
        gantry(9,60,197,13);
      }else{
        turbine(x,24,42,9);
        post(x-6,0,13,25,"steel");
        for(let i=3;i<25;i+=4)ledge(x-9,i,19,2,2,-1,"wood");
        for(let j=0;j<6;j++){
          const a=x+R(cos(j*PI/3)*51);
          post(a,21,4,18,"slate");
          text(a,36,"====","cyan",6);
        }
        for(let j=0;j<4;j++){
          const u=157+8*j;
          post(u,2,5,58,"slate");
          for(const y of [8,40,51])ledge(u-1,y,7,2,1,-1,"steel");
        }
        gantry(131,52,76,22);
        railing(1,61,196);
        for(let j=0;j<3;j++){
          const u=134+j*21;
          k.box(u,58,20,11,"steel",":");
          for(let m=0;m<4;m++)text(u+3,60+m,"---  ::   ==",m===j?"cyan":"jade",6);
          text(u+3,66,"(o)  o  #  o","oak");
        }
      }
    }
    k.motes(25,"oak",".'*", -1.6);
  }
  if(id===930||id===947){
    water(38,"red");
    for(const x of [24,52,160,184]){
      cliff(x,45,32,19,false,"bark");
      cliff(x,0,23,32,true,"plum");
    }
    for(const x of [53,109,137])mist(x,46+x%11,11,"rose");
    bank(0,60,1);bank(192,65,-1);
    if(id===947){
      ledge(0,53,124,10,12,-4,"bark");
      for(let j=0;j<4;j++)post(7+28*j,26,4,28,"bark");
      for(let j=0;j<9;j++)text(8,29+2*j,"=".repeat(85),"shade");
      roof(51,17,18,56,10,"wood");
      for(const x of [21,80])lamp(x,35,29);
      k.chest(36,42,26);barrel(98,42);barrel(110,46);
      ledge(3,63,83,4,7,-3,"wood");
      k.cushions(15,60,54,2,"plum");
      // From the sleeping alcove the pool is visible beyond the veranda.
      for(const x of [2,120,190]){
        post(x,0,9,72,"wood");
        ledge(x-1,57,11,3,1,-1,"bark");
      }
      ledge(0,2,200,6,2,3,"bark");
      railing(128,49,62,15);
      ledge(87,64,113,9,3,-3,"bark");
      lamp(137,22,8);k.vase(175,60,"jade");k.sprig(178,55,-6,-8);
    }else{
      for(const x of [14,82,173])chain(x,0,x===82?26:61);
      for(const x of [31,53,146,156]){
        const y=x%7+28;
        post(x,y,5,45-y,"bark");
        ledge(x-1,y,7,2,1,-1,"wood");
        for(let i=0;i<10;i++)put(x+2,48+i,"=","rose",4);
      }
      festoon(33,28,148,29,9,21);
      lamp(82,29,26);
      for(let j=0;j<6;j++)ledge(91+j*8,47+j*4,20+j*3,3,6,-2,"bark");
      k.motes(12,"rose","'.",-.6);
    }
  }
}
