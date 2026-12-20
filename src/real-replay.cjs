'use strict';
// DeskTouch 1.2 · Offline replay & error decomposition across V1.0, V1.1, and V1.2.
// Usage:
//   node real-replay.cjs <trial-log.json> [more.json...] [--strength 100] [--guard 8] [--no-model]
//   node real-replay.cjs --synthetic [--cx -8] [--cy -14] [--cz 14]
const fs=require('node:fs');
const S=require('../app/paper.js');
const Pose=require('../app/camera-pose.js');
const K100=require('../app/key-engine-v100.js');
const K110=require('../app/key-engine-v110.js');
const K120=require('../app/key-engine.js');
const P120=require('../app/pads.js');

const med=a=>{if(!a.length)return 0;const s=a.slice().sort((x,y)=>x-y);return .5*(s[s.length>>1]+s[(s.length-1)>>1]);};
const inflatePts=arr=>arr.map(p=>Array.isArray(p)?{x:p[0],y:p[1],z:p[2]||0}:{x:p.x,y:p.y,z:p.z||0});

function inflateHands(hands,flipX,flipY){
  return (hands||[]).map(h=>{
    const pts=inflatePts(h.points||[]);
    if(flipX||flipY)for(const p of pts){if(flipX)p.x=1-p.x;if(flipY)p.y=1-p.y;}
    return {
      points:pts,
      world:h.world?inflatePts(h.world):undefined,
      clipped:h.clipped||Array(5).fill(false),
      score:h.score??.95,
      energy:h.energy||[0,0,0,0,0]
    };
  });
}

// Align emitted events against target characters using DP edit alignment so each
// matched or substituted stroke is paired with the target key it was aimed at.
function alignEvents(events,target){
  const m=target.length,n=events.length;
  const dp=Array.from({length:m+1},()=>Array(n+1).fill(0));
  const bt=Array.from({length:m+1},()=>Array(n+1).fill(0));
  for(let i=1;i<=m;i++){dp[i][0]=i;bt[i][0]=1;}
  for(let j=1;j<=n;j++){dp[0][j]=j;bt[0][j]=2;}
  for(let i=1;i<=m;i++)for(let j=1;j<=n;j++){
    const ch=K120.trialCode(events[j-1].id);
    const sub=dp[i-1][j-1]+(ch===target[i-1]?0:1);
    const del=dp[i-1][j]+1,ins=dp[i][j-1]+1;
    if(sub<=del&&sub<=ins){dp[i][j]=sub;bt[i][j]=0;}
    else if(del<=ins){dp[i][j]=del;bt[i][j]=1;}
    else{dp[i][j]=ins;bt[i][j]=2;}
  }
  const pairs=[];
  for(let i=m,j=n;i>0||j>0;){
    const op=bt[i][j];
    if(op===0){
      const tId=target[i-1]===' '?'Space':target[i-1];
      pairs.push({targetId:tId,event:events[j-1],hit:K120.trialCode(events[j-1].id)===target[i-1]});
      i--;j--;
    }else if(op===1)i--;
    else j--;
  }
  return pairs.reverse();
}

