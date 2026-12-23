/* Independent contact phases in palm-normalised coordinates. Inspired by
   DeskType's lifecycle. The detector never reads requested keys or text. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.DeskStrike=api;
})(globalThis,function(){
  'use strict';
  const dist=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y);
  const clip=(x,a,b)=>Math.max(a,Math.min(b,x));
  class Finger {
    constructor(){this.reset();}
    reset(){
      this.phase='idle';this.bottom=null;this.peak=null;this.air=null;
      this.jitter=.013;this.consumed=-Infinity;this.lastContact=-Infinity;
    }
    consume(t){this.consumed=Math.max(this.consumed,t);}
    commit(sample){
      this.bottom=sample;this.lastContact=sample.t;this.phase='contact';
    }
    step(seq){
      const c=seq.at(-1),b=seq.at(-2);
      if(!b){this.reset();return;}
      const dt=c.t-b.t,dx=c.x-b.x,dy=c.y-b.y,dz=c.z-b.z;
      if(dt>155||dt<6){this.air=this.peak=null;this.phase='idle';return;}
      const travel=Math.hypot(dx,dy);
      if(travel<.065&&Math.abs(dz)<.045&&c.localEnergy<.12)
        this.jitter=clip(.92*this.jitter+.08*travel,.007,.041);
      const threshold=Math.max(.043,2.45*this.jitter);
      const lifted=this.bottom&&(this.bottom.z-c.z>.048||this.bottom.y-c.y>.065||
        dist(this.bottom.point,c.point)>.55);
      if(lifted||this.bottom&&c.opticalLift){this.phase='released';this.bottom=null;this.air=c;}
      if(c.opticalLift||!c.ray&&(dz<-.038||dy<-threshold&&dz<=.008)){
        if(c.opticalLift||!this.air||c.z<=this.air.z||c.t-this.air.t>180)this.air=c;
        if(!this.bottom)this.phase='raised';
      }
      if(this.air&&c.t-this.air.t>400)this.air=null;
      if(!this.bottom&&(dz>.027||dy>threshold&&dz>-.017)){
        this.peak=c;this.phase='descending';
      }
      if(this.peak===b&&!this.bottom&&seq.length>2){
        const a=seq.at(-3),move=dist(a,b);
        const verticalStop=b.y-a.y>.095&&b.z-a.z>.07&&Math.abs(dy)<.042&&Math.abs(dz)<.045&&travel<.16;
        if(travel<.54*move||dz<-.026||dy<-threshold||verticalStop){
          this.phase='bottom';
          b.turn=dz<-.026||dy<-threshold?'rebound':'hold';
        }
      }
      // Only label an actual return from a different height. This lets a
      // second strike arrive during the old fixed 130 ms holdoff.
      c.rearmed=!!this.air&&this.air.t>this.lastContact&&this.air.t<c.t&&
        (c.opticalDown||c.z-this.air.z>.061||c.y-this.air.y>.078&&c.z-this.air.z>.008);
      c.floor=threshold;
    }
    // Very short strokes, often visible mainly as DIP flex. Require a
    // confirmed stop, optical activity or a matched independent depth cue.
    seek(seq,sensitivity,travelling){
      if(seq.length<4)return null;
      const [p,a,b,c]=seq.slice(-4);
      if(b.t<=this.consumed||!b.turn||b.t-a.t>110||c.t-b.t>115||a.t-p.t>125)return null;
      if(travelling(seq,seq.length-2)||dist(a,b)>.29||dist(b,c)>.34)return null;
      const dy=b.y-a.y,dz=b.z-a.z,flex=Math.abs(b.arc-a.arc),move=dist(a,b);
      const depth=Number.isFinite(a.depth)&&Number.isFinite(b.depth)&&a.depth-b.depth>.13&&b.depth<.43;
      const settlesAcross=dy>.095&&dz>.07&&Math.abs(c.y-b.y)<.042&&dist(c,b)<.16&&b.localEnergy>.18;
      const stop=(settlesAcross||dist(c,b)<=Math.max(.046,.57*move))&&Math.abs(c.z-b.z)<.055;
      const flip=c.z-b.z<-.032&&c.y-b.y<-.016;
      if(!stop&&!flip)return null;
      const high=dz>.087&&flex>.014||dz>.13;
      const light=dy>Math.max(.041,b.floor||.045)&&dz>.028&&dy>Math.abs(b.x-a.x)*.61;
      if(!high&&!light&&!depth||dy<-.025||dz<-.01)return null;
      if(move<.022&&dz<.10||b.localEnergy<.095-.006*sensitivity&&!depth&&!(flip&&dz>.15))return null;
      if(dist(p,a)>.13&&!b.rearmed)return null;
      const strength=move*.9+Math.min(.22,dz*1.1)+Math.min(.08,flex)+b.localEnergy*.42+(depth?.06:0);
      if(strength<.178-.009*sensitivity)return null;
      return {signal:b,hit:b,strength:Math.max(.221,strength),short:true};
    }
  }
  function isDescent(series,sig){
    const i=series.indexOf(sig),p=series[i-1];if(!p)return false;
    return !!sig.vertical||!!sig.opticalDown||sig.z-p.z>.032||sig.y-p.y>.048&&sig.z-p.z>=-.01;
  }
  function independent(finger,r,seq){
    const s=r.signal;
    return s.t>finger.consumed&&isDescent(seq,s)&&
      (s.rearmed||s.localEnergy>.17&&r.strength>.31);
  }
  // A key may be resolved after a later key. Deliver both in impact order.
  class Queue {
    constructor(){this.items=[];}
    push(record,hold,now){
      this.items.push({record,at:now,seen:0,hold});
      this.items.sort((a,b)=>a.record.t-b.record.t||a.record.uid-b.record.uid);
    }
    release(now,refine,emit){
      for(const item of this.items){
        if(!item.hold||item.at>=now)continue;
        const age=now-item.at;
        const limit=item.record.window?.wait??90;
        const decision=age>limit?'queueTimeout':refine(item.record,++item.seen);
        if(decision==='lost')item.lost=true;
        if(decision||item.seen>=2||age>=limit){
          item.hold=false;item.ambiguous=decision!=='confirmed';
          if(item.record.window)item.record.review={age,seen:item.seen,result:decision||'uncertain'};
        }
      }
      while(this.items.length&&!this.items[0].hold)emit(this.items.shift());
    }
  }
  // Detect a fingertip passing across keys without slowing for a landing.
  // Preserve abrupt reversals, discrete acceleration and isolated impulses.
  function gliding(series,signal){
    const i=series.indexOf(signal),b=signal,a=series[i-1],p=series[i-2],c=series[i+1];
    if(!a||c&&c.t-b.t>92)return false;
    if(b.metricMotion&&b.normal<.055&&b.plane>.22&&(!c||c.normal<.075)&&b.localEnergy<.34)return true;
    if(b.palmShift>.105&&b.approach<1.24*b.palmShift&&b.localEnergy<.21&&a.localEnergy<.21)return true;
    if(b.ray&&b.palmShift>.071&&b.otherPeak>.13&&b.localEnergy<b.otherPeak+.13&&
       b.along<.39&&(b.along<.20||b.extension<.56*b.along||!c||c.approach>.10))return true;
    // A fast approach can overlap the previous frames of a real keystroke.
    // A strong, isolated distal extension and a subsequent stop or rebound
    // distinguish a landing from a broad arc above the sheet.
    if(b.ray&&c&&b.along>.087&&b.extension>.49*b.along&&b.transverse<.11&&
       b.palmShift<.088&&b.localEnergy>.135&&c.localEnergy<Math.min(.078,.4*b.localEnergy)&&
       (c.along<-.060||c.approach<.095))return false;
    if(!p||b.t-p.t>172)return false;
    const trail=series.slice(Math.max(0,i-2),i+2);
    const peak=Math.max(...trail.map(s=>s.localEnergy));
    // Broad displacement along the paper with very little movement toward
    // the page is a skim, even if a single optical patch changes abruptly.
    if(b.metricMotion&&Number.isFinite(b.normal)&&b.normal<.055&&b.plane>.058&&
      a.normal<.055&&(!c||c.normal<.065)&&peak<.19)return true;
    if(b.metricMotion&&b.normal<-.060&&a.normal<.035&&peak<.19)return true;
    if(p.approach>.19&&a.approach>.16&&b.approach>.16&&Math.min(p.along,a.along,b.along)>.08&&
      b.approach<1.45*a.approach&&c?.approach>.16&&b.localEnergy<=a.localEnergy+.05)return true;
    const moving=trail.filter(s=>(s.approach??s.plane)>.086);
    if(p.along<-.085&&a.along>0&&b.along>0||a.along<-.07&&b.along>0||
      b.along>.37&&b.along>2.2*a.approach&&c&&c.approach<.36*b.approach)return false;
    if(p.along>.14&&a.along>.14&&c?.approach>.14&&
      Math.min(b.localEnergy,a.localEnergy,p.localEnergy)>.13&&b.localEnergy<=a.localEnergy+.07)return true;
    const forward=c&&a.approach>.19&&b.approach>.19&&c.approach>.16&&
      Math.min(a.along,b.along,c.along)>.04;
    if(forward&&peak<.48)return true;
    if(moving.length<3||moving.filter(s=>s.localEnergy>.055).length<3)return false;
    const accel=peak-Math.min(...moving.map(s=>s.localEnergy));
    if(accel>.22&&peak>.30)return false;
    return true;
  }
  // RTMPose has no measured z. In a calibrated oblique view a falling
  // finger projects toward the optical centre projected on the desk.
  // Compare that motion to its PIP, palm and transverse displacement. Values
  // are projected key pitches, not a reconstructed metric height.
  function observe2D(a,b,pose){
    if(!a||!b.ray||!a.ray||b.t-a.t>130||!pose?.valid)return;
    const vx=pose.cx-b.ray.x,vy=pose.cy-b.ray.y,len=Math.hypot(vx,vy);
    if(!Number.isFinite(len)||len<.01)return;
    const ux=vx/len,uy=vy/len;
    const dx=(b.ray.x-a.ray.x)-(b.palm.x-a.palm.x),dy=(b.ray.y-a.ray.y)-(b.palm.y-a.palm.y);
    const ex=(b.ray.x-a.ray.x)-(b.hinge.x-a.hinge.x),ey=(b.ray.y-a.ray.y)-(b.hinge.y-a.hinge.y);
    b.palmShift=Math.hypot(b.palm.x-a.palm.x,b.palm.y-a.palm.y);
    b.along=dx*ux+dy*uy;b.transverse=Math.abs(dx*uy-dy*ux);
    b.extension=ex*ux+ey*uy;b.slope=Math.min(2.4,len/pose.cz);
    b.approach=Math.hypot(dx,dy);
    b.opticalLift=b.along<-.053&&b.transverse<Math.max(.12,-b.along*.75)&&b.extension<-.022;
    b.opticalDown=b.along>.065&&b.transverse<Math.max(.11,b.along*.82)&&b.extension>.032;
  }
  function projectedImpact(series,when,mic,sensitivity){
    if(series.length<4||!series.at(-1).ray)return null;
    const sens=clip(sensitivity,-5,5);
    let best=null;
    for(let i=mic?2:series.length-2;i<series.length-1;i++){
      const a=series[i-1],b=series[i],c=series[i+1];
      if(!Number.isFinite(b.along)||!Number.isFinite(c.along)||b.t-a.t<6||c.t-b.t<6||
         b.t-a.t>111||c.t-b.t>110||mic&&Math.abs(b.t-when)>74)continue;
      if(b.opticalLift||b.along<-.036||b.approach>Math.min(1.64,b.slope*1.1+.23))continue;
      const joined=a.opticalDown&&a.transverse<.19&&a.t>=b.t-74&&b.along>.015;
      const along=b.along+(joined?a.along:0),extension=b.extension+(joined?a.extension:0);
      const across=b.transverse+(joined?a.transverse:0);
      const peak=Math.max(b.localEnergy,joined?a.localEnergy*.9:0);
      const contrast=Math.abs(b.arc-a.arc);
      const support=mic&&Math.abs(b.t-when)<52;
      const distinct=along>.057&&extension>Math.max(.022,along*.21)&&across<Math.max(.080,along*.70);
      const steep=b.slope<.37&&b.approach<.24&&b.approach>.032&&
        (extension>.020||contrast>.034)&&peak>(support?.142:.26);
      if(!distinct&&!steep)continue;
      if(peak<(support?.081:.136)-sens*.007)continue;
      const common=Math.max(0,b.otherEnergy||0,joined?a.otherEnergy||0:0);
      if(peak<common+(support?.035:.073)&&along<.26)continue;
      if(b.palmShift>.062&&peak<common+.10&&along<2.2*b.palmShift)continue;
      if(!support&&peak<.23&&along<.105&&b.slope>.62)continue;
      if(c.along>Math.max(.043,.41*along)&&c.approach>.064||
         c.approach>Math.max(.19,along*.87)&&c.localEnergy>.135)continue;
      if(!support&&along<.13&&!steep&&peak<.174-.008*sens)continue;
      const power=.18+Math.min(.49,peak*.64)+Math.min(.24,Math.max(0,extension)*.77)+
        (support?.05:0)-Math.min(.12,across*.41);
      if(!best||power>best.strength)best={hit:b,signal:b,strength:power,projected:true,short:true,
        departing:c.approach>.10||c.along<-.065};
    }
    return best;
  }
  // The camera can miss the entire lift between two rapid taps by the
  // same finger. Require a new isolated optical impulse, a spatial change
  // following the first press and a distinct brake. Neither a click,
  // brightness change, held finger nor a lateral pass is sufficient alone.
  function repeatImpact(series,when,mic,last,sensitivity){
    if(!Number.isFinite(last)||series.length<3)return null;
    const sensitivityStep=.006*clip(sensitivity,-5,5);
    let best=null;
    for(let i=mic?1:series.length-2;i<series.length-1;i++){
      const b=series[i],a=series[i-1],p=series[i-2],c=series[i+1],gap=b.t-last;
      if(gap<89||gap>213||a.t-last<29||c.t-b.t>78||b.t-a.t>84||
         b.t-a.t<9||c.t-b.t<9||mic&&Math.abs(b.t-when)>58)continue;
      const level=b.localEnergy;
      if(level<(mic?.22:.35)-sensitivityStep||b.otherPeak==null||level<b.otherPeak+.125||
        level<Math.max(a.localEnergy,c.localEnergy)+.14||b.palmShift>.11||c.palmShift>.12)continue;
      const step=dist(a.point,b.point),prior=p?dist(p.point,a.point):0;
      const movement=Math.max(step,prior*.7);
      if(movement<(mic?.115:.26)||movement>1.38||dist(b.point,c.point)>Math.min(.15,.42*movement)||
        dist(b,c)>Math.max(.08,dist(a,b)*.45)||c.localEnergy>.14)continue;
      if(b.ascending||b.opticalLift||b.normal<-.08)continue;
      // With no acoustic evidence, insist that the hand is steady and
      // the path ends well inside a key before accepting an unseen lift.
      if(!mic&&(!p||p.t<last-15||a.localEnergy>.115||level<.40&&movement<.46))continue;
      const strength=.20+level*.44+(mic?.065:0);
      if(!best||strength>best.strength)best={hit:b,signal:b,strength,short:true,burst:true,departing:true};
    }
    return best;
  }
  // Sparse metric/relative-depth experiments can skip frames. Compare only
  // observations in the same trajectory. No synthetic z at unmatched times.
  function depthImpact(series){
    if(series.length<4)return null;
    const [a,b,c]=series.slice(-3);
    const current=Number.isFinite(b.depth)?b:c;
    if(!Number.isFinite(current.depth)||current.depth>.41||c.t-b.t>80||b.t-a.t>85||
       b.localEnergy<.10||dist(a.point,b.point)>.37||dist(b.point,c.point)>.18||b.ascending||b.planar)return null;
    let before=null;
    for(let k=series.length-3;k>=0;k--){
      const p=series[k];
      if(current.t-p.t>119)break;
      if(Number.isFinite(p.depth)){before=p;break;}
    }
    if(!before||before.depth-current.depth<.17||dist(before.point,b.point)>.53||
       current===c&&dist(b.point,c.point)>.13)return null;
    const fall=dist(a,b);
    if(fall<.032||fall>.32||dist(b,c)>Math.max(.036,fall*.68)||Math.abs(b.x-a.x)>.125)return null;
    return {signal:b,hit:b,short:true,depth:true,
      strength:.22+Math.min(.16,fall)+.22*b.localEnergy+.15*Math.min(.68,before.depth-current.depth)};
  }
  function faint(a,b,c){
    if(b.t-a.t>88||c.t-b.t>78||!Number.isFinite(b.localEnergy)||b.localEnergy<.108||
       b.tilt||b.planar||b.ascending||dist(a.point,b.point)>.20||dist(b.point,c.point)>.19)return 0;
    const descent=b.normal??b.z-a.z,stop=c.normal??c.z-b.z;
    if(descent<.070||descent>.30||Math.abs(b.x-a.x)>.11||stop>.023||b.plane>.12||
       Math.abs(c.z-b.z)>.22||b.localEnergy+.02<c.localEnergy)return 0;
    if(!b.rearmed&&stop>-.025&&Math.abs(b.arc-a.arc)<.016)return 0;
    return Math.min(.28,descent+b.localEnergy*.28);
  }
  return {Finger,Queue,isDescent,independent,faint,depthImpact,gliding,repeatImpact,observe2D,projectedImpact};
});
