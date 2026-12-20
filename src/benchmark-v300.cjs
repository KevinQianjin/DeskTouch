'use strict';
/* Deterministic geometry stress test. Procedural, NOT a recording of typing.
 Each trial provides two streams: noisy camera observations, and a reference
 timeline for post-hoc scoring. Training text and evaluation text are disjoint. */
const fs=require('node:fs');
const K=require('../app/key-engine'),S=require('../app/paper'),Pose=require('../app/camera-pose');
const A=require('../app/practice'),P=require('../app/precision');
const {compare}=require('./replay-v300.cjs'),{buildSyntheticLog}=require('./real-replay.cjs');
function rng(seed){
 return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
}
function scenario({cx=5,cy=-10,cz=19,f=.71,aspect=16/9,rate=30,seed=2,audio=false,noise=1,bias=0,
                   target='future jobs and useful skills',rest=false,fast=false,drop=.015,light=false,xy=false,idle='sweep'}={}){
 const cam=Pose.syntheticCamera({cx,cy,cz,f,aspect});
 const rnd=rng(seed),centered=()=>rnd()+rnd()+rnd()-1.5;
 const tags=S.refs.map((r,id)=>{const q=Pose.project3D(cam,r.x,r.y,0);return {x:q.x,y:q.y*aspect,id};});
 if(!S.fit(tags,aspect))throw Error('Bad simulated registration');
 const truth=[],frames=[];
 let stamp=650,thumb=0;
 const period=1000/rate;
 const home=j=>j%5?K.byId[K.homes[j]]:{x:j===0?6.12:7.48,y:1.91};
 const biasX=[0,.97,.72,-.70,.4,0,-.93,-.74,.69,-.53].map(x=>bias*x);
 const biasY=[.08,.18,.11,.08,.16,-.09,-.13,.20,.16,.11].map(y=>bias*y);
 for(const ch of target){
   const key=ch===' '?'Space':ch,j=ch===' '?(thumb++%2?5:0):K.byId[ch].finger;
   const pos=ch===' '?home(j):K.byId[ch];
   const x=pos.x+.09*centered(),y=pos.y+.08*centered();
   const lift=light?.17+rnd()*.19:.34+rnd()*.38;
   const energy=light?.145+rnd()*.21:.26+rnd()*.45;
   // Clock offset, missed microphone impulses and echoes, independent of vision.
   const sound=audio&&rnd()>.18?stamp-14+centered()*22:null;
   truth.push({t:stamp,key,j,x,y,lift,energy,sound});
   stamp+=(fast?110:174)+rnd()*(fast?60:92);
 }
 if(rest)stamp=22000;
 function gesture(j,dt){
   const base=home(j);
   const off={x:base.x,y:base.y,h:0,energy:0};
   const next=truth.find(v=>v.j===j&&v.t>=dt-110&&v.t<=dt+128);
   if(!next)return off;
   const lag=dt-next.t,dwell=next.lift>.35?42:34;
   // Piecewise smooth approach, independent sharp fall and short return.
   const smooth=x=>{x=Math.min(1,Math.max(0,x));return x*x*(3-2*x);};
   const reach=lag<0?smooth((lag+128)/72):1-smooth((lag-dwell)/66);
   const rise=lag<-31?smooth((lag+128)/62):1-smooth((lag+31)/31);
   const energy=Math.abs(lag-3)<period*.6?next.energy:Math.abs(lag+49)<24?.078:.005;
   return {x:base.x+(next.x-base.x)*reach,y:base.y+(next.y-base.y)*reach,
      h:next.lift*rise,energy};
 }
 const st=Array.from({length:10},()=>[0,0,0]);
 function hand(n,t){
   const hover=idle==='hover',mouse=idle==='mouse',flat=idle==='still';
   const dx=rest?flat?0:mouse?(n?8.5+1.5*Math.sin(t*.009):0):1.6*Math.sin(.0034*t):.19*Math.sin(.0037*t);
   const dy=rest?flat?0:mouse?(n?1.1*Math.sin(t*.006):0):.72*Math.sin(.0046*t):.10*Math.sin(.0041*t);
   const dz=rest?flat||mouse?0:hover?.98+.06*Math.sin(.009*t):.86*(1-Math.cos(.005*t)):0;
   const wrist=Pose.project3D(cam,(n?10.12:3.41)+dx,4.71+dy,1.27+dz);
   const p3=(x,y,z,err=1)=>{
     const q=Pose.project3D(cam,x+dx,y+dy,z+dz);
     return [q.x+noise*err*centered()*.00070,q.y*aspect+noise*err*centered()*.00100,(q.pz-wrist.pz)*cam.f/wrist.pz+noise*err*centered()*.00082];
   };
   const points=[[wrist.x,wrist.y*aspect,0]],energy=[],clipped=[];
   for(let i=0;i<5;i++){
     const j=n*5+i,b=home(j),v=gesture(j,t),a=i?.18:.54;
     const mx=b.x+(n?1:-1)*a*3.6,my=b.y+(i?3.25:2.20);
     const ex=st[j];for(let k=0;k<3;k++)ex[k]=.72*ex[k]+noise*.025*centered();
     const swipe=rest&&hover&&i===1;
     const x=v.x+ex[0]+biasX[j]+(swipe?.75*Math.sin(t*.012):0),
       y=v.y+ex[1]+biasY[j]+(swipe?.64*Math.sin(t*.010):0);
     const length=Math.hypot(mx-x,my-y)||1;
     const fx=(mx-x)/length,fy=(my-y)/length,offset=i?.355:.265;
     const tx=x-offset*fx,ty=y-offset*fy,z=(i?.29:.34)+v.h+ex[2];
     const jointX=tx+fx*.96,jointY=ty+fy*.96;
     points.push(p3(mx,my,1.32,.43),
       p3(jointX+(mx-jointX)*.445,jointY+(my-jointY)*.445,1.04+v.h*.23,.62),
       p3(jointX,jointY,.69+.62*v.h,.88),p3(tx,ty,z));
     energy.push(Math.max(0,Math.min(1,v.energy+Math.abs(centered())*.041*noise+(rest?(flat?.028:mouse&&!n?.025:.15)*rnd():0)+(swipe?.16*Math.abs(Math.cos(t*.010)):0))));
     clipped.push(!rest&&rnd()<.0015*noise);
   }
   if(xy)for(const p of points)p[2]=0;
   return {points,energy,clipped,score:.96,gpu:xy};
 }
 let since=-Infinity;
 const source=xy?'gpu':'cpu';
 for(let t=0;t<stamp+500;t+=period){
   if(!rest&&rnd()<drop)continue;
   const at=t+centered()*1.8;
   const knocks=truth.filter(k=>k.sound!==null&&k.sound>since&&k.sound<=at).map(k=>k.sound);
   if(audio&&(rnd()<.004||rest&&idle==='mouse'&&at%710<period))knocks.push(at-2);
   const hands=rest&&at%3900>3600?[]:[hand(0,at),hand(1,at)];
   frames.push({t:at,hands,knocks,tags,source,seq:frames.length+1});since=at;
 }
 return {kind:'trial-log',v:300,lesson:rest?'idle':'english',source,aspect,frames,target,truth,
   mode:'paper',mic:audio?'on':'off',decode:true,options:{paper:true,pads:true,guard:8,padStrength:100,tcn:true,sensitivity:0}};
}
// The normal-use lane follows the UI one complete training line at a time,
// preserving the test cadence and microphone availability. No timestamps,
// actual keys, actual finger labels or decoded words enter this training path.
function practice(options,number=5){
 let profile=null;
 const lines=A.lines('train').slice(0,number);
 for(const [index,target] of lines.entries()){
   const log=scenario({...options,fast:false,light:false,drop:.015,seed:6601+index*1567,target});
   log.lesson='train';log.decode=false;
   const q=compare(log,{profile});
   profile=A.apply(A.proposals(q),profile,q.board,log.source,100).profile;
 }
 return profile;
}
function train(options,automatic=false){
 const log=scenario({...options,noise:.74,rate:30,drop:0,fast:false,light:false,seed:6601,
   target:'a good friend just had coffee jump high then move back home five green frogs have fun keep going and meet me at noon quick brown fox jumps over the lazy dog'});
 const q=compare(log);q.kind='train';const profile=P.empty(q.board,log.source,100);
 if(automatic){
   // Same default selection as the optional practice panel, no truth times.
   const proposals=A.proposals(q);
   return A.apply(proposals,null,q.board,log.source,100).profile;
 }
 // This simulator has per-event reference timestamps. Match within a time
 // window, exactly once, never using validation samples or decoded words.
 const used=new Set();
 for(const r of [...q.events,...q.weak].sort((a,b)=>a.t-b.t)){
   const truth=log.truth.find(v=>Math.abs(r.t-v.t)<57&&v.j===r.index&&!used.has(v));
   if(truth&&r.point&&r.candidates?.slice(0,3).some(c=>c.id===truth.key)&&P.learn(profile,K.byId[truth.key],r))used.add(truth);
 }
 return P.clean(profile);
}
function counts(){
 return {n:0,wrong:0,near:0,missed:0,extra:0,top3:0};
}
function add(out,m){for(const k of Object.keys(out))out[k]+=m[k];}
function summarise(q){
 const {n,wrong,near,missed,extra,top3}=q;
 return {n,wrong,near,missed,extra,top3,cer:n?+((wrong+missed+extra)*100/n).toFixed(2):null};
}
// Greedily pair the closest times within 80 ms without inspecting the
// expected character or finger. This is separate from minimum edit distance.
function timeScore(events,truth){
 const edges=[];
 for (const e of events)for(const r of truth){
   const delta=(e.signalTime??e.t)-r.t;
   if(Math.abs(delta)<=80)edges.push({delta,e,r});
 }
 edges.sort((a,b)=>Math.abs(a.delta)-Math.abs(b.delta));
 const actual=new Set(),reference=new Set(),deviations=[],durations=[];
 const sums={n:truth.length,matched:0,right:0,sameFinger:0,substitutions:0,otherFinger:0,missed:0,extra:0};
 for(const {delta,e,r} of edges){
   if(actual.has(e)||reference.has(r))continue;
   actual.add(e);reference.add(r);sums.matched++;
   if(e.id===r.key)sums.right++;else sums.substitutions++;
   if(e.index===r.j)sums.sameFinger++;else sums.otherFinger++;
   deviations.push(Math.abs(delta));
   if(Number.isFinite(e.decided))durations.push(e.decided-r.t);
 }
 sums.missed=truth.length-reference.size;sums.extra=events.length-actual.size;
 return {sums,deviations,durations};
}
function quantiles(v){
 const sorted=v.slice().sort((a,b)=>a-b);
 const at=p=>sorted.length?+sorted[Math.ceil(p*sorted.length)-1].toFixed(2):null;
 return {n:sorted.length,p50:at(.5),p95:at(.95)};
}
const lanes=['v210','v400','confirmedRaw','confirmedText','defaultPracticeRaw','defaultPracticeText','temporalShadow','genericText'];
function run(holdout=false,xy=false){
 const overall=lanes.map(()=>counts()),detail=[],timing={},models=new Map();
 const cases=holdout?[
  {cx:12,cy:-7,cz:16,rate:24},{cx:-2,cy:-12,cz:17,rate:30},
  {cx:2,cy:-9,cz:18,rate:19},{cx:16,cy:-9,cz:20,rate:30}
 ]:[{cx:7,cy:-9,cz:17,rate:30},{cx:-5,cy:-14,cz:14,rate:24},{cx:11,cy:-17,cz:16,rate:30}];
 const labels=holdout?['learn how to build a wooden bridge','the silver box is under your chair',
   'turn right before the coffee shop','hgjk fjjg mnmn fdgd jhjh rfv vrf','they found a bright star at night']:
   ['hello world 2026','join the right group and have fun','fjgf hjjk mnmn rfv fgv jkjh','hold both hands over the paper'];
 let index=0;
 for(const camera of cases){
  for(const [group,config] of [['motion',{}],['biased',{bias:.54}],['light',{light:true}],['fast',{fast:true,drop:.036}]]){
   const key=JSON.stringify([camera,config.bias||0]);
   if(!models.has(key)){
     const trainOpts={...camera,...config,audio:true,xy};
     models.set(key,[train(trainOpts),practice(trainOpts),practice({...trainOpts,audio:false})]);
   }
   const [model,withMic,withoutMic]=models.get(key);
   for(const audio of [true,false]){
    const defaults=audio?withMic:withoutMic;
    const seed=(holdout?85411:403)+ ++index*819;
    const target=labels[(index+1)%labels.length]+' '+labels[(index+3)%labels.length];
    const log=scenario({...camera,seed,...config,audio,target,xy});
    const base=compare(log),tuned=compare(log,{profile:model,temporal:true}),normal=compare(log,{profile:defaults});
    const results=[base.report.old,base.report.raw,tuned.report.raw,tuned.report.final,
      normal.report.raw,normal.report.final,tuned.experimental.temporal,base.report.final];
    if(!results[6])throw new Error('Temporal experiment is missing sufficient separate training samples');
    overall.forEach((o,i)=>add(o,results[i]));
    for(const [name,events] of Object.entries({v210:base.oldEvents,v400:base.events,confirmed:tuned.events,defaultPractice:normal.events})){
      const x=timeScore(events,log.truth);
      const t=timing[name]??={sums:{},deviations:[],durations:[]};
      for(const [k,v] of Object.entries(x.sums))t.sums[k]=(t.sums[k]||0)+v;
      t.deviations.push(...x.deviations);t.durations.push(...x.durations);
    }
    const row=results.map(summarise);
    for(let i=0;i<lanes.length;i++)if(lanes[i].endsWith('Text'))row[i].top3=null;
    detail.push({camera,group,seed,audio,samples:P.count(model),defaultSamples:P.count(defaults),rows:row});
   }
  }
 }
 const still=[];
 for(const idle of ['sweep','still','hover','mouse'])for(const camera of cases)for(const audio of [true,false]){
  const seed=(holdout?905600:0)+index++;
  const log=scenario({...camera,target:'',rest:true,audio,seed,xy,idle});
  const q=compare(log);
  const profile=models.get(JSON.stringify([camera,0]))[audio?1:2];
  const trained=compare(log,{profile});
  still.push({camera,idle,audio,seed,seconds:22.5,old:q.oldEvents.length,raw:q.events.length,practice:trained.events.length});
 }
 const summary=overall.map(summarise);
 for(let i=0;i<lanes.length;i++)if(lanes[i].endsWith('Text'))summary[i].top3=null;
 for(const [k,t] of Object.entries(timing)){
   timing[k]={...t.sums,absoluteTimeErrorMs:quantiles(t.deviations),simulatedDecisionLagMs:quantiles(t.durations)};
 }
 return {synthetic:true,observation:xy?'xy':'xyz',holdout,lanes,overall:summary,timing,detail,still};
}
function clean(){
 const results=[counts(),counts()];
 for(const p of [{},{cx:7,cy:-8,cz:16},{cx:7,cy:0,cz:24},{cx:10,cy:-16,cz:12},{cx:0,cy:-16,cz:10}])
 for(const audio of [true,false])for(const target of ['asdf jkl; fj','fgfggfgffggf','hello world 2026','qwerty uiop']){
   const q=compare(buildSyntheticLog({...p,audio,target}));add(results[0],q.report.old);add(results[1],q.report.raw);
 }
 return results.map(summarise);
}
if(require.main===module){
 const results=run(process.argv.includes('--holdout'),process.argv.includes('--xy'));
 if(results.observation==='xyz')results.geometryRegression=clean();
 console.table(Object.fromEntries(results.lanes.map((name,i)=>[name,results.overall[i]])));
 for(const idle of ['sweep','still','hover','mouse']){
   const rows=results.still.filter(x=>x.idle===idle);
   console.log(idle,'V2.1, V4.0',rows.reduce((s,x)=>[s[0]+x.old,s[1]+x.raw],[0,0]));
 }
 if(process.argv.includes('--report'))fs.writeFileSync(process.argv[process.argv.indexOf('--report')+1],JSON.stringify(results,null,2));
}
module.exports={scenario,train,practice,counts,add,summarise,run,clean,timeScore,quantiles};
