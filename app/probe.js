/* Time-boxed calibration. No cue, label, target or answer is passed into
   the keyboard engine. Labels are joined after a completed window only. */
(function(root,make){
 const api=make(typeof module!=='undefined'&&module.exports?require('./key-engine.js'):root.DeskKeys,
    typeof module!=='undefined'&&module.exports?require('./precision.js'):root.DeskPrecision);
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DeskProbe=api;
})(globalThis,function(K,P){
 'use strict';
 const period=1650,lead=2400,tail=360;
 const duration=12*period;
 function prompts(line=0,random=Math.random){
   const groups=['fgjhfgjhrv','rfvujmfgjh','fgjhrvumdk','sldkrufgjh'];
   const items=[...groups[line%groups.length]];
   for(let i=items.length-1;i;i--){
     const j=Math.floor(random()*(i+1));
     [items[i],items[j]]=[items[j],items[i]];
   }
   for(let i=1;i<items.length-1;i++)if(items[i]===items[i-1]){
     const j=items.findIndex((d,k)=>k>i&&d!==items[i]);
     if(j>i)[items[i],items[j]]=[items[j],items[i]];
   }
   items.splice(2+Math.floor(random()*3),0,'');
   items.splice(7+Math.floor(random()*3),0,'');
   return items;
 }
 const bucket=(start,t)=>Math.floor((t-start)/period);
 const current=(run,t)=>bucket(run.start,t);
 function create(start,line=0,random){
   const cues=prompts(line,random);
   return {cues,start:start+lead,end:start+lead+duration,observed:[],slots:cues.map(()=>({seen:0,ready:0})),last:-1};
 }
 // Independent observations, including rejected/weak motion. Never use the
 // expected key to choose the finger, time, or (x,y) of a potential tap.
 function observe(run,result,history,t){
   const bucketId=current(run,t),slot=run.slots[bucketId];
   if(slot){slot.seen++;if(result.sides.some(q=>q?.reason==='ready'))slot.ready++;}
   for(let j=0;j<10;j++){
     const series=history[j],k=series.length-2;
     const a=series[k-1],b=series[k],c=series[k+1];
     if(!a||!b||!c||b.tilt||c.t!==t||b.t<run.start||b.t>=run.end||c.t-a.t>325||
        b.palmShift>.5||c.palmShift>.5)continue;
     const f=P.features(series,k);
     if(!f)continue;
     const delta=Math.hypot(b.x-a.x,b.y-a.y);
     const flex=Math.abs(b.arc-a.arc)+Math.max(0,b.z-a.z);
     const power=Math.min(.25,delta)*.6+Math.min(.27,flex)+b.localEnergy*.38+Math.max(0,b.normal||0)*.31;
     if(power<.115||delta>1.35||b.ascending||b.planar&&b.localEnergy<.2||
        b.localEnergy<.06&&flex<.06)continue;
     const point={x:b.point.x,y:b.point.y};
     const cs=K.rank(result.board,j,point,{},'',false);
     if(!cs.length)continue;
     const d=P.describe(series,b,b,history,j);
     run.observed.push({point,index:j,id:cs[0].id,candidates:cs,method:'review',t:b.t,strength:power,...d});
   }
 }
 function finish(run,events,weak,clock){
   const completed=Math.min(run.cues.length,Math.max(0,Math.floor((clock-run.start)/period)));
   const proposed=[],slots=[],reasons={},negatives=[];
   let sent=0,one=0,correct=0,top3=0,expected=0,extra=0,idle=0;
   for(let i=0;i<completed;i++){
     const goal=run.cues[i],start=run.start+period*i;
     const within=e=>e.t>=start&&e.t<start+period;
     const actual=events.filter(within),choices=weak.filter(within).filter(e=>e.id&&e.index!=null&&e.point);
     const motion=run.observed.filter(within).sort((a,b)=>b.strength-a.strength);
     const best=motion[0];
     const clean=best&&best.strength>.154&&best.t>start+110&&best.t<start+period-65&&
       !motion.slice(1).some(m=>m.strength>best.strength*.79&&(m.index!==best.index||Math.abs(m.t-best.t)>160));
     const obs=run.slots[i];
     const record=actual.length===1?actual[0]:!actual.length&&choices.length===1?choices[0]:
        !actual.length&&!choices.length&&clean?best:null;
     let reason;
     if(!goal){
       idle+=actual.length;
       reason=actual.length?'idleFalse':'idleOk';
       if(best?.features)negatives.push(best.features);
     }else{
       expected++;sent+=actual.length;extra+=Math.max(0,actual.length-1);
       if(actual.length===1){
         one++;
         if(record.id===goal)correct++;
         if(record.candidates?.slice(0,3).some(c=>c.id===goal))top3++;
         reason=record.id===goal?'right':K.neighbours(record.id,goal)?'near':'wrong';
       }else if(actual.length>1)reason='multiple';
       else if(choices.length)reason='boundary';
       else if(!obs.ready)reason='missing';
       else if(best)reason=clean?'weak':'unclear';
       else reason='quiet';
       const key=K.byId[goal];
       if(record?.point&&record.method!=='compensated'&&record.index%5!==0&&!record.unsettled&&
          Math.hypot(record.point.x-key.x,record.point.y-key.y)<.94&&Math.abs(record.point.y-key.y)<.91){
         const certain=reason==='right'&&record.candidates?.[0]?.d<.37;
         proposed.push({position:i,key:goal,event:record,review:!certain,checked:!!certain});
       }
     }
     reasons[reason]=(reasons[reason]||0)+1;
     slots.push({goal,seen:actual.map(e=>e.id),reason});
   }
   return {proposed,negatives,report:{slots,reasons,sent,one,correct,top3,expected,extra,idle,completed}};
 }
 return {create,current,finish,observe,prompts,period,tail};
});
