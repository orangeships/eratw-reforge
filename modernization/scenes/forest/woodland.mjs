import { strokes } from "../village/strokes.mjs";

// Each clearing has its own horizon, break in the canopy and winding trail.
const vistas = {
  501:[42,101,16,5], 503:[39,67,21,3], 506:[34,101,12,7], 507:[43,91,16,4],
  508:[39,103,16,5], 509:[33,87,11,6], 540:[44,124,21,4],
  520:[41,86,15,4], 529:[32,105,16,5],
};
const {abs,sin,cos,PI,sqrt,max,min}=Math;

export function woodland(id,kit) {
  const {put,text,fill,line,stamp,stroke,post,ledge,moon,windowSpan,
    grain,field,round,tone,blend,stars,oval,motes}=strokes(kit);
  const [horizon,mx,my,radius]=vistas[id];
  const autumn=id===506||id===509;
  const leaf=autumn?"oak":"leaf", bud=id===507?"violet":autumn?"red":"mint";
  const mid=autumn?"plum":"jade";

  // A bough is cut out in black. Group the leaves on the side facing
  // the clearing, leaving the space between the two contours quiet.
  function bough(x,y,w,h,lit,fern=false) {
    const dir=x<100?1:-1;
    for(let i=-round(w);i<=round(w);i++){
      const u=i/w,v=sqrt(max(0,1-u*u));
      const fold=cos(i*.63+x)*.12+sin(i*.33+y)*.18;
      const high=round(y-h*v*(.84+fold)), low=round(y+h*v*(.71-fold));
      const edge=(fern?high:low);
      const c=tone(fern?leaf:mid,lit*(.68+.39*u*dir+.16*cos(i*.53)));
      fill(x+i,high,1,low-high+1);
      const slope=(u>0)!==fern?"/":"\\";
      put(x+i,edge,abs(u)>.82?slope:fold>0?"'":"-",c);
      if(v>.66&&cos(i*.68+x)>.23) {
        put(x+i,edge+(fern?1:-1),sin(i*.68+x)>0?"/":"\\",tone(c,.81));
        if(fern&&cos(i*.68+x)>.96)put(x+i,edge-1,"*",bud,2);
      }
      if(abs(u)<.7)put(x+i,fern?low:high,"-",tone(c,.45));
    }
  }
  function grove(x,y,w,h,lit=1) {
    bough(x,y,w,h,lit);
    bough(x-w*.39,y+h*.39,w*.56,h*.6,lit);
    bough(x+w*.4,y+h*.41,w*.6,h*.72,lit);
  }
  function bracken(x,y,w,h) {
    bough(x,y,w,h,1,true);
    bough(x+w*.31,y+h*.32,w*.48,h*.56,.76,true);
  }
  // Behind the open path two successive darkening ridges lead to the treeline.
  stars(0,1,200,horizon-9,34);
  moon(mx,my,radius,id===501||id===507||id===520);
  for(const [a,b,w] of [[-43,3,27],[13,-2,24],[-29,7,15]]){
    const x=mx+a,y=my+b;
    text(x,y,"_".repeat(w),tone("steel",.6));
    text(x+round(w*.38),y-1,"-".repeat(round(w*.46)),tone("slate",.77));
  }
  for(let n=0;n<2;n++) for(let x=0;x<200;x++) {
    const rise=field(x/34,n,id)*8+field(x/7,n+5,id)*3;
    // A dip in the ridge preserves the moon's lower contour.
    const y=max(horizon-round(9-6*n+rise),my+radius+2-round(max(0,abs(x-mx)-2*radius)*.41));
    for(let j=y;j<=horizon;j++) {
      put(x,j,j===y?"-":" ",tone(n?"jade":"steel",n?.67:.71));
    }
  }
  // Overlapping tiers of firs. The outer tips keep their silhouette
  // against the farther, cooler boughs, leaving the trunks in shadow.
  function fir(x,y,height,distant) {
    const c=distant?"slate":"jade";
    const tier=max(4,round(height*.26));
    for(let j=0;j<height-2;j++) {
      const r=round(.27*j+.67*(j%tier)), b=y-height+j;
      fill(x-r,b,2*r+1,1);
      for(const d of [-1,1]){
        const light=d*(mx-x)>0?1.06:.66;
        const col=tone(c,light*(1-j/height*.35));
        put(x+d*r,b,d>0?"\\":"/",col);
        if(j%tier===tier-1)text(x+d*r-(d>0?2:0),b,"---",col);
      }
    }
    line(x,y-4,x,y,tone(c,.61));
  }
  for(let a=0;a<14;a++) {
    const x=a*15+round(grain(a,id)*7)-4;
    const y=horizon-round(grain(a,35)*6);
    if(abs(x-mx)>24)fir(x,y,round(7+grain(a,id)*8+abs(x-mx)*.046),true);
  }
  for(let a=0;a<9;a++) {
    const x=a*24+round(grain(a,id)*11)-4;
    const height=round(7+grain(a,id)*12+abs(x-mx)*.11);
    if(abs(x-mx)>21)fir(x,horizon+1,height,false);
  }
  for(let i=0;i<8;i++) {
    const x=round(grain(i,id+2)*167), y=horizon+round(grain(i,id)*26);
    text(x,y,"---_____---",tone(mid,.66));
  }

  function trail(ax,bx,bend,width,c="steel",fork=0) {
    for(let y=horizon;y<72;y++) {
      const v=(y-horizon)/(72-horizon);
      const center=ax+(bx-ax)*v+sin(v*PI*(fork?1:1.6))*bend;
      const r=2+width*v**1.36;
      fill(round(center-r),y,round(2*r)+1,1);
      const phase=PI*(fork?1:1.6);
      const slope=(bx-ax+phase*bend*cos(v*phase))/(72-horizon);
      for(const d of [-1,1]){
        if(d===fork&&v>.72)continue;
        const dx=slope+d*1.36*width*v**.36/(72-horizon);
        const x=round(center+d*r);
        const ink=tone(c,(d<0?1.15:.91)*(1-v*.14));
        const slopeMark=dx>.35?"\\":dx<-.35?"/":"|";
        if(abs(dx)>1.5){
          const w=round(abs(dx));
          text(x-round(w/2),y,"_".repeat(w),ink);
          put(x-round(w/2)+w,y,slopeMark,ink);
        }else put(x,y,slopeMark,ink);
        if(v>.42)put(x+3*d,y,slopeMark,tone(ink,.52));
      }
      if(y%4===0)text(round(center-r*.69),y,"-".repeat(round(r*1.4)),tone(c,.77-v*.19));
      if(y%4===1)text(round(center-r*.39),y,"-".repeat(round(r*.55)),tone(c,.5));
    }
  }
  function trunk(x,y,r,lean,light=1) {
    const dir=x<100?1:-1;
    const center=j=>x+lean*j/y+r*.36*sin(j*.13);
    for(let j=0;j<=y;j++) {
      const span=r*(1+1.7*Math.exp(-j*.34)-j/y*.26);
      const a=round(center(j)-span), b=round(center(j)+span);
      for(let i=a;i<=b;i++) {
        const u=dir*(i-center(j))/span;
        const edge=i===a||i===b;
        const k=.56+.58*Math.exp(-(((u-.67)/.37)**2));
        const grainLine=abs(u-.59-.09*cos(j*.37))<.51/span || r>10&&abs(u+.5+.1*sin(j*.26))<.55/span;
        const ch=edge||grainLine?"|":" ";
        put(i,y-j,ch,tone(blend("wood","steel",.45+.48*u),light*k*(edge?1.29:1)));
      }
    }
    for(const sign of [dir,-dir]) {
      const j=round(y*(dir===sign?.65:.47));
      const a=center(j),b=a+sign*r*2,c=b+sign*r*2.3;
      for(let dy=-2;dy<=2;dy++) stroke([[a,y-j+dy],[b,y-j-6+dy],[c,y-j-11+dy/2]],
        tone("steel",light*(dy===-2?.92:.39)),abs(dy)<2?" ":undefined);
      line(b,y-j-6,b+sign*5,y-j-19,tone("steel",light*.54));
      stroke([[a+sign*r*.63,y-j+4],[b-sign*r*.31,y-j-3],[b+sign*6,y-j-6]],
        tone("steel",light*.73));
      grove(c,y-j-14,18+r,6+r*.33,light);
      if(sign===dir) for(let n=0;n<2;n++) {
        const start=c-n*4*dir, length=round(5+grain(n,x)*14);
        for(let i=0;i<length;i++) {
          const xx=round(start+1.5*sin(i*.31+n));
          put(xx,y-j-10+i,"|","jade");
          if(i%3===0) put(xx+(i%2?1:-1),y-j-10+i,i%2?"\\":"/",leaf);
        }
      }
      for(let n=0;n<2;n++) {
        const off=r*sign*(.55+n*.48);
        stroke([[x+off*.44,y-r],[x+off,y-2],[x+off*1.7,y+1+n],[x+off*2.4,y+2+n]],
          tone("steel",(.43+.16*n)*light));
      }
    }
    grove(center(y-3),2,5*r,9,light);
    bracken(x-dir*r*1.3,y+2,round(r*2),5);
  }
  function woods(...locations) {
    for(const [x,y,r,a,l] of locations) trunk(x,y,r,a,l);
  }
  function lamp(x,y) {
    stamp(x-3,y-5,["  _^_  "," /===\\ "," |   | "," |   | "," +===+ ","   |   "],["wood","oak","wood"]);
    text(x-1,y-3,"(*)","light",1);
    text(x-1,y-2,"###","oak",1);
  }
  function signpost(x,y) {
    post(x,y-18,3,19,"wood");
    for(const [off,dy,w,d] of [[-9,15,23,1],[-14,11,21,-1]]) {
      ledge(x+off,y-dy,w,3,2,-1,"wood");
      text(x+off+3,y-dy+1,d>0?"-- . .   >>>":"<<<   .. --","light");
    }
    lamp(x+1,y-18);
  }
  function fence(x,y,dx,dy,n) {
    for(const h of [2,5]) {
      line(x,y-h,x+dx*n,y+dy*n-h,"wood","=");
      line(x,y-h+1,x+dx*n,y+dy*n-h+1,"bark","-");
    }
    for(let i=0;i<=n;i++) {
      const a=x+dx*i,b=y+dy*i;
      post(a,b-8,4,9,"wood");
      ledge(a-1,b-9,6,2,1,-1,"oak");
    }
  }
  function fungus(x,y,r,c) {
    const h=r*(.43+grain(x,y)*.25), lean=x%3===0?-.19:.16;
    for(let j=0;j<=r;j++) {
      const width=max(1,round(r*(.16+.1*cos(j/r*PI*1.6))));
      for(let i=-width;i<=width;i++)
        put(x+i+round(j*lean),y-j,i<0?"|":":",tone("mint",(.78-.29*i/width)*(.94-.55*j/r)));
    }
    // Project the lip as an ellipse. A narrow, shaded underside follows
    // the same curve, with the gills fanning out from the stem.
    const a=x+round(lean*r);
    for(let i=-r;i<=r;i++) {
      const u=i/r, arc=sqrt(1-u*u), top=-round(h*arc);
      const lip=round(r*.08*arc), foot=round(r*.28*arc);
      const row=y-r+round(i*lean*.67);
      for(let j=foot;j>lip;j--) {
        const ch=abs(u)<.25?"|":i<0?"/":"\\";
        put(a+i,row+j,ch,tone(c,.38+.26*arc-.1*u));
      }
      for(let j=top;j<=lip;j++) {
        const v=(j-lip)/(h+lip), fleck=grain(i,j,x)<.048;
        const value=.34+.38*arc-.24*u-.28*v;
        const col=j===lip?blend(c,"ice",.57):fleck?"pearl":tone(c,value);
        const ch=j===lip?"=":j===top?abs(u)<.66?"_":u<0?"/":"\\":fleck?"o":value>1?"#":value>.82?"+":value>.6?":":".";
        put(a+i,row+j,ch,col,fleck&&ch==="o"?2:0);
      }
    }
  }
  function flowers(x,y,w,count) {
    for(let i=0;i<count;i++) {
      const a=x+round(grain(i,x,id)*w),b=y+round(grain(i,y)*6),h=round(2+grain(x+i,y)*4);
      line(a,b,a+1,b-h,"jade");
      text(a-1,b-h,"><*<","red");
      put(a+1,b-h-1,"*","oak",2);
    }
  }
  function marker(x,y,w,h) {
    ledge(x-w-2,y-2,w*2+5,3,3,-2,"steel");
    ledge(x-w,y-h,w*2+1,h-2,2,-1,"steel");
    for(let j=1;j<h-3;j++) {
      fill(x-w+1,y-h+j,w*2-1,1);
      put(x-w+1,y-h+j,"|",tone("steel",.86-.32*j/h));
    }
    text(x-w,y-h,"_".repeat(w*2+1),"steel");
    for(let j=2;j<h-3;j+=2) put(x,y-h+j,"+","steel");
    text(x-w,y-3,"/".repeat(w+1),"pine");
  }
  function stream(top) {
    for(let y=top;y<72;y++) for(let x=0;x<200;x++) {
      const a=field(x/12,y,id), shine=abs(x-mx+sin(y*2.2)*4)<5+a*11;
      const c=shine?blend("slate","ice",a):blend("pine","cyan",a*.74);
      const crest=shine?a>.39:a>.72;
      put(x,y,crest?(a>.81?"~":"-"):" ",c,crest&&a>.78?3:0);
    }
  }

  function front() {
    // Looking back out from the hood of the porch. Its piers, braces
    // and angled rail cover the trees and the weather at their depths.
    const upper=id===529;
    if(upper) {
      stream(35);
      for(const [x,b,r] of [[6,48,36],[34,53,24],[166,53,27],[194,42,35]]) grove(x,b,r,11,1.2);
      for(const x of [39,161]) fir(x,50,33,false);
    } else {
      trail(76,121,13,33);
      woods([137,43,5,9,.66],[43,51,6,-8,.8],[178,57,7,-5]);
      fence(46,47,-12,4,3);
      signpost(79,54);
      for(const x of [38,145,175]) bracken(x,56,21,6);
    }
    for(let j=0;j<59;j++) windowSpan(0,j,200);
    fill(0,59,200,13);
    for(const y of [60,66])text(0,y,"-".repeat(200),"slate");
    for(let a=-90;a<300;a+=31) line(a,71,round(95+(a-95)*.54),59,"steel");
    for(let x=12;x<200;x+=14) {
      if(!upper&&x>80&&x<154) continue;
      post(x,45,4,14,"steel");
      ledge(x-1,48,6,2,0,0,"wood");
      ledge(x-1,55,6,2,0,0,"wood");
    }
    for(const y of [43,57]) {
      for(const [x,w] of upper?[[0,200]]:[[0,84],[152,48]]) {
        fill(x,y-1,w,4);
        text(x,y,"=".repeat(w),"steel");
        text(x,y+2,"-".repeat(w),"slate");
      }
    }
    if(!upper) for(let j=0;j<4;j++) {
      const x=84+j*2;
      fill(x,52+2*j,68-j*4,2);
      text(x,52+2*j,"=".repeat(68-j*4),"steel");
    }
    fill(0,0,200,6);
    ledge(0,4,200,4,0,1,"steel");
    for(const [x,d] of upper?[[18,1],[157,-1]]:[[28,1],[180,-1]]) {
      post(x,7,10,56,"steel");
      for(const y of [8,11,54,59]) ledge(x-2,y,14,3,1,-1,"wood");
      for(let j=0;j<4;j++)line(x+5,24+j,x+5+27*d,7+j,"slate",j===1||j===2?" ":undefined);
      const a=x+5+34*d;
      line(a,8,a,15,"wood");
      lamp(a,20);
    }
    if(upper) {
      for(const x of [5,177]) {
        bracken(x,48,19,7);
        ledge(x-17,51,36,9,-2,-3,"wood");
      }
    }
  }

  switch(id) {
    case 501:
      trail(100,94,24,34);
      woods([60,44,4,-9,.68],[151,46,5,12,.75],[34,54,8,-9],[178,61,10,-9]);
      fence(146,52,16,4,4);
      fence(66,51,-17,5,4);
      signpost(63,53);
      for(const [x,y,r] of [[10,66,20],[49,65,17],[155,65,20],[190,66,17]]) bracken(x,y,r,6);
      for(const x of [26,53,177]) fungus(x,67,5,"cyan");
      break;
    case 503:
      trail(65,114,-11,32,"steel",1);
      trail(163,114,11,32,"steel",-1);
      woods([87,41,5,14,.65],[136,40,4,-3,.7],[113,48,7,-9],[16,62,10,6],[190,66,8,-4]);
      signpost(104,49);
      bracken(122,50,20,4);
      bracken(61,65,25,7);
      marker(40,60,4,9);
      break;
    case 506:
      trail(113,47,20,26,"slate");
      woods([17,44,6,-4,.69],[187,51,9,-3]);
      for(const args of [[58,39,4,11],[73,42,4,14],[155,44,5,11],[147,47,6,16],
        [36,52,6,17],[125,56,7,19],[168,58,7,20],[9,66,7,21]]) marker(...args);
      flowers(13,52,46,20);
      flowers(113,58,81,29);
      flowers(139,46,40,10);
      lamp(102,55);
      break;
    case 507:
      stream(47);
      woods([52,46,6,-3,.74],[139,47,7,-8,.77],[24,59,9,-7],[180,61,10,6]);
      for(const x of [20,50,77,126,159,186]) bracken(x,50,16,4);
      for(const [a,b,r,c] of [[59,49,7,"mint"],[80,48,5,"violet"],[127,50,11,"violet"],
        [145,52,5,"cyan"],[31,61,14,"cyan"],[48,63,9,"violet"],[156,66,12,"mint"],[178,67,15,"violet"]])
        fungus(a,b,r,c);
      bracken(19,69,37,7); bracken(177,70,41,6);
      for(const x of [16,48,58,135,161,181]) fungus(x,70,5,"violet");
      break;
    case 508: {
      woods([43,45,6,-5,.78],[159,45,6,9,.8],[17,56,9,-9],[193,60,10,-9]);
      for(const a of [51,48,37]) oval(100,52,a,round(a*.24),a===48?"violet":"jade","-");
      const point=i=>[100+round(38*sin(i*2*PI/5)),52-round(9*cos(i*2*PI/5))];
      for(let i=0;i<5;i++) {
        line(...point(i),...point(i+2),"cyan");
        const [x,y]=point(i);
        oval(x,y,4,1,"ice","o",false,1);
      }
      for(const [x,y] of [[65,43],[99,39],[134,43],[43,54],[157,54],[61,65],[136,66]]) {
        marker(x,y,3,7);
        lamp(x,y-8);
      }
      bracken(20,66,19,5); bracken(183,67,24,7);
      break;
    }
    case 509:
      trail(98,136,-29,31,"wood");
      woods([168,42,6,4,.83],[22,52,7,-7]);
      fence(58,44,-18,6,4);
      fence(127,38,16,4,5);
      for(const args of [[0,59,65,28],[21,49,30,13],[117,47,72,18],[161,61,36,21],[129,40,34,8]]) flowers(...args);
      for(const [x,y] of [[122,40],[53,52],[169,59]]) {
        post(x-1,y-7,3,8,"bark"); lamp(x,y-7);
      }
      break;
    case 520: case 529:
      front();
      break;
    case 540:
      trail(85,130,-17,25);
      woods([32,46,6,-7,.71],[138,46,5,2,.69],[185,59,8,6],[87,55,24,-7]);
      // A staircase wrapped round the trunk. The door sits well above
      // the large roots, at the end of a short landing.
      fill(74,23,17,15);
      post(74,24,3,14,"wood"); post(88,24,3,14,"wood");
      ledge(73,22,19,3,2,-2,"wood");
      for(let j=0;j<3;j++) text(78,26+j,"####-####","light",1);
      post(77,30,11,8,"bark"); put(86,33,"o","oak");
      ledge(52,38,61,3,4,-2,"wood");
      for(let i=0;i<11;i++) {
        const x=94+i*3, y=41+i*2;
        ledge(x,y,19,2,2,-1,"wood");
        if(i%2===0) post(x+17,y-6,2,7,"oak");
      }
      line(111,35,141,55,"oak");
      lamp(62,37); lamp(102,37);
      for(const [x,y,r] of [[22,61,25],[51,57,21],[81,61,18],[176,65,27]]) bracken(x,y,r,7);
      break;
  }
  if(id!==520 && id!==529) {
    // Small fixed points provide firefly motion in still gaps between trees.
    for(let i=0;i<19;i++) {
      const x=round(10+grain(i,id)*178),y=round(18+grain(i,id+23)*38);
      if(" .".includes(kit.g.c[y*200+x])) put(x,y,"*",autumn?"oak":"mint",2);
    }
    motes(9,autumn?"oak":"mint",".+'",-.046);
  }
}
