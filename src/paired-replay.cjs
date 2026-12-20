'use strict';
// Deterministic paired stress test. Generated landmarks, no recordings.
// Each run is a new independent stroke.
const {Lab}=require('./oblique-fixture.cjs');
const Old=require('../app/key-engine-v92.js');
const K=require('../app/key-engine.js');
const {SheetRig}=require('./adjacent-fixture.cjs');
const T=require('../app/oblique.js');
function replay({rates=[18,30,60],near=[0,1,2,3,4],depths=[.6],sound=false}={}){
 const rows=[];
 for(const fps of rates)for(const sign of [1,-1]){
  const params={ray:[1.89*sign,0],depth:-.34,fps,sound};
  const tr=new Lab(params);tr.learn();tr.verify();
  if(!tr.q.allow)throw Error('fixture calibration did not pass');
  for(const same of [true,false])for(const n of near)for(const ratio of depths){
   const at=sign===1?0:1,from=same?at:1-at,expected='fg'[at];
   const s=new Lab(params),old=new SheetRig(Old,sound,fps);
   const update=s.sim.engine.update.bind(s.sim.engine);
   const hits=[],direct=[];
   s.sim.engine.update=(...args)=>{
     const a=old.engine.update(...args),b=update(...args);
     for(const [res,out] of [[a,direct],[b,hits]])for(const ev of res.events)out.push({t:args[1],id:ev.id});
     return b;
   };
   const opt={live:true,lens:tr.q.model};
   s.hold(from,0,380,opt);s.hold(from,1,220,opt);s.hold(at,.56,70,opt);
   s.depth=-.34*ratio;for(let i=0;i<n;i++)s.frame(at,.36,opt);
   s.depth=-.34;if(sound)s.frame(at,0,{...opt,knock:true,energy:.66});
   const last=s.hold(at,0,360,opt);
   if(!last.lensActive||T.idAt(last.tilt.point)!==expected)throw Error('bad final pose');
   const key=a=>a.map(k=>k.id).join('')||'MISS';
   rows.push({fps,from:'fg'[from],expected,near_frames:n,depth_ratio:ratio,mic:Number(sound),v092:key(direct),v100:key(hits),
     blocked:s.sim.rejected.includes('boundary')?1:0,
     added_ms:hits.length&&direct.length?Math.round(hits[0].t-direct[0].t):''});
  }
 }
 return rows;
}
if(require.main===module){
 const more=process.argv.includes('--extended');
 const rows=more?[false,true].flatMap(sound=>replay({rates:[15,18,30,60],near:[2,3,4,6,8],depths:[.25,.45,.75,1],sound})):replay();
 console.log(Object.keys(rows[0]).join(','));
 for(const row of rows)console.log(Object.values(row).join(','));
}
module.exports={replay};
