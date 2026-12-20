'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test');
const K=require('../app/key-engine'),P=require('../app/precision'),R=require('./replay-v300.cjs'),S=require('../app/paper');
const D=require('../app/probe'),Pulse=require('../app/pulse'),T=require('../app/oblique');
const F=require('../app/flow'),B=require('./benchmark-v300.cjs'),Pose=require('../app/camera-pose');
const l=B.scenario({cx:7,cy:-20,cz:12.5,rate:30,target:'f',noise:0,drop:0}),board=S.fit(l.frames[0].tags,l.aspect),h=R.readHands(l.frames[0],board,false),tip=h[0].points[8],q=board.grid({x:tip.x,y:tip.y/l.aspect}),p=Pose.estimate(board);
const w=640,height=360;
function frame(seq,shift){let pix=new Uint8Array(w*height).fill(180);
let x0=Math.round(tip.x*w),y0=Math.round(tip.y*height);
for(let y=y0-13;y<=y0+13;y++)for(let x=x0-11;x<=x0+11;x++){let i=x+w*y;pix[x+w*(y+shift)]=(i*13+((i+12)*(i+31)%533)%101)%207+34}
return {seq,t:seq*33,w,h:height,pix}}
function cycle(shift){
 const bank=new F.Bank(),e=new K.Engine(l.options),events=[],trace=[];
 const marks=[];
 for(let i=1;i<=18;i++){
   bank.add(frame(i,i===8?shift:0));if(i%3!==0)continue;
   const groups=bank.measure(h,i*33,i,board,p);
   const flow=groups?.map(q=>q.out);
   const r=e.update(h,i*33,l.aspect,{paper:board,pad:{model:null,strength:100},flow});
   events.push(...r.events);trace.push(...r.diagnostics);
   if(i===9)marks.push([flow[0][1],r.contacts[1].marker]);
 }
 return {events,trace,marks};
}
test('V4 captures a dip between identical 10 Hz anchors via real 30 Hz pixel displacements',()=>{
 for(const shift of [-2,-3,-4,-5]){
   const z=cycle(shift);
   assert.deepEqual(z.events.map(e=>[e.method,e.id,e.t,e.contactTime]),[['optical','f',264,264]]);
   assert.equal(z.events[0].signalTime,264);
   assert.equal(z.events[0].decided,297);
 }
});
test('V4 ignores stationary, reversed and uncertain motion and holds a true boundary',()=>{
 for(const shift of [0,2,3,4,-6])assert.equal(cycle(shift).events.length,0);
 assert.ok(cycle(-6).trace.some(e=>e.reason==='boundary'));
 const f=frame(1,0),g=frame(2,4);
 assert.equal(F.checked(f,g,15,20),null);
 assert.equal(F.checked(f,g,0,0),null);
 assert.equal(Pulse.optical([{t:20},{t:100,flow:{t:49,strength:.9}}],2,100,0),null);
});
test('V4 ring contains only recent, ordered samples for a single registration',()=>{
 const bk=new F.Bank();
 for(let i=1;i<=64;i++)assert.ok(bk.add(frame(i,0)));
 assert.ok(bk.buffer.length<=16);assert.equal(bk.count,64);
 assert.equal(bk.fps,30.3);assert.equal(bk.p95,33);
 assert.equal(bk.add(frame(64,0)),false);
 assert.equal(bk.add({...frame(66,1),t:55}),false);
 assert.ok(bk.add({...frame(66,0),token:4}));
 assert.equal(bk.buffer.length,1);assert.equal(bk.measure(h,2145,65,board,p),null);
 bk.reset();assert.equal(bk.buffer.length,0);
});
test('V4 does not infer a stop across an unresolved temporal gap',()=>{
 const bk=new F.Bank();
 for(const j of [1,2,3,9,10])bk.add(frame(j,j===9?-4:0));
 assert.ok(bk.measure(h,330,10,board,p).every(s=>!s.out.some(Boolean)));
});
test('V4 rejects shared optical motion, active latch and stale peaks',()=>{
 const valid={t:330,dx:0,dy:-.22,strength:.55,quality:.9,along:.22,after:-.12,energy:.41,cross:.02,near:0,rebound:true};
 const series=[{t:270,z:0},{t:370,z:0,flow:valid,point:{x:4,y:.1}}];
 assert.ok(Pulse.optical(series,0,370,0));
 assert.equal(Pulse.optical(series,0,370,310),null);
 for(const fields of [{near:2},{t:140},{t:379},{cross:.44},{dx:1.33},{quality:0},{energy:NaN}]){
    series[1].flow={...valid,...fields};assert.equal(Pulse.optical(series,2,370,0),null);
 }
});

