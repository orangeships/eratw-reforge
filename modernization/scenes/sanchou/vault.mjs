import { storeKit } from "../storeroom-furniture.mjs";

// The open doors frame an heirloom cabinet. Gourd-shaped celadon,
// a folding fan and scroll boxes distinguish this from a pantry.
export function vault(id,k) {
  const {text:S,line:L,stamp:D,tone:T}=k;
  const {room,post,beam,rack,books,jar,chest,caseBox,lamp}=storeKit(k,98,"wood","violet");
  room(25,177,48,9);
  for(const x of [12,174]){
    post(x,0,65,"wood",9);
    for(const y of [10,54,59])beam(x-2,y,13,"oak");
  }
  const [a,b,z]=rack(64,10,78,[12,11,8]);
  for(const x of [78,124])jar(x,a,7,x===78?"jade":"steel","oak");
  D(95,a-10,["    .--.    ","    |::|    ","    /  \\    ","   ( '  )   ","    >--<    ","  .'    '.  "," /  '   ::\\ ","(   <+>  ::)"," \\     .::/ ","  '------'  "],"mint");
  for(const x of [71,111])caseBox(x,b,23,8,"wood");
  books(72,z,26,3);books(109,z,22,2);
  lamp(47,17);
  beam(146,41,24,"oak");
  post(148,43,7);post(165,43,7);
  scrolls();
  chest(34,64,51,15,"wood");chest(121,60,39,13,"violet");
  for(let j=-5;j<=5;j++)L(61,46,61+3*j,32+Math.round(j*j*.28),T("oak",j%2?.86:1.23));
  for(let j=-15;j<=15;j++){
    const h=32+Math.round(j*j/32);
    S(61+j,h,"_", "light");S(61+j,h+3,"~","rose");
  }
  S(55,46,"===(o)===","oak");
  function scrolls(){
    for(const x of [149,156,163]){
      for(let y=16;y<41;y++)S(x,y,"|::|",T("violet",.97));
      for(const y of [16,20,38])S(x-1,y,"[====]","oak");
    }
  }
}
