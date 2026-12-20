/* DeskTouch 1.2 · Single-plane camera intrinsics, 3D pose and height-aware ray back-projection.
   Coordinates are in paper key pitches (1 pitch = 19.05 mm). Z < 0 is above the paper.
   Pure JavaScript, zero dependencies, cached per locked paper board. */
(function(root,make){
  const api=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DeskCameraPose=api;
})(globalThis,function(){
  'use strict';
  const unit=19.05,x0=(297-15*unit)/2,axis=99.5;
  const refs=[[20,20],[277,20],[277,190],[20,190]].map(([x,y])=>({x:(x-x0)/unit,y:(y-axis)/unit}));
  const clip=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
  const dot3=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const norm3=a=>Math.hypot(a[0],a[1],a[2]);
  const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const F_PRIOR=0.80,F_MIN=0.45,F_MAX=2.20;
  const cache=new WeakMap();

  function homography(src,dst){
    const rows=[];
    for(let i=0;i<4;i++){
      const x=src[i].x,y=src[i].y,X=dst[i].x,Y=dst[i].y;
      rows.push([x,y,1,0,0,0,-x*X,-y*X,X],[0,0,0,x,y,1,-x*Y,-y*Y,Y]);
    }
    for(let i=0;i<8;i++){
      let best=i;
      for(let j=i+1;j<8;j++)if(Math.abs(rows[j][i])>Math.abs(rows[best][i]))best=j;
      if(Math.abs(rows[best][i])<1e-10)return null;
      [rows[best],rows[i]]=[rows[i],rows[best]];
      const p=rows[i][i];
      for(let k=i;k<9;k++)rows[i][k]/=p;
      for(let j=0;j<8;j++)if(j!==i){
        const f=rows[j][i];
        for(let k=i;k<9;k++)rows[j][k]-=f*rows[i][k];
      }
    }
    return rows.map(r=>r[8]);
  }

  // Estimate focal length f (in image-width units) and camera extrinsics [R|t] from the
  // locked 4-corner paper homography using Zhang's single-plane orthogonality constraints.
  // Smoothly falls back to a standard 2K webcam FOV prior when viewing nearly top-down.
  function estimate(board,aspectArg){
    if(!board?.paper||board.corners?.length!==4)return null;
    const aspect=Number.isFinite(board.aspect)&&board.aspect>0?board.aspect:
      Number.isFinite(aspectArg)&&aspectArg>0?aspectArg:16/9;
    const hit=cache.get(board);
    if(hit&&Math.abs(hit.aspect-aspect)<1e-6)return hit;

    const H=homography(refs,board.corners);
    if(!H||!H.every(Number.isFinite))return null;
    const dvals=refs.map(r=>H[6]*r.x+H[7]*r.y+1);
    const dmin=Math.min(...dvals),dmax=Math.max(...dvals);
    if(!(dmin>0.05))return null;
    const persp=(dmax-dmin)/dmin;

    const cx0=0.5,cy0=0.5/aspect;
    const a=[H[0]-cx0*H[6],H[3]-cy0*H[6],H[6]];
    const b=[H[1]-cx0*H[7],H[4]-cy0*H[7],H[7]];
    const c=[H[2]-cx0,H[5]-cy0,1];

    const p1=a[0]*b[0]+a[1]*b[1],q1=a[2]*b[2];
    const p2=(a[0]*a[0]+a[1]*a[1])-(b[0]*b[0]+b[1]*b[1]),q2=a[2]*a[2]-b[2]*b[2];
    const scale2=0.5*(a[0]*a[0]+a[1]*a[1]+b[0]*b[0]+b[1]*b[1]);
    if(!(scale2>1e-12))return null;

    const denom=p1*p1+0.25*p2*p2;
    const u0=1/(F_PRIOR*F_PRIOR);
    const reg=(0.004*scale2)*(0.004*scale2);
    const num=-(p1*q1+0.25*p2*q2);
    let f=F_PRIOR,fSource='prior';
    if(denom>4*reg){
      const uRaw=num/denom;
      const uBlend=(num+reg*u0)/(denom+reg);
      if(uRaw>=1/(F_MAX*F_MAX)&&uRaw<=1/(F_MIN*F_MIN)){
        f=1/Math.sqrt(uBlend);
        fSource='zhang';
      }else if(uRaw>0){
        f=clip(1/Math.sqrt(uRaw),F_MIN,F_MAX);
        fSource='clamped';
      }
    }

    const v1=[a[0]/f,a[1]/f,a[2]];
    const v2=[b[0]/f,b[1]/f,b[2]];
    const vt=[c[0]/f,c[1]/f,c[2]];
    const n1=norm3(v1),n2=norm3(v2),s=0.5*(n1+n2);
    if(!(n1>1e-8&&n2>1e-8&&s>1e-8))return null;
    const e1=v1.map(v=>v/n1),e2=v2.map(v=>v/n2);
    const sum=[e1[0]+e2[0],e1[1]+e2[1],e1[2]+e2[2]];
    const diff=[e1[0]-e2[0],e1[1]-e2[1],e1[2]-e2[2]];
    const ns=norm3(sum),nd=norm3(diff);
    if(ns<1e-6||nd<1e-6)return null;
    const s1=sum.map(v=>v/ns),s2=diff.map(v=>v/nd);
    const r1=s1.map((v,i)=>(v+s2[i])*Math.SQRT1_2);
    const r2=s1.map((v,i)=>(v-s2[i])*Math.SQRT1_2);
    const r3=cross3(r1,r2);
    const t=vt.map(v=>v/s);

    // Camera optical center in paper coordinates: C = -R^T t.
    // Because +r3 points into the desk, camera height above paper is cz = -C_z = +(r3 · t).
    const cx=-dot3(r1,t),cy=-dot3(r2,t),cz=dot3(r3,t);
    const valid=Number.isFinite(cx)&&Number.isFinite(cy)&&Number.isFinite(cz)&&cz>2.5&&cz<200;
    const weight=valid?clip((persp-0.008)/0.032,0,1):0;
    const horiz=Math.hypot(cx-7.5,cy);
    const elevationDeg=valid?Math.atan2(cz,horiz)*180/Math.PI:90;
    const azimuthDeg=valid?Math.atan2(cy,cx-7.5)*180/Math.PI:0;
    const distanceMm=valid?Math.hypot(horiz,cz)*unit:0;

    const pose=Object.freeze({
      aspect,f,fSource,persp,weight,valid,
      R:[r1,r2,r3],t,cx,cy,cz,
      elevationDeg,azimuthDeg,distanceMm
    });
    cache.set(board,pose);
    return pose;
  }

  // Exact ray intersection with the plane Z = -heightPitch (above the paper),
  // given the ray's Z = 0 intersection rawPoint = board.grid(p).
  function backProject(pose,rawPoint,heightPitch){
    if(!rawPoint||!pose||!pose.weight||!Number.isFinite(heightPitch)||heightPitch===0)return rawPoint;
    const k=clip(pose.weight*heightPitch/pose.cz,-0.45,0.45);
    return {
      x:rawPoint.x+k*(pose.cx-rawPoint.x),
      y:rawPoint.y+k*(pose.cy-rawPoint.y)
    };
  }

  // Parallax correction per unit height above paper at rawPoint.
  function parallaxDir(pose,rawPoint,maxSlope=2.0){
    if(!rawPoint||!pose||!pose.weight)return {x:0,y:0};
    const px=pose.weight*(pose.cx-rawPoint.x)/pose.cz;
    const py=pose.weight*(pose.cy-rawPoint.y)/pose.cz;
    const m=Math.hypot(px,py);
    if(m<=maxSlope)return {x:px,y:py};
    const k=maxSlope/m;
    return {x:px*k,y:py*k};
  }

  // Transform a 3D vector from camera coordinates into paper coordinates via R^T.
  function toPaperDir(pose,dx,dy,dz){
    if(!pose||!pose.valid||pose.weight===0)return {x:dx,y:dy,z:dz};
    const [r1,r2,r3]=pose.R;
    const v=[dx,dy,dz];
    return {x:dot3(r1,v),y:dot3(r2,v),z:dot3(r3,v)};
  }

  // Synthetic camera projection helpers for verification and tests.
  function project3D(pose,X,Y,heightAbovePaper=0){
    const [r1,r2,r3]=pose.R,t=pose.t;
    const z=-heightAbovePaper;
    const px=X*r1[0]+Y*r2[0]+z*r3[0]+t[0];
    const py=X*r1[1]+Y*r2[1]+z*r3[1]+t[1];
    const pz=X*r1[2]+Y*r2[2]+z*r3[2]+t[2];
    if(!(pz>1e-4))return null;
    return {x:0.5+pose.f*px/pz,y:0.5/pose.aspect+pose.f*py/pz,pz};
  }

  function syntheticCamera({cx=7.5,cy=-16,cz=16,f=0.80,aspect=16/9,lookX=7.5,lookY=0}={}){
    // Build a pinhole camera at C = (cx, cy, -cz) looking at (lookX, lookY, 0),
    // with camera +x aligned closely with paper +X so the sheet appears upright.
    const fwd=[lookX-cx,lookY-cy,cz];
    const fn=norm3(fwd);
    const zc=fwd.map(v=>v/fn); // paper coords of camera +z axis
    const refX=[1,0,0];
    const ycRaw=cross3(zc,refX);
    const yn=norm3(ycRaw);
    const yc=ycRaw.map(v=>v/yn); // camera +y (down in image)
    const xc=cross3(yc,zc);      // camera +x (right in image)
    // Rows of R are xc, yc, zc; columns of R are r1, r2, r3.
    const r1=[xc[0],yc[0],zc[0]];
    const r2=[xc[1],yc[1],zc[1]];
    const r3=[xc[2],yc[2],zc[2]];
    const C=[cx,cy,-cz];
    const t=[-dot3(xc,C),-dot3(yc,C),-dot3(zc,C)];
    return {R:[r1,r2,r3],t,f,aspect,cx,cy,cz};
  }

  return {estimate,backProject,parallaxDir,toPaperDir,project3D,syntheticCamera,refs,F_PRIOR};
});
