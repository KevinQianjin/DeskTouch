'use strict';
// No copy of target, previous output or decision labels is given to engines.
// Usage: node replay-v300.cjs C:\...\trial-*.json  (use explicit file names)
const fs=require('node:fs'),path=require('node:path');
const K=require('../app/key-engine'),Old=require('../app/key-engine-v210');
const S=require('../app/paper'),P=require('../app/pads'),T=require('../app/oblique');
const L=require('../app/precision'),W=require('../app/words'),A=require('../app/practice');
const Mesh=require('../app/mesh-contact'),Timeline=require('../app/temporal');
W.load(fs.readFileSync(path.join(__dirname,'../app/words-en.txt'),'utf8'));
function restore(view,aspect){
  if(!view?.points?.length)return null;
  return S.fit(view.points.map(([x,y])=>({x:view.flipX?1-x:x,y:view.flipY?1-aspect*y:aspect*y})),aspect);
}
const unpack=p=>Array.isArray(p)?{x:p[0],y:p[1],z:p[2]||0}:{...p};
function readHands(frame,board,oriented){
  return (frame.hands||[]).map(h=>{
    const points=h.points.map(unpack);
    if(!oriented&&!frame.flipped)for(const p of points){
      if(board?.flipX)p.x=1-p.x;
      if(board?.flipY)p.y=1-p.y;
    }
    return {...h,points,world:h.world?.map(unpack)};
  });
}
function compare(log,settings={}){
  const safe=K.archive({...log.options,...settings.options},log.offsets);
  const {settings:o,offsets}=safe,aspect=log.aspect||16/9;
  const current=new K.Engine(o,offsets),previous=new Old.Engine(o,offsets);
  const profile=settings.profile===undefined?L.clean(log.profile):L.clean(settings.profile);
  const training=!!settings.collect;
  const temporal=profile&&o.smart&&o.tcn&&(log.temporal||settings.temporal)?Timeline.fit(profile.temporal):null;
  const pad=o.paper&&o.pads?{model:P.clean(log.padModel),strength:o.padStrength}:null;
  const lens=T.clean(log.lens);
  if(!o.paper&&log.initialLayout){
    for(const engine of [previous,current]){
      engine.layout=structuredClone(log.initialLayout);
      if(log.initialSides)engine.sides=structuredClone(log.initialSides);
    }
  }
  const shared={mode:log.mode,mic:log.mic,kind:log.lesson,line:log.line,elapsed:0,active:false,
    physical:false,oldText:'',actual:'',final:'',oldEvents:[],events:[],weak:[],latencies:[],decisions:[]};
  const lock=new S.Lock(),client=new Mesh.GpuMeshClient();
  const experiments={},verification={current:0,old:0,trace:0,compared:0,skipped:0};
  if(temporal)experiments.temporal={engine:new K.Engine(o,offsets),events:[],text:''};
  verification.temporal=0;verification.variant=0;
  let source,epoch,lastT=-Infinity,seq=-1,board,signature;
  const observed=[];
  for(const f of log.frames){
    const t=f.t,device=f.source||'cpu';
    if(!Number.isFinite(t)||t<=lastT||f.seq!=null&&f.seq<=seq){verification.skipped++;continue;}
    lastT=t;if(f.seq!=null)seq=f.seq;
    if((source&&source!==device)||(epoch!==undefined&&f.epoch!==epoch)){
      current.reset();previous.reset();for(const g of Object.values(experiments))g.engine.reset();
    }
    source=device;epoch=f.epoch;
    if(o.paper&&Object.hasOwn(f,'board')){
      const sig=JSON.stringify(f.board);
      if(sig!==signature){board=restore(f.board,aspect);signature=sig;}
    }else if(o.paper)board=lock.tick(f.tags,t,aspect);
    const rich=readHands(f,board,log.oriented);
    const hands=device==='gpu'?rich.map(h=>({...h,depth:undefined,pads:undefined})):rich;
    const aux={paper:board,lens,pad,flow:f.flow??null,audio:(f.mic??log.mic)==='on',knocks:f.knocks||[],paused:!!f.paused,source};
    const a=current.update(hands,t,aspect,{...aux,prefix:shared.actual,profile});
    const b=previous.update(hands,t,aspect,{...aux,prefix:shared.oldText});
    if(a.board)shared.board=a.board;
    const stats=shared.sensors??={first:t,frames:0,locked:0,visible:0,both:0,ready:0,knocks:0};
    stats.last=t;stats.frames++;stats.knocks+=aux.knocks.length;
    if(a.board)stats.locked++;
    const seen=a.hands.filter(h=>h?.active>0).length;
    if(seen)stats.visible++;
    if(seen===2)stats.both++;
    if(a.sides.some(v=>v?.reason==='ready'))stats.ready++;
    shared.decisions.push(...a.diagnostics);shared.weak.push(...a.weak);
    shared.events.push(...a.events);shared.oldEvents.push(...b.events);
    shared.actual+=a.events.map(r=>A.code(r.id)).join('');
    shared.oldText+=b.events.map(r=>A.code(r.id)).join('');
    if(training)observed.push({t,hands:a.hands,events:a.events});
    if(f.output&&f.old){
      verification.compared++;
      if(JSON.stringify(a.events.map(r=>r.id))!==JSON.stringify(f.output))verification.current++;
      if(JSON.stringify(b.events.map(r=>r.id))!==JSON.stringify(f.old))verification.old++;
      if(f.trace&&f.trace.map(d=>d.reason).join()!==a.diagnostics.map(d=>d.reason).join())verification.trace++;
    }
    if(temporal){
      const g=experiments.temporal;
      const v=g.engine.update(hands,t,aspect,{...aux,timeModel:temporal,profile,prefix:g.text});
      g.events.push(...v.events);g.text+=v.events.map(e=>A.code(e.id)).join('');
      if(f.temporal&&JSON.stringify(f.temporal)!==JSON.stringify(v.events.map(e=>e.id)))verification.temporal++;
    }
    if(f.variant&&['mesh','depth','d405','plain'].includes(f.variant)){
      const variant=f.variant;
      if(!experiments[variant])experiments[variant]={engine:new K.Engine(o,offsets),events:[],text:''};
      const g=experiments[variant];
      client.mode=variant;client.latest={t,board,hands:rich};
      const input=variant==='plain'?rich.map(h=>({...h,outline:undefined})):rich;
      const v=g.engine.update(input,t,aspect,{...aux,profile,prefix:g.text,meshPad:variant==='mesh'?(n,i,ts)=>client.padFor(n,i,ts):null});
      if(f.extra&&JSON.stringify(f.extra)!==JSON.stringify(v.events.map(e=>e.id)))verification.variant++;
      g.events.push(...v.events);g.text+=v.events.map(e=>A.code(e.id)).join('');
    }
  }
  // Apply the same timed scoring window as the UI only after decoding all
  // sensor frames. Warmup and partial slots must not become insertions.
  if(log.lesson==='probe'&&log.probe){
    const {start,period,slots}=log.probe;
    if(!Number.isFinite(start)||!Number.isFinite(period)||period<=0||
       !Number.isInteger(slots)||slots<0||slots>12)throw Error('Invalid probe window');
    const keep=e=>e.t>=start&&e.t<start+period*slots;
    const chars=events=>events.map(e=>A.code(e.id)).join('');
    shared.events=shared.events.filter(keep);shared.oldEvents=shared.oldEvents.filter(keep);
    shared.actual=chars(shared.events);shared.oldText=chars(shared.oldEvents);
    for(const g of Object.values(experiments)){g.events=g.events.filter(keep);g.text=chars(g.events);}
  }
  const decoded=W.compose(shared.events,shared.weak,log.decode===true);
  shared.final=decoded.text;shared.edits=decoded.fixed;shared.manual=decoded.manual;
  // Only now is a target available to measurement / post-hoc learning.
  shared.target=typeof log.target==='string'?log.target:'';
  shared.elapsed=log.summary?.report?.raw?.ms||Math.max(0,lastT-(log.frames[0]?.t||0));
  shared.source=source;shared.strength=pad?.strength??0;
  shared.mixed=log.mixed||log.truncated||log.interrupted;
  shared.report=A.describe(shared);
  shared.verification=verification;
  shared.experimental=Object.fromEntries(Object.entries(experiments).map(([k,g])=>[k,A.score(g.text,shared.target,g.events,shared.elapsed)]));
  shared.observed=observed;
  return shared;
}
function report(q){
  const {old,raw,final,counts}=q.report;
  const metric=v=>({expected:v.n,wrong:v.wrong,missed:v.missed,extra:v.extra,near:v.near,
    top3:v.top3,cer:v.cer==null?'—':(v.cer*100).toFixed(2)+'%'});
  console.table({'V2.1 raw':metric(old),'V4.1 raw':metric(raw),'V4.1 text':{...metric(final),top3:'—'}});
  if(Object.keys(q.experimental).length)console.table(Object.fromEntries(Object.entries(q.experimental).map(([k,v])=>[k,metric(v)])));
  console.log('Rejections and decisions',counts,'Top confusions',A.common(raw.confusions));
  if(q.verification.compared)console.log('Replay discrepancies',q.verification);
  if(q.mixed)console.warn('Mixed settings, interrupted trial or truncated capture. Do not use for acceptance.');
}
if(require.main===module){
 const files=process.argv.slice(2);
 if(!files.length)console.log('Usage: node replay-v300.cjs <trial.json> ...');
 for(const file of files){
  const log=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  if(!Array.isArray(log.frames)||log.frames.length>3600)throw Error('Invalid trial file');
  console.log(path.basename(file));
  const q=compare(log);report(q);
  if(log.v===410&&(q.verification.current||q.verification.trace||q.verification.old||q.verification.temporal||q.verification.variant))process.exitCode=2;
  else if(log.v!==410)console.log('Historical run. Differences from its recorded engine are expected.');
 }
}
module.exports={compare,report,restore,readHands};
