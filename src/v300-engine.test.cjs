'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const K=require('../app/key-engine'),V=require('../app/key-engine-v210'),P=require('../app/precision'),{SheetRig}=require('./adjacent-fixture.cjs');
const at=(x=0,y=.01,z=.02,energy=.42)=>({x,y,z,energy}),up=(x=0,y=-.16,z=-.14)=>({x,y,z}),down=(x=0)=>at(x,.01,.02,0);
const sheet=()=>new SheetRig(K,false).board;
const profile=(k1='f',k2='g',dx=.57,dx2=.37)=>{
 const p=P.empty(sheet(),'cpu',0);
 for(const [key,x] of [[k1,dx],[k2,dx2]])for(const jitter of [-.04,.03,.01,0,-.02]){
   assert.ok(P.learn(p,K.byId[key],{index:1,point:{x:K.byId[key].x+x+jitter,y:.02},
     features:[.5,.5,.5,.4,.55,.12,.45,.01],rival:[.2,.1,.14,.1,.1,0,.13,.04]}));
 }
 return P.clean(p);
};
for(const mic of [true,false]){
 test('V3 pending never locks F or swallows J in the next frame · mic '+mic,()=>{
   const s=new SheetRig(K,mic);
   s.rest(4,{1:up(.5),6:up()});s.step({1:at(.5),6:up()},mic);
   s.step({1:down(.5),6:at()},mic);s.rest(6,{1:down(.5),6:down()});
   assert.equal(s.output(),'j');assert.deepEqual(s.rejected,['boundary']);
   assert.equal(s.engine.previous[1],-Infinity);
   assert.equal(s.engine.latch[1],null);assert.equal(s.engine.used[1],undefined);
   const pending=s.frames.flatMap(f=>f.pendingKeys);
   assert.equal(pending.length,1);assert.equal(pending[0].index,1);
   assert.ok(pending[0].candidates.length>=2);
   assert.ok(s.frames.flatMap(f=>f.diagnostics).some(d=>d.reason==='pending'&&d.uid===pending[0].uid));
 });
 test('V3 independent repeat at 100ms, no repeats on a 1s hold · mic '+mic,()=>{
   const s=new SheetRig(K,mic);s.rest(4,{1:up()});s.step({1:at()},mic);
   s.step({1:up()});s.step({1:up()});s.step({1:at()},mic);s.rest(30,{1:down()});
   assert.equal(s.output(),'f f');assert.notEqual(s.events[0].uid,s.events[1].uid);
 });
 test('V3 individual landing statistics cross a biased F/G boundary without overriding the centre · mic '+mic,()=>{
   const p=profile();
   for(const [x,k] of [[.55,'f'],[.59,'f'],[.67,'f'],[.92,'g'],[1.25,'g']]){
     const s=new SheetRig(K,mic);
     assert.equal(s.stroke({1:up(x)},{1:at(x)},{1:down(x)},{profile:p}),k);
     const r=s.events[0];
     assert.equal(r.id,r.candidates[0].id);assert.ok(r.features?.length===8);
     assert.ok(Math.abs(r.candidates.reduce((sum,c)=>sum+c.prob,0)-1)<.00001);
   }
 });
 test('V3 cancels temporary boundary keys on a pause or loss of tracking · mic '+mic,()=>{
   const s=new SheetRig(K,mic);s.rest(4,{1:up(.5)});s.step({1:at(.5)},mic);
   s.rest(mic?2:1,{1:down(.5)});
   assert.equal(s.frames.at(-1).queued,1);
   s.step({},false,{paused:true});s.rest(4);
   assert.equal(s.events.length,0);assert.equal(s.frames.flatMap(f=>f.pendingKeys).length,0);
 });
}
test('V3 silent visual fallback on paper with microphone enabled, no double count from a soft echo',()=>{
 for(const lag of [false,true,18,48,97]){
   const s=new SheetRig(K,true);s.rest(4,{1:up()});
   s.step({1:at()},lag);s.rest(8,{1:down()});
   assert.equal(s.output(),'f',String(lag));
   if(lag===false)assert.equal(s.events[0].source,'visual-fallback');
 }
});
test('V3 can resolve a boundary with two stationary post-impact observations in original order',()=>{
 const s=new SheetRig(K,false);s.rest(4,{1:up(.5),6:up()});s.step({1:at(.5),6:up()});
 s.step({1:down(.37),6:at()});s.rest(4,{1:down(.33),6:down()});
 assert.equal(s.output(),'f j');assert.equal(s.events[0].method,'refined');
 assert.ok(s.events[0].t<s.events[1].t);assert.ok(s.events[0].decided<=s.events[1].decided);
});
test('V3 motion without a knock, with a knock and with an echo yields one decision',()=>{
 for(const lag of [0,55,84]){
  const s=new SheetRig(K,true);s.rest(4,{1:up()});s.step({1:at()});
  s.step({1:down()},lag||true);s.step({1:down()},60);s.rest(8,{1:down()});
  assert.equal(s.output(),'f');
 }
});
test('V3 explicit profiles isolate cameras, paper views, tracking models and different pad strengths',()=>{
 const p=profile(),b=sheet();assert.equal(P.count(p),10);
 assert.ok(P.matches(p,b,'cpu',0));assert.ok(!P.matches(p,b,'gpu',0));
 assert.ok(!P.matches(p,b,'cpu',100));assert.ok(!P.matches(p,{...b,flipX:true},'cpu',0));
 assert.ok(!P.matches(p,{...b,pitch:b.pitch*1.4},'cpu',0));
 assert.ok(P.prepare(p).probability(p.pos[0])>P.prepare(p).probability(p.neg[0]));
 assert.equal(P.clean({...p,view:['bad']}),null);assert.equal(P.clean({...p,source:'other'}),null);
 assert.equal(P.learn(p,K.byId.x,{index:1,point:{x:500,y:0}}),false);
 assert.equal(P.learn(p,K.byId.x,{index:1,point:{x:3,y:1},method:'compensated'}),false);
});
test('V3 bounded audio-video synchronisation ignores echoes and isolated large delays',()=>{
 const s=new P.Synchronizer();
 for(let i=0;i<12;i++){const t=i*200;s.pair(t,t-43+(i%2));s.pair(t+20,t+65);}
 assert.ok(s.offset>=40&&s.offset<45);s.pair(4000,3000);assert.ok(s.offset>=40&&s.offset<45);
 s.reset();assert.equal(s.offset,0);
});
test('V3 profiles do not tilt a raw centre or train a different finger from the prompt',()=>{
 const p=profile(),b=sheet(),pt={x:K.byId.g.x-.12,y:0};
 const result=P.rank(K.rank(b,1,pt),K.byId,1,pt,P.prepare(p));
 assert.equal(result[0].id,'g');
 const other=P.rank(K.rank(b,6,pt),K.byId,6,pt,P.prepare(p));
 assert.equal(other[0].learned,false);
});
