import { mountainMoon } from "./mountain-view.mjs";
import { strokes } from "../village/strokes.mjs";

const {abs, floor, round, sin, sqrt, PI}=Math;

function landscape(k,id) {
  const {put, text, fill, post, ledge, line, stroke, stamp, tone:T, blend, field, grain,
    stars}=k;
  const moss=["pine","jade","mint"], gold=["bark","wood","oak"];
  function ridge(points,col,high) {
    for(let n=1;n<points.length;n++) {
      const [a,b]=points[n-1], [c,d]=points[n], lit=b>d;
      for(let i=a;i<c;i++) {
        const y=round(b+(i-a)*(d-b)/(c-a)+3*(field(i/5,n,id)-.45));
        const edge=lit?"/":"\\";
        const tooth=field(i/11,n,id+1);
        const depth=round((high?7:14)*tooth);
        const tip=high?1.1:1.27;
        for(let j=y;j<45;j++) {
          const t=j-y;
          const facet=t<depth&&(i+(lit?1:-1)*t)%7===0;
          const ch=!t?edge:facet?edge:t===1&&lit&&tooth>.5?"-":" ";
          put(i,j,ch,T(col,!t?tip:(lit?.89:.67)*Math.max(0,1-t/18)));
        }
      }
      // Small groups of firs follow the contour, leaving the saddle clear.
      if(high)for(let i=a+6;i<c;i+=16) {
        const y=round(b+(i-a)*(d-b)/(c-a)), h=round(3+8*field(i/35,n,id));
        for(const off of [-5,0,4]){
          const r=h-abs(off)*.8;
          if(r<3)continue;
          line(i+off,y+1,i+off,y-r,T(col,.76));
          for(let j=2;j<r;j+=3)text(i+off-1,y-r+j,"/|\\",T(col,1.26-j*.06));
        }
      }
    }
  }
  function skyline(x,y,r=5) {
    stars(0,0,200,29,29);
    if(![702,705,710,715,730,738,741,743,749].includes(id)) mountainMoon(k,x,y,r,id%3===0);
    const v=58+id*19%83;
    const summit=abs(v-x)<17&&![705,741].includes(id)?19:8+id%6;
    ridge([[0,27],[v-41,16],[v-21,22],[v,summit],[v+36,24],[v+54,19],[200,31]],"steel");
    ridge([[0,19+id%9],[50,28],[x,36],[157,26],[200,16+id%13]],"jade",true);
    ridge([[0,25],[70,39],[130,39],[200,29]],"pine",true);
    for(let i=0;i<9;i++) {
      const a=round(grain(i,1,id)*198), b=round(grain(i,4,id)*9)+26;
      text(a,b,"-".repeat(3+i%19),T("steel",.36+grain(i,8,id)*.45));
    }
  }
  // The same river cross sections also describe dry trails and risers.
  // Coordinates are (row, centre, half-width) at bends.
  function channel(points,mode="path",color="steel") {
    let edges;
    for(let n=1;n<points.length;n++) {
      const [a,x,r]=points[n-1], [b,u,s]=points[n];
      for(let j=a;j<b;j++) {
        const t=(j-a)/(b-a), cx=round(x+(u-x)*t), w=round(r+(s-r)*t);
        const stair=mode==="steps", wet=mode==="river";
        const off=stair?0:round(field(j/2,n,id)*2-1);
        for(let i=Math.max(0,cx-w+off);i<=Math.min(199,cx+w+off);i++) {
          const d=w-abs(i-cx-off), v=field(i/9,j,id), q=field(i/12,j/3,id+2);
          let ch, tag=0, col;
          if(wet) {
            ch=v>.83?"~":v>.63?"-":" ";
            col=blend("night",color,.27+q*.65);
            if(q>.74 && v>.6) { tag=3; col=T(color,1.4); }
            if(d<2) {ch="="; col=T("jade",.92);}
          } else if(stair) {
            const lip=floor(15*Math.log(j-5))!==floor(15*Math.log(j-4));
            ch=d<2?"|":lip?"=":" ";
            col=T(color,(lip?1.18:.55)*(.63+.38*q));
          } else {
            ch=d<2?"_":v>.75?"-":" ";
            col=T(color,(d<2?1.55:.67+.61*v)*(.59+.48*q));
          }
          put(i,j,ch,col,tag);
        }
        const cur=[cx-w+off,cx+w+off];
        if(edges&&!wet)for(let s=0;s<2;s++) {
          line(edges[s],j-1,cur[s],j,T(color,s?.86:1.28));
          if(!stair&&w>14&&j%4<2)line(edges[s]+(s?3:-3),j-1,cur[s]+(s?3:-3),j,T(color,.6));
        }
        edges=cur;
      }
    }
  }
  function boulder(x,y,r,h,col="slate") {
    for(let a=-r;a<=r;a++) {
      const u=a/r, m=round(h*(.88-.62*u*u+.22*field((a+x)/4,y)));
      for(let b=-m;b<=0;b++) {
        const lip=b===-m || abs(a)===r;
        const light=.93-.43*u+.27*field((x+a+b*.4)/3,y,id)+.52*(-b/m-.8);
        put(x+a,y+b,lip?(u<-.6?"/":u>.6?"\\":"-"):u<-.27&&b+m<3?"/":b===0?"_":" ",
          T(col,light*(lip?1.32:b===0?.43:.85)));
      }
    }
  }
  function crown(x,y,w,h,colors) {
    for(let i=-w;i<=w;i++){
      const u=i/w, q=field((x+i)/4,y/3,id);
      const height=round(h*sqrt(1-u*u)*(.68+.58*q));
      const tip=y-height, base=y+round(height*.55);
      for(let j=tip;j<=base;j++){
        const a=j-tip;
        const ink=blend(colors[0],colors[1],.84-.27*u-.19*a);
        const ch=!a?(u<-.53?"/":u>.53?"\\":"_"):a<=2&&q>.55?(u<0?"/":"\\"):j===base&&q>.52?"-":" ";
        put(x+i,j,ch,!a&&q>.69?blend(colors[1],colors[2],.45):ink);
      }
    }
  }
  function bank(x,y,r,col=moss) {
    boulder(x,y,r,round(r*.32));
    for(let i=-r;i<r;i+=9) {
      const yy=y-round(field(i/8,x,id)*6+r*.17);
      crown(x+i,yy,9,4,col);
      if(grain(x,i,id)>.42) text(x+i-2,yy-2,"v/|",col[2]);
    }
  }
  function cedar(x,y,h,dir=1,col=moss) {
    const w=round(h*.16), dx=round(dir*h*.14);
    for(let a=-w;a<=w;a++) {
      const u=a/w;
      for(let b=0;b<=h;b++) {
        const t=b/h, width=.98-.55*t+.63*Math.exp(-t*18);
        if(abs(u)>width && b>=2) continue;
        const xx=x+a+dx*t+dir*2*sin(t*5);
        const hi=.27+.84*Math.exp(-((u/width+.54)**2)*4)+.13*sin(a*2);
        const edge=abs(u)>.92*width||abs(u/width+.52)<.09;
        put(xx,y-b,edge?"|":" ",T("wood",hi*(1.14-.43*t)));
      }
    }
    for(const d of [-1,1]) stroke([[x+d*3,y-7],[x+d*(w+1),y-1],[x+d*w*2,y+2]],"bark");
    for(const [u,v,l] of [[-.46,.58,.33],[.42,.76,.38],[-.21,.95,.39],[.17,1,.32]]) {
      const a=round(x+dx*v+dir*u*h), b=round(y-h*v);
      for(const j of [0,2]) stroke([[x+dx*v,y-h*(v-.22)+j],[a,b+j],[a+dir*u*h*.32,b-6+j]],T("wood",1.1-.26*j));
      crown(a,b-3,round(h*l),5,col);
      crown(a+dir*6,b-8,round(h*l*.72),6,col);
    }
  }
  function sign(x,y,d=1) {
    post(x,y-15,3,15,"wood");
    for(const [b,s] of [[y-14,d],[y-10,-d]]) {
      ledge(x-9,b,21,3,2,-1,"wood");
      text(x-7,b+1,s>0?"  ---  ----  >>":"<<  ----  ---  ","light");
    }
    text(x-2,y,"[=====]","steel");
  }
  function gate(x,y,r) {
    const h=round(r*.86);
    for(const d of [-1,1]) {
      const a=x+d*round(.68*r);
      post(a-2,y-h,5,h,"oak");
      ledge(a-4,y-2,9,3,2,-1,"slate");
      post(a-2,y-6,5,4,"slate");
    }
    ledge(x-r,y-h-1,2*r+1,3,0,-1,"oak");
    ledge(x-r+2,y-h+5,2*r-3,2,0,-1,"bark");
    for(let a=-r-4;a<=r+4;a++) {
      const yy=y-h-round(3*(a/(r+4))**8);
      put(x+a,yy-1,"=","slate"); put(x+a,yy-2,"_","ice");
      if(abs(a)<r*.65) {
        const m=y-h+9+round(3*(1-(a/(r*.66))**2));
        put(x+a,m,"~","oak");
        if(a%8===0) stamp(x+a,m+1,["/","\\","/"],"ice");
      }
    }
  }
  function lantern(x,y) {
    post(x-1,y-9,3,9,"slate");
    ledge(x-4,y-1,9,2,2,-1,"steel");
    stamp(x-5,y-15,["     ^     ","   /===\\   "," /=======\\ ","   |   |   ","   |   |   ","   |   |   ","  [=====]  "],"steel");
    for(let i=0;i<3;i++) text(x-1,y-12+i,"###","light",1);
  }
  function cottage(x,y,r,green=false) {
    const h=round(r*.53), w=r-6;
    fill(x-w,y-h,2*w+1,h);
    for(let a=x-w;a<=x+w;a+=7) post(a,y-h,2,h,"wood");
    for(let a=0;a<w-4;a++)for(let j=0;j<h-4;j++){
      const frame=a%6===0||a===w-5, lattice=j%4===0||j===h-5;
      const light=.68+.48*sin(PI*a/w);
      put(x-w+3+a,y-h+2+j,frame?"|":lattice?"-":a%6<3?":":".",T(frame||lattice?"wood":a%6<3?"light":"oak",light));
    }
    ledge(x-w-2,y-1,2*w+5,2,2,-1,"wood");
    const rise=round(r*.4), top=y-h-rise-2, crown=round(r*.48);
    text(x-crown-1,top-1,"_".repeat(2*crown+3),"ice");
    for(let j=0;j<=rise;j++){
      const f=j/rise, span=round(crown+(r-crown)*f**1.5);
      for(let a=-span;a<=span;a++){
        const edge=abs(a)>=span-1, tile=round(a*crown/span)%4===0;
        const dir=abs(a)<crown*.65?"|":a<0?"/":"\\";
        put(x+a,top+j,edge||tile?dir:" ",edge?"steel":T(green?"mint":"steel",1-.51*f-.15*a/span));
      }
    }
    text(x-r,top+rise,"=".repeat(2*r+1),"wood");
    text(x-r,top+rise+1,"-".repeat(2*r+1),"bark");
  }
  function bridge(x,y,w,slope) {
    for(let a=0;a<=w;a++) {
      const t=a/w, b=y+slope*t+sin(t*PI)*6;
      for(let j=0;j<6;j++) put(x+a,b+j,j===5?"=":!j?"-":a%5?" ":"/",T("wood",j===0?1.33:.86-.065*j));
      if(a%10===0) post(x+a,b-7,2,15,"oak");
      for(const j of [-7,-4]) put(x+a,b+j+sin(a*PI/10)**2,"~","oak");
    }
  }
  return {skyline,channel,boulder,bank,cedar,sign,gate,lantern,cottage,bridge,moss,gold};
}

