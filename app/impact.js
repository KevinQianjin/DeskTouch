/* V4.1: screen for motion that cannot be attributed to a distinct press.
 * Only sensor evidence enters here. No prompt, text, key sequence or user ID.
 * All distances are key pitches unless specified otherwise. */
(function(root,create){
  const api=create();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DeskImpact=api;
})(globalThis,function(){
  'use strict';
  const limit=(x,min=0,max=1)=>Math.min(max,Math.max(min,x));
  // Single-finger reaches remain valid if the hand has a measured stop,
  // rather than a path that just intersects an outside column.
  function evidenceOfSolo(s,flow){
    return (s.normal>.18&&s.localEnergy>.23||flow?.rebound&&flow.quality>.74)
      &&(s.palmShift||0)<.24&&s.plane<.29;
  }
  function assess(hit,series,index,sensitivity=0){
    const s=hit.moment?.reliable?hit.moment.signal:hit.signal,k=series.indexOf(hit.signal),p=series[k-1],n=series[k+1];
    if(!p||!Number.isFinite(s.reach)||!Number.isFinite(s.clearance))return null;
    const flow=hit.flow;
    const energy=s.localEnergy||0,rival=s.otherPeak||0;
    const rebound=!!(flow?.rebound&&flow.quality>=.61&&flow.strength>=.4);
    const thumb=index%5===0,normal=s.normal||0,travel=s.plane||0;
    const returning=normal<-.07||s.ascending;
    const projection=p.point.y-s.point.y;
    const nearBottom=projection>.32&&Math.abs(s.point.x-p.point.x)<.34&&normal>.080;
    const movingAway=projection<-.16&&normal<.09;
    const stopped=hit.moment?.reliable?hit.moment.stopped:!!n&&(n.normal<.032||n.tipDepth<s.tipDepth-.084||n.z<s.z-.036);
    const decisive=normal>.18&&normal>travel*.62&&energy>.19;
    const sparse=!!(hit.sparse||hit.personalPulse);
    const extension=limit((s.reach-.30)/.45);
    // Hand landmarks are relative, so no absolute z is interpreted as height.
    // A short index finger can legitimately trail the middle finger.
    const clear=thumb?0:limit((s.clearance-.8)/1.5);
    const drag=limit(((s.palmShift||0)-.22)/.44);
    const accompanied=limit((rival-energy+.03)/.34);
    const down=limit((normal+.04)/.30);
    const power=.27*limit((energy-.04)/.40)+.22*down+
      .20*limit((hit.strength-.17)/.40)+.11*extension+.10*(stopped?1:0)+
      .11*(rebound?1:0)+.10*(sparse?1:0)-.20*drag-.14*accompanied-.18*clear;
    const floor=.39-.009*limit(sensitivity,-5,5);
    let reason='';
    if(!thumb){
      if(s.overlap<2&&!evidenceOfSolo(s,flow))reason='carried';
      else if((returning&&(!rebound||normal<-.11)||movingAway&&!rebound)&&!sparse)reason='lifting';
      else if(energy<.06&&rival>.16&&!decisive)reason='carried';
      else if(!rebound&&travel>.32&&normal<travel*.37&&!stopped)reason='sliding';
      else if(!sparse&&!decisive&&power<floor&&!(nearBottom&&energy>.23)&&
         !(rebound&&normal>.045&&energy>=.09&&rival<.07&&clear<.55))reason='uncertain';
    }else if(!decisive&&power<floor-.055)reason='uncertain';
    return {nearBottom,power,reason,decisive,rebound,returning,stopped,thumb,sparse,energy,dominant:energy>=rival+.05};
  }
  // A new descent after a release is sufficient for real repeated letters.
  // The same optical and landmark pulse cannot start a new contact cycle.
  function conflict(hit,prev,series,index,time){
    const e=hit.evidence;
    if(!e||!prev)return '';
    const gap=time-prev.time;
    if(gap<0||gap>280||Math.floor(index/5)!==Math.floor(prev.index/5))return '';
    const s=hit.signal;
    if(index!==prev.index){
      const secondary=!e.dominant&&(s.otherPeak||0)>.19&&!e.decisive;
      return gap<145&&secondary?'carried':'';
    }
    const lift=series.some(x=>x.t>prev.sample&&x.t<s.t&&
      (x.normal<-.07||x.z<prev.z-.057||x.tipDepth<prev.depth-.10));
    if(e.thumb&&gap<280&&Math.abs(s.point.x-prev.x)<.65&&
       !(lift&&e.decisive&&e.stopped&&e.dominant))return 'echo';
    const newStroke=lift&&(e.decisive||e.rebound||s.rearmed||s.normal>.092)||
      hit.burst||e.rebound&&gap>=145&&prev.rebound&&e.dominant;
    if(newStroke)return '';
    const close=Math.hypot(s.point.x-prev.x,s.point.y-prev.y)<.6;
    return gap<156||close&&(gap<(e.thumb?265:215))?'echo':'';
  }
  // Keep deliberate non-thumb Space possible, but never allow a sweep
  // across the wide bottom key to outrank an isolated letter by area alone.
  function special(hit,id,point,dist){
    const e=hit.evidence;
    if(!e||id.length===1||e.thumb)return false;
    if(id==='Space')return !((e.decisive||e.rebound&&e.stopped)&&e.dominant&&
      hit.signal.reach>.48&&e.energy>.20&&point.y>1.66&&point.y<2.34&&
      (hit.signal.palmShift||0)<.29);
    return !(e.power>.57&&dist<.36&&e.energy>.18&&e.dominant&&!e.returning);
  }
  // Remove only the component of side drift explained by a vertical
  // movement toward the camera. Require two distinct flanking measurements
  // on the same side of the seam and never move a press across that seam.
  function lateral(series,hit,point,candidates,pose,byId){
    const s=hit.signal,k=series.indexOf(s),a=series[k-1],c=series[k+1];
    if(!a||!c||!hit.evidence.nearBottom||!hit.evidence.stopped||hit.flow||
       pose?.weight<.5||s.t-a.t>168||c.t-s.t>168||c.point.y<point.y+.1||
       candidates.length<2||Math.abs(point.y-pose.cy)<4)return null;
    const first=byId[candidates[0].id],second=byId[candidates[1].id];
    if(first.id.length!==1||second.id.length!==1||first.y!==second.y||
       first.w!==1||second.w!==1||Math.abs(first.x-second.x)>1.01||
       Math.abs(point.y-first.y)>.36||Math.abs(point.x-first.x)<.35||
       Math.abs(point.x-first.x)>.49)return null;
    const slope=(point.x-pose.cx)/(point.y-pose.cy);
    const at=v=>v.point.x-(v.point.y-point.y)*slope;
    const left=at(a),right=at(c);
    if(Math.abs(left-right)>.225||Math.abs(left-first.x)>.445||Math.abs(right-first.x)>.445)return null;
    const x=.5*point.x+.25*(left+right);
    if(Math.abs(x-point.x)>.105||Math.abs(x-first.x)>=Math.abs(point.x-first.x))return null;
    return {x,y:point.y};
  }
  // At low landmark rates the previous 90 ms review can expire before
  // there is another frame. Two measurements on the same side of a row
  // boundary can support a point if it has already slowed on the paper.
  function rowStop(series,hit,point,choices,byId){
    const s=hit.signal,a=series[series.indexOf(s)-1];
    if(hit.flow||!a||choices.length<2||s.t-a.t<55||s.t-a.t>174||
      s.normal<.055||s.localEnergy<.15||s.palmShift>.25||
      Math.abs(point.x-a.point.x)>.145||Math.abs(point.y-a.point.y)>.285)return null;
    const win=byId[choices[0].id],other=byId[choices[1].id];
    if(win.id.length!==1||other.id.length!==1||win.y===other.y||
      Math.abs(point.x-win.x)>.355||Math.abs(point.y-win.y)>.465||
      Math.abs(point.y-win.y)<.37||Math.abs(a.point.y-win.y)>.365)return null;
    return {x:point.x,y:point.y*.8+a.point.y*.2};
  }
  function remember(r,hit){
    return {time:r.t,index:r.index,sample:hit.t,x:r.point.x,y:r.point.y,z:hit.z,
      depth:hit.tipDepth,rebound:!!r.rebounded};
  }
  return {assess,conflict,special,lateral,rowStop,remember};
});
