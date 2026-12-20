'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const T=require('../app/oblique.js');
const {Lab}=require('./oblique-fixture.cjs');
function ready(options){
  const s=new Lab(options);
  s.learn();assert.equal(s.q.status,'between',s.q.error);
  assert.equal(s.q.allow,false);s.verify();assert.ok(s.q.allow,s.q.error);
  return s;
}
const live=s=>({live:true,lens:s.q.model});
for(const index of [1,6])for(const sound of [false,true])for(const fps of [15,18,30,60]){
  test('lift, lateral movement and repeated strikes, finger '+index+' audio '+sound+' fps '+fps,()=>{
    const s=ready({fps,index,sound});
    const {stats}=s.q;
    assert.equal(stats.total,8);assert.equal(stats.before,0);assert.equal(stats.after,8);
    assert.equal(stats.full,20);assert.equal(stats.swap,20);
    assert.ok(stats.residual<.08);assert.equal(s.sim.events.length,0);
    s.strike(0);s.strike(0,1);s.strike(1);s.strike(1,0);
    assert.equal(s.sim.output(),'f g g f');
    assert.ok(s.sim.events.every(ev=>ev.method==='compensated'&&ev.index===index));
  });
}
for(const ray of [[-.78,.06],[.02,.94],[.13,-.82],[1.20,-.51]]){
  test('parallax axis follows the view '+ray,()=>{
    const s=ready({ray,fps:18});
    const p=s.q.model;
    assert.ok(Math.hypot(p.ray[0]-ray[0],p.ray[1]-ray[1])<.09);
    s.strike(1,0);s.strike(0,1);
    assert.equal(s.sim.output(),'f g');
  });
}
test('wrong original keys can train without accepted events or microphone triggers',()=>{
  const s=ready({bias:[.55,.08],sound:true});
  assert.equal(s.q.stats.rawSwap,0);assert.equal(s.q.stats.swap,20);
  assert.equal(s.sim.sounds.length,0);assert.equal(s.sim.output(),'');
  s.sim.engine.offsets={f:{x:-.55,y:.25,n:3},g:{x:-.51,y:0,n:4}};
  s.strike(0);s.strike(1);assert.equal(s.sim.output(),'f g');
});
test('same hand moving sideways over the paper is not itself a lift',()=>{
  const s=ready();
  for(let i=0;i<5;i++){
    s.hold(i%2,0,280,live(s));
    for(let k=0;k<10;k++)s.frame(i%2?1-k/10:k/10,0,live(s));
  }
  assert.equal(s.sim.output(),'');
});
test('a single tracking spike, holding in the air and returning after lost tracking do not type',()=>{
  const s=ready();
  s.hold(0,0,350,live(s));s.frame(0,1,live(s));s.hold(0,0,310,live(s));
  s.hold(0,1,450,live(s));s.hold(1,1,400,live(s));
  assert.equal(s.sim.output(),'');
  s.sim.engine.update([],s.sim.t+10,16/9,{paper:s.sim.board,lens:s.q.model});
  s.hold(1,0,410,live(s));assert.equal(s.sim.output(),'');
  s.strike(1);assert.equal(s.sim.output(),'g');
});
test('a knock in the air, or a landing without a knock in audio mode, does not enter text',()=>{
  const s=ready({sound:true});
  s.hold(0,0,290,live(s));s.hold(0,1,240,live(s));
  s.frame(0,1,{...live(s),knock:true,energy:.72});
  s.hold(0,1,420,live(s));s.hold(0,0,310,live(s));s.strike(0,1,false);
  assert.equal(s.sim.output(),'');s.strike(1,0);assert.equal(s.sim.output(),'f');
});
test('an unfinished cycle is discarded on missing hand, interrupted video or missing paper',()=>{
  const s=new Lab();const {q}=s;q.start();s.hold(0,0,380);
  s.one(0);assert.equal(q.count,1);
  for(const type of ['hand','paper','gap']){
    s.hold(0,0,400);const f=s.hold(0,1,210);
    if(type==='gap')s.sim.t+=400;
    else q.feed(type==='hand'?null:f.hands[0],type==='paper'?null:f.board,s.sim.t+2);
    s.hold(0,0,490);assert.equal(q.count,1);
  }
  s.one(0);assert.equal(q.count,2);q.undo();assert.equal(q.count,1);
  q.redo();assert.equal(q.count,0);assert.equal(q.sig,null);
});
test('holding still or starting a full key away cannot collect calibration examples',()=>{
  const s=new Lab();s.q.start();s.hold(1,0,600);s.one(1);
  assert.equal(s.q.count,0);s.hold(0,0,2700,{noise:.016});assert.equal(s.q.count,0);
});
test('validation is independent of fitted parameters, contradictory examples are rejected',()=>{
  const s=new Lab();s.learn();const {groups,model,index,sig}=s.q;
  const copy=JSON.parse(JSON.stringify(groups));
  for(const g of copy)for(const c of g.slice(16))c.peak.v=c.rest.v.slice();
  const q=T.fit(copy,index,sig);assert.ok(q.error);assert.ok(!q.model);
  assert.equal(q.stats.lifts,0);
  assert.deepEqual(model,T.fit(groups,index,sig).model);
  assert.ok(T.fit([groups[0],groups[0]],index,sig).error);
});
test('unobservable motion and negligible drift do not produce a usable model',()=>{
  for(const options of [{depth:0},{ray:[.02,0]}]){
    const s=new Lab(options);s.learn();
    assert.equal(s.q.status,'fail');assert.ok(!s.q.model);assert.equal(s.q.allow,false);
  }
});
test('missed prompts count against the result, retries do not train on test data',()=>{
  const s=new Lab();s.learn();const previous=JSON.stringify(s.q.model);s.verify(true);
  assert.equal(s.q.count,20);assert.equal(s.q.stats.swap,10);
  assert.equal(s.q.status,'report');assert.equal(s.q.allow,false);
  s.q.redo();assert.equal(s.q.count,0);
  s.q.pace=2600;s.verify();assert.ok(s.q.allow);
  assert.equal(JSON.stringify(s.q.model),previous);
});
test('sliding to every instructed key is distinguishable from valid strokes',()=>{
  const s=new Lab();s.learn();s.q.start();s.hold(1,0,940);
  for(let j=0;j<20;j++){
    for(let n=0;n<80&&s.q.count===j;n++)s.frame(j%2);
  }
  assert.equal(s.q.stats.swap,20);assert.equal(s.q.stats.full,0);
  assert.equal(s.q.allow,false);assert.equal(s.q.status,'report');
});
test('wrong camera geometry deactivates the learned model and halts training',()=>{
  const s=ready();const {model}=s.q,b=s.sim.board;
  assert.ok(T.matches(model.view,b));
  const changed={...b,corners:b.corners.map(p=>({...p,x:p.x+.095}))};
  for(const other of [null,changed,{...b,flipX:!b.flipX},{...b,pitch:b.pitch*1.4}]){
    assert.equal(T.matches(model.view,other),false);
  }
  const f=s.frame(1,0,{...live(s),aux:{paper:changed}});
  assert.equal(f.lensActive,false);
  s.q.redo();s.q.feed(f.hands[0],changed,s.sim.t);assert.match(s.q.hint,/角度/);
});
test('numeric model serialization excludes samples, unknown keys, invalid values and unsupported fingers',()=>{
  const s=ready();const m=s.q.model;
  assert.deepEqual(T.clean({...m,groups:s.q.groups,transcript:'x',stats:s.q.stats}),m);
  for(const item of [{rev:2},{index:0},{index:3},{view:[]},{bias:[1,0]},{ray:[NaN,0]},
    {base:[0]},{weights:[0,0,0,0,0]},{weights:[0,0,0,0,Infinity]}])assert.equal(T.clean({...m,...item}),null);
});
test('brief dropout freezes the current switch cue without joining partial lifts',()=>{
  const s=new Lab();s.learn();s.q.start();s.hold(1,0,530);
  assert.equal(s.q.cue,'g');const f=s.hold(1,0,440);
  const before=s.q.fraction;assert.equal(s.q.cue,'f');
  s.q.feed(null,f.board,s.sim.t+10);
  assert.equal(s.q.cue,'f');assert.equal(s.q.fraction,before);
  s.frame(1);assert.equal(s.q.cue,'f');assert.equal(s.q.count,0);
  assert.ok(Math.abs(s.q.fraction-before)<1e-6);
  s.q.feed(null,f.board,s.sim.t+350);assert.equal(s.q.cue,'g');assert.equal(s.q.count,0);
});
