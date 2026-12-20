'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {scenario}=require('./benchmark-v300.cjs'),{compare}=require('./replay-v300.cjs');
const St=require('../app/strike');
const cams=[[6,-13,20],[3,-1,20],[-6,-17,16]];
const target='hello world 2026 asdf jkl; fjfg hjjk mnnm rfv vfr';
// A projected-landmark test, not a performance measurement of a GPU model.
for(const [cx,cy,cz] of cams)for(const audio of [true,false]){
 test('V3 oblique XY-only stream, no duplicate landing, cx='+cx+' audio='+audio,()=>{
   const log=scenario({cx,cy,cz,xy:true,audio,target,seed:3288});
   assert.ok(log.frames.every(f=>f.hands.every(h=>h.gpu&&h.points.every(p=>p[2]===0))));
   const q=compare(log);
   assert.equal(q.report.raw.extra,0);
   assert.ok(q.report.raw.wrong<=1);
   assert.ok(q.report.raw.missed<q.report.old.missed);
   assert.ok(q.report.raw.missed<=9);
   assert.equal(new Set(q.events.map(e=>e.uid)).size,q.events.length);
   const previous={};
   for(const e of q.events){
     if(previous[e.index])assert.ok(e.signalTime-previous[e.index]>=56);
     previous[e.index]=e.signalTime;
   }
 });
}
for(const xy of [true,false])for(const idle of ['still','sweep','hover','mouse']){
 test('V3 ignores '+idle+' and acoustic distractions, '+(xy?'xy':'xyz'),()=>{
  for (const audio of [true,false]){
   const log=scenario({cx:6,cy:-13,cz:20,seed:3288,rest:true,idle,xy,audio,target:''});
   assert.equal(log.truth.length,0);
   const q=compare(log);
   assert.equal(q.events.length,0);
  }
 });
}
test('V3 horizontal passage requires evidence of a stop or a new descent',()=>{
 const p=[0,33,66,99].map(t=>({t,approach:.27,along:.21,localEnergy:.21}));
 assert.ok(St.gliding(p,p[2]));
 p[1].along=-.20;
 assert.ok(!St.gliding(p,p[2]));
});
test('V3 rapid second impulse requires previous contact, motion, a brake and isolated energy',()=>{
 const part=(t,x,energy)=>({t,x,y:0,point:{x,y:0},palmShift:.022,localEnergy:energy,otherPeak:.06});
 const seq=[part(130,0,.02),part(164,.29,.03),part(197,.67,.56),part(230,.68,.04)];
 const hit=(q,last=60,mic=false)=>St.repeatImpact(q,194,mic,last,0);
 assert.equal(hit(seq).signal.t,197);
 assert.equal(hit(seq,60,true).hit.t,197);
 assert.equal(hit(seq,-Infinity),null);
 assert.equal(hit(seq,127),null);
 assert.equal(hit(seq.map(v=>({...v,otherPeak:.50}))),null);
 assert.equal(hit(seq.map(v=>({...v,point:{x:.5,y:0}}))),null);
 assert.equal(hit(seq.map(v=>({...v,localEnergy:.55}))),null);
 assert.equal(hit(seq.map(v=>({...v,palmShift:.18}))),null);
 assert.equal(hit([...seq.slice(0,-1),part(230,1,.03)]),null);
 assert.equal(hit([seq[0],seq[1],part(197,.67,.29),seq[3]]),null);
 assert.equal(hit([seq[0],seq[1],part(197,.67,.29),seq[3]],60,true).hit.t,197);
});
test('V3 event time diagnostics match timestamps without reading desired characters',()=>{
 const {timeScore}=require('./benchmark-v300.cjs');
 const r=timeScore([{t:140,id:'g',index:6},{t:499,id:'f',index:1}],
   [{t:120,key:'f',j:1},{t:500,key:'g',j:6}]);
 assert.deepEqual(r.deviations,[1,20]);assert.equal(r.sums.substitutions,2);
 assert.equal(r.sums.otherFinger,2);assert.equal(r.sums.missed,0);
});
