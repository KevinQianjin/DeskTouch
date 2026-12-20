'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const K=require('../app/key-engine.js'),T=require('../app/oblique.js'),P=require('../app/paper.js');
const {Lab}=require('./oblique-fixture.cjs');
const {replay}=require('./paired-replay.cjs');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b);
function ready(params){
  const lab=new Lab(params);
  lab.learn();lab.verify();assert.ok(lab.q.allow,lab.q.error);
  return lab;
}
test('same raw frames go through the shipping reference and candidate engines',()=>{
  const a=replay();
  assert.equal(a.length,60);
  assert.equal(a.filter(r=>r.v092!==r.expected).length,32);
  assert.ok(a.every(r=>r.v100===r.expected));
  assert.ok(a.every(r=>r.added_ms>=0&&r.added_ms<=240));
  assert.ok(a.filter(r=>!r.near_frames).every(r=>r.added_ms===0));
});
function motion(){
  let t=0;
  const g=new T.Gate();
  const tick=(level,x=5.25)=>g.push({level,t:t+=34,x,y:0,inside:true,ray:[1.6,.05]});
  tick(0);tick(0);tick(.75);tick(.9);tick(.55);
  return {g,tick};
}
test('collapsed height with a contradictory projected jump waits, then types the settled location once',()=>{
  const {tick}=motion();
  tick(.075,5.92);assert.equal(tick(.075,5.92).waiting,true);
  assert.equal(tick(0).tap,null);const e=tick(0);
  near(e.tap.x,5.25);assert.ok(e.tap.delay>0);assert.equal(tick(0).tap,null);
});
test('a genuine late transition stays on the new key even when it disagrees with the approach',()=>{
  const {tick}=motion();
  tick(0,6.25);assert.ok(tick(0,6.25).waiting);
  tick(0,6.25);assert.equal(T.idAt(tick(0,6.25).tap),'g');
});
test('no stable stop produces an unresolved pair, not a typed character',()=>{
  const s=ready({ray:[1.89,0],depth:-.34});
  const opt={live:true,lens:s.q.model};s.sim.engine.options.guard=0;
  s.hold(0,0,400,opt);s.hold(0,1,220,opt);s.hold(0,.56,70,opt);
  s.depth=-.34*.6;s.hold(0,.36,330,opt);s.hold(0,0,320,opt);
  assert.equal(s.sim.events.length,0);
  const pending=s.sim.frames.flatMap(f=>f.pendingKeys);
  assert.equal(pending.length,1);
  assert.deepEqual(pending[0].candidates.map(k=>k.id).sort(),['f','g']);
});
test('tracking loss, interruption, reversal and stale frames cancel an unconfirmed strike',()=>{
  for(const reset of [g=>g.reset(),g=>g.push(null),g=>g.push({level:.9,t:225,x:6,y:0,inside:true}),
     g=>g.push({t:530,x:6,y:0,level:0,inside:true})]){
    const {g,tick}=motion();tick(.21,5.92);assert.ok(tick(.21,5.92).waiting);
    reset(g);for(let j=0;j<8;j++)assert.ok(!tick(0)?.tap);
  }
});
for(const fps of [18,30,60])test('knock at the true landing is retained during a tentative strike '+fps,()=>{
  const s=ready({fps,sound:true,ray:[1.89,0],depth:-.34});
  const opt={live:true,lens:s.q.model};s.hold(0,0,380,opt);s.hold(0,1,220,opt);s.hold(0,.56,70,opt);
  s.depth=-.34*.6;for(let i=0;i<4;i++)s.frame(0,.36,opt);
  s.depth=-.34;s.frame(0,0,{...opt,knock:true,energy:.66});s.hold(0,0,380,opt);
  assert.equal(s.sim.output(),'f');assert.equal(s.sim.events[0].source,'sound');
});
test('front view maps actual camera pixels to 60 upright key centres with flips, perspective and letterboxes',async()=>{
  const {frontView}=await import('./ui/front.mjs');
  for(const [w,h] of [[669,292],[318,172],[960,630]])for(const sx of [true,false])for(const sy of [true,false]){
    const aspect=16/9,scale=Math.min(w,aspect*h);
    const tags=[[.19,.19],[.86,.25],[.75,.81],[.24,.78]].map(([x,y])=>({x:sx?1-x:x,y:sy?1-y:y}));
    const board=P.fit(tags,aspect);assert.ok(board);
    const v=frontView(P,board,w,h,aspect),a=v.matrix;
    for(const k of K.keys){
      const pt=board.image(k.x,k.y);
      const x=scale*(sx?1-pt.x:pt.x)+(w-scale)/2;
      const y=scale*(sy?1/aspect-pt.y:pt.y)+(h-scale/aspect)/2;
      const denom=a[3]*x+a[7]*y+a[15];
      assert.ok(denom>0);
      near((a[0]*x+a[4]*y+a[12])/denom,w/2+(k.x-7.5)*v.unit);
      near((a[1]*x+a[5]*y+a[13])/denom,h/2+k.y*v.unit);
    }
  }
  assert.equal(frontView(P,null,800,420,1.7),null);
  assert.equal(K.archive({mode:3,paper:true},{}).settings.mode,3);
  assert.equal(K.archive({mode:3,paper:false},{}).settings.mode,0);
});
async function natural(index=1){
  const {Rhythm}=await import('./ui/rhythm.mjs');
  const s=ready({index}),base=s.q.model;
  const q=s.q=new Rhythm(T,K,base,K.senseDefaults,{});
  const type=(txt,offset=.23)=>{
    let x=Number(txt[0]==='g')+offset;
    s.hold(x,0,350);
    for(const k of txt){
      const to=Number(k==='g')+offset;
      s.hold(x,.55,74);s.hold(x,.97,140);s.hold(to,.58,80);s.hold(to,0,165);
      x=to;
    }
  };
  q.start();return {s,q,type,base};
}
for(const j of [1,6])test('natural training for index '+j+' uses separate data and improves an off-centre hit',async()=>{
  const {q,s,type,base}=await natural(j);
  type('fgffggfg');
  assert.equal(q.status,'between',q.error);assert.equal(q.allow,false);
  const initial=JSON.stringify(q.model);q.start();
  type('gfggffgf',.34);
  assert.ok(q.allow,q.error);assert.equal(q.stats.after.ok,8);
  assert.equal(JSON.stringify(q.model),initial);
  assert.equal(base.centres,undefined);assert.equal(s.sim.events.length,0);
  const before=ready({index:j});before.strike(.56);
  // First low frame carries residual drift: the weighted impact is
  // .56 + .42*.08*.92 = .591 pitches, beyond the .58 guard.
  assert.equal(before.sim.output(),'g');
  near(before.sim.events[0].point.x-5.25,.56+.42*.08*.92);
  s.strike(.56);
  assert.equal(s.sim.output(),'f');
  q.undo();assert.equal(q.allow,false);assert.equal(q.count,7);q.skip();
  assert.equal(q.stats.after.blocked,1);
});
test('overlapping locations and reversed validation labels cannot replace a good model',async()=>{
  const {q,type}=await natural();type('ffffffff',0);
  assert.ok(!q.allow&&q.error&&!q.model);
  q.redo();type('fgffggfg');q.start();type('fgffggfg');
  assert.equal(q.status,'report');assert.ok(!q.allow&&q.error);
  q.redo();type('gfggffgf');assert.ok(q.allow);
});
test('out-of-view or missing hand cannot complete a training stroke',async()=>{
  const {q,s,type}=await natural();type('fg');
  const n=q.count;
  s.hold(1,.88,105);q.feed(null,null,s.sim.t+5);s.hold(0,0,600);assert.equal(q.count,n);
  q.undo();assert.equal(q.count,n-1);
});
test('model restrictions preserve adjacent keys, reject unsafe centres and drop training data',()=>{
  const s=ready(),base=s.q.model;
  const m=T.clean({...base,centres:[5.49,6.43],samples:['foo']});
  assert.equal(m.samples,undefined);assert.deepEqual(m.centres,[5.49,6.43]);
  for(const c of [[5.60,5.92],[4.5,5.9],[6.25,5.25],[5.2,Infinity],['x'],[],null])assert.equal(T.clean({...base,centres:c}),null);
  for(const p of [{x:4.75,y:0},{x:6.75,y:0},{x:5.7,y:.5},{x:6,y:-1}])assert.deepEqual(T.personal(m,p),p);
  near(T.personal(m,{x:5.49,y:0}).x,5.25);near(T.personal(m,{x:6.43,y:0}).x,6.25);
});
