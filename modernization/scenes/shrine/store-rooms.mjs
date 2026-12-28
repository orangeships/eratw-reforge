import { storeKit } from "../storeroom-furniture.mjs";

// Back wall at row 46. A band of sky above the bed is the only opening
// in the ordinary store. Place foreground objects last to mask every pane.
export function drawStoreRoom(id,k) {
  const {text:S,fill:F,stamp:D,line:L,tone:T,stroke:U}=k;
  const {room,window,beam,post,rack,lamp,chest,caseBox,jar,books,ladder,bedding,ash,gold}
    =storeKit(k,id==="large-warehouse"?118:id==="small-warehouse"?72:100);
  function rolls(x,y,n) {
    for(let j=0;j<n;j++) {
      const u=x+j*8,b=y-19-[3,0,5,2][j%4];
      F(u,b,7,y-b,":",T("wood",.64));
      for(const a of [u,u+6])L(a,b,a,y-1,ash);
      S(u,b-1,".-----.","oak");S(u,b,"( (@) )",gold);
      for(const a of [b+5,y-6])S(u,a,"[=====]","jade");
      S(u,y-1,"'-----'",ash);
    }
  }
  function bundle(x,y,c) {
    D(x,y-8,[
      "        _   _        ",
      "       ( \\ / )       ",
      "      .-'(@)'-.      ",
      "   .-'  /  \\   '-.   ",
      "  /  . :    :  .  \\  ",
      " /  ' /      \\  '  \\ ",
      "(____.________._____)",
      " '-----------------' ",
    ],[c,c,"ice",c,c,c,c,T(c,.7)]);
  }
  function towel(x,y,w,c){
    S(x,y-3,"."+"_".repeat(w-2)+".",c);
    S(x,y-2,"(:"+".".repeat(w-4)+":)",c);
    S(x,y-1,"'"+"-".repeat(w-2)+"'",T(c,.82));
  }
  function basket(x,y,w,c) {
    towel(x+3,y-5,w-6,c);
    for(let j=0;j<5;j++){
      const l=j<2?0:j<4?1:2;
      S(x+l,y-5+j,"/"+(j===0||j===4?"=":j%2?"-":":").repeat(w-2*l-2)+"\\",
        T("oak",j===0?1.15:j===4?.79:.73));
    }
    S(x+Math.floor(w/2)-2,y-4,"(---)",ash);
  }
  function robe(x,y,c) {
    D(x,y,[
      "       ___         ",
      "     .'   '.       ",
      " .--' \\   / '--.   ",
      "/  ::  \\ /   :: \\  ",
      "|  ::   V    :: |  ",
      "|  ::  /  *  :: |  ",
      "|  || /      || |  ",
      "|__||/       ||_|  ",
      "    |========|     ",
      "    |===<>===|     ",
      "    | |    : |     ",
      "    | |  * : |     ",
      "    | |    : |     ",
      "    | | *  : |     ",
      "    | |    : |     ",
      "    | |    : |     ",
      "    | |    : |     ",
      "    |________|     ",
    ],["oak",ash,c,c,c,c,c,c,"oak","light",c,c,c,c,c,c,c,c]);
  }
  switch(id) {
    case "warehouse": {
      room(18,177);
      window(110,16,48,15);
      // A short run of reflected slats, broken where the quilt meets the floor.
      for(let j=0;j<4;j++)for(let i=0;i<3;i++)
        S(99+i*11-j*4,60+j*3,"--------",T("steel",.74-j*.11));
      // A tied bundle and three pieces of crockery above the trunks.
      const [a,b,z]=rack(21,11,66,[9,10,10]);
      bundle(36,a,"steel");books(59,a,19,3);
      caseBox(29,b,26,8);jar(65,b,6,"jade");jar(76,b,4);
      caseBox(28,z,21,9,"bark");caseBox(52,z,25,8,ash);
      ladder(2,58,17,49);
      bedding(119,42,41,"jade");
      D(149,60,[" .--. .--. ","(:/\\:|:/\\:)","|/  \\|/  \\|","'----'----'"],[T("oak",.83)]);
      // Free-standing paper lantern on a short packing case.
      caseBox(88,48,21,8,ash);
      D(91,28,["    .---.    ","   /     \\   "," .=========. "," |:       :| "," |:       :| "," |:       :| "," |:       :| "," |:       :| "," |:       :| "," |:       :| "," '=========' ","  ||     ||  "],"oak");
      for(let j=31;j<=37;j++)S(94,j,j===34?"-------":"*#####*",j===34?"wood":"light",j===34?0:1);
      rolls(169,53,3);
      chest(23,65,45,15);
      jar(82,60,9,"steel","wood",true);
      bundle(44,49,"mint");
      break;
    }
    case "small-warehouse": {
      room(29,181,47,7);
      const [a,b,z]=rack(81,11,93,[9,9,9]);
      for(const x of [113,141])post(x,13,33,ash,3);
      for(const [x,y,w,n] of [[88,a,18,3],[119,b,16,4],[149,z,15,2],[86,z,19,4]])books(x,y,w,n);
      for(const [x,y] of [[119,a],[88,b],[148,b],[118,z]])caseBox(x,y,18,7);
      bundle(147,a,"steel");
      lamp(62,15);
      rolls(17,51,4);
      chest(149,64,42,15,ash);
      // A half unrolled scroll, brush pot and writing box on a low desk.
      for(const u of [44,112])post(u,55,11,ash);
      F(40,48,80,9,".",T("wood",.62));
      beam(38,56,84);
      U([[38,56],[46,47],[112,47],[121,56]],"oak");
      caseBox(90,53,22,7,"wood");
      D(48,45,[" \\ | / ","  \\|/  "," .===. "," |:::| "," |:::| "," '---' "],"steel");
      for(let j=0;j<6;j++){
        S(61-j,49+j,[".____________________.","| ::= :::::  :: .::  |","| .   .     .      . |","| :::  ::  :::::::   |","| .   .     .      . |","|____________________|"][j],T("light",.85));
        S(83-j,49+j,j===5?"(@)":"::/",gold);
      }
      books(122,57,19,4);books(125,49,15,2);
      break;
    }
    case "large-warehouse": {
      room(38,163,43,10);
      window(95,13,40,11,false);
      for(const [x,w] of [[48,37],[137,26]]){
        caseBox(x,43,w,10,ash);caseBox(x+3,33,w-8,7,"bark");
      }
      lamp(111,26);
      for(const [x,y,w] of [[1,6,78],[150,13,53]]){
        const [a,b,z]=rack(x,y,w,[13,13,13]);
        for(const [j,h] of [a,b,z].entries()){
          const start=x+15+(j===1?4:0);
          jar(start,h,j===0?7:8,j===2?"jade":"steel",j===0?"bark":"wood",j===1);
          if(x>100&&j===0)books(start+10,h,15,4);
          else jar(start+20,h,j===2?6:8,ash,j===1?"wine":"wood");
          if(w>60){
            if(j===1)caseBox(start+31,h,18,9);
            else if(j===0)jar(start+45,h,8,"steel","bark",true);
            else bundle(start+31,h,"steel");
          }
        }
      }
      ladder(75,59,10,46);
      chest(141,65,44,14);
      jar(155,49,10,"jade","wine",true);
      jar(24,66,16,"steel","wine",true);jar(55,61,12,ash,"wood");
      break;
    }
    case "closet": {
      room(28,169,47);
      // The partly closed sliding door hides the near half of the alcove.
      const levels=rack(24,12,54,[10,10,11]);
      for(const [i,y] of levels.entries()) {
        if(i===2)caseBox(31,y,37,9,ash);
        else for(let j=0;j<3;j++)towel(32+j%2*3,y-3*j,32-j*2,["plum","steel","mint","violet"][i+j]);
      }
      beam(92,12,78);
      for(const [x,c] of [[96,"violet"],[121,"jade"]])robe(x,14,c);
      bedding(96,43,43,"violet");
      lamp(83,18,"wood");
      for(const x of [0,151]){
        const w=x===0?17:49;
        F(x,0,w,71);
        for(let i=x;i<x+w;i+=12)post(i,0,70,T(ash,.55),2);
        for(let j=4;j<71;j+=10)S(x,j,"-".repeat(w),T("steel",.54));
        post(x===0?15:151,0,71,ash,5);
      }
      D(159,36,[".---.","|(@)|","'---'"],"oak");
      chest(14,65,42,13,ash);
      bundle(24,51,"rose");
      break;
    }
    case "kaiko-hut": {
      room(19,177,45);
      window(103,14,57,16,false);
      bedding(124,39,37,"jade");
      // Stone firebox, kettle, two bowls. All feet are on the hearth.
      F(23,36,45,14,":",T("slate",.68));
      beam(21,35,49,"steel");
      F(31,39,27,10);
      for(let j=0;j<3;j++)S(26,39+j*4,"---",ash);
      D(36,40,["      (    )      ","  (    )  (    )  ","   )  ( /\\ )  (   ","  (  / V  V \\  )  ","   \\/        \\/   ","  /            \\  "," /______________\\ "],"wood");
      for(let j=0;j<3;j++)S(40-j,46-j,["#@@#%#@@#","*%##****","  % **"][j],"light",1);
      D(30,25,["        .------.       ","      .'        '.     ","     /            \\    ","    |      ()      |   ","    |  .---==---.  |   ","__  .-'----------'-.   ","\\ \\(   '        ::: )  "," \\_|    '        .: |  ","   (              : )  ","    \\______________/   ","      '----------'     "],"ice");
      k.mist(35,24,6,"steel");
      beam(27,16,39);for(const x of [30,42,54])S(x,15,"\\____/","mint");
      lamp(79,12);
      for(const a of [61,119])post(a,56,9);
      for(let j=0;j<8;j++)S(57+j,56-j,(j===7?"_":".").repeat(70-2*j),T(ash,j===7?.98:.65));
      beam(56,56,72);
      D(82,45,["       o     ","   .---^---. "," __/-------\\_"," \\         | )","  (   *    |/ ","   \\______/  "],"mint");
      for(const a of [71,103])D(a,51,[".------.","\\      /"," '----' "],"ice");
      D(141,60,["   .------------.  ","  / .          . \\ "," /________________\\"," '----------------'"],"jade");
      break;
    }
    case "onsen-dressing":
    case "dressing": {
      const spring=id==="onsen-dressing";
      room(spring?33:18,spring?161:179,46,8);
      if(spring)window(38,13,74,21,true);
      else window(91,16,34,16);
      const x=spring?120:13;
      const [a,b,z]=rack(x,12,64,[9,9,10]);
      post(x+30,15,z-14,ash,3);
      for(const [i,base] of [a,b,z].entries()){
        if(i!==1)basket(x+7,base,20,i===2?"mint":"steel");
        else {towel(x+7,base,20,"steel");towel(x+8,base-3,17,"ice");}
        if(!spring||i!==2)basket(x+37,base,20,i===1?"pearl":"ice");
      }
      if(!spring){
        beam(133,16,44);robe(133,18,"steel");for(let j=0;j<13;j++)S(158,19+j,j===12?"========":"|:   ::|","mint");
        chest(142,61,44,14);
      }else{
        beam(0,14,34);robe(6,16,"jade");k.mist(76,32,5,"steel");
        for(let j=0;j<10;j++)S(48-j*2,40+j,(j===0||j===9?"=":j%2?".":" ").repeat(46+j*3),T("jade",.69));
      }
      const t=spring?70:32;
      for(const a of [t+4,t+62])post(a,56,9);
      for(let j=0;j<5;j++)S(t+j,55-j,"-".repeat(70-j*2),T(ash,j===4?1:.56));
      beam(t,55,70);
      basket(t+8,54,26,"ice");
      towel(t+39,54,23,"jade");towel(t+41,51,21,"steel");
      lamp(spring?104:82,spring?10:13,spring?"wood":"oak");
      break;
    }
    default: throw Error("Unknown store "+id);
  }
}
