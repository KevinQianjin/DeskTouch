'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const T=require('../app/temporal'),B=require('./benchmark-v300.cjs'),R=require('./replay-v300.cjs');
const S=require('../app/strike'),W=require('../app/words');
const point=(t,x=.1,y=.1,z=.01,depth=null,localEnergy=.03)=>({t,x,y,z,point:{x,y},depth,localEnergy,arc:.01});
const rawHist=()=>Array.from({length:10},(_,j)=>[
 point(0),point(31),point(63),point(96),point(128),point(160,.11,j===1?.18:.10,j===1?.12:0,null,j===1?.5:0)
]);
test('personal timing vector cannot see later frames or the requested key',()=>{
 const h=rawHist(),x=T.trace(h,1,5);
 assert.ok(T.valid(x));assert.equal(x.length,T.D);
 h[1].push({...point(194,.24,.22),goal:'z'});
 h[2].push({...point(194),localEnergy:1});
 assert.deepEqual(T.trace(h,1,5),x);
 assert.notDeepEqual(T.trace(h,2,5),x);
 h[1][5].t+=190;assert.equal(T.trace(h,1,5),null);
});
test('bounded timing store, no network on sparse evidence, invalid values discarded',()=>{
 const p=T.clean(),h=rawHist(),tap=T.trace(h,1,5),rest=T.trace(h,2,5);
 for(let i=0;i<T.MIN-1;i++)T.add(p,tap,rest,.28,-.16);
 assert.equal(T.fit(p),null);T.add(p,tap,rest,4,0);assert.equal(T.fit(p),null);
 T.add(p,tap,rest,.28,-.16);
 const f=T.fit(p);assert.strictEqual(f,T.fit(p));
 const v=f.predict(tap);assert.ok(v.tap>.80);assert.ok(f.predict(rest).tap<.21);
 assert.ok(Math.abs(v.x-.28)<.1&&Math.abs(v.y+.16)<.1);
 assert.equal(f.predict([NaN]),null);
 for(let i=0;i<300;i++)T.add(p,tap,rest,.18,-.06);
 assert.equal(p.positive.length,T.MAX);assert.equal(p.negative.length,T.MAX);
 assert.equal(T.clean({positive:[[tap,100,100],[[],0,0]],negative:[[NaN]]}).positive.length,0);
 const copy=T.fit(T.clean(JSON.parse(JSON.stringify(p))));assert.deepEqual(copy.predict(tap),T.fit(p).predict(tap));
});
test('background time series model never changes the main engine or the controller reference',()=>{
 const p=B.train({bias:.54,audio:true}),log=B.scenario({bias:.54,audio:false,seed:178,target:'hope to hear from you'});
 const base=R.compare(log,{profile:p}),alt=R.compare(log,{profile:p,temporal:true});
 assert.ok(alt.experimental.temporal.n>0);
 assert.equal(alt.actual,base.actual);assert.equal(alt.oldText,base.oldText);
 assert.equal(alt.final,base.final);assert.deepEqual(alt.decisions,base.decisions);
 assert.deepEqual(alt.experimental.temporal,R.compare(log,{profile:p,temporal:true}).experimental.temporal);
});
test('sparse depth may support a visually decelerating tap, never create one from a dropout',()=>{
 const a=[point(0,.1,.1,0,.63),point(33),point(66,.11,.17,0,.09,.22),point(100,.11,.18,0)];
 assert.ok(S.depthImpact(a));
 for(const patch of [{depth:null},{localEnergy:.04},{plane:1,planar:true},{depth:.58}]){
   const c=structuredClone(a);Object.assign(c[2],patch);assert.equal(S.depthImpact(c),null);
 }
 const c=structuredClone(a);c[0].t=-120;assert.equal(S.depthImpact(c),null);
 const d=structuredClone(a);d[2].y=.10;d[2].x=.1;assert.equal(S.depthImpact(d),null);
});
test('a faint optical stop cannot start a word edit on an adjacent or concurrent finger',()=>{
 const a=point(0,.1,.1,.01),b=point(33,.1,.15,.10,null,.14),c=point(66,.1,.125,.06);
 assert.ok(S.faint(a,b,c)>0);assert.equal(S.faint(a,{...b,planar:true},c),0);
 assert.equal(S.faint(a,{...b,localEnergy:0},c),0);
 const events=[...'helo '].map((k,i)=>({id:k===' '?'Space':k,t:i*230}));
 const weak={id:'l',method:'weak',t:570,candidates:[{id:'l'}]};
 assert.equal(W.compose(events,[weak]).text,'hello ');
 assert.equal(W.compose(events,[{...weak,id:'k'}]).text,'helo ');
 assert.equal(W.compose(events,[{...weak,t:470}]).text,'helo ');
 assert.equal(W.compose(events,[{...weak,t:950}]).text,'helo ');
});
test('coherent resting, lifting and translating both hands does not emit words',()=>{
 const log=B.scenario({rest:true,target:'',audio:true,seed:45909});
 const q=R.compare(log);
 assert.equal(q.actual,'');assert.equal(q.final,'');assert.equal(q.report.idleRate,0);
});
