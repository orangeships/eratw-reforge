import {studio} from "../studio.mjs";
import {fittings} from "../domestic.mjs";
import {metropolis} from "./waterfront.mjs";
import {outside} from "../outside.mjs";

// The riverside residence is joined by oxidised copper and tortoiseshell
// lattice. A closed alcove, a long dusk balcony and a single night window.
export function canalHouse(n,k){
  const {put:P,text:S,fill:F,stamp:D,line:L,tone:T,blend:M,stroke:U,stars}=k;
  const v=studio(k,n===647?86:125,"jade","slate");
  const {shell,post,beam,view,strip,centre,desk,jar,books,chest,cushion,rug}=v;
  const f=fittings(k,v);
  const {block,horizon}=metropolis(k);
  const {ripples,spray}=outside(k);
  const {abs,round:R,sin}=Math;
  const cut=(x,y,w,h,c="jade")=>{
    const a=R(w*.2),b=R(h*.23);
    U([[x+a,y],[x+w-a,y],[x+w,y+b],[x+w,y+h-b],[x+w-a,y+h],[x+a,y+h],[x,y+h-b],[x,y+b],[x+a,y]],c);
  };
  function gallery(x,y,w,h){
    const base=y+R(h*.69);
    stars(x,y,w,h*.46,37);
    horizon(x,base,w-8,h*.43,9);
    block(x+7,base,17,16,"slate","oak",0,.87);
    block(x+26,base,12,11,"pine","jade",1);
    strip(x,base,w,"steel","_");
    ripples(x,x+w,base,h-R(h*.69)-1,()=>true,"slate",x+R(w*.55));
  }
  function charm(x,y){
    L(x,2,x,y,"wood");
    for(let j=0;j<=13;j++){
      const a=j<4?3+j:j>9?16-j:7;
      for(let i=-a;i<=a;i++){
        const edge=abs(i)===a,cap=j===0||j===13,bar=abs(i)===4||j===4||j===9;
        const ch=cap?"=":edge?j<4?i>0?"\\":"/":j>9?i>0?"/":"\\":"|":bar?abs(i)===4?"|":"-":abs(i)<3?"#":":";
        P(x+i,y+j,ch,edge||cap?"oak":bar?"wood":M("jade","mint",1-abs(i)/a),!edge&&!bar&&!cap?1:0);
      }
    }
    centre(x,y+14,"\\@/","oak");L(x,y+15,x,y+18,"wood");S(x-1,y+18,"\\|/","oak");
  }
  function cabinet(x,y,w,h){
    F(x,y-h,w,h+1);beam(x-1,y-h,w+2,"wood");beam(x-1,y-2,w+2,"wood");
    for(const i of [x,x+w-3])post(i,y-h,h+2,"wood",3);
    for(let j=y-h+4;j<y-3;j+=6){
      S(x+3,j,"+"+"-".repeat(w-8)+"+","jade");
      centre(x+R(w*.5),j+2,"[---o---]","oak");strip(x+4,j+4,w-8,T("jade",.72),"_");
    }
  }
  if(n===646){
    shell({l:24,r:172,foot:41,top:5,eye:26,type:"tiles",panel:0});
    // Stonework is continuous except for the recessed water spout.
    for(let j=7;j<39;j+=7){
      strip(28,j,141,T("steel",.52),"_");
      for(let x=29+j%2*7;x<164;x+=18)L(x,j+1,x,j+6,T("slate",.7));
    }
    view(45,10,81,25,"oct",(x,y,w,h)=>{
      gallery(x,y,w,h); spray(x+w-1,y+h,-1,.59,"pine","mint",4);
    },{c:"jade"});
    charm(151,9);
    f.ovalTub(32,65,105,"mint","jade",19,12);
    for(let j=0;j<10;j++)S(49,32+j,"|:|","wood");
    U([[49,33],[49,31],[53,29],[59,29],[64,32],[64,37]],"oak");
    U([[51,33],[51,32],[54,30],[59,30],[62,32],[62,37]],"wood");
    S(60,36,"[===]","oak");S(46,35,"--(*)--","oak");
    for(let j=37;j<46;j++)S(62,j,"||","ice",5);
    S(58,46,"-~~====~~-","mint",3);
    desk(145,51,40,9,"wood",6);f.pail(166,49);f.towel(96,50,18,11,"ice");
    for(let j=0;j<3;j++)strip(142+j,61-j*2,22,"slate","-");
  }
  if(n===647){
    shell({l:13,r:183,foot:44,top:6,eye:23,type:"mats",panel:13});
    view(76,9,101,31,"wide",gallery,{c:"jade",rail:true});
    post(110,7,37,"jade",4);post(150,7,37,"jade",4);
    for(const a of [20,59])post(a,7,37,"wood",3);
    cut(25,9,31,22,"wood");cut(28,11,25,18,"jade");
    for(const [x,y] of [[40,20],[34,17],[46,17],[34,23],[46,23],[40,14],[40,26]])
      D(x-3,y-1,[" /---\\ ","<     >"," \\___/ "],x===40?"oak":"jade");
    cabinet(19,46,46,13);
    charm(70,12);
    rug(33,68,123,20,"jade");
    desk(53,56,89,10,"wood",10);
    // A writing tray, seal and abacus rather than a flat tablet.
    books(58,53,20,3,"jade");v.vessel(89,53,[4,4,4,4,5,4],"steel",2);
    L(88,47,83,38,"oak");L(90,47,91,35,"ice");L(92,47,97,39,"oak");
    F(100,45,31,10);
    for(const y of [45,49,54])strip(100,y,31,y===49?"wood":"oak","=");
    for(const a of [100,130])L(a,46,a,53,"oak");
    for(let t=0;t<7;t++){
      const a=103+t*4, pos=[0,1,0,1,1,0,0][t], gap=[1,3,2,0,1,2,3][t];
      L(a,46,a,48,"slate");L(a,50,a,53,"slate");
      S(a-1,46+pos*2,"<o>","mint");
      for(let j=0;j<4;j++)if(j!==gap)S(a-1,50+j,"-o-","oak");
    }
    cushion(146,62,31,"jade",7);v.planter(173,54,"wood","leaf");
  }
  if(n===648){
    shell({l:27,r:179,foot:45,top:7,type:"boards",panel:10});
    view(36,11,42,22,"oct",gallery,{c:"wood"});
    cabinet(35,53,43,17);v.vessel(49,36,[3,3,3,4,6,7,7,6,5,5],"mint",5);
    books(60,36,14,2,"wood");
    rug(80,69,111,13,T("jade",.76),"diamond");
    F(92,9,78,37);cut(109,11,40,18,"jade");cut(114,13,30,14,"wood");
    D(123,15,["   .----.   ","  / .--. \\  "," | (    ) | ","  \\ '--' /  ","   '----'   "],"jade");
    f.bed(98,60,68,"jade","waves","wood",-4);
    for(const [x,s] of [[87,1],[169,-1]]){post(x,7,50,"wood");f.drape(x+(s<0?-1:4),9,21,47,"jade",s);}
    beam(85,7,90,"wood");strip(88,10,84,"oak","-");
    for(let j=0;j<6;j++)centre(95+j*14,11,"\\____o____/","wood");
    charm(185,12);cushion(47,65,25,"wood",6);
  }
}