export function drawTrail(id,kit) {
  const k=strokes(kit);
  const {text,put,stamp,line,stroke,post,ledge,box,pine,tone:T,grain,field,oval,motes}=k;
  const {skyline,channel,boulder,bank,cedar,sign,gate,lantern,cottage,bridge,moss,gold}=landscape(k,id);
  const autumn=[705,710,715,731,743].includes(id);
  const colors=autumn?gold:moss;
  function grove(...trees) {
    for(const [x,y,h] of trees) {
      cedar(x,y,h,x>100?-1:1,colors);
      bank(x,y+4,round(h*.44),colors);
    }
  }
  function cliff(x,y,w,h,c) {
    for(let i=-w;i<=w;i++) {
      const u=i/w, a=round(h*(.95-.56*u*u-.22*field((i+x)/8,y,id)));
      for(let j=0;j<a;j++) {
        const light=.44+.78*field((x+i+j*.12)/6,j/22,id)-.29*u;
        const split=(i+round(j*.11))%11===0;
        put(x+i,y-j,j===a-1?"_":split?"|":j>a-4&&light>.8?"/":" ",T(c,light*(.65+.46*j/h)));
      }
    }
    for(let i=-w+6;i<w;i+=19) {
      const b=y-round(h*(.95-.56*(i/w)**2-.22*field((i+x)/8,y,id)));
      pine(x+i,b+3,8+i%5,"jade");
    }
  }
  function fall(x,y,w,h) {
    for(let i=0;i<w;i++) {
      const off=round(4*field(i/4,1,id));
      for(let j=off;j<h;j++) {
        const v=field(i/4,j/5,id);
        const stream=v+.19*sin(i*1.53+.08*j);
        const ch=stream>.63?"|":stream>.37?":":stream>.27?".":" ";
        put(x+i,y+j,ch,T("ice",.39+.62*v),stream>.74?5:0);
      }
    }
    for(let i=-6;i<=w+6;i++) text(x+i,y+h+grain(x,i)*2,"~","cyan",3);
    k.mist(x+3,y+h,7);
  }
  function reeds(x,y,n) {
    for(let a=0;a<n;a++) {
      const u=x+grain(x,a)*15, h=3+grain(y,a)*7;
      line(u,y,u+2,y-h,"leaf","/");
      text(u+2,y-h,"'","oak");
    }
  }
  switch(id) {
    case 701: // The trail leaves an avenue of cedars.
      skyline(81,7);
      channel([[39,82,3],[43,72,9],[52,121,21],[61,123,36],[72,77,59]]);
      for(const a of [32,51,157,179]) pine(a,43,21,"jade");
      grove([33,47,46],[183,54,47],[5,62,67]);
      bank(175,69,39); sign(64,55); lantern(157,51);
      break;
    case 702:
      skyline(144,9,4);
      channel([[39,116,28],[48,155,46],[58,129,43],[72,165,98]],"river","cyan");
      channel([[39,87,4],[47,55,11],[60,48,25],[72,26,40]],"path","oak");
      bridge(89,46,92,-6);
      grove([7,53,49]); bank(171,46,27); reeds(77,63,12); reeds(159,70,19);
      break;
    case 703: // Basalt organ pipes under the falls.
      skyline(135,8);
      channel([[42,94,106],[72,112,132]],"river","cyan");
      cliff(32,48,54,43,"steel"); cliff(157,43,61,26,"slate");
      fall(47,23,18,26); fall(71,30,5,17);
      for(let i=0;i<15;i++) {
        const x=104+i*7,y=46+round(5*sin(i*.7)),h=round(7+16*field(i/4,1));
        post(x,y-h,7,h,"steel"); ledge(x,y-h,7,1,-2,-2,"steel");
      }
      bank(1,62,41); boulder(167,70,37,12); reeds(152,62,9);
      break;
    case 705:
      skyline(54,10,6);
      cliff(173,55,53,51,"slate");
      channel([[34,134,4],[46,112,12],[51,134,20],[72,86,51]],"steps");
      pine(104,46,21,"jade"); grove([180,58,61]); bank(15,68,48,colors);
      for(let i=0;i<6;i++) {
        const a=83-i*15,b=50+i*3;
        post(a,b-6,3,9,"wood"); line(a,b-5,a-15,b-2,"oak");
      }
      break;
    case 707:
      skyline(92,9);
      channel([[38,36,3],[49,63,12],[58,102,25],[72,114,54]]);
      channel([[37,148,4],[45,156,11],[58,103,25]],"steps");
      pine(80,44,22,"jade"); bank(102,49,23); bank(26,66,38); bank(185,61,33);
      sign(105,52); grove([8,43,41],[192,40,45]);
      break;
    case 708:
      skyline(114,9,6);
      channel([[40,106,59],[48,92,101],[72,102,104]],"river","jade");
      gate(57,44,22); grove([182,48,48]); bank(3,52,38);
      for(const [x,y,r] of [[84,52,6],[64,55,9],[136,48,4],[154,62,13],[180,59,7],[47,66,13]]) {
        for(let j=-2;j<=2;j++) {
          const d=round(r*sqrt(1-(j/2.4)**2));
          text(x-d,y+j,"=".repeat(d*2),T("leaf",.89-j*.19));
        }
        text(x,y,"\\_","pine");
        if(y%2===0) stamp(x-3,y-3,["  /\\  ","<(*)>"," '--' "],"rose");
      }
      reeds(4,69,17); reeds(177,70,14);
      break;
    case 710:
      skyline(71,9,4);
      channel([[38,98,7],[52,87,22],[72,120,51]],"path","wood");
      cottage(73,39,15); cottage(132,43,23,true); cottage(31,53,38);
      cottage(176,59,41,true); bank(9,63,27); lantern(63,55);
      for(let j=0;j<3;j++) {
        oval(161+j*10,62+j,4,2,"oak","=",true);
        text(159+j*10,61+j,"/\\/\\","wood");
      }
      break;
    case 715:
      skyline(67,8);
      cottage(142,44,34,true); grove([5,49,46]);
      for(let i=-6;i<7;i++) {
        const x=69+i*13;
        channel([[45,x,4],[72,x+i*21-46,12]],"path","bark");
        for(let j=0;j<5;j++) {
          const y=46+j*(j+2),a=x+(y-45)*(i*21-46)/27;
          stamp(a,y,["\\|/","(_)"],["leaf","oak"]);
        }
      }
      for(const a of [27,75]) post(a,33,3,17,"wood");
      ledge(23,35,61,2,0,-1,"oak");
      for(let a=28;a<76;a+=6) stamp(a,37,[" || "," /\\ ","/||\\","/||\\"],["wood","oak","oak","bark"]);
      bank(189,59,23,colors);
      break;
    case 730:
      skyline(91,7);
      channel([[42,70,7],[50,114,12],[72,94,34]],"steps","slate");
      cottage(48,46,46,true); cottage(163,42,29,true);
      bank(15,63,38); pine(128,44,26,"leaf");
      for(const x of [56,149]) lantern(x,56);
      for(const x of [144,187]) post(x,39,3,16,"wood");
      line(144,39,191,39,"oak");
      for(let i=0;i<3;i++) box(149+12*i,40,10,9,i===1?"ice":"jade",":");
      for(let i=0;i<6;i++) bank(138+i*11,64+i%2*2,7);
      break;
    case 731:
      skyline(151,8); channel([[40,80,14],[50,124,20],[72,152,49]],"path","oak");
      grove([25,46,42],[70,56,49]);
      for(let i=-22;i<=22;i++) {
        const j=39+round(4*(1-(i/22)**2));
        text(74+i,j,"=","oak");
        if(i%8===0) stamp(74+i,j+1,["/","\\","/"],"pearl");
      }
      lantern(95,58); bank(186,67,36); pine(176,45,19,"jade");
      break;
    case 732:
      skyline(51,7,4);
      cliff(159,52,74,45,"slate");
      channel([[23,121,4],[31,108,8],[41,138,14],[72,69,51]],"steps");
      gate(118,30,16); pine(169,49,34,"jade"); bank(13,62,39); bank(189,67,31);
      for(let j=0;j<5;j++) lantern(157-j*j*4,46+5*j);
      break;
    case 735:
      skyline(82,7);
      channel([[39,91,68],[56,113,118],[72,93,119]],"river","cyan");
      grove([187,44,45]); bank(8,49,37); cottage(157,41,19);
      for(let a=0;a<10;a++) {
        const x=42-a*6,y=45+a*3;
        ledge(x,y,24+a*3,3,4,-3,"wood");
        if(a%3===0) post(x,y-3,4,9,"wood");
        if(a===1) for(let r=0;r<2;r++) {
          const u=x+24+r*9;
          stroke([[u,y],[u,y-6],[u+3,y-7],[u+6,y-5],[u+6,y+7]],"ice");
        }
      }
      for(let a=0;a<9;a++) text(81+a*14,56+a,"-o----------",a%2?"oak":"steel",3);
      reeds(162,70,10);
      break;
    case 736:
      skyline(115,8);
      channel([[37,86,4],[43,112,14],[72,83,49]],"steps","steel");
      gate(110,47,31); lantern(67,53); lantern(145,53);
      grove([24,55,49],[178,62,58]); bank(12,72,41);
      break;
    case 738:
      skyline(124,7,3);
      channel([[42,105,14],[55,94,47],[72,127,69]],"path","jade");
      grove([55,45,44],[137,44,50],[176,50,52],[15,60,67]);
      for(let i=0;i<8;i++) {
        const r=i*PI/4;
        boulder(round(104+Math.cos(r)*37),round(54+8*sin(r)),5,6);
      }
      bank(175,70,34); break;
    case 739:
      skyline(60,9,7); cliff(174,72,72,48,"steel"); cliff(198,48,40,53,"slate");
      pine(132,40,24,"leaf"); bank(149,43,30);
      channel([[39,121,6],[48,146,13],[72,197,45]]);
      post(115,34,2,11,"wood"); post(129,42,3,13,"wood"); line(115,34,129,42,"oak");
      for(let i=0;i<9;i++) text(i*23,54+round(4*sin(i)),"~----______---",T("steel",.67));
      break;
    case 741:
      skyline(104,10);
      cliff(2,71,59,42,"steel"); cliff(187,72,44,59,"slate");
      fall(161,31,12,41); bridge(37,44,122,-15);
      grove([14,46,48],[191,34,38]);
      line(0,23,82,28,"jade"); line(82,28,155,13,"jade");
      for(let a=0;a<8;a++) {
        const x=18+a*14,y=x<82?24+a:29-(x-82)*.2;
        stroke([[x,y],[x+3,y+6],[x+1,y+9]],"leaf");
      }
      break;
    case 743:
      skyline(142,8);
      channel([[38,130,4],[45,103,14],[56,63,25],[72,92,49]],"path","oak");
      for(const a of [20,33,44,55,149,158,169]) pine(a,42,23,"leaf");
      grove([18,47,49],[174,57,61],[1,65,62]);
      for(const x of [47,85,104,146]) lantern(x,x<70?46:x>130?55:43);
      break;
    case 745:
      skyline(87,11,9);
      channel([[36,84,8],[45,121,18],[72,107,54]],"path","violet");
      for(const d of [-1,1]) for(let i=0;i<4;i++) {
        const a=97+d*(23+i*i*7)+i*5,b=38+i*i*3,w=i+3;
        post(a,b-(i+1)*10,w,(i+1)*10,"steel");
        ledge(a-2,b-(i+1)*10,w+4,2,-2,-1,"ice");
        ledge(a-2,b-2,w+4,3,-3,-1,"slate");
      }
      gate(88,37,15); bank(3,62,44); bank(196,70,39);
      break;
    case 747:
      skyline(77,7);
      channel([[40,100,36],[61,131,62],[72,129,87]],"river");
      channel([[39,83,4],[45,130,9],[59,102,18],[72,109,31]],"steps","wood");
      for(let i=0;i<3;i++) gate(86+22*i,38+i*i*4,14+i*i*5);
      grove([5,54,60],[194,47,56]); bank(21,69,29);
      break;
    case 749:
      skyline(93,12,3);
      cliff(5,72,65,76,"slate"); cliff(184,72,64,83,"steel");
      channel([[36,99,3],[43,115,9],[56,78,21],[72,104,54]],"steps","slate");
      for(let i=0;i<3;i++) {
        const y=7+i*7;
        for(let x=42;x<161;x++) {
          const a=y+round(6*sin((x-42)*PI/119));
          put(x,a,"~","wood"); if(x%15===0) stamp(x,a+1,["/","\\","/"],"ice");
        }
      }
      bank(21,62,32); bank(174,70,34); lantern(139,59);
      break;
  }
  motes(autumn?9:6,autumn?"oak":"mint",autumn?"'.,":".+'",autumn?.63:-.4);
}

