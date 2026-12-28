// Build-time pinhole projection onto the 6:10 character grid. Each column
// cuts a vertical slice through a solid. The nearest surface owns both
// the glyph and its weather flag, including black gaps in the hatching.
export function viewpoint({put, windowSpan, tone}, [cx, eye, cz, yaw, horizon, focal=126], outline=false) {
  const c=Math.cos(yaw), s=Math.sin(yaw), fy=focal*.6;
  const depth=new Float32Array(200*72).fill(Infinity);
  function project(x,y,z) {
    const d=(x-cx)*s+(z-cz)*c;
    return [Math.round(99.5+focal*((x-cx)*c-(z-cz)*s)/d),Math.round(horizon-fy*(y-eye)/d),d];
  }
  function cell(i,j,d,ch,col,tag=0,glass=false) {
    const n=i+j*200;
    if(i<0||j<0||i>=200||j>=72||d<=0||d>depth[n]+.0001) return;
    depth[n]=d;
    put(i,j,ch,col,tag);
    if(glass) windowSpan(i,j,1);
  }
  function solid(x,y,z,w,h,l,material) {
    for(let i=0;i<200;i++) {
      const u=(i-99.5)/focal, dx=s+c*u || 1e-9, dz=c-s*u || 1e-9;
      const tx=((dx>0?x:x+w)-cx)/dx, tz=((dz>0?z:z+l)-cz)/dz;
      const near=Math.max(tx,tz,.05), far=Math.min(tx+w/Math.abs(dx),tz+l/Math.abs(dz));
      if(near>far) continue;
      const hi=horizon-fy*(y+h-eye)/(y+h>eye?near:far);
      const lo=horizon-fy*(y-eye)/(y>eye?far:near);
      for(let j=Math.max(0,Math.ceil(hi));j<=Math.min(71,lo);j++) {
        const dy=(horizon-j)/fy || 1e-9;
        const ty=((dy>0?y:y+h)-eye)/dy, d=Math.max(near,ty);
        if(d>depth[i+200*j]+.0001) continue;
        const face=ty>near?(dy>0?"under":"top"):tx>tz?"side":"front";
        const a=cx+dx*d-x,b=eye+dy*d-y,r=cz+dz*d-z;
        const across=face==="side"?r:a, width=face==="side"?l:w;
        const edge=Math.min(across,width-across);
        if(typeof material==="function") {
          const ink=material(a,b,r,face,i,j,d);
          if(ink) cell(i,j,d,...ink);
        } else {
          if(outline) {
            // Draw the joinery, not the grain. Black faces still own their
            // depth, so a bed or screen hides the window behind it.
            const top=face==="top"||face==="under", end=top?Math.min(a,w-a):edge;
            const lip=top?Math.min(r,l-r):Math.min(b,h-b);
            const vertical=end<d/focal*.95, horizontal=lip<d/fy*.92;
            const light=face==="under"?.37:face==="side"?.62:top?.93:.8;
            const bevel=!top&&across<d/focal*2.25;
            const ch=vertical&&h>.35?"|":horizontal?(top||h-b<b?"-":"_"):bevel?":":" ";
            cell(i,j,d,ch,tone(material,light*(vertical?1.17:horizontal?1.21:bevel?.59:.25)));
            continue;
          }
          const top=face==="top", bevel=h-b<d/fy*.68 || edge<d/focal*.63;
          const k=face==="under"?.22:top?.78:face==="side"?.51:.81;
          const relief=.78+.22*Math.cos(3.14*(across/width-.16));
          const light=k*(.64+.36*b/h)*relief+.14*Math.exp(-across*5);
          const ch=top?(bevel||r<.12?"=":"-"):bevel?(h-b<d/fy*.68?"=":"|")
            :face==="side"?":":width<.46?"#":h<.32?"=":".";
          cell(i,j,d,ch,tone(material,light*(bevel?1.46:1.2)));
        }
      }
    }
  }
  function stamp(x,y,z,rows,col,tag=0) {
    const [a,b,d]=project(x,y,z);
    rows.forEach((row,j)=>[...row].forEach((ch,i)=>{
      if(ch!==" ") cell(a+i-Math.floor(row.length/2),b+j,d,ch,typeof col==="function"?col(i,j):col,tag);
    }));
  }
  // A floor seam parallel to world Z converges towards the camera's
  // vanishing point. In an oblique shot this can be far from mid-screen.
  function floorSeam(x) {
    const slope=(x-cx)/(eye*c);
    return Math.abs(slope)<.4?"|":slope<0?"/":"\\";
  }
  return {solid,project,stamp,cell,floorSeam};
}
