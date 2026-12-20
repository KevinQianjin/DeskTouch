/* DeskTouch 4.0. Paper-relative orientation, view transfer and motion evidence.
   No text, prompted key or language model is available in this module. */
(function(root,make){
 const api=make(typeof module!=='undefined'&&module.exports?require('./camera-pose.js'):root.DeskCameraPose);
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 else root.DeskPulse=api;
})(globalThis,function(Pose){
 'use strict';
 const hypot=Math.hypot;
 const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z);
 const len=p=>hypot(p.x,p.y,p.z);
 const clip=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
 const sub=(p,q)=>({x:p.x-q.x,y:p.y-q.y,z:p.z-q.z});
 const proj=(pose,d)=>Pose.toPaperDir(pose,d.x,d.y,d.z);
 const dots=[5,9,13,17];
 const viewCache=new WeakMap();
 // Re-using finger geometry after moving the page is allowed only when
 // orientation, camera angles, scale and all four relative corners agree.
 function transfer(sig,board){
   if(!Array.isArray(sig)||sig.length!==11||!sig.every(Number.isFinite)||!board?.paper||
      board.corners?.length!==4||sig[0]!==+board.flipX||sig[1]!==+board.flipY||
      sig[2]<.012||sig[2]>.1||Math.abs(board.pitch/sig[2]-1)>.043)return false;
   const cached=viewCache.get(board);
   if(cached?.sig===sig)return cached.ok;
   const corners=board.corners.map((p,i)=>({x:sig[3+2*i],y:sig[4+2*i]}));
   const delta=corners.map((p,i)=>sub({...board.corners[i],z:0},{...p,z:0}));
   const mean=k=>delta.reduce((sum,v)=>sum+v[k],0)/4;
   const x=mean('x'),y=mean('y'),pitch=sig[2];
   let ok=hypot(x,y)<Math.min(.088,pitch*4.2)&&delta.every(v=>hypot(v.x-x,v.y-y)<pitch*.32);
   if(ok){
     const old=Pose.estimate({...board,corners,pitch}),fresh=Pose.estimate(board);
     ok=!!(old?.valid&&fresh?.valid&&Math.abs(old.elevationDeg-fresh.elevationDeg)<4.1&&
       Math.abs(fresh.cz/old.cz-1)<.085&&Math.abs(fresh.f/old.f-1)<.09&&
       fresh.R.every((r,i)=>hypot(...r.map((q,j)=>q-old.R[i][j]))<.091));
   }
   viewCache.set(board,{sig,ok});
   return ok;
 }
 // Compare the 3D palm direction with the *sheet*, independent of screen y.
 // Retain the original gate if landmarks, wrist or projection are unreliable.
 function orient(h,board,pose){
   if(!h||!pose?.valid||pose.weight<.18||!h.world||h.world.length!==21)return;
   const w=h.world;
   if(![0,...dots].every(i=>finite(w[i])))return;
   const avg=k=>dots.reduce((s,i)=>s+w[i][k],0)*.25;
   const forward=proj(pose,sub({x:avg('x'),y:avg('y'),z:avg('z')},w[0]));
   const across=proj(pose,sub(w[17],w[5]));
   if(len(forward)<.028||len(forward)>.17||len(across)<.025||len(across)>.155)return;
   const facing=-forward.y/len(forward),side=across.x*(h.n?1:-1)/len(across);
   const on=dots.filter((i,j)=>{
     const q=board.grid(h.p[i+3]);
     return h.visible[j+1]&&q && q.x>-.65&&q.x<15.65&&Math.abs(q.y)<2.95;
   }).length;
   h.sheetFacing=facing;
   if(h.facing<-.1&&facing>.52&&side>.37&&on>=2){
     h.screenFacing=h.facing;h.facing=facing;
   }
 }
 function attach(b,h,i,pose){
   const w=h.world,id=4*(i+1);
   if(!pose?.valid||!w||![id,id-1,id-2,id-3].every(k=>finite(w[k])))return;
   const tip=w[id],base=w[id-3],out=proj(pose,sub(tip,base));
   const chain=len(sub(tip,w[id-1]))+len(sub(w[id-1],w[id-2]))+len(sub(w[id-2],base));
   if(chain<.025||chain>.18)return;
   b.flexion=1-len(out)/chain;b.tipDepth=out.z*1000/19.05;
   b.reach=out.z/chain;
   const others=[4,8,12,16,20].filter(k=>id!==k&&h.visible[k/4-1]&&finite(w[k]));
   if(others.length>=2)b.clearance=Math.max(...others.map(k=>proj(pose,sub(w[k],tip)).z))*1000/19.05;
 }
 // Additional path for sparse, non-uniform neural samples. A gap alone
 // never authorizes an event. Demand a local pulse plus stop/reversal in
 // the plane-normal direction, after factoring out whole-hand translation.
 function sparse(series,sensitivity){
   if(series.length<3)return null;
   const [a,b,c]=series.slice(-3),before=b.t-a.t,after=c.t-b.t;
   if(Math.max(before,after)<81||before<10||after<10||before>204||after>204||
      b.palmShift>.49||c.palmShift>.55||b.ray||b.tilt||c.tilt)return null;
   const change=Number.isFinite(b.tipDepth-a.tipDepth)?b.tipDepth-a.tipDepth:0;
   const release=Number.isFinite(c.tipDepth-b.tipDepth)?b.tipDepth-c.tipDepth:0;
   const flex=Math.abs(b.flexion-a.flexion)||0;
   const drop=b.z-a.z,bend=Math.abs(b.arc-a.arc);
   const normal=b.normal??0,retreat=c.normal??0;
   const beforeXY=hypot(b.x-a.x,b.y-a.y),afterXY=hypot(c.x-b.x,c.y-b.y);
   const lead=b.localEnergy-(b.otherPeak||0);
   const contrast=b.localEnergy-Math.min(a.localEnergy,c.localEnergy);
   const weight=Math.max(0,normal,Math.min(.65,change)*.72);
   const stop=afterXY<Math.max(.055,beforeXY*.59)&&retreat<.06;
   const bounce=retreat<-.054||release>.090||c.z-b.z<-.06;
   if(b.localEnergy<.135-.005*sensitivity||lead<.046||contrast<.07||!stop&&!bounce||
      beforeXY>1.27||Math.abs(b.point.x-a.point.x)>.86||b.ascending&&change<.12||normal<-.12)return null;
   const paper=weight>.078&&weight>(b.plane??beforeXY)*.51&&
     (drop>.018||change>.13||flex>.022||normal>.20);
   const light=drop>.043&&bend>.015&&beforeXY<.36&&b.localEnergy>.19&&lead>.085;
   if(!paper&&!light)return null;
   const strength=.12+clip(weight*.59,0,.26)+.35*b.localEnergy+clip(lead*.22,0,.1);
   if(strength<.255-sensitivity*.008)return null;
   return {signal:b,hit:b,short:true,strength,sparse:true,normalImpact:true,departing:bounce};
 }
 // Abstain when the fingertip only moved with the palm, or when an
 // isolated landmark jump has no image evidence at that finger. Missing
 // energy (first sample after a tracking gap) is not evidence of zero.
 function unconfirmed(r){
   const q=r.signal;
   if(r.flow||!q.texture||!Number.isFinite(q.tipDepth))return false;
   if(q.localEnergy<.04&&(q.otherPeak>.08||q.plane>.16||q.palmShift>.15))return true;
   return q.palmShift>.53&&q.localEnergy<.2&&q.plane>.11&&
     !(r.normalImpact&&q.normal>.26&&q.localEnergy>.12);
 }
 // A personal classifier may propose a light tap before thresholding.
 // It needs both positive and negative examples, and cannot on its own
 // turn hand travel, a stationary finger or a missing frame into a hit.
 function learned(series,probability,features){
   if(!probability||series.length<3)return null;
   const [a,b,c]=series.slice(-3);
   if(!b.texture||b.ray||a.tilt||b.tilt||c.tilt||b.t-a.t>139||c.t-b.t>139||
      b.palmShift>.25||b.localEnergy<.102||b.localEnergy-b.otherPeak<.049||
      b.ascending||b.planar||b.plane>.33||b.normal<-.04)return null;
   const excursion=b.z-a.z>.036||b.normal>.091||b.tipDepth-a.tipDepth>.093;
   const recovery=c.normal<-.043||c.z-b.z<-.042||c.tipDepth-b.tipDepth<-.072;
   if(!excursion||!recovery)return null;
   const v=features(series,series.length-2);
   if(!v||!(probability(v)>.82))return null;
   return {signal:b,hit:b,short:true,personalPulse:true,normalImpact:true,departing:true,
     strength:.221+.123*b.localEnergy};
 }
 // The optical peak may fall BETWEEN two landmark passes. The displacement
 // is measured back to the observed stop, in paper pitches, from the current
 // pad. Do not borrow an image from the nearby landmark for cloud review.
 function optical(series,sensitivity,now,previous){
   const b=series.at(-1),a=series.at(-2),p=b?.flow;
   if(!a||!p||b.t!==now||p.t<=previous+92||p.t<=a.t-55||p.t>b.t||b.t-p.t>161||
      ![p.t,p.dx,p.dy,p.strength,p.quality,p.along,p.after,p.cross,p.energy].every(Number.isFinite)||
      p.near||p.quality<.55||p.strength<.319-.009*sensitivity||p.strength>.9||
      p.along<.105||p.along>.94||p.energy<.16||p.cross>.17||hypot(p.dx,p.dy)>.79||
      b.palmShift>.34||b.tilt||a.tilt)return null;
   const cue=Math.abs(b.z-a.z)>.038||Math.abs(b.flexion-a.flexion)>.022||
     Math.abs(b.tipDepth-a.tipDepth)>.095||b.localEnergy>.12;
   if(!p.rebound&&(!cue||p.after>.045||p.along<.15)||!cue&&p.strength<.44)return null;
   return {hit:b,signal:b,short:true,strength:p.strength,flow:p,
     point:{x:b.point.x+p.dx,y:b.point.y+p.dy}};
 }
 return {transfer,orient,attach,sparse,optical,learned,unconfirmed};
});
