'use strict';
// DeskTouch 2.1 · Anti-bounce, hysteresis latch, whole-hand sweep suppression,
// GPU/MediaPipe height dispatch, and High-Frequency Spectral Flux KnockMeter tests.
const {test}=require('node:test'),assert=require('node:assert/strict');
const S=require('../app/paper.js');
const Pose=require('../app/camera-pose.js');
const P=require('../app/pads.js');
const K=require('../app/key-engine.js');
const {KnockMeter}=require('../app/knock-worklet.js');
const {SheetRig}=require('./adjacent-fixture.cjs');

test('V2.1 hysteresis latch blocks jitter double-fires without lift but allows genuine lifted double-taps',()=>{
  const rig=new SheetRig(K,false,30);
  rig.rest(20);
  // First genuine strike on 'f' (j=1)
  rig.rest(3,{1:{y:-.20,z:-.12}});
  rig.step({1:{y:0,z:.03,energy:.55}},false);
  rig.rest(3,{1:{y:0,z:.03}});
  assert.equal(rig.events.length,1,'first strike should fire');
  assert.equal(rig.events[0].id,'f');
  // Now simulate resting micro-jitter on the same key WITHOUT lifting (small y/z oscillation)
  for(let k=0;k<6;k++){
    rig.step({1:{y:k%2?.02:-.02,z:k%2?.02:.01,energy:.35}},false);
  }
  assert.equal(rig.events.length,1,'resting jitter without lift must not double-fire');
  // Now genuinely lift the finger (z drops by >0.05 and y rises by >0.06) and strike 'f' again
  rig.rest(4,{1:{y:-.20,z:-.12}});
  rig.step({1:{y:0,z:.03,energy:.55}},false);
  rig.rest(4,{1:{y:0,z:.03}});
  assert.equal(rig.events.length,2,'lifted second strike should fire cleanly');
  assert.equal(rig.events[1].id,'f');
});

test('V2.1 whole-hand coherent sweep suppresses phantom visual key fires',()=>{
  const rig=new SheetRig(K,false,30);
  rig.rest(20);
  // All 4 left-hand fingers sweep together downward/rightward as if placing or repositioning the hand
  rig.step({1:{x:.22,y:.20,z:.04,energy:.45},2:{x:.22,y:.20,z:.04,energy:.42},3:{x:.22,y:.20,z:.04,energy:.40},4:{x:.22,y:.20,z:.04,energy:.38}},false);
  rig.step({1:{x:.44,y:.40,z:.05,energy:.45},2:{x:.44,y:.40,z:.05,energy:.42},3:{x:.44,y:.40,z:.05,energy:.40},4:{x:.44,y:.40,z:.05,energy:.38}},false);
  rig.rest(3,{1:{x:.44,y:.40,z:.05},2:{x:.44,y:.40,z:.05},3:{x:.44,y:.40,z:.05},4:{x:.44,y:.40,z:.05}});
  assert.equal(rig.events.length,0,'whole-hand coherent sweep must not emit phantom keys');
});

test('V2.1 KnockMeter Spectral Flux detects crisp soft taps and rejects steady low-frequency hum',()=>{
  const sr=48000,block=128;
  const humEvents=[],tapEvents=[];
  let phase='hum';
  const meter=new KnockMeter(sr,ev=>{if(ev.hit)(phase==='hum'?humEvents:tapEvents).push(ev);});
  // Warm up with 480ms of quiet ambient noise + 120Hz steady low-frequency hum
  for(let b=0;b<180;b++){
    const buf=new Float32Array(block);
    for(let i=0;i<block;i++){
      const t=(b*block+i)/sr;
      buf[i]=0.004*Math.sin(2*Math.PI*120*t)+0.0005*Math.sin(2*Math.PI*60*t);
    }
    meter.feed(buf,b*block/sr);
  }
  assert.equal(humEvents.length,0,'steady low-frequency hum must not trigger KnockMeter');

  // Inject a crisp 3.1kHz finger-on-paper transient tap (4ms decay)
  phase='tap';
  for(let b=180;b<210;b++){
    const buf=new Float32Array(block);
    for(let i=0;i<block;i++){
      const idx=(b-180)*block+i;
      const t=(b*block+i)/sr;
      let s=0.004*Math.sin(2*Math.PI*120*t);
      if(idx>=0&&idx<240){
        const env=Math.exp(-idx/55);
        s+=0.035*env*Math.sin(2*Math.PI*3100*idx/sr);
      }
      buf[i]=s;
    }
    meter.feed(buf,b*block/sr);
  }
  assert.equal(tapEvents.length,1,'crisp high-frequency paper tap should trigger exactly once');
});

test('V2.1 pads.js dispatches calibrated fingertip height separately for MediaPipe (0.30) and RTX GPU (0.12)',()=>{
  const cam=Pose.syntheticCamera({cx:9.73,cy:-17.87,cz:13.16,f:0.587,aspect:16/9});
  const tags=S.refs.map(r=>{const p=Pose.project3D(cam,r.x,r.y,0);return {x:p.x,y:p.y*cam.aspect};});
  const board=S.fit(tags,16/9);
  const wq=Pose.project3D(cam,3.5,4.6,1.4);
  const toP=(X,Y,H)=>{const q=Pose.project3D(cam,X,Y,H);return {x:q.x,y:q.y,z:(q.pz-wq.pz)*cam.f/wq.pz};};
  const p=Array.from({length:21},()=>({x:wq.x,y:wq.y,z:0}));
  p[5]=toP(3.2,3.5,1.2);p[6]=toP(3.3,2.1,1.0);p[7]=toP(3.4,1.0,0.7);p[8]=toP(3.5,0.0,0.25);p[17]=toP(1.5,3.5,1.2);
  const span=Math.hypot(p[5].x-p[17].x,p[5].y-p[17].y);
  const mpHand={n:0,p,span,facing:1,visible:[false,true,false,false,false],gpu:false};
  const gpuHand={...mpHand,gpu:true};
  const gMp=P.geometry(mpHand,1,board,16/9);
  const gGpu=P.geometry(gpuHand,1,board,16/9);
  assert.ok(Math.hypot(gMp.par.x,gMp.par.y)>Math.hypot(gGpu.par.x,gGpu.par.y)*2.0,
    'MediaPipe default parallax height (0.30) should exceed RTX GPU height (0.12)');
});