test('V4 allows verified translation, rejects scale, orientation, perspective and unknown intrinsics',()=>{
 const shift=(dx,dy)=>S.fit(l.frames[0].tags.map(r=>({...r,x:r.x+dx,y:r.y+dy*l.aspect})),l.aspect);
 const v=T.view(board),to=shift(.025,.014);
 assert.ok(!T.matches(v,to));assert.ok(Pulse.transfer(v,to));
 const bent={...to,corners:to.corners.map((p,i)=>i===2?{...p,y:p.y+.04}:p)};
 for(let b of [null,{...to,flipX:!to.flipX},{...to,pitch:to.pitch*1.3},bent,shift(.11,0)])assert.equal(Pulse.transfer(v,b),false);
 assert.equal(Pulse.transfer([1,1],to),false);
 const m=P.empty(board,'webgl',100);
 assert.ok(P.matches(m,to,'webgl',100));assert.ok(!P.matches(m,to,'cpu',100));
});
test('V4 checks the palm against the sheet without accepting a reversed hand',()=>{
 const local=K.observe(h,l.aspect)[0];
 const cam=(x,y,z)=>Object.fromEntries(['x','y','z'].map((k,i)=>[k,p.R[0][i]*x+p.R[1][i]*y+p.R[2][i]*z]));
 const w=Array.from({length:21},()=>cam(0,0,0));
 for(const [n,i] of [5,9,13,17].entries())w[i]=cam((1.5-n)*.02,-.070,.02);
 const a={...local,world:w,facing:-.36},b={...local,world:w.map(v=>({...v,x:-v.x,y:-v.y,z:-v.z})),facing:-.36};
 Pulse.orient(a,board,p);Pulse.orient(b,board,p);
 assert.ok(a.facing>.5);assert.equal(a.screenFacing,-.36);assert.equal(b.facing,-.36);
 const absent={...local,facing:-.8};Pulse.orient(absent,board,p);assert.equal(absent.facing,-.8);
});
test('V4 tilted spread favours a correlated diagonal and integrates to unit mass',()=>{
 assert.ok(P.mass(.55,1,.28,.55,.32,.58)>P.mass(.55,1,.28,-.55,.32,.58));
 for(const rho of [-.4,0,.52]){
   let sum=0;
   for(let x=-3;x<=3;x++)for(let y=-3;y<=3;y++)
     sum+=P.mass(x,1,.42,y,.49,rho);
   assert.ok(Math.abs(sum-1)<.002);
 }
});
test('V4 rehearsal ends without events, extracts isolated misses only after the cue, and has no keyboard side effects',()=>{
 const run=D.create(1500,0,()=>.4);
 assert.equal(run.cues.filter(Boolean).length,10);assert.equal(run.cues.length,12);
 const cold=D.finish(run,[],[],run.end);
 assert.equal(cold.report.reasons.missing,10);assert.equal(cold.report.completed,12);
 const k=K.byId[run.cues[0]],b={id:k.id,index:k.finger,point:{x:k.x+.04,y:k.y+.07},
   candidates:[{id:k.id,d:.11}],method:'review',strength:.44,t:run.start+360};
 run.slots[0].ready++;
 run.observed.push(b);
 const missing=D.finish(run,[],[],run.end);
 assert.equal(missing.report.one,0);assert.equal(missing.proposed.length,1);
 assert.equal(missing.proposed[0].checked,false);
 assert.equal(missing.proposed[0].event.point.x,k.x+.04);
 const duplicate=D.finish(run,[b,{...b,t:b.t+250}],[],run.end);
 assert.equal(duplicate.report.extra,1);assert.equal(duplicate.proposed.length,0);
 assert.equal(D.finish(run,[b],[],run.start+600).report.expected,0);
 const ok=D.finish(run,[b],[],run.end);
 assert.equal(ok.report.correct,1);assert.ok(ok.proposed[0].checked);
 const noCall=D.finish(run,[{...b,t:run.start+100+run.cues.indexOf('')*D.period}],[],run.end);
 assert.equal(noCall.report.idle,1);
});
test('V4 replay restores motion without delivering a new event for the label or an optical duplicate',()=>{
 const bank=new F.Bank(),frames=[];
 for(let i=1;i<=18;i++){
   bank.add(frame(i,i===8?-4:0));if(i%3)continue;
   frames.push({t:i*33,seq:i,source:'cpu',hands:h,board:{points:board.corners.map(c=>[c.x,c.y]),flipX:false,flipY:false},
     flow:bank.measure(h,i*33,i,board,p)?.map(g=>g.out)});
 }
 const log={...l,oriented:true,frames};
 assert.equal(R.compare(log).actual,'f');
 assert.equal(R.compare({...log,target:'zzzz'}).actual,'f');
 assert.equal(R.compare({...log,lesson:'probe',probe:{start:300,slots:1,period:1650}}).actual,'');
 assert.equal(R.compare({...log,lesson:'probe',probe:{start:240,slots:1,period:1650}}).actual,'f');
 assert.equal(R.compare({...log,frames:frames.map(v=>({...v,flow:null}))}).actual,'');
 assert.equal(R.compare({...log,frames:frames.map(v=>({...v,paused:v.seq===9}))}).actual,'');
});

