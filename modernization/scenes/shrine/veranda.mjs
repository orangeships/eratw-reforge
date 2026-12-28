// Looking down the engawa. Only the garden behind the lintel receives
// weather. The bell cord, post caps and railing are in front of that plane.
export function veranda(id,k) {
  const {put,line,text,stamp,stroke,round:R,windowSpan,tone:T,fill,post,stars}=k;
  stars(135,15,63,17,16);
  for(let x=134;x<200;x++){
    const y=R(29+Math.sin((x-132)*.14)*2+Math.sin(x*.32)*2);
    put(x,y,"-","steel");put(x,y+1,".","slate");
    if(x%4===1)text(x,49+x%6,"~~","jade",3);
  }
  // Pond and stepping stones, seen through the nearest bay.
  for(const [x,y,w] of [[180,43,3],[186,47,5],[191,52,7],[189,60,10],[179,67,13]]){
    text(x-w,y,"_".repeat(2*w),"steel");text(x-w+1,y+1,"-".repeat(2*w-1),"slate");
  }
  stamp(156,31,["      ^","    _/ \\_"," .-'====='-.","   |   |","   |   |","   |___|","    ) (","   /___\\"],"steel");
  text(160,34,"***","light",1);text(160,35,"###","oak",1);
  stroke([[199,16],[191,19],[172,20],[157,25]],"bark");
  stroke([[193,18],[178,16],[169,13]],"wood");
  for(const [x,y] of [[166,14],[176,16],[181,19],[161,23],[174,21],[191,16]]){
    text(x-2,y,".o*o.","plum");text(x-1,y-1,"*.'","rose");
  }
  for(let j=15;j<69;j++){
    const left=j>39?R(131+(j-39)*19/31):134;
    windowSpan(left,j,200-left);
  }

  const vx=117,vy=29;
  for(let i=0;i<8;i++){
    const x=5+19*i;
    line(x,71,vx+(x-vx)*.13,35,T("wood",i%2?.63:.9));
    if(i===0||i===7)line(x+1,71,vx+(x+1-vx)*.13,35,"wood");
  }
  for(const y of [36,40,47,59,70]){
    const d=(y-vy)/(71-vy);
    text(R(vx-112*d),y,"-".repeat(R(133*d)),"shade");
  }
  // Short broken reflections under the paper doors.
  for(const [x,y,w] of [[110,39,7],[106,42,11],[102,46,12],[84,53,16],[76,55,10],[70,59,17],[53,64,29]])
    text(x,y,"-".repeat(w),T("oak",.46),1);
  for(const x of [0,33,70,112,136])line(x,0,116,26,"bark");
  for(const y of [8,15,21,25]){
    const r=(29-y)/29;
    line(116-99*r,y,116+39*r,y,"wood");
  }
  // Paper screens grow wider towards the near end. Leave their centres black.
  const jambs=[[-11,-5,79],[35,5,64],[68,14,50],[89,20,41],[102,23,36]];
  for(let j=1;j<jambs.length;j++){
    const [x,t,b]=jambs[j-1],[u,h,l]=jambs[j];
    for(const p of [0,.12,.19,.78,.93,1])
      line(x,t+p*(b-t),u,h+p*(l-h),p===0||p===1?"oak":"bark");
    for(const p of [.25,.5,.75]){
      const a=x+(u-x)*p;
      line(a,t+(h-t)*p,a,b+(l-b)*p,T("wood",.69));
    }
    post(u-1,h,3,l-h,"bark");
    put(u-4,(l+h)*.5,"o","oak");
  }
  for(const y of [23,35])text(102,y,"-".repeat(31),"wood");
  for(const x of [106,116,126])fill(x,24,1,11,"|","bark");
  for(const y of [12,14])line(125,23,199,y,"wood");
  for(let x=134;x<200;x++){
    const low=R(23-(x-125)*9/74);
    if(low>15) fill(x,15,1,low-15);
  }
  for(const [x,t,b,w] of [[130,20,39,3],[138,18,50,4],[149,15,71,6]]){
    post(x,t,w,b-t,"bark");
    text(x-1,t,"=".repeat(w+2),"oak");
    text(x-1,b,"_".repeat(w+2),"steel");
  }
  line(131,39,150,70,"wood");
  line(144,13,144,17,"oak");
  stamp(141,17,[" .--. ","(    )"," '==' ","  ||  ","  []  "],["oak","mint","jade","wood","pearl"]);
  for(let j=0;j<5;j++)put(143,22+j,j===4?"v":"|","rose",1);
}
