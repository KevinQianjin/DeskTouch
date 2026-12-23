'use strict';
// Aggregate only. No transcript, filenames, camera names or images in output.
const fs=require('node:fs'),R=require('./replay-v300.cjs'),B=require('./benchmark-v300.cjs');
function evaluate(logs,includeMixed=false){
 const tracks=[false,true].map(contactClock=>({contactClock,events:0,raw:{n:0,ok:0,wrong:0,near:0,missed:0,extra:0},finalErrors:0,decisions:{},review:{}}));
 const rates=[];
 for(const log of logs){
   if(log.kind!=='trial-log'||!log.frames?.length||!log.target||log.mode!=='paper'||(log.mixed&&!includeMixed)||log.interrupted||
     log.truncated||['probe','idle'].includes(log.lesson))throw Error('Expected complete, uninterrupted paper typing trials.');
   const times=log.frames.map(f=>f.t),dt=times.slice(1).map((n,i)=>n-times[i]).filter(d=>d>0);
   const duration=(times.at(-1)-times[0])/1000;
   rates.push({mixed:!!log.mixed,frames:times.length,hz:duration>0?+(dt.length/duration).toFixed(2):null,dt:B.quantiles(dt)});
   for(const t of tracks){
     const q=R.compare(log,{options:{contactClock:t.contactClock}});
     t.events+=q.events.length;
     for(const k in t.raw)t.raw[k]+=q.report.raw[k];
     t.finalErrors+=q.report.final.total;
     for(const d of q.decisions){
       t.decisions[d.reason]=(t.decisions[d.reason]||0)+1;
       if(d.review)t.review[d.review.result]=(t.review[d.review.result]||0)+1;
     }
   }
 }
 for(const t of tracks){
   const r=t.raw;
   t.rawCER=(r.wrong+r.missed+r.extra)/r.n;
   t.textCER=t.finalErrors/r.n;
 }
 return {diagnosticOnly:rates.some(q=>q.mixed),rates,tracks};
}
if(require.main===module){
 try{
   const paths=process.argv.slice(2),mixed=paths[0]==='--include-mixed';
   if(mixed)paths.shift();
   if(!paths.length)throw Error();
   const logs=paths.map(path=>JSON.parse(fs.readFileSync(path,'utf8').replace(/^\uFEFF/,'')));
   console.log(JSON.stringify(evaluate(logs,mixed),null,2));
 }catch{
   console.error('Usage: node src/compare-v500.cjs [--include-mixed] <complete paper trial.json> [more trials ...]');
   process.exitCode=1;
 }
}
module.exports={evaluate};
