'use strict';
// Same frames, both engines, key truth used only after inference.
const B=require('./benchmark-v300.cjs'),V=require('./benchmark-v410.cjs'),R=require('./replay-v300.cjs');
// Stress only the ranker with a directional pad bias near shared edges.
// Fit on labelled examples, then change displacement, angle and noise.
// These are not classifier/trigger tests or evidence from a real camera.
function edges(){
 const P=require('../app/precision'),K=require('../app/key-engine');
 const board={paper:true},profile=P.empty(board);
 const pairs=['fg','hj','bn','rt'];
 for(const pair of pairs)for(const id of pair){
   const k=K.byId[id];
   for(let i=0;i<12;i++){
     const dir=i%2?-.9:.9,dx=.16*dir+.045*Math.sin(i*5+2),dy=.035*Math.cos(i);
     P.learn(profile,k,{index:k.finger,direction:[dir,0],point:{x:k.x+dx,y:k.y+dy},flex:dir*.4});
   }
 }
 const m=P.prepare(profile),tracks=[false,true].map(v=>({contactClock:v,n:0,correct:0,wrong:0,abstain:0,near:0}));
 for(const pair of pairs)for(const id of pair)for(let i=0;i<64;i++){
   const key=K.byId[id],dir=i%2?-.75:.75;
   const pt={x:key.x+(pair[0]===id?1:-1)*(.33+.096*Math.sin(7.12*i))+.155*dir+.055*Math.cos(i*1.35),
     y:key.y+.16*Math.sin(i*.85)};
   for(const row of tracks){
     const ctx=row.contactClock?{arc:dir*.36,risk:.065}:null;
     const list=P.rank(K.rank(board,key.finger,pt),K.byId,key.finger,pt,m,[dir,0],.08,null,{},true,null,null,ctx);
     row.n++;
     if(!P.confident(list,.08)&&(K.boundaryCheck(board,pt,key.finger,list,{},.08)||
       list[0].d>list[1].d&&list[0].prob<.70))row.abstain++;
     else if(list[0].id===id)row.correct++;
     else{row.wrong++;if(K.neighbours(id,list[0].id))row.near++;}
   }
 }
 return tracks;
}
function run(){
 const rows=[];
 for(const rate of [10,20,30]){
   for(const group of ['ordinary','fast','seams','hover']){
     const tracks=[false,true].map(contactClock=>({contactClock,raw:{n:0,ok:0,wrong:0,near:0,missed:0,extra:0},time:{},deviation:[],lag:[]}));
     for(const seed of [511,557,631,727]){
       const target=group==='hover'?'':group==='seams'?'fg gf hj jh rt tr yu uy vb bv nm mn er re ik ki':'sprint past the small purple fountain and turn left';
       const log=V.scenario({cx:seed%3===1?4:10,cy:-18,cz:13,rate,target,seed,noise:.8,fast:group==='fast',rest:!target,idle:'hover'});
       for(const track of tracks){
         const q=R.compare(log,{options:{contactClock:track.contactClock,sensitivity:3,contactGuard:true}});
         const a=B.timeScore(q.events,log.truth);
         for(const key in a.sums)track.time[key]=(track.time[key]||0)+a.sums[key];
         for(const key in track.raw)track.raw[key]+=q.report.raw[key];
         track.deviation.push(...a.deviations);track.lag.push(...a.durations);
       }
     }
     for(const q of tracks){
       const t=q.time,n=t.matched*2+t.extra+t.missed;
       q.f1=n?+(2*t.matched/n).toFixed(4):null;
       q.keyGivenMatch=t.matched?+(t.right/t.matched).toFixed(4):null;
       q.errorMs=B.quantiles(q.deviation);q.lagMs=B.quantiles(q.lag);
       delete q.lag;delete q.deviation;
     }
     rows.push({group,rate,tracks});
   }
 }
 return {synthetic:true,windowMs:80,rows,edges:edges()};
}
if(require.main===module)console.log(JSON.stringify(run(),null,2));
module.exports={run,edges};
