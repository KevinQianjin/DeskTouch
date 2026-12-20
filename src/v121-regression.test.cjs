'use strict';
// DeskTouch 1.2.1 · Regression tests for the 8 real-recording issues.
const {test}=require('node:test'),assert=require('node:assert/strict');
const S=require('../app/paper.js');
const Pose=require('../app/camera-pose.js');
const P=require('../app/pads.js');
const K=require('../app/key-engine.js');
const T=require('../app/oblique.js');
const {SheetRig}=require('./adjacent-fixture.cjs');
const {input,aspect}=require('./fixture.cjs');

// Exact 36.2deg wide-angle front-slightly-right camera pose observed in real testing.
function makeRealObliqueBoard(){
  const cam=Pose.syntheticCamera({cx:9.73,cy:-17.87,cz:13.16,f:0.587,aspect:16/9});
  const tags=S.refs.map(r=>{
    const p=Pose.project3D(cam,r.x,r.y,0);
    return {x:p.x,y:p.y*cam.aspect};
  });
  return {cam,board:S.fit(tags,16/9)};
}

test('Issue 1 & 2: light oblique taps in visual and audio modes are accepted while resting hands stay silent',()=>{
  for(const audio of [false,true]){
    const rig=new SheetRig(K,audio,30);
    rig.rest(25);
    assert.equal(rig.events.length,0,'resting hands must not trigger');
    // Light tap: modest 2D displacement + modest depth/energy (previously dropped below 0.31)
    rig.rest(3,{1:{y:-.11,z:-.04}});
    rig.step({1:{y:0,z:.01,energy:.25}},audio);
    rig.rest(4,{1:{y:0,z:.01}});
    assert.equal(rig.events.length,1,'light tap should be recognized (audio='+audio+')');
    assert.equal(rig.events[0].id,'f');
  }
});

test('Issue 3: same-hand sympathetic adjacent finger coupling lets the primary striking finger win',()=>{
  const rig=new SheetRig(K,true,30);
  // Left ring finger (j=3 -> 's') strikes strongly while adjacent left middle finger (j=2 -> 'd')
  // moves sympathetically with ~88% displacement and lower optical energy.
  rig.rest(3,{3:{y:-.20,z:-.12},2:{y:-.17,z:-.10}});
  rig.step({3:{y:0,z:.03,energy:.68},2:{y:0,z:.02,energy:.48}},true);
  rig.rest(5,{});
  assert.equal(rig.events.length,1,'coupled adjacent finger should not reject the primary strike');
  assert.equal(rig.events[0].id,'s');
  assert.ok(!rig.rejected.includes('similar'));
});

test('Issue 4: single-key home-row calibration on oblique camera keeps dh/dd at 0 (no cross-row extrapolation)',()=>{
  const {cam,board}=makeRealObliqueBoard();
  const makeHand=(kx,ky)=>{
    const wq=Pose.project3D(cam,3.5,4.6,1.4);
    const toP=(X,Y,H)=>{const q=Pose.project3D(cam,X,Y,H);return {x:q.x,y:q.y,z:(q.pz-wq.pz)*cam.f/wq.pz};};
    const p=Array.from({length:21},()=>({x:wq.x,y:wq.y,z:0}));
    p[5]=toP(kx-.6,ky+3.5,1.2);p[6]=toP(kx-.4,ky+2.1,1.0);p[7]=toP(kx-.2,ky+1.0,0.7);p[8]=toP(kx+.05,ky-.2,0.32);
    p[17]=toP(1.5,3.5,1.2);
    const span=Math.hypot(p[5].x-p[17].x,p[5].y-p[17].y);
    return {n:0,p,span,facing:1,visible:[false,true,false,false,false]};
  };
  const q=new P.Course(K,T,board);q.start();
  const h=makeHand(K.byId.f.x,K.byId.f.y);
  for(let k=0;k<22;k++)q.feed([h,null],board,100+k*34);
  const e=q.entries[1];
  assert.ok(e,'left index should be calibrated');
  assert.equal(e.dh,undefined,'single-key home calibration should not extrapolate dh');
  assert.equal(e.dd,undefined,'single-key home calibration should not extrapolate dd');
});

test('Issue 5: Space bar and top number row do not falsely report outside under 36deg front parallax',()=>{
  const {board}=makeRealObliqueBoard();
  const pose=Pose.estimate(board,16/9);
  assert.ok(pose.elevationDeg>30&&pose.elevationDeg<45);
  // Thumb tapping upper half of Space bar (y = 1.65), shifted upward by parallax (~ -0.36) -> y ≈ 1.29
  const spaceHit=K.rank(board,0,{x:6.75,y:1.29});
  assert.equal(spaceHit[0]?.id,'Space','thumb near upper Space edge should still rank as Space');
  // Top number row key '5' (y = -2.0), shifted upward by parallax (~ -0.35) -> y = -2.35 or -2.65
  const topHit=K.rank(board,1,{x:K.byId['5'].x,y:-2.62});
  assert.equal(topHit[0]?.id,'5','number row slightly above -2.5 should still resolve to 5');
});

test('Issue 6: fast multi-finger rollover preserves other fingers approach history and allows 150ms double-taps',()=>{
  const rig=new SheetRig(K,false,30);
  // Start both F (j=1) and J (j=6) lifting; F lands at frame 4 while J is mid-approach and lands 3 frames (~100ms) later!
  rig.rest(3,{1:{y:-.22,z:-.12}});
  rig.step({1:{y:0,z:.03,energy:.65},6:{y:-.22,z:-.12}}); // F lands, J begins lifting
  rig.step({1:{y:0,z:.03},6:{y:-.22,z:-.12}});             // F brakes -> F fires here!
  rig.step({6:{y:0,z:.03,energy:.65}});                    // J lands 100ms after F
  rig.rest(4,{6:{y:0,z:.03}});                             // J brakes -> J must fire too!
  assert.equal(rig.output(),'f j','fast two-hand rollover must emit both f and j');

  // Same-finger 150ms double-tap in visual mode
  const rig2=new SheetRig(K,false,30);
  rig2.rest(3,{1:{y:-.22,z:-.12}});
  rig2.step({1:{y:0,z:.03,energy:.65}});
  rig2.step({1:{y:0,z:.03}}); // fires first f
  rig2.step({1:{y:-.22,z:-.12}});
  rig2.step({1:{y:-.22,z:-.12}});
  rig2.step({1:{y:0,z:.03,energy:.65}});
  rig2.rest(4,{1:{y:0,z:.03}}); // fires second f ~166ms later
  assert.equal(rig2.output(),'f f','fast same-finger double tap should emit f f');
});

test('Issue 8: low-confidence phantom hands on an empty desk are rejected by observe()',()=>{
  const raw=input();
  raw[0].score=0.31; // typical empty-desk recover() hallucination
  raw[1].score=0.92;
  const slots=K.observe(raw,aspect);
  assert.equal(slots[0],null,'low-confidence phantom hand must be rejected');
  assert.ok(slots[1],'high-confidence real hand must be accepted');
});