function replayOne(log,KMod,version,cfg={}){
  const opts={...K120.senseDefaults,...(log.options||{})};
  if(cfg.strength!=null)opts.padStrength=cfg.strength;
  if(cfg.guard!=null)opts.guard=cfg.guard;
  const engine=new KMod.Engine(opts,{});
  const lock=new S.Lock();
  const aspect=log.aspect||16/9;
  const usePad=version!=='v100'&&opts.paper&&opts.pads!==false;
  const padModel=cfg.noModel?null:(log.padModel||null);
  const events=[];
  let actual='',blocked=0,lastBoard=null,lastPose=null;
  for(const f of log.frames||[]){
    const fixed=opts.paper?(f.tags?lock.tick(f.tags,f.t,aspect):lock.board):undefined;
    if(fixed){lastBoard=fixed;lastPose=Pose.estimate(fixed,aspect);}
    const flipX=f.flipped?false:(fixed?.flipX||false);
    const flipY=f.flipped?false:(fixed?.flipY||false);
    const raw=inflateHands(f.hands,flipX,flipY);
    const aux={
      paper:fixed,
      lens:null,
      pad:usePad?{model:padModel,strength:opts.padStrength}:null,
      audio:log.mic==='on',
      knocks:f.knocks||[],
      paused:false,
      prefix:actual
    };
    const out=engine.update(raw,f.t,aspect,aux);
    for(const ev of out.events){
      const c=out.contacts?.[ev.index];
      events.push({...ev,contact:c||null,pose:lastPose});
      actual+=K120.trialCode(ev.id);
    }
    blocked+=out.rejected.filter(r=>r==='boundary').length;
  }
  const grade=K120.compareKeys(actual,log.target||K120.phrase);
  const aligned=alignEvents(events,log.target||K120.phrase);
  const byFinger={},byKey={};
  const allDx=[],allDy=[],allCam=[],allFin=[];
  for(const {targetId,event} of aligned){
    const k=K120.byId[targetId];
    if(!k||targetId==='Space')continue;
    const dx=event.point.x-k.x,dy=event.point.y-k.y;
    allDx.push(dx);allDy.push(dy);
    const pose=event.pose;
    let alongCam=0,alongFin=0;
    if(pose&&pose.weight>0){
      const cx=pose.cx-k.x,cy=pose.cy-k.y,cn=Math.hypot(cx,cy)||1;
      alongCam=(dx*cx+dy*cy)/cn;
      allCam.push(alongCam);
    }
    if(event.contact?.shape){
      const [sx,sy]=event.contact.shape,sn=Math.hypot(sx,sy)||1;
      alongFin=(dx*sx+dy*sy)/sn;
      allFin.push(alongFin);
    }
    const fn=K120.fingerName(event.index);
    (byFinger[fn]??=[]).push({dx,dy,alongCam,alongFin});
    (byKey[targetId]??=[]).push({dx,dy,alongCam,alongFin});
  }
  const summarize=list=>({
    n:list.length,
    medDx:list.length?+med(list.map(v=>v.dx)).toFixed(3):null,
    medDy:list.length?+med(list.map(v=>v.dy)).toFixed(3):null,
    rmse:list.length?+Math.sqrt(list.reduce((s,v)=>s+v.dx*v.dx+v.dy*v.dy,0)/list.length).toFixed(3):null,
    alongCam:list.length?+med(list.map(v=>v.alongCam)).toFixed(3):null,
    alongFin:list.length?+med(list.map(v=>v.alongFin)).toFixed(3):null
  });
  return {
    version,actual,blocked,...grade,pose:lastPose,
    overall:{
      n:allDx.length,
      medDx:allDx.length?+med(allDx).toFixed(3):null,
      medDy:allDy.length?+med(allDy).toFixed(3):null,
      rmse:allDx.length?+Math.sqrt(allDx.reduce((s,x,i)=>s+x*x+allDy[i]*allDy[i],0)/allDx.length).toFixed(3):null,
      alongCam:allCam.length?+med(allCam).toFixed(3):null,
      alongFin:allFin.length?+med(allFin).toFixed(3):null
    },
    byFinger:Object.fromEntries(Object.entries(byFinger).map(([k,v])=>[k,summarize(v)])),
    byKey:Object.fromEntries(Object.entries(byKey).map(([k,v])=>[k,summarize(v)]))
  };
}

function replayAll(log,cfg={}){
  return {
    target:log.target,
    v100:replayOne(log,K100,'v100',cfg),
    v110:replayOne(log,K110,'v110',cfg),
    v120:replayOne(log,K120,'v120',cfg)
  };
}

