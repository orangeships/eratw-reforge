import { viewpoint } from "../koumakan/perspective.mjs";

// The width of a cell on a tabletop increases with distance and with
// foreshortening. Use its footprint for the rim instead of a fixed strip
// in world coordinates, which disappears on low or oblique views.
export function mountainView(kit,camera) {
  const v=viewpoint(kit,camera,true);
  const {tone:T,blend}=kit;
  const [cx,eye,cz,yaw,,focal=126]=camera;
  const {abs,min,max,cos,sin,floor,round}=Math;
  function solid(x,y,z,w,h,l,col) {
    if(typeof col==="function") return v.solid(x,y,z,w,h,l,col);
    v.solid(x,y,z,w,h,l,(a,b,r,f,i,j,d)=>{
      const unit=d/focal, row=unit/.6;
      const top=f==="top",side=f==="side";
      if(f==="under")return [" ","night"];
      if(top){
        const tip=abs(eye-y-h)||.01;
        const eu=min(a,w-a),ev=min(r,l-r);
        const rimX=eu<max(unit*abs(cos(yaw)),row*abs(x+a-cx)/tip);
        const rimZ=ev<max(unit*abs(sin(yaw)),row*abs(z+r-cz)/tip);
        const gleam=.74+.25*cos(a*2.94/w-.36);
        if(rimZ||rimX) {
          const end=x+a-cx;
          const ch=rimZ?"-":abs(end)<tip*.41?"|":end<0?"/":"\\";
          return [ch,T(col,gleam*(r<l/2?1.26:1.34))];
        }
        const wide=w>1.5&&l>1;
        const water=col==="night"||col==="shade";
        const ch=wide&&!water?".":" ";
        return [ch,T(col,gleam*.66)];
      }
      const u=side?r:a,span=side?l:w;
      const edge=min(u,span-u)<unit*1.06;
      const upper=h-b<row*1.09,lower=b<row*1.04;
      const base=side?.68:.95;
      if(edge&&h>.34)return ["|",T(col,base*(u<span/2?1.4:1.06))];
      if(upper||lower)return [upper?"=":"-",T(col,base*(upper?1.21:.89))];
      if(span<.53)return [u<span*.44?":":"'",T(col,base*.75)];
      if(side)return [u%.45<.14?":":" ",T(col,.5)];
      const relief=.74+.24*cos(u/span*3-.8);
      const ch=u<unit*2.5?":":h>.9?(u%.82<.08?"|":" "):".";
      return [ch,T(col,relief*(ch===":"?.86:.56))];
    });
  }
  // The vase and teapot sit on the supporting
  // plane. Blank cells between their edges hide the window behind them.
  function rest(x,y,z,rows,col,tag=0,lift=0) {
    const [a,b,d]=v.project(x,y,z);
    rows.forEach((row,j)=>{
      const start=row.search(/\S/),stop=row.trimEnd().length;
      if(start<0)return;
      for(let i=start;i<stop;i++){
        const ch=row[i];
        const c=typeof col==="function"?col(i,j,ch):col;
        v.cell(a+i-floor(row.length/2),b+1-rows.length+j-lift,d-.21,ch,c,ch===" "?0:tag);
      }
    });
  }
  function crock(x,y,z,type,glaze){
    const forms=[
      [" .===. "," |   | ","/ '  :\\","|  * :|"," \\___/ "],
      ["  _o_  "," /===\\ ","( '  :)"," \\___/ "],
      [" .---. "," |   | ","/ === \\"," '---' "],
      [" .---. "," \\ : / ","  '='  "],
    ];
    const face=abs(type)%forms.length;
    rest(x,y,z,forms[face],(i,j)=>j===0?"oak":i<3?blend(glaze,"ice",.42):T(glaze,i>4?.76:1));
  }
  function tea(x,y,z,glaze="mint"){
    rest(x,y,z,[
      "      o       ",
      "   .--^--.    ",
      " __/=====\\--. ",
      " \\   *   |  ) ",
      "  (  .  :)--' ",
      "   '----'     ",
    ],(i,j)=>j===1||j===2?"light":T(glaze,i>8?.82:1.2));
    for(const sign of [-1,1])rest(x+sign*.99,y,z-.09,[".---.","\\___/"," --- "],"pearl");
    rest(x,y,z,[" '","~ "],"steel",2,6);
  }
  function cover(x,y,z,w,h,l,c){
    v.solid(x,y,z,w,h,l,(a,b,r,f,i,j,d)=>{
      const unit=d/focal,row=unit/.6;
      if(f!=="top") {
        const edge=min(f==="side"?r:a,f==="side"?l-r:w-a)<unit;
        return [edge?"|":b<row?"_":h-b<row?"=":":",T(c,edge?1.1:f==="side"?.46:.76)];
      }
      const tip=max(.01,eye-y-h),u=min(a,w-a),t=min(r,l-r);
      const eu=max(unit*.94,row*abs(x+a-cx)/tip),ev=max(unit*.57,row*abs(z+r-cz)/tip);
      const fold=.85+.24*cos(a*4.1+r*.42);
      if(t<ev)return [r>l*.5?"=":"-",blend(c,"ice",r>l*.5?.52:.23)];
      if(u<eu)return [x+a<cx?"/":"\\",blend(c,"ice",.48)];
      const edge=t<ev*1.7||u<eu*1.75;
      const ch=edge?"'":fold>1.01?":":fold<.81?".":" ";
      return [ch,T(c,fold*(edge?1:.72))];
    });
    const [i,j,d]=v.project(x+w/2,y+h,z+l*.53);
    const diameter=abs(eye-y-h)*l*focal*.6/(d*d);
    if(diameter>8&&w>2.25){
      const motif=["  ^  ","< * >","  v  "];
      for(let t=0;t<3;t++)for(let u=0;u<5;u++) {
        const ch=motif[t][u];
        if(ch!==" ")v.cell(i+u-2,j+t-1,d*.82,ch,blend(c,"pearl",.69));
      }
    }
  }
  return {...v,solid,rest,crock,tea,cover};
}

// The moon is one curved silhouette. Interior marks describe two broad
// patches on the disc, leaving the narrow crescent as a single sweep.
export function mountainMoon(k,x,y,r,crescent=false){
  const {put,blend,field}=k;
  for(let j=-r;j<=r;j++){
    const a=Math.round(r*1.65*Math.sqrt(1-(j/(r+.23))**2));
    for(let i=-a;i<=a;i++){
      const u=i/(1.65*r),v=j/r;
      if(crescent&&(u-.47)**2+(v+.29)**2<.96)continue;
      const f=field(u*1.75,v*2.1,42);
      const ch=i===-a||i===a?"+":f>.53?"*":"#";
      put(x+i,y+j,ch,blend("ice","light",.29+.6*f));
    }
  }
}

