/* DeskTouch 3.0. Consume each frame once. JPEG data goes through the
   local WebView host's private child pipes. No listening port. */
(function(root,make){
  const api=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DeskMesh=api;
})(globalThis,function(){
  'use strict';
  const Pose=typeof module!=='undefined'&&module.exports?require('./camera-pose.js'):globalThis.DeskCameraPose;
  const clip=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
  const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);

  function worldCue(hand,i,pose){
    const w=hand?.world;
    if(!w||w.length!==21||!pose?.valid)return null;
    const id=4*(i+1),tip=w[id],dip=w[id-1],mcp=w[id-3];
    if(![tip,dip,mcp].every(finite))return null;
    const d=Pose.toPaperDir(pose,dip.x-tip.x,dip.y-tip.y,dip.z-tip.z);
    const m=Pose.toPaperDir(pose,mcp.x-tip.x,mcp.y-tip.y,mcp.z-tip.z);
    const lenMm=Math.hypot(d.x,d.y,d.z)*1000;
    if(!(lenMm>6&&lenMm<55))return null;
    const dipRiseMm=clip(-d.z*1000,0,40);
    const mcpRiseMm=clip(-m.z*1000,0,95);
    return {lenMm,dipRiseMm,mcpRiseMm,sinPitch:clip(dipRiseMm/lenMm,0,0.95)};
  }

  // Use a *sensor* rectangle around the locked paper with several key
  // pitches of palm context. No perspective warp, no fixed hand positions.
  // Board coordinates refer to the oriented sensor, camera crops to raw pixels.
  function cameraBox(board){
    if(!board?.paper||board.corners?.length!==4||!(board.pitch>0&&board.aspect>0))return null;
    const xx=board.corners.map(v=>v.x),yy=board.corners.map(v=>v.y*board.aspect);
    const px=board.pitch,py=px*board.aspect;
    const interval=(lo,hi,min)=>{
      const size=Math.min(1,Math.max(min,hi-lo));
      return [clip((lo+hi-size)*.5,0,1-size),size];
    };
    const [x,w]=interval(Math.min(...xx)-3.3*px,Math.max(...xx)+3.3*px,.58);
    const [y,h]=interval(Math.min(...yy)-1.45*py,Math.max(...yy)+5.8*py,.62);
    if(![x,y,w,h].every(Number.isFinite)||w*h>.91)return null;
    return {x:board.flipX?1-w-x:x,y:board.flipY?1-h-y:y,w,h};
  }
  function orientedBox(box,board){
    if(!box)return {x:0,y:0,w:1,h:1};
    return {...box,x:board?.flipX?1-box.x-box.w:box.x,y:board?.flipY?1-box.y-box.h:box.y};
  }
  function toSensor(h,box,screen){
    const raw=box||{x:0,y:0,w:1,h:1};
    return {...h,gpu:true,points:h.points.map(p=>({x:raw.x+p.x*raw.w,y:raw.y+p.y*raw.h,z:p.z*raw.w})),
      pads:h.pads?.map(p=>p?{...p,x:screen.x+p.x*screen.w,y:screen.y+p.y*screen.h}:null)};
  }
  class GpuMeshClient{
    constructor(send=()=>{},onStatus=()=>{},deliver=()=>{},clock=()=>performance.now()){
      this.send=send;this.onStatus=onStatus;this.deliver=deliver;this.clock=clock;
      this.enabled=false;this.status='off';this.mode='gpu';this.session=0;
      this.provider='';this.lastMs=0;this.latest=null;this.lastSeq=-1;this.lastTime=-Infinity;
      this.stats={submitted:0,accepted:0,coalesced:0,stale:0,duplicate:0,invalid:0,fallback:0,lost:0};
    }
    setStatus(s){if(s!==this.status){this.status=s;this.onStatus(s);}}
    reset(){
      this.job=null;this.next=null;this.latest=null;this.lastSeq=-1;this.lastTime=-Infinity;this.empty=0;this.overBudget=0;this.reliability=[];
    }
    setEnabled(flag,mode='gpu'){
      flag=!!flag;
      if(this.enabled===flag&&this.mode===mode&&(!flag||this.status!=='fallback'))return;
      this.enabled=flag;this.mode=mode;this.reset();this.session++;
      if(!flag){this.setStatus('off');this.send('gpu:stop');return;}
      this.started=this.clock();this.setStatus('connecting');
      this.send('gpu:start:'+this.session+':'+mode);
    }
    fail(){
      if(!this.enabled||this.status==='fallback')return;
      this.stats.fallback++;this.reset();this.setStatus('fallback');this.send('gpu:stop');
    }
    tick(now=this.clock()){
      if(this.enabled&&(this.status==='connecting'&&now-this.started>35000||this.job&&now-this.job.sent>470))this.fail();
    }
    submit(packet,board){
      if(!this.enabled||this.status!=='connected'||!packet?.jpeg)return;
      if(packet.seq<=Math.max(this.lastSeq,this.job?.seq??-1,this.next?.seq??-1)){this.stats.duplicate++;return;}
      if(this.clock()-packet.t>150){this.stats.stale++;if(++this.overBudget>=5)this.fail();return;}
      if(this.job){
        if(this.next)this.stats.coalesced++;
        this.next={...packet,board};return;
      }
      const box=packet.box,screen=orientedBox(box,board);
      const corners=board?.paper?board.corners.map(p=>[(p.x-screen.x)/screen.w,(p.y*board.aspect-screen.y)/screen.h]):null;
      const {seq,epoch,t,tags,jpeg}=packet;
      this.job={seq,epoch,t,tags,box,screen,sent:this.clock(),board};this.stats.submitted++;
      const payload={seq,epoch,t,session:this.session,flipX:!!board?.flipX,flipY:!!board?.flipY,corners,jpeg};
      try{this.send('gpu:frame:'+JSON.stringify(payload));}catch{this.fail();}
    }
    receive(msg,epoch,board){
      if(!msg||!this.enabled||this.status==='fallback')return;
      if(msg.kind==='gpu-failed'){this.fail();return;}
      if(msg.session!==this.session){this.stats.stale++;return;}
      if(msg.kind==='gpu-ready'){
        if(msg.provider!=='CUDAExecutionProvider'||msg.mode!==this.mode){this.fail();return;}
        this.provider=msg.provider;this.depthProvider=msg.depthProvider;this.setStatus('connected');return;
      }
      if(msg.kind!=='gpu-result'||this.status!=='connected')return;
      const job=this.job;
      if(!job||msg.seq!==job.seq||msg.epoch!==job.epoch||msg.t!==job.t){
        this.stats.duplicate++;return;
      }
      this.job=null;
      const age=this.clock()-job.t;
      if(job.seq<=this.lastSeq||job.t<=this.lastTime)this.stats.duplicate++;
      else if(job.epoch!==epoch||job.board!==board||age>190||age<0){
        this.stats.stale++;
        if(age>190&&++this.overBudget>=5){this.fail();return;}
      }
      else if(!Array.isArray(msg.hands)||msg.hands.length>2||msg.hands.some(h=>
        h?.points?.length!==21||!h.points.every(finite)||!Number.isFinite(h.score))){
        this.stats.invalid++;this.fail();return;
      }else{
        this.overBudget=0;this.lastSeq=job.seq;this.lastTime=job.t;
        this.lastMs=Number.isFinite(msg.ms)?msg.ms:0;
        const hands=msg.hands.map(h=>toSensor(h,job.box,job.screen));
        this.latest={t:job.t,board,hands};
        this.stats.accepted++;
        const detected=hands.some(h=>!h.clipped||h.clipped.filter(Boolean).length<=3);
        if(detected)this.empty=0;
        else{this.stats.lost++;this.empty++;}
        this.reliability.push(+detected);
        if(this.reliability.length>28)this.reliability.shift();
        // A single fleeting detection must not reset a long dropout.
        const n=this.reliability.reduce((a,b)=>a+b,0);
        if(this.empty>=32||this.reliability.length===28&&n>0&&n<11){this.fail();return;}
        this.deliver({hands,t:job.t,tags:job.tags,seq:job.seq,epoch,mode:this.mode,age,depthMatched:!!msg.depthMatched});
      }
      const packet=this.next;this.next=null;
      if(packet&&packet.epoch===epoch&&packet.board===board)this.submit(packet,board);
    }
    // Mesh outputs are normalised oriented camera coordinates, not key IDs.
    // The active paper transform is applied here only to the exact same frame.
    padFor(n,i,t){
      const frame=this.latest;
      if(!frame||frame.t!==t||!frame.board?.paper||this.mode!=='mesh')return null;
      const h=frame.hands.find(h=>h.side===n),p=h?.pads?.[i];
      if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||!Number.isFinite(p.confidence)||
        p.confidence<.65||p.x<0||p.x>1||p.y<0||p.y>1)return null;
      const q=frame.board.grid({x:p.x,y:p.y/frame.board.aspect});
      if(!q||!Number.isFinite(q.x)||!Number.isFinite(q.y))return null;
      return {...q,heightMm:null,confidence:p.confidence};
    }
  }
  return {worldCue,cameraBox,orientedBox,toSensor,GpuMeshClient};
});