// Build a physically accurate 3D pinhole synthetic typing log from an arbitrary oblique camera.
// Each fingertip pad lands at the true key center (kx, ky, 0); the MediaPipe TIP landmark sits
// ahead of the pad along the finger axis at height hTip above the paper, and DIP sits further
// back at height hDip.
function buildSyntheticLog({
  cx=-8,cy=-14,cz=14,f=0.78,aspect=16/9,fps=30,
  target='asdf jkl; fj',hTip=0.31,hDip=0.76,padOffset=0.36,audio=true
}={}){
  const cam=Pose.syntheticCamera({cx,cy,cz,f,aspect});
  const tags=S.refs.map((r,id)=>{
    const p=Pose.project3D(cam,r.x,r.y,0);
    return {id,x:p.x,y:p.y*aspect,quality:120};
  });
  // Place a full 21-point 3D hand in paper coordinates and project through cam.
  const homePos={
    0:[{x:6.15,y:1.95},{x:5.25,y:0},{x:4.25,y:0},{x:3.25,y:0},{x:2.25,y:0}],
    1:[{x:7.35,y:1.95},{x:8.25,y:0},{x:9.25,y:0},{x:10.25,y:0},{x:11.25,y:0}]
  };
  const handDir=(n,i)=>{
    if(i===0)return n===0?[-0.45,0.89]:[0.45,0.89];
    return n===0?[-0.22,0.975]:[0.22,0.975];
  };
  function makeHand3D(n,overrides={}){
    const pts=Array(21);
    const wrist={x:n===0?3.4:10.1,y:4.8,h:1.4};
    const proj=(X,Y,H)=>{
      const q=Pose.project3D(cam,X,Y,H);
      return [q.x,q.y*aspect,(q.pz-cam.cz)*cam.f/cam.cz];
    };
    const p3=(X,Y,H)=>{
      const q=Pose.project3D(cam,X,Y,H);
      // Approximate MediaPipe relative z in normalized image-width units (0 at wrist depth)
      return {x:q.x,y:q.y*aspect,pz:q.pz};
    };
    const wq=p3(wrist.x,wrist.y,wrist.h);
    const toMP=q=>[+q.x.toFixed(5),+q.y.toFixed(5),+((q.pz-wq.pz)*cam.f/wq.pz).toFixed(5)];
    pts[0]=toMP(wq);
    for(let i=0;i<5;i++){
      const j=5*n+i;
      const ov=overrides[j]||{};
      const base=homePos[n][i];
      const kx=ov.x??base.x,ky=ov.y??base.y,lift=ov.lift??0;
      // Keep the knuckle (MCP) anchored on the palm; reach the fingertip toward (kx, ky).
      const [dx0,dy0]=handDir(n,i);
      const pad=i===0?padOffset*.75:padOffset;
      const ht=(i===0?hTip*1.12:hTip)+lift;
      const hd=(i===0?hDip*.85:hDip)+lift*.65;
      const mcpX=base.x-dx0*pad+dx0*3.85,mcpY=base.y-dy0*pad+dy0*3.85,hMcp=hDip+0.55;
      // Finger direction from target pad back toward anchored knuckle
      const vx=mcpX-kx,vy=mcpY-ky,vn=Math.hypot(vx,vy)||1;
      const dx=vx/vn,dy=vy/vn;
      const tipX=kx-dx*pad,tipY=ky-dy*pad;
      const dipX=tipX+dx*1.10,dipY=tipY+dy*1.10;
      const pipX=dipX+(mcpX-dipX)*.46,pipY=dipY+(mcpY-dipY)*.46,hPip=hd+0.35+lift*.25;
      const id=4*i+4;
      pts[id]=toMP(p3(tipX,tipY,ht));
      pts[id-1]=toMP(p3(dipX,dipY,hd));
      pts[id-2]=toMP(p3(pipX,pipY,hPip));
      pts[id-3]=toMP(p3(mcpX,mcpY,hMcp));
    }
    const energy=[0,1,2,3,4].map(i=>overrides[5*n+i]?.energy||0);
    return {points:pts,clipped:[false,false,false,false,false],score:0.97,energy};
  }
  const dt=1000/fps;
  const frames=[];
  let t=0;
  const push=(ov={},knock=false)=>{
    t+=dt;
    frames.push({
      t:+t.toFixed(2),
      tags,
      hands:[makeHand3D(0,ov),makeHand3D(1,ov)],
      knocks:knock?[+t.toFixed(2)]:[]
    });
  };
  // Lock paper + rest hands
  for(let k=0;k<18;k++)push();
  let thumbIdx=0;
  for(const ch of target){
    const id=ch===' '?'Space':ch;
    const key=K120.byId[id];
    const j=id==='Space'?(thumbIdx++%2===0?0:5):key.finger;
    const tx=id==='Space'?(j===0?6.15:7.35):key.x;
    const ty=id==='Space'?1.95:key.y;
    // Lift finger above target key
    for(let k=0;k<5;k++)push({[j]:{x:tx,y:ty,lift:0.85}});
    // Strike down onto target key
    push({[j]:{x:tx,y:ty,lift:0,energy:0.68}},audio);
    // Settle on key
    for(let k=0;k<6;k++)push({[j]:{x:tx,y:ty,lift:0}});
    // Rest back at home
    for(let k=0;k<4;k++)push();
  }
  return {
    v:120,kind:'trial-log',ts:new Date().toISOString(),
    mode:'paper',target,mic:audio?'on':'off',aspect,
    options:{paper:true,pads:true,padStrength:100,guard:8,sensitivity:0,lag:0,smart:true},
    frames
  };
}

