/* DeskTouch 5.0. Milliseconds on the capture clock, distances in key pitches.
 * State is local to an engine. No keyboard labels or prompt are inputs. */
(function(root,make){
  const api=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DeskContact=api;
})(globalThis,function(){
  'use strict';
  const clip=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
  const finite=Number.isFinite,dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const quant=(a,p)=>a.slice().sort((x,y)=>x-y)[Math.ceil(a.length*p)-1];
  const mix=(a,b,t)=>a+(b-a)*t,at=(a,b,t)=>({x:mix(a.x,b.x,t),y:mix(a.y,b.y,t)});
  const logit=v=>1/(1+Math.exp(-clip(v,-7,7)));
  class Clock{
    constructor(){
      this.last=null;this.periods=[];this.dt=33;this.tail=33;
      this.cycles=Array.from({length:10},()=>({down:null,air:null,id:0}));
      this.sequence=0;
    }
    tick(t){
      const dt=t-this.last;
      if(this.last!==null&&dt>=7&&dt<=235){
        this.periods.push(dt);
        if(this.periods.length>16)this.periods.shift();
        this.dt=quant(this.periods,.5);this.tail=quant(this.periods,.85);
      }
      this.last=t;
    }
    window(signal,now){
      const jitter=clip(this.tail-this.dt,0,72);
      const wait=Math.round(clip(1.65*this.dt+.49*jitter+15,75,222));
      const observed=clip(now-signal,0,201);
      // Two distinct clocks: age since observation and age since queueing.
      // Bound the total time even when the first detection itself was late.
      return {wait,life:Math.round(clip(observed+wait+6,163,395)),cadence:Math.round(this.dt)};
    }
    arm(i,b,lat,jitter){
      const c=this.cycles[i];
      if(!c.down)return false;
      const z=Math.max(.045,jitter*2.55),y=Math.max(.055,jitter*2.9);
      const dz=c.down.z-b.z,dy=c.down.y-b.y;
      const clear=b.opticalLift||b.rearmed||dz>z*1.55||dy>y*1.7&&dz>-.008||
        b.normal<-.105&&b.plane<.25||dist(b.point,c.down.point)>.52;
      if(clear||dz>z&&dy>y*.55||dy>y&&dz>z*.4||
          c.since!=null&&b.t>c.since&&(dy>y||dz>z)){
        c.air=b.t;c.down=null;c.since=null;return true;
      }
      if(dy>y||dz>z)c.since??=b.t;
      else c.since=null;
      return !lat;
    }
    consume(r,hit,last,held){
      const c=this.cycles[r.index];
      c.id=++this.sequence;r.cycle=c.id;c.time=r.signalTime;c.at=r.t;c.since=null;
      c.down=held?{z:hit.z,y:hit.y,point:r.point}:null;
      c.air=held?null:last?.t;
      c.pulse=r.peakTime;c.location=r.point;
    }
    repeated(i,r){
      const c=this.cycles[i],t=r.flow?.t??r.signal.t;
      if(!c.id||t-c.time>255)return false;
      if(t<=c.time+38||r.flow&&Math.abs(r.flow.t-c.pulse)<57)return true;
      if(r.burst||r.signal.rearmed||c.air!=null&&c.air<t&&c.air>c.time)return false;
      return t-c.time<Math.min(144,Math.max(76,this.dt*1.25))&&dist(c.location,r.point||r.hit.point)<.44;
    }
  }
  function peak(flow,a,b){
    const p=flow?.peak;
    if(!p||!a||!b||!flow.rebound||flow.quality<.68||!finite(p.t+p.dx+p.dy)||
      p.t<=a.t||p.t>b.t||Math.abs(p.t-flow.t)>28||Math.hypot(p.dx-flow.dx,p.dy-flow.dy)>.064||
      Math.hypot(p.dx,p.dy)>.79)return flow;
    return {...flow,t:p.t,dx:p.dx,dy:p.dy};
  }
  function reconstruct(hit,seq){
    // A displacement is relative to the latest observed tip. Transport the
    // pad offset to the optical stop. Never interpolate across missing hands.
    const b=hit.signal,k=seq.indexOf(b),a=seq[k-1],c=seq[k+1];
    if(!a||!b||b.t-a.t>204||b.t<=a.t)return null;
    const dt=b.t-a.t,flow=hit.flow;
    const speed=dist(a.point,b.point)*33/dt;
    const m={dt,speed,t:b.t,point:b.point,stopped:!!c&&(c.normal<.04||c.z<b.z-.024),optical:false,
      trust:0,uncertainty:clip((dt-48)/160,0,.65),shift:0,normal:b.normal,plane:b.plane,signal:b};
    if(!flow)return m;
    const u=(flow.t-a.t)/dt;
    if(u<0||u>1||!finite(u)||!finite(flow.dx+flow.dy))return null;
    const trust=clip((flow.quality-.48)*1.65+.18*(flow.rebound?1:0)-.6*flow.cross);
    const stop={x:b.point.x+flow.dx,y:b.point.y+flow.dy};
    let point=stop;
    if(a.tip&&b.tip&&dist(b.tip,a.tip)<1.55){
      const old={x:a.point.x-a.tip.x,y:a.point.y-a.tip.y};
      const next={x:b.point.x-b.tip.x,y:b.point.y-b.tip.y};
      if(dist(old,next)<.45){
        const w=clip((1-u)*trust,0,.85);
        point={x:stop.x+clip(w*(old.x-next.x),-.115,.115),y:stop.y+clip(w*(old.y-next.y),-.14,.14)};
      }
    }
    const brake=flow.rebound||flow.after<.024&&flow.along>.14;
    const clean=trust>=.41&&brake&&flow.energy>.165&&flow.cross<.12;
    const signal={...b,t:flow.t,point,localEnergy:mix(b.localEnergy,flow.energy,trust*.72),
      palmShift:(b.palmShift||0)*Math.max(.5,u),normal:clean?Math.max(b.normal||0,flow.along*trust*.64):b.normal,
      plane:clean?Math.min(b.plane??1,flow.cross+.08):b.plane};
    for(const v of ['z','tipDepth','arc','flexion','reach','clearance','otherPeak'])
      if(finite(a[v])&&finite(b[v]))signal[v]=mix(a[v],b[v],u);
    if(clean&&flow.rebound)signal.ascending=false;
    return {...m,point,signal,t:flow.t,optical:true,reliable:clean&&flow.rebound&&trust>.68&&b.overlap>=3&&b.normal>-.06&&b.plane<.33,trust,stopped:brake,normal:signal.normal,
      plane:signal.plane,shift:dist(point,stop),uncertainty:(1-trust)*.75};
  }
  function context(hit,seq,point){
    const b=hit.signal,k=seq.indexOf(b),a=seq[k-1],c=seq[k+1],m=hit.moment;
    if(!a||!m)return null;
    const timeRisk=clip((m.dt-45)/135)*clip(m.speed*2)*(.96-.65*m.trust);
    return {dt:m.dt,reach:b.reach,arc:clip((b.arc-a.arc)*3,-1,1),speed:m.speed,
      risk:timeRisk,quality:m.trust,print:b.print,after:c?.point,before:a.point,point};
  }
  // The patch peak can be the last elevated observation. In that case
  // use the *following* descent, never the rising edge alone. The estimate
  // is only valid for an isolated pulse with both quiet flanks.
  function bridged(seq,sensitivity,pose,backProject){
    if(seq.length<3||!pose?.valid||pose.weight<.45)return null;
    const [a,b,c]=seq.slice(-3),dt=c.t-b.t,pre=b.t-a.t;
    if(!b.tip||b.ray||b.tilt||c.tilt||!a.texture||!b.texture||!c.texture||
      !finite(b.clearance+c.clearance+b.tipDepth+c.tipDepth+a.tipDepth+b.normal+c.normal+b.plane+c.plane)||
      Math.min(dt,pre)<44||Math.max(dt,pre)>161||b.overlap<3||c.overlap<3||
      b.localEnergy<.34-.009*sensitivity||b.otherPeak>.125||b.localEnergy-b.otherPeak<.225||
      Math.max(a.localEnergy,c.localEnergy)>.132||b.palmShift>.145||c.palmShift>.15||
      Math.max(b.plane,c.plane)>1.85||c.clearance>.24||b.clearance>.79)return null;
    const drop=c.tipDepth-b.tipDepth,rise=a.tipDepth-b.tipDepth;
    const desc=drop>.12&&rise>.095&&b.normal<-.06&&c.normal>.108&&
      b.clearance-c.clearance>.09&&c.plane<Math.max(.38,drop*1.8);
    const bottom=b.normal>.095&&b.tipDepth-a.tipDepth>.036&&b.clearance<.205&&
      c.normal<.038&&c.plane>.24&&b.plane>.24&&dist(a.point,c.point)<.35;
    if(!desc&&!bottom)return null;
    const height=desc?clip(Math.min(b.clearance,.56*drop+.44*rise),0,.68):0;
    const point=backProject(pose,b.point,height);
    if(dist(b.point,point)>1.18||desc&&dist(point,c.point)>.87)return null;
    const time=b.t+(desc?clip(dt*.34,15,40):0);
    return {hit:b,signal:b,point,bridge:time,short:true,sparse:true,normalImpact:true,
      strength:clip(.218+b.localEnergy*.36,.29,.52),departing:true};
  }
  // Limited additional proposal for a well-isolated stop during a long gap.
  // A tracked approach AND a recovery are mandatory. No dwell/hover repeats.
  function shortStop(seq,sensitivity){
    if(seq.length<3)return null;
    const [a,b,c]=seq.slice(-3);
    if(!finite(b.reach+c.reach+b.normal+c.normal)||b.ray||b.tilt||
      Math.max(b.t-a.t,c.t-b.t)<78||Math.max(b.t-a.t,c.t-b.t)>193||
      b.palmShift>.16||c.palmShift>.24||b.overlap<2||b.clearance>1.45||
      b.normal<.123-.004*sensitivity||b.plane>.26||b.normal<b.plane*.91||
      b.localEnergy<.165||b.localEnergy<(b.otherPeak||0)+.035||
      b.tipDepth-a.tipDepth<.105||Math.abs(b.point.x-a.point.x)>.36||
      dist(b.point,c.point)>.85||!(c.normal<-.065&&c.tipDepth<b.tipDepth-.072))return null;
    return {signal:b,hit:b,short:true,sparse:true,normalImpact:true,departing:true,
      strength:clip(.16+.36*b.localEnergy+.38*b.normal,.225,.66),isolated:true};
  }
  // Fold sensor evidence into one bounded score BEFORE inter-finger arbitration.
  // Timing and physical conflicts remain hard gates. The score is not a key prior.
  function fuse(r,personal,tcn,model=.5){
    const h=r.moment,e=r.evidence,s=h?.signal||r.signal;
    if(!e||!h)return null;
    const vertical=clip(((s.normal||0)-.25*(s.plane||0))/.29);
    const lead=clip((s.localEnergy-(s.otherPeak||0))/.35,-1,1);
    const carried=clip(((s.palmShift||0)-.14)/.38);
    const v=-2.58+2*clip(r.strength)+1.65*clip(e.power)+.72*vertical+
      .56*lead+.36*(h.stopped?1:0)+.70*h.trust+.45*(e.rebound?1:0)+
      .66*(personal-.5)+.55*(tcn>0?tcn-.5:0)+.84*(model-.5)-.78*carried;
    return logit(v);
  }
  function weakStop(r,dt){
    const e=r.evidence,h=r.moment;
    if(!e||!h||e.thumb||r.burst||e.rebound||dt<52||!finite(r.confidence))return false;
    // With a long inter-frame interval a whole-hand adjustment can look
    // like several short taps. Require a real lead or an independent stop.
    return r.strength<.36&&(!e.dominant||e.energy<.16&&r.confidence<.51)&&!e.decisive&&
      !(e.nearBottom&&e.dominant||h.reliable);
  }
  function fingerWins(a,b){
    if(!a?.moment||!b?.moment)return false;
    const u=a.moment,v=b.moment;
    return a.confidence>.66&&a.confidence-b.confidence>.18&&
      (u.stopped||u.trust>.48)&&u.signal.localEnergy>=v.signal.localEnergy+.045;
  }
  function review(item,last,prev,clock,anchor,recent){
    if(!item.window)return '';
    if(item.anchor!==anchor||!last||!prev)return 'lost';
    if(recent>item.t+40)return 'superseded';
    if(last.t-item.signalTime>item.window.life)return 'signalTimeout';
    if(last.t-prev.t>204||prev.t<item.signalTime)return 'gap';
    if(last.rearmed||last.opticalDown&&last.t-item.t>100)return 'newStroke';
    if(last.z<item.bottom.z-.067||last.normal<-.14)return 'lifted';
    if(dist(item.point,last.point)>.29||dist(prev.point,last.point)>.155)return 'moved';
    return '';
  }
  // Three temporal kernels (current level, change, curvature) over
  // normal motion, planar slip, co-motion, palm, cadence, energy and arc.
  // Inputs are causal so a queued release cannot change a training label.
  function vector(seq,i){
    if(i<3||!seq[i])return null;
    const rows=[];
    for(let k=i-2;k<=i;k++){
      const b=seq[k],a=seq[k-1],dt=b.t-a.t;
      if(dt<7||dt>205||!finite(b.normal+b.plane+b.reach))return null;
      const scale=clip(50/dt,.42,1.6);
      rows.push([b.normal*scale*3,b.plane*scale*2,(b.otherPeak||0)*2,
        (b.palmShift||0)*2,dt/150,b.localEnergy*2,(b.arc-a.arc)*3*scale].map(v=>clip(v||0,-1,1)));
    }
    const [a,b,c]=rows;
    return [...c,...c.map((v,j)=>(v-b[j])*.5),...c.map((v,j)=>(v+a[j]-2*b[j])*.25)].map(v=>Math.round(v*1000)/1000);
  }
  function pairs(data){
    return Array.isArray(data)?data.slice(-128).filter(row=>Array.isArray(row)&&row.length===2&&
      row.every(r=>Array.isArray(r)&&r.length===21&&r.every(x=>finite(x)&&Math.abs(x)<=1)))
      .map(row=>row.map(r=>r.slice())):[];
  }
  function train(data){
    const all=pairs(data);
    if(all.length<20)return null;
    const fit=rows=>{
      const w=Array(21).fill(0);
      for(let pass=0;pass<24;pass++)for(const [p,n] of rows){
        const d=p.map((x,j)=>x-n[j]),g=1-logit(d.reduce((s,x,j)=>s+x*w[j],0));
        for(let j=0;j<w.length;j++)w[j]=w[j]*.998+.045*g*d[j];
      }
      return r=>r?logit(r.reduce((s,x,j)=>s+x*w[j],0)):.5;
    };
    const split=Math.floor(all.length*.75),test=all.slice(split),probe=fit(all.slice(0,split));
    if(test.filter(([p,n])=>probe(p)>probe(n)+.025).length<Math.ceil(test.length*.75))return null;
    return fit(all);
  }
  return {vector,pairs,train,Clock,peak,reconstruct,context,bridged,shortStop,fuse,weakStop,fingerWins,review};
});
