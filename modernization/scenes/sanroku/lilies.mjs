// Twin spring alcoves. A pair of bellflowers repeats on the quilts and the
// vine above them. Leave the paper walls and the middle of the floor black.
export function lilies(k) {
  const {put,text,line,stroke,windowSpan,tone:T,stamp,grain,mist,fill}=k;
  const {abs,round:R,sqrt,cos,sin,PI}=Math;
  function arch(cx,y,rx,ry,c) {
    let last=0;
    for(let i=-rx;i<=rx;i++){
      const u=i/rx,h=R(ry*sqrt(1-u*u));
      for(let j=Math.min(last,h);j<=Math.max(last,h);j++)
        put(cx+i,y-j,abs(u)<.53?"_":abs(u)>.94?"|":u>0?"\\":"/",T(c,.88-.15*u));
      last=h;
    }
  }
  function lily(x,y,col) {
    stamp(x-3,y-2,["\\  |  /"," '.|.' ","  \\*/  ","   '   "],[col,col,"light","jade"]);
    line(x,y+2,x-1,y+6,"jade");
    text(x-4,y+4,"'-.|/","leaf");
  }
  function garland(points,c) {
    stroke(points,"jade");
    points.slice(1,-1).forEach(([x,y],i)=>{
      text(x-1,y-1,i%2?"<,":"'.>","leaf");
      if(i%2) return;
      line(x,y+1,x-1,y+3,"jade");
      text(x-2,y+3,"/\\",c);text(x-3,y+4,"'vv'",c);
      put(x-1,y+5,".","light",1);
    });
  }
  // Far shore, near reeds and a thin crescent.
  const cx=114;
  for(let dx=-31;dx<=31;dx++) {
    const x=cx+dx, high=R(24-15*sqrt(1-(dx/31)**2));
    const ridge=R(27+3*sin(dx*.11)+2*cos(dx*.23));
    for(let y=high;y<40;y++) {
      if(y===ridge)put(x,y,"-","steel");
      else if(y===ridge+1&&dx%3!==0)put(x,y,".","slate");
      else if(y>34&&sin(dx*.23+y*4)>.44)put(x,y,"-",T("jade",.72));
      else if(y<ridge-3&&grain(x,y)<.012)put(x,y,".","ice",2);
      windowSpan(x,y,1);
    }
  }
  for(let j=-4;j<=4;j++)for(let i=-7;i<=7;i++)
    if((i/7)**2+(j/4)**2<=1&&((i-2)/7)**2+((j+1)/4)**2>1) {
      put(121+i,18+j,"*","pearl");
      windowSpan(121+i,18+j,1);
    }
  arch(cx,24,32,16,"wood");arch(cx,24,34,17,"bark");
  for(const x of [80,82,146,148])line(x,24,x,40,"wood");
  for(const x of [93,135])line(x,13,x,39,"bark");
  for(const x of [84,89,139,143]){
    const h=4+x%6;
    line(x,39,x-2,39-h,"jade");text(x-3,38-h,"<>","leaf");
  }
  text(77,40,"_".repeat(74),"oak");text(79,41,"-".repeat(70),"wood");
  for(const x of [81,143])text(x,42,"\\/","wood");
  for(const x of [9,68,157,194]){
    line(x,0,x,47,x===68?"wood":"bark");
    line(x+2,4,x+2,47,"shade");
    text(x-1,6,"[==]","wood");text(x-1,45,"[__]","wood");
  }
  for(const j of [0,2])stroke([[0,9+j],[69,3+j],[157,3+j],[199,7+j]],j?"shade":"wood");
  stroke([[0,52],[69,46],[157,46],[199,50]],"bark");
  for(const [x,u] of [[61,17],[93,79],[136,171]])line(x,47,u,71,T("wood",.45));
  for(const [x,y,w] of [[2,63,40],[68,57,26],[118,65,28],[76,70,31],[140,52,30]])
    text(x,y,"-".repeat(w),"shade");
  garland([[7,4],[18,9],[29,12],[42,13],[54,11],[63,8],[70,3]],"mint");
  garland([[155,3],[163,8],[170,10],[181,11],[189,8],[198,3]],"pearl");
  garland([[67,5],[75,9],[79,12],[84,12],[92,10],[101,5]],"mint");

  function quilt(x,y,w,d,hue) {
    const u=x+d,b=y-11,end=x+w-1;
    fill(x,y,w,6);
    for(let j=0;j<=11;j++){
      const a=u-R(d*j/11),width=w-12+R(12*j/11);
      text(a,b+j," ".repeat(width),"night");
      put(a,b+j,d>0?"/":"\\",hue);
      put(a+width-1,b+j,d>12?"/":"\\",T(hue,.78));
      if(j===0||j===3||j===10)text(a,b+j,"-".repeat(width),T(hue,j===3?1:.65));
    }
    for(const a of [x+2,end-3]){
      line(a,y+2,a,y+7,"wood");text(a-1,y+7,"[_]","wood");
    }
    for(const a of [x,end])line(a,y,a,y+5,"wood");
    for(let i=0;i<w;i++){
      put(x+i,y,"_",hue);
      put(x+i,y+3+R(cos(i/w*PI*6)),"~",T(hue,.78));
      if(i%9===4)put(x+i,y+2,"+",hue);
      put(x+i,y+5,"-",T("wood",.83));
    }
    text(u+3,b+1,"(____________)","pearl");text(u+6,b+2,"'----------'","steel");
    for(let i=0;i<3;i++)text(x+R(w*(.41+i*.13)),y-4-i%2,i===1?"\\|/":"*","pearl");
    const mid=u+R((w-12)/2);
    arch(mid,b-3,R((w-12)/2),6,"wood");
    arch(mid,b-3,R((w-12)/2)-2,5,"bark");
    for(const a of [u,u+w-12])line(a,b-4,a,b,"wood");
    text(mid-4,b-5,"-.\\|/.-",hue);text(mid-1,b-4," V ",hue);
  }
  quilt(8,57,57,17,"mint");quilt(147,54,47,-4,"rose");
  for(const [x,y,c] of [[32,22,"mint"],[52,25,"pearl"],[167,21,"rose"],[180,24,"pearl"]]){
    lily(x,y,c);line(x-1,y+6,x+2,y+12,"jade");
    text(x+1,y+8,".-'","leaf");
    text(x-2,y+10,"'-.","jade");
    text(x-1,y+12,"(_._)","wood");
  }
  for(const [x,y,w] of [[24,35,36],[161,37,26]]){
    text(x,y,"_".repeat(w),"oak");
    for(const u of [x+4,x+w-6])text(u,y+1,"\\/","bark");
  }
  for(const x of [94,126]){line(x,53,x,60,"bark");text(x-1,60,"(_)","wood");}
  stroke([[88,52],[94,48],[126,48],[133,52],[88,52]],"oak");
  text(88,53,"'----._______________________________.----'","wood");
  stamp(111,46,["  ___  ","  ) (  "," (   ) ","  '-'  "],["pearl","cyan","steel","ice"]);
  lily(115,39,"pearl");
  stamp(96,48,[" .-.   .-. "," (_)   (_) "],"mint");
  mist(98,47,5,"steel");
  for(const [x,y] of [[23,16],[49,21],[60,18],[78,26],[96,14],[139,27],[152,20],[186,18]])
    put(x,y,".","light",2);
}
