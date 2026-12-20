'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Lab}=require('./oblique-fixture.cjs');
const T=require('../app/oblique.js');

// Synthetic only. Reproduce the displayed aggregate scores with a large
// image shift and variable apparent depth. No recorded hand data is used.
function learn({weak=-1,index=1,fps=30,reps=12,sound=false,weakDepth=0}={}){
  const s=new Lab({ray:[1.89,0],depth:-.34,index,fps,sound});
  s.q=new T.Course(index,1800,reps);
  for(let x=0;x<2;x++){
    s.q.start();s.hold(x,0,465);
    for(let i=0;i<reps;i++){
      s.depth=-.34*(i<reps-4?1:weak===x?weakDepth:i<reps-2?.87:.51);
      s.one(x);
    }
  }
  s.depth=-.34;
  return s;
}
for(const reps of [12,20]){
  test('airborne 4/8 after 1.89 to 0.59 pitches does not block a real switch trial, reps '+reps,()=>{
    const s=learn({reps}),q=s.q;
    assert.equal(q.stats.after,4);
    assert.equal(q.stats.before,0);
    assert.equal(q.stats.drift.toFixed(2),'1.89');
    assert.equal(q.stats.residual.toFixed(2),'0.59');
    assert.equal(q.stats.rest,8);assert.equal(q.stats.total,8);
    assert.equal(q.status,'between');assert.equal(q.allow,false);
    s.verify();assert.equal(q.stats.full,20);assert.ok(q.allow);
    s.strike(0);s.strike(0,1);s.strike(1);s.strike(1,0);
    assert.equal(s.sim.output(),'f g g f');
  });
}
for(const index of [1,6])for(const sound of [true,false]){
  test('short course restores usable contacts on either hand '+index+' audio '+sound,()=>{
    const s=learn({index,sound,fps:18});
    assert.deepEqual(s.q.groups.map(g=>g.length),[12,12]);
    assert.equal(s.q.status,'between',s.q.error);
    s.verify();assert.ok(s.q.allow);
    s.strike(1,0);s.strike(0,1);
    assert.equal(s.sim.output(),'f g');
  });
}
for(const weak of [0,1]){
  test('four new checks only on weak key '+weak+' preserve progress and independent trial',()=>{
    const s=learn({weak}),q=s.q,other=q.groups[1-weak];
    assert.equal(q.status,'fail');assert.equal(q.weak,weak);assert.equal(q.allow,false);
    assert.equal(q.stats.perKey[weak].lifts,0);
    q.addSamples(weak);assert.equal(q.goal,4);assert.equal(q.count,0);
    s.hold(weak,0,510);s.one(weak);s.one(weak);assert.equal(q.count,2);
    q.interrupt('pause');s.hold(weak,0,495);assert.equal(q.count,2);
    s.one(weak);s.one(weak);
    assert.equal(q.status,'between',q.error);assert.equal(q.stage,1);assert.equal(q.groups[1-weak],other);
    assert.equal(q.groups[weak].length,16);assert.equal(q.stats.total,8);assert.equal(q.allow,false);
    q.undo();assert.equal(q.stage,weak);assert.equal(q.count,3);assert.equal(q.goal,4);
    s.hold(weak,0,420);s.one(weak);assert.equal(q.status,'between');assert.equal(q.stats.total,8);
    s.verify();assert.ok(q.allow);assert.equal(q.stats.full,20);
    q.addSamples(weak);assert.ok(q.allow);assert.equal(q.status,'report');
  });
}
test('supplement does not discard failed samples or accidentally train on the new holdout',()=>{
  const s=learn({weak:1}),q=s.q;const original=q.groups[1].slice();
  q.addSamples(1);s.hold(1,0,440);
  for(let k=0;k<4;k++)s.one(1);
  assert.equal(q.stats.total,8);assert.deepEqual(q.groups[1].slice(0,12),original);
  const copy=structuredClone(q.groups);for(const c of copy[1].slice(-4))c.peak.x+=1.12;
  const result=T.fit(copy,1,q.sig,12);
  assert.deepEqual(result.model,q.model);assert.notEqual(result.stats.residual,q.stats.residual);
});
test('insufficient separation can be repaired by redoing only G',()=>{
  const s=new Lab(),q=s.q=new T.Course(1,1800,12);
  for(const x of [0,.32]){
    q.start();s.hold(x,0,420);for(let k=0;k<12;k++)s.one(x);
  }
  assert.equal(q.status,'fail');assert.equal(q.stats,null);assert.match(q.error,/分不开/);
  const other=q.groups[0];q.addSamples(1);assert.equal(q.goal,12);assert.equal(q.count,0);
  s.hold(1,0,440);for(let k=0;k<12;k++)s.one(1);
  assert.equal(q.groups[0],other);assert.equal(q.groups[1].length,12);
  assert.equal(q.status,'between',q.error);s.verify();assert.ok(q.allow);
});
test('clear lift but wrong final position cannot pass a stationary check via midpoint averaging',()=>{
  const q=learn().q,copy=structuredClone(q.groups);
  for(const c of copy[0].slice(-4))c.end.x+=.9;
  const r=T.fit(copy,1,q.sig,12);
  assert.ok(!r.model);assert.equal(r.weak,0);assert.equal(r.stats.perKey[0].rest,0);
  assert.equal(r.stats.perKey[0].lifts,4);
});
test('constant small depth residual while on the surface cannot shift a fingertip by half a pitch',()=>{
  const q=learn().q;
  const model={...q.model,weights:[1,0,0,0,0],ray:[2.27,.1]};
  const v=model.base.slice();v[0]+=.285;
  const p=T.project(model,{x:5.25+model.bias[0],y:model.bias[1],v,t:100});
  assert.equal(T.idAt(p),'f');assert.ok(Math.abs(p.x-5.25)<.0001);
});
test('a bad real switch trial cannot save a good stationary score or carry over to a new fit',()=>{
  const s=learn();s.verify(true);const q=s.q;
  assert.equal(q.allow,false);assert.equal(q.stats.swap,10);
  q.addSamples(0);assert.equal(q.swaps.length,0);assert.equal(q.model,null);
  s.hold(0,0,440);for(let i=0;i<4;i++)s.one(0);
  assert.equal(q.status,'between');assert.equal(q.stats.swap,undefined);assert.equal(q.allow,false);
  s.verify();assert.ok(q.allow);
});
test('a weak key is visible even when aggregate swap score is at least 14',()=>{
  const s=learn(),q=s.q;q.start();s.hold(1,0,940);
  for(let j=0;j<20;j++){
    for(let n=0;n<120&&q.count===j;n++){
      const p=q.fraction,dst=j%2;
      s.frame(p<.15?1-dst:dst,p>.09&&p<.4&&(dst||j>=12)?.95:0);
    }
  }
  assert.equal(q.stats.swap,20);assert.equal(q.stats.full,14);
  assert.deepEqual(q.stats.fullByKey,[4,10]);assert.equal(q.allow,false);assert.equal(q.weak,0);
});
