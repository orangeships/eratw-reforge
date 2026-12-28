import { storeKit } from "../storeroom-furniture.mjs";

export function cellar(id,k) {
  const {stamp:D,text:S,line:L,put:P,tone:T}=k;
  const {room,lamp,post,rack,chest,caseBox,jar,ash}=storeKit(k,id===910?89:123,"steel");
  room(22,171,44,7);
  // Heavy masonry returns at the end of the service corridor.
  for(const [x,w] of [[25,12],[40,12],[55,12],[70,12],[85,12],[100,12],[115,12],[130,12],[145,12],[160,9]]){
    for(let y=9;y<42;y+=6)S(x,y,"["+"-".repeat(w-2)+"]",T("steel",.32));
  }
  function arch(x){
    for(const d of [-1,1]){
      post(x+d*23-2,22,23,"slate",5);
      for(let i=0;i<=24;i++){
        const b=Math.round(22-13*Math.sqrt(1-(i/25)**2));
        for(let j=0;j<4;j++)P(x+d*i,b+j,j===0||j===3?i<10?"_":d>0?"\\":"/":i%6?":":"|",T("steel",j===0?1:.55));
      }
      L(x+d,21,x+d,43,"slate");
      S(x+d*6-1,32,"(o)","oak");
    }
  }
  function barrel(x,y,r) {
    const h=Math.round(1.58*r);
    for(let j=0;j<=h;j++){
      const a=r-Math.round(2*(j/h*2-1)**2);
      for(let i=-a;i<=a;i++){
        const hoop=j===2||j===h-2||j===0||j===h,edge=Math.abs(i)===a;
        P(x+i,y-h+j,edge?"|":hoop?"=":i%4===0?"|":i%4===1?":":" ",
          hoop?T("steel",.87):T("wood",.81+.37*Math.cos(i*.2+.95)));
      }
    }
    S(x-r+3,y-h-1,"_".repeat(2*r-5),"oak");
    S(x-1,y-Math.round(h/2),"(o)","oak");
  }
  if(id===910){
    // The weigh station has an open balance hung from a short beam.
    lamp(96,8);
    post(85,25,23,ash);
    S(74,46,"[=======(@)=======]","oak");
    S(65,27,"=".repeat(42),"oak");
    for(const x of [73,99]){
      for(const d of [-1,1])L(x,27,x+d*7,36,"steel");
      D(x-7,36,["\\_____________/"," '._________.' "],"oak");
    }
    // Preserve jars in a recessed alcove. Garlic hangs from the lintel.
    const [a,b,z]=rack(7,11,57,[10,10,11]);
    for(const [i,y] of [a,b,z].entries()){
      jar(19,y,6,i?"jade":"plum","bark",i===1);
      if(i===2)caseBox(30,y,24,8);
      else { jar(34,y,7,"wood","wine");jar(50,y,5,"steel","bark"); }
    }
    for(const x of [119,132,148]){
      L(x,4,x,12,"wood");
      for(let i=0;i<3;i++)D(x-3+i%2*2,11+i*4,["  /|\\ "," (|||)","  '-' "],"oak");
    }
    barrel(131,48,10);barrel(159,53,13);barrel(180,61,10);
    const fruit=["leaf","pearl","oak"];
    for(let j=0;j<2;j++) for(let i=0;i<5+j;i++){
      const x=25+i*7-j*3,y=49+j*4;
      D(x,y,["   /'  "," .-v-. ","( '   )"," '---' "],fruit[(i+j)%3]);
    }
    caseBox(20,66,45,10,"wood");barrel(114,63,12);
  }else{
    arch(120);lamp(117,17,"wood");
    const [a,b,z]=rack(30,9,62,[9,10,10]);
    for(const [x,y,w] of [[39,a,39],[39,b,19],[64,b,18],[41,z,36]])caseBox(x,y,w,8,"wood");
    barrel(154,48,11);barrel(178,54,12);
    chest(16,65,48,16,"bark");chest(22,46,35,13,"wood");
    chest(63,59,33,13,"steel");
    // Stand of long spears, ferrules caught in two horizontal rests.
    for(const [x,y] of [[144,18],[153,11],[162,14],[172,17]]){
      L(x,y+5,x+6,62,"oak");
      D(x-2,y,["  ^  "," /|\\ ","/ | \\","\\ | /"," \\|/ ","  =  "],"ice");
    }
    for(const x of [141,181])post(x,38,27,"wood");
    for(const y of [41,59])S(139,y,"=".repeat(48),"wood");
  }
}
