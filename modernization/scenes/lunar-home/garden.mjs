// Junko's residence. The same pond, roof ridges and bridge are seen
// from the water, between the hall's doors, and from above on the terrace.
import {studio} from "../studio.mjs";
import {outside} from "../outside.mjs";
const {round:R,sin,cos,abs,sqrt,max,min,PI}=Math;
export function courtArt(k){
  const v=studio(k,91,"wood","slate");
  const {centre,strip,beam,post,balcony}=v;
  const {put:P,text:S,fill:F,stamp:D,line:L,stroke:U,blend:M,tone:T,grain:N,field,stars}=k;
  const {hills,ripples,pagoda,spray}=outside(k);
  function earth(x,y,h,phase=.1){
    // Ice cap, cloud fronts and the terminator. No glow behind the glyphs.
    for(let j=-h;j<=h;j++){
      const w=R(1.66*sqrt((h+.27)**2-j*j));
      for(let i=-w;i<=w;i++){
        const z=i/(1.66*h),d=j/h,q=sqrt(max(0,1-z*z-d*d));
        const lit=max(.1,q*.78-z*.6-d*.28+phase);
        const land=field(z*4+q,d*3.2,37)>.55&&abs(d)<.82;
        const cloud=abs(d)>.79||field(z*2.76-q,(d+.13*sin(z*3))*11,11)>.71;
        const rim=abs(i)===w;
        const ch=abs(j)===h?"-":rim?i<0?"(":")":cloud?"=":land?"#":lit>.32?"+":".";
        const c=cloud?"ice":land?"jade":"steel";
        P(x+i,y+j,ch,T(rim?"cyan":c,min(1.1,.29+.83*lit)));
      }
    }
  }
  function roof(cx,y,a,w,h,c="steel",shadow=1){
    // Hip lines and curling eaves are drawn in the same local coordinates.
    for(let i=-w;i<=w;i++){
      const r=abs(i)/w,d=R(max(0,(abs(i)-a)/(w-a))**.7*h);
      const end=h-R(3*r**8);
      const t=min(d,end);
      for(let j=t;j<=end;j++){
        const u=j/h,z=R(i/(1+.23*u)),seam=z%4===0;
        const hip=j===t&&abs(i)>a;
        const ch=hip?abs(i)>w*.67?"_":i<0?"/":"\\":j===end?"o":seam?"|":(z+j)%3===0?":":"'";
        const col=hip?M("ice",c,.36):j===end?M("steel",c,.43):M(c,"night",u*.86);
        P(cx+i,y+j,ch,T(col,shadow*(hip?1.04:seam?1.2:.68)*(i<0?1:.86)));
      }
      P(cx+i,y+end+1,"=",T(i%7?"wood":"oak",shadow));
      if(abs(i)<w*.88)P(cx+i,y+end+2,i%5?"'":"V",T(i%5?"wood":"oak",shadow*.82));
    }
    centre(cx,y-2,"_".repeat(a*2+3),T("steel",shadow));
    centre(cx,y-1,"o"+"=".repeat(2*a+1)+"o",T("wood",shadow));
    for(const d of [-1,1]){
      const l=cx+d*w;
      S(l-1,y+h-4,d===1?"_-'":"'-_",T("oak",shadow));
      P(l+d,y+h-5,"o",T("light",shadow));
    }
  }
  function pane(x,y,w,h,light=true){
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const edge=i===0||i===w-1||j===0||j===h-1,bar=i%5===0||j%4===0;
      const q=sin(i/w*PI)*.37+sin(j/h*PI)*.56;
      const ch=edge||bar?i%5===0||i===w-1?"|":"-":light?q>.61?"#":"*":i%2?":":".";
      const c=edge?"wood":bar?"bark":light?M("wood","light",q):M("slate","steel",q*.66);
      P(x+i,y+j,ch,T(c,light?.93:.72),light&&!bar&&!edge&&N(i,j,7)>.82?1:0);
    }
  }
  function pavilion(cx,y,s=1){
    const x=a=>cx+R(a*s),b=j=>y+R(j*s);
    const a=R(25*s);
    F(x(-24),b(12),2*a,R(18*s));
    for(const i of [-19,-9,1,11])pane(x(i),b(15),R(10*s),R(12*s),i!==-19);
    for(const i of [-24,-21,-1,20,23]){
      const u=x(i);
      for(let j=b(12);j<=b(29);j++){
        P(u,j,"|","oak");P(u+1,j,"|","bark");
      }
      S(u-1,b(27),"[==]","wood");
    }
    strip(x(-25),b(13),2*a+2,"wood","=");
    strip(x(-25),b(14),2*a+2,"oak","-");
    beam(x(-29),b(28),R(58*s),"wood");
    roof(cx,b(3),R(9*s),R(35*s),R(8*s),"steel");
    centre(cx,y,"_<>_","oak");
    D(cx-10,y+6,["       _.---._       ","    .-'   o   '-.    "," .-'    .---.    '-. ","/____.-'_____'-.____\\"],["ice","steel","oak","steel"]);
    for(const u of [x(-28),x(28)]){
      L(u,b(12),u,b(16),"wood");D(u-2,b(16),[" ___ ","|   |","|   |","'---'"],"wood");
      S(u-1,b(17),"###","light",1);S(u-1,b(18),"***","oak",1);
      L(u,b(20),u,b(22),"oak");
    }
  }
  function walkway(x,y,w,h){
    for(let i=-w;i<=w;i++){
      const q=i/w,r=R(h*sqrt(max(0,1-q*q))),b=y-r,band=R(h*.45+2*q*q);
      for(let j=0;j<band;j++){
        const ch=j===0?"_":j===1?"=":j===band-1?"-":i%5===0?"|":":";
        P(x+i,b+j,ch,T("steel",j===0?1.4:j===1?1:j===band-1?.99:.59));
      }
      P(x+i,b-6,"_",T("oak",1.11));
      P(x+i,b-5,"-","bark");
      if(i%7===0){
        L(x+i,b-7,x+i,b-1,"wood");P(x+i,b-7,"o","oak");
      }
    }
  }
  function bank(x,y,w){
    for(let i=0;i<w;i++){
      const a=field((x+i)/7,4,34);
      for(let j=0;j<4;j++)P(x+i,y-j,j===0?"_":j===1?i%6?"=":"|":a>.38?":":" ",T(j>1?"pine":"steel",.52+.39*a));
    }
  }
  function lotus(x,y,pale=true){
    D(x-6,y-5,["   .  ^  .   ","    \\/ \\/    ","  \\  \\ /  /  ","   '._V_.'   "],pale?["pearl","rose","rose","plum"]:["wood","oak","oak","wood"]);
    P(x,y-1,"|","jade");centre(x,y,"(____.-.____)","jade");centre(x+4,y+2,"-~~--","slate",3);
  }
  function rock(x,y,r,h){
    for(let j=0;j<h;j++){
      const a=R(r*(.56+.46*sin(.31+j/h*2.2))),off=R(j*.29);
      for(let i=-a;i<=a;i++){
        const ch=j===0?"_":abs(i)===a?i<0?"/":"\\":j===h-1?"-":i<-a*.4?":":i<0?".":" ";
        P(x+i+off,y+j-h,ch,T("steel",(j===0?1:.62)*(.93-.32*i/r)));
      }
    }
  }
  function landscape(x,y,w,h){
    const a=y+R(h*.73);
    stars(x+2,y+1,w-4,h*.45,R(w*.43));
    hills(x,a,w,h*.52,"slate",3);
    hills(x,a,w,h*.32,"pine",31);
    if(w>66)pagoda(x+R(w*.26),a-1,11,2,"steel");
    bank(x,a,w);ripples(x,x+w,a,h-(a-y)-1,()=>true,"slate",x+R(w*.72));
    if(w>75)walkway(x+R(w*.65),a+2,R(w*.18),5);
  }
  function pond(){
    stars(8,1,186,30,93);earth(145,12,8);
    for(let i=0;i<4;i++)strip(93+i*7,13+i*2,27-i*3,T("slate",.68));
    hills(0,39,200,19,"night",5);hills(0,44,200,15,"pine",11);
    // Distant gallery and a moon gate recessed into its garden wall.
    for(let i=33;i<195;i++){
      for(let j=0;j<10;j++)P(i,35+j,j===0?"_":j===1?"=":i%14===0?"|":".",T(j<2?"steel":"slate",j<2?.88:.7));
    }
    for(const i of [49,110,144,172])pane(i,38,9,6,false);
    for(let j=-6;j<=6;j++){
      const a=R(10*sqrt(1-(j/6.4)**2));
      centre(159,41+j,j===-6?"______":"("+" ".repeat(2*a-1)+")","steel");
    }
    bank(0,47,200);pavilion(74,16);
    strip(48,47,57,"steel","_");strip(44,48,64,"slate","=");
    for(const a of [24,100,176])rock(a,49,8,5);
    ripples(0,200,48,23,()=>true,"slate",145);
    walkway(135,50,32,12);
    for(const [x,y] of [[30,60],[44,67],[123,63],[177,56]])lotus(x,y,x!==177);
    spray(4,53,1,.98,"jade","leaf",18);spray(196,57,-1,.85,"pine","jade",8);
    for(const a of [[2,67,18,9],[17,69,10,7],[174,71,12,7],[193,68,16,12]])rock(...a);
    for(let i=0;i<8;i++){
      const x=158+i*5;
      L(x,70,x-4-i%3,67-R(7*N(x,1)),"jade");L(x,71,x+2+i%5,67-R(5*N(x,2)),"pine");
    }
  }
  function rooftop(){
    stars(3,1,193,32,124);earth(66,15,11);
    for(let i=0;i<4;i++)strip(82+i*9,22-i*2,26-i*3,T("steel",.49));
    hills(0,45,200,16,"night",26);
    for(const [a,h] of [[9,3],[88,2],[157,3],[187,3]])pagoda(a,44,15,h,"slate");
    hills(0,50,200,15,"pine",15);
    roof(37,40,16,49,8,"slate",.96);
    roof(103,45,13,43,7,"steel",.77);
    // Closest drop roof points towards the eye, hiding some of the town.
    v.ground(55,24,"tiles","slate");balcony(0,49,201,8,"wood");
    for(const a of [11,79,151,187]){post(a,46,14,"wood",5);centre(a+2,46,"[===]","oak");P(a+2,45,"o","oak");}
    beam(0,57,200,"slate");
    // Brass refractor. Three legs meet the pivot on the collar.
    const ax=124,ay=39;
    for(const [x,y] of [[102,68],[124,62],[145,68]]){
      L(ax,ay,x,y,"oak");L(ax+1,ay,x+1,y,"wood");S(x-1,y,"[__]","steel");
    }

    for(let i=-28;i<17;i++){
      const x=ax+i,y=ay-4+R(.37*i),r=i<-22?4:i<7?3:i<14?2:1;
      for(let j=-r;j<=r;j++){
        const ring=i===-28||i===-24||i===6||i===14;
        P(x,y+j,ring?"|":abs(j)===r?"_":j<0?":":j===1?".":" ",T(ring?"oak":"steel",ring?1.12:abs(j)===r?1.18:.82-j*.13));
      }
    }
    for(let i=-4;i<=4;i++)P(ax-29,ay-14+i,i%2?"(":"|","ice");
    D(ax-4,ay,[" .-----. "," | <o> | "," '-----' "],["oak","light","wood"]);
    U([[ax-14,ay-14],[ax-3,ay-10],[ax-3,ay-8]],"steel");
    U([[ax-14,ay-13],[ax-4,ay-9],[ax-8,ay-10],[ax-8,ay-9]],"wood");
    S(ax-16,ay-14,"[]","oak");
    roof(198,6,31,55,11,"steel",.83);
    post(181,20,49,"wood",7);beam(159,19,41,"wood");
    v.lantern(166,25,"oak","long",21);
  }
  return {earth,roof,pane,pavilion,walkway,landscape,pond,rooftop,lotus,rock};
}
export function gardens(n,k){
  const c=courtArt(k);
  if(n===1068)c.pond();else c.rooftop();
}
