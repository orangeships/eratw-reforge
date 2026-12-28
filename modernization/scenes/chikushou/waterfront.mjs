import {studio} from "../studio.mjs";
import {outside} from "../outside.mjs";
const {round:R,abs,cos,sin,max,floor,PI}=Math;

export function metropolis(k){
  const {put:P,text:S,line:L,tone:T,blend:M,grain:noise,field,fill:F}=k;
  // Recessed bands of dark windows. Only a few offices are lit.
  function block(x,b,w,h,c="slate",lit="oak",style=0,dim=1){
    const y=b-h,side=R(w*.24);
    F(x,y,w,h);
    for(let i=0;i<w;i++){
      const right=i>=w-side,edge=i===0||i===w-1||i===w-side;
      const rib=style===1&&i%5===1;
      for(let j=0;j<h;j++){
        const band=(j+2)%5===0;
        const ch=j===0||j===h-1?"_":edge||rib?"|":band?"-":i%4===1?":":" ";
        const t=edge?1.1:rib?.82:band?.56:.44;
        P(x+i,y+j,ch,T(c,dim*t*(right?.66:1)*(1-.33*j/h)));
      }
    }
    for(let j=3;j<h-2;j+=5){
      const line=field(x*.04,j*.12,17);
      for(let i=3;i<w-side-2;i+=4){
        const q=noise(x+i,j,2);
        if(q<.27||line<.17)continue;
        const col=T(q>.72?lit:c,(.65+.4*line)*dim);
        S(x+i,y+j,q>.72?"##":q>.54?"::":"--",col,q>.975?1:0);
        if(style===1)S(x+i,y+j+1,"''",T(col,.54));
      }
    }
    if(style===2){
      for(const i of [x+2,x+w-side-1])L(i,y-6,i,y-1,c);
      S(x,y-2,"=".repeat(w),T(c,dim));S(x+1,y-3,"-".repeat(w-1),T(c,dim));
    }
  }
  function horizon(x,y,w,h,seed=3){
    for(let a=x;a<x+w;){
      const span=4+R(9*noise(a,29,seed)),b=y-4-R(h*field(a/12,5,seed));
      for(let i=0;i<span;i++){
        for(let j=b;j<y;j++){
          const ch=j===b?"_":i===0||i===span-1?"|":j%3===1&&i%3===0?".":" ";
          P(a+i,j,ch,T("slate",j===b?1.04:i===0?.68:.46));
        }
      }
      if(noise(a,18,seed)>.65)L(a+2,b-4,a+2,b,"slate");
      a+=span;
    }
  }
  return {block,horizon};
}

