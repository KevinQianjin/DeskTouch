/* DeskTouch 3.0 · per-person, per-view evidence. All x/y distances are in key pitches.
   Training is opt-in. Only labelled relative displacements and feature summaries survive.
   No text context, requested phrase, contact order or image is an input to rank(). */
(function(root,make){
  const api=make(typeof module!=='undefined'&&module.exports?require('./temporal.js'):root.DeskTemporal);
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DeskPrecision=api;
})(globalThis,function(Temporal){
  'use strict';
  const Pulse=typeof module!=='undefined'&&module.exports?require('./pulse.js'):globalThis.DeskPulse;
  const Outline=typeof module!=='undefined'&&module.exports?require('./outline.js'):globalThis.DeskOutline;
  const Field=typeof module!=='undefined'&&module.exports?require('./pad-field.js'):globalThis.DeskPadField;
  const Contact=typeof module!=='undefined'&&module.exports?require('./contact-time.js'):globalThis.DeskContact;
  const clip=(x,a,b)=>Math.max(a,Math.min(b,x));
  const round=x=>Math.round(x*1000)/1000;
  const hypot=Math.hypot;
  const med=list=>{
    if(!list.length)return 0;
    const v=list.slice().sort((a,b)=>a-b),m=v.length>>1;
    return (v[m]+v[(v.length-1)>>1])*.5;
  };
  const bounded=(v,k=1)=>Number.isFinite(v)&&Math.abs(v)<=k;
  const vector=(x,n,k=1)=>Array.isArray(x)&&x.length===n&&x.every(v=>bounded(v,k));
  const keyOK=k=>typeof k==='string'&&(k==='Space'||/^[a-z0-9;,./='[\]\\-]$/.test(k));
  const sigOK=v=>vector(v,11,2)&&v[2]>=.012&&v[2]<=.101&&[0,1].includes(v[0])&&[0,1].includes(v[1]);
  function view(board){
    return board?.paper&&board.corners?.length===4?
      [+!!board.flipX,+!!board.flipY,board.pitch,...board.corners.flatMap(q=>[q.x,q.y])]:null;
  }
  function matches(p,board,source,strength){
    if(!p||p.source!==source||p.strength!==strength)return false;
    const sig=p.view,v=view(board);
    if(v&&sigOK(sig)&&Pulse.transfer(sig,board))return true;
    return !!(v&&sigOK(sig)&&sig[0]===v[0]&&sig[1]===v[1]&&Math.abs(v[2]/sig[2]-1)<.085&&
      v.slice(3).every((n,i)=>Math.abs(n-sig[i+3])<Math.max(.014,.82*sig[2])));
  }
  // Capture positive and negative taps as unordered per-finger reservoirs.
  // Bin rows are [dx, dy, approachX, approachY, optional flexion delta]. A broad space only learns y.
  function empty(board,source='cpu',strength=100){
    return {rev:3,view:view(board),source,strength,bins:{},pos:[],neg:[],temporal:Temporal.clean()};
  }
  // Explicit two-key drills are scoped to the observed finger and this
  // profile. Their centres never enter the cross-key mean or tap classifier.
  // Retain just two or three consistent residuals, never the order of taps.
  function cleanPins(data){
    if(!data||typeof data!=='object')return null;
    const pins={};
    for(const name of Object.keys(data).sort()){
      const rows=data[name],id=name.slice(2);
      if(!/^[1-46-9]:.$/.test(name)||(!keyOK(id)&&id!=='\x60')||!Array.isArray(rows)||
        rows.length<2||rows.length>3||!rows.every(v=>vector(v,2,.781)))continue;
      const c=centre(rows);
      if(hypot(c.x,c.y)>.80||rows.some(([x,y])=>hypot(x-c.x,y-c.y)>.28))continue;
      pins[name]=rows.map(v=>v.map(round)).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
      if(Object.keys(pins).length>=96)break;
    }
    return Object.keys(pins).length?pins:null;
  }
  function clean(data){
    if(!data||data.rev!==3||!sigOK(data.view)||!['cpu','webgl','gpu','depth','d405','mesh'].includes(data.source)||
      !Number.isInteger(data.strength)||data.strength<0||data.strength>150||!data.bins||typeof data.bins!=='object')return null;
    const bins={};let total=0;
    for(const id of Object.keys(data.bins).sort()){
      if(!/^\d:/.test(id)||!keyOK(id.slice(2))||!Array.isArray(data.bins[id]))continue;
      const samples=data.bins[id].slice(-12).filter(v=>(vector(v,4,1.28)||vector(v,5,1.28))&&hypot(v[0],v[1])<=1.05).map(v=>v.map(round));
      if(total+samples.length>480)break;
      if(samples.length){bins[id]=samples;total+=samples.length;}
    }
    const pins=cleanPins(data.pins);
    if(!total&&!pins)return null;
    const rows=l=>Array.isArray(l)?l.slice(-160).filter(r=>vector(r,8)&&r.every(n=>n>=0)).map(r=>r.map(round)):[];
    const outline=['cpu','webgl'].includes(data.source)&&data.strength?Outline?.clean(data.outline,bins):null;
    return {rev:3,view:data.view.slice(),source:data.source,strength:data.strength,bins,...(data.stops?{stops:Contact.pairs(data.stops)}:{}),...(pins?{pins}:{}),pos:rows(data.pos),neg:rows(data.neg),temporal:Temporal.clean(data.temporal),...(outline?{outline}:{})};
  }
  function count(p){return [...Object.values(p?.bins||{}),...Object.values(p?.pins||{})].reduce((s,b)=>s+b.length,0);}
  function learn(profile,key,event){
    if(!profile||!keyOK(key?.id)||!event||!Number.isInteger(event.index)||event.index<0||event.index>9||
       (event.index%5===0)!==(key.id==='Space')||event.method==='compensated'||!event.point)return false;
    const dx=key.id==='Space'?0:event.point.x-key.x,dy=event.point.y-key.y;
    if(!bounded(dx,1.01)||!bounded(dy,.93)||hypot(dx,dy)>1.04)return false;
    const bin=profile.bins[event.index+':'+key.id]??=[];
    const a=event.direction||[0,0];
    if(!vector(a,2,1.28))return false;
    bin.push([dx,dy,...a,...(bounded(event.flex)?[event.flex]:[])].map(round));
    const row=Contact.pairs([[event.stop,event.challenge]])[0];
    if(row){
      (profile.stops??=[]).push(row);
      if(profile.stops.length>128)profile.stops.shift();
    }
    if(bin.length>12)bin.shift();
    if(event.outline)Outline?.teach(profile,event.index+':'+key.id,dx,dy,event.outline);
    if(event.sequence)Temporal.add(profile.temporal??=Temporal.clean(),event.sequence,event.competitor,dx,dy);
    if(vector(event.features,8)){
      profile.pos.push(event.features.map(round));
      if(profile.pos.length>160)profile.pos.shift();
      if(vector(event.rival,8)){
        profile.neg.push(event.rival.map(round));
        if(profile.neg.length>160)profile.neg.shift();
      }
    }
    return true;
  }
  const logistic=x=>1/(1+Math.exp(-clip(x,-12,12)));
  // Small regularised, class-balanced logistic classifier. Real confirmed strokes
  // compete with their co-moving neighbours. With little evidence it stays neutral.
  function fit(positive,negative){
    if(!positive||!negative||positive.length<8||negative.length<8)return null;
    const w=new Float64Array(9),groups=[positive,negative];
    for(let epoch=0;epoch<48;epoch++){
      const dw=new Float64Array(9);
      for(let g=0;g<2;g++)for(const x of groups[g]){
        let s=w[8];for(let i=0;i<8;i++)s+=w[i]*x[i];
        const err=(1-g-logistic(s))*.5/groups[g].length;
        dw[8]+=err;for(let i=0;i<8;i++)dw[i]+=err*x[i];
      }
      for(let i=0;i<9;i++)w[i]+=.85*(dw[i]-(i===8?0:.035*w[i]));
    }
    return row=>logistic(row.reduce((s,x,i)=>s+x*w[i],w[8]));
  }
  function centre(rows){
    if(!rows?.length)return null;
    const x=med(rows.map(q=>q[0])),y=med(rows.map(q=>q[1]));
    // Estimate direction of scatter only after multiple independent samples.
    // Winsorise residuals and shrink toward the uncorrelated prior.
    let xx=0,yy=0,xy=0;
    if(rows.length>=4)for(const r of rows){
      const u=clip(r[0]-x,-.32,.32),v=clip(r[1]-y,-.32,.32);
      xx+=u*u;yy+=v*v;xy+=u*v;
    }
    const rho=clip(xy/Math.sqrt((xx+.013)*(yy+.013))*rows.length/(rows.length+3),-.58,.58);
    return {x,y,rho,n:rows.length,sx:1.48*med(rows.map(q=>Math.abs(q[0]-x))),sy:1.48*med(rows.map(q=>Math.abs(q[1]-y)))};
  }
  function prepare(profile){
    if(!profile)return null;
    const bins=profile.bins,shared=Array.from({length:10},(_,j)=>{
      const keys=Object.keys(bins).filter(id=>+id[0]===j);
      if(keys.length<2)return null;
      // Balance keys so practising a single troublesome key cannot drag a row.
      const stats=centre(keys.map(id=>{const v=centre(bins[id]);return [v.x,v.y];}));
      stats.samples=keys.reduce((sum,id)=>sum+bins[id].length,0);
      return stats;
    });
    let pins=null;
    if(profile.pins){
      pins=Array(10).fill(null);
      for(const [name,rows] of Object.entries(cleanPins(profile.pins)||{})){
        const entries=pins[+name[0]]??={},c=centre(rows);
        entries[name.slice(2)]={x:clip(c.x,-.68,.68),y:clip(c.y,-.68,.68),n:c.n,pin:true};
      }
    }
    return {bins,shared,pins,field:Field.fit(bins,centre),motion:Contact.train(profile.stops),probability:fit(profile.pos,profile.neg),counts:profile.pos.length,outline:Outline?.fit(profile.outline)};
  }
  // Use a local neighbourhood only. Far-away keys, another finger and
  // a deliberate centre on an untrained key retain the previous geometry.
  function offsetsAt(model,index,byId,point,base={}){
    const pins=model?.pins?.[index];
    if(!pins||!point)return base;
    let best=Infinity;
    for(const id in pins){
      const k=byId[id],a=pins[id];
      if(k)best=Math.min(best,hypot(point.x-k.x-a.x,point.y-k.y-a.y));
    }
    if(best>.47)return base;
    for(const k of Object.values(byId)){
      if(k.id.length===1&&!pins[k.id]&&hypot(point.x-k.x,point.y-k.y)<.235)return base;
    }
    return {...base,...pins};
  }
  // Integrate the uncertainty over key rectangles. Unlike a hard nearest-centre
  // decision this retains a distribution over both rows at a staggered seam.
  const cdf=z=>logistic(1.5976*z+.070566*z*z*z);
  const integral=(dx,w,sigma)=>Math.max(.000001,cdf((dx+w*.5)/sigma)-cdf((dx-w*.5)/sigma));
  // Integrate a correlated bivariate density over the actual key rectangle.
  // Twelve narrow strips avoid favouring large keys at the edge.
  function mass(dx,w,sx,dy,sy,rho){
    if(Math.abs(rho)<.035)return integral(dx,w,sx)*integral(dy,1,sy);
    const lo=clip((dx-w*.5)/sx,-4.5,4.5),hi=clip((dx+w*.5)/sx,-4.5,4.5);
    const height=sy*Math.sqrt(1-rho*rho);
    let total=0,left=lo;
    for(let i=1;i<=12;i++){
      const right=lo+(hi-lo)*i/12;
      total+=(cdf(right)-cdf(left))*integral(dy-rho*sy*(right+left)*.5,1,height);
      left=right;
    }
    return Math.max(.000001,total);
  }
  function rank(candidates,byId,index,point,model,dir=[0,0],scatter=0,pose=null,offsets={},smart=true,estimate=null,seen=null,ctx=null){
    if(!candidates.length)return [];
    if(candidates[0].d<=.235||!smart){model=null;ctx=null;}
    const field=ctx&&model?.field;
    const [nx,ny,nr]=ctx?Field.noise(field,index,ctx,dir):[0,0,0];
    const spread=clip(scatter,0,.35),weight=pose?.weight||0;
    const vx=(pose?.cx||0)-point.x,vy=(pose?.cy||0)-point.y,rad=hypot(vx,vy)||1;
    const xNoise=.245+nx+.12*weight*Math.abs(vx)/rad+spread*.4;
    const yNoise=.265+ny+.14*weight*Math.abs(vy)/rad+spread*.5;
    const stats=model?.shared?.[index];
    const list=candidates.map(c=>{
      const k=byId[c.id],off=offsets[c.id]||{x:0,y:0};
      const dx=point.x-k.x,dy=point.y-k.y;
      const pinned=off.pin===true;
      const rows=pinned?null:model?.bins[index+':'+c.id],loc=centre(rows);
      const reliable=loc&&Math.max(loc.sx,loc.sy)<.235;
      const spread=stats&&Math.max(stats.sx,stats.sy);
      // A consistent shift over several different letters generalises to
      // the remaining keys used by that finger. An isolated error cannot.
      const shared=stats&&spread<.19?Math.min(.80,.19*stats.n+
        (stats.samples>=5&&spread<.125?.17:0)):0;
      const direct=reliable?Math.min(.94,loc.n===1?.23:.55+.097*loc.n):0;
      // Learned centres replace rather than add to manually taught offsets.
      let mx=off.x,my=off.y;
      if(!pinned&&shared&&k.id.length===1){
        mx+=shared*(clip(stats.x,-.46,.46)-mx);
        my+=shared*(clip(stats.y,-.42,.42)-my);
      }
      if(direct){
        mx+=direct*(clip(loc.x,-.75,.75)-mx);my+=direct*(clip(loc.y,-.73,.73)-my);
      }
      const adj=field&&!offsets[c.id]?Field.estimate(field,index,k,byId,dir,ctx.arc):null;
      if(adj?.local&&!direct){
        mx+=adj.local.gain*(adj.local.x-mx);my+=adj.local.gain*(adj.local.y-my);
      }
      if(adj?.delta){
        mx=clip(mx+adj.delta.x,-.75,.75);my=clip(my+adj.delta.y,-.73,.73);
      }
      // Optional time-series estimate is an alternative observation of
      // the same bias. Interpolate instead of adding offsets twice.
      if(!pinned&&model&&estimate?.tap>=.62&&k.id.length===1){
        const mix=(estimate.tap-.5)*(direct?.26:.82);
        mx+=mix*(estimate.x-mx);my+=mix*(estimate.y-my);
      }
      // Only the varying lateral residual is eligible. The constant bias
      // already lives in the personal centre. Never move the raw trajectory.
      const edge=direct&&seen&&model?.outline?Outline.estimate(model.outline,index+':'+c.id,seen):null;
      if(edge){mx-=edge.x;my-=edge.y;}
      let knn=0;
      if(rows?.length>=2&&direct){
        const weights=rows.map(r=>{
          const d2=(dx-r[0])**2+(dy-r[1])**2+.028*((dir[0]-r[2])**2+(dir[1]-r[3])**2);
          return Math.exp(-d2/.14);
        }).sort((a,b)=>b-a).slice(0,5);
        knn=weights.reduce((s,v)=>s+v,0)/weights.length;
      }
      const ux=dx-mx,uy=dy-my;
      const pinnedHit=pinned&&hypot(ux,uy)<=.36;
      const scale=pinnedHit||direct&&loc.n>=3&&Math.max(loc.sx,loc.sy)<.15?.82:1;
      const sx=xNoise*scale+(loc?Math.min(.08,loc.sx*.25):0),sy=yNoise*scale+(loc?Math.min(.08,loc.sy*.25):0);
      const rho=clip(nr+(reliable?loc.rho:0)+.24*weight*vx*vy/(rad*rad)+.42*clip(scatter,0,.35)*dir[0]*dir[1],-.65,.65);
      const overlap=mass(ux,k.w,sx,uy,sy,rho);
      const owner=smart&&k.id.length===1?Field.prior(field,index,k):0;
      const learned=!!(adj?.local?.gain>.38||pinnedHit||direct&&loc.n>=2&&knn>.32||shared>=.54&&k.id.length===1||model&&estimate?.tap>.84&&k.id.length===1);
      const ink=ctx?.print?.[c.id];
      const cover=!pinned&&Number.isFinite(ink)&&ink>.45&&ink<=1?ink*.44:0;
      const ll=Math.log(overlap)+owner+cover+(smart?knn*direct*1.38:0)+(pinnedHit?.34:0);
      return {...c,ll,...(adj?.delta||adj?.local?{adjustment:adj}:{}),...(cover?{cover}:{}),ellipse:[sx,sy,rho],d:Math.max(Math.abs(uy),Math.max(0,Math.abs(ux)-(k.w-1)*.5)),learned,correction:{x:mx,y:my},knn,...(pinned?{pin:true}:{}),...(edge?{edge}:{})};
    });
    const max=Math.max(...list.map(c=>c.ll));
    const sum=list.reduce((v,c)=>v+Math.exp(c.ll-max),0);
    for(const v of list)v.prob=Math.exp(v.ll-max)/sum;
    const ordered=list.slice().sort((a,b)=>b.ll-a.ll);
    const [top,next]=ordered;
    // No untrained finger prior may turn an ambiguous edge into a certain key,
    // and a deliberate centre hit cannot be pulled to a different key.
    const guided=smart&&(model&&top.learned||top.cover>.28&&top.d<.53)&&top.prob>.46&&
      (!next||top.prob-next.prob>.12)&&top.d<=.54&&candidates[0].d>.235;
    // Without personal evidence, keep a clear physical winner. Order the
    // remaining alternatives by integrated mass, including staggered rows.
    if(guided)list.splice(0,list.length,...ordered);
    else if(model&&list.length>2)list.splice(1,list.length-1,...ordered.filter(c=>c!==list[0]));
    for(const c of list)c.cost=c.d;
    return list;
  }
  function confident(cs,guard){
    const q=cs[0];
    if(!cs[1])return false;
    // An occluded glyph is supporting evidence, never a tap on its own.
    if(q.cover>.34&&!cs[1].cover&&q.d<.475&&q.prob>=.54+guard*.5&&q.prob-cs[1].prob>.19)return true;
    if(!q?.learned)return false;
    const lead=q.prob-cs[1].prob;
    if(q.prob>=.72+guard*.6&&q.d<=.39&&lead>.38)return true;
    return q.knn>.37&&q.prob>=.55+guard*.55&&q.d<=.41&&lead>.31;
  }
  function features(series,pos){
    const hit=series[pos],prev=series[pos-1],after=series[pos+1];
    if(!hit||!prev)return null;
    const dt=clip(33.33/Math.max(7,hit.t-prev.t),.35,2);
    const before=hypot(hit.x-prev.x,hit.y-prev.y)*dt;
    const next=after?hypot(after.x-hit.x,after.y-hit.y)*clip(33.33/Math.max(7,after.t-hit.t),.35,2):before;
    const up=series.slice(Math.max(0,pos-4),pos);
    const rise=Math.max(...up.map(a=>hit.z-a.z));
    return [before*3,(before-next)*4,(hit.y-prev.y)*5*dt,(hit.z-prev.z)*5*dt,rise*4,
      Math.abs(hit.arc-prev.arc)*6,hit.localEnergy,hit.shadow].map(v=>clip(v||0,0,1));
  }
  function describe(series,hit,signal,history,index){
    const at=series.indexOf(hit),idx=series.indexOf(signal),p=series[Math.max(0,at-3)]||hit;
    const direction=[clip(hit.point.x-p.point.x,-1,1),clip(hit.point.y-p.point.y,-1,1)];
    const f=features(series,idx);
    let rival=null,rivalPower=0,competing,indexAt;
    for(let j=0;j<10;j++){
      if(j===index||Math.floor(index/5)!==Math.floor(j/5))continue;
      const other=history[j],q=other.findIndex(v=>v.t===signal.t);
      if(q<1)continue;
      const fv=features(other,q),power=fv.slice(0,7).reduce((s,v)=>s+v,0);
      if(!rival||power>rivalPower){rival=fv;rivalPower=power;competing=j;indexAt=q;}
    }
    const next=series[at+1];
    return {direction,features:f,stop:Contact.vector(series,idx),challenge:competing==null?null:Contact.vector(history[competing],indexAt),rival,sequence:Temporal.trace(history,index,idx),
      competitor:competing==null?null:Temporal.trace(history,competing,indexAt),scatter:next?hypot(next.point.x-hit.point.x,next.point.y-hit.point.y):.1};
  }
  // A bounded estimate of impact − sound. Only already paired, independent
  // observations update it. A later echo cannot teach the clock.
  class Synchronizer{
    constructor(){this.reset();}
    reset(){this.deltas=[];this.offset=0;this.last=-Infinity;}
    pair(t,sound){
      const delta=t-sound;
      if(!Number.isFinite(delta)||Math.abs(delta)>110||t-this.last<105)return;
      this.last=t;this.deltas.push(delta);
      if(this.deltas.length>21)this.deltas.shift();
      if(this.deltas.length<4)return;
      const centre=med(this.deltas),mad=med(this.deltas.map(d=>Math.abs(d-centre)));
      if(mad<=24)this.offset=clip(Math.round(.6*this.offset+.4*centre),-75,75);
    }
  }
  return {clean,count,mass,empty,learn,matches,view,prepare,offsetsAt,rank,confident,features,describe,Synchronizer};
});
