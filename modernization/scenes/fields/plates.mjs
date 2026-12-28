// Two old outdoor names still have their own scene records. No extra map links.
import {plate,inks} from '../studio.mjs';
import {terrain} from '../meikai/terrain.mjs';
import {landscape} from '../tikurin/landscape.mjs';
const {round:R,abs,cos,sin,sqrt,min,max,PI}=Math;
const haze=inks({slate:"4c6a83",steel:"91b6c5",night:"26394f",ice:"deecf2",pine:"244254",jade:"468277",wood:"9f7758",oak:"d1aa70",light:"ffdc96"});
const lush=inks({slate:"446672",steel:"87b3af",night:"193540",pine:"18504c",jade:"359076",leaf:"9ab472",wood:"977256",oak:"dcab73"});
function lake(id,k){
  const {put:P,text:S,line:L,stamp:D,stroke:U,tone:T,blend:M,field:q,grain:N,fill:F}=k;
  const {heavens,disk,ridge,water,shine,stone,grasses}=terrain(k);
  heavens(591,41,19);disk(65,13,6,"ice");ridge(35,47,19,T("slate",.71));
  // Silhouette of the opposite shore disappearing across three horizontal bands of mist.
  ridge(35,320,11,T("pine",.8));
  function spire(x,y,w,h){
    for(let j=0;j<h;j++){
      const r=R(w*((j+.35)/h)**1.3);
      for(let i=-r;i<=r;i++)P(x+i,y-h+j,i===0?"|":abs(i)===r?i<0?"/":"\\":i%2?":":".",T("steel",abs(i)===r?.64:i<0?.42:.28));
    }
    S(x-w,y,"=".repeat(w*2+1),T("steel",.76));
    for(let j=y+1;j<35;j++)for(let i=-w+1;i<w;i++){
      const cap=abs(i)===w-1,port=(i%3===0)&&j<y+4&&N(i,j)<.83;
      P(x+i,j,cap?"|":port?"*":".",cap?"slate":port?T("oak",.78):"night",port&&j===y+2?1:0);
    }
    S(x,y-h-2,"+",T("steel",.83));P(x,y-h-1,"|","slate");
  }
  S(120,26,"     ________________________________","slate");
  for(let j=0;j<8;j++)S(122,27+j,j%3===0?"------------------------------------":"|::|::|::|::|::|::|::|::|::|::|::|::",T("slate",.7));
  spire(121,25,5,6);spire(153,24,6,8);spire(139,21,7,11);spire(132,26,4,6);
  for(const [x,y,w] of [[36,14,28],[81,12,30],[42,29,89],[121,30,81],[14,32,96],[86,34,115],[112,27,74],[140,23,54]]){
    for(let j=0;j<3;j++)for(let i=0;i<w;i++){
      const a=sin(i/w*PI)*(.42+q(i/11,j,23)*.63)-j*.07;
      if(a>.23)P(x+i-j*6,y+j,a>.77?"-":a>.55?".":" ",T("steel",a*.58));
    }
  }
  water(36,996,"slate",.89,71,.77);shine(65,36,33,22,T("ice",.88));
  for(const [x,y] of [[74,23],[81,21],[87,25]])S(x,y,"-v-",T("steel",.79));
  // The jetty is seen from its side. Perspective changes the length of each cross board.
  function stump(x,y,w,h){
    for(let j=0;j<h;j++)for(let i=0;i<w;i++)
      P(x+i,y+j,i===0||i===w-1?"|":j===1?"-":i%3?".":":",T("wood",i===w-1?1.14:.47+.24*i/w));
    S(x,y,"("+"=".repeat(w-2)+")","oak");
    S(x-1,y+3,"["+"=".repeat(w)+"]",T("wood",1.3));
    S(x-1,y+4,"["+"-".repeat(w)+"]",T("wood",.86));
    S(x-1,y+h-1,"~"+"-".repeat(w)+"~","slate");
  }

  for(let y=47;y<72;y++){
    const j=y-47,a=R(54-5.5*j),b=R(80-3.05*j),r=(1-1/(1+j*.066))*68;
    for(let x=max(0,a);x<=b;x++){
      const l=(x-a)/(b-a),row=r%8<2/(1+j*.1);
      const lit=q(x/14,y*2,4);
      const ch=x===b?"/":x===a?"/":row?"-":l>.91?":":lit>.67?"_":lit>.43?".":" ";
      P(x,y,ch,T("wood",x===b?1.24:row?.91:.32+.53*lit));
    }
    for(let i=1;i<=3;i++)P(b+i,y,i===3?"/":".",T("bark",.75));
  }
  // Two mooring ropes droop more deeply where the posts are farther apart.
  const posts=[[8,51,8,22],[36,45,7,20],[66,39,6,15]];
  function cord(x,y,u,v,sag){
    let prev=y;
    for(let i=0;i<=u-x;i++){
      const a=i/(u-x),j=y+Math.floor(.29+(v-y)*a+sag*4*a*(1-a));
      P(x+i,j,j===prev?"-":j>prev?"\\":"/",T("oak",1.03-j*.003));
      prev=j;
    }
  }
  for(let n=0;n<2;n++){
    const [x,y,w]=posts[n],[u,v]=posts[n+1];
    cord(x+w-1,y+3,u,v+3,n?4:5);
  }
  for(const p of posts)stump(...p);
  // Small moored boat, low at both ends. The oar extends into clear water.
  for(let j=0;j<=7;j++){
    const half=R(28-j*1.4-.055*j*j),c=137;
    for(let i=-half;i<=half;i++){
      const top=R(2-3*(i/28)**4),b=i+half;
      const ch=abs(i)===half?i<0?"\\":"/":j===0?"_":j===1?".":j===2||j===5||j===7?"-":b%7===0?"|":":";
      const edge=abs(i)===half;
      P(c+i,44+j+top,ch,T(j===0?"oak":"wood",(j===0?1.1:edge?1.07:j===1?.42:j===2?1.18:j===7?.84:.62)*(.91-i*.11/half)));
    }
  }
  cord(72,42,109,43,4);
  D(120,40,["   .--------.   ","  /::::::::::\\  "," /|          |\\ ","/ |          | \\", "  |          |  ","  |__________|  "],["steel","slate","steel","slate","wood","oak"]);
  S(124,43,"[**]","oak",1);S(124,44,"[##]","light",1);
  L(147,41,126,57,T("oak",.9));L(126,56,122,59,"wood");L(128,56,124,59,"oak");
  S(116,60,"~----==--~~---","steel",4);
  for(let j=0;j<8;j++)if(j!==3)S(119+R(2*sin(j*3)),54+j,j%2?"-==--=":"=---",T("oak",.9-.075*j),4);
  for(const [x,y,w,h] of [[200,68,19,12],[163,68,13,6],[180,67,11,9],[151,69,6,4]])stone(x,y,w,h,"slate",.8);
  grasses(180,70,20,15);grasses(156,71,11,9);
  for(const [x,h,lean] of [[176,21,4],[181,26,-3],[192,21,2],[172,15,-9],[188,17,-2]]){
    L(x,69,x+lean,69-h,T("leaf",.9));
    D(x+lean-1,66-h,[" /","(o","(o"," V"],["leaf","oak","wood","leaf"]);
  }
}


