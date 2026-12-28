import {plate,studio,inks} from "../studio.mjs";
import {outside} from "../outside.mjs";

// The player's one room. Eye (114,27); warm iron kettle at (72,42).
// No direct spotlight: the embers catch the kettle's bottom and the hearth lip.
function home(id,k){
  const {put:P,text:S,stamp:D,fill:F,line:L,stroke:U,tone:T,blend:M,field,mist}=k;
  const {round:R,abs,cos,sin}=Math;
  const v=studio(k,114,"wood","slate");
  const {beam,post,shield,cushion,desk,board,centre,strip,lantern,view,caseBox,rack,books,jar}=v;
  const {hillsInMist,spray,pagoda}=outside(k);
  v.shell({l:21,r:185,foot:44,top:7,eye:27,type:"mats",panel:9});
  // The light outside is separated from the ochre kettle by one dark pier.
  view(96,8,84,34,"wide",(x,y,w,h)=>{
    hillsInMist(x,y,w,h,4);
    pagoda(125,31,13,2,"steel");
    S(113,31,"||...:|::..::|:..||","slate");
    S(110,32,"____---==============---___","slate");
    spray(180,42,-1,.60,"pine","leaf",9);
    k.moon(145,16,4,true);
  },{rail:true});
  shield(94,8,16,33,"wood");
  shield(173,8,10,33,"wood");
  beam(91,42,96,"wood");
  post(88,7,39,"wood",4);
  for(let i=0;i<3;i++)L(92,45+i,187,45+i,T("wood",.82-i*.17));
  const levels=rack(26,14,31,[12,10],T("wood",.83));
  jar(35,levels[0],5,"jade","wood");
  books(42,levels[0],11,3,"wood"); caseBox(31,levels[1],19,9,"bark");
  for(const x of [28,51])S(x,levels[1]+3,"[=]",v.dim);
  // Near beam and its iron suspension.
  beam(0,5,199,"wood");beam(0,3,199,T("wood",.51));
  post(7,4,49,T("wood",.7),5);
  lantern(15,14,"oak","orb",6);
  function hearth(cx,base){
    const w=78;
    board(cx-w/2,base,w,17,"wood",1.19);
    for(let j=0;j<3;j++)strip(cx-w/2,base+j,w,T("wood",1.16-j*.3),j===1?"=":"-");
    for(let j=0;j<12;j++){
      const half=R(30-j*1.18);
      for(let i=-half;i<=half;i++){
        const bank=j===0||j===11||abs(i)===half;
        const a=field(i/5,j*.56,25),q=abs(i)/half;
        const coal=j>2&&j<9&&q<.68&&a>.24;
        const c=bank?M("oak","bark",q*.8):coal?M("wine","red",a):T("shade",1+a*.45);
        P(cx+i,base-2-j,bank?abs(i)===half?i<0?"/":"\\":"_":coal?a>.63?"*":"+":".",c,coal&&q<.49&&a>.53?1:0);
      }
    }
    for(const [off,j] of [[-13,5],[1,7],[-8,7],[-3,4]]){
      const u=cx+off,y=base-j-2;
      S(u,y-1,".---------.",T("red",.83));S(u,y,"(:::--:::)",T("wood",.77));
    }
    for(const [dx,h] of [[-9,4],[-6,5],[-3,3],[1,6],[5,4],[8,3]]){
      const a=cx+dx;
      for(let j=0;j<h;j++){
        const b=a+R(1.1*sin(j*1.2+dx));
        S(b-1,base-7-j,j===h-1?" ' ":j>1?"/:\\":"*#*",j<2?"oak":"red",1);
      }
    }
    for(const a of [cx-36,cx+29])S(a,base+1,"[o===o]","oak");
  }
  const x=72;
  hearth(x,63);
  L(x-1,7,x-1,24,"wood");L(x,7,x,26,"oak");L(x+1,7,x+1,25,"bark");
  D(x-8,19,[" __       _.--.  /|","(_ \\=====( o   >< |","   '-----'----'  \\|"],["wood","oak","bark"]);
  S(x-1,25,"(o)","oak");
  D(x-23,37,[" ____       "," \\   \\  ___ ","  \\   \\/   \\","   \\   .   /","    \\     / ","     '---'  "],["ice","steel","steel","slate","slate","wood"]);
  for(let j=0;j<12;j++){
    const r=R(10+5*sin(j*.29));
    for(let i=-r;i<=r;i++){
      const q=i/r,t=1-abs(q+.47),rim=abs(i)===r,foot=j>=10;
      const ch=j===0||j===11?"_":rim?(j<3?i<0?"/":"\\":j>8?i<0?"\\":"/":"|"):
        j===2||j===9?"-":t>.89?":":t>.71?".":q>.41?".":" ";
      const c=foot?M("bark","oak",1-abs(q)):rim?M("steel","ice",t*.77):T("steel",.37+.63*t);
      P(x+i,36+j,ch,c);
    }
  }
  centre(x,35,".-----------.","ice");centre(x,34,"_o_","oak");
  centre(x,36,"'==============='","steel");
  for(const sign of [-1,1]){
    U([[x,26],[x+7*sign,28],[x+14*sign,32],[x+14*sign,38]],"steel");
    S(x+14*sign-1,38,"(o)","oak");
  }
  S(x-20,42,"\\____",M("steel","wood",.33));
  mist(x-23,36,9,"steel");
  // A cushion at the hearth and a low tray on the right. Cat curled up on the mat.
  cushion(11,62,24,"jade",7);
  desk(139,56,48,7,"wood",6);
  v.tea(155,54,"mint");
  cushion(104,57,32,"wine",7);
  D(109,47,[
    "  /|  /|    ____     ",
    " ( '-'. )--'    '.   ",
    " ( - -  )  . -    \\  ",
    "  \\_v__.'  :    .  ) ",
    "  / __  .___.--'  /  ",
    "  '---'----------'   "
  ],["oak","pearl","pearl","oak","wood","oak"]);
  D(117,44,["  z","z  "],"slate");
}
export const plates=[plate("home",home,inks({slate:"435674",wood:"aa7657",jade:"478a7c",oak:"e8aa65"}))];
