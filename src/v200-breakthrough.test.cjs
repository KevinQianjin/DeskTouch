'use strict';
// DeskTouch 2.0 · Comprehensive verification of all 4 breakthroughs:
// P0 Probabilistic Keyboard Decoder + P3 Online Spatial Adaptation + P1 1D-TCN + 1€ Filter + P2 3D Mesh Bridge.
const {test}=require('node:test'),assert=require('node:assert/strict');
const OneEuro=require('../app/one-euro.js');
const Decoder=require('../app/decoder.js');
const TCN=require('../app/tcn-tap.js');
const Mesh=require('../app/mesh-contact.js');
const Pose=require('../app/camera-pose.js');
const S=require('../app/paper.js');
const K=require('../app/key-engine.js');
const {SheetRig}=require('./adjacent-fixture.cjs');

test('1€ Filter suppresses resting jitter while tracking fast key transitions with low lag',()=>{
  const f=new OneEuro.PointFilter2D(2.5,0.55,1.0,0.85);
  let jitterIn=0,jitterOut=0;
  for(let i=0;i<24;i++){
    const raw={x:5.25+(i%2?0.04:-0.04),y:0+(i%2?-0.03:0.03)};
    const out=f.filter(raw,i*33);
    if(i>=4){
      jitterIn+=Math.hypot(raw.x-5.25,raw.y);
      jitterOut+=Math.hypot(out.x-5.25,out.y);
    }
  }
  assert.ok(jitterOut<jitterIn*0.55,'1€ filter should cut resting jitter by >45%: '+jitterOut.toFixed(3)+' vs '+jitterIn.toFixed(3));
  // Large key jump resets immediately with zero lag
  const jumped=f.filter({x:8.25,y:0},24*33);
  assert.equal(jumped.x,8.25);
});

test('P0 Probabilistic Decoder corrects noisy neighbor-key taps (English + Pinyin) using anisotropic Gaussian + Beam Search',()=>{
  const pose={weight:1,cx:9.73,cy:-17.87,cz:13.16};
  const tapAt=(id,dx=0,dy=0)=>({
    rawId:id,
    pt:{x:Decoder.LETTER_POS[id].x+dx,y:Decoder.LETTER_POS[id].y+dy},
    pose
  });
  // Aiming for "for" but F shifted +0.55 right onto G -> raw "gor" -> decodes "for"
  const r1=Decoder.decodeWord([tapAt('g',-0.42,0),tapAt('o'),tapAt('r')]);
  assert.equal(r1.best,'for');assert.equal(r1.changed,true);
  // Aiming for "the" but H shifted -0.45 left onto G -> raw "tge" -> decodes "the"
  const r2=Decoder.decodeWord([tapAt('t'),tapAt('g',0.45,0),tapAt('e')]);
  assert.equal(r2.best,'the');assert.equal(r2.changed,true);
  // Aiming for "hello" with E shifted onto W/R border -> raw "hwllo" -> decodes "hello"
  const r3=Decoder.decodeWord([tapAt('h'),tapAt('w',0.46,0),tapAt('l'),tapAt('l'),tapAt('o')]);
  assert.equal(r3.best,'hello');assert.equal(r3.changed,true);
  // Mandarin Pinyin syllable "zhong" with H shifted onto G -> raw "zgong" -> decodes "zhong"
  const r4=Decoder.decodeWord([tapAt('z'),tapAt('g',0.45,0),tapAt('o'),tapAt('n'),tapAt('g')]);
  assert.equal(r4.best,'zhong');assert.equal(r4.changed,true);
  // Distant nonsense should not hallucinate an unrelated word
  const r5=Decoder.decodeWord([tapAt('q'),tapAt('z'),tapAt('x'),tapAt('p')]);
  assert.equal(r5.best,'qzxp');assert.equal(r5.changed,false);
});

test('P3 Silent Online Spatial Adaptation gradually learns per-key bias from confirmed words',()=>{
  const adapt=new Decoder.AdaptiveSpatial();
  const fPos=Decoder.LETTER_POS.f;
  const oPos=Decoder.LETTER_POS.o;
  const rPos=Decoder.LETTER_POS.r;
  for(let k=0;k<25;k++){
    adapt.learnWord('for',[
      {pt:{x:fPos.x+0.26,y:fPos.y-0.12}},
      {pt:{x:oPos.x,y:oPos.y}},
      {pt:{x:rPos.x,y:rPos.y}}
    ]);
  }
  assert.ok(adapt.map.f.x>0.14&&adapt.map.f.x<0.28,'learned f.x='+adapt.map.f.x);
  assert.ok(adapt.map.f.y<-0.06&&adapt.map.f.y>-0.14,'learned f.y='+adapt.map.f.y);
  const exported=adapt.export();
  const reloaded=new Decoder.AdaptiveSpatial(exported);
  assert.deepEqual(reloaded.export(),exported);
});