function bamboo(id,k){
  const {put:P,text:S,line:L,stamp:D,stroke:U,tone:T,blend:M,field:q,grain:N,fill:F}=k;
  const {heavens,ridge,stone,grasses}=terrain(k);
  const grove=landscape(k);
  heavens(25,53,27);grove.crescent(122,12,6);
  ridge(36,175,15,"slate");ridge(39,7,9,T("pine",.75));
  // The two clearings are separated by a clump of reeds on a low central bank.
  grove.screen(106,37,118,25);
  for(const x of [96,87,81,72,34,39,147,156,173,185])grove.bamboo(x,40+R(6*N(x,4)),65,2,R((N(x,6)-.47)*25),T("pine",.9),x);
  for(let y=37;y<=71;y++){
    const t=(y-37)/34;
    for(let x=0;x<200;x++){
      const rock=q(x/6,y*1.1,111),band=q(x/22,y*.35,21);
      const pathA=126-41*t+10*sin(8*t),pathB=57+29*t-7*sin(7*t),sz=4+t*44;
      const a=abs(x-pathA)/sz,b=abs(x-pathB)/(sz*.78);
      const side=min(a,b),r=side+rock*.22;
      if(r<1.1){
        const edge=r>1;
        P(x,y,edge?"/":band>.58&&rock>.5?"-":rock>.62?".":" ",T("steel",edge?.58:.21+.32*rock));
      }else{
        const tuft=rock>.61&&band>.54;
        P(x,y,tuft?x%2?"\\":"/":rock>.5?".":" ",T("pine",tuft?1.2:.62));
      }
    }
  }
  // Flat stepping stones recede along the bending path.
  for(const [x,y,w,h] of [[132,39,5,2],[135,42,6,2],[129,45,8,2],[118,49,10,3],[103,54,13,3],[95,60,16,4],[103,69,23,5]])
    stone(x,y,w,h,"steel",.73,33+x);
  for(const p of [[57,39,4,2],[53,42,5,2],[49,45,6,2],[52,49,8,3],[65,53,9,3],[75,58,11,4]])stone(...p,"slate",.84);
  for(const p of [[65,47,11,7],[90,47,9,5],[44,58,8,6],[162,51,17,11],[137,66,11,8],[182,64,16,12],[11,71,24,12],[38,69,18,9],[191,71,11,10]]){
    stone(...p,"slate",.83);
  }
  for(const [x,y,h,w,a,col] of [[47,50,64,3,8,"pine"],[77,44,66,4,-10,"pine"],[70,50,65,4,5,"jade"],[94,45,60,3,-8,"pine"],
    [162,53,65,3,-17,"jade"],[165,52,69,4,6,"pine"],[32,58,67,4,-5,"jade"],[18,62,74,6,12,"pine"],
    [177,65,71,6,-4,"jade"],[199,71,79,8,-7,"pine"],[4,71,80,8,4,"jade"]])
    grove.bamboo(x,y,h,w,a,col,x);
  // Fingerposts sit slightly left of the fork, cut from weathered boards.
  F(82,32,4,21,":","bark");
  L(82,31,82,52,"oak");L(85,31,85,52,"wood");
  S(82,31,"====","wood");
  D(68,34,["   _____________________","  /....................|"," <   <----      o      |","  \\____________________|"],["oak","wood","oak","bark"]);
  D(76,39,[" _____________________","|...............    . \\","|      o      ---->    >","|_____________________/"],["wood","bark","oak","wood"]);
  grasses(82,52,6,4);grasses(45,63,20,7);grasses(174,71,19,11);
  grasses(160,58,16,10);grasses(20,68,15,10);grasses(96,47,8,5);
  grove.beacon(150,57,8);
  grove.rabbit(49,58,T("ice",.92));
  // A few arching sprays in close-up, separated from the slimmer stems.
  for(const [x,y,dir] of [[8,22,1],[191,25,-1],[175,11,-1],[12,51,1],[179,64,-1]]){
    const color=M("jade","leaf",dir>0?.19:.33);
    const bend=a=>y-R(13*a-9*a*a);
    for(let i=0;i<34;i++)P(x+dir*i,bend(i/34),i>21?"_":dir>0?"/":"\\",T(color,.85));
    for(let j=0;j<5;j++){
      const u=x+dir*(8+j*6),v=bend((8+j*6)/34),r=j%2?-1:1;
      for(let t=0;t<9;t++){
        const a=t/9,z=u+dir*t,b=v+R(r*(9*a-3*a*a));
        if(t>=2&&t<=6)P(z-dir,b,r*dir<0?"/":"\\",T(color,.62));
        P(z,b,r*dir<0?"/":"\\",T(color,1.05-.17*a));
      }
    }
  }
  for(const [x,y] of [[48,32],[54,29],[67,50],[101,35],[107,42],[116,31],[125,34],[139,39],[146,47],[61,19]])
    P(x,y,"*",T("leaf",1.5),2);
}
export const plates=[plate("lake",lake,haze,true),plate("bamboo",bamboo,lush,true)];