export function drawShelter(id,kit) {
  const k=strokes(kit);
  const {put,text,line,fill,post,ledge,stamp,tone:T,field,grain,stars,windowSpan,mist,oval}=k;
  const {skyline,bank,channel,bridge,gate,boulder,lantern,cottage}=landscape(k,id);
  function pendant(x,y) {
    line(x,4,x,y,"wood");
    stamp(x-5,y,[" .=======. ","/         \\","|         |","|         |","\\         /"," '=======' ","    \\|/    "],"oak");
    for(let j=1;j<=4;j++) text(x-3,y+j,"*#@#@#*","light",1);
  }
  if(id===711) {
    skyline(78,9);
    channel([[39,99,116],[51,117,134]],"river","cyan");
    bank(4,53,44); bank(174,50,46);
    for(let y=8;y<=49;y++) windowSpan(0,y,200);
    for(let y=50;y<72;y++) {
      text(0,y,(y%7?" ":"-").repeat(200),T("wood",.72));
      for(let i=-4;i<=4;i++) put(112+i*(y-28),y,i>0?"\\":"/","bark");
    }
    ledge(-1,4,203,4,0,-3,"wood");
    ledge(-2,41,204,2,0,-1,"wood");
    for(let x=0;x<200;x+=14) post(x,43,3,8,"wood");
    for(const x of [12,135,186]) post(x,0,8,56,"wood");
    k.table(36,51,80,"wood",6); k.tea(62,49);
    pendant(157,11);
    return;
  }
  // Concentric strata turn a distant passage into a vault over the viewer.
  function vault(x,y,rx,ry,col) {
    for(let i=0;i<200;i++) for(let j=0;j<=y;j++) {
      const a=(i-x)/rx,b=(j-y)/ry;
      const g=field(i/12,j/6,id);
      const u=Math.hypot(a,b)+.10*(g-.5);
      if(u<1) continue;
      const bright=(1.4-.56*a)*(.52+.54*g)*Math.max(.24,1-(u-1)*1.1);
      const edge=u<1.034;
      const shelf=abs(u-1.19)<.013||abs(u-1.53)<.01;
      const ch=edge||shelf?(abs(a)<.38?"_":a<0?"/":"\\"):u<1.12&&g>.62?"|":" ";
      put(i,j,ch,T(col,bright*(edge?1.3:.81)));
    }
  }
  function fossil(x,y,h) {
    const w=round(h*.13);
    for(let a=-w;a<=w;a++) {
      for(let j=0;j<h;j++) put(x+a-round(j*.11),y-j,abs(a)===w||a===-w+2?"|":" ",T("steel",.84-.52*a/w));
      put(x+a-round(h*.11),y-h+round(a*a*.06),"_","oak");
    }
    for(let a=0;a<4;a++) {
      const d=a%2?1:-1, b=y-h*.27-h*.15*a;
      for(let j=0;j<3;j++) k.stroke([[x-2,b+j],[x+d*w*3,b-6+j],[x+d*w*3.6,b-h*.33+j]],T("steel",1.28-j*.31));
    }
    boulder(x,y+3,2*w,5);
  }
  stars(26,6,148,37,50);
  if(id===712) {
    vault(85,47,46,31,"slate");
    for(let j=0;j<4;j++) {
      const x=12+j*52;
      post(x,-1,11,51,"steel");
      for(const a of [8,17,37]) ledge(x-2,a,15,3,1,-1,"slate");
      ledge(x-2,18,46,4,3,-2,"wood");
    }
    channel([[44,92,112],[72,112,136]],"river","cyan");
    for(let j=0;j<4;j++) {
      const y=55-j*3;
      oval(96,y,39,6,j===3?"ice":"steel","=",true);
    }
    for(let x=63;x<130;x++) {
      const w=round(sqrt(1-((x-96)/34)**2)*4);
      for(let a=0;a<w;a++) put(x,46+a,"~","cyan",3);
    }
    for(let i=0;i<7;i++) mist(76+i*6,44,14+i%4*4);
    bridge(-7,50,70,3); bridge(132,48,71,3);
    return;
  }
  if(id===751) {
    for(let i=0;i<4;i++) cottage(70+i*29,41-i*3,18,true);
    vault(109,49,75,41,"violet");
    channel([[43,118,9],[52,98,19],[72,82,50]],"steps","steel");
    gate(104,54,34); lantern(51,61); lantern(148,61);
    bank(14,64,26); bank(187,61,32);
  } else if(id===752) {
    vault(96,44,47,38,"slate");
    for(let j=0;j<4;j++) {
      const col=["rose","jade","oak","ice"][j];
      oval(98,44+j*4,52+j*14,13+j*2,col,"=",false,j===0?4:0);
      for(let a=0;a<22;a++) {
        const phi=(a+3*j)*.26;
        const x=98+(52+14*j)*Math.cos(phi),y=44+j*4+(13+2*j)*sin(phi);
        post(round(x),round(y)-3,2,4,col);
      }
    }
    bridge(12,32,119,2); bridge(106,41,79,9);
    k.motes(20,"ice",".+'",-.6);
  } else if(id===755 || id===758) {
    const deep=id===758;
    vault(deep?78:135,44,deep?47:86,deep?38:31,deep?"slate":"wood");
    channel(deep?[[36,76,6],[45,98,12],[72,76,42]]:[[40,121,19],[59,142,45],[72,101,77]],"path","wood");
    for(const [x,y,h] of (deep?[[59,41,19],[130,47,33],[18,55,51],[168,64,59]]:[[97,42,15],[60,49,27],[176,51,33],[28,65,49]])) fossil(x,y,h);
    if(deep) {lantern(106,59); lantern(63,47);}
    else {
      for(let a=0;a<7;a++) {
        const x=91+10*a;
        for(let j=0;j<4;j++) k.stroke([[x+j,63],[x+j-1,55+a],[x+j+3,51+a],[x+j+8,48+a]],T("oak",1.35-.23*j));
      }
    }
    k.motes(10,"oak",".'",.38);
  } else if(id===756) {
    mountainMoon(k,133,17,10); vault(133,44,54,40,"violet");
    channel([[39,86,137],[72,102,143]],"river","violet");
    channel([[37,122,4],[47,111,13],[72,42,40]],"steps","steel");
    for(let i=0;i<4;i++) gate(130-i*i*6,38+i*i*3,12+i*7);
  } else if(id===757) {
    vault(83,44,54,35,"wood");
    channel([[34,86,9],[47,136,45],[56,83,63],[72,97,130]],"river","wood");
    for(const [x,y,r] of [[34,51,22],[175,61,25],[71,63,11],[33,68,17],[149,64,8]]) boulder(x,y,r,round(r*.42),"wood");
    bridge(56,45,107,-7);
    for(let a=0;a<6;a++) mist(39+a*21,56+a*2,9,"oak");
  } else if(id===759) {
    vault(113,46,85,40,"violet");
    channel([[39,93,24],[72,123,79]],"steps");
    cottage(98,42,41); gate(99,45,29);
    for(const x of [48,148,18,180]) {
      post(x,0,8,60,"wood"); ledge(x-2,56,12,5,3,-1,"steel");
    }
    ledge(-1,0,203,5,0,3,"wood");
    lantern(62,54); lantern(137,54); pendant(33,12); pendant(164,12);
  }
}
