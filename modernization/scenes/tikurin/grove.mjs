import { landscape } from "./landscape.mjs";
import { storeKit } from "../storeroom-furniture.mjs";

export function grove(id,k){
  const {put:p,text:s,stamp:d,line:l,fill,tone:t,blend:m,grain:g,field:f,stars,roof,mist}=k;
  const {beam,post,lamp,jar,ash}=storeKit(k,110);
  const {moon,crescent,ridge,bamboo,screen,frame,pool,stone,rabbit,beacon,screenDoor}=landscape(k);
  const {round:r,abs,sin,cos,PI}=Math;
  const seed=id.length;
  function blades(x,y,c="jade"){
    d(x,y,[" \\  /  .","  \\/| / "," ' \\|/  "],[t(c,.74),c,t(c,.83)]);
  }
  function sky(x,y,h,ground=42){
    stars(17,1,165,30,78);
    for(let i=0;i<5;i++)s((i*67+seed*7)%153,9+i*6,"----   ------"+"-".repeat(i*3),t("steel",.53));
    if(h&&id==="tikurin-nameless-hill")moon(x,y,h);
    else if(h)crescent(x,y,h);
    ridge(ground-3,seed,"slate",16);ridge(ground,seed+2,"pine",9);
  }
  function track(x,y,dx,bend,w,sign=1){
    for(let j=y;j<72;j++){
      const v=(j-y)/(72-y),radius=r(3+w*v**1.42);
      const a=x+r(dx*v+bend*sin(v*PI*1.59));
      for(let i=-radius;i<=radius;i++){
        const n=i/radius,edge=abs(i)===radius;
        const mark=f(i/10,j*1.36,3);
        const glint=abs(n-.4*sin(j*.19))<.46&&mark>.6;
        p(a+i,j,edge?(i<0?"/":"\\"):glint?"-":mark>.68?".":" ",
          t(glint?"steel":edge?"jade":"slate",edge?.76:.99-v*.37));
      }
      if(j%4===1)blades(a+sign*(radius+2),j-2);
      if(j%6===0)stone(a-sign*(radius+5),j-1,r(2+v*5),r(2+v*2));
    }
  }
  function sign(x,y,dir){
    post(x,y-17,17,"wood",3);
    const a=x-12;
    for(let j=0;j<5;j++){
      const delta=2-abs(j-2);
      s(a-(dir<0?delta:0),y-15+j,(j===0||j===4?"-":".").repeat(26+delta),t("oak",j===0?1.18:.58));
      p(a+(dir<0?-delta:25+delta),y-15+j,j===2?dir<0?"<":">":((j<2)===(dir<0))?"/":"\\","oak");
    }
    s(x-6,y-13,dir>0?"- - - ===>>>":"<<<=== - - -","light");
  }
  function sunflower(x,y,radius,h){
    const a=radius;
    l(x,y,x-2,y+h,"jade");
    for(const b of [-1,1])for(let i=0;i<4;i++)
      l(x,y+r(h*.64)+i,x+b*r(1.75*a),y+r(h*.43)+r(i*.45),"leaf");
    for(let j=-a;j<=a;j++)for(let i=-2*a;i<=2*a;i++){
      const q=i/(a*1.65),v=j/a,z=q*q+v*v;
      if(z>.85+.21*cos(13*Math.atan2(v,q)))continue;
      const col=z<.28?m("bark","oak",.4-v*.45):m("oak","light",.61-.37*v);
      p(x+i,y+j,z<.28?z<.18?"@":"o":v<0?"*":"+",col);
    }
  }
  function pavilion(x,y,span){
    const w=span-9,h=r(w*.62);
    fill(x-w,y,w*2,h);screenDoor(x-w,y,w*2,h,true);
    for(const i of [-w,-7,7,w])post(x+i-1,y,h+3,"wood",3);
    fill(x-6,y,12,h,".","shade");
    s(x-5,y+5," 8  8  8 ","light");
    for(const i of [-3,0,3])s(x+i,y+6,"V","pearl");
    for(let i=0;i<4;i++)beam(x-w-i*2,y+h+i*2,w*2+i*4,"slate");
    roof(x,y-10,r(w*.57),span,10);
  }
  switch(id){
    case "tikurin":
    case "tikurin-slant-bamboo":
    case "tikurin-lost-path":{
      const slant=id.endsWith("slant-bamboo"),lost=id.endsWith("path");
      const x=lost?100:slant?61:127;
      sky(x,slant?12:16,slant||lost?0:7);
      screen(seed,42,x,21);
      if(lost){
        track(55,37,39,-14,34);track(151,39,-49,16,34,-1);
        for(const [a,w,b] of [[95,2,4],[109,3,9],[102,4,-14]])bamboo(a,53,64,w,b,"jade",a);
        sign(98,56,-1);beacon(147,47,6);beacon(43,44,5);
        for(let j=0;j<4;j++)s(58+j*23,26+j*3,"------    ----","slate");
      }else if(slant){
        track(53,40,80,8,37);
        for(const x of [56,68,104])bamboo(x,41,48,2,21,"pine",x);
        for(const [a,w,z,h] of [[7,5,63,64],[29,3,54,54],[154,3,-43,49],[185,5,-62,58],[175,3,-74,63]])
          bamboo(a,h,h+3,w,z,w>3?"jade":"pine",a);
        beacon(78,45,6);rabbit(116,61);
      }else{
        track(128,36,-40,23,43);
        for(const [a,h,w,z] of [[45,58,4,7],[55,49,2,-6],[74,49,3,4],[88,42,2,3],[159,52,3,6]])bamboo(a,h,66,w,z,"jade",a);
        sign(62,55,1);beacon(146,49);rabbit(73,59);
      }
      frame(seed,slant?23:5);break;
    }
    case "tikurin-well":{
      sky(141,15,0);screen(4,40,111,52);track(106,40,8,11,43);
      for(const x of [62,119])post(x,21,31,ash,5);
      beam(58,30,70);
      for(const x of [81,85,89,93,97])s(x,31,"888","oak");
      fill(90,32,1,11,"8","oak");
      d(122,29,["  o----.","       |","       |","    ===o"],"steel");
      roof(92,11,17,52,12);
      for(let j=0;j<18;j++){
        const a=j<3?41:38;
        for(let i=-a;i<=a;i++){
          const b=r(3*(1-(i/a)**2));
          p(92+i,41+j+b,j===0||j===3?"=":abs(i)===a?"|":j%5===2?"_":(i+60+6*r(j/5))%14===0?"|":j%5===3?":":" ",
            t("steel",j<3?1.26:.88-j*.022));
        }
      }
      d(127,48,["    .----.   ","   /      \\  ","  /        \\ "," /__________\\"," \\: | : | :/ ","  |=======|  ","  |:| : |:|  ","  '-------'  "],"oak");
      for(const x of [43,52,148,165])blades(x,55+x%6);
      frame(8);break;
    }
    case "tikurin-shrine-small":
      sky(121,14,5);screen(11,42,88,47);track(83,44,23,4,38);
      pavilion(82,29,31);beacon(43,54);beacon(127,53);frame(9);
      break;
    case "tikurin-eientei-garden":
      sky(141,11,0);screen(9,36,91,65);
      screenDoor(14,24,88,13,true);roof(58,14,28,54,10);beam(12,37,94);
      track(101,39,18,-10,18);
      for(const b of [-1,1])for(let j=0;j<4;j++){
        const y=40+j*7,x=b<0?29-j*5:125+j*3;
        s(x,y+5,"_".repeat(51+j*3),"bark");
        for(let i=0;i<6;i++){
          const a=x+i*(8+j);
          blades(a,y+2,i%3?"jade":"leaf");
          if((i+j)%3===0)s(a+2,y+1,"*o*",b<0?"pearl":"violet");
        }
      }
      beacon(115,48,6);rabbit(86,59);frame(4);break;
    case "tikurin-eientei-backyard":
    case "tikurin-hotspring":{
      const bath=id.endsWith("hotspring");
      sky(120,13,bath?7:0);screen(seed,36,114,35);
      if(!bath){
        screenDoor(132,22,59,15,true);roof(164,11,21,42,11);
        for(const x of [38,55,74])bamboo(x,47,59,3,-6,"jade",x);
      }
      pool(0,39,200,33,bath?120:170);
      for(let i=0;i<15;i++)stone(i*14,35+r(g(i,3)*3),6+r(g(i,6)*6),3+i%4);
      if(!bath) {
        for(let j=0;j<17;j++)for(let i=0;i<4;i++)if(g(j,i)>.38)s(125+i*12+r(5*sin(j)),43+j,"-----",t("oak",.79-j*.026),4);
        for(const [a,b,w] of [[69,48,9],[85,53,12],[109,60,15],[132,67,19]])stone(a,b,w,5);
        rabbit(84,53);beacon(151,42,7);
      }else{
        for(const x of [60,89,139])mist(x,49+x%8,12,"steel");
        beacon(54,40,6);
        for(const [a,b,w] of [[0,50,16],[25,57,23],[177,54,18],[161,64,24],[46,65,19]])stone(a,b,w,9);
        d(18,50,[" /~~~~~~~~~~\\"," |:|:|:|:|:|"," |=========|"," |:|:|:|:|:|"," '---------' "],"oak");
      }
      if(bath)frame(seed);else bamboo(9,71,75,5,5,"jade",66);break;
    }
    case "tikurin-sunflower-field":
    case "tikurin-nameless-hill":{
      const sun=id.endsWith("field");
      if(sun){moon(57,24,6,true);stars(27,3,136,14,19);ridge(32,17,"slate",10);ridge(36,39,"jade",9);}
      else{sky(138,16,10,40);ridge(45,12,"jade",12);}
      for(let j=0;j<6;j++){
        const y=35+j*6;
        for(let x=-5;x<204;){
          const v=r(3*sin(x/25)+4*g(x,j));
          if(sun){
            if(abs(x-121+j*6)>6+j*6){
              if(j<3)s(x,y+v,"*o*",j?"oak":"wood");
              else sunflower(x,y+v,2+(j-3),11);
            }
          }else {
            blades(x,y+v,j<2?"pine":"jade");
            if(j>2&&x%3===0)s(x+1,y+v-1,"*o*",j%2?"pearl":"violet");
          }
          x+=r(5+j*1.89+g(x,j)*6);
        }
      }
      if(sun){
        track(121,34,-42,4,33);
        for(const [x,y,a] of [[12,55,9],[45,62,7],[163,62,8],[187,47,7]])sunflower(x,y,a,24);
        l(106,41,109,29,"wood");
        for(let j=0;j<6;j++)s(108-j*3,26+j,"*".repeat(3+j*6),j%2?"pearl":"rose");
        s(96,32,"                       ","night");
        l(106,41,109,30,"wood");
      }else{
        for(let i=0;i<4;i++)stone(48+i*13,48-i*2,10,6);
        beacon(65,46,6);rabbit(82,50);bamboo(14,66,65,4,6,"jade",13);
      }break;
    }
    case "tikurin-rabbit-den":{
      sky(98,26,7);screen(18,45,98,22);
      for(let y=0;y<72;y++){
        const a=y<16||y>47?0:r(49*Math.sqrt(1-((y-47)/32)**2));
        if(a)k.windowSpan(99-a,y,2*a);
        for(let x=0;x<200;x++)if(!a||x<99-a||x>=99+a){
          const b=f(x/17,y/6,12);
          p(x,y,y<47?b>.58?"'":b>.42?".":" ":b>.67&&y%4===0?"-":" ",t(y<47?"wood":"oak",.39+b*.42));
        }
      }
      for(let i=0;i<16;i++){
        const v=i*PI/15;
        stone(99+r(55*cos(v)),43-r(32*sin(v)),6+i%5,6+i%3,"bark");
      }
      for(const [x,y] of [[51,57],[111,65],[142,54]]){
        for(let j=0;j<7;j++)s(x-13+j,y-3+j,("-'~".repeat(9)).slice(0,26-j),t("oak",.54+j*.05));
        rabbit(x-3,y);
      }
      lamp(37,21);break;
    }
    case "tikurin-yakitori-stall":{
      sky(120,27,5);screen(13,44,122,39);
      for(let j=7;j<45;j++)k.windowSpan(30,j,140);
      for(const a of [27,166])post(a,5,54,"wood",5);
      beam(24,4,151);beam(17,47,168);beam(21,55,161);
      for(let i=0;i<7;i++){
        const x=30+i*19,h=12+(i%3);
        fill(x,6,18,h,":",t("jade",.69));
        d(x+5,10,["  .---. "," (  *  >","  'v-v' "],"mint");
        s(x,5+h,"=".repeat(18),"leaf");
      }
      lamp(26,13);lamp(166,12);
      jar(139,46,8,"steel","bark",true);jar(55,46,6,"jade");
      fill(72,41,50,6,":","bark");
      for(let x=75;x<120;x+=7){
        s(x,42,"#@#*","oak",1);l(x,44,x+4,36,"light");
        for(let j=0;j<3;j++)s(x+2-j,38+j*2,"(##)",j===0?"oak":"wood");
      }
      mist(83,35,10);mist(111,34,9);
      for(const x of [41,94,146]){post(x,59,12,ash);beam(x-12,57,29,"wood");}
      break;
    }
    default: throw Error(id);
  }
}