test('V4 accepts distinct optical rebounds with microphone on or off, never an audio-only event',()=>{
 for(const audio of [true,false])for(const sound of [true,false])for(const visible of [true,false]){
   const bank=new F.Bank(),engine=new K.Engine(l.options),out=[];
   for(let i=1;i<=24;i++){
     bank.add(frame(i,visible&&(i===8||i===14)?-3:0));if(i%3)continue;
     const flow=bank.measure(h,i*33,i,board,p)?.map(g=>g.out);
     const knocks=sound&&(i===9||i===15)?[i*33-60]:[];
     out.push(...engine.update(h,i*33,l.aspect,{paper:board,pad:{model:null,strength:100},flow,audio,knocks}).events);
   }
   assert.deepEqual(out.map(e=>e.contactTime),visible?[264,462]:[]);
   for(const e of out)assert.equal(e.source,audio?(sound?'sound':'visual-fallback'):'visual');
 }
});
test('V4 light candidates need a trained classifier, reversal and a unique image signal',()=>{
 const samples=[
   {x:.4,y:.42,z:0,t:100,arc:0,tipDepth:0},
   {x:.4,y:.48,z:.06,t:153,arc:.1,tipDepth:.1,localEnergy:.15,texture:true,normal:.15,plane:.12,otherPeak:.06,palmShift:.08},
   {x:.4,y:.42,z:0,t:201,arc:0,tipDepth:0,normal:-.12}];
 const accept=()=>Pulse.learned(samples,()=>.90,P.features);
 assert.ok(accept());
 assert.equal(Pulse.learned(samples,null,P.features),null);
 assert.equal(Pulse.learned(samples,()=>.29,P.features),null);
 samples[1].otherPeak=.2;assert.equal(accept(),null);
 samples[1].otherPeak=0;samples[1].localEnergy=0;samples[1].palmShift=.3;
 assert.ok(Pulse.unconfirmed({signal:samples[1]}));
 assert.ok(!Pulse.unconfirmed({signal:{...samples[1],texture:false}}));
});
test('V4 diagnostics only credit a verified track straddling the same finger at contact',async()=>{
 const {MotionLane}=await import('./ui/motion.mjs');
 const lane=Object.create(MotionLane.prototype);
 lane.ranges=[{from:250,to:340,index:2}];
 assert.ok(lane.covers({contactTime:300,index:2}));
 assert.ok(!lane.covers({contactTime:341,index:2}));
 assert.ok(!lane.covers({contactTime:250,index:2}));
 assert.ok(!lane.covers({contactTime:300,index:1}));
});
