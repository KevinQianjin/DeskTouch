'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../app/contact-time'),S=require('../app/strike'),F=require('../app/flow'),Ink=require('../app/ink');
const Field=require('../app/pad-field'),P=require('../app/precision'),K=require('../app/key-engine');
const W=require('../app/words'),Paper=require('../app/paper'),Pose=require('../app/camera-pose');
const V=require('./benchmark-v410.cjs'),R=require('./replay-v300.cjs');
const point={x:4,y:1};
test('V5 clock adapts to 10 Hz but cannot wait across a missing stream',()=>{
 const c=new C.Clock();
 for(const t of [0,90,190,285,392,490])c.tick(t);
 const w=c.window(392,490);
 assert.ok(w.wait>120&&w.wait<=222&&w.life>=220&&w.life<=395);
 const q=new S.Queue(),sent=[];
 q.push({t:392,uid:1,window:w},true,490);
 q.release(590,()=> 'confirmed',x=>sent.push(x));
 assert.equal(sent[0].record.review.result,'confirmed');
 assert.equal(sent[0].record.review.seen,1);
 q.push({t:610,uid:2,window:w},true,650);
 q.release(890,()=>assert.fail('stale refinement'),x=>sent.push(x));
 assert.equal(sent[1].record.review.result,'queueTimeout');
 assert.equal(sent[1].ambiguous,true);
});
test('V5 pending cannot use a changed board, another descent or a later stroke',()=>{
 const clock=new C.Clock(),anchor={},record={window:clock.window(0,60),anchor,point,t:0,signalTime:0,bottom:{z:1}};
 const last={t:110,point,z:1},prev={t:60,point,z:1};
 const check=(x={},board=anchor,recent=-Infinity)=>C.review(record,{...last,...x},prev,clock,board,recent);
 assert.equal(check(),'');assert.equal(check({},{}),'lost');assert.equal(check({rearmed:true}),'newStroke');
 assert.equal(check({},anchor,50),'superseded');assert.equal(check({z:.5}),'lifted');
 assert.equal(check({point:{x:5,y:1}}),'moved');
});
test('V5 single impulse is consumed once and sustained lift re-arms a noisy finger',()=>{
 const c=new C.Clock(),record={index:1,signalTime:100,point,t:100};
 c.consume(record,{z:1,y:1},null,true);
 assert.ok(c.repeated(1,{signal:{t:129},point}));
 assert.equal(c.arm(1,{z:.96,y:.98,point,t:135},true,.022),false);
 assert.equal(c.arm(1,{z:.91,y:.99,point,t:155},true,.033),false);
 assert.equal(c.arm(1,{z:.91,y:.99,point,t:184},true,.033),true);
 assert.equal(c.repeated(1,{signal:{t:200},point}),false);
});
test('V5 optical stop estimates a bounded sub-frame vertex and rejects an invalid peak',()=>{
 const path=[{x:0,y:0,t:10},{x:.36,y:0,t:43,energy:.75,quality:.92},{x:.24,y:0,t:76,quality:.96}];
 const f=F.pulse(path,{valid:true,weight:1},{x:1,y:0},path[2]);
 assert.ok(f.rebound&&f.peak);const p=C.peak(f,path[0],path[2]);
 assert.ok(p.t>43&&p.t<57&&p.dx>f.dx&&p.dx-f.dx<.064);
 assert.equal(C.peak(f,path[0],{t:43}),f);
 assert.equal(C.peak({...f,peak:{t:500,dx:0,dy:0}},path[0],path[2]).t,43);
});
test('V5 interpolates the pad offset, preserves the observed point and refuses gaps',()=>{
 const a={t:0,point:{x:2,y:0},tip:{x:2,y:0}},b={t:100,point:{x:2.2,y:0},tip:{x:2,y:0},localEnergy:.42};
 const hit={signal:b,flow:{t:40,quality:1,rebound:true,dx:.1,dy:0,cross:0,energy:.45,along:.3}};
 const r=C.reconstruct(hit,[a,b]);
 assert.ok(r.point.x<2.3&&r.point.x>=2.18);assert.equal(b.point.x,2.2);
 assert.equal(C.reconstruct(hit,[{...a,t:-190},b]),null);
});
test('V5 controlled short contact needs a descent, low palm displacement and both quiet neighbours',()=>{
 const b={tip:point,point,t:100,texture:true,clearance:.25,tipDepth:.55,normal:-.2,plane:.17,overlap:4,localEnergy:.5,otherPeak:.03,palmShift:.07};
 const a={...b,tipDepth:.8,localEnergy:.05,t:0},c={...a,normal:.26,clearance:.04,t:200};
 const bridge=(x,y)=>C.bridged([a,x,y],0,{valid:true,weight:1,cz:17,cx:4,cy:-12},Pose.backProject);
 assert.ok(bridge(b,c).bridge>100);
 assert.equal(bridge(b,{...c,normal:0}),null);
 assert.equal(bridge({...b,palmShift:.42},c),null);
 assert.equal(bridge({...b,otherPeak:.5},c),null);
 assert.equal(bridge(b,{...c,localEnergy:.51}),null);
});
function profile(){
 const b={paper:true,corners:[{x:.2,y:.1},{x:.8,y:.1},{x:.8,y:.45},{x:.2,y:.45}],pitch:.04};
 const p=P.empty(b);
 for(const key of ['f','g','r'])for(let i=0;i<10;i++){
   const dir=i%2?1:-1,k=K.byId[key];
   assert.ok(P.learn(p,k,{index:1,direction:[dir,0],point:{x:k.x+.22+.12*dir,y:k.y+.07},flex:.12*dir}));
 }
 return P.clean(p);
}
test('V5 direction model learns within-key deviations, spatial interpolation stays local',()=>{
 const m=P.prepare(profile());
 const estimate=(id,d)=>Field.estimate(m.field,1,K.byId[id],K.byId,[d,0],0);
 assert.ok(estimate('f',1).delta.x>.055&&estimate('f',-1).delta.x<-.055);
 assert.ok(estimate('t',1).local.gain>.25);assert.equal(estimate('p',1).local,null);
 assert.equal(Field.estimate(m.field,7,K.byId.f,K.byId,[1,0],0).delta,null);
});
test('V5 four-element legacy observations survive, raw centres and pinned keys are protected',()=>{
 const p=profile();p.bins['1:f'][0].pop();p.bins['1:f'].push([0,0,0,NaN]);
 const cleaned=P.clean(p);assert.equal(cleaned.bins['1:f'].length,10);
 const m=P.prepare(cleaned),k=K.byId.f,pt={x:k.x+.1,y:k.y};
 const rank=(o,x)=>P.rank(K.rank({paper:true},1,x,o),K.byId,1,x,m,[1,0],0,null,o,true,null,null,{arc:1,risk:.6});
 const top=rank({},pt)[0];assert.equal(top.id,'f');assert.equal(top.adjustment,undefined);
 const pinned=rank({f:{x:.28,y:.04,pin:true}},{x:k.x+.54,y:k.y})[0];
 assert.equal(pinned.id,'f');assert.equal(pinned.adjustment,undefined);assert.equal(pinned.correction.x,.28);
});
test('V5 finger usage is learned and uncertainty grows with observed time risk',()=>{
 const m=P.prepare(profile()),key={id:'f',finger:3};
 assert.ok(Field.prior(m.field,1,key)>Field.prior(m.field,3,key));
 const a=Field.noise(m.field,1,{risk:0},[0,1]),b=Field.noise(m.field,1,{risk:.8},[0,1]);
 assert.ok(b[1]>a[1]&&b[1]>b[0]);
});
test('V5 causal temporal features refuse gaps and train only after a hold-out win',()=>{
 const seq=[0,1,2,3].map(i=>({t:i*40,normal:.2,plane:.02,reach:.4,arc:.2,localEnergy:.4}));
 const good=C.vector(seq,3),bad=good.map(v=>-v);
 assert.equal(good.length,21);assert.equal(C.vector([...seq.slice(0,3),{...seq[3],t:410}],3),null);
 const pairs=Array.from({length:20},()=>[good,bad]);
 assert.equal(C.train(pairs.slice(0,19)),null);assert.equal(C.train(pairs.map(()=>[good,good])),null);
 const model=C.train(pairs);assert.ok(model(good)>model(bad));
 assert.deepEqual(C.pairs([[good,['bad']]]),[]);
});
test('V5 empty sheet contrast is ephemeral, opt-in and tied to one calibration',()=>{
 const ink=new Ink.Reference(),s={w:60,h:60,data:new Uint8ClampedArray(60*60*4).fill(232),signature:'a',area:{w:1},local:p=>p};
 const k={id:'f',x:.5,y:.5,pitch:.36},hand={points:Array(21).fill(k)};
 for(let y=27;y<34;y++)for(let x=28;x<32;x++)s.data.fill(29,4*(y*60+x),4*(y*60+x+1));
 for(let n=0;n<3;n++)ink.apply(s,[k],[],2);
 s.data.fill(160);ink.apply(s,[k],[hand],2);assert.ok(hand.print.f>.8);
 delete hand.print;ink.apply(s,[k],[hand],3);assert.equal(hand.print,undefined);
 ink.apply(s,null,[],3);assert.equal(ink.cells.size,0);
});
test('V5 drift correction waits for four full quiet observations',()=>{
 const lock=new Paper.Lock(),l=V.scenario({target:'f',drop:0}),tags=l.frames[0].tags;
 for(let i=0;i<3;i++)lock.tick(tags,i*130,l.aspect);
 const board=lock.board,shift=tags.map(v=>({...v,x:v.x+board.pitch*.11}));
 for(let i=3;i<10;i++)assert.equal(lock.tick(shift,i*130,l.aspect,false),board);
 for(let i=10;i<13;i++)assert.equal(lock.tick(shift,i*130,l.aspect,true),board);
 assert.notEqual(lock.tick(shift,1690,l.aspect,true),board);assert.ok(lock.correction>.09);
});
test('V5 beam offers two supported substitutions but cannot silently apply both',()=>{
 const taps=[...'flsh'].map((rawId,i)=>({rawId,t:i*320,strength:.7,candidates:[{id:rawId,prob:.52},{id:'flag'[i],prob:.42}]}));
 assert.ok(W.beam(taps).some(p=>p.text==='flag'&&p.edits===2));
 assert.notEqual(W.decode(taps).best,'flag');
 assert.deepEqual(W.live(taps,'literal'),[]);
});
test('V5 same-frame engine comparison never uses the requested text to decide strokes',()=>{
 const l=V.scenario({rate:10,seed:101,noise:.7,target:'quick fingers move'});
 for(const contactClock of [false,true]){
   const run=log=>R.compare(log,{options:{contactClock}}).events.map(e=>[e.id,e.t,e.index]);
   assert.deepEqual(run(l),run({...l,target:'other text',truth:[]}));
 }
});
test('Aggregate comparison excludes mixed trials unless explicitly diagnostic and omits transcripts',()=>{
 const compare=require('./compare-v500.cjs').evaluate;
 const log=V.scenario({target:'private phrase',rate:20,seed:601});
 log.mixed=true;
 assert.throws(()=>compare([log]));
 const q=compare([log],true);assert.equal(q.diagnosticOnly,true);
 assert.equal(q.tracks.length,2);assert.equal(q.tracks[0].raw.n,log.target.length);
 assert.ok(!JSON.stringify(q).includes(log.target));
});
