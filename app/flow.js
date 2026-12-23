/* DeskTouch 4 · sparse, bidirectionally checked motion on real camera frames.
   All pixel coordinates here are oriented, aspect-correct sensor coordinates.
   No points from this tracker are reported as neural-network landmarks. */
(function(root,make){
  const api=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DeskFlow=api;
})(globalThis,function(){
 'use strict';
 const clip=(a,l,h)=>Math.max(l,Math.min(h,a));
 const norm=Math.hypot;
 function sample(p,w,x,y){
   const i=(y|0)*w+(x|0),u=x-(x|0),v=y-(y|0);
   return (1-v)*(p[i]*(1-u)+p[i+1]*u)+v*(p[i+w]*(1-u)+p[i+w+1]*u);
 }
 // Discrete, brightness-compensated search followed by a Lucas-Kanade
 // refinement. Use a second independent reverse search on every patch.
 function match(a,b,x,y,r,reach){
   const {w,h,pix:p}=a,q=b.pix,edge=r+reach+3;
   x=Math.round(x);y=Math.round(y);
   if(x<edge||x>=w-edge||y<edge||y>=h-edge||w!==b.w||h!==b.h)return null;
   let xx=0,yy=0,xy=0,min=255,max=0,base=y*w+x;
   for(let j=-r;j<=r;j+=2)for(let i=-r;i<=r;i+=2){
     const k=base+j*w+i,v=p[k],gx=(p[k+1]-p[k-1])*.5,gy=(p[k+w]-p[k-w])*.5;
     min=Math.min(min,v);max=Math.max(max,v);xx+=gx*gx;yy+=gy*gy;xy+=gx*gy;
   }
   const det=xx*yy-xy*xy;
   if(max-min<16||det<42*(xx+yy+1))return null;
   let best=Infinity,dx=0,dy=0,still=0,err=0;
   const cost=(u,v)=>{
     let sum=0,sq=0,n=0,shift=v*w+u;
     for(let j=-r;j<=r;j+=2)for(let i=-r;i<=r;i+=2){
       const k=base+j*w+i,d=p[k]-q[k+shift];sum+=d;sq+=d*d;n++;
     }
     const mse=(sq-.90*sum*sum/n)/n;
     if(!u&&!v)still=Math.sqrt(mse);
     const c=mse+.80*(u*u+v*v);
     if(c<best){best=c;dx=u;dy=v;err=Math.sqrt(mse);}
   };
   cost(0,0);
   if(still<2.3)return {dx:0,dy:0,err:still,still};
   for(let v=-reach;v<=reach;v+=2)for(let u=-reach;u<=reach;u+=2)cost(u,v);
   const bx=dx,by=dy;
   for(let v=by-1;v<=by+1;v++)for(let u=bx-1;u<=bx+1;u++)cost(u,v);
   // A one-pixel phase error can hide thin edges on the coarse grid.
   if(err>7&&still>10){
     for(let v=-reach;v<=reach;v++)for(let u=-reach;u<=reach;u++)
       if((v&1)||(u&1))cost(u,v);
   }
   if(err>23||err>.9*still&&still>11)return null;
   let sx=0,sy=0;
   for(let j=-r;j<=r;j+=2)for(let i=-r;i<=r;i+=2){
     const k=base+j*w+i,d=p[k]-sample(q,w,x+i+dx,y+j+dy);
     sx+=(p[k+1]-p[k-1])*.5*d;sy+=(p[k+w]-p[k-w])*.5*d;
   }
   return {dx:dx+clip((yy*sx-xy*sy)/det,-.65,.65),dy:dy+clip((xx*sy-xy*sx)/det,-.65,.65),err,still};
 }
 function checked(a,b,x,y,r=4,reach=6){
   const f=match(a,b,x,y,r,reach);
   if(!f)return null;
   const g=match(b,a,x+f.dx,y+f.dy,r,reach);
   if(!g||norm(g.dx+f.dx,g.dy+f.dy)>1.25)return null;
   return f;
 }
 function step(a,b,x,y,scale){
   const r=clip(Math.round(scale*.215),3,6),reach=scale>=17?6:4;
   const set=[];
   for(const h of [-.15,.15,0]){
     const v=checked(a,b,x+scale*h,y+(h?.055:.21)*scale,r,reach);
     if(v)set.push(v);
   }
   let pair,gap=Infinity;
   for(let i=0;i<set.length;i++)for(let j=0;j<i;j++){
     const u=set[i],v=set[j],d=norm(u.dx-v.dx,u.dy-v.dy);
     if(d<gap){gap=d;pair=[u,v];}
   }
   if(gap>1.35)return null;
   const [u,v]=pair;
   return {dx:(u.dx+v.dx)*.5,dy:(u.dy+v.dy)*.5,
     quality:clip(1-(u.err+v.err)/80-gap*.17,0,1),energy:clip(((u.still+v.still)*.5-3)/29,0,1)};
 }
 // Trace back from a measured tip. Unreliable gaps end a track. A broad
 // vertical sweep or a crossing into the next row is not a down-up tap.
 function pulse(path,pose,axis,tip){
   let best=null;
   const u=axis.x,v=axis.y;
   if(!pose?.valid||pose.weight<.18||!Number.isFinite(u+v))return null;
   for(let k=1;k<path.length-1;k++){
     const a=path[k-1],b=path[k],c=path[k+1];
     let along=(b.x-a.x)*u+(b.y-a.y)*v;
     let cross=Math.abs((b.x-a.x)*v-(b.y-a.y)*u);
     if(k>1&&b.t-path[k-2].t<=91){
       const p=path[k-2],z=(a.x-p.x)*u+(a.y-p.y)*v;
       if(z>.04&&along>.035){along+=z;cross+=Math.abs((a.x-p.x)*v-(a.y-p.y)*u);}
     }
     const after=(c.x-b.x)*u+(c.y-b.y)*v;
     const side=Math.abs((c.x-b.x)*v-(c.y-b.y)*u);
     if(along<.103||along>.93||cross>Math.min(.18,along*.61)||side>.165||
        after>Math.min(.062,along*.30)||b.energy<.13||b.quality<.53||c.quality<.43)continue;
     const delta=norm(tip.x-b.x,tip.y-b.y);
     if(delta>.82)continue;
     const rebound=after<-.055&&-after>along*.18;
     const strength=clip(along*.57+Math.min(.21,-after*.37)+b.energy*.29+b.quality*.11-cross*.55,0,.88);
     if(!best||strength>best.strength){
        best={t:b.t,dx:b.x-tip.x,dy:b.y-tip.y,along,cross,after,rebound,strength,energy:b.energy,quality:b.quality};
        // Unevenly sampled quadratic vertex along the descent axis.
        // Retain the observed stop for older readers and A/B tests.
        const left=b.t-a.t,right=c.t-b.t;
        if(rebound&&Math.min(b.quality,c.quality)>.68&&Math.min(left,right)>=7&&Math.max(left,right)<=68){
          const inSpeed=((b.x-a.x)*u+(b.y-a.y)*v)/left,outSpeed=after/right;
          const curve=(inSpeed-outSpeed)/(left+right);
          if(inSpeed>0&&curve>0){
            const offset=clip((inSpeed/curve-left)/2,-left*.4,right*.4);
            const advance=Math.min(.063,curve*offset*offset);
            best.peak={t:b.t+offset,dx:best.dx+advance*u,dy:best.dy+advance*v};
          }
        }
      }
   }
   return best;
 }
 class Bank{
   constructor(){this.reset();}
   reset(){this.buffer=[];this.count=0;this.times=[];this.measured=0;this.checked=0;this.fps=0;this.p95=0;this.since=-Infinity;}
   add(f){
     const last=this.buffer.at(-1);
     if(!Number.isFinite(f.t)||!Number.isInteger(f.seq)||!f.pix||f.pix.length!==f.w*f.h||
        last&&(f.t<=last.t||f.seq<=last.seq))return false;
     if(last&&(f.token!==last.token||f.w!==last.w||f.h!==last.h))this.reset();
     this.buffer.push(f);this.count++;
     while(this.buffer.length>22||this.buffer[0].t<f.t-520)this.buffer.shift();
     this.times.push(f.t);
     while(this.times.length>1&&this.times[0]<f.t-2000)this.times.shift();
     if(f.t-this.since>450&&this.times.length>3){
       const d=this.times.slice(1).map((t,i)=>t-this.times[i]).sort((a,b)=>a-b);
       this.fps=+(1000*d.length/(f.t-this.times[0])).toFixed(1);
       this.p95=Math.round(d[Math.ceil(.95*d.length)-1]);this.since=f.t;
     }
     return true;
   }
   measure(raw,t,seq,board,pose){
     const pos=this.buffer.findIndex(f=>f.seq===seq&&f.t===t);
     if(pos<2||!board||!pose?.valid||pose.weight<.18)return null;
     const f=this.buffer[pos],scale=board.pitch*f.w,aspect=board.aspect;
     if(scale<8)return null;
     const groups=[];
     for(let h of raw){
       const out=Array(5).fill(null),segments=[0,0,0,0,0];groups.push({out,segments});
       for(let i=0;i<5;i++){
         const tip=h.points?.[4*(i+1)];if(!tip||h.clipped?.[i])continue;
         let x=tip.x*f.w,y=tip.y*f.w/aspect;
         const at=board.grid({x:x/f.w,y:y/f.w});
         if(at.x<-.5||at.x>15.5||Math.abs(at.y)>3.5)continue;
         const len=norm(pose.cx-at.x,pose.cy-at.y);
         if(len<.75)continue;
         const path=[{...at,t,quality:1,energy:0}];
         this.checked++;
         for(let k=pos;k>0&&k>pos-6;k--){
           const a=this.buffer[k],b=this.buffer[k-1];
           if(a.t-b.t>78||a.t-b.t<7||t-b.t>205)break;
           const d=step(a,b,x,y,scale);if(!d)break;
           x+=d.dx;y+=d.dy;segments[i]++;
           const p=board.grid({x:x/f.w,y:y/f.w});
           Object.assign(path[0],{quality:d.quality,energy:d.energy});
           path.unshift({...p,t:b.t});
         }
         if(path.length<3)continue;
         this.measured++;
         out[i]=pulse(path,pose,{x:(pose.cx-at.x)/len,y:(pose.cy-at.y)/len},at);
       }
       // A palm set-down moves several fingers simultaneously. Require an
       // isolated stroke, with a margin even when two neighbours co-move.
       for(const p of out)if(p)p.near=out.filter(q=>q&&q!==p&&Math.abs(q.t-p.t)<51&&q.strength>p.strength*.64).length;
     }
     return groups;
   }
 }
 return {checked,pulse,step,Bank};
});
