/* Optional, entirely local CPU-landmark + CUDA-contact lane. A crop is
   matched by activation, camera epoch, original frame time and hand. The
   pressure result is only a suggestion or a scored counterfactual. */
(function(root,make){
  const api=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DeskPressure=api;
})(globalThis,function(){
  'use strict';
  const side=448;
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const point=p=>!!p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
  // All projections below use camera width for both axes, as in paper.js.
  // In the model crop the wrist is at the top, fingertips point down.
  function plan(landmarks,aspect,orientation={}){
    if(!(aspect>.4&&aspect<4)||landmarks?.length!==21||!landmarks.every(point))return null;
    const p=landmarks.map(q=>({x:orientation.flipX?1-q.x:q.x,y:(orientation.flipY?1-q.y:q.y)/aspect}));
    const n=+(p[5].x<=p[17].x);
    const axis=[5,9,13,17].reduce((v,i)=>({x:v.x+(p[i].x-p[0].x)/4,y:v.y+(p[i].y-p[0].y)/4}),{x:0,y:0});
    const length=Math.hypot(axis.x,axis.y);
    if(length<.024||dist(p[5],p[17])<.032)return null;
    const a=axis.y/length,b=axis.x/length;
    const xs=p.map(v=>a*v.x-b*v.y),ys=p.map(v=>b*v.x+a*v.y);
    const ext=v=>[Math.min(...v),Math.max(...v)];
    const [x0,x1]=ext(xs),[y0,y1]=ext(ys),span=1.5*Math.max(x1-x0,y1-y0);
    if(!(span>.085&&span<1.04))return null;
    const u=(x0+x1)/2,v=(y0+y1)/2;
    const tips=[4,8,12,16,20].map(i=>({x:p[i].x,y:p[i].y}));
    return {a,b,u,v,span,n,tips,aspect};
  }
  function invert(m,z){
    const u=m.u+(z.x-.5)*m.span,v=m.v+(z.y-.5)*m.span;
    return {x:m.a*u+m.b*v,y:-m.b*u+m.a*v};
  }
  function matrix(m,width,orient={}){
    const k=side/m.span,fx=orient.flipX?-1:1,fy=orient.flipY?-1:1;
    const dx=orient.flipX?1:0,dy=orient.flipY?1/m.aspect:0;
    return [k*m.a*fx/width,k*m.b*fx/width,-k*m.b*fy/width,k*m.a*fy/width,
      side/2+k*(m.a*dx-m.b*dy-m.u),side/2+k*(m.b*dx+m.a*dy-m.v)];
  }
  class Crops{
    constructor(){this.reset();}
    reset(){this.frames=[];}
    save(packet,hands){
      if(!packet.pressure||packet.gpuActive||!packet.paper){this.reset();return;}
      const {bitmap,orientation,epoch,t,pressure}=packet;
      const past=this.frames.length>=11?this.frames.shift():null,each=[];
      for(const hand of hands){
        const m=plan(hand.points,bitmap.width/bitmap.height,orientation);
        if(!m||each[m.n]||hand.score<.52)continue;
        const cv=past?.each[m.n]?.cv||new OffscreenCanvas(side,side);
        const pen=cv.getContext('2d',{alpha:false});
        pen.resetTransform();pen.fillStyle='#888';pen.fillRect(0,0,side,side);
        pen.setTransform(...matrix(m,bitmap.width,orientation));
        pen.drawImage(bitmap,0,0);
        each[m.n]={cv,m};
      }
      this.frames.push({epoch,t,pressure,each});
      while(this.frames[0]?.t<t-510)this.frames.shift();
    }
    async request(m){
      const reply={type:'pressure-crop',t:m.t,seq:m.seq,epoch:m.epoch,session:m.session};
      try{
        const item=this.frames.find(f=>f.epoch===m.epoch&&f.pressure===m.session&&f.t===m.t)?.each[m.n];
        if(!item)return reply;
        const blob=await item.cv.convertToBlob({type:'image/jpeg',quality:.94});
        const b=new Uint8Array(await blob.arrayBuffer());
        let binary='';
        for(let i=0;i<b.length;i+=16384)binary+=String.fromCharCode(...b.subarray(i,i+16384));
        return {...reply,m:item.m,jpeg:btoa(binary)};
      }catch{return reply;}
    }
  }
  // Associate only a unique, compact hot spot, close to both the intended
  // finger and the geometric pad. Reject another resting finger's pressure.
  function resolve(K,event,m,peaks){
    const board=event?.anchor,base=event?.padPoint||event?.point;
    if(!Number.isInteger(event?.index)||event.index<0||event.index>=10||!Number.isFinite(m?.aspect)||
       !Number.isFinite(board?.aspect)||!board?.paper||typeof board.grid!=='function'||!point(base)||!m||!Array.isArray(peaks)||
       m.n!==Math.floor(event.index/5)||!Array.isArray(event.candidates)||m.tips?.length!==5||
       !m.tips.every(point)||Math.abs(m.aspect-board.aspect)>.005||!Number.isFinite(m.span)||m.span<=0)return null;
    const j=event.index%5,tip=m.tips[j],candidate=event.candidates.slice(0,4);
    const allowed=candidate.map(v=>K.byId[v.id]).filter(k=>k&&/^[a-z]$/.test(k.id));
    if(!j||!allowed.length)return null;
    const matches=[];
    for(const peak of peaks.slice(0,8)){
      if(!point(peak)||peak.x<=0||peak.x>=1||peak.y<=0||peak.y>=1||
         !(peak.confidence>=.65&&peak.confidence<=1&&peak.area>=32&&peak.area<=6300))continue;
      const xy=invert(m,peak);
      if(!point(xy)||xy.x<0||xy.x>1||xy.y<0||xy.y*board.aspect>1)continue;
      const q=board.grid(xy);
      if(!point(q)||dist(q,base)>.68)continue;
      const pitch=board.pitch;
      if(!(pitch>0)||dist(tip,xy)>1.12*pitch||
         m.tips.some((t,i)=>i!==j&&dist(t,xy)<dist(tip,xy)+.09*pitch))continue;
      const keys=allowed.map(k=>({id:k.id,dx:q.x-k.x,dy:q.y-k.y,d:dist(k,q)})).sort((a,b)=>a.d-b.d);
      const top=keys[0];
      if(Math.max(Math.abs(top.dx),Math.abs(top.dy))>.395||keys[1]&&keys[1].d-top.d<.21)continue;
      if(event.id!==top.id&&(!K.neighbours(event.id,top.id)||peak.confidence<.72))continue;
      matches.push({id:top.id,x:q.x,y:q.y,quality:peak.confidence});
    }
    return matches.length===1?matches[0]:null;
  }
  class Client{
    constructor(owner,clock=()=>performance.now()){
      this.s=owner;this.time=clock;this.state='off';this.session=500000;this.seq=0;
      this.hits=0;this.tries=0;this.ms=0;this.clear();
    }
    clear(){
      this.queue=[];this.live=null;
      // A submitted job must drain before sending another packet to a pipe.
      // Its cancelled callback has no route to a new board or a new trial.
      if(this.job)this.job.cancelled=true;
    }
    send(text){this.s.files?.postMessage(text);}
    enable(on){
      const s=this.s;
      if(on&&(!s.files||s.options.gpuMesh||!s.active?.running||!s.options.paper))return;
      if(this.state==='ready'||this.state==='starting')this.send('gpu:stop');
      this.session++;this.clear();this.job=null;this.tries=this.hits=this.ms=0;
      this.state=on?'starting':'off';
      if(on){this.started=this.time();this.send('gpu:start:'+this.session+':pressure');}
      s.notify();
    }
    error(){
      this.clear();this.job=null;this.send('gpu:stop');this.state='failed';this.s.notify();
    }
    get observing(){
      const s=this.s;
      return this.state==='ready'&&s.options.paper&&!s.options.gpuMesh&&!s.training&&!s.course&&
        s.active?.running&&!s.panel&&!s.paused&&s.outState==='off'&&s.live?.board?.paper&&
        (!s.trial||s.trial.active&&!s.trial.physical&&s.trial.kind!=='idle');
    }
    tick(){
      if(this.state==='starting'&&this.time()-this.started>35000||this.job&&this.time()-this.job.created>1800)this.error();
    }
    capture(event,pending=false){
      const s=this.s;
      if(!this.observing||!event||!Number.isInteger(event.uid)||!Number.isFinite(event.signalTime)||
         !Number.isInteger(event.index)||event.index<0||event.index>=10||
         event.anchor!==s.live.board||!(/^[a-z]$/).test(event.id)||event.index%5===0)return;
      const q=s.trial;
      if(q){q.pressure??={asked:0,done:0,points:[]};q.pressure.asked++;}
      this.tries++;
      this.queue.push({event,pending,q,t:event.contactTime??event.signalTime,epoch:s.epoch,seq:++this.seq,created:this.time(),session:this.session});
      if(this.queue.length>3)this.queue.shift();
      this.next();
    }
    next(){
      if(this.job)return;
      while(this.queue.length){
        const j=this.queue.shift(),s=this.s;
        if(!this.valid(j)||this.time()-j.t>400)continue;
        this.job=j;
        s.active.worker.postMessage({type:'pressure-request',session:j.session,seq:j.seq,epoch:j.epoch,t:j.t,n:Math.floor(j.event.index/5)});
        return;
      }
    }
    valid(j){
      return !j.cancelled&&this.observing&&this.s.epoch===j.epoch&&j.session===this.session&&
        this.s.trial===j.q&&this.s.live.board===j.event.anchor&&this.time()-j.created<1000;
    }
    matches(r){
      const j=this.job;
      return !!j&&r?.seq===j.seq&&r.session===j.session&&r.epoch===j.epoch&&r.t===j.t;
    }
    crop(r){
      if(!this.matches(r)||this.job.sent)return;
      if(!r.jpeg||!r.m||!this.valid(this.job)){this.job=null;this.next();return;}
      this.job.m=r.m;this.job.sent=true;
      this.send('gpu:frame:'+JSON.stringify({session:r.session,seq:r.seq,epoch:r.epoch,t:r.t,jpeg:r.jpeg,flipX:false,flipY:false}));
    }
    receive(r){
      if(this.state!=='starting'&&this.state!=='ready')return false;
      if(r.kind==='gpu-failed'){this.error();return true;}
      if(r.session!==this.session)return true;
      if(r.kind==='gpu-ready'&&r.mode==='pressure'){
        if(r.provider!=='CUDAExecutionProvider'){this.error();return true;}
        this.state='ready';this.s.notify();return true;
      }
      if(!this.matches(r)||!this.job.sent||r.kind!=='pressure-result')return true;
      const job=this.job,s=this.s;
      if(this.valid(job)){
        const pick=resolve(globalThis.DeskKeys,job.event,job.m,r.peaks);
        this.ms=Math.round(r.ms||0);
        if(pick)this.hits++;
        if(job.q){
          job.q.pressure.done++;
          if(pick)job.q.pressure.points.push({uid:job.event.uid,t:job.event.signalTime,id:pick.id,
            prior:job.event.id,pending:job.pending,quality:pick.quality});
        }else if(pick){
          this.live={pick,event:job.event,pending:job.pending,at:s.ed.start,text:s.ed.text};
        }
      }
      this.job=null;this.next();s.notify();return true;
    }
  }
  function score(A,q){
    if(!q?.pressure)return null;
    const rows=q.events.map(e=>({id:e.id,t:e.signalTime,uid:e.uid,original:true}));
    let changed=0,inserted=0;
    for(const v of q.pressure.points){
      const row=rows.find(r=>r.uid===v.uid&&r.t===v.t);
      if(row&&!v.pending&&row.id!==v.id){row.id=v.id;changed++;}
      else if(!row&&v.pending&&Number.isFinite(v.t)&&!rows.some(r=>!Number.isFinite(r.t)||Math.abs(r.t-v.t)<85)){
        // Keep the actual order of accepted strokes, including overlapping
        // fingers whose earlier signal happened to be confirmed later.
        const later=rows.findIndex(r=>r.t>v.t),at=later<0?rows.length:later;
        if(rows.slice(at).some(r=>r.t<v.t))continue;
        rows.splice(at,0,{id:v.id,t:v.t,uid:v.uid});inserted++;
      }
    }
    const text=rows.map(r=>A.code(r.id)).join('');
    return {raw:A.score(text,q.target,[],q.elapsed),changed,inserted,asked:q.pressure.asked,done:q.pressure.done,
      hits:q.pressure.points.length,text};
  }
  return {plan,invert,matrix,Crops,Client,resolve,score};
});
