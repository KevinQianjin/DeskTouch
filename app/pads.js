/* DeskTouch 1.2. Height-aware contact patch estimation in paper coordinates.
   Combines single-plane camera pose parallax removal with paper-plane distal phalanx retreat.
   All lengths are relative to key pitch (19.05 mm). No stored images or joint tracks. */
(function(root,make){
  const api=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DeskPads=api;
})(globalThis,function(){
  'use strict';
  const Pose=typeof module!=='undefined'&&module.exports?require('./camera-pose.js'):globalThis.DeskCameraPose;
  const clip=(x,l,h)=>Math.max(l,Math.min(x,h));
  const norm=(x,y)=>Math.hypot(x,y);
  const med=a=>{const s=a.slice().sort((a,b)=>a-b);return .5*(s[s.length>>1]+s[(s.length-1)>>1]);};
  const mid=(a,k)=>med(a.map(v=>v[k]));
  const distance=(a,b)=>norm(a.x-b.x,a.y-b.y);
  const limit=(x,y,r)=>{const k=r/Math.max(r,norm(x,y));return {x:x*k,y:y*k};};
  const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
  const small=(v,n,max)=>Array.isArray(v)&&v.length===n&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<=max);
  const H_DEFAULT=0.30,H_THUMB=0.28,H_GPU=0.12,H_GPU_THUMB=0.14;
  // Cross-row target sequences for optional multi-key per-finger physical calibration.
  const ROW_TARGETS={
    1:['r','f','v','g'],
    2:['e','d','c'],
    3:['w','s','x'],
    4:['q','a','z'],
    6:['u','j','m','h'],
    7:['i','k',','],
    8:['o','l','.'],
    9:['p',';','/']
  };

  function solveLinear(A,b){
    const n=b.length;
    const M=A.map((row,i)=>row.concat([b[i]]));
    for(let i=0;i<n;i++){
      let best=i;
      for(let j=i+1;j<n;j++)if(Math.abs(M[j][i])>Math.abs(M[best][i]))best=j;
      if(Math.abs(M[best][i])<1e-10)return null;
      [M[best],M[i]]=[M[i],M[best]];
      const p=M[i][i];
      for(let k=i;k<=n;k++)M[i][k]/=p;
      for(let j=0;j<n;j++)if(j!==i){
        const f=M[j][i];
        for(let k=i;k<=n;k++)M[j][k]-=f*M[i][k];
      }
    }
    return M.map(r=>r[n]);
  }

  function clean(m){
    if(!m||m.rev!==1||!small(m.view,11,2)||![0,1].includes(m.view[0])||![0,1].includes(m.view[1])||
       m.view[2]<.012||m.view[2]>.101||!Array.isArray(m.entries)||m.entries.length!==10||!m.entries.some(Boolean))return null;
    const entries=[];
    for(const v of m.entries){
      if(v===null){entries.push(null);continue;}
      if(!v||!small(v.trim,2,.33)||norm(...v.trim)>.331||!small(v.ref,2,.46)||norm(...v.ref)>.461||
         !Number.isInteger(v.n)||v.n<0||v.n>6)return null;
      const item={trim:v.trim.slice(),ref:v.ref.slice(),n:v.n};
      if(v.dh!==undefined){
        if(!Number.isFinite(v.dh)||v.dh<-.351||v.dh>.451)return null;
        item.dh=v.dh;
      }
      if(v.dd!==undefined){
        if(!Number.isFinite(v.dd)||v.dd<-.301||v.dd>.351)return null;
        item.dd=v.dd;
      }
      if(v.rows!==undefined){
        if(!Number.isInteger(v.rows)||v.rows<0||v.rows>4)return null;
        item.rows=v.rows;
      }
      entries.push(item);
    }
    return {rev:1,view:m.view.slice(),entries};
  }

  // Estimate both the height-induced parallax shift (from single-plane camera pose)
  // and the anatomical fingertip-to-pad retreat along the distal phalanx in paper coordinates.
  // When viewing purely top-down/orthographically (pose.weight === 0), parallax is zero and
  // the geometry matches the V1.1 paper-plane baseline exactly.
  function geometry(hand,i,board,aspect,allowForeshortening=false){
    if(!board?.paper||!hand?.visible?.[i]||!Number.isFinite(hand.span)||hand.span<.032||hand.facing<-.1)return null;
    const id=4*(i+1),tip=hand.p[id],end=hand.p[id-1],mid=hand.p[id-2];
    if(![tip,end,mid].every(finite))return null;
    const x=end.x-tip.x,y=end.y-tip.y,z=end.z-tip.z;
    const u=mid.x-end.x,v=mid.y-end.y,w=mid.z-end.z;
    const len=Math.hypot(x,y,z),prev=Math.hypot(u,v,w);
    const pose=Pose?Pose.estimate(board,aspect):null;
    // The bone lengths above include depth, whereas span is an image
    // projection. Bound the discrepancy by the observed 3D MCP span, only
    // on an oblique calibrated view and with an intact distal segment.
    const mcpZ=(hand.p[5]?.z||0)-(hand.p[17]?.z||0);
    const scale=allowForeshortening&&pose?.valid&&pose.weight>.22&&!hand.gpu&&len<hand.span*.76?
      Math.min(hand.span*1.30,Math.hypot(hand.span,mcpZ)):hand.span;
    if(Math.min(len,prev)<.012*hand.span||Math.max(len,prev)>1.05*scale)return null;
    const dPaper=Pose&&pose?Pose.toPaperDir(pose,x,y,z):{x,y,z};
    const flat=clip(norm(dPaper.x,dPaper.y)/len,0,1);
    const bend=clip((x*u+y*v+z*w)/(len*prev),0,1);
    const thumb=i===0;
    const blend=thumb?.19:.09;
    const rx=x*(1-blend)+u*blend*len/prev,ry=y*(1-blend)+v*blend*len/prev;
    const pw=pose?.weight||0;
    const baseFrac=thumb?(.32-.02*pw):(.475-.04*pw);
    const fraction=baseFrac*(.42+.58*flat)*(.54+.46*bend);
    const raw=board.grid(tip);
    const halfRaw=board.grid({x:tip.x+rx*.2,y:tip.y+ry*.2});
    if(![raw.x,raw.y,halfRaw.x,halfRaw.y].every(Number.isFinite))return null;

    const oblique=pw>0;
    const h0=hand.gpu?(thumb?H_GPU_THUMB:H_GPU):(thumb?H_THUMB:H_DEFAULT);
    const parDir=oblique?Pose.parallaxDir(pose,raw,2.0):{x:0,y:0};
    const par=oblique?limit(parDir.x*h0,parDir.y*h0,.50):{x:0,y:0};
    let tipH=raw,halfH=halfRaw;
    if(oblique){
      tipH={x:raw.x+par.x,y:raw.y+par.y};
      const sinAlpha=clip(-dPaper.z/len,0,.85);
      const hDip=clip(h0+(thumb?.36:.42)*sinAlpha,h0,Math.min(1.8,pose.cz*.42));
      const hStep=h0+.2*(hDip-h0);
      halfH=Pose.backProject(pose,halfRaw,hStep);
    }
    const move=limit((halfH.x-tipH.x)*5*fraction,(halfH.y-tipH.y)*5*fraction,thumb?.32:.46);
    const mLen=norm(move.x,move.y);
    const retDir=mLen>1e-4?{x:move.x/mLen,y:move.y/mLen}:{x:0,y:1};
    return {raw,move,par,parDir,retDir,flat,bend,thumb,oblique,pose};
  }

  function contact(g,entry,strength=100){
    if(!g)return null;
    const scale=Number.isFinite(strength)?clip(strength,40,150)/100:1;
    const dh=Number.isFinite(entry?.dh)?entry.dh:0;
    const dd=Number.isFinite(entry?.dd)?entry.dd:0;
    const parVec=g.oblique?limit((g.par?.x||0)+(g.parDir?.x||0)*dh,(g.par?.y||0)+(g.parDir?.y||0)*dh,dh?.80:.52):{x:0,y:0};
    const retVec=dd?limit(g.move.x+(g.retDir?.x||0)*dd,g.move.y+(g.retDir?.y||0)*dd,g.thumb?.44:.58):g.move;
    const dx=(parVec.x+retVec.x)*scale+(entry?.trim[0]||0);
    const dy=(parVec.y+retVec.y)*scale+(entry?.trim[1]||0);
    const shift=limit(dx,dy,g.oblique?.85:.66);
    const ref=entry?.ref||[0,.26];
    return {tip:g.raw,x:g.raw.x+shift.x,y:g.raw.y+shift.y,shift,shape:[g.move.x,g.move.y],
      par:[parVec.x*scale,parVec.y*scale],ref,scale};
  }

  // Fit physical (dh, dd) and residual trim.
  // Single-key home-row calibration only updates trim (avoiding under-determined dh/dd
  // extrapolation to other rows); multi-key cross-row calibration jointly fits [dh, dd, trim].
  function fitPhysical(samples,scale,thumb,damp,multi){
    if(!multi){
      const s=samples[0];
      const ex=thumb?0:(s.target.x-s.x-((s.px||0)+s.dx)*scale)*damp;
      const ey=(s.target.y-s.y-((s.py||0)+s.dy)*scale)*damp;
      const trim=limit(ex,ey,thumb?.23:.33);
      return {dh:0,dd:0,trim:[trim.x,trim.y]};
    }
    const lh=multi?.015:.22,ld=multi?.015:.22,lt=multi?.25:.18;
    const A=[[lh,0,0,0],[0,ld,0,0],[0,0,lt,0],[0,0,0,lt]];
    const b=[0,0,0,0];
    const addEq=(row,rhs)=>{
      for(let r=0;r<4;r++){
        b[r]+=row[r]*rhs;
        for(let c=0;c<4;c++)A[r][c]+=row[r]*row[c];
      }
    };
    for(const s of samples){
      const ex=(s.target.x-s.x-((s.px||0)+s.dx)*scale)*damp;
      const ey=(s.target.y-s.y-((s.py||0)+s.dy)*scale)*damp;
      if(!thumb)addEq([(s.pdx||0)*scale,(s.rdx||0)*scale,1,0],ex);
      addEq([(s.pdy||0)*scale,(s.rdy||0)*scale,0,1],ey);
    }
    const sol=solveLinear(A,b);
    if(!sol){
      const s=samples[0];
      const ex=thumb?0:(s.target.x-s.x-((s.px||0)+s.dx)*scale)*damp;
      const ey=(s.target.y-s.y-((s.py||0)+s.dy)*scale)*damp;
      const trim=limit(ex,ey,thumb?.23:.33);
      return {dh:0,dd:0,trim:[trim.x,trim.y]};
    }
    const dh=clip(sol[0],-.30,.40);
    const dd=clip(sol[1],-.25,.30);
    const trim=limit(thumb?0:sol[2],sol[3],thumb?.23:.33);
    return {dh:+dh.toFixed(4),dd:+dd.toFixed(4),trim:[trim.x,trim.y]};
  }

  // Use an individual short window for each finger. A missing hand
  // erases no completed work. Thumbs use a wide space bar, never its centre.
  // Optional cross-row mode ('row') collects multi-key samples for a finger to
  // decouple tip-height parallax (dh) from anatomical pad retreat (dd).
  class Course{
    constructor(K,T,board,existing=null,strength=100){
      this.scale=Number.isFinite(strength)?clip(strength,40,150)/100:1;
      this.K=K;this.T=T;this.pad=true;this.sig=T.view(board);
      this.pose=Pose?Pose.estimate(board):null;
      this.entries=clean(existing)?.entries||Array(10).fill(null);
      this.status='intro';this.index=1;this.hint='';this.taps=[];
      this.rowTargets=[];this.rowStep=0;this.rowSamples=[];
      this.interrupt('');
    }
    get count(){return this.entries.filter(Boolean).length;}
    get cue(){
      if(this.status==='tap')return this.K.homes[this.index];
      if(this.status==='row')return this.rowTargets[this.rowStep]||null;
      return null;
    }
    get allow(){return !!this.count&&this.status==='review';}
    get model(){return clean({rev:1,view:this.sig,entries:this.entries});}
    get goal(){return this.cue?this.K.byId[this.cue]:this.K.byId[this.K.homes[this.index]];}
    interrupt(msg){
      this.windows=Array.from({length:10},()=>[]);this.progress=Array(10).fill(0);
      this.pending=null;this.last=null;this.hint=msg;
    }
    start(){this.status='run';this.interrupt('');}
    review(){if(this.count){this.status='review';this.interrupt('');}}
    retry(j){this.index=j;this.taps=[];this.status='tap';this.interrupt('');}
    retryRow(j){
      const targets=ROW_TARGETS[j];
      if(!targets)return this.retry(j);
      this.index=j;this.rowTargets=targets.slice();this.rowStep=0;this.rowSamples=[];
      this.status='row';this.interrupt('');
    }
    target(j){
      if(this.status==='row'&&j===this.index&&this.cue)return this.K.byId[this.cue];
      return this.K.byId[this.K.homes[j]];
    }
    near(j,r){
      const k=this.target(j);
      const ex=r.x+((r.px||0)+r.dx)*this.scale,ey=r.y+((r.py||0)+r.dy)*this.scale;
      if(j%5===0){
        return (Math.abs(r.x-k.x)<k.w/2&&Math.abs(r.y-k.y)<.68)||
               (Math.abs(ex-k.x)<k.w/2&&Math.abs(ey-k.y)<.68);
      }
      return (Math.abs(r.x-k.x)<.70&&Math.abs(r.y-k.y)<.76)||
             (Math.abs(ex-k.x)<.72&&Math.abs(ey-k.y)<.76);
    }
    fit(j,rows,n){
      const k=this.target(j),thumb=j%5===0;
      const keys=['x','y','dx','dy','px','py','pdx','pdy','rdx','rdy'];
      const agg=Object.fromEntries(keys.map(key=>[key,mid(rows,key)]));
      const ref=[agg.dx,agg.dy];
      const damp=n?.94:.78;
      const solved=fitPhysical([{...agg,target:k}],this.scale,thumb,damp,false);
      const entry={ref,trim:solved.trim,n};
      if(Math.abs(solved.dh)>=1e-4||Math.abs(solved.dd)>=1e-4){
        entry.dh=solved.dh;entry.dd=solved.dd;
      }
      this.entries[j]=entry;
    }
    fitMulti(j,samples){
      const thumb=j%5===0;
      const homeId=this.K.homes[j];
      const homeSample=samples.find(s=>s.keyId===homeId)||samples[0];
      const ref=[homeSample.dx,homeSample.dy];
      const solved=fitPhysical(samples,this.scale,thumb,.94,true);
      this.entries[j]={ref,trim:solved.trim,n:Math.min(6,samples.length),dh:solved.dh,dd:solved.dd,rows:samples.length};
    }
    feed(hands,board,t){
      if(!['run','tap','row'].includes(this.status))return;
      if(!this.T.matches(this.sig,board))return this.interrupt('请恢复原来的纸张和镜头位置');
      if(this.last!=null&&(t-this.last>215||t<=this.last))this.interrupt('');
      this.last=t;
      for(let j=0;j<10;j++){
        if((this.status==='tap'||this.status==='row')?j!==this.index:!!this.entries[j])continue;
        const h=hands[j<5?0:1],i=j%5,g=geometry(h,i,board);
        const track=this.windows[j];
        if(!g){
          track.length=0;this.progress[j]=0;
          if(this.status==='tap'||this.status==='row'){this.pending=null;this.hint='请露出'+this.K.fingerName(j)+'和手腕';}
          continue;
        }
        const tip=h.p[4*i+4],base=h.p[4*i+1],scale=3/h.span;
        const r={x:g.raw.x,y:g.raw.y,dx:g.move.x,dy:g.move.y,
          px:g.par.x,py:g.par.y,pdx:g.parDir.x,pdy:g.parDir.y,rdx:g.retDir.x,rdy:g.retDir.y,
          z:(tip.z-base.z)*scale,localX:(tip.x-base.x)*scale,localY:(tip.y-base.y)*scale,t};
        if(this.status==='tap'&&this.pending){
          const a=this.pending;
          const d=Math.hypot(r.localX-a.localX,r.localY-a.localY,(r.z-a.z)*1.45);
          if(distance(a,r)>=2.3){this.interrupt('请回到目标键重新放稳');return;}
          if(d>.19){
            a.frames++;track.length=0;
            if(a.frames>=2||d>.35){a.lift=true;this.hint='落回 '+this.K.label(this.cue)+' 中心，稍停一下';}
            a.began??=t;
            if(t-a.began>4800)this.interrupt('请放稳后再敲一次');
            continue;
          }
          if(!a.lift){a.frames=0;a.began=null;continue;}
        }
        if(!this.near(j,r)){
          track.length=0;this.progress[j]=0;
          if(this.status==='tap'||this.status==='row')this.hint='指腹对准 '+this.K.label(this.cue)+' 中心';
          continue;
        }
        if(track.length&&(distance(track[0],r)>.19||Math.abs(r.z-track[0].z)>.17))track.length=0;
        track.push(r);
        const needs=this.status==='run'?600:this.status==='row'?340:this.pending?100:240;
        this.progress[j]=clip((t-track[0].t)/needs,0,1);
        if(this.progress[j]<1||track.length<(this.status==='run'?6:this.status==='row'?5:3))continue;
        if(this.status==='run'){
          this.fit(j,track,0);track.length=0;this.hint='';
          if(this.count===10){this.review();return;}
        }else if(this.status==='row'){
          const keys=['x','y','dx','dy','px','py','pdx','pdy','rdx','rdy'];
          const row=Object.fromEntries(keys.map(k=>[k,mid(track,k)]));
          const keyId=this.cue;
          this.rowSamples.push({...row,keyId,target:this.K.byId[keyId]});
          track.length=0;this.progress[j]=0;this.rowStep++;
          if(this.rowStep>=this.rowTargets.length){
            this.fitMulti(j,this.rowSamples);
            this.review();return;
          }
          this.hint='已采 '+this.K.label(keyId)+'，移到 '+this.K.label(this.cue)+' 中心停稳';
        }else if(!this.pending){
          this.pending={...r,frames:0,lift:false};track.length=0;
          this.hint='轻抬再敲 '+this.K.label(this.cue);
        }else{
          const keys=['x','y','dx','dy','px','py','pdx','pdy','rdx','rdy'];
          const row=Object.fromEntries(keys.map(k=>[k,mid(track,k)]));
          if(this.taps.length&&distance(row,this.taps[0])>.36){
            this.taps=[];this.interrupt('两次落点差距较大，请重敲两次');return;
          }
          this.taps.push(row);track.length=0;
          if(this.taps.length===2){this.fit(j,this.taps,2);this.review();return;}
          this.pending={...r,frames:0,lift:false};this.hint='已采集一次，再敲一次';
        }
      }
    }
  }
  return {geometry,contact,clean,Course,ROW_TARGETS,H_DEFAULT,H_THUMB};
});
