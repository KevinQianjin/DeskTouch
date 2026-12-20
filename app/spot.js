/* Optional one-shot landing review. All camera geometry stays on this device.
   Use only a real stroke's own frame; never read the camera on a cloud click. */
(function(root,make){
  const node=typeof module!=='undefined'&&module.exports;
  const api=make(node?require('./key-engine'):root.DeskKeys);
  if(node)module.exports=api;else root.DeskSpot=api;
})(globalThis,function(K){
  'use strict';
  const size=224,span=2.80;
  const letter=id=>typeof id==='string'&&/^[a-z]$/.test(id);
  const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
  const ticks=x=>Math.round(x*100);
  const okPoint=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
  // Send integers measured in hundredths of a key pitch. Never include a
  // screen position, device name, user profile, camera matrix or trajectory.
  function evidence(e,choices){
    if(!e?.anchor?.paper||!okPoint(e.point)||!letter(e.id)||!Array.isArray(e.candidates)||
       !Number.isInteger(e.index)||e.index<0||e.index>9||e.index%5===0||
       !Number.isFinite(e.signalTime))return null;
    const keys=[];
    for(const c of e.candidates.slice(0,4)){
      const k=K.byId[c?.id];
      if(!k||!letter(k.id)||keys.some(r=>r.key===k.id)||choices&&!choices.includes(k.id)||
         k.id!==e.id&&!K.neighbours(e.id,k.id))continue;
      const off=c.correction||{x:0,y:0};
      if(!okPoint(off))continue;
      const dx=ticks(e.point.x-k.x-off.x),dy=ticks(e.point.y-k.y-off.y);
      if(Math.max(Math.abs(dx),Math.abs(dy))>150)continue;
      const value=Number.isFinite(c.prob)?clamp(c.prob,0,1):null;
      keys.push({key:k.id,dx,dy,score:value===null?-1:ticks(value)});
    }
    if(keys.length<2||keys[0].key!==e.id)return null;
    // The engine compares key rectangles using the largest axis. A diagonal
    // can have a smaller largest axis than a closer same-row neighbour. Keep
    // the displayed key first, and compare all available corrected centres
    // before limiting the one-shot preview to three letters.
    if(keys.length>3){
      const distance=k=>Math.hypot(k.dx,k.dy);
      const near=keys.slice(1).sort((a,b)=>distance(a)-distance(b)||b.score-a.score);
      keys.splice(1,3,...near.slice(0,2));
    }
    const direction=[0,1].map(i=>Number.isFinite(e.direction?.[i])?ticks(clamp(e.direction[i],-1,1)):0);
    return {keys,direction,finger:e.index};
  }
  function context(text,end){
    if(!Number.isInteger(end)||end<0||end>text.length)return '';
    const chunk=text.slice(Math.max(0,end-38),end);
    return chunk.match(/(?:^|[ \n])([a-z]{1,12} [a-z]{0,12}|[a-z]{1,12})$/)?.[1]||'';
  }
  function review(s){
    if(!s.files||s.outState!=='off'||s.paused||s.trial||s.training||s.course||s.composing||
       s.inputMode==='literal'||!s.active?.running||!s.live?.board?.paper||s.ed.start!==s.ed.end||
       s.ed.caps||s.ed.shift)return null;
    const pending=!!s.edge,prev=s.ed.last,stroke=pending?s.edge.record:prev?.event;
    if(!stroke||stroke.anchor!==s.live.board)return null;
    if(!pending&&(!letter(prev.char)||prev.char!==stroke.id||prev.at+1!==s.ed.start||
       s.ed.text[prev.at]!==prev.char))return null;
    const data=evidence(stroke,pending?s.edge.choices:null);
    if(!data)return null;
    const end=pending?s.ed.start:prev.at;
    const left=s.ed.text.slice(Math.max(0,end-80),end).split(/\s/).at(-1);
    if(/[^a-z]/.test(left)||s.ed.end<s.ed.text.length&&/\S/.test(s.ed.text[s.ed.end]))return null;
    return {stroke,pending,data,at:s.ed.start,text:s.ed.text,epoch:s.epoch,
      prefix:s.inputMode==='english'?context(s.ed.text,end):''};
  }
  function remains(s,draft){
    const r=review(s);
    return !!(draft&&r&&draft.stroke===r.stroke&&draft.at===r.at&&draft.epoch===r.epoch&&
      draft.text===r.text&&draft.pending===r.pending&&draft.prefix===r.prefix&&
      JSON.stringify(draft.data)===JSON.stringify(r.data));
  }
  function geometry(board,x,y){
    const p=board.image(x,y);
    return {x:board.flipX?1-p.x:p.x,y:board.flipY?1-p.y*board.aspect:p.y*board.aspect};
  }
  // Strip optional browser colour profiles and metadata before displaying
  // the exact same JPEG that the user may later choose to send.
  function minimalJpeg(url){
    const head='data:image/jpeg;base64,';
    if(!url.startsWith(head)||url.length>131072)return '';
    try{
      const bytes=atob(url.slice(head.length)),u=i=>bytes.charCodeAt(i);
      if(u(0)!==255||u(1)!==216||u(bytes.length-2)!==255||u(bytes.length-1)!==217)return '';
      let out=bytes.slice(0,2);
      for(let i=2;i<bytes.length-2;){
        if(u(i)!==255)return '';
        const n=256*u(i+2)+u(i+3),type=u(i+1);
        if(!Number.isFinite(n)||n<2||i+n+2>bytes.length-2)return '';
        if(type===218){
          const clean=head+btoa(out+bytes.slice(i));
          return clean.length<=96000?clean:'';
        }
        if(type<224)out+=bytes.slice(i,i+n+2);
        i+=n+2;
      }
    }catch{}
    return '';
  }
  const extent=b=>[[0,-2.49],[15,-2.49],[15,2.49],[0,2.49]].map(([x,y])=>geometry(b,x,y));
  function safeArea(b){
    if(!b?.paper||typeof b.image!=='function'||!(b.aspect>0))return null;
    const pts=extent(b);
    if(!pts.every(p=>okPoint(p)&&p.x>-.01&&p.x<1.01&&p.y>-.01&&p.y<1.01))return null;
    const xs=pts.map(q=>q.x),ys=pts.map(q=>q.y);
    const x=Math.max(0,Math.min(...xs)),y=Math.max(0,Math.min(...ys)),
          w=Math.min(1,Math.max(...xs))-x,h=Math.min(1,Math.max(...ys))-y;
    return w>.12&&h>.06?{pts,x,y,w,h}:null;
  }
  // A few reduced, paper-masked frames in memory only when the user explicitly
  // arms the local crop preview. When inactive, no canvas or pixels are kept.
  class Frames{
    constructor(){this.clear();}
    clear(){this.frames=[];this.last=null;this.board=null;this.area=null;}
    capture(packet,board){
      try{
        if(board!==this.board){
          this.clear();this.board=board;this.area=safeArea(board);
        }
        const q=this.area,b=packet?.bitmap;
        if(!q||!b?.width||!b.height||Math.abs(b.width/b.height-board.aspect)>.02)return;
        const w=Math.min(960,Math.ceil(q.w*b.width)),h=Math.min(550,Math.ceil(q.h*b.height));
        if(w<100||h<42)return;
        const stale=this.frames.length>=12?this.frames.shift():null;
        const canvas=stale?.canvas||document.createElement('canvas');
        if(canvas.width!==w)canvas.width=w;
        if(canvas.height!==h)canvas.height=h;
        const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
        ctx.save();ctx.fillStyle='#161616';ctx.fillRect(0,0,w,h);
        ctx.beginPath();
        for(const [i,p] of q.pts.entries())ctx[i?'lineTo':'moveTo']((p.x-q.x)*w/q.w,(p.y-q.y)*h/q.h);
        ctx.closePath();ctx.clip();
        ctx.drawImage(b,q.x*b.width,q.y*b.height,q.w*b.width,q.h*b.height,0,0,w,h);ctx.restore();
        this.frames.push({canvas,t:packet.t,epoch:packet.epoch});
        while(this.frames[0]?.t<packet.t-490)this.frames.shift();
      }catch{this.clear();}
    }
    // Sample a fixed region centred over the candidates shown in the preview.
    // It cannot expand to the whole camera. Preserve orientation even if the
    // paper is upside-down or mirrored. Dark pixels mask the keyboard edges.
    take(e,epoch,choices){
      this.last=null;
      const d=evidence(e,choices),b=this.board;
      if(!d||!b||b!==e.anchor)return;
      const frame=this.frames.find(f=>f.epoch===epoch&&f.t===(e.contactTime??e.signalTime));
      if(!frame)return;
      try{
        const selected=d.keys.map(r=>K.byId[r.key]);
        const mid=ns=>(Math.min(...ns)+Math.max(...ns))*.5;
        const cx=mid(selected.map(k=>k.x)),cy=mid(selected.map(k=>k.y));
        const img=frame.canvas,ctx=img.getContext('2d'),q=this.area;
        const pts=[-1,1].flatMap(j=>[-1,1].map(i=>geometry(b,cx+i*span*.5,cy+j*span*.5)));
        const px=p=>(p.x-q.x)*img.width/q.w,py=p=>(p.y-q.y)*img.height/q.h;
        const x0=clamp(Math.floor(Math.min(...pts.map(px)))-1,0,img.width);
        const y0=clamp(Math.floor(Math.min(...pts.map(py)))-1,0,img.height);
        const w=Math.min(img.width,Math.ceil(Math.max(...pts.map(px)))+2)-x0;
        const h=Math.min(img.height,Math.ceil(Math.max(...pts.map(py)))+2)-y0;
        if(w<24||h<18||w>img.width*.50||h>img.height*.95)return;
        const raw=ctx.getImageData(x0,y0,w,h).data;
        const canvas=document.createElement('canvas');
        canvas.height=canvas.width=size;
        const dst=canvas.getContext('2d',{alpha:false}),out=dst.createImageData(size,size);
        let visible=0;
        for(let j=0;j<size;j++)for(let i=0;i<size;i++){
          const x=cx+span*((i+.5)/size-.5),y=cy+span*((j+.5)/size-.5);
          const z=(j*size+i)*4;
          out.data[z+3]=255;
          if(x<.01||x>14.99||y< -2.48||y>2.48)continue;
          const p=geometry(b,x,y),u=Math.floor(px(p))-x0,v=Math.floor(py(p))-y0;
          if(!(u>=0&&u<w&&v>=0&&v<h))continue;
          const k=(v*w+u)*4;
          out.data[z]=raw[k];out.data[z+1]=raw[k+1];out.data[z+2]=raw[k+2];visible++;
        }
        if(visible>=size*size*.68){
          dst.putImageData(out,0,0);
          this.last={canvas,stroke:e,epoch};
        }
      }catch{this.last=null;}
    }
    preview(e,epoch){
      if(!this.last||this.last.epoch!==epoch||this.last.stroke!==e)return '';
      try{
        const url=this.last.canvas.toDataURL('image/jpeg',.90);
        return minimalJpeg(url);
      }catch{return '';}
    }
  }
  return {evidence,review,remains,context,geometry,minimalJpeg,safeArea,Frames};
});
