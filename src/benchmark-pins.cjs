'use strict';
// Test the two-key drill separately. No held-out key, finger, or time
// annotation enters either inference engine. Includes failed drills.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const A=require('../app/practice'),K=require('../app/key-engine'),P=require('../app/precision');
const S=require('../app/paper'),B=require('./benchmark-v300.cjs'),R=require('./replay-v300.cjs');
const views=[{cx:3.6,cy:-11.2,cz:18,rate:30},{cx:12.4,cy:-9.6,cz:17,rate:24},{cx:-2.9,cy:-13,cz:20.5,rate:19}];
const pairs=['fg','hj','jk','mn','rf','fv'];
function train(id,options){
 const log=B.scenario({...options,target:id.repeat(6),drop:.012});
 const engine=new K.Engine(log.options,{}),lock=new S.Lock(),events=[];
 let board,last=-Infinity;
 for(const f of log.frames){
   board=lock.tick(f.tags,f.t,log.aspect);
   const hands=R.readHands(f,board,false);
   const a=engine.update(hands,f.t,log.aspect,{paper:board,source:'cpu',training:true,pad:{strength:100}});
   for(const e of a.events){
     // Same collection rules as a user pressing one requested key at
     // a time. No alignment by secret timestamps and no use of e.id.
     const target=K.byId[id];
     if(e.index%5===0||Math.max(Math.abs(e.point.x-target.x),Math.abs(e.point.y-target.y))>.78||f.t-last<175)continue;
     events.push({index:e.index,point:e.point});last=f.t;
     if(events.length===3)return {events,board};
   }
 }
 return {events,board};
}
function evaluate(){
 const trials=[],levels=[0,.32,.56,-.51];
 for(const [i,view] of views.entries())for(const [j,pair] of pairs.entries())for(const [k,bias] of levels.entries()){
   const seed=483104+1009*i+67*j+13*k,ids=[...pair];
   const calibration=ids.map((id,m)=>train(id,{...view,bias,seed:seed+63199*(m+1)}));
   const groups=calibration.map(a=>a.events);
   const previous=K.trainPair({},ids,groups.map(g=>g.map(r=>r.point)));
   const plan=A.pinPair(ids,groups,null,calibration[0].board,'cpu',100,{});
   const typed=[...'100011010110101001011100'].map(v=>ids[+v]).join('');
   const runs=[];
   for(const [lane,v,b,target] of [
     ['same',view,bias,typed],['other',view,bias,'qweasdzxcpoiuytbnklmrfgh'],
     ['changed',views[(i+1)%views.length],0,typed]]){
     const log=B.scenario({...v,bias:b,seed:seed+42000+runs.length*5360,target});
     log.lesson='random';log.decode=false;
     const basic=R.compare(log),global=previous.error?basic:R.compare({...log,offsets:previous.offsets});
     const scoped=plan.profile?R.compare(log,{profile:plan.profile}):basic;
     if(plan.profile)assert.equal(P.matches(plan.profile,scoped.board,'cpu',100),lane!=='changed');
     if(lane==='changed')assert.equal(scoped.actual,basic.actual);
     runs.push({lane,rows:[basic,global,scoped].map(q=>B.summarise(q.report.raw)),
       timed:[basic,global,scoped].map(q=>B.timeScore(q.events,log.truth).sums)});
   }
   trials.push({pair,seed,bias,view:i,collected:groups.map(g=>g.length),previous:!previous.error,
     accepted:plan.accepted||0,error:plan.error||'',runs});
 }
 const overall=['same','other','changed'].map((lane,l)=>{
   const rows=[0,1,2].map(a=>{
     const total=B.counts();
     for(const t of trials)B.add(total,t.runs[l].rows[a]);
     return B.summarise(total);
   });
   return {lane,rows};
 });
 return {synthetic:true,views,pairs,levels,lanes:['generic','legacyTwoKey','scopedTwoKey'],
   previous:trials.filter(t=>t.previous).length,applied:trials.filter(t=>t.accepted).length,overall,trials};
}
if(require.main===module){
 const args=process.argv.slice(2),result=evaluate();
 if(args.includes('--report'))fs.writeFileSync(args[args.indexOf('--report')+1],JSON.stringify(result,null,2),{flag:'wx'});
 if(args.includes('--verify'))assert.deepEqual(result,JSON.parse(fs.readFileSync(path.join(__dirname,'../validation/pins.json'),'utf8')));
 console.log('Applied V4.0',result.applied,'previous rule',result.previous,'of',result.trials.length);
 for(const c of result.overall)console.log(c.lane,c.rows[0].n,c.rows.map(v=>[v.wrong,v.near,v.missed,v.extra,v.cer].join('/')).join('    '));
}
module.exports={evaluate};
