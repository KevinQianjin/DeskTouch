'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const K=require('../app/key-engine.js');
const {SheetRig}=require('./adjacent-fixture.cjs');
const lift=(x,y=-.18)=>({1:{x,y,z:-.28}});
const impact=(x,y=0)=>({1:{x,y,z:.01,energy:.60}});
const stop=(x,y=0)=>({1:{x,y}});
const pending=s=>s.frames.flatMap(r=>r.pendingKeys);
const readings=(id,...shifts)=>shifts.map(x=>({x:K.byId[id].x+x,y:K.byId[id].y}));
const pair=[readings('f',.33,.35,.37),readings('g',.33,.35,.37)];
const trained=K.trainPair({},['f','g'],pair);
const rates=[15,18,24,30,60];
for(const audio of [true,false]){
 const mode=audio?'sound':'vision';
 test(mode+': single-frame F/G outliers in each direction and clean centres at five frame rates',()=>{
   for(const fps of rates)for(const [a,b,c,key] of [[.10,.56,.09,'f'],[.94,.46,.92,'g'],[0,0,0,'f'],[1,1,1,'g']]){
     const s=new SheetRig(K,audio,fps);
     assert.equal(s.stroke(lift(a),impact(b),stop(c)),key,'fps '+fps+' key '+key);
     assert.equal(s.events[0].index,1);
     assert.equal(pending(s).length,0);
   }
 });
 test(mode+': reach, pause and land on G without first emitting F',()=>{
   for(const fps of rates){
     const s=new SheetRig(K,audio,fps);
     s.rest(4,lift(.10));
     assert.equal(s.events.length,0);
     assert.equal(pending(s).length,0);
     s.step(impact(.48),true);s.rest(5,stop(.98));
     assert.equal(s.output(),'g','fps '+fps);
   }
 });
 test(mode+': vertical excursion across staggered rows and row boundary ambiguity',()=>{
   for(const [a,b,c,key] of [[-.16,-.57,0,'f'],[-1.15,-.44,-.98,'r'],[-.18,-.53,-.51,'']]){
     const s=new SheetRig(K,audio);
     assert.equal(s.stroke(lift(-.14,a),impact(-.14,b),stop(-.14,c)),key);
     if(!key)assert.deepEqual(pending(s)[0].candidates.slice(0,2).map(k=>k.id).sort(),['f','r']);
   }
 });
 test(mode+': ambiguous border yields candidates once and never auto-commits',()=>{
   for(const x of [.44,.50,.52,.56]){
     const s=new SheetRig(K,audio);
     assert.equal(s.stroke(lift(x),impact(x),stop(x)),'');
     s.rest(18,stop(x));
     assert.equal(s.output(),'');
     assert.deepEqual(s.rejected,['boundary']);
     assert.deepEqual(pending(s)[0].candidates.slice(0,2).map(k=>k.id).sort(),['f','g']);
     assert.equal(s.stroke(lift(1),impact(1),stop(1)),'g');
     assert.equal(pending(s).length,1);
   }
 });
 test(mode+': guard can be disabled, raised or bypassed for explicit training',()=>{
   const zero=new SheetRig(K,audio,30,{guard:0});
   assert.equal(zero.stroke(lift(.52),impact(.52),stop(.52)),'g');
   const wide=new SheetRig(K,audio,30,{guard:16});
   assert.equal(wide.stroke(lift(.37),impact(.37),stop(.37)),'');
   assert.deepEqual(wide.rejected,['boundary']);
   const training=new SheetRig(K,audio);
   assert.equal(training.stroke(lift(.52),impact(.52),stop(.52),{training:true}),'g');
 });
 test(mode+': lateral slide alone does not type or displace the striking finger',()=>{
   for(const energy of [0,.65]){
     const s=new SheetRig(K,audio);
     assert.equal(s.stroke({}, {1:{x:1,energy}},stop(1)),'');
     const r=new SheetRig(K,audio);
     assert.equal(r.stroke(lift(.04),{...impact(.04),2:{x:-.7,energy}},{...stop(.04),2:{x:-.7}}),'f');
   }
 });
 test(mode+': rapid alternating and repeated presses remain independent',()=>{
   const s=new SheetRig(K,audio,30);
   for(const key of 'fgfggfgffggf'){
     const x=key==='f'?.05:.95;
     s.rest(audio?1:3,lift(x));s.step(impact(x),true);s.rest(audio?2:3,stop(x));
   }
   assert.equal(s.output().replaceAll(' ',''),'fgfggfgffggf');
 });
 test(mode+': compensated F and G stay separate even when F lands beyond its nominal edge',()=>{
   assert.ok(trained.offsets);
   const s=new SheetRig(K,audio,30,{},trained.offsets);
   for(const x of [.56,1.35,.63,1.23])s.stroke(lift(x),impact(x),stop(x));
   assert.equal(s.output(),'f g f g');
 });
}
test('calibration is local, robust to an isolated outlier and preserves unrelated keys',()=>{
  const old={j:{x:-.24,y:.1,n:1}},data=[readings('f',.33,.37,-.26),pair[1]];
  const res=K.trainPair(old,['f','g'],data);
  assert.ok(res.offsets);
  assert.ok(Math.abs(res.offsets.f.x-.35)<1e-6);
  assert.equal(res.offsets.g.n,3);
  assert.deepEqual(res.offsets.j,old.j);
  assert.deepEqual(Object.keys(old),['j']);
  assert.ok(K.neighbours('f','r'));assert.ok(K.neighbours('g','f'));
  assert.ok(!K.neighbours('f','f'));assert.ok(!K.neighbours('f','j'));assert.ok(!K.neighbours('f','Shift'));
});
test('rejects incomplete, overlapping, reversed, very noisy and invalid measurements as a unit',()=>{
  const old={f:{x:-.19,y:.05,n:2}};
  for(const data of [[pair[0].slice(0,2),pair[1]],
    [readings('f',.42,.42,.42),readings('g',-.42,-.42,-.42)],
    [readings('f',.63,.63,.63),readings('g',-.63,-.63,-.63)],
    [readings('f',-.73,0,.68),pair[1]],[readings('f',NaN,.36,.32),pair[1]],
    [readings('f',1,1,1),pair[1]]]){
    const r=K.trainPair(old,['f','g'],data);
    assert.ok(r.error);assert.equal(r.offsets,undefined);
  }
  assert.ok(K.trainPair(old,['f','j'],pair).error);
  assert.deepEqual(old,{f:{x:-.19,y:.05,n:2}});
});
test('an ongoing sweep does not select an intermediate key or turn into a stale knock',()=>{
  const s=new SheetRig(K,true,15);s.rest(4,lift(.08));
  s.step(impact(.46),true);s.step(stop(.98));s.step(stop(1.4));s.rest(4,stop(1.8));
  assert.deepEqual(s.rejected,['unstable']);assert.equal(s.output(),'');
  assert.equal(s.stroke(lift(1),impact(1),stop(1)),'g');
});
test('guard defaults and bounds survive profile filtering',()=>{
  assert.equal(K.archive({},{}).settings.guard,8);
  for(const [v,k] of [[-1,0],[0,0],[6,6],[100,16]])assert.equal(K.archive({guard:v},{}).settings.guard,k);
  assert.equal(K.archive({guard:9},trained.offsets).offsets.g.n,3);
});