test('P1 1D-TCN distinguishes light oblique taps from resting jitter, sideways slides, and air lifts',()=>{
  // Construct 6-frame [vx, vy, vz, speed, decel, energy, shadow] windows
  const lightObliqueTap=[
    [0,0,0,0,0,0.02,0.12],
    [0,0,0,0,0,0.03,0.15],
    [0,0.01,0,0.01,0,0.05,0.20],
    [0.01,0.05,0.01,0.051,0,0.12,0.35],
    [0.01,0.14,0.03,0.14,0,0.34,0.68],
    [0.00,0.01,0.00,0.01,0.13,0.10,0.72]
  ];
  const restingJitter=[
    [0.01,-0.01,0,0.014,0,0.02,0.10],
    [-0.01,0.01,0,0.014,0,0.01,0.10],
    [0.01,0,0,0.01,0.004,0.02,0.09],
    [-0.01,0.01,0,0.014,0,0.01,0.10],
    [0.01,-0.01,0,0.014,0,0.02,0.11],
    [-0.01,0.01,0,0.014,0,0.01,0.10]
  ];
  const sidewaysSlide=[
    [0.24,0.01,0,0.24,0,0.10,0.08],
    [0.26,-0.01,0,0.26,0,0.12,0.07],
    [0.25,0.01,0,0.25,0.01,0.11,0.09],
    [0.27,0.00,0,0.27,0,0.10,0.08],
    [0.25,-0.01,0,0.25,0.02,0.12,0.07],
    [0.24,0.01,0,0.24,0.01,0.10,0.08]
  ];
  const upwardLift=[
    [0,-0.05,-0.04,0.05,0,0.08,0.20],
    [0,-0.12,-0.10,0.12,0,0.15,0.14],
    [0,-0.15,-0.12,0.15,0,0.18,0.08],
    [0,-0.14,-0.11,0.14,0.01,0.16,0.04],
    [0,-0.10,-0.08,0.10,0.04,0.10,0.02],
    [0,-0.04,-0.03,0.04,0.06,0.05,0.01]
  ];
  const pTap=TCN.infer(lightObliqueTap);
  const pRest=TCN.infer(restingJitter);
  const pSlide=TCN.infer(sidewaysSlide);
  const pLift=TCN.infer(upwardLift);
  assert.ok(pTap>0.75,'expected light oblique tap pTap > 0.75, got '+pTap.toFixed(3));
  assert.ok(pRest<0.15,'expected resting jitter < 0.15, got '+pRest.toFixed(3));
  assert.ok(pSlide<0.20,'expected sideways slide < 0.20, got '+pSlide.toFixed(3));
  assert.ok(pLift<0.20,'expected upward lift < 0.20, got '+pLift.toFixed(3));
});

test('P2 worldLandmarks metric height cue and optional GPU 3D mesh pad override integrate cleanly',()=>{
  const cam=Pose.syntheticCamera({cx:9.73,cy:-17.87,cz:13.16,f:0.587,aspect:16/9});
  const tags=S.refs.map(r=>{const q=Pose.project3D(cam,r.x,r.y,0);return {x:q.x,y:q.y*cam.aspect};});
  const board=S.fit(tags,16/9);
  const pose=Pose.estimate(board,16/9);
  // Build a metric worldLandmarks distal phalanx pointing back (+Y) and up (-Z) by 10 mm above TIP
  const [r1,r2,r3]=pose.R;
  const toCam=(X,Y,Z)=>[X*r1[0]+Y*r2[0]+Z*r3[0],X*r1[1]+Y*r2[1]+Z*r3[1],X*r1[2]+Y*r2[2]+Z*r3[2]];
  const world=Array.from({length:21},()=>({x:0,y:0,z:0}));
  const [dx,dy,dz]=toCam(0,0.020,-0.010); // 20 mm along paper +Y, 10 mm above paper
  const [mx,my,mz]=toCam(0,0.060,-0.028); // MCP 28 mm above paper
  world[7]={x:dx,y:dy,z:dz};
  world[5]={x:mx,y:my,z:mz};
  const cue=Mesh.worldCue({world},1,pose);
  assert.ok(cue,'expected valid worldCue');
  assert.ok(Math.abs(cue.dipRiseMm-10)<0.5,'expected ~10 mm dipRiseMm, got '+cue.dipRiseMm);
  assert.ok(Math.abs(cue.mcpRiseMm-28)<0.8,'expected ~28 mm mcpRiseMm, got '+cue.mcpRiseMm);

  // Verify live GPU mesh pad override feeds directly into Engine.update contacts
  const rig=new SheetRig(K,false,30);
  const frame=rig.step({},false,{
    pad:{},
    meshPad:(n,i)=>n===0&&i===1?{x:5.25,y:0.02,heightMm:1.2,confidence:0.96}:null
  });
  assert.equal(frame.contacts[1].mesh,true);
  assert.equal(frame.contacts[1].x,5.25);
  assert.equal(frame.contacts[1].heightMm,1.2);
});
