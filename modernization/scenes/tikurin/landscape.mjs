// 6 x 10 cells. Silhouettes are cut into the distant ridges before
// the near joints, sprays and edge light are put back on the stems.
export function landscape(k){
  const {put:p,text:s,line:l,tone:t,blend:m,grain:g,field:f,fill,stamp:d}=k;
  const {abs,round:r,sin,sqrt,PI}=Math;
  function moon(x,y,h,warm=false){
    for(let j=-h;j<=h;j++){
      const w=r(1.66*sqrt((h+.18)**2-j*j));
      for(let i=-w;i<=w;i++){
        const q=f(i/4,j/2,33),rim=abs(i)===w;
        const ch=abs(j)===h?"-":rim?abs(j)<h*.4?i<0?"(":")":i*j<0?"/":"\\":q>.68?"%":"#";
        p(x+i,y+j,ch,m(warm?"oak":"steel",warm?"light":"ice",.99-q*.57-abs(j/h)*.14));
      }
    }
  }
  function crescent(x,y,h){
    for(let j=-h;j<=h;j++){
      const w=r(1.66*sqrt((h+.22)**2-j*j));
      const cut=r(1.66*(.52*h-sqrt(Math.max(0,(h+.36)**2-(j+.29*h)**2))));
      fill(x-w,y+j,2*w+1,1);
      for(let i=-w;i<Math.min(w+1,cut);i++)
        p(x+i,y+j,abs(j)===h?"-":i===-w?"(":"#",m("steel","light",.92-.38*f(i/5,j/2,9)));
    }
  }
  function ridge(base,seed,c="night",rise=8){
    for(let x=0;x<200;x++){
      const a=r(base-(f(x/32,3,seed)*.76+f(x/8,2,seed)*.24)*rise);
      for(let y=a;y<base+2;y++)p(x,y,y===a?"_":x%3?y<a+3?":":" ":".",t(c,y===a?1.4:.8));
    }
  }
  function bamboo(x,y,h,w,lean,c,seed=1){
    const pitch=w*2+5, shift=r(g(x,seed)*pitch),side=x<100?1:-1;
    for(let j=0;j<h;j++){
      const a=x+r(j/h*lean),v=(j+shift)%pitch;
      for(let i=0;i<w;i++){
        const col=i===(side>0?w-1:0)?1.2:i===0||i===w-1?.68:i===1?.78:.38;
        const ch=v===0?"=":i===0||i===w-1?abs(lean)>.32*h?lean>0?"/":"\\":"|":v===1?"'":i%2?":":".";
        p(a+i,y-j,ch,t(c,col*(v===0?1.35:1)*(.68+.32*sin(j/h*PI))));
      }
      if(!v&&j>h*.27&&g(a,j,seed)>.36){
        const sign=g(j,a,seed)>.43?side:-side, length=5+w*2;
        const b=a+sign*length,z=y-j-r(length*.49);
        l(a,y-j,b,z,t(c,.86));
        for(let q=0;q<(w<2?2:4);q++){
          const i=b-sign*q*2,bend=z+q, spread=2+r(g(j,q,seed)*5);
          l(i,bend,i+sign*(4+q),bend+(q%2?spread:-2),t(c,.84+q*.07));
          if(w>=3)l(i+sign,bend,i+sign*4,bend+(q%2?spread:-1),t(c,.62));
        }
      }
    }
  }
  function screen(seed,ground,opening,width){
    for(let i=0;i<39;i++){
      const x=r(g(i,seed,7)*200);
      if(abs(x-opening)<width)continue;
      bamboo(x,ground+r(g(i,9)*4),65,i%4?1:2,r(g(seed,i)*19)-9,t(i%2?"pine":"slate",.54),seed);
    }
  }
  function frame(seed,tilt=0){
    for(const [a,b,w,z] of [[4,70,5,2],[17,58,3,-7],[31,53,2,3],[162,51,2,9],[177,60,4,0],[191,71,6,-4]]){
      const sign=a<100?1:-1;
      bamboo(a+r(6*g(seed,a)),b,79,w,z+sign*tilt,t(w>3?"jade":"pine",.94+g(seed,b)*.33),a);
    }
  }
  function pool(x,y,w,h,center){
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const v=f(i/9,j*2,7);
      const q=abs(i-center-j*.1)/w;
      const gleam=q<.1*v&&v>.39;
      const c=gleam?v>.69?"ice":"steel":v>.69?"jade":"slate";
      p(x+i,y+j,gleam?"=":v>.7?"~":v>.54?"-":" ",t(c,gleam?.89:.74),(gleam||v>.74)&&i%4===0?3:0);
    }
  }
  function stone(x,y,w,h,c="slate"){
    for(let j=0;j<h;j++){
      const a=r(w*(.57+.41*sin((j+1)/(h+1)*2.4)));
      for(let i=-a;i<=a;i++)p(x+i,y+j,j===0?"_":i===-a?"/":i===a?"\\":j===1?"-":
        i<0&&i>-a*.72?":":j===h-1?"_":".",t(c,(j===0?1.52:1-j/h*.5)*(1-i/a*.21)));
    }
  }
  function rabbit(x,y,c="ice"){
    d(x,y-6,[" /| /|  "," || ||  ","( o. o) ","(     )o","(  Y  ) ","(,,)(,,)"],[c,c,c,"steel",c,c]);
  }
  function beacon(x,y,h=9){
    for(let j=0;j<h;j++)s(x-2,y-j,"|::|","slate");
    const b=y-h;
    d(x-7,b-9,["       o       ","     .-^-.     ","  .-':::::'-.  "," /___________\\ ","   |+-----+|   ","   ||     ||   ","   |+-----+|   ","  _|_______|_  ","  '========='  "],["ice","steel","slate","steel","oak","wood","oak","steel","slate"]);
    s(x-2,b-4,"*###*","light",1);s(x-5,y,"[________]","steel");
  }
  function screenDoor(x,y,w,h,lit=false,c="oak"){
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const a=i%7===0||i===w-1,b=j%4===0||j===h-1;
      const v=.55+.49*sin(i/w*PI)*sin(j/h*PI);
      p(x+i,y+j,a&&b?"+":a?"|":b?"-":lit?j<h*.76?"#":":":i%3?"'":":",
        a||b?t(c,lit?.52:.81):t(lit?"oak":"steel",v*(lit?1.14:.47)));
    }
  }
  function vista(x,y,w,h,shape="wide",seed=7,luna=.54){
    // Render the view on the same grid, then restrict it to the aperture.
    const b=y+h-1;
    fill(x,y,w,h);
    for(let i=0;i<w;i++){
      const z=r(2+f(i/9,11,seed)*h*.38);
      for(let j=0;j<z;j++)p(x+i,b-j,j===z-1?"_":j===z-2?":":".","slate");
    }
    for(let i=0;i<w;i+=5)p(x+i,y+1+r(g(i,seed)*h*.42),".","ice",2);
    if(h>=15&&seed>=0&&w>=42){
      const mx=x+r(w*luna),my=y+r(h*.34),radius=Math.min(5,r(h*.16));
      if(seed===2)moon(mx,my,radius);
      else crescent(mx,my,radius);
    }
    for(const i of w<50?[2,w-4]:[4,10,w-6,w-14]){
      const a=x+i;
      l(a,y,a,b,"jade");
      for(let j=5;j<h;j+=7){
        p(a,y+j,"=","mint");
        const dir=i<w/2?1:-1;
        l(a,y+j,a+dir*4,y+j-3,"jade");
        l(a+dir*2,y+j-1,a+dir*5,y+j+1,"jade");
      }
    }
    for(let j=0;j<h;j++){
      const v=2*(j+.5)/h-1;
      const inset=shape==="round"?r(w*(1-sqrt(1-v*v))*.5):0;
      k.windowSpan(x+inset,y+j,w-2*inset);
      if(inset){
        fill(x,y+j,inset,1);fill(x+w-inset,y+j,inset,1);
      }
      if(shape==="round"){
        const prev=j===0?r(w/2):r(w*(1-sqrt(1-(v-2/h)**2))*.5);
        const next=j===h-1?r(w/2):r(w*(1-sqrt(1-(v+2/h)**2))*.5);
        const run=Math.max(1,prev-inset,next-inset);
        for(let a=0;a<run;a++)for(const side of [-1,1]){
          const i=side===-1?inset+a:w-1-inset-a;
          p(x+i,y+j,run>1?"_":abs(v)<.25?side===-1?"(":")":side*v>0?"/":"\\","oak");
        }
      }
    }
    s(x-2,b+1,"=".repeat(w+4),"wood");
    if(shape!=="round"){
      for(const u of [x-1,x+w-1])fill(u,y,2,h,"|","wood");
      s(x,y,"=".repeat(w),"oak");
      for(let i=0;i<w;i+=15)if(seed<0||abs(i-w*luna)>10)l(x+i,y,x+i,b,"bark");
      if(shape==="rail")s(x,b-4,"=".repeat(w),"oak");
    }
  }
  return {moon,crescent,ridge,screen,bamboo,frame,stone,pool,rabbit,beacon,screenDoor,vista};
}
