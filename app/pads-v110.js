/* DeskTouch 1.1. Estimate the contact patch in paper coordinates.
   All lengths are relative to key pitch. No stored images or joint tracks. */
(function(root,make){
  const api=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DeskPads110=api;
})(globalThis,function(){
  'use strict';
  const clip=(x,l,h)=>Math.max(l,Math.min(x,h));
  const norm=(x,y)=>Math.hypot(x,y);
  const med=a=>{const s=a.slice().sort((a,b)=>a-b);return .5*(s[s.length>>1]+s[(s.length-1)>>1]);};
  const mid=(a,k)=>med(a.map(v=>v[k]));
  const distance=(a,b)=>norm(a.x-b.x,a.y-b.y);
  const limit=(x,y,r)=>{const k=r/Math.max(r,norm(x,y));return {x:x*k,y:y*k};};
  const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
  const small=(v,n,max)=>Array.isArray(v)&&v.length===n&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<=max);
  function clean(m){
    if(!m||m.rev!==1||!small(m.view,11,2)||![0,1].includes(m.view[0])||![0,1].includes(m.view[1])||
       m.view[2]<.012||m.view[2]>.101||!Array.isArray(m.entries)||m.entries.length!==10||!m.entries.some(Boolean))return null;
    const entries=[];
    for(const v of m.entries){
      if(v===null){entries.push(null);continue;}
      if(!v||!small(v.trim,2,.33)||norm(...v.trim)>.331||!small(v.ref,2,.46)||norm(...v.ref)>.461||
         !Number.isInteger(v.n)||v.n<0||v.n>2)return null;
      entries.push({trim:v.trim.slice(),ref:v.ref.slice(),n:v.n});
    }
    return {rev:1,view:m.view.slice(),entries};
  }
  // Rotate the displacement with the last phalanx. A foreshortened
  // segment and stronger flex reduce the retreat. Use only a local
  // projection of the vector, never the joint as a second paper point.
  function geometry(hand,i,board){
    if(!board?.paper||!hand?.visible?.[i]||!Number.isFinite(hand.span)||hand.span<.032||hand.facing<-.1)return null;
    const id=4*(i+1),tip=hand.p[id],end=hand.p[id-1],mid=hand.p[id-2];
    if(![tip,end,mid].every(finite))return null;
    const x=end.x-tip.x,y=end.y-tip.y,z=end.z-tip.z;
    const u=mid.x-end.x,v=mid.y-end.y,w=mid.z-end.z;
    const len=Math.hypot(x,y,z),prev=Math.hypot(u,v,w);
    if(Math.min(len,prev)<.012*hand.span||Math.max(len,prev)>1.05*hand.span)return null;
    const flat=clip(norm(x,y)/len,0,1);
    const bend=clip((x*u+y*v+z*w)/(len*prev),0,1);
    const thumb=i===0;
    const blend=thumb?.19:.09;
    const rx=x*(1-blend)+u*blend*len/prev,ry=y*(1-blend)+v*blend*len/prev;
    const fraction=(thumb?.32:.475)*(.42+.58*flat)*(.54+.46*bend);
    const raw=board.grid(tip);
    const half=board.grid({x:tip.x+rx*.2,y:tip.y+ry*.2});
    if(![raw.x,raw.y,half.x,half.y].every(Number.isFinite))return null;
    const move=limit((half.x-raw.x)*5*fraction,(half.y-raw.y)*5*fraction,thumb?.32:.46);
    return {raw,move,flat,bend};
  }
  function contact(g,entry,strength=100){
    if(!g)return null;
    const scale=Number.isFinite(strength)?clip(strength,40,150)/100:1;
    const dx=g.move.x*scale+(entry?.trim[0]||0),dy=g.move.y*scale+(entry?.trim[1]||0);
    const shift=limit(dx,dy,.66);
    const ref=entry?.ref||[0,.26];
    return {tip:g.raw,x:g.raw.x+shift.x,y:g.raw.y+shift.y,shift,shape:[g.move.x,g.move.y],ref,scale};
  }
  // Use an individual short window for each finger. A missing hand
  // erases no completed work. Thumbs use a wide space bar, never its centre.
  class Course{
    constructor(K,T,board,existing=null,strength=100){
      this.scale=Number.isFinite(strength)?clip(strength,40,150)/100:1;
      this.K=K;this.T=T;this.pad=true;this.sig=T.view(board);
      this.entries=clean(existing)?.entries||Array(10).fill(null);
      this.status='intro';this.index=1;this.hint='';this.taps=[];this.interrupt('');
    }
    get count(){return this.entries.filter(Boolean).length;}
    get cue(){return this.status==='tap'?this.K.homes[this.index]:null;}
    get allow(){return !!this.count&&this.status==='review';}
    get model(){return clean({rev:1,view:this.sig,entries:this.entries});}
    get goal(){return this.K.byId[this.K.homes[this.index]];}
    interrupt(msg){
      this.windows=Array.from({length:10},()=>[]);this.progress=Array(10).fill(0);
      this.pending=null;this.last=null;this.hint=msg;
    }
    start(){this.status='run';this.interrupt('');}
    review(){if(this.count){this.status='review';this.interrupt('');}}
    retry(j){this.index=j;this.taps=[];this.status='tap';this.interrupt('');}
    target(j){return this.K.byId[this.K.homes[j]];}
    near(j,r){
      const k=this.target(j);
      if(j%5===0)return Math.abs(r.x-k.x)<k.w/2&&Math.abs(r.y-k.y)<.68;
      return Math.abs(r.x-k.x)<.70&&Math.abs(r.y-k.y)<.76;
    }
    fit(j,rows,n){
      const k=this.target(j),thumb=j%5===0;
      const ref=[mid(rows,'dx'),mid(rows,'dy')];
      const ex=thumb?0:k.x-mid(rows,'x')-ref[0]*this.scale,ey=k.y-mid(rows,'y')-ref[1]*this.scale;
      const trim=limit(ex*(n?.94:.78),ey*(n?.94:.78),thumb?.23:.33);
      this.entries[j]={ref,trim:[trim.x,trim.y],n};
    }
    feed(hands,board,t){
      if(!['run','tap'].includes(this.status))return;
      if(!this.T.matches(this.sig,board))return this.interrupt('请恢复原来的纸张和镜头位置');
      if(this.last!=null&&(t-this.last>215||t<=this.last))this.interrupt('');
      this.last=t;
      for(let j=0;j<10;j++){
        if(this.status==='tap'?j!==this.index:!!this.entries[j])continue;
        const h=hands[j<5?0:1],i=j%5,g=geometry(h,i,board);
        const track=this.windows[j];
        if(!g){
          track.length=0;this.progress[j]=0;
          if(this.status==='tap'){this.pending=null;this.hint='请露出'+this.K.fingerName(j)+'和手腕';}
          continue;
        }
        const tip=h.p[4*i+4],base=h.p[4*i+1],scale=3/h.span;
        const r={x:g.raw.x,y:g.raw.y,dx:g.move.x,dy:g.move.y,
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
        if(!this.near(j,r)){track.length=0;this.progress[j]=0;if(this.status==='tap')this.hint='对准 '+this.K.label(this.cue)+' 中心';continue;}
        if(track.length&&(distance(track[0],r)>.19||Math.abs(r.z-track[0].z)>.17))track.length=0;
        track.push(r);
        const needs=this.status==='run'?600:this.pending?100:240;
        this.progress[j]=clip((t-track[0].t)/needs,0,1);
        if(this.progress[j]<1||track.length<(this.status==='run'?6:3))continue;
        if(this.status==='run'){
          this.fit(j,track,0);track.length=0;this.hint='';
          if(this.count===10){this.review();return;}
        }else if(!this.pending){
          this.pending={...r,frames:0,lift:false};track.length=0;
          this.hint='轻抬再敲 '+this.K.label(this.cue);
        }else{
          const row=Object.fromEntries(['x','y','dx','dy'].map(k=>[k,mid(track,k)]));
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
  return {geometry,contact,clean,Course};
});
