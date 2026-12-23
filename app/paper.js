/* DeskTouch Paper 01. Millimetres, projective map and four independently coded targets.
   Pure JavaScript for the local capture worker, renderer and reproducible tests. */
(function(root,make){
  const api=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DeskPaper=api;
})(globalThis,function(){
  'use strict';
  const sheet={"page":[297,210],"pitch":19.05,"axis":99.5,"edge":21,"centres":[[20,20],[277,20],[277,190],[20,190]],"bits":[4583,4798,5245,6098]};
  const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
  const length=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const mean=(xs)=>xs.reduce((v,a)=>v+a,0)/xs.length;
  const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  const square=[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
  // Solve four point correspondences with partial pivoting. Reject degenerate views.
  function map(src,dst){
    const rows=[];
    for(let i=0;i<4;i++){
      const {x,y}=src[i],X=dst[i].x,Y=dst[i].y;
      rows.push([x,y,1,0,0,0,-x*X,-y*X,X],[0,0,0,x,y,1,-x*Y,-y*Y,Y]);
    }
    for(let i=0;i<8;i++){
      let best=i;
      for(let j=i+1;j<8;j++)if(Math.abs(rows[j][i])>Math.abs(rows[best][i]))best=j;
      if(Math.abs(rows[best][i])<1e-10)return null;
      [rows[best],rows[i]]=[rows[i],rows[best]];
      const p=rows[i][i];for(let k=i;k<9;k++)rows[i][k]/=p;
      for(let j=0;j<8;j++)if(j!==i){
        const f=rows[j][i];for(let k=i;k<9;k++)rows[j][k]-=f*rows[i][k];
      }
    }
    return rows.map(r=>r[8]);
  }
  function xy(m,x,y){
    const d=m[6]*x+m[7]*y+1;
    return {x:(m[0]*x+m[1]*y+m[2])/d,y:(m[3]*x+m[4]*y+m[5])/d};
  }
  const unit=sheet.pitch,x0=(sheet.page[0]-15*unit)/2;
  const refs=sheet.centres.map(([x,y])=>({x:(x-x0)/unit,y:(y-sheet.axis)/unit}));
  const codes=[];
  // The 32 rotations and reflections have pairwise Hamming distance >= 6.
  for(const [id,code] of sheet.bits.entries())for(let d=0;d<8;d++){
    let bits=0;
    for(let t=0;t<16;t++){
      let x=t%4,y=t>>2;
      if(d&1)x=3-x;if(d&2)y=3-y;if(d&4)[x,y]=[y,x];
      bits|=((code>>(4*y+x))&1)<<t;
    }
    codes.push({bits,id});
  }
  function decode(gray,w,h,quad){
    const M=map(square,quad);if(!M)return;
    const cell=(i,j)=>{
      const p=xy(M,(i+.5)/6,(j+.5)/6);
      const x=Math.round(p.x),y=Math.round(p.y),k=y*w+x;
      if(x<1||x>=w-1||y<1||y>=h-1)return NaN;
      return (gray[k]*4+gray[k-1]+gray[k+1]+gray[k+w]+gray[k-w])/8;
    };
    const inner=[],edge=[];
    for(let j=0;j<6;j++)for(let i=0;i<6;i++){
      const v=cell(i,j);if(!Number.isFinite(v))return;
      if(i*j===0||i===5||j===5)edge.push(v);else inner.push(v);
    }
    const sorted=inner.slice().sort((a,b)=>a-b);
    const light=sorted[12],dark=sorted[3],contrast=light-dark;
    if(contrast<42)return;
    const level=(light+dark)*.5;
    if(edge.filter(v=>v>level).length>1||mean(edge)>level-contrast*.18)return;
    const bits=inner.reduce((code,v,i)=>code|((v>level?1:0)<<i),0);
    for(const item of codes){
      const delta=bits^item.bits;
      if(delta&(delta-1))continue;
      const p=xy(M,.5,.5);
      return {id:item.id,x:(p.x+.5)/w,y:(p.y+.5)/h,quality:contrast-(delta?24:0)};
    }
  }
  function detect(data,w,h){
    if(!data||w<120||h<100||data.length<w*h)return Array(4).fill(null);
    const stride=data.length>=4*w*h?4:data.length>=3*w*h?3:1;
    const size=w*h,W=w+1,gray=new Uint8Array(size),mask=new Uint8Array(size);
    const sums=new Int32Array((w+1)*(h+1)),queue=new Int32Array(size);
    for(let y=0,i=0;y<h;y++){
      let s=0;
      for(let x=0;x<w;x++,i++){
        const k=i*stride,g=stride===1?data[k]:(data[k]+2*data[k+1]+data[k+2])>>2;
        gray[i]=g;s+=g;sums[(y+1)*W+x+1]=s+sums[y*W+x+1];
      }
    }
    const r=Math.max(12,Math.round(.043*w));
    for(let y=1;y<h-1;y++){
      const a=Math.max(0,y-r),b=Math.min(h,y+r+1);
      for(let x=1,i=y*w+x;x<w-1;x++,i++){
        if(gray[i]>212)continue;
        const l=Math.max(0,x-r),u=Math.min(w,x+r+1);
        const sum=sums[b*W+u]-sums[a*W+u]-sums[b*W+l]+sums[a*W+l];
        if((gray[i]+16)*(b-a)*(u-l)<sum)mask[i]=1;
      }
    }
    const found=Array(4).fill(null),moves=[-1,1,-w,w];
    for(let i=w+1;i<size-w;i++){
      if(!mask[i])continue;
      let count=1,lo=w,hi=0,top=h,btm=0;
      mask[i]=0;queue[0]=i;
      for(let z=0;z<count;z++){
        const j=queue[z],x=j%w,y=(j/w)|0;
        lo=Math.min(lo,x);hi=Math.max(hi,x);top=Math.min(top,y);btm=Math.max(btm,y);
        for(let k=0;k<4;k++){
          const a=j+moves[k];if(mask[a]){mask[a]=0;queue[count++]=a;}
        }
      }
      const dx=hi-lo+1,dy=btm-top+1;
      if(count<86||dx<13||dy<12||dx>w*.18||dy>w*.18||Math.min(dx,dy)<.23*Math.max(dx,dy)||count<.19*dx*dy)continue;
      const far=(p,other,sign)=>{
        let best=-1,chosen=null;
        for(let j=0;j<count;j++){
          const q=queue[j],x=q%w,y=(q/w)|0;
          const score=other?sign*((other.x-p.x)*(y-p.y)-(other.y-p.y)*(x-p.x)):(x-p.x)**2+(y-p.y)**2;
          if(score>best){best=score;chosen={x,y};}
        }
        return chosen;
      };
      const a=far({x:(lo+hi)/2,y:(top+btm)/2}),c=far(a),b=far(a,c,-1),d=far(a,c,1);
      if(!b||!d)continue;
      const quad=[a,b,c,d],area=(cross(a,b,c)+cross(a,c,d))/2;
      if(area<dx*dy*.37||count<area*.42||count>area*1.08)continue;
      if(quad.some((p,j)=>length(p,quad[(j+1)%4])<9))continue;
      const tag=decode(gray,w,h,quad);
      if(tag&&(!found[tag.id]||tag.quality>found[tag.id].quality))found[tag.id]=tag;
    }
    return found;
  }
  function fit(points,aspect){
    if(points?.length!==4||!points.every(Boolean)||!(aspect>0))return null;
    // Orient the displayed camera feed to the printed tag IDs.
    const flipX=points[1].x<points[0].x,flipY=points[3].y<points[0].y;
    const q=points.map(p=>({x:flipX?1-p.x:p.x,y:(flipY?1-p.y:p.y)/aspect}));
    const len=q.map((p,i)=>length(p,q[(i+1)%4]));
    if(q.some((p,i)=>cross(p,q[(i+1)%4],q[(i+2)%4])<.012))return null;
    if(Math.min(...len)<.077||Math.max(len[0],len[2])<.23||Math.max(...len)/Math.min(...len)>5.4)return null;
    if(q[1].x-q[0].x<len[0]*.6||q[3].y-q[0].y<len[3]*.5)return null;
    const direct=map(refs,q),inverse=map(q,refs);
    if(!direct||!inverse)return null;
    const origin=xy(direct,6.75,0),one=xy(direct,7.75,0),pitch=length(origin,one);
    if(!Number.isFinite(pitch)||pitch<.012||pitch>.10)return null;
    return {paper:true,flipX,flipY,pitch,aspect,x:origin.x,y:origin.y,corners:q,
      grid:p=>xy(inverse,p.x,p.y),image:(x,y)=>xy(direct,x,y)};
  }
  class Lock{
    constructor(){this.reset();}
    reset(){this.fine=[];this.correction=0;this.board=null;this.batch=[];this.anchor=null;this.count=0;this.last=0;this.reason='scan';}
    tick(p,t,aspect,allowFine=false){
      if(!allowFine)this.fine=[];
      if(p==null){
        if(this.board&&t-this.last>2100)this.reset();
        return this.board;
      }
      const count=p.filter(Boolean).length;this.count=count;
      const difference=(a,b)=>Math.max(...a.map((v,i)=>v&&b[i]?Math.hypot(v.x-b[i].x,(v.y-b[i].y)/aspect):0));
      if(this.board){
        const drift=difference(p,this.anchor);
        if(drift<Math.max(.006,this.board.pitch*.18)){
          if(count>=2)this.last=t;
          const scale=this.board.pitch;
          if(allowFine&&count===4&&drift>.065*scale&&drift<.18*scale){
            if(this.fine.length&&difference(p,this.fine[0])>.04*scale)this.fine=[];
            this.fine.push(p);
            if(this.fine.length>=4){
              const anchor=p.map((_,i)=>({x:mean(this.fine.map(v=>v[i].x)),y:mean(this.fine.map(v=>v[i].y))}));
              const board=fit(anchor,aspect);
              if(board){this.board=board;this.anchor=anchor;this.correction=drift/scale;}
              this.fine=[];
            }
          }else this.fine=[];
          if(t-this.last<=1800){this.reason=count===4?'locked':'partial';return this.board;}
        }
        this.reset();this.count=count;this.reason=drift?'move':'scan';
      }
      if(count!==4){this.batch=[];return null;}
      if(!fit(p,aspect)){this.batch=[];this.reason='angle';return null;}
      if(this.batch.length&&difference(p,this.batch[0])>.006)this.batch=[];
      this.batch.push(p);this.reason='steady';
      if(this.batch.length<3)return null;
      this.anchor=p.map((_,i)=>({x:mean(this.batch.map(v=>v[i].x)),y:mean(this.batch.map(v=>v[i].y))}));
      this.board=fit(this.anchor,aspect);this.batch=[];this.last=t;this.reason='locked';return this.board;
    }
  }
  return {sheet,codes,detect,fit,Lock,map,xy,refs};
});
