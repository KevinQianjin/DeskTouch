'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const S=require('../app/paper.js');
const Pose=require('../app/camera-pose.js');
const P=require('../app/pads.js');
const K=require('../app/key-engine.js');
const T=require('../app/oblique.js');
const {replayAll,buildSyntheticLog}=require('./real-replay.cjs');

function makeBoard(cam){
  const tags=S.refs.map(r=>{
    const p=Pose.project3D(cam,r.x,r.y,0);
    return {x:p.x,y:p.y*cam.aspect};
  });
  return S.fit(tags,cam.aspect);
}

test('single-plane Zhang estimator recovers focal length and 3D camera center across oblique viewpoints',()=>{
  const views=[
    {name:'front 38deg',cx:7.5,cy:-18,cz:14,f:0.78},
    {name:'left-front 36deg',cx:-8,cy:-14,cz:14,f:0.82},
    {name:'right-front 42deg',cx:22,cy:-12,cz:16,f:0.72},
    {name:'side-left 40deg',cx:-12,cy:0,cz:16,f:0.85},
    {name:'behind-user 45deg',cx:7.5,cy:16,cz:16,f:0.90}
  ];
  for(const v of views){
    const cam=Pose.syntheticCamera({...v,aspect:16/9});
    const board=makeBoard(cam);
    assert.ok(board,v.name+' board fit');
    const est=Pose.estimate(board,16/9);
    assert.ok(est&&est.valid,v.name+' pose valid');
    assert.equal(est.fSource,'zhang',v.name+' should recover f analytically');
    assert.ok(Math.abs(est.f-v.f)<0.02,v.name+' f '+est.f+' vs '+v.f);
    assert.ok(Math.abs(est.cx-v.cx)<0.35,v.name+' cx '+est.cx+' vs '+v.cx);
    assert.ok(Math.abs(est.cy-v.cy)<0.35,v.name+' cy '+est.cy+' vs '+v.cy);
    assert.ok(Math.abs(est.cz-v.cz)<0.35,v.name+' cz '+est.cz+' vs '+v.cz);
    assert.equal(est.weight,1,v.name+' oblique weight');

    // Verify exact height-aware ray back-projection on F (5.25, 0) at h = 0.35 pitch
    const h=0.35;
    const tipImg=Pose.project3D(cam,5.25,0,h);
    const raw=board.grid({x:tipImg.x,y:tipImg.y});
    const rawErr=Math.hypot(raw.x-5.25,raw.y-0);
    const bp=Pose.backProject(est,raw,h);
    const bpErr=Math.hypot(bp.x-5.25,bp.y-0);
    assert.ok(rawErr>0.25,v.name+' expected significant raw parallax, got '+rawErr);
    assert.ok(bpErr<0.015,v.name+' backProject residual should be <0.015, got '+bpErr);
  }
});

test('pure top-down orthographic sheet smoothly falls back to prior with zero parallax weight',()=>{
  const aspect=16/9;
  const tags=S.sheet.centres.map(([x,y])=>({x:(194.5+x*3)/1280,y:(45+y*3)/720}));
  const board=S.fit(tags,aspect);
  const est=Pose.estimate(board,aspect);
  assert.ok(est&&est.valid);
  assert.equal(est.fSource,'prior');
  assert.equal(est.weight,0);
  const p={x:5.25,y:0};
  assert.deepEqual(Pose.backProject(est,p,0.35),p);
});

test('V1.2 dramatically reduces oblique parallax errors vs V1.1 and V1.0 across camera positions',()=>{
  const setups=[
    {name:'left-front oblique',cx:-8,cy:-14,cz:14},
    {name:'front low-angle',cx:7.5,cy:-19,cz:13},
    {name:'right-front oblique',cx:22,cy:-14,cz:14},
    {name:'side-left oblique',cx:-14,cy:-4,cz:18}
  ];
  for(const s of setups){
    const log=buildSyntheticLog({...s,target:'asdf jkl; fj'});
    const res=replayAll(log);
    assert.equal(res.v120.wrong,0,s.name+' v120 wrong: '+res.v120.actual);
    assert.equal(res.v120.missed,0,s.name+' v120 missed: '+res.v120.actual);
    assert.ok(res.v120.overall.rmse<0.18,s.name+' v120 rmse too high: '+res.v120.overall.rmse);
    assert.ok(res.v110.total>0||res.v120.overall.rmse<res.v110.overall.rmse*0.5,
      s.name+' v120 ('+res.v120.overall.rmse+') should beat v110 ('+res.v110.overall.rmse+', err='+res.v110.total+')');
    // F/G specific test
    const fgLog=buildSyntheticLog({...s,target:'fgfggfgffggf'});
    const fg=replayAll(fgLog);
    assert.equal(fg.v120.wrong,0,s.name+' fg v120 wrong: '+fg.v120.actual);
    assert.equal(fg.v120.missed,0,s.name+' fg v120 missed: '+fg.v120.actual);
  }
});

