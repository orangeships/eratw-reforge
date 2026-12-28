import { viewpoint } from "../koumakan/perspective.mjs";

// The second deck looks down into the ship. Its handrails and long
// observation ports distinguish it from the lower enclosed passage.
const views = {
  "ruins-hallway2": [1.92,2.32,-1,-.31,30,115],
  "ruins-archive2": [-3.92,3.5,-1,.38,23,119],
  "ruins-toilet": [4.1,2.45,-.4,-.38,29,119],
  "ruins-bath": [-4.4,3.75,-1,.43,21,120],
  "ruins-dining": [4.98,3.27,-.6,-.46,27,121],
};

export function drawShipDeck(id,kit) {
  const camera=views[id];
  const {solid,project,cell,stamp,floorSeam}=viewpoint(kit,camera);
  const {tone,blend,grain,stars,planet,mist}=kit;
  const {abs,round,min,max,cos,sin,PI}=Math;
  const hall=id==="ruins-hallway2", archive=id==="ruins-archive2";
  const bath=id==="ruins-bath", dining=id==="ruins-dining";
  const end=hall?32:14, high=hall?5.6:6.5, half=hall?3.6:8;
  const accent=archive?"oak":"cyan";
  const black=[" ","night"];
  const seam=(n,w)=>abs(n-round(n/w)*w);
  function join(start,end,ink,ch) {
    const [a,b,d]=project(...start), [x,y,z]=project(...end);
    if(d<.3||z<.3)return;
    const count=max(1,abs(a-x),abs(b-y));
    if((ch==="/"||ch==="\\")&&abs(y-b)<.32*abs(x-a))ch="-";
    for(let k=0;k<=count;k++){
      const t=k/count, depth=1/((1-t)/d+t/z);
      cell(round(a+(x-a)*t),round(b+(y-b)*t),depth*.991,ch,ink);
    }
  }

  // Leave the metal dark. A narrow catch on the top edge, a quiet return
  // face, and the opposite edge are enough to describe the section.
  function beam(x,y,z,w,h,l,c="steel") {
    solid(x,y,z,w,h,l,(a,b,r,f,i,j,d)=>{
      const side=f==="side", u=side?r:a, span=side?l:w;
      const bevel=d/175, edge=min(u,span-u)<bevel;
      if(f==="top"||f==="under"){
        if(min(r,l-r)<bevel*2)return ["-",tone(c,r<l*.5?1:.63)];
        if(edge)return [floorSeam(a+x),tone(c,.85)];
        return black;
      }
      if(h-b<bevel*1.5||b<bevel*.92)return [h<.25?"=":"-",tone(c,(side?.74:1)*(b<h*.5?.74:1.28))];
      if(edge||span<.32)return ["|",tone(c,(side?.65:1)*(.56+.58*b/h))];
      return black;
    });
    if(w>1)join([x,y+h,z],[x+w,y+h,z],c,h<.25?"=":"-");
    if(h>1&&l>0){
      join([x,y,z],[x,y+h,z],tone(c,.96),"|");
      join([x+w,y,z],[x+w,y+h,z],tone(c,.71),"|");
    }
    if(l>1&&w>.08) {
      const u=x<camera[0]?x+w:x;
      join([u,y+h,z],[u,y+h,z+l],tone(c,.84),floorSeam(u));
    }
  }
  function dash(x,h,z,count=3,c=accent) {
    stamp(x,h,z,["=".repeat(count)],c,6);
  }
  function steam(x,h,z,n=7) {
    const [a,b]=project(x,h,z);
    if(a>6&&a<194&&b>n&&b<70)mist(a,b,n,"steel");
  }
  if(hall||bath||dining){
    // Paint space first. Solid rims and posts cut the view off at depth.
    stars(0,2,200,37,61);
    if(hall)planet(19,22,5);
    if(bath)planet(106,21,8);
    if(dining)planet(91,23,7);
  }
  const width=half*2;
  solid(-half,-.2,-1,width,.2,end+1,(a,b,r,f,i,j,d)=>{
    const x=a-half,z=r-1;
    if(hall&&abs(x)>2.25)return black;
    if(hall&&abs(abs(x)-1.9)<d/200)return [floorSeam(x),tone("cyan",.66)];
    if(seam(x,hall?2.25:3.2)<d/212)return [floorSeam(x),tone("steel",.68)];
    if(seam(z,3.6)<min(.16,d*d/(camera[1]*148)))return ["-","slate"];
    return black;
  });
  solid(-half,high,-1,width,.23,end+1,(a,b,r,f,i,j,d)=>{
    if(abs(abs(a-half)-half*.66)<d/190)return [floorSeam(a-half),"slate"];
    return black;
  });
  // Bevelled port coaming with one lit inner edge. Even the outer gallery
  // is sealed glass; no precipitation mask belongs on this deck.
  function port(x,z,w,side) {
    solid(x,0,z,side?.15:w,high,side?w:.15,(a,b,r,f,i,j,d)=>{
      const u=side?r:a, k=abs(u-w*.5);
      const horizontal=min(high-.74-b,b-.94);
      const vertical=w*.5-.49-k;
      const cut=min(horizontal,vertical,(horizontal+vertical-.71)*.73);
      if(cut>.12)return null;
      const bar=vertical<horizontal?"|":"-";
      const ch=max(vertical,horizontal)<.74?(u<w*.5)===(b>high*.5)?"/":"\\":bar;
      if(cut>-.05)return [ch,"steel"];
      if(cut<-.24&&cut>-.39)return [ch,"slate"];
      return black;
    });
  }
  if(bath||dining)port(-half,end,width,false);
  else solid(-half,0,end,width,high,.22,()=>black);
  for(const sign of [-1,1]) {
    const x=sign*half-(sign>0?.18:0);
    if(hall&&sign<0)port(x,-1,end+1,true);
    else solid(x,0,-1,.2,high,end+1,()=>black);
    for(let z=end;z>=1;z-=hall?5:6) {
      const dx=x-sign*.18;
      beam(dx,0,z-.3,.24,high,.32,"slate");
      beam(dx-.08,high-1.04,z-.39,.39,1.04,.51);
      if(sign===1)beam(-half,high-.24,z-.3,width,.24,.32,"slate");
    }
    for(const h of [.22,high-.51])beam(x-sign*.06,h,-1,.12,.11,end+1,"slate");
  }
  function fixture(x,z,w) {
    beam(x,high-.47,z,w,.22,.51,"slate");
    beam(x+.12,high-.52,z+.07,w-.24,.05,.38,"ice");
  }
  function hatch(x,z,w) {
    beam(x,0,z,w,3.88,.27);
    for(let a=0;a<2;a++)beam(x+.16+a*(w-.32)/2,0,z-.06,(w-.32)/2,3.61,.08,"slate");
    dash(x+w/2,3.75,z-.03,5);
    dash(x+w*.81,1.66,z-.09,2,"oak");
  }
  if(hall){
    hatch(-1.47,end-.31,2.94);
    for(let z=4;z<end;z+=5){
      fixture(-.79,z,1.58);
      for(const s of [-1,1])beam(s*2.2,0,z,.1,1.4,.1);
      const x=half-.33;
      beam(x,0,z+.58,.18,3.91,3.42);
      for(let i=0;i<2;i++)beam(x-.04,0,z+.72+i*1.56,.1,3.77,1.56,"slate");
      dash(x-.08,3.35,z+2.26,3);
      beam(-3.37,0,z-.1,.26,high,.24,"steel");
    }
    for(const s of [-1,1]){
      for(const h of [.61,1.32])beam(s*2.2,h,2,.11,.1,27,h>1?"steel":"slate");
    }
    // A change of level on the left leads back down to the first deck.
    for(let i=0;i<7;i++)beam(-3.42,.18*i,6+.44*i,1.19,.16,.43);
    return;
  }
  function table(x,z,w,l,h){
    for(const a of [x+.23,x+w-.42])for(const b of [z+.15,z+l-.4])beam(a,0,b,.2,h,.25);
    beam(x,h-.16,z,w,.16,l);
    for(const a of [x,x+w])join([a,h,z],[a,h,z+l],"steel",floorSeam(a));
    join([x,h,z+l],[x+w,h,z+l],"steel","-");
    join([x,h-.18,z],[x+w,h-.18,z],"steel","-");
    join([x,h,z],[x+w,h,z],"ice","=");
  }
  function seat(x,z,back,col) {
    beam(x+.53,0,z+.33,.21,.67,.32);
    beam(x,.61,z,1.28,.19,1.03,col);
    solid(x,.77,z+(back?.91:0),1.28,.93,.12,(a,b)=>[
      b>.76||b<.12?"=":abs(a-.64)+abs(b-.46)<.16?"+":":",tone(col,.74+.39*sin(PI*a/1.28))
    ]);
    const a=z+(back?.91:0);
    join([x,.77,a],[x,1.7,a],col,"|");
    join([x+1.28,.77,a],[x+1.28,1.7,a],col,"|");
  }
  if(archive){
    hatch(-1.63,13.71,3.26);
    // Banked file shelves. The bound collections share muted spine colours
    // and paper bands; pulled ledgers lie on the sorting desk.
    function rack(x,z,w,h){
      beam(x,0,z+.91,w,h,.1,"slate");
      for(const i of [0,w-.15])beam(x+i,0,z,.15,h,1.05);
      const levels=round(h/1.2);
      for(let j=0;j<=levels;j++){
        const y=j*h/levels;
        beam(x,y,z,w,.1,1,"slate");
        if(j===levels)break;
        for(let i=.29;i<w-.58;i+=.49){
          const pick=grain(round(i*11),j,round(z*13));
          if(pick<.09)continue;
          const c=pick<.4?"wood":pick<.62?"slate":pick<.81?"violet":"steel";
          const hh=.73+pick*.25;
          solid(x+i,y+.12,z+.05,.42,hh,.71,(a,b,r,f)=>{
            if(b>hh-.1||abs(b-.24)<.08)return ["-",tone(c,1.26)];
            if(a<.125)return ["|",tone(c,1.12)];
            return [":",tone(c,f==="side"?.45:.76)];
          });
        }
      }
    }
    for(const x of [-7.63,2.16])rack(x,12.81,5.43,5.49);
    for(const z of [9.31,5.92])rack(3.01,z,4.43,4.62);
    rack(-7.31,9.11,3.85,4.78);
    table(-4.34,5.42,5.35,2.41,1.26);
    for(let i=0;i<4;i++)beam(-3.91,1.26+i*.13,6.05,1.26,.13,.92,i%2?"wood":"steel");
    for(const x of [-1.81,-.89])beam(x,1.27,5.84,.88,.07,1.28,"oak");
    seat(-1.51,8.21,true,"slate");
    fixture(-3.61,8.6,3.42);
    beam(-1.94,1.26,7.39,2.39,1.34,.12);
    stamp(-.74,2.24,7.35,["---   ---","     ----","   ----- "],"jade",6);
    return;
  }
  if(bath) {
    fixture(-5.01,10,2.71);
    // A wide oval in the plane of the deck. The near return is darker
    // than the lip; the water carries sparse, moving silver reflections.
    const cx=1.24,cz=8.58,rx=5.94,rz=4.17;
    for(let j=0;j<600;j++){
      const a=PI*j/300, x=cx+rx*sin(a), z=cz-rz*cos(a);
      const [i,top,d]=project(x,.69,z),[,base]=project(x,0,z);
      for(let y=top;y<=base;y++) {
        const line=y===base||y===top+1;
        cell(i,y,d,line?"-":y===top?"=":":",tone("steel",line?.85:y===top?1.2:.49));
      }
    }
    solid(cx-rx,.69,cz-rz,2*rx,.08,2*rz,(a,b,r,f,i,j)=>{
      const u=a/rx-1,v=r/rz-1,q=u*u+v*v;
      if(q>1)return null;
      if(q>.86)return [q>.96?"=":"-",tone("ice",q>.96?.89:.43)];
      if(q>.8)return ["-","slate"];
      const crest=sin(i*.16+j*.54)*cos(j*2.61-i*.07);
      if(crest<.28)return black;
      return [crest>.68?"~":"-",blend("jade","ice",crest-.32),crest>.76?3:0];
    });
    for(const x of [-1.78,2.18]){
      beam(x,.64,12.13,.46,1.43,.38);
      beam(x,2,11.36,.46,.15,1.08,"ice");
      stamp(x+.21,1.91,11.32,["||","||","||","||","||","||","||"],"cyan",5);
      steam(x+.24,1.29,10.53);
    }
    for(let i=0;i<3;i++)beam(-1+i*.16,.2*i,3.43+i*.35,4.1-i*.32,.19,.54);
    table(-6.84,6.69,2.91,1.23,.83);
    for(let i=0;i<3;i++)beam(-6.23,.83+i*.15,6.87,1.34,.15,.86,i%2?"jade":"ice");
    steam(3.08,1.11,7.44,9);
    return;
  }
  if(dining){
    for(const x of [-4.25,.58])fixture(x,9.43,2.81);
    for(const x of [-4.89,1.24]){
      beam(x,4.16,8.18,1.94,.16,.46,"ice");
      for(const a of [x+.12,x+1.71])beam(a,4.28,8.32,.07,2.21,.07,"slate");
      dash(x+.97,4.15,8.15,11,"oak");
    }
    table(-5.11,6.26,9.42,3.77,1.18);
    for(const z of [4.99,10.21])for(let i=0;i<4;i++){
      const x=-4.63+i*2.33,back=z>8;
      if(back||i===0||i===3)seat(x,z,back,back?"steel":"jade");
      const tray=z+(back?-1.21:2.07);
      stamp(x+.63,1.71,tray,["     o     ","  .--^--.  "," /       \\ ","(=========)"," '-------' "],(i,j)=>j<2?"oak":j===3?"ice":"steel");
      beam(x+1.21,1.18,tray,.23,.32,.23,"mint");
    }
    for(const x of [-3.97,.71])steam(x,1.61,9,5);
    // Service counter and a sliding hatch to the galley.
    beam(-7.44,0,8.2,1.38,1.38,4.75);
    beam(-7.57,1.38,8.08,1.73,.11,4.97,"ice");
    for(const z of [8.2,12.62])beam(-7.38,1.5,z,.16,2.06,.15);
    beam(-7.38,3.56,8.2,1.19,.26,4.57);
    for(let j=0;j<4;j++)beam(-6.96,1.5+j*.11,9,.67,.1,.67);
    return;
  }
  if(id==="ruins-toilet"){
    fixture(-1.36,8.91,3.46);
    for(let i=0;i<4;i++)beam(-6.92+i*2.74,0,9,.18,4.48,4.73);
    beam(-7,4.42,8.96,8.55,.22,4.74);
    for(let i=0;i<3;i++){
      const x=-6.71+i*2.74;
      if(i===2){
        beam(x+.69,0,12.02,1.32,1.71,.67);
        beam(x+.93,0,11.14,.87,.73,1.03);
        beam(x+.62,.71,10.91,1.51,.14,1.68,"ice");
        beam(x+1.19,1.57,11.94,.24,.07,.08,"cyan");
        beam(x+.31,1.21,10.81,.34,.44,.49);
        continue;
      }
      beam(x,.39,9,2.49,3.89,.17);
      const [a,b,d]=project(x+1.25,3.34,8.92);
      for(let j=0;j<48;j++)cell(a+round(6*cos(j*PI/24)),b+round(3.5*sin(j*PI/24)),d-.45,"o","steel");
      dash(x+1.21,3.34,8.7,4,"mint");
      beam(x+1.89,1.91,8.76,.4,.09,.23,"oak");
    }
    table(3.19,7.52,3.92,2.04,1.33);
    beam(3.23,1.32,9.37,3.76,2.76,.18);
    beam(3.58,1.41,9.29,3.01,2.33,.11,"slate");
    for(const x of [4.14,4.45,5.46])join([x,2.68,9.21],[x+.73,3.41,9.21],"slate","/");
    solid(3.91,1.32,7.94,2.23,.28,1.07,(a,b,r,f)=>{
      if(f==="top")return [min(a,2.23-a,r,1.07-r)<.16?"=":"~","cyan"];
      return [b>.14?"=":":",b>.14?"ice":"steel"];
    });
    stamp(4.98,2.02,8.51,[".---.","|   v","|   :"],"ice");
    dash(5.11,3.95,9.18,9);
    beam(6.42,1.33,8.34,.38,.51,.42,"jade");
    beam(2.06,1.83,8.76,.9,1.14,.56);
    beam(2.2,1.39,8.7,.58,.71,.08,"ice");
    for(const x of [-3.4,2.21])beam(x,0,5.03,.11,.03,2.27,"slate");
    for(const z of [5.05,7.24])beam(-3.4,0,z,5.61,.03,.06,"slate");
    return;
  }
  throw Error("Unknown ship deck " + id);
}
