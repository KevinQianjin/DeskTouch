'use strict';
// Reconstruct approximate metric joints from the *observed* synthetic rays
// and wrist-relative depth. No target labels, timing or event IDs supplied.
const B=require('./benchmark-v300.cjs'),R=require('./replay-v300.cjs'),Pose=require('../app/camera-pose');
function scenario(config){
 const o={f:.74,aspect:16/9,...config},camera=Pose.syntheticCamera(o),l=B.scenario(o);
 for(const frame of l.frames)for(const [n,h] of frame.hands.entries()){
   const z=Pose.project3D(camera,n?10.12:3.41,4.71,1.27).pz;
   const cloud=h.points.map(([x,y,d])=>{
     const depth=z*(1+d/o.f);
     return [(x-.5)*depth/o.f,(y-.5)*depth/o.f/o.aspect,depth];
   });
   h.world=cloud.map(p=>p.map((v,i)=>(v-cloud[0][i])*.01905));
 }
 return l;
}
function run(){
 const rows=[];
 for(const rate of [10,20,30]){
   for(const group of ['ordinary','fast','hover']){
     const results=[false,true].map(contactGuard=>({contactGuard,n:0,ok:0,missed:0,wrong:0,extra:0,near:0,matched:0,timedRight:0,events:0}));
     for(const seed of [17,47,83,109]){
       const target=group==='hover'?'':'mix five blue jugs with quick foxes and zip past green hills';
       const l=scenario({cx:seed<60?4:11,cy:-18,cz:13,rate,target,seed,noise:.8,fast:group==='fast',rest:!target,idle:'hover'});
       for(const result of results){
         const q=R.compare(l,{options:{contactGuard:result.contactGuard,sensitivity:3}});
         const m=B.timeScore(q.events,l.truth).sums;
         result.matched+=m.matched;result.timedRight+=m.right;result.events+=q.events.length;
         for(const field of ['n','ok','missed','wrong','extra','near'])result[field]+=q.report.raw[field];
       }
     }
     rows.push({rate,group,results});
   }
 }
 return {synthetic:true,approximateWorldJoints:true,rows};
}
if(require.main===module)console.log(JSON.stringify(run(),null,2));
module.exports={scenario,run};
