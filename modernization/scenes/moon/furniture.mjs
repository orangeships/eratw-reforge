// Coordinates of loose objects refer to their support row. Their last occupied
// cell is always one row above it. Tables use the front edge as y.
export function furniture(k,vx=106){
  const {put:p,text:s,fill,stamp:d,stroke:u,line:l,grain:g,field:f,tone:t,blend:m}=k;
  const {round:r,abs,min,max,PI,sin,cos,exp}=Math;
  function desk(x,y,w,h=8,depth=7,col="wood",skirt=false){
    const front=x+w-1;
    const dx0=r((vx-x)*depth/(y-21)*.65),dx1=r((vx-front)*depth/(y-21)*.65);
    if(skirt){
      for(let j=0;j<h;j++)for(let i=0;i<w;i++){
        const frame=i===0||i===w-1||j===h-1;
        const v=(i+4)%17;
        const ch=frame?j===h-1?"_":"|":v===0?"|":v<3?":":j%5===2&&i%14<8?"-":" ";
        p(x+i,y+j,ch,t(col,frame?.99:v===0?.65:.37));
      }
    }
    for(const side of [0,1]){
      for(const back of [1,0]){
        const a=(side?front-6:x+3)+(back?(side?dx1:dx0):0);
        const z=back?y-depth:y,len=back?max(2,h-r(depth*.18)):h;
        for(let i=0;i<4;i++)for(let j=1;j<=len;j++){
          p(a+i,z+j,j===len?"_":i===1?":":"|",t(col,(i===0?1:i===1?.59:.38)*(back?.56:1)));
        }
        s(a-1,z+len-1,"[====]",t(col,back?.6:.88));
      }
    }
    for(let j=0;j<=depth;j++){
      const a=x+r(dx0*j/depth),b=front+r(dx1*j/depth);
      for(let i=a;i<=b;i++){
        const rim=i===a||i===b,v=i-a;
        const seam=j===0||j===depth;
        const ch=rim?(i===a?dx0:dx1)>=0?"/":"\\":seam?j===0?"=":"_":j%4===0?"-":f(v/13,j*1.8,47)>.59?".":" ";
        p(i,y-j,ch,t(col,rim||seam?1.04:j%4===0?.53:.36));
      }
    }
    s(x,y+1,"["+"-".repeat(w-2)+"]",t(col,.85));
    s(x+1,y+2,"=".repeat(w-2),t(col,.44));
    if(w>44)s(x+r(w/2)-3,y+1,"[--o--]","brass");
  }
  function cushion(x,y,w=28,c="jade"){
    for(let j=0;j<6;j++){
      const q=j<=3?3-j:1+j-4;
      const a=x+q,b=w-q*2;
      for(let i=0;i<b;i++){
        const rim=i===0||i===b-1;
        const ch=rim?(i===0)===(j<=3)?"/":"\\":j===0?"_":j===4?"=":j===5?"-":i<6||i>b-7?":":j===2&&i%7===0?"'":" ";
        p(a+i,y+j,ch,t(c,rim||j===0?.99:j===4?.81:.63));
      }
    }
  }
  function roll(x,y,w=34,c="violet",height=4){
    const h=height;
    for(let j=0;j<h;j++){
      const q=min(j,h-j-1)===0?2:0;
      for(let i=q;i<w-q;i++){
        const rim=i===q||i===w-1-q;
        const ch=rim?i===q?"(":")":j===0||j===h-1?"-":i<7?":":i<10?"|":i>w-6?".":" ";
        p(x+i,y-h+j,ch,t(c,j===0?1.23:rim?1.08:.78));
      }
    }
  }
  function bed(x,y,w,c="steel"){
    // Low daybed, seen almost broadside, with tied folded bedding.
    desk(x,y,w,4,7,"steel");
    for(let i=0;i<7;i++){
      const a=x+1+i,b=w-2*i-2;
      for(let j=0;j<b;j++){
        const v=j/b,fold=cos(i*.47+v*24);
        const ch=j===0||j===b-1?"|":i===0||i===6?"_":fold>.65?":":fold<-.74?".":" ";
        p(a+j,y-i-2,ch,t(c,.83+.22*fold));
      }
    }
    roll(x+8,y-5,22,"ice",5);
    for(let j=0;j<9;j++){
      const a=x+29+r(.38*j),b=w-40;
      for(let i=0;i<b;i++){
        const fold=sin((i/b)*PI*5+j*.28);
        const ch=j===0||j===8?"-":i===0||i===b-1?"|":i<4||i>=b-4?":":fold>.77?"'":fold<-.56?".":" ";
        p(a+i,y-9+j,ch,t(c,.83+.21*fold));
      }
    }
    s(x+w-21,y-4,"--*--","brass");
  }
  function cup(x,y,c="ice"){
    d(x-3,y-4,[".------.","|   :  |"," \\____/ ","--------"],[c,c,"steel","celadon"]);
  }
  function flask(x,y,c="celadon"){
    d(x-5,y-12,[
      "   .---.   ","   '---'   ","    | |    ","    | |    ","   /   \\   ","  /  '  \\  ",
      " /     : \\ ","(      :  )","(---~*~---)"," \\     : / ","  '-----'  ","   '---'   "
    ],[c,"steel",c,c,c,c,c,c,"brass",c,c,"steel"]);
  }
  function bowl(x,y,w=14,c="ice",lid=false){
    const h=r(w*.27);
    if(lid){s(x-2,y-h-3,"_(o)_","brass");s(x-(w>>1)+2,y-h-2,"."+"-".repeat(w-6)+".",c);}
    for(let j=0;j<=h;j++){
      const a=r(j*.9),wid=w-2*a;
      const ch=j===0?"-":j===h?"=":" ";
      s(x-(w>>1)+a,y-h-1+j,(j===0?"(":"\\")+ch.repeat(wid-2)+(j===0?")":"/"),t(c,1.13-j*.072));
      if(j>0&&j<h)p(x+(w>>1)-a-3,y-h-1+j,":","steel");
    }
  }
  function platter(x,y,w=28,c="steel"){
    for(let j=-2;j<=2;j++){
      const b=w-(abs(j)**2)*2;
      s(x-r(b/2),y-3+j,"("+((abs(j)===2?"-":" ").repeat(b-2))+")",t(c,.9-j*.12));
    }
  }
  function skewer(x,y,c="rose",h=3){
    l(x,y-1,x,y-h*3-2,"wood");
    for(let i=0;i<h;i++){
      const a=[c,"pearl","leaf"][i%3];
      d(x-3,y-5-3*i,[" .---. ","(  '  )"," '---' "],[a,a,t(a,.79)]);
    }
  }
  function candle(x,y,c="light"){
    d(x-2,y-9,["  '  "," ( ) ","  V  ","|===|","| : |","| : |","|   |","|___|","====="],[c,c,"oak","pearl","steel","steel","steel","brass","wood"]);
    p(x,y-8,"#",c,1);p(x,y-9,"'",c,1);
  }
  function kettle(x,y,c="celadon"){
    d(x-13,y-14,[
      "          .------.         ","        .'        '.       ","       /            \\      ",
      "      |      _o_     |     ","      |  ___/===\\___ |     ","  __  |.'           '.     ",
      "  \\ \\ /   '           \\    ","   \\V/    .---.     :  |   ","    |     '---'     :  |   ",
      "    |               :  |   ","    (             ..   )   ","     \\                /    ",
      "      '--------------'     ","        '=========='       "
    ],["steel","steel","steel","brass",c,c,c,c,c,c,c,c,"steel","tide"]);
    k.mist(x-10,y-15,6);
  }
  function folded(x,y,c="ice",w=22){
    for(let i=0;i<3;i++){
      const a=x+i,b=w-i*2;
      s(a,y-2-i*2,"."+"-".repeat(b-2)+".",t(c,1-i*.08));
      s(a,y-1-i*2,"("+"_".repeat(b-2)+")",t(c,.71));
    }
  }
  function gunny(x,y,c="wood"){
    d(x-11,y-12,[
      "        \\ | /         ","         [=]          ","      .-'  '-.        ",
      "    .'  :   : '.      ","   /   :     .  \\     ","  /   :       .  \\    ",
      " /    :       .   \\   ","(     :        .   )  ","(    :         .   )  ",
      " \\      ...       /   ","  '._          _.'    ","     '--------'       "
    ],[c,"brass",c,c,c,c,c,c,c,c,t(c,.85),t(c,.63)]);
  }
  function robe(x,y,c="steel"){
    const pts=[
       "            o            ","           / \\           ","    .------' '------.    ",
      "   /     \\       /   \\   ","  /   .   \\     /     \\  "," /   :     \\   /   :   \\ ",
      "|   :  |    \\ /   | :   |","|  :   |     X    |  :  |","|      |    / \\   |     |",
      "| :    |   /      |   : |","|______|  /       |_____|","       |==========|      ",
      "       |----oo----|      ","       |==========|      ","       |   /      |      ",
      "       |  /   :   |      ","       | /    :   |      ","       |/     :   |      ",
      "       |          |      ","       |__________|      ","       '----------'      "
    ];
    pts.forEach((a,i)=>{
      const z=a.search(/\S/);
      s(x-12+z,y+i,a.trim(),i<3?"brass":i>=11&&i<=13?"oak":t(c,1.18-i*.016));
    });
  }
  return {desk,cushion,roll,bed,cup,bowl,flask,platter,skewer,candle,kettle,folded,gunny,robe};
}

