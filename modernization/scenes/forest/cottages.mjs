import { viewpoint } from "../koumakan/perspective.mjs";

// Camera, back wall (G glass, D door, P panel, H hearth, O oculus),
// left and right returns. Each wall is split into four bays. Windows
// and curtains share the same depth test as the front of a desk.
const rooms = {
  502:[[-4.7,3.4,-1,.48,26,120],"PDGP","G","P"],
  510:[[3.7,2.5,-.8,-.32,33,130],"PGGD","G","P"],
  511:[[-5.6,2.7,-1,.56,31,129],"DGHP","P","G"],
  512:[[4.6,3.6,.3,-.48,24],"POGP","G","D"],
  513:[[-3.5,4.1,-.3,.24,20,119],"PGOP","P","G"],
  514:[[4.9,3.2,0,-.48,24,112],"GGOH","P","G"],
  521:[[-5.1,3.8,-1,.37,24],"PGGD","G","P"],
  522:[[3.2,2.5,-.5,-.25,34,117],"DPPG","G","G"],
  523:[[-2.4,2.3,1,.32,35,116],"GGPD","P","G"],
  524:[[5.1,4.35,.45,-.54,22],"PDGP","G","P"],
  525:[[-4.4,2.8,-1,.47,29,126],"GHGD","G","P"],
  526:[[-4.8,3.6,.4,.46,21,121],"DGGG","P","G"],
  530:[[1.9,3.1,-.5,-.17,31,131],"DGGP","G","D"],
  531:[[-4.8,2,-.7,.5,36,141],"GGPD","P","G"],
  534:[[4.6,2.8,.5,-.51,29,115],"OGPD","P","G"],
  535:[[-4.8,3.1,-.3,.42,27],"DGOP","G","G"],
  537:[[.8,2.4,-.6,-.14,32],"GOGG","P","G"],
  541:[[-3.3,3.6,0,.19,24,122],"GOGP","G","P"],
  542:[[3.9,2.5,-.2,-.44,31],"GGGO","G","P"],
  543:[[-4.3,2.2,-.5,.4,36,129],"POPD","P","P"],
  544:[[4.1,3.1,0,-.46,28,116],"HGDP","G","P"],
  545:[[-3.4,2.9,0,.43,29],"OGHP","P","G"],
};
export const cottages=Object.keys(rooms).map(Number);
const {PI,sin,cos,abs,min,max,hypot,floor,round,sqrt}=Math;

