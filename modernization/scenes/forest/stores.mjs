import { storeKit } from "../storeroom-furniture.mjs";

// Sealed rooms. The gable at the back, not a view outside, is the light well.
export function forestStore(id,k) {
  const {text:S,put:P,line:L,stroke:U,stamp:D,tone:T,fill:F,blend:M}=k;
  const {room,beam,post,rack,lamp,chest,caseBox,books,jar,ladder,ash}=
    storeKit(k,id===515?111:id===528?75:126,id===515?"wood":id===528?"steel":"violet");
  function bottle(x,y,c,long=false) {
    const h=long?10:8;
    S(x-2,y-h,"[===]","oak");
    F(x-1,y-h+1,3,h-6," ","night");
    for(const dx of [-1,1])L(x+dx,y-h+1,x+dx,y-6,c);
    D(x-4,y-5,["  /   \\  "," /-~~~-\\ ","( ':::..)", " \\:::::/ ","  '---'  "],[c,c,M(c,"ice",.38),c,c]);
  }
  function table(x,y,w,c) {
    for(const a of [x+3,x+w-7])post(a,y-1,12,ash);
    for(let j=6;j>=0;j--)S(x+j,y-j,(j===6?"_":j%2?".":"-").repeat(w-j*2),T(c,j===6?1.2:.5));
    beam(x-1,y,w+2,c);
  }
  function peak(x,y,w){
    for(const d of [-1,1]){
      for(let i=0;i<3;i++)L(x,y+i,x+d*w,y+i+15,T(ash,[.48,1,.56][i]));
      post(x+d*(w-1)-2,y+17,30,T(ash,.82));
    }
  }
  if(id===515){
    room(20,181,45,9);peak(103,0,38);
    const [a,b,z]=rack(122,10,62,[10,9,9]);
    books(130,a,18,4);books(152,a,22,3);
    for(const [x,c] of [[135,"cyan"],[148,"violet"],[164,"jade"]])bottle(x,b,c);
    books(132,z,19,3);caseBox(156,z,19,8);
    lamp(106,18);ladder(169,60,-21,48);
    const [top,base]=rack(23,14,47,[13,12]);
    jar(36,top,8,"jade");books(49,top,13,4);
    caseBox(30,base,29,9,ash);
    // A witch's broom rests obliquely against the bookcase.
    for(let i=0;i<2;i++)L(13+i,10,40+i,49,i?"oak":"wood");
    for(let i=-10;i<=10;i++)L(38+Math.round(i*.35),45,48+i,62-Math.round(i*.34),
      T("oak",.98+.27*Math.cos(i*.42)),i%3?"'":"\\");
    for(let i=0;i<3;i++)L(36,47+i,45,44+i,"jade");
    chest(68,59,43,14,"wood");books(72,43,19,4);
    // A cluster of dried mushrooms and an uncorked flask on a packing crate.
    chest(125,66,37,14,ash);
    bottle(151,50,"cyan",true);
    for(const [x,y,c] of [[126,49,"violet"],[136,51,"mint"]]){
      D(x,y-8,["   .--.   "," .' *  '. ","/ *   *  \\","(========)","    ||    ","   (  )   ","   (  )   ","   '--'   "],[c,c,c,c,"steel","ice","steel","steel"]);
    }
  }else if(id===528){
    room(25,174,47,10);peak(100,0,42);
    const [a,b,z]=rack(19,13,52,[9,9,9]);
    const spool=(x,y,c)=>{
      S(x-4,y-7,"[=======]",ash);
      for(let j=2;j<7;j++)S(x-3,y-j,j%2?"|:::::|":"|=====|",T(c,j%2?.83:1.12));
      S(x-4,y-1,"[=======]",ash);
    };
    for(const [x,c] of [[30,"violet"],[43,"mint"],[56,"rose"]])spool(x,a,c);
    books(28,b,23,4,"plum");caseBox(27,z,31,7,"plum");
    lamp(81,13,"plum");
    // Tailor's dummy. The waist seam, neck block and curved hem read as
    // cloth even with all thread colours removed.
    post(137,32,16,ash,3);
    U([[128,48],[138,44],[149,48]],"steel");
    D(135,9,[" .-o-. "," |:::| ","_|:::|_"],"oak");
    for(let j=0;j<25;j++){
      const r=[7,11,13,14,14,13,12,10,9,8,8,8,9,10,11,12,13,14,15,16,16,17,17,18,18][j];
      for(let i=-r;i<=r;i++){
        const seam=j===10||j===11||j===23, left=i<0;
        const edge=j<3||j>11?left?"/":"\\":left?"\\":"/";
        const col=seam?"oak":Math.abs(i)===r?"pearl":left?"rose":"plum";
        P(138+i,12+j,Math.abs(i)===r?edge:seam?"=":j===24?"~":i===0?"|":Math.abs(i/r+.5)<.17?":":i>r*.4?".":" ",T(col,left?.96:.73));
      }
    }
    D(135,22,["( >o< )","  / \\  "],"light");
    chest(153,62,38,15,"plum");
    table(37,55,69,"steel");
    // Cast-iron handwheel, arm, presser foot and wooden base.
    D(53,38,[
      "      ___             _             ",
      "     (___)         .-' '-.          ",
      "   .---|-----------|  o  |---.      ",
      "  / .--------.     '.___.'    \\     ",
      " ( (o)  .-.  '---.        .-.-.)    ",
      "  \\___.'         |  **   / /|\\ \\    ",
      "    ||           |      (---o---)   ",
      "    ||           | *  *  \\ \\|/ /    ",
      "    |'           /     .--'---'     ",
      "   _|_         _/______|            ",
      " .================================. ",
      " |______.__________________.______| ",
    ],["oak","oak","steel","ice","steel","steel","ice","steel","steel","oak","oak",ash]);
    spool(46,53,"rose");spool(96,53,"jade");
    for(let j=0;j<6;j++)S(60-j,50+j,"~.....................~",j===5?"rose":"plum");
  }else{
    room(14,161,46,7);peak(121,1,37);
    const shelves=rack(16,10,73,[11,10,10],"steel");
    for(const [i,y] of shelves.entries()){
      if(i===2)caseBox(24,y,26,8,"plum");
      if(i===0)books(58,y,19,4);
      for(const x of i===0?[29,44]:i===1?[31,45,65,76]:[60,73])
        bottle(x,y,["mint","cyan","violet","rose"][(i+x)%4],x%2===0);
    }
    for(let j=0;j<4;j++)for(let i=0;i<3;i++)caseBox(134+i*16,22+j*8,14,7,"steel");
    lamp(107,12);
    chest(144,66,41,14,"plum");jar(158,49,9,"violet","bark",true);
    table(45,54,73,"plum");
    for(const [x,c] of [[59,"cyan"],[74,"mint"],[103,"rose"]])bottle(x,52,c,true);
    books(82,50,13,3);k.mist(74,41,5,"mint");
    // Air-drying herbs above the counter.
    for(const x of [131,150,166]){
      L(x,0,x,7,"bark");
      for(let j=-3;j<=3;j++)L(x,7,x+j*2,15-Math.abs(j),j%2?"jade":"leaf",j<0?"/":"\\");
      S(x-2,8,"--8--","oak");
    }
  }
}
