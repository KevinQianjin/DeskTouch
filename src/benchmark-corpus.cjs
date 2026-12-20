'use strict';
// Additional disjoint practice-panel corpus benchmark. Inputs are PROCEDURAL
// observations, not captured camera or microphone data. Both microphone lanes
// get exactly the same frames. They must not be counted as independent text.
const fs=require('node:fs'),A=require('../app/practice'),P=require('../app/precision');
const B=require('./benchmark-v300.cjs'),R=require('./replay-v300.cjs');
function silent(log){
 return {...log,mic:'off',frames:log.frames.map(f=>({...f,knocks:[]}))};
}
function evaluate(xy=false){
 const cameras=[{cx:8,cy:-12,cz:18,rate:30},{cx:-3,cy:-11,cz:16,rate:24}];
 const groups=['english','pinyin','random','digits'];
 const detail=[];
 const lanes=['v210','v400','practice','final'];
 const models=new Map();
 for(const [i,cam] of cameras.entries()){
   const opt={...cam,xy,bias:.29};
   models.set(i,[B.practice({...opt,audio:false}),B.practice({...opt,audio:true})]);
 }
 for(const [index,kind] of groups.entries()){
   const lines=A.lines(kind);
   for(const [line,target] of lines.entries()){
     const camera=(index+line)%cameras.length,seed=533008+index*27641+line*311;
     const log=B.scenario({...cameras[camera],audio:true,target,xy,bias:.29,seed});
     log.lesson=kind;log.line=line;log.decode=kind==='english';
     for(const audio of [true,false]){
       const profile=models.get(camera)[+audio],v=audio?log:silent(log);
       const fresh=R.compare(v),tuned=R.compare(v,{profile});
       const rows=[fresh.report.old,fresh.report.raw,tuned.report.raw,tuned.report.final].map(B.summarise);
       rows[3].top3=null;
       detail.push({kind,line,audio,camera,seed,defaultSamples:P.count(profile),rows});
     }
   }
 }
 const overall=[];
 for(const kind of groups)for(const audio of [true,false]){
   const sums=lanes.map(B.counts);
   for(const line of detail)if(line.kind===kind&&line.audio===audio)
     for(const [i,row] of line.rows.entries())B.add(sums[i],row);
   const rows=sums.map(B.summarise);rows.at(-1).top3=null;
   overall.push({kind,audio,rows});
 }
 return {synthetic:true,simulatedLandmarks:xy?'xy':'xyz',pairedMicrophone:true,cameras,bias:.29,lanes,overall,detail};
}
if(require.main===module){
 const out=evaluate(process.argv.includes('--xy'));
 for(const g of out.overall){
  console.log(g.kind,g.audio?'mic':'silent',g.rows[0].n,g.rows.map(x=>x.cer).join('% / ')+'%');
 }
 if(process.argv.includes('--report'))fs.writeFileSync(process.argv[process.argv.indexOf('--report')+1],JSON.stringify(out,null,2));
}
module.exports={silent,evaluate};