export function cottage(id,kit) {
  const [camera,back,left,right]=rooms[id];
  const {solid:block,stamp,cell,project,floorSeam}=viewpoint(kit,camera,true);
  const {tone,blend,grain,field}=kit;
  const manor=id>=521&&id<=531, grove=id>540, ellens=id>=534&&id<=537;
  const bath=[514,526,537].includes(id);
  const deep=id===530?19:13, h=grove?5.8:manor?7.25:6.45;
  const timber=manor?"steel":grove?"jade":ellens?"plum":"wood";
  const joinery=manor?"steel":grove?"wood":ellens?"violet":"wood";
  const cloth=({512:"jade",522:"violet",523:"pine",535:"rose",543:"violet",545:"wood"})[id]
    ?? (manor?"slate":grove?"jade":ellens?"violet":"pine");
  const rim=manor?"ice":grove?"mint":ellens?"pearl":"oak";
  const accent=manor?"plum":grove?"leaf":ellens?"rose":"cyan";
  const glass=id===543?"violet":grove?"mint":"ice";
  const plane=manor?"slate":grove?"pine":ellens?"plum":"bark";
  const diag=x=>abs(x-round(x));

  function flooring(a,b,r,f,i,j,d) {
    const x=a-7, z=r-1;
    const beam=diag(x/2.5)<d/620;
    const seam=diag((z+floor(x/2.5)*1.67)/5.1)<d*d/3100;
    const k=.47+.51*field(x/6,z/6,id)+.08*sin(x*3);
    if(bath) {
      const grout=diag(x/1.8)<d/510||diag(z/1.8)<d*d/1250;
      return grout?["-",tone("steel",k)]:[" ","night"];
    }
    if(beam||seam) return [seam?"-":floorSeam(x),tone(timber,k*.95)];
    // A few short bands of reflected colour on the worn boards.
    return [" ","night"];
  }
  block(-7,-.3,-1,14,.3,deep+1,flooring);
  block(-7,h,-1,14,.2,deep+1,()=>[" ","night"]);

  function bay(type,side,number) {
    return (a,b,r,f,i,j,d)=>{
      const x=(side?r:a)-1.75, u=abs(x), y=b/h, v=b-h*.54;
      const post=u>1.68;
      if(post||b<.15||h-b<.28) return [post?"|":"=",tone(timber,post?.54+.36*sin((u-1.57)*23):.91)];
      if(type==="D") {
        const edge=b+.65*(u/1.3)**2;
        if(edge<4.7&&u<1.39) {
          if(edge>4.47||u>1.23) return [u>1.23?"|":"=",timber];
          if(abs(x-.93)<.14&&abs(b-1.63)<.15) return ["o","light"];
          const rail=abs(b-3.87)<.11||abs(b-.47)<.11;
          return [rail?"-":abs(x)<.055?"|":" ",tone(timber,(rail?.84:.55)-.18*u)];
        }
      }
      if(type==="G"||type==="O") {
        const circle=type==="O";
        const radius=hypot(x,v);
        const curve=manor?.83*max(0,u-.46)**2:ellens?.48*u**2:grove?.56*u**2:.15*u;
        const sill=b-(bath?1.9:1.23);
        const edge=circle?1.48-radius:min(1.43-u,h-.76-b-curve,sill);
        if(edge>-.04) {
          if(edge<.13) return [circle?abs(v)>u?"=":"|":u>1.28?"|":"=",tone(timber,1.27)];
          // Draw the folded curtains and mullions as opaque silhouettes.
          const pleat=1.22-1.12*abs(y-.42);
          if(manor&&!circle&&u>pleat) {
            const hem=abs(u-pleat)<.09||abs(y-.42)<.032;
            return [hem?"=":diag(u*3)<.18?"|":" ",hem?"oak":tone("violet",.82)];
          }
          if(!circle&&ellens&&diag((x+v)/1.11)<.044) return ["/","violet"];
          if(!circle&&ellens&&diag((x-v)/1.11)<.044) return ["\\","violet"];
          if(u<.064||abs(v)<.07||(!circle&&!grove&&abs(v-1.42)<.06))
            return [u<.064?"|":"-",tone("night",1.18)];
          if(circle&&radius<.27) return ["+","oak"];
          const seed=id+number;
          const leaves=field((i+number*16)/6,j/4,seed);
          const shrub=b<2.4+leaves*.91;
          if(shrub) return [b>2.24+leaves*.91?"-":leaves>.71?".":" ",tone("jade",.68+.5*leaves),0,true];
          const branch=abs(x-.59-.12*sin(y*10+seed))<.083;
          if(branch) return ["|","pine",0,true];
          if(grain(i,j,seed)<.012) return ["+",glass,2,true];
          return [" ","night",0,true];
        }
      }
      if(y<.17) {
        if(y>.145) return ["=",timber];
        return [" ","night"];
      }
      if(type==="P"&&y>.48&&y<.81&&u<1.04&&number%2===0) {
        if(u>.91||y<.51||y>.79) return [u>.91?"|":"-","oak"];
        if(hypot(x-.23,(y-.71)*h)<.22) return ["o","light"];
        const land=.545+.1*field(x+1,number,id);
        return abs(y-land)<.02?["-","jade"]:[" ","night"];
      }
      const s=grove?sin((x+sin(b*1.8)*.1)*10):sin(y*PI);
      return [grove&&s>.98?"|":" ",tone(plane,.66)];
    };
  }
  [...back].forEach((type,index)=>{
    block(-7+index*3.5,0,deep,3.5,h,.2,bay(type,false,index));
    if(type==="H") hearth(-5.25+index*3.5,deep-1.36);
  });
  for(const sign of [-1,1]) {
    for(let z=deep-3.5;z>=-3.5;z-=3.5) {
      block(sign<0?-7.2:7,0,z,.2,h,3.5,bay(sign<0?left:right,true,round(z)));
      block(sign<0?-7:6.69,0,z,.31,h,.31,timber);
      for(const b of [.3,h-1.23]) block(sign<0?-7:6.57,b,z-.06,.43,.16,.43,joinery);
    }
  }
  for(let z=deep-.37;z>0;z-=3.5) {
    block(-7,h-.39,z,14,.39,.38,joinery);
    for(const sign of [-1,1]) for(let n=0;n<8;n++) {
      block(sign*(6.64-.28*n)-.17,h-2.1+.22*n,z,.34,.37,.31,plane);
    }
  }

  function rug(x,z,w,l,c=cloth) {
    block(x,.01,z,w,.016,l,(a,b,r)=>{
      const edge=min(a,w-a,r,l-r);
      const diamond=abs(a/w-.5)+abs(r/l-.5);
      if(edge<.066||abs(diamond-.23)<.012) return ["-",tone(rim,.78)];
      if(abs(edge-.32)<.05) return [".",c];
      return [" ","night"];
    });
  }
  function lamp(x,y,z) {
    const [a,b,d]=project(x,y,z);
    for(let j=0;j<b;j++) cell(a,j,d,j%4?"|":"o",timber);
    const span=max(3,round(56/d));
    for(let j=0;j<=span;j++) {
      const r=round(span*(.55+.45*cos((j/span-.5)*PI)));
      for(let i=-r;i<=r;i++) {
        const bar=abs(i)===r||abs(i)===round(r*.56);
        const cap=!j||j===span;
        const c=cap?"oak":bar?"wood":blend("light",ellens?"rose":"oak",abs(i/r));
        cell(a+i,b+j,d,cap?"=":bar?"|":abs(i)<r*.55?"#":":",c,cap||bar?0:1);
      }
    }
    cell(a,b+span+1,d,"o","oak");
    cell(a,b+span+2,d,"v",accent);
  }
  function hearth(x,z) {
    block(x-1.42,0,z+.55,2.84,h,1.1,(a,b)=>{
      const edge=diag(b/.38)<.09||diag((a+.62*floor(b/.38))/1.2)<.055;
      return [edge?"-":":",tone("steel",edge?.54:.34+.12*cos(a))];
    });
    block(x-1.77,0,z,3.54,.19,1.26,"slate");
    block(x-1.18,.23,z+.42,2.36,1.92,.32,"night");
    for(const a of [x-1.62,x+1.12]) block(a,.18,z+.23,.5,2,.7,"slate");
    block(x-1.8,2.16,z,3.6,.32,1.23,"wood");
    for(let i=-4;i<=4;i++) {
      const t=grain(i,id)*.74+.6;
      stamp(x+i*.19,t,z+.28,["(","#","%","="],(a,j)=>j===3?"wood":j<=1?"oak":"light",1);
    }
    bouquet(x+.87,2.48,z+.37);
  }
  function table(x,z,w,l,h=1.24,c=joinery) {
    for(const a of [x+.1,x+w-.28]) for(const b of [z+.1,z+l-.28]) {
      block(a,0,b,.18,h,.18,c);
      block(a-.055,.12,b-.055,.29,.22,.29,c);
    }
    block(x,h-.38,z,w,.33,l,(a,b,r,f)=>{
      const k=.54+.31*sin(PI*a/w);
      return [b<.09?"-":":",tone(c,k*(f==="side"?.56:1))];
    });
    block(x-.09,h-.12,z-.09,w+.18,.12,l+.18,(a,b,r,f)=>{
      if(f!=="top"||min(a,r,w+.18-a,l+.18-r)<.1) return ["=",rim];
      return [abs(r-l*.7)<.04?"-":".",tone(c,.57+.14*cos(a*2))];
    });
    for(const a of [x+.1,x+w-.28]) block(a,h-.4,z-.03,.18,.34,.1,rim);
  }
  function seat(x,z,w=1.54,dir=1,c=cloth) {
    table(x,z,w,1.3,.72);
    block(x,.7,z,w,.21,1.3,c);
    const edge=z+(dir>0?1.14:0);
    block(x,.91,edge,w,1.19,.16,(a,b)=>{
      const inset=min(a,w-a,b,1.19-b);
      if(inset<.12)return [min(a,w-a)<.12?"|":"=",joinery];
      const stud=abs(a-w*.5)+abs(b-.6)<.12;
      return [stud?"+":inset<.22?":":".",stud?rim:tone(c,.55+.36*sin(PI*a/w))];
    });
    for(const a of [x,x+w-.16]) block(a,.7,edge,.16,1.67,.16,timber);
    block(x,2.08,edge,w,.13,.17,timber);
  }
  function bouquet(x,y,z) {
    const [a,b,d]=project(x,y,z);
    const rows=["  *    ,*  "," *%  * /  *","  \\  |/ _/ ","   \\ | /   ","    '|'    ","   .---.   ","    ) (    ","   /:  \\   ","   \\::./   ","    '-'    "];
    rows.forEach((row,j)=>[...row].forEach((ch,i)=>{
      if(ch!==" ")cell(a+i-5,b+j-9,d,ch,j<2?accent:j<5?"leaf":i<5?"mint":"jade");
    }));
  }
  function volumes(x,y,z,count=3) {
    for(let i=0;i<count;i++) {
      const c=["plum","jade","wood","slate"][i%4];
      const a=x+grain(i,id)*.18;
      block(a,y+.17*i,z,1.06,.17,.81,c);
      block(a+.06,y+.17*i+.06,z-.012,.94,.074,.03,"pearl");
    }
  }
  function flask(x,y,z,c) {
    const [a,b,d]=project(x,y,z);
    const r=max(2,round(32/d)), neck=max(1,round(.33*r)), top=2*r;
    const wide=j=>j>1.36*r?neck:round(r*sqrt(1-(j/r-.63)**2));
    for(let j=0;j<=top;j++) {
      const width=wide(j), fluid=j<.75*r;
      for(let i=-width;i<=width;i++) {
        let ch=" ", ink=c;
        if(j===top||j===0){ch=j?"=":"-";ink=j?"oak":c;}
        else if(abs(i)===width){
          ch=wide(j+1)<width?i<0?"/":"\\":wide(j-1)<width?i<0?"\\":"/":"|";
          ink=tone("ice",i<0?1:.65);
        }else if(fluid){
          ch=j+1>=.75*r?"~":i<0?":":".";
          ink=tone(c,1-.45*i/r);
        }else if(i===1-width&&r>3){ch="'";ink="pearl";}
        cell(a+i,b-j,d,ch,ink,fluid&&i===0?1:0);
      }
    }
  }
  function service(x,y,z) {
    const [a,b,d]=project(x,y,z);
    const rows=["     o     ","  .--^--.  "," /(     ) /","( |:    |/ "," '\\::.. /  ","   '---'   "];
    rows.forEach((row,j)=>[...row].forEach((ch,i)=>{
      if(ch!==" "||j>1&&i>2&&i<8)cell(a+i-5,b+j-5,d,ch,j<2?rim:i<5?"pearl":"steel");
    }));
    for(const i of [-.83,.83]) stamp(x+i,y+.32,z-.3,[".___.","\\___/","-----"],"pearl");
  }
  function shelf(x,z,w,h,stock) {
    block(x,0,z+.08,w,h,.72,plane);
    for(let y=.23;y<h-.79;y+=1.04) {
      block(x,y,z-.24,w,.13,.92,timber);
      const row=round(y);
      if(stock==="books"||stock==="mixed"&&row%2===0) {
        for(let i=.16;i<w-.3;i+=.29) {
          const v=grain(round(i*10),row,id);
          if(v<.26||i>w*.71&&row%2) continue;
          const c=["wood","jade","plum","steel","bark"][floor(v*5)];
          block(x+i,y+.12,z-.17,.26,.45+v*.32,.3,c);
          if(v>.74) block(x+i,y+.59,z-.182,.26,.08,.03,"oak");
        }
      } else if(stock==="drawers") {
        for(let i=.15;i<w-.94;i+=1.04) {
          block(x+i,y+.12,z-.17,.95,.83,.34,timber);
          block(x+i+.35,y+.52,z-.23,.22,.1,.12,"oak");
        }
      } else for(let i=.6;i<w-.31;i+=.99) {
        const c=["jade","plum","oak","steel","violet"][floor(grain(round(i),row,id)*5)];
        if(stock==="spools") {
          for(const j of [.13,.84]) block(x+i-.34,y+j,z-.16,.68,.08,.45,"oak");
          block(x+i-.23,y+.22,z-.14,.46,.62,.42,(a,b,r,f)=>[
            f==="side"?":":"=",tone(c,.77+.49*cos(a*6))
          ]);
        } else flask(x+i,y+.14,z-.18,c);
      }
    }
    for(const a of [x,x+w-.13]) block(a,0,z-.29,.13,h,.51,joinery);
    block(x-.1,h,z-.36,w+.2,.19,1.21,timber);
  }

  function trunk(x,y,z,w=2.2,l=1.32,c="wood") {
    block(x,y,z,w,1.12,l,(a,b,r,f)=>{
      const edge=min(a,w-a)<.08;
      const rail=f==="top"?min(r,l-r)<.1:min(b,1.12-b)<.09||abs(b-.74)<.065;
      return [edge?"|":rail?"-":" ",tone(c,edge?1.26:rail?.97:.5)];
    });
    block(x-.04,y+1.1,z-.03,w+.08,.2,l+.06,c);
    for(const a of [x+.24,x+w-.37]) block(a,y,z-.03,.13,1.31,l+.07,"slate");
    block(x+w/2-.13,y+.82,z-.06,.26,.29,.1,"oak");
  }
  function bed(x,z,canopy=false,w=3.58) {
    block(x,.13,z,w,.41,4.85,(a,b,r,f)=>[b>.26?"=":":",tone(timber,f==="side"?.58:.92)]);
    block(x,.55,z,w,.31,4.85,"pearl");
    block(x,.38,z-.05,w,.65,3.53,(a,b,r,f)=>{
      const fold=.77+.27*cos((f==="side"?r:a)*7);
      if(f==="top"){
        const hem=r<.12||abs(r-2.81)<.09||r>3.36;
        const petal=abs(abs(a-w/2)+abs(r-1.43)-.52)<.08;
        return [hem?"-":petal?"+":r>2.81?":":".",hem||petal?rim:tone(cloth,fold*(r>2.81?1.19:.73))];
      }
      return [b>.53?"-":b<.14?"=":":",b>.53?rim:tone(cloth,fold*(f==="side"?.67:.96))];
    });
    block(x,.81,z+4.57,w,1.31,.26,(a,b)=>{
      const edge=min(a,w-a,b,1.31-b);
      return [b>1.14?"=":edge<.18?"|":".",tone(timber,edge<.18?1.2:.55)];
    });
    block(x+.45,.88,z+3.68,w-.9,.39,.82,(a,b,r,f)=>{
      const edge=min(a,w-.9-a,r,.82-r);
      return [f==="top"?edge<.12?"-":".":b>.23?"=":":",tone("pearl",f==="top"?1.18:.81)];
    });
    for(const a of [x,x+w-.19])for(const b of [z,z+4.58]){
      block(a,.05,b,.19,canopy?4.38:1.4,.2,timber);
      if(canopy)block(a-.6,.44,b-.09,1.39,3.77,.34,(u,v)=>{
        const width=.24+.43*abs(v/1.89-.89), t=(u-.695)/width;
        if(abs(t)>1)return;
        const tie=abs(v-1.68)<.14;
        return [tie?"=":abs(t)>.84?"|":cos(t*8)>.24?":":".",tie?rim:tone(cloth,1+.4*cos(t*8))];
      });
    }
    if(canopy){
      block(x-.18,4.09,z-.22,w+.36,.31,5.21,cloth);
      block(x-.2,4.07,z-.24,w+.4,.09,5.23,rim);
      block(x,3.4,z-.23,w,.67,.09,(a,b)=>{
        const drape=b-.48*(sin(PI*a*2/w)**2);
        if(drape<0)return;
        return [drape<.17?"-":":",drape<.17?rim:tone(cloth,1+.27*cos(9*a))];
      });
    }
  }
  function basin(x,z,w,l) {
    const c=manor?"steel":ellens?"violet":"wood";
    block(x,.01,z,w,.78,l,(a,b,r,f)=>{
      if(f==="top") {
        if(min(a,w-a,l-r,r)<.31) return ["=",rim];
        const ripple=sin(6*r+cos(a*2))>.76||abs(a-1.23+.14*sin(r*5))<.23;
        return [ripple?"~":".",tone("cyan",(ripple?1:.38)+.2*sin(3*a)+.13*sin(r)),ripple?3:0];
      }
      const band=b>.58||b<.18;
      return [band?"=":diag(f==="side"?r:a)<.06?"|":":",tone(c,band?1:.59+.18*sin(4*a))];
    });
    block(x+.35,.7,z+l-.51,.36,1.28,.36,c);
    block(x+.37,1.87,z+l-1.26,.25,.18,1.17,rim);
    block(x+.41,.79,z+l-1.26,.16,1.1,.13,()=>["|","cyan",5]);
    const [a,b]=project(x+w*.62,.82,z+l*.43);
    if(a>6&&a<189&&b>9&&b<70) kit.mist(a,b,9);
  }
  function bucket(x,z) {
    block(x,0,z,1.18,.63,1.02,"wood");
    block(x-.04,.6,z-.04,1.26,.12,1.1,"oak");
    block(x+.78,.66,z+.58,.14,.72,.12,"wood");
  }
  function dial(x,y,z,r) {
    const [a,b,d]=project(x,y,z);
    const size=round(122*r/d);
    for(let i=-size;i<=size;i++) for(let j=-size;j<=size;j++) {
      const v=hypot(i,j/.6)/size;
      if(v>1.01) continue;
      const point=abs(i-j*1.32)<.6&&j<0||abs(j)<.5&&i<0&&v<.61;
      const edge=abs(j)>.48*size?"-":abs(i)>.79*size?"|":i*j<0?"/":"\\";
      cell(a+i,b+j,d,v>.85?edge:point?"+":".",point?"light":v>.85?"oak":"bark");
    }
    cell(a,b,d,"*","ice",1);
  }
  function celestial(x,y,z,r) {
    const [a,b,d]=project(x,y,z);
    const size=round(99*r/d), height=round(.61*size);
    for(let j=-height;j<=height;j++)for(let i=-size;i<=size;i++){
      const u=i/size, v=j/height, rad=hypot(u,v);
      if(rad>1.04)continue;
      const meridian=hypot((u-.22*v)*2.54,v);
      const orbit=hypot(u,(v+.32*u)*3.9);
      let ch=" ", ink=accent;
      if(rad>.89){
        ch=abs(v)>.84?"-":abs(u)>.84?"|":u*v<0?"/":"\\";
        ink=rim;
      }else if(abs(orbit-1)<.21){ch="=";ink="oak";}
      else if(abs(meridian-1)<.15){ch=abs(v)>.77?"-":"|";}
      else if(rad<.29){ch=rad<.14?"*":"+";ink="light";}
      cell(a+i,b+j,d,ch,ink,rad<.14?1:0);
    }
    for(let i=-3;i<=3;i++)cell(a+i,b+height+1,d,"=","oak");
  }
  function sewing(x,y,z) {
    block(x-1.1,y,z,2.15,.1,.9,"oak");
    block(x+.36,y+.1,z+.18,.41,.81,.43,"steel");
    block(x-.59,y+.83,z+.18,1.41,.27,.43,"ice");
    block(x-.54,y+.35,z+.23,.12,.54,.21,"ice");
    stamp(x+.85,y+1.22,z+.12,[" _ ","(+)"," - "],"light");
    block(x-.21,y+1.1,z+.28,.34,.37,.23,"rose");
    for(let i=0;i<7;i++) block(x-.96,y-.13*i,z-.03,.71,.14,.12,"violet");
  }
  function rack(x,z) {
    block(x,0,z,2.9,.35,1.06,"wood");
    for(const a of [x,x+2.76]) block(a,0,z+.39,.16,3.81,.16,timber);
    block(x,3.58,z+.36,2.92,.19,.19,"oak");
    for(let i=0;i<4;i++) {
      const a=x+.49+i*.62;
      const c=["violet","steel","jade","plum"][i];
      block(a,3.07,z+.38,.1,.53,.14,"oak");
      block(a-.22,.92,z+.27,.54,2.25,.41,(u,v,r,f)=>[
        v>1.86&&abs(abs(u-.27)-(v-1.86)*.55)<.071?"/":u<.11?"|":":",
        tone(c,(f==="side"?.59:1)+.28*sin(u*10))
      ]);
      block(a-.24,.86,z+.26,.58,.14,.44,"pearl");
    }
  }
  function kettle(x,y,z) {
    const [a,b,d]=project(x,y+.84,z);
    const size=round(118/d);
    for(let row=-3;row<size*.54;row++) {
      const span=round(size*sqrt(max(0,1-(row/(size*.6))**2)));
      for(let i=-span;i<=span;i++) {
        const liquid=row<0;
        const c=liquid?"jade":tone("steel",.57+.43*cos(PI*(i/size+.34)));
        cell(a+i,b+row,d,row===0?"=":liquid?"~":"#",row===0?"ice":c,liquid?3:0);
      }
    }
    for(let n=0;n<5;n++) cell(a+round(n*size*.1),b-2-n,d,"/","oak");
    if(a>4&&a<192&&b>14) kit.mist(a-3,b-4,8,"mint");
  }
  function foliage(x,y,z) {
    const [a,b,d]=project(x,y,z);
    for(let i=-2;i<=2;i++) {
      const height=5+round(grain(a,i,id)*10);
      for(let j=0;j<height;j++) {
        const offset=i*3+round(1.5*sin(j*.48+i));
        cell(a+offset,b+j,d,"|","jade");
        if(j%3===i%2) cell(a+offset+(j%2?1:-1),b+j,d,j%2?"/":"\\","leaf");
      }
      cell(a+i*3,b+height,d,"*",accent,2);
    }
  }
  switch(id) {
    case 502: // Curiosities, lacquered counter and a brass orrery.
      shelf(-6.6,11.92,3.2,4.31,"drawers");
      shelf(2.8,11.78,3.88,4.41,"mixed");
      dial(-1.37,4.98,12.67,.82);
      rug(-2.6,3.2,7.4,5,"jade");
      table(-4.35,7.9,7.05,1.71,1.37);
      volumes(-4,1.37,8.2,4);
      celestial(-1.66,2.62,8.44,1.2);
      trunk(.64,1.37,8.21,1.46,1.04);
      trunk(3.61,0,8.11);
      trunk(4.51,1.3,8.49,1.52);
      lamp(1.58,4.73,9.32);
      break;
    case 510:
      rug(-3,3.64,6,4.3);
      shelf(-6.78,11.74,3.7,5.41,"mixed");
      shelf(3.81,8.81,2.9,3.28,"drawers");
      table(-3.62,7.8,6.23,1.88,1.46);
      for(let i=0;i<3;i++) flask(-3+i*.76,1.46,8.26,["cyan","violet","leaf"][i]);
      volumes(.12,1.46,8.39);
      celestial(1.79,2.35,8.61,.79);
      seat(-1.31,10.31);
      lamp(-1.92,4.84,8.37); lamp(2.15,4.88,8.35);
      break;
    case 511:
      rug(-3,4.36,7.93,6.78,"wood");
      seat(-3,10,3.69); seat(3.1,7.28,2.2);
      table(-2.54,7.14,4.21,2.18,.94);
      service(-.16,.94,8.16); volumes(-2.17,.94,7.62);
      shelf(4.18,11.83,2.51,4.34,"books");
      lamp(-.24,4.6,9.16);
      break;
    case 512:
      bed(-5.91,7.35);
      rug(-1.91,4.77,4.6,5.49,"plum");
      table(1.2,10.47,4.34,1.68);
      bouquet(4.64,1.24,11); volumes(1.44,1.24,10.9,5);
      seat(2.63,8.87,1.42,-1);
      trunk(-1.85,0,10.41,1.59);
      lamp(-1.09,4.53,10.66);
      foliage(1.42,5.87,10.34);
      break;
    case 513:
      shelf(-6.67,11.86,3.21,5.32,"books");
      shelf(3.85,11.72,2.83,5.32,"potions");
      table(-4.32,7.33,6.66,2.76);
      kettle(-2.72,1.24,8.41);
      volumes(-.62,1.24,7.84,4);
      for(let n=0;n<3;n++) flask(.44+n*.63,1.24,8.89,["plum","leaf","jade"][n]);
      celestial(4.35,2.21,8.75,.94);
      table(3.48,8.21,2.16,1.54,.94);
      lamp(.34,5.07,9.56);
      break;
    case 514:
      basin(-4.82,6.38,6.58,4.8);
      table(2.64,8.78,2.73,1.63,.82);
      for(let n=0;n<2;n++) flask(3.23+n*.83,.82,9.36,["mint","violet"][n]);
      bucket(2.11,6.26);
      lamp(-2.79,4.73,10.23);
      break;

    case 521:
      shelf(-6.68,11.73,3.53,4.39,"spools");
      bed(.55,7.62,false,3.44);
      rug(-4.48,3.91,7.45,5.72,"violet");
      table(-4.2,8.11,3.77,1.56);
      sewing(-2.81,1.24,8.48); bouquet(-1,1.24,8.91);
      seat(-2.61,6.53,1.46,-1);
      lamp(-2.42,4.51,8.76);
      break;
    case 522:
      bed(-2.39,7.77,true,4.35);
      rug(-4.11,3.6,8.22,4.02);
      table(2.55,9.72,2.27,1.53,.92);
      bouquet(3.54,.92,10.23);
      trunk(-5.78,0,9.13,2.32,1.47,"plum");
      for(const x of [-3.47,3.42]) lamp(x,5.4,9.71);
      break;
    case 523:
      bed(1.49,7.26);
      table(-5.9,10.18,4.24,1.72);
      service(-4.43,1.24,10.84);
      rack(-1.14,11.61);
      trunk(1.29,0,5.74,3.79,1.12,"slate");
      seat(-3.65,8.06,1.49,-1);
      rug(-4.53,4.1,4.65,4.24);
      lamp(-2.23,4.27,9.42);
      break;
    case 524:
      rack(-6.35,11.36);
      shelf(3.74,11.92,2.97,5.38,"spools");
      table(-3.43,7.37,6.79,2.54);
      sewing(.43,1.24,7.82);
      for(let i=0;i<3;i++) {
        const x=-2.84+i*.73;
        block(x,1.24,8.28,.53,.79,.7,["violet","jade","rose"][i]);
        block(x-.06,2.03,8.2,.65,.09,.8,"oak");
      }
      volumes(1.83,1.24,8.62,4);
      seat(-1.08,10.46); trunk(3.76,0,7.13);
      lamp(2.08,5.3,9.32); lamp(-2.98,4.62,9.21);
      break;
    case 525:
      rug(-4.58,4.4,9.27,5.43,"plum");
      table(-3.74,7.44,7.09,2.71);
      for(const a of [-3.04,-.72,1.64]) seat(a,10.12);
      for(const a of [-2.94,1.24]) seat(a,5.87,1.54,-1);
      bouquet(-.28,1.24,9.15);
      for(const a of [-2.14,1.82]) service(a,1.24,8.52);
      dial(-1.75,4.3,12.14,.98); lamp(.32,5.21,9.5);
      break;
    case 526:
      basin(-1.9,5.66,6.96,5.77);
      table(-5.64,8.27,2.72,1.73,.86);
      bouquet(-4.88,.86,9.08); bucket(-3.69,6.39);
      lamp(-2.71,5.02,8.12);
      break;
    case 530:
      rug(-1.27,2,2.54,16.67,"violet");
      for(let i=0;i<11;i++) {
        const z=6.7+i*.72;
        block(-5.55,0,z,3.27,.32+i*.31,.74,"slate");
        block(-5.59,.29+i*.31,z,3.35,.09,.76,"ice");
        block(-2.31,.32+i*.31,z,.15,1.52,.17,"wood");
        block(-2.35,1.82+i*.31,z,.23,.16,.77,"oak");
      }
      for(const z of [8.92,13.56,17.7]) lamp(.27,5.17,z);
      table(3.12,13.2,2.54,1.53); bouquet(4.24,1.24,13.8);
      break;
    case 531:
      trunk(-5.73,0,10.34,2.62,1.65,"slate");
      seat(3.49,10.66);
      lamp(-1.27,4.58,10.63);
      break;
    case 534:
      shelf(.69,11.77,3.12,4.35,"potions");
      table(-4.42,8.11,6.41,1.88);
      for(let i=0;i<5;i++) flask(-3.76+i*.89,1.24,8.92,["jade","rose","cyan","violet","leaf"][i]);
      bouquet(1.42,1.24,8.43);
      table(3.28,7.05,2.84,1.99,.96);
      celestial(4.71,2.13,8.13,1.14);
      rug(-3.15,3.5,6.47,4.47,"violet");
      for(const x of [-3.8,.2,3.85]) lamp(x,5.12-.28*abs(x),9.86);
      break;
    case 535:
      bed(-3.13,7.66,true);
      shelf(3.62,11.84,2.91,3.23,"mixed");
      seat(2.92,9.24,2.46);
      rug(-2.93,3.73,6.84,3.64,"violet");
      table(1.26,7.14,2.31,1.36,.91);
      bouquet(2.49,.91,7.78);
      lamp(1.85,5.24,9.06);
      break;
    case 537:
      basin(-3.38,6.51,6.72,5.41);
      bucket(-5.11,7.2); bucket(-4.66,8.4);
      table(3.89,8.37,2.56,1.54,.84);
      bouquet(5.39,.84,8.93);
      for(const a of [-4.11,4.15]) lamp(a,4.58,10.75);
      break;
    case 541:
      shelf(2.41,11.75,4.26,4.32,"books");
      bed(-6.22,7.57,false,2.81);
      table(-2.04,7.47,4.99,2.08);
      seat(-.39,9.83);
      volumes(-1.71,1.24,8.17,5); volumes(1.43,1.24,8.28);
      stamp(.32,2.23,8,["    /|","   // ","  //  "," /    ","[_]   "],"ice");
      lamp(-.13,4.28,8.57);
      foliage(-3.43,5.54,9.07); foliage(3.83,5.52,10.49);
      break;
    case 542:
      bed(2.95,7.34,false,2.98);
      table(-4.47,8.82,4.03,1.91,.86);
      for(let i=0;i<4;i++) flask(-3.74+i*.85,.86,9.33,"leaf");
      for(const x of [-4.11,-1.45,1.74,4.68]) foliage(x,5.43,9.69);
      rug(-2.77,4.07,5.13,4.42);
      seat(-.4,7.23);
      for(const x of [-3.24,.16,3.18]) lamp(x,3.86+.36*sin(x*2),8.56);
      break;
    case 543:
      bed(-5.75,7.63,true,3.27);
      trunk(2.63,0,9.52,3.12,1.34,"slate");
      rug(-1.88,5.21,5.44,4.71);
      table(-1.26,7.9,2.74,1.51,.8);
      celestial(.08,1.88,8.48,.93);
      lamp(2.79,4.27,9.1);
      break;
    case 544:
      bed(3.23,7.43,false,2.64);
      table(-3.22,6.87,4.06,2.74,.77);
      kettle(-1.41,.77,8.22); flask(.22,.77,7.84,"steel");
      seat(-2.87,9.84,2.91);
      lamp(-1.04,4.41,8.75);
      foliage(2.98,5.47,8.49);
      break;
    case 545:
      bed(-4.11,7.78,false,2.87);
      shelf(3.81,11.71,2.76,4.39,"mixed");
      rug(-3.73,4.54,7.69,3.21,"wood");
      trunk(-4.36,0,5.94,2.98);
      table(.61,7.47,4.62,2.21);
      bouquet(4.65,1.24,8.91); service(2.49,1.24,8.56);
      seat(2,5.63,1.74,-1);
      lamp(1.88,4.5,8.67); foliage(-3.24,5.31,9.27);
      break;
  }
}