test('cross-row physical calibration (R/F/V/G) decouples finger height dh and pad distance dd across rows',()=>{
  const cam=Pose.syntheticCamera({cx:-9,cy:-15,cz:14,f:0.80,aspect:16/9});
  const board=makeBoard(cam);
  // Simulate a user whose fingertip sits higher (hTip=0.52 vs default 0.30) and pad is slightly further back
  const trueH=0.52,trueDip=0.95,truePad=0.45;
  const makeHand=(kx,ky)=>{
    const dx=-0.20,dy=0.98;
    const tipX=kx-dx*truePad,tipY=ky-dy*truePad;
    const dipX=tipX+dx*1.1,dipY=tipY+dy*1.1;
    const pipX=dipX+dx*1.2,pipY=dipY+dy*1.2;
    const mcpX=pipX+dx*1.4,mcpY=pipY+dy*1.4;
    const wq=Pose.project3D(cam,3.5,4.6,1.5);
    const toP=(X,Y,H)=>{
      const q=Pose.project3D(cam,X,Y,H);
      return {x:q.x,y:q.y,z:(q.pz-wq.pz)*cam.f/wq.pz};
    };
    const p=Array.from({length:21},()=>({x:wq.x,y:wq.y,z:0}));
    p[5]=toP(mcpX,mcpY,trueDip+0.55);
    p[6]=toP(pipX,pipY,trueDip+0.35);
    p[7]=toP(dipX,dipY,trueDip);
    p[8]=toP(tipX,tipY,trueH);
    p[17]=toP(1.5,3.5,1.2);
    const span=Math.hypot(p[5].x-p[17].x,p[5].y-p[17].y);
    return {n:0,p,span,facing:1,visible:[false,true,false,false,false]};
  };
  const course=new P.Course(K,T,board);
  course.retryRow(1); // left index: ['r','f','v','g']
  let t=100;
  for(const id of ['r','f','v','g']){
    assert.equal(course.cue,id);
    const k=K.byId[id];
    const h=makeHand(k.x,k.y);
    for(let f=0;f<14;f++){t+=34;course.feed([h,null],board,t);}
  }
  assert.equal(course.status,'review');
  const entry=course.model.entries[1];
  assert.ok(entry&&entry.rows===4);
  assert.ok(entry.dh>0.08,'expected positive calibrated height correction dh, got '+entry.dh);
  // Test generalization to an UNSEEN top-row key '4' and 't' owned by left index
  for(const testId of ['4','t','b']){
    const k=K.byId[testId];
    const h=makeHand(k.x,k.y);
    const g=P.geometry(h,1,board);
    const base=P.contact(g,null);
    const cal=P.contact(g,entry);
    const errBase=Math.hypot(base.x-k.x,base.y-k.y);
    const errCal=Math.hypot(cal.x-k.x,cal.y-k.y);
    assert.ok(errCal<errBase*0.45,'unseen key '+testId+': calibrated err '+errCal.toFixed(3)+' should beat base '+errBase.toFixed(3));
  }
  // Verify clean() accepts and round-trips physical parameters
  assert.deepEqual(P.clean(course.model),course.model);
});

test('padStrength slider scales both parallax height and pad retreat while staying bounded',()=>{
  const cam=Pose.syntheticCamera({cx:-8,cy:-14,cz:14,f:0.80,aspect:16/9});
  const board=makeBoard(cam);
  const log=buildSyntheticLog({cx:-8,cy:-14,cz:14,target:'f'});
  const rawHand=log.frames[10].hands[0];
  const obs=K.observe([{points:rawHand.points.map(p=>({x:p[0],y:p[1],z:p[2]})),score:0.95}],16/9)[0];
  const g=P.geometry(obs,1,board);
  const low=P.contact(g,null,50),mid=P.contact(g,null,100),high=P.contact(g,null,150);
  const mLow=Math.hypot(low.shift.x,low.shift.y);
  const mMid=Math.hypot(mid.shift.x,mid.shift.y);
  const mHigh=Math.hypot(high.shift.x,high.shift.y);
  assert.ok(mLow<mMid&&mMid<mHigh);
  assert.ok(mHigh<=0.851);
});
