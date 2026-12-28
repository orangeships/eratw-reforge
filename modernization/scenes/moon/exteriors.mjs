import {orchard} from "./peach.mjs";
import {sky} from "./sky.mjs";
const {round:r,abs,min,max,sin,cos,sqrt,PI,pow,exp}=Math;
export function exterior(n,k){
  const {put:p,text:s,fill,stamp:d,stroke:u,line:l,grain:g,field:f,tone:t,blend:m,windowSpan}=k;
  const {tree}=orchard(k);
  const {stars,earth,clouds,ridge,water,mirror,roof,tower,horizon,lantern,stone}=sky(k);
  function parapet(a,b,y,w=22){
    const cap=t("steel",.91);
    for(const i of [y-9,y-4]){
      s(a,i,"_".repeat(b-a),"steel");
      s(a,i+1,"=".repeat(b-a),i===y-9?"tide":"deep");
      s(a,i+2,"-".repeat(b-a),"night");
    }
    for(let x=a+5;x<b;x+=w){
      fill(x-2,y-11,5,13,"|","night");
      l(x-1,y-11,x-1,y+1,cap);l(x+2,y-10,x+2,y+1,"slate");
      d(x-3,y-15,["   o   ","  ( )  "," ( : ) ","  '='  ","[=====]"," '---' "],["light","oak","brass","oak","steel","slate"]);
      s(x-3,y-1,"[=---=]","steel");s(x-4,y,"[_______]","slate");
    }
  }
  function hall(cx,y,w,h,light=1,bays=5){
    const left=cx-w,mw=w*2+1;
    fill(left,y-h+1,mw,h);
    for(let j=0;j<=h-3;j++){
      const row=y-h+j+1;
      for(let i=0;i<mw;i++){
        const q=(i/(mw-1))*bays,ix=Math.floor(q),z=(q-ix)*(mw-1)/bays;
        const pole=z<1.5||mw-1-i<2,bar=j%4===0||r(z)%5===1;
        const lit=!pole&&!bar&&ix!==r(bays/2-.5)&&j>0;
        const ch=j===0?"=":pole?"|":bar?j%4===0?"-":"|":lit?"#":".";
        const v=(.46+.31*sin(PI*j/h)+.18*cos(ix*4))*light;
        p(left+i,row,ch,t(pole?"wood":lit?m("oak","light",.55*sin(PI*j/h)):"bark",pole?light:lit?v:light*.85),lit&&g(i,j)<.13?1:0);
      }
    }
    s(left-1,y-1,"=".repeat(mw+2),t("steel",light));
    s(left-1,y,"-".repeat(mw+2),t("tide",light));
    for(let x=left+2;x<left+mw-2;x+=9)p(x,y,"#",t("steel",light*.85));
  }
  function palace(cx,y,w,n,scale=1){
    let foot=y;
    for(let lvl=0;lvl<n;lvl++){
      const a=w-lvl*5,h=r(a*.19)+4,rise=r(a*.21)+2;
      hall(cx,foot,a-4,h,scale,lvl===0?5:3);
      roof(cx,foot-h-rise-2,r(a*.47),a,rise,scale);
      if(lvl===0&&a>=24)d(cx-10,foot-h-7,[
        "       .-===-.       ",
        "    .-'   o   '-.    ",
        "  .'  .-' + '-.  '.  ",
        " /  .'   ( )   '.  \\ ",
        "/__/_____________\\__\\"
      ],["ice","steel","celadon","brass","steel"]);
      foot-=h+rise+1;
    }
    l(cx,foot-6,cx,foot-2,"wood");
    d(cx-2,foot-7,["  o  ","  |  ","--+--","  o  "],["light","oak","wood","brass"]);
  }
  function bridge(x,y,w,h,c="steel"){
    let prev;
    for(let j=0;j<=w;j++){
      const a=x+j,v=2*j/w-1,drop=r(h*(1-v*v));
      const thickness=r(min(11,3.3+pow(abs(v),4)*9)),b=y-drop;
      fill(a,b,1,min(y-b+1,thickness));
      p(a,b,"_",c);p(a,b-1,"-","slate");
      if(abs(v)<.8)p(a,b+thickness-1,r(1.7*abs(v))===0?"_":v<0?"/":"\\","tide");
      if(prev){
        l(a-1,prev-3,a,b-3,"brass");
        p(a-1,prev-3,"-","brass");
        l(a-1,prev,a,b,"steel");
      }
      prev=b;
      if(j%6===0||j===w){
        l(a,b-4,a,b,"wood");
        p(a,b-5,"o","oak");
      }
    }
  }
  function paving(vx,vy,y,broad=1){
    for(let j=y;j<72;j++){
      const z=(j-vy)/(y-vy);
      for(let x=0;x<200;x++){
        const a=(x-vx)/z,span=11*broad;
        const edge=abs(a-r(a/span)*span)<.38/z;
        const b=60/(j-vy),joint=Math.floor(b)!==Math.floor(60/(j-vy+1));
        const grain=f(a*.25,j*.9,63);
        const ch=edge?abs(x-vx)<18?"|":x<vx?"/":"\\":joint?"-":grain>.73?".":" ";
        p(x,j,ch,t("tide",(edge||joint?.9:.73)*(.47+min(1,z*.18))));
      }
    }
  }
  function shop(vx,vy,b,side,depth,ink){
    // Each facade has three bays. They share one vanishing point with the street.
    const x=d=>vx+side*d,top=q=>vy-r(q*.32),bottom=q=>vy+r(q*.34);
    const gaps=[depth,r(depth*.63),r(depth*.4),b];
    for(let j=depth;j>=b;j--){
      const a=x(j),lo=bottom(j),hi=top(j),ht=lo-hi;
      fill(a,hi,1,ht);
      const delta=min(...gaps.map(v=>abs(v-j)));
      const pane=(j>depth*.47||side===1)&&delta>j*.054;
      for(let z=hi;z<=lo;z++){
        const v=(z-hi)/ht,spare=(1-v)*j,edge=delta<=j*.026,post=edge||delta<2;
        const wall=g(r(j/4),b,4)<.26||j<depth*.35;
        const seam=v<.11||v>.88||abs(v-.39)<.017;
        const slat=(r(79*Math.log(j)))%6===0;
        const shade=wall&&v>.39;
        const bar=slat||seam||delta<j*.07;
        const warm=side===-1&&v>.41&&j<depth*.89||side===1&&v<.37&&j<depth*.73;
        const lit=!bar&&pane&&!shade&&warm;
        const ch=post?"|":seam?v>.91?"=":"-":bar?"|":lit?v>.79||v<.21?":":v>.6?"*":"#":shade?j%6===0?"|":" ":v>.57?":":".";
        const c=post?"wood":seam||bar?ink:lit?m("oak","light",.23+sin(v*PI)*.21):shade?"slate":"celadon";
        p(a,z,ch,t(c,(lit?.81:post?.86:.7)*(.6+.4*j/depth)*(seam?.78:1)),lit&&g(a,z)<.04?6:0);
      }
      for(let z=0;z<.17*j;z++){
        const rim=r(.17*j),ch=z===0?"=":z===1?"-":j%4===0?"|":j%2===0?":":"'";
        p(a,hi-z,ch,t(z===0?"ice":"steel",.43+z/rim*.5));
      }
    }
    for(let i=0;i<gaps.length-1;i++){
      const a=gaps[i],c=gaps[i+1];
      l(x(a),top(a),x(c),top(c),"celadon");
      l(x(a),bottom(a),x(c),bottom(c),"steel");
      l(x(a),bottom(a)+2,x(c),bottom(c)+2,"slate");
      const d=r(a*.82);
      s(x(d)-3,top(d)+1,"=======","wood");
      lantern(x(d)-side*3,top(d)+3,max(2,r(a*.05)),2);
    }
  }
  function bunny(cx,y,c="pearl"){
    d(cx-5,y-8,["  /|  /|   "," ( | / |   ","  \\|/_/    "," /    \\    ","( o  o )   "," \\    /\\o  "," ( Y   )   ","(__)___)   "],[c,c,c,c,c,c,"steel","ice"]);
  }
  function bowl(cx,y,w,h,c="steel"){
    for(let j=-h;j<=h;j++){
      const span=r(w*sqrt(1-(j/(h+.44))**2));
      const last=r(w*sqrt(1-((abs(j)+1)/(h+.44))**2));
      const thickness=abs(j)<h?max(1,span-last):span+1;
      for(let i=-span;i<=span;i++){
        const rim=abs(i)>span-thickness;
        const fwd=j>0;
        const ch=rim?thickness>=2?"-":i<0?"(":")":f(i/5,j,34)>.56?"~":" ";
        p(cx+i,y+j,ch,rim?t(c,fwd?1:.64):"celadon",!rim&&ch==="~"&&g(i,j)<.2?3:0);
      }
    }
  }
  function pillar(x,y,b,w=6){
    for(let i=0;i<w;i++)for(let j=y;j<=b;j++){
      const joint=j===b-5||j===b-2||j===y+5;
      p(x+i,j,joint?"=":i===0||i===w-1?"|":i<3?":":".",joint?"brass":t("celadon",.29+.6*exp(-((i-1)**2)/3)));
    }
    s(x-2,b-1,"["+"=".repeat(w+2)+"]","steel");s(x-3,b,"["+"_".repeat(w+4)+"]","slate");
    s(x-3,y,"["+"=".repeat(w+4)+"]","brass");s(x-2,y+1,"["+"-".repeat(w+2)+"]","jade");
  }
  function panels(x,y,w,h,dir){
    const rate=dir<0?1:-1;
    for(let j=0;j<h;j++){
      for(let i=0;i<w;i++){
        const frame=j<3||j>=h-3||i<3||i>=w-3,boss=(j===4||j===h-5)&&i%7===2;
        const q=(i%Math.ceil(w/4))===0;
        const ch=frame?j===0||j===h-1?"=":i<3||i>=w-3?"|":"-":boss?"o":q?"|":i%3===0?"'":" ";
        p(x+i,y+j,ch,boss?"oak":frame?"steel":t("jade",.34+.4*(1-(dir<0?i:w-i)/w)));
      }
    }
    const a=x+r((w-1)*(dir<0?.75:.25));
    d(a-3,y+r(h*.4),[" .---. ","(  +  )"," 'o-o' "," (   ) ","  '-'  "],["brass","oak","brass","oak","wood"]);
  }
  function steps(cx,y,w,n){
    for(let j=0;j<n;j++){
      const a=cx-w-j*3,b=w*2+6*j;
      s(a,y+2*j,"_".repeat(b),"steel");
      s(a,y+2*j+1,"["+"-".repeat(b-2)+"]",t("slate",.89));
    }
  }
  function stones(cx,y,dir){
    for(let j=0;j<6;j++){
      const x=r(cx+dir*(j*4+j*j*.93)),z=y+r(1.3*j+j*j*.48),w=6+j*2;
      s(x-(w>>1),z,"."+"-".repeat(w-2)+".","slate");
      s(x-(w>>1),z+1,"("+"_".repeat(w-2)+")","steel");
    }
  }
  function pond(a,y,b,h,moonX,axis){
    const inside=(x,j)=>((x-a)/b)**2+((y-j)/h)**2<1;
    for(let j=-h;j<=h;j++){
      const span=r(b*sqrt(1-(j/(h+.17))**2));
      const hi=r(b*sqrt(1-(min(h,abs(j)+1)/(h+.17))**2));
      for(let i=-span;i<=span;i++){
        const edge=abs(i)>=span-max(1,span-hi)||abs(j)===h;
        const x=a+i,z=y+j,q=f(x/7,z*2,21);
        const glint=abs(x-moonX+2*sin(j*1.8))<3+q*8&&q>.36;
        const ch=edge?abs(j)<h*.41?i<0?"(":")":"-":glint?"=":q>.66?"~":q>.52?"-":" ";
        p(x,z,ch,edge?"slate":glint?m("celadon","ice",q):"tide",!edge&&q>.62&&x%5===0?3:0);
      }
    }
    mirror(axis,max(0,a-b),min(199,a+b),24,.62,(x,j)=>inside(x,j)&&abs(x-moonX)>7);
  }
  function gardenLamp(x,y,stoneTone="steel"){
    d(x-8,y-20,[
      "        o        ","       /_\\       ","        |        ",
      "      .-^-.      ","   .-'  |  '-.   ","_.'___________'._",
      "  '-._______.-'  ","    |   |   |    ","    |   |   |    ","    |   |   |    ",
      "   [=========]   ","    '-------'    ","      | : |      ","      | : |      ",
      "      | : |      ","      | : |      ","     /_____\\     ","    /       \\    ",
      "  _/_________\\_  "," [_____________] "
    ],[stoneTone,"steel","brass",stoneTone,"slate",stoneTone,"slate","steel","steel","steel",stoneTone,"tide","slate","slate","slate","slate","steel","slate","steel","slate"]);
    for(const a of [x-3,x+1])for(let j=7;j<10;j++)s(a,y-20+j,"###","oak",1);
  }
  switch(n){
    case 1:{
      // A low crossing through the dream. Walkway vanishes at (116,31).
      const vx=116,hy=31;
      stars(51,135,3);earth(53,13,6);
      clouds(10,26,76,"slate",22);clouds(118,17,72,"slate",13);
      horizon(36,[[18,9,1],[40,6,2],[76,10,2],[93,6,3],[139,7,2],[154,9,3],[184,8,1]]);
      tower(vx,34,12,3,1);
      for(const [x,y,w,c] of [[9,33,69,"slate"],[121,36,86,"slate"],[-26,43,149,"steel"],[130,48,79,"steel"],[-15,55,81,"tide"],[151,65,93,"tide"]])clouds(x,y,w,c,y);
      // Lift at the centre against the clouds; far planks compress to a silver edge.
      const bed=j=>[vx-r(j*.57)+r(3*sin(j*.077)),r(6+j*.99+.012*j*j),hy+j];
      for(let j=2;j<=40;j++){
        const [a,w,y]=bed(j),groove=[2,3,5,8,12,18,27,39].includes(j);
        for(let i=-w;i<=w;i++){
          const rim=abs(i)>w-3;
          const mark=f((i+w)*.061,j*3,12)>.66;
          const ch=abs(i)===w?i<0?"/":"|":rim?":":groove?"-":abs(i)<2?"'":mark?".":" ";
          p(a+i,y,ch,t(rim?"steel":groove?"celadon":"slate",rim?1.08:groove?.75:.64));
        }
      }
      for(const side of [-1,1]){
        let prev;
        for(const j of [3,6,11,18,26,37]){
          const [a,w,y]=bed(j),x=a+side*w,h=r(1.6+.26*j),m=r(1+j*.062);
          fill(x-m,y-h,2*m+1,h+1,"|","deep");
          l(x-m,y-h,x-m,y,"celadon");
          s(x-m-1,y-h-1,"=".repeat(2*m+3),"steel");
          s(x-m-1,y,"_".repeat(2*m+3),"steel");
          if(prev){
            l(prev.x,prev.y,x,y-h+2,"steel");l(prev.x,prev.y+1,x,y-h+3,"tide");
          }
          prev={x,y:y-h+2};
          if(j===18||j===37){
            const q=r(j*.087);
            fill(x-q,y-h-2*q-1,q*2+1,q*2,"#","oak",1);
            s(x-q-1,y-h-2*q-2,"["+"=".repeat(q*2+1)+"]","steel");
            s(x-q,y-h-2*q-3,"_".repeat(q*2+1),"ice");
            for(const u of [-1,1])l(x+u*q,y-h-2*q-1,x+u*q,y-h-2,"brass");
          }
        }
      }
      for(const [x,y,a] of [[22,14,3],[80,8,2],[169,26,3],[186,11,4],[147,51,2],[20,47,2]]){
        l(x-a,y,x+a,y,"steel");l(x,y-r(a*.56),x,y+r(a*.56),"steel");p(x,y,"+","light",2);
      }
      break;
    }
    case 2:{
      // The panorama is anchored on the bay below the two-tiered archive.
      stars(34,83);earth(151,14,8,-1);
      clouds(119,23,81,"tide",41);
      horizon(46,[[8,10,4],[29,11,3],[50,7,4],[105,7,4],[127,10,2],[144,6,2],[186,12,2],[199,9,4]],.65);
      water(47,[[150,5,"cyan",.76],[76,12,"oak",.76],[34,5,"wood",.56]]);
      hall(76,45,58,10,.73,11);
      roof(39,28,10,21,6,.78);roof(110,28,10,21,6,.78);
      palace(76,45,30,2);
      s(15,46,"=".repeat(122),"steel");
      s(17,47,"_".repeat(118),"slate");
      bridge(126,47,63,7);
      mirror(48,4,194,22,.62);
      parapet(-6,44,73,27);parapet(152,212,73,28);
      break;
    }
    case 3:{
      // The ears above the awning and the rice-cake skewers point to opposite stalls.
      stars(33,66);horizon(39,[[81,7,2],[108,12,3],[132,6,2],[156,8,3]]);
      paving(108,31,39,.88);
      shop(108,31,21,1,99,"jade");shop(108,31,24,-1,114,"bark");
      // A white hare cut into a split indigo shop curtain.
      const w=28;
      for(let i=0;i<w;i++){
        const h=r(22+(w-i)*.17);
        for(let j=0;j<h;j++){
          const hem=j===h-2||j===1;
          p(15+i,13+j+(i>>2),hem?"-":i===0||i===w-1?"|":i%7===0?":":i%6>=4?"'":" ",hem?"celadon":i===0||i===w-1?"steel":"ink");
        }
      }
      u([[13,12],[44,19],[45,19]],"oak");
      bunny(29,32,"snow");
      // Two storefront steps.
      for(const [x,y,w] of [[0,63,20],[2,64,23],[169,59,35],[165,61,35]]){
        s(x,y,"_".repeat(w),"steel");s(x,y+1,"=".repeat(w),"tide");
      }
      // Project the sweets stall into the street; give it an opaque awning and sill.
      d(134,36,[
        "     _____________________ ",
        "    /   :   |   :   |   / |",
        "   /____|___|___|___|__/  |",
        "  [====================]  |",
        "   |                  |   |",
      ],["steel","slate","celadon","steel","wood"]);
      fill(137,41,21,10);
      for(const x of [137,156]){
        l(x,40,x,57,"wood");l(x+1,40,x+1,57,"bark");
      }
      s(136,50,"[=====================]","brass");
      for(let y=51;y<56;y++)s(138,y,y===55?"|_________________|":"|: .  .   .   . : |","wood");
      for(let i=0;i<3;i++){
        const x=142+i*5;
        l(x,49,x,41,"steel");for(let j=0;j<3;j++)s(x-1,42+j*2,"(*)",["mint","pearl","oak"][j]);
      }
      break;
    }
    case 4:{
      stars(32,73);clouds(17,17,44,"tide",32);
      horizon(40,[[5,13,3],[28,9,2],[56,7,2],[115,10,2],[145,12,3],[169,7,2],[194,15,4]],.71);
      paving(92,28,41,1.32);
      for(const [a,b] of [[0,41],[120,199]]){s(a,40,"-".repeat(b-a),"tide");s(a,41,"=".repeat(b-a),"slate");}
      bowl(81,56,49,8,"slate");bowl(81,55,49,8,"slate");bowl(81,54,49,8,"tide");bowl(81,53,48,8);
      // Lantern fountain. The upper course catches each arc against the sky.
      for(let j=0;j<=23;j++){
        const w=r(4+6*exp(-j*.28)+10*exp(-(23-j)*.43));
        for(let i=-w;i<=w;i++)p(81+i,29+j,abs(i)===w?"|":j===1||j===22?"=":i<0&&i%2===0?":":" ",t("steel",.81-.4*i/w));
      }
      s(65,52,"[_______________________________]","steel");
      for(const side of [-1,1])for(const y of [30,37]){
        let prior;
        const distance=y===30?32:21;
        for(let j=0;j<=distance;j++){
          const q=j/distance,h=r(y+q*(53-y)-sin(q*PI)*11);
          const x=81+side*(j+5);
          if(prior && h-prior>1)l(x,prior+1,x,h-1,"steel","|");
          prior=h;
          p(x,h,q<.25?"-":side<0?"/":"\\",q<.62?"ice":"celadon",j%3===1?5:0);
          if(j>distance*.51)p(x+side,h+1,j%3?":":".","steel",5);
        }
        s(81+side*(distance+5)-3,54,"~-=+=-~","ice",3);
      }
      bowl(81,37,14,2,"tide");bowl(81,29,11,2,"tide");
      bowl(81,36,14,2,"celadon");bowl(81,28,11,2,"steel");
      // Crescent finial on the lit bronze plinth.
      for(let j=-8;j<=8;j++){
        const w=r(1.66*sqrt(67-j*j));
        for(let i=-w;i<=w;i++){
          if(((i-9)/1.66)**2+(j+2)**2<68)continue;
          p(81+i,17+j,abs(i)===w?"(":abs(j)===8?"-":i%3===0?"*":"#",m("brass","light",.53-i/19));
        }
      }
      s(77,26,"====o====","brass");
      s(77,25,"[=======]","oak");
      for(const x of [21,155]){
        fill(x-1,21,3,28,"|","tide");
        l(x,21,x,48,"steel");
        s(x-4,49,"[_______]","steel");s(x-6,50,"[===========]","slate");
        s(x-7,21,"_".repeat(15),"steel");
        lantern(x,13,6,0);
      }
      break;
    }
    case 14:{
      stars(29,76);earth(102,14,4);
      ridge(40,19,"slate",33);
      tower(108,39,7,2,.63);
      for(const [x,w,dir] of [[9,.41,1],[62,.42,-1],[82,.29,-1],[141,.32,1],[161,.51,1]]){
        tree(x,40,w,dir,.42,false,1);
      }
      for(let j=39;j<72;j++){
        const z=j-39,a=106+sin(z*.155+1)*(.54*z+4),b=5+z*1.33;
        for(let i=0;i<200;i++){
          const q=f(i/8,j/2.7,39),v=abs(i-a)-b;
          if(v<0){
            const c=t("steel",.39+.46*q);
            const path=(j===41||j===45||j===51||j===62);
            p(i,j,path?"_":q>.71?"-":" ",c);
          }else if(q>.61||v<2){
            const c=m("pine","leaf",.49*q);
            p(i,j,v<1?i>a?"\\":"/":q>.75?"'":".",t(c,.79-z*.008));
          }
        }
      }
      tree(174,50,.66,-1,.67,false,1);
      tree(25,63,1,1,1,true);
      for(const [x,y,w,h] of [[8,66,27,9],[25,67,19,6],[173,54,12,5],[188,58,26,9],[146,65,18,6]])stone(x,y,w,h,"pine",2);
      for(let i=0;i<94;i++){
        const x=r(g(i,131)*199),y=48+r(g(i,58)*23);
        if(abs(x-104)<28&&g(x,y)<.75)continue;
        p(x,y,g(x,y)>.7?"*":"'","plum");
      }
      k.motes(13,"rose",".'*,",.22);
      break;
    }
    case 15:{
      stars(30,76,99);earth(138,14,8);
      clouds(-13,22,96,"slate",14);
      ridge(36,7,"slate",16);
      tower(45,36,11,2,.57);
      water(37,[[138,6,"ice",.95],[48,5,"brass",.43]]);
      for(let x=0;x<200;x++){
        const shore=r(42+pow(x/200,1.18)*31+1.6*sin(x*.069)+f(x/13,13,45)*1.65);
        for(let y=shore-4;y<72;y++){
          const v=y-shore,noise=f(x/5,y/3,31);
          if(v<-1&&noise<.54)continue;
          const ch=v===0?"~":v===-1?noise>.48?"=":"-":v<0?"-":v===1||v===2&&noise>.67?".":noise>.71&&(x+2*y)%9<3?"'":" ";
          const c=v<=0?t("ice",.96-.17*abs(v)):v<4?"steel":"wood";
          p(x,y,ch,c,v<1&&x%4===0?3:0);
        }
      }
      for(const [x,y,w,h] of [[7,48,24,11],[25,51,25,8],[11,55,35,10],[53,55,22,6],[36,56,18,4]])stone(x,y,w,h,"tide",-3);
      // An empty skiff left above the wash; the oar rests across the gunwale.
      for(let i=0;i<=54;i++){
        const x=47+i,v=abs(2*i/54-1),y=58-r(4*v*v),z=65-r(10*v**3);
        const b=y-r(5*(1-v*v)) -1;
        for(let j=b;j<=z;j++){
          const ch=j===b||j===y||j===z?"_":j===y+1?"=":j<y?(i===19||i===33?"|":" "):(j-y)%3===0?"-":i%11===0?":":" ";
          p(x,j,ch,t(j===b||j===y?"oak":"wood",j===y?1:j===b?.73:j>y?.58:.47));
        }
      }
      u([[47,53],[51,58],[60,63],[73,65],[87,63],[97,58],[101,53]],"wood");
      l(70,51,95,68,"steel");l(90,66,94,69,"brass");l(92,65,96,68,"wood");
      s(68,51,"[---]","steel");
      for(const [x,y] of [[10,60],[17,62],[27,61],[34,63],[43,62],[50,64]])s(x,y,"(._)","bark");
      for(const [x,y] of [[28,65],[109,67]])d(x,y,[" .---. ","(\\ | /)"," '---' "],["steel","pearl","wood"]);
      break;
    }
    case 16:{
      stars(28,89,12);clouds(106,19,73,"steel",23);
      horizon(33,[[20,10,2],[38,8,3],[56,6,2]],.54);
      water(34,[[50,5,"wood",.49],[153,4,"light",.73]]);
      // Sloping headlands carve a fork from the water.
      for(let x=0;x<200;x++){
        const d=abs(x-107),a=x<107?61:53;
        if(d<a)continue;
        const low=r((d-a)*.35+34+sin(d*.19)*2.3);
        const high=r(31-(d-a)*.42+sin(d*.23)*2.4+f(x/7,1,11)*4);
        for(let j=high;j<low;j++){
          const q=f(x/11,j/9,4);
          p(x,j,j===high?"_":j>=low-2?"-":q>.64?x%3===0?"|":":":q>.39?".":" ",t(j===high?"steel":j===low-1?"celadon":"pine",.54+.65*q));
        }
      }
      for(const [x,y,w,h] of [[14,50,38,13],[33,48,25,7],[180,48,32,10],[197,50,25,16]])stone(x,y,w,h,"tide",-2);
      // A small fishing quay and a marker light on the opposite bank.
      for(let j=0;j<10;j++)s(152-r(j*.52),34+j,"|"+":".repeat(7+j)+"|","slate");
      s(144,44,"[=====================]","steel");
      s(147,33,"["+"=".repeat(17)+"]","steel");
      fill(150,27,12,6,"#","oak",1);l(156,27,156,32,"wood");
      roof(156,22,3,9,3,.83);
      mirror(44,142,164,22,.46);
      stone(165,46,20,7,"slate",3);stone(145,47,14,5,"slate",-2);
      for(let j=0;j<19;j++){
        const x=54-r(j*2.42),w=27+r(2*j);
        const seam=[0,2,5,9,14,18].includes(j);
        for(let i=0;i<w;i++)p(x+i,j+53,i===0?"/":i===w-1?"|":seam?"-":f(i/13,j,1)>.56?"'":" ",t("wood",seam?.79:.53));
      }
      for(const [x,y,h,w] of [[53,55,7,5],[80,55,7,5],[37,63,10,7],[77,63,10,7],[10,70,12,9]]){
        fill(x,y-h,w,h,"|","bark");
        s(x-1,y-h,"("+"=".repeat(w)+")","oak");s(x,y,"_".repeat(w),"wood");
      }
      let last;
      for(let x=13;x<=56;x++){
        const y=r(x<40?61+4*sin((x-13)*PI/27)-4*(x-13)/27:57+3*sin((x-40)*PI/16)-6*(x-40)/16);
        if(last)p(x,y,"8",t("wood",.84));last=y;
      }
      break;
    }
    case 20:{
      // Stand just under the outer eaves. See the open bronze leaves of the inner gate.
      stars(32,92);clouds(119,18,85);
      horizon(44,[[7,15,2],[32,9,3],[94,10,3],[123,8,3],[187,14,2]],.65);
      tree(156,47,.56,1,.62,false,1);tree(30,47,.57,-1,.48);
      paving(94,34,45,1.54);
      for(const x of [-8,146]){
        for(let j=0;j<15;j++)s(x,34+j,((j%4===0?"-":".").repeat(59)),t("tide",1-j*.033));
        s(x,49,"=".repeat(59),"steel");s(x,33,"_".repeat(59),"celadon");
        roof(x+29,27,19,34,4,.68);
      }
      roof(94,11,34,65,13,1.04);
      d(82,16,[
        "          .---.          ","       .-'  o  '-.       ","    .-'   .---.   '-.    ",
        "  .'   .-'  *  '-.   '.  "," /  .-'   (   )   '-.  \\ ","/.-'_______'-'_______'-.\\",
      ],["ice","brass","steel","brass","steel","celadon"]);
      for(let j=0;j<4;j++)s(34,25+j,(j===0?"=":j===2?"-":":").repeat(121),j===0?"steel":j===2?"brass":"slate");
      for(const a of [40,73,110,143])pillar(a,28,52,6);
      panels(46,29,27,21,-1);panels(116,29,27,21,1);
      s(38,51,"=".repeat(115),"steel");steps(94,52,39,4);
      for(const a of [37,152])lantern(a,33,5,6);
      for(let j=6;j<63;j++)windowSpan(0,j,200);
      // The eaves and posts nearest the viewer are sheltered.
      for(let j=0;j<7;j++){
        s(0,j,(j===3?"=":j===6?"_":".").repeat(200),j===6?"steel":j===3?"tide":"deep");
      }
      for(let x=2;x<200;x+=13)s(x,5,"[_]","slate");
      for(const x of [7,183])pillar(x,6,66,10);
      for(let j=65;j<72;j++)s(0,j,(j===65?"_":j===66?"=":j===69?"-":" ").repeat(200),j===65?"steel":"tide");
      break;
    }
    case 35:{
      stars(35,103,66);earth(130,12,6,-1);
      clouds(108,22,83,"tide",19);ridge(42,15,"slate",64);
      tower(119,42,8,2,.49);
      for(const x of [26,107]){
        hall(x,45,20,10,.68);
        roof(x,28,10,23,5,.73);
      }
      tree(171,44,.29,1,.47,false,1);
      palace(71,45,32,1);
      steps(71,45,10,2);
      for(let j=46;j<72;j++)for(let i=0;i<200;i++){
        const q=f(i/10,j/3,32);
        if(q>.56&&g(i,j)>.52&&abs(i-71)>17)p(i,j,q>.76?"'":".",m("pine","leaf",(q-.6)*.72));
      }
      pond(111,60,60,9,138,46);
      stones(66,49,-1);
      tree(8,57,.68,1,.72,false);
      tree(192,52,.75,-1,.88,true,1);
      gardenLamp(157,54);
      for(const [x,y,w,h] of [[17,61,24,6],[28,60,17,7],[180,56,13,6],[169,59,18,6],[184,61,27,10]])stone(x,y,w,h,"slate",2);
      // The woven bucket and well pick up the light from the gallery.
      d(3,59,[
        "    .-------.    ","   /         \\   ","  /           \\  ",
        " /_____________\\ "," |==|=======|==| "," |  |   :   |  | ",
        " |  |   :   |  | "," |==|=======|==| "," '-------------' ",
      ],["steel","steel","steel","brass","oak","wood","wood","brass","wood"]);
      k.motes(8,"rose",".'",.17);
      break;
    }
    case 36:{
      // Offset sill, so the far bridge remains visible above the tea tray.
      stars(30,81);clouds(23,14,85,"tide",18);
      horizon(36,[[38,7,2],[134,5,2],[169,8,2]]);
      hall(51,36,23,9);roof(51,16,16,31,9,.93);
      tree(169,38,.45,1,.73,false,1);
      water(37,[[51,10,"oak",.85],[128,8,"ice",.69]]);
      bridge(83,37,74,10,"ice");mirror(38,7,191,20,.51);
      for(let j=9;j<54;j++)windowSpan(0,j,200);
      for(let j=0;j<10;j++)s(0,j,(j===7?"=":j===9?"_":j===5?"-":" ").repeat(200),j===9?"steel":"tide");
      parapet(-10,202,54,44);
      fill(0,54,200,18);paving(125,30,54,2);
      for(const x of [8,174])pillar(x,8,61,11);
      lantern(29,12,5,4);
      // Tea platform with a side return and rolled-up reed blind.
      for(let j=0;j<11;j++){
        const x=73-2*j,w=58+j*4;
        s(x,54+j,(j%4===0?"-":" ").repeat(w),j===0?"wood":"bark");
        p(x,54+j,"/","brass");p(x+w-1,54+j,"\\","wood");
      }
      s(53,64,"=".repeat(98),"wood");s(53,65,"-".repeat(98),"bark");
      for(const x of [59,144])pillar(x,65,74,5);
      k.tea(83,54);
      for(let j=0;j<9;j++)s(129,9+j,"-".repeat(43),j===8?"brass":"bark");
      for(const x of [132,168])l(x,9,x,17,"wood");
      break;
    }
    default:throw Error("Unpainted outside view "+n);
  }
}

