import { mountainMoon } from "../sanroku/mountain-view.mjs";
import { strokes } from "../village/strokes.mjs";

// The mountain side recedes in planes of broken ink. A ridge lights
// only one slope, then disappears into the next bank of cloud.
export function highlands(id,k) {
  const {put:P, text:L, line, tone:T, blend, field, grain, stamp, round:R,
    fill, mist, windowSpan, post, ledge, stars, box, barrel, tea, table}=strokes(k);
  const {abs,sin,min,max,floor,sqrt}=Math;
  const skyRealm=id>=830&&id<=833;
  const beam=skyRealm?"wood":"bark";
  function sky(x,y=10,r=5,crescent=false) {
    stars(0,0,200,34,42);
    mountainMoon(k,x,y,r,crescent);
    for(let j=0;j<3;j++) {
      const a=R(grain(j,0,id)*200), b=R(grain(j,3,id)*21);
      L(a,b," ___.---'   '--..___",T("slate",.78));
      L(a+8,b+1,"----.    ____",T("steel",.52));
    }
  }
  function mountains(y,scale,salt) {
    for(let layer=0;layer<3;layer++) {
      let last;
      for(let x=0;x<200;x++) {
        const crest=t=>field(t/35,layer,salt)+.39*field(t/12,layer,salt+1)+.11*field(t/4,layer,salt+2);
        const top=R(y+7*layer+scale*(.68-crest(x)));
        const light=crest(x+2)-crest(x-2);
        const base=layer===0?"steel":layer===1?"slate":"jade";
        for(let q=top;q<=y+28;q++) {
          const d=q-top;
          const a=light+field((x-d*.84)/9,q/15,salt+3)*.28;
          const col=T(base,(d?1.01:1.42)*max(.35,1-d/22)*(.98+a));
          const mark=d<10&&a>.11&&(x+d)%6===0;
          P(x,q,!d?(light>.12?"/":light<-.12?"\\":"-"):mark?"/":d===1&&a>.21?"-":" ",col);
        }
        if(abs(top-last)>1) line(x,last,x,top,T(base,.8),last<top?"\\":"/");
        last=top;
      }
    }
  }
  function clouds(y,n) {
    for(let j=0;j<n;j+=2) {
      const x=R(grain(j,1,id)*230)-30,b=y+R(grain(3,j,id)*14);
      const w=12+R(grain(j,8,id)*36);
      for(let i=0;i<w;i++) {
        const h=R((1+field((x+i)/6,b,id)*6)*sin(i/w*3.14));
        for(let r=0;r<=h;r++) P(x+i,b-r,r===h?"~":r===1&&h>3?"-":" ",T("steel",.52+.81*r/(h+1)),r===h&&i%12===2?2:0);
      }
      L(x-2,b+1,"-".repeat(w+3),T("slate",.95));
    }
  }
  function cedar(x,y,h) {
    const u=h/40;
    if(h>29) post(x-1,y-h+5,R(u*3),h-4,"bark");
    else line(x,y,x,y-h,"shade");
    for(let j=7;j>0;j-=h<35?2:1) {
      const r=u*(j*2+4), b=y-h+j*h*.105;
      for(let i=-R(r);i<=r;i++) {
        const top=R(b+abs(i)*.46+field((x+i)/3,j,id)*2);
        const m=R((1-abs(i)/r)*u*8);
        for(let a=0;a<=m;a++) {
          const f=field((i+x)/3,(top+a)/3,id);
          const ink=blend("pine",i>0?"jade":"mint",max(0,(f-.2)*(1-a/(m+1)))*.85);
          const edge=a===0||a===1&&f>.65;
          P(x+i,top+a,edge?(i>0?"\\":"/"):a===m&&i<0&&m>3?"_":" ",T(ink,a?.99:1.43));
        }
      }
    }
  }
  function stone(x,y,w,h,col="slate") {
    for(let i=-w;i<=w;i++) {
      const u=i/w, b=R((.76+field((x+i)/12,y,id)*.24)*sqrt(1-u*u)*h);
      for(let j=0;j<=b;j++) {
        const a=.32+.34*j/h-.23*u;
        const lit=b-j<3&&u<-.28;
        P(x+i,y-j,b===j?"_":lit?"/":!j?"-":" ",T(col,b===j?1.48:a*1.25));
      }
    }
  }
  function coast(y,right=false,green=true) {
    for(let i=0;i<200;i++) {
      const x=right?199-i:i;
      const b=R(y+sin(i/20)*4-field(i/14,y,id)*5+i*.13);
      for(let j=b;j<72;j++) {
        const f=field(i/12,j/5,id);
        P(x,j,j===b?"_":j===b+1&&f>.54?"-":j%5===0&&f>.62?"_":" ",T(green?"jade":"slate",j===b?1.13:.29+f*.66));
      }
      if(i%11===0 && green) L(x,b-1,"\\|/",T("leaf",.75));
    }
  }
  function path(vx,vy,x,w,stonework=true) {
    const len=72-vy;
    let prev=0,edges;
    for(let y=vy;y<72;y++) {
      const t=(y-vy)/len, a=vx+t*(x-vx), r=w*(.22+.78*t), step=floor(11*t/(.63+t));
      const edge=step!==prev;
      for(let i=R(-r);i<=r;i++) {
        const end=abs(i)>r-1, joint=abs(i/r-(step%2?.38:-.26))<.017;
        const ch=end?"|":edge?"=":stonework&&joint?"/":" ";
        P(a+i,y,ch,T(stonework?"steel":"wood",end?1.1:edge?.85:joint?.64:.25+abs(i/r)*.1));
      }
      const cur=[a-r,a+r];
      if(edges)for(const i of [0,1])line(edges[i],y-1,cur[i],y,T(stonework?"steel":"wood",i?.81:1.26));
      edges=cur;
      prev=step;
    }
  }
  function pool(y,moonX) {
    fill(0,y,200,72-y);
    for(let j=y;j<72;j++) {
      for(let i=0;i<200;i++) {
        const a=field(i/9,j,id);
        const f=abs(i-moonX)<a*(20+(j-y)/2) && a>.56;
        if(a>.66||f) P(i,j,f?"=":"-",T(f?"ice":"cyan",f?a:a*.69),f&&i%5===0?4:i%14===0?3:0);
      }
    }
  }
  function lamp(x,y,h) {
    post(x-1,y-h,3,h,"slate");
    ledge(x-4,y-h-1,9,2,1,-1,"steel");
    box(x-3,y-h-6,7,5,"oak");
    for(let j=0;j<3;j++) L(x-2,y-h-5+j,"*#|#*","light",1);
    stamp(x-6,y-h-9,["     (o)     ","  .-=====-.  ","/===========\\"],["oak","steel","jade"]);
    ledge(x-3,y-1,7,2,1,-1,"slate");
  }
  function rope(x,y,w,h) {
    for(let i=0;i<=w;i++) {
      const b=y+R(4*h*i/w*(1-i/w));
      P(x+i,b,"=", "oak");
      P(x+i,b+1,i%3?"/":"#","wood");
      if(i%(R(w/5))===R(w/10)) stamp(x+i-1,b+2,["|/"," /","/|"," ' "],"pearl");
    }
  }
  function torii(x,y,h,r) {
    for(const i of [-r,r]) {
      post(x+i-2,y-h,5,h,"wood");
      ledge(x+i-3,y-3,7,4,2,-1,"slate");
    }
    ledge(x-r-7,y-h+7,r*2+15,2,2,-1,"wood");
    ledge(x-r-10,y-h,r*2+21,3,2,-1,"wood");
    for(let i=-r-12;i<=r+12;i++) {
      const b=y-h-R((i/(r+12))**8*3);
      P(x+i,b-1,"_","steel");
      P(x+i,b,"#","slate");
    }
    box(x-3,y-h+2,7,7,"oak",":");
    L(x-1,y-h+4,"<_>","mint");
    rope(x-r+2,y-h+10,2*r-4,3);
  }
  function roof(x,y,top,r,h,c,green=false) {
    L(x-top-2,y-1,"{"+"=".repeat(top*2+3)+"}","steel");
    for(let j=0;j<=h;j++){
      const t=j/h, w=R(top+(r-top)*t**1.6);
      const prev=R(top+(r-top)*max(0,t-1/h)**1.6);
      for(let a=-w;a<=w;a++){
        const hip=abs(a)>=prev;
        const tile=R(a*top/w)%4===0;
        const g=hip||tile?(abs(a)<top*.65?"|":a<0?"/":"\\"):" ";
        P(x+a,y+j,g,hip?"ice":T(green?"jade":"steel",1.12-.57*t-.18*a/w));
      }
    }
    for(let a=-r;a<=r;a++) {
      const b=y+h-R(2*(a/r)**10);
      P(x+a,b,"=",c);
      P(x+a,b+1,a%7===0?"v":"-","slate");
    }
  }
  function blossom(x,y,d) {
    for(const a of [0,2])k.stroke([[x+a,y],[x+a+d*3,y-16],[x+a+d*17,y-30],[x+a+d*23,y-39]],a?"bark":"wood");
    for(const [a,b,r,h] of [[8,28,15,6],[36,32,14,7],[20,35,19,6],[43,40,13,5]]){
      k.stroke([[x+3*d,y-15],[x+d*.65*a,y-b+6],[x+d*a,y-b]],"bark");
      for(let i=-r;i<=r;i++){
        const cx=x+d*a+i,u=i/r;
        const f=field(cx/3,b,id), w=R(h*sqrt(1-u*u)*(.7+.56*f));
        for(let j=-w;j<=w;j++) {
          const edge=j===-w, lit=edge||j+w<=2&&f>.52;
          const petal=j===w-2&&f>.44||j===R(f*3)-2&&f>.63;
          const ch=lit?(f>.6?"*":"-"):petal?"*":j===w&&f>.39?"'":" ";
          const c=blend("plum","rose",.36+.37*f-.24*u);
          P(cx,y-b+j,ch,T(c,edge?1.21:j>0?.6:.91));
        }
      }
    }
  }
  function house(x,y,w,h,style="temple") {
    const r=R(w/2), upper=style==="palace", shop=style==="shop";
    const b=y-h, cl=upper?"steel":beam;
    fill(x-r,b,w,h);
    for(let i=-r;i<r;i++) {
      for(let j=2;j<h-1;j++) {
        const u=abs(i)/r;
        if(u>.26 && u<.86 && j>h*.26 && j<h*.77) {
          const bar=i%4===0 || j%5===0;
          P(x+i,b+j,bar?(i%4?"-":"|"):j%5>2?":":".",T(bar?"wood":"light",.86+.23*sin((i+j)*.22)));
        } else if(u<=.26) P(x+i,b+j,i%4?" ":"|","bark");
      }
    }
    for(const f of [-1,-.87,-.26,.26,.87,1]) post(x+R(f*r)-1,b,w<41?2:3,h,cl);
    ledge(x-r-3,y-1,w+7,3,2,-2,cl);
    for(let j=0;j<3;j++) L(x-R(r*.44)-j*2,y+2+j,"=".repeat(R(r*.88)+j*4),"slate");
    roof(x,b-R(r*.27),R(r*.53),r+7,R(r*.27),upper?"oak":"wood",!skyRealm);
    if(upper) {
      const top=b-R(r*.27)-7;
      fill(x-R(r*.53),top,R(r*1.06),7);
      for(let a=-R(r*.53);a<r*.53;a+=5)fill(x+a,top,1,6,"|","wood");
      ledge(x-R(r*.58),top+5,R(r*1.16),1,1,-1,"oak");
      roof(x,top-6,R(r*.27),R(r*.72),6,"oak");
    } else if(!shop) rope(x-R(r*.47),b+3,R(r*.94),2);
    for(const sign of [-1,1]) {
      const a=x+sign*R(r*.73);
      L(a-1,b+3,"[=]","oak");
      L(a-1,b+4,"#@#","light",1);
      L(a-1,b+5,"[=]","oak");
    }
  }
  function rail(x,y,n,dx,dy) {
    for(let i=0;i<=n;i++) {
      const a=x+i*dx,b=y+i*dy;
      post(a-1,b-10,3,11,"wood");
      L(a-2,b-11,"{===}","oak");
      if(i<n) {
        for(const d of [3,9]) {
          line(a,b-d,a+dx,b+dy-d,"wood","=");
          line(a,b-d-1,a+dx,b+dy-d-1,"oak","-");
        }
      }
    }
  }
  function frame(y,low,left,right,col="wood") {
    for(let j=y;j<=low;j++) windowSpan(0,j,200);
    fill(0,0,200,y);
    fill(0,low+1,200,71-low);
    for(let j=low+1;j<72;j+=6) L(0,j,"-".repeat(200),"bark");
    ledge(-2,y-4,204,4,0,0,col);
    ledge(-2,low+1,204,3,0,0,col);
    for(const x of [left,right]) {
      post(x-4,0,9,low+2,col);
      ledge(x-8,y,17,3,1,-1,col);
      ledge(x-6,low-2,13,4,2,-1,"slate");
    }
  }
  function bridge() {
    sky(149,11,6);
    mountains(28,21,id);
    clouds(43,23);
    coast(55,true,false);
    for(let i=0;i<23;i++) cedar(3+2*i,43+R(3*sin(i)),12+R(grain(i,3,id)*16));
    coast(41);
    for(let i=0;i<84;i++) {
      const t=i/83,a=64+61*t,b=39+34*t+3*sin(t*3.14),r=13+47*t;
      line(a-r,b,a+r,b,T("wood",.87),R(b)%4?" ":"=");
    }
    for(const sign of [-1,1]) {
      const points=[0,.09,.21,.38,.62,1].map(t=>[64+61*t+sign*(13+47*t),39+34*t+3*sin(t*3.14),t]);
      for(let i=0;i<points.length;i++) {
        const [x,y,t]=points[i],h=9+16*t;
        post(x-1,y-h,R(2+t*4),h+1,"bark");
        if(i===0) continue;
        const [a,b,u]=points[i-1];
        for(const f of [.32,.94]) {
          line(a,b-(9+16*u)*f,x,y-h*f,"wood","=");
          line(a,b-(9+16*u)*f-1,x,y-h*f-1,"oak","-");
        }
      }
    }
    cedar(5,70,61);
    cedar(192,53,37);
    lamp(84,42,8);
  }
  function mine() {
    const den=id===856;
    for(let x=0;x<200;x++) {
      const edge=abs(x-(den?75:124))/120;
      const h=R(4+36*edge**2+12*field(x/25,0,id)+6*field(x/5,1,id));
      for(let y=0;y<h;y++) {
        const f=field((x+y*.3)/7,y/12,id);
        P(x,y,y===h-1?"_":y>h-9&&(x+y)%9<2?"/":y===h-7?"-":" ",T("steel",.39+f*.6));
      }
    }
    pool(44,115);
    coast(48,false,false); coast(50,true,false);
    for(let i=0;i<22;i++) stone(i*9,50+R(4*sin(i)),11,6+R(8*grain(i,3,id)));
    function shard(x,y,h,color,lean) {
      const r=R(h*.27);
      for(let j=0;j<h;j++) {
        const w=min(r,j+1), a=R(x+lean*(h-j)/h);
        for(let i=-w;i<=w;i++) {
          const bright=i===-w||i===w||i===-R(w*.4);
          const col=T(color,bright?1.4:(i<0?.93:.52)*(1-j/h*.72));
          const facet=j<r?(i<0?"/":"\\"):"|";
          P(a+i,y-h+j,bright?facet:i<0&&j<r?"#":i===-R(w*.4)+1?"|":" ",col,j<3&&bright?2:0);
        }
      }
    }
    const inks=["jade","steel","violet","cyan","rose","mint"];
    for(const [x,y,h] of [[20,55,32],[den?180:69,50,21],[158,60,35],[193,66,28],[4,69,21]]) {
      for(let i=0;i<5;i++) shard(x+i*3-6,y+R(i/2),R(h*(.55+grain(i,x,id)*.56)),inks[(x+i)%6],(i-2)*4);
      stone(x,y+5,17,5);
    }
    if(den) {
      house(85,51,56,19,"shop");
      ledge(39,58,37,8,4,-3,"bark");
      barrel(117,62);
      lamp(133,60,12);
      mist(87,24,12);
    } else {
      for(let i=0;i<3;i++) {
        const x=107-i*15,y=42-i*7;
        post(x-2,y-4,4,10+i*4,"bark");
        post(133+i*6,y-4,4,10+i*4,"wood");
        ledge(x-4,y-4,36+i*21,3,1,-1,"wood");
      }
      path(120,46,70,41,false);
      for(const sign of [-1,1]) line(120+5*sign,46,70+27*sign,71,"steel","=");
      lamp(78,52,11);
    }
  }
  switch(id) {
    case 801:
      sky(96,12,6);
      mountains(27,22,id);
      for(let i=0;i<16;i++) cedar(105+i*7,43,R(16+grain(i,2,id)*16));
      clouds(39,9);
      coast(49,true); path(127,44,77,52);
      cedar(23,63,56); cedar(46,59,44); cedar(192,61,62);
      stone(8,69,25,13); stone(169,64,19,9);
      post(149,29,4,28,"wood");
      ledge(136,32,34,5,2,-1,"wood");
      L(141,34,"<-----    /\\    /\\","light");
      lamp(65,57,14);
      break;
    case 802: bridge(); break;
    case 803:
      sky(151,21,5);
      mountains(33,21,id); clouds(42,16);
      for(const j of [0,4]) line(19,4+j,199,37+j,"ice","=");
      line(114,22,114,30,"oak");
      box(100,29,29,12,"steel",":");
      for(let x=102;x<128;x+=7) box(x,30,6,6,"cyan");
      ledge(99,39,31,3,1,-1,"wood");
      L(103,40,"**                  **","light",1);
      frame(11,52,24,171);
      rail(0,53,10,21,0);
      ledge(5,61,57,3,5,-3,"wood");
      for(const x of [9,56]) post(x,64,4,6,"bark");
      lamp(183,63,16);
      break;
    case 804:
      sky(164,11,5,true);
      mountains(28,18,id);
      for(let i=0;i<20;i++) cedar(i*10,45,20+R(grain(i,3,id)*14));
      coast(46); house(120,43,32,10); path(116,46,58,63);
      torii(88,58,47,41);
      cedar(16,62,53); cedar(183,67,61);
      lamp(23,66,17); lamp(148,66,17);
      break;
    case 805:
      sky(52,12,7);
      mountains(27,29,id); clouds(37,30);
      coast(54,true,false);
      for(let j=0;j<6;j++) stone(152-j,62-j*4,27-j*4,6,"steel");
      post(149,23,4,17,"wood");
      line(151,24,183,28,"oak");
      for(let j=0;j<5;j++) L(153+j*6,25+j,"/|","ice");
      stone(28,69,23,11); stone(182,71,35,12);
      break;
    case 806:
      sky(102,21,6);
      mountains(32,16,id); pool(45,102);
      for(let j=10;j<=50;j++) windowSpan(0,j,200);
      for(let i=0;i<200;i++) {
        const edge=abs(i-102)/103;
        const top=R(4+23*edge**2+9*field(i/26,0,id));
        for(let j=0;j<=top;j++) P(i,j,j===top?"_":j===top-3?"-":" ",T("steel",.54+field(i/9,j/13,id)*.53));
        if(edge<.3 || field(i/10,5,id)<.28) continue;
        for(let j=top+1;j<55;j++) {
          const f=field(i/5,j/15,id);
          const flow=f+.32*sin(i*.71+j*.055)+.17*sin(i*2.34+j*.22);
          if(flow>.35) {
            const ch=flow>.93&&sin(j*.54+i*.86)>.19?"|":flow>.73?":":flow>.58?"'":".";
            P(i,j,ch,T("cyan",.37+.62*flow),ch==="|"?5:0);
          }
        }
      }
      for(let x=12;x<200;x+=23) mist(x,56,7);
      coast(58,false,false); coast(57,true,false);
      for(let x=0;x<200;x+=23) stone(x,69,17,7+R(13*abs(x-99)/100));
      break;
    case 811:
      sky(59,9,5,true); mountains(30,22,id);
      coast(46);
      for(let i=0;i<16;i++) cedar(i*14,44,12+R(grain(i,3,id)*18));
      house(12,47,58,14,"shop"); house(189,47,62,17,"shop");
      house(105,47,88,22); path(105,52,68,61);
      for(const x of [32,166]) {
        post(x-3,11,7,46,"wood");
        ledge(x-5,54,11,4,2,-1,"slate");
        ledge(x-5,15,10,2,1,-1,"oak");
      }
      rail(0,59,3,16,0); rail(151,59,3,16,0);
      lamp(58,54,10); lamp(149,54,10);
      break;
    case 813:
      sky(125,17,5); mountains(31,21,id);
      coast(42); torii(55,46,28,20); house(160,44,42,12);
      frame(10,45,12,186);
      rope(13,10,173,4);
      ledge(-2,52,204,12,0,-7,"wood");
      for(let i=0;i<3;i++) {
        const x=23+i*26;
        ledge(x,49,21,3,1,-1,"oak");
        for(let a=0;a<4;a++) {
          box(x+1+a*5,43,4,6,["jade","rose","steel"][i],":");
          P(x+2+a*5,45,"+","light");
        }
      }
      tea(131,47); barrel(165,49);
      break;
    case 814:
      sky(141,12,6); mountains(26,18,id);
      for(let i=0;i<32;i++) cedar(4+i*6,38,R(5+grain(i,3,id)*8));
      house(57,36,32,12); pool(39,141);
      coast(49);
      for(const x of [39,70,96,127]) {
        const y=41+R((x-39)*.07);
        post(x,y-19,3,20,"wood"); ledge(x-1,y-17,5,2,1,0,"oak");
      }
      cedar(7,64,55); stone(31,67,24,11);
      rail(114,72,4,23,-4);
      break;
    case 815:
      sky(89,10,5); mountains(29,18,id);
      house(152,43,90,19); coast(45); pool(51,86);
      for(let i=0;i<7;i++) stone(62+17*i,54+R(10*sin(.55*i)),12,4);
      coast(65,true);
      cedar(9,62,49); cedar(27,55,37);
      blossom(186,59,-1); lamp(42,59,14); mist(101,53,9);
      break;
    case 830:
      sky(144,11,7);
      mountains(30,26,id); clouds(30,24);
      stone(57,43,40,10); house(57,37,38,11,"palace");
      clouds(45,24); clouds(60,20);
      for(let j=0;j<7;j++) stone(95+j*13,45+R(j**1.7),5+j*2,2+R(j*.6),"steel");
      k.motes(9,"ice",".+*",-2);
      break;
    case 831:
      sky(46,11,6); clouds(31,22); coast(50,false,false);
      house(41,47,45,13,"palace"); house(180,47,49,15,"palace");
      house(113,49,73,23,"palace"); path(109,53,67,53);
      rail(0,56,4,17,0); rail(143,56,4,17,0);
      blossom(8,51,1); lamp(43,64,13); lamp(156,63,13);
      break;
    case 832:
      sky(99,10,5); clouds(26,20);
      coast(43,false,false); path(90,42,109,74);
      for(let i=0;i<3;i++) {
        house(66-i*32,41+10*i,27+i*15,11+i*8,"palace");
        house(123+i*34,44+9*i,30+i*14,12+i*8,"palace");
      }
      lamp(48,64,18); lamp(153,62,15);
      k.motes(8,"pearl",".+",1.8);
      break;
    case 833:
      sky(72,13,6,true); clouds(25,19); coast(42);
      path(87,46,132,46);
      for(const [x,y,d] of [[104,47,1],[10,49,1],[163,54,-1],[41,62,1],[193,70,-1],[2,72,1]]) {
        blossom(x,y,d);
        for(let j=0;j<9;j++) {
          const u=x+d*R(4+grain(j,x,id)*37),v=y-31-R(grain(x,j,id)*9);
          stamp(u,v,[" v ","(o)"],["mint","rose"]);
        }
      }
      k.motes(17,"rose",",'.",2.6);
      break;
    case 854:
      sky(135,9,5); mountains(29,24,id); coast(47);
      house(143,45,62,18,"palace"); house(61,49,83,22,"shop");
      path(64,53,128,52); cedar(9,58,56); cedar(188,68,49);
      rail(120,56,6,15,1);
      lamp(23,64,17); lamp(130,60,16);
      break;
    case 855: case 856: mine(); break;
    case 867:
      sky(106,11,6); mountains(25,27,id); clouds(34,21);
      coast(46); rail(7,49,10,19,0);
      house(24,51,54,21,"shop");
      cedar(155,53,37); cedar(184,66,53);
      stone(183,68,36,14);
      table(67,54,56,"wood"); tea(85,53); k.cushions(84,68,18,1,"jade");
      lamp(44,63,11);
      break;
    case 874:
      sky(80,16,6); mountains(30,22,id); clouds(36,25);
      frame(9,51,26,164);
      rail(1,53,10,20,0);
      table(118,55,61); tea(126,54); k.vase(165,52,"jade");
      lamp(46,62,12);
      break;
  }
}