if(require.main===module){
  const args=process.argv.slice(2);
  const cfg={};
  const files=[];
  let synthetic=false,cx=-8,cy=-14,cz=14;
  for(let i=0;i<args.length;i++){
    const a=args[i];
    if(a==='--synthetic')synthetic=true;
    else if(a==='--no-model')cfg.noModel=true;
    else if(a==='--strength')cfg.strength=Number(args[++i]);
    else if(a==='--guard')cfg.guard=Number(args[++i]);
    else if(a==='--cx')cx=Number(args[++i]);
    else if(a==='--cy')cy=Number(args[++i]);
    else if(a==='--cz')cz=Number(args[++i]);
    else files.push(a);
  }
  const logs=synthetic||!files.length
    ?[
        {name:'synthetic-ten',log:buildSyntheticLog({cx,cy,cz,target:'asdf jkl; fj'})},
        {name:'synthetic-fg',log:buildSyntheticLog({cx,cy,cz,target:'fgfggfgffggf'})}
      ]
    :files.map(p=>({name:p,log:JSON.parse(fs.readFileSync(p,'utf8'))}));

  for(const {name,log} of logs){
    if(log.v===300||log.v===200){
      const replay=require('./replay-v300.cjs'),options={};
      if(cfg.strength!=null)options.padStrength=cfg.strength;
      if(cfg.guard!=null)options.guard=cfg.guard;
      const q=replay.compare(cfg.noModel?{...log,padModel:null,profile:null}:log,{options});
      console.log(name,log.v===200?'Legacy capture, incomplete calibration and no individual ground truth.':'DeskTouch 3.0');
      replay.report(q);continue;
    }
    const res=replayAll(log,cfg);
    const p=res.v120.pose;
    console.log('\n=== '+name+' | target: "'+res.target+'" ===');
    if(p)console.log('Camera pose: elev='+p.elevationDeg.toFixed(1)+'deg az='+p.azimuthDeg.toFixed(1)+'deg f='+p.f.toFixed(3)+' ('+p.fSource+') cz='+p.cz.toFixed(1)+'p w='+p.weight.toFixed(2));
    console.table(['v100','v110','v120'].map(v=>({
      version:v==='v120'?'v300':v,actual:res[v].actual,wrong:res[v].wrong,missed:res[v].missed,extra:res[v].extra,blocked:res[v].blocked,
      rmse_p:res[v].overall.rmse,medDx:res[v].overall.medDx,medDy:res[v].overall.medDy,
      alongCam:res[v].overall.alongCam,alongFin:res[v].overall.alongFin
    })));
    if(Object.keys(res.v120.byFinger).length){
      console.log('V3.0 per-finger landing error (key pitches):');
      console.table(res.v120.byFinger);
    }
  }
}

module.exports={replayOne,replayAll,buildSyntheticLog,alignEvents};