export function waterfront(id,k){
  const {put:P,fill:F,text:S,stamp:D,line:L,stroke:U,tone:T,blend:M,grain:N,field,stars}=k;
  const {strip,post,beam,centre,ground,balcony,view,desk,tea,cushion,board}=studio(k,114,"steel","slate");
  const {hills,ripples}=outside(k);
  const {block,horizon}=metropolis(k);
  function tower(x,y,w,h,c="steel"){
    const edge=x+R(w*.47),top=y-h;
    L(edge,top-10,edge,top,c);P(edge,top-10,"+","rose",2);
    for(let j=0;j<3;j++){
      const r=R(w*(.12+.11*j)),a=top-6+2*j;
      F(edge-r,a,2*r+1,3,":",T(c,.63));strip(edge-r-1,a,2*r+3,T(c,1.16),"_");
    }
    block(x,y,w,h,c,"oak",1);
    for(const i of [x+1,x+w-R(w*.24)-1])L(i,top+1,i,y-1,T(c,.89));
  }
  function cables(x,a,u,b,drop,c,links=false){
    for(let i=0;i<=u-x;i++){
      const t=i/(u-x),y=R(a+(b-a)*t+drop*4*t*(1-t));
      const ch=links?(i%3===0?"o":"-"):i===0||i===u-x?"|":"_";
      P(x+i,y,ch,c);if(links&&i%3===0)P(x+i,y+1,"'",T(c,.6));
    }
  }
  function checkpoint(){
    stars(29,1,144,27,75);hills(40,41,134,15,"slate",33);
    horizon(57,40,106,11);
    tower(114,40,17,21,"slate");
    // Deep canal and paved bridge. Width and lamps share a perspective falloff.
    ripples(0,200,40,30,()=>true,"slate",127);
    for(let j=0;j<32;j++){
      const z=j/31,x=118-R(31*z),w=R(11+67*z);
      const seam=1/(.085+.48*z);
      for(let i=-w;i<=w;i++){
        const joint=floor(seam)!==floor(1/(.085+.48*(j+1)/31)),edge=abs(i)>w-3;
        const s=abs(i)/w;
        const ch=edge?i<0?"/":"\\":joint?"-":abs(s-.55)*w<.47?i<0?"/":"\\":j%4===0&&i%9===0?"'":" ";
        P(x+i,40+j,ch,T(edge?"steel":"slate",(edge?.89:joint?.75:.69)*(.75+z*.25)));
      }
    }
    // The guard room is recessed into the nearest pier.
    for(const [x,w,y] of [[33,35,10],[151,30,9]]){
      F(x,y,w,46);
      for(let i=0;i<w;i++){
        const side=i>w*.67,lip=i===0||i===w-1||i===R(w*.67);
        for(let j=0;j<44;j++){
          const ch=lip?"|":j%6===0?"=":(i+5*floor(j/6))%11===0?"|":i%3?".":":";
          P(x+i,y+j,ch,T("steel",(side?.44:.8)*(lip?.99:j%6===0?.88:.53)));
        }
      }
      beam(x-3,y,w+6,"steel");beam(x-2,y+42,w+4,"slate");
    }
    for(const i of [15,186])post(i,0,63,T("slate",.73),7);
    for(const [x,w] of [[0,38],[170,30]])for(let i=x;i<x+w;i+=6)post(i,17,43,T("slate",.69),2);
    for(const x of [0,171]){
      beam(x,22,32,"slate");beam(x,49,32,"slate");
    }
    cables(2,1,76,3,8,T("steel",.65),true);cables(142,0,199,6,7,"slate",true);
    // Top bar, lifted spikes, and the paired warning signals.
    beam(30,8,156,"steel");
    for(const a of [49,166]){
      L(a,4,a,7,"steel");S(a-2,4,"/---\\","steel");S(a-2,5,"[***]","oak",1);
    }
    for(let x=68;x<151;x+=6){
      S(x-1,11,"|||","steel");S(x-1,12,"\\|/","slate");P(x,13,"v","steel");
    }
    F(88,6,42,6);beam(87,5,44,"wood");beam(87,10,44,"wood");
    for(let i=0;i<5;i++)S(96+i*6,9,"<~>","oak");
    for(const a of [63,152]){
      F(a,16,5,9,"|","slate");
      for(const y of [17,21]){
        D(a,y,[".---.","|   |","'---'"],"steel");
        S(a+1,y+1,"###",y===17?"red":"pine",y===17?1:0);
      }
    }
    for(let j=0;j<3;j++)strip(22-j,26+j,43+j*2,j===0?"steel":"slate",j===1?"=":"-");
    F(25,29,38,21);
    for(let i=0;i<35;i++)for(let j=0;j<11;j++){
      const frame=i%11===0||j%5===0;
      P(26+i,29+j,frame?i%11?"-":"|":i%3?"#":"*",frame?"bark":M("wood","light",.38+.32*cos(i*.11+j*.22)),!frame&&j===6?1:0);
    }
    for(const a of [25,60])post(a,27,25,"wood",4);
    beam(23,40,43,"wood");beam(24,50,41,"wood");
    for(let a=31;a<60;a+=7)L(a,43,a,49,T("wood",.62));
    // Half raised boom. The hinge falls on the top bolt of its box.
    for(let x=68;x<=133;x++){
      const y=46-R((x-68)*.22);
      const stripe=(x-68)%13<6;
      for(let j=0;j<4;j++)P(x,y+j,j===0?"_":j===3?"-":stripe?"#":"=",j===0?"ice":j===3?"steel":stripe?"oak":T("steel",.87));
    }
    D(63,44,[".--------.","| .----. |","| | () | |","| '----' |","| :::::: |","| .    . |","| :::::: |","|________|","[========]"],["ice","steel","oak","steel","slate","steel","slate","steel","steel"]);
    for(let i=0;i<4;i++){
      const x=137+i*13,b=44+i*6,h=3+i*2;
      post(x,b-h,h,"steel",3+i);strip(x,b-h+1,3+i,"oak","=");
      if(i)cables(x-10,b-h-3,x,b-h+1,4,"steel",true);
    }
  }
  function express(){
    stars(12,1,176,27,105);
    horizon(0,47,200,24,4);
    block(0,48,26,37,"slate","steel",1,.8);
    block(26,47,13,26,"slate","mint",0,.84);
    tower(44,48,23,36);
    block(72,47,15,19,"slate","oak",0,.91);
    block(101,47,14,22,"slate","oak",0,.78);
    tower(134,47,19,29,"jade");
    block(164,48,21,35,"slate","steel",1,.82);
    block(180,48,20,42,"steel","mint",0,.81);
    strip(0,47,200,"slate","_");
    ripples(0,200,47,24,()=>true,"slate",67);
    // Elevated line above the canal. Each carriage meets the same rail.
    const track=()=>43;
    for(const [x,w] of [[15,6],[75,9],[149,13],[193,15]]){
      const y=track(x);
      post(x,y+1,12+R(x*.05),"slate",w);
      for(let j=0;j<4;j++)strip(x-5+j,y+3+j,w+10-j*2,"steel",j===0?"=":"-");
    }
    for(let x=0;x<200;x++){
      const y=track(x);
      for(let j=0;j<5;j++)P(x,y+j,j===0?"_":j===1?"=":j===4?"-":x%8===0?"|":":",
        T("steel",j===0?1.27:j===1?.85:j===4?.75:.42));
    }
    // The train is broadside. Below the cantilever the pier sizes
    // and the near railing are the diagonal, the cars share one sill.
    for(let i=0;i<=104;i++){
      const x=64+i,y=track(x),cap=i>91?R(8*((i-91)/13)**1.46):0;
      const local=i%33,joint=i<=66&&local===0;
      for(let j=1;j<=10-cap;j++){
        const door=i<88&&local>=23&&local<=30;
        const win=j>4&&j<9&&local>1&&local<22&&local%7>1&&i<94;
        const cab=i>=91&&i<=101&&j>=5&&j<9-cap;
        const ch=joint?"|":j===10-cap?(cap>1?"\\":"_"):
          door?(local===23||local===27||local===30?"|":j>4&&j<8?":":" "):
          cab?"#":win?j===7?"#":"*":j===2?"=":j===4?"-":j===9?".":" ";
        const c=joint?"slate":cab?"cyan":win?M("wood","light",.62+.21*sin(i*.42)):
          door?"steel":j===2?"cyan":j>=9?"ice":"steel";
        P(x,y-j,ch,c,win&&j===7&&i%10===4?1:0);
      }
    }
    S(162,40,"----o#","light",1);
    for(const x of [76,109,142]){
      S(x,32,"[_---_]","steel");S(x+4,42,"(o)-(o)","steel");
    }
    L(57,30,166,30,"slate","-");L(112,32,116,30,"steel");
    // Nearest platform, receding rail and semaphore.
    for(let i=0;i<104;i++){
      const y=54+R(i*.17);
      for(let j=y;j<72;j++)P(i,j,j===y?"_":j===y+1?"=":i%9?" ":"/",T("slate",.74));
    }
    for(const x of [5,23,41,59,77,95])post(x,46+R(x*.17),9,"steel",3);
    L(0,46,101,63,"steel","_");L(0,47,101,64,"slate","-");
    post(22,18,39,"slate",5);
    D(17,14,["  .--------.  "," /   .--.   \\ ","|   (    )   |","|    '--'    |","|    .--.    |","|   (    )   |","|    '--'    |"," \\__________/ "],"steel");
    S(22,16,"####","wine");S(22,19,"####","mint",1);
    cables(24,14,95,0,6,T("slate",.84));
  }
  function precinct(){
    ground(46,31,"tiles");
    view(10,3,180,43,"arch",(x,y,w,h)=>{
      stars(x+14,4,w-28,22,56);horizon(x,37,w,15,22);
      // Temple of fired clay on a planted tumulus behind a low moat.
      for(let i=0;i<w;i++){
        const a=(i-80)/79,t=R(9*Math.sqrt(max(0,1-a*a)));
        for(let j=0;j<t;j++)P(x+i,38-j,j===t-1?"_":j%3?"'":"-",T(j===t-1?"leaf":"jade",.51+j*.049));
      }
      for(let tier=0;tier<4;tier++){
        const b=34-tier*5,half=41-tier*8;
        for(let i=-half;i<=half;i++){
          const edge=abs(i)>half-3;
          for(let j=0;j<5;j++)P(91+i,b-j,edge?i<0?"/":"\\":j===4?"_":j===0?"=":i%5===1?"|":":",
            T(j===4?"oak":"wood",edge?.72:j===0?.91:i%5===1?.95:.52));
        }
      }
      for(let i=-16;i<=16;i++){
        const w=16-R(abs(i)*.57);
        for(let j=0;j<w;j++)P(91+i,36-j,j%2?"-":"=",T("steel",.74+abs(i)*.014));
      }
      F(86,16,11,6);S(85,15,"[===========]","light");S(86,16,"|||     |||","wood");
      for(let y=17;y<=21;y++)S(86,y,"||  ###  ||","oak",1);
      for(const i of [55,68,117,130]){
        S(i-3,32,".---.","oak");S(i-3,33,"|o o|","wood");
        S(i-3,34,"'---'","wood");S(i-3,35,"/:::\\","bark");
      }
      ripples(10,190,36,9,()=>true,"jade",91);
    },{c:"steel",rail:true});
    for(const a of [26,163]){
      post(a,3,45,"wood",8);
      beam(a-4,42,16,"wood");beam(a-4,6,16,"wood");
    }
    beam(0,1,200,"steel");
    // Dining nook and a terracotta horse on a plinth.
    desk(43,59,73,8,"wood",9);tea(74,55,"jade");
    cushion(18,63,25,"wine",6);
    desk(124,54,40,12,"wood",5);
    const horse=[
      "                    /| /| ",
      "                   /-'- | ",
      "                  /  o  '--. ",
      "                 /     .__o) ",
      "   .------------'  .--'      ",
      "  /  ___      ___  |         ",
      " /| /   \\____/   \\ |         ",
      "/ | \\   /    \\   / |         ",
      "|  \\ |-'      '-'| |         ",
      "'  | |           | |         ",
      "   | |           | |         ",
      "   | |           | |         ",
      "   |_|           |_|         ",
      "  [=================]        "
    ];
    horse.forEach((row,j)=>{
      const dx=row.search(/\S/);
      S(127+dx,36+j,row.trim(),j%2===0?"oak":T("wood",1.25));
    });
    for(const i of [141,144])L(i,41,i,42,"red");
    S(136,42,"+++","oak");S(137,43,"---","wood");
  }
  if(id===640)checkpoint();else if(id===641)express();else precinct();
}
