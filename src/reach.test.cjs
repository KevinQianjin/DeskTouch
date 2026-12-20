'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const K=require('../app/key-engine.js');
const older=require('../app/key-engine-v85.js');
const {SheetRig}=require('./adjacent-fixture.cjs');
const {Rig,input,aspect}=require('./fixture.cjs');
const rates=[15,18,24,30,60];
const raised={x:0,y:-.16,z:-.19};
const down={x:.05,y:.01,z:.04};
function reach(api,mic,fps,lag){
  const s=new SheetRig(api,mic,fps);
  s.rest(5,{1:raised});
  for(let frame=-2;frame<=6;frame++){
    const finger=frame<0?raised:frame===0?{...down,energy:.36}:down;
    const other=frame<lag?{}:{y:-.98,z:-.05,energy:frame===lag?.58:0};
    s.step({1:finger,2:other},frame===0);
  }
  return s;
}
for(const mic of [true,false]){
 const tag=mic?'sound':'visual';
 test(tag+': a second finger reaching another row does not win on raw travel',()=>{
   for(const fps of rates)for(const lag of [-1,0,1]){
     const s=reach(K,mic,fps,lag);
     assert.equal(s.output(),'f',fps+'fps, lag '+lag);
     assert.equal(s.events[0].index,1);
   }
 });
 test(tag+': adjacent finger sliding diagonally across a row in one to seven frames',()=>{
   for(const fps of [15,30,60])for(let frames=1;frames<=7;frames++)for(const dz of [-.05,.015,.14]){
     const s=new SheetRig(K,mic,fps);
     s.rest(5,{1:raised});
     for(let i=1;i<=frames;i++){
       const r=i/frames;
       s.step({1:i===frames?{y:.01,z:.02,energy:.32}:raised,
         2:{x:-.23*r,y:-.99*r,z:dz*r,energy:.40}},i===frames);
     }
     s.rest(6,{1:{y:.01,z:.02},2:{x:-.23,y:-.99,z:dz}});
     assert.equal(s.output(),'f',fps+'fps, frames '+frames+', dz '+dz);
   }
 });
 test(tag+': moving back to home from R or G does not insert F',()=>{
   for(const fps of rates)for(const [x,y] of [[1,0],[-.25,-1]])for(const z of [0,.06]){
     const s=new SheetRig(K,mic,fps);
     s.rest(Math.ceil(.14*fps),{1:{x,y:y-.20,z:-.20,energy:.10}});
     s.step({1:{x,y,z:.02,energy:.55}},true);
     s.rest(Math.ceil(.22*fps),{1:{x,y,z:.02}});
     s.step({1:{x:.07,y:-.01,z:.02+z,energy:.54}});
     s.rest(6,{1:{x:.07,y:-.01,z:.02+z}});
     assert.equal(s.output(),x===1?'g':'r');
   }
 });
 test(tag+': a genuine press after returning to home is preserved',()=>{
   for(const fps of rates){
     const s=new SheetRig(K,mic,fps);
     for(const [x,y] of [[-.25,-1],[0,0],[1,0],[0,0]]){
       s.rest(Math.ceil(.15*fps),{1:{x,y:y-.20,z:-.20}});
       s.step({1:{x,y,z:.02,energy:.55}},true);
       s.rest(Math.ceil(.13*fps),{1:{x,y,z:.02}});
     }
     assert.equal(s.output(),'r f g f');
   }
 });
 test(tag+': stationary highlights, an upward reach and a held pose stay silent',()=>{
    for(const fps of rates){
      const s=new SheetRig(K,mic,fps);
      s.step({1:{energy:1}},true);s.rest(5);
      const raised={1:{x:.18,y:-.9,z:-.23,energy:.9}};
      s.step(raised,true);s.rest(12,{1:{x:.18,y:-.9,z:-.23}});
      assert.equal(s.output(),'');
    }
 });
 test(tag+': shallow, isolated taps with low estimated depth remain possible',()=>{
   for(const fps of [18,30,60])for(const z of [0,.03,.06,.10,.17]){
     const s=new SheetRig(K,mic,fps);
     s.rest(4,{1:{x:.02,y:-.12,z:-z}});s.step({1:{energy:.55}},true);
     s.rest(6);assert.equal(s.output(),'f');
   }
 });
}
test('early and late sound around a distinct, stable strike on G',()=>{
  for(const fps of rates)for(const lag of [-50,-33,0,33,50]){
    const s=new SheetRig(K,true,fps);
    s.rest(5,{1:{x:.04,y:-.21,z:-.23}});
    s.step({1:{x:.96,y:0,z:.03,energy:.55}},lag||true);
    s.rest(8,{1:{x:.96,y:0,z:.03}});
    assert.equal(s.output(),'g',fps+'fps, lag '+lag);
  }
});
test('the independent reference reproduces the prior wrong-finger outcome',()=>{
  for(const mic of [true,false]){
    assert.equal(reach(older,mic,30,0).output(),'e');
    assert.equal(reach(K,mic,30,0).output(),'f');
  }
});
test('comparison copies only current registration and starts with empty histories',()=>{
  const s=new SheetRig(K,true);
  s.step({1:raised},true);
  const baseline=K.comparisonEngine(s.engine,older);
  assert.equal(baseline.pending.length,0);assert.equal(baseline.history[1].length,0);
  assert.equal(baseline.layout.board,s.board);
  assert.notEqual(baseline.layout.palms,s.engine.layout.palms);
  assert.notEqual(baseline.sides[0].trail,s.engine.sides[0].trail);
  baseline.layout.palms[0]=null;assert.ok(s.engine.layout.palms[0]);
  baseline.reset();assert.equal(s.engine.layout.board,s.board);
});
test('free-desk trial reuses registration and only the new movement after trial start',()=>{
  for(const audio of [true,false]){
    const s=new Rig(audio);s.e.flush();
    const baseline=K.comparisonEngine(s.e,older),events=[],knocks=[];
    const send=(m,hit=false)=>{
      const raw=input(m);
      s.t+=s.dt;if(hit)knocks.push(s.t);
      const a=s.e.update(raw,s.t,aspect,{audio,knocks});
      const b=baseline.update(raw,s.t,aspect,{audio,knocks});
      assert.ok(a.board&&b.board);
      events.push(...b.events);s.events.push(...a.events);
    };
    for(let i=0;i<10;i++)send({});
    for(let i=0;i<4;i++)send({1:raised});
    send({1:{...down,energy:.45}},true);
    for(let i=0;i<6;i++)send({1:down});
    assert.deepEqual(events.map(e=>e.id),['f']);
    assert.deepEqual(s.events.map(e=>e.id),['f']);
  }
});
function delayedThumb(dt,mic=true,opts={}){
  const s=new SheetRig(K,mic,30);
  const pose={0:{y:-.23,z:-.32}};
  s.rest(4,pose);
  if(opts.lost){
    s.t+=10;s.engine.update([],s.t,aspect,{paper:s.board,audio:mic});
    s.t-=10;
  }
  s.t+=dt-s.dt;
  const end={x:opts.drift||0,y:0,z:.03};
  s.step({0:{...end,energy:opts.energy??.65}},opts.knock===false?false:-(opts.lead||44));
  s.rest(5,{0:opts.rebound?pose[0]:end});
  return s;
}
test('a delayed frame spanning a short thumb press requires a coincident knock and a stable landing',()=>{
  for(const dt of [161,167,187,201])for(const lead of [44,64]){
    assert.equal(delayedThumb(dt,true,{lead}).output(),'Space');
  }
});
test('a frame gap never bridges a disappeared hand, large shift, missing sound or weak evidence',()=>{
  for(const opts of [{lost:true},{drift:.9},{rebound:true},{knock:false},{lead:100},{energy:.14}]){
    assert.equal(delayedThumb(167,true,opts).output(),'');
  }
  assert.equal(delayedThumb(167,false).output(),'');
  for(const dt of [220,250,400])assert.equal(delayedThumb(dt).output(),'');
});
