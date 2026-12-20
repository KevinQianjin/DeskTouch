'use strict';
// Deterministic probe of ONLY the inter-frame path. The neural samples are
// deliberately identical, so a pass cannot come from synthetic key labels
// or from hand movement visible in two successive joint observations.
const B=require('./benchmark-v300.cjs'),R=require('./replay-v300.cjs');
const S=require('../app/paper'),Pose=require('../app/camera-pose'),F=require('../app/flow'),K=require('../app/key-engine');
function run(){
 const out={synthetic:true,sensorHz:30,anchorHz:10,framesPerTrial:18,width:640,height:360,positive:[],negative:[]};
 const {width:w,height:h}=out;
 for(const cx of [5,10]){
   const l=B.scenario({cx,cy:-20,cz:12.5,rate:30,target:'',noise:0,drop:0});
   const board=S.fit(l.frames[0].tags,l.aspect),hands=R.readHands(l.frames[0],board,false),pose=Pose.estimate(board);
   for(const test of ['dip','stationary','up','slide','flicker','pair','gap']){
     const r={cx,test,trials:0,events:0,without:0,right:0,held:0};
     for(let index=0;index<10;index++){
       if(index%5===0)continue;
       const hand=hands[index<5?0:1],j=index%5;
       const tips=[hand.points[4*j+4]];
       if(test==='pair')tips.push(hand.points[j===4?8:20]);
       const bank=new F.Bank(),base=new K.Engine(l.options),enhanced=new K.Engine(l.options);
       for(const pixels of [2,3,4,5]){
         r.trials++;
         base.reset();enhanced.reset();bank.reset();
         const all=[];
         for(let i=1;i<=18;i++){
           const t=i*1000/30;
           const pix=new Uint8Array(w*h).fill(175);
           const hit=i===8;
           for(const tip of tips){
             const x=Math.round(tip.x*w),y=Math.round(tip.y*h);
             const dx=hit&&test==='slide'?pixels:0;
             const dy=hit?(test==='up'?pixels:['dip','pair','gap'].includes(test)?-pixels:0):0;
             for(let row=y-11;row<=y+11;row++)for(let col=x-10;col<=x+10;col++){
               const z=col+row*w+index*13;
               pix[col+dx+(row+dy)*w]=(z*13+((z+12)*(z+31)%533)%101)%183+34+(test==='flicker'&&hit?26:0);
             }
           }
           if(test!=='gap'||i!==8)bank.add({seq:i,t,w,h,pix});
           if(i%3)continue;
           const flow=bank.measure(hands,t,i,board,pose)?.map(g=>g.out);
           const aux={paper:board,pad:{model:null,strength:100}};
           r.without+=base.update(hands,t,l.aspect,aux).events.length;
           const a=enhanced.update(hands,t,l.aspect,{...aux,flow});
           r.held+=a.diagnostics.filter(d=>d.reason==='boundary').length;
           all.push(...a.events);
         }
         r.events+=all.length;
         if(test==='dip'&&all.length===1&&all[0].id===K.homes[index]&&all[0].index===index&&
           Math.abs(all[0].contactTime-8000/30)<1)r.right++;
       }
     }
     out[test==='dip'?'positive':'negative'].push(r);
   }
 }
 return out;
}
if(require.main===module)console.log(JSON.stringify(run(),null,2));
module.exports={run};
