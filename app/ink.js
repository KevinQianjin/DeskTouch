/* Optional paper evidence. Store only three scalar reference statistics
   per key in RAM. Never emit from this lane or learn from a covered sheet. */
(function(root,make){
 const m=make();
 if(typeof module!=='undefined'&&module.exports)module.exports=m;else root.DeskInk=m;
})(globalThis,function(){
 'use strict';
 function measure(s,x,y,r){
   const {data,w,h}=s;
   if(x<r||x+r>=w||y<r||y+r>=h||r<3)return null;
   const values=[];
   for(let v=y-r;v<=y+r;v++)for(let u=x-r;u<=x+r;u++){
     const i=(v*w+u)*4;
     values.push((data[i]+2*data[i+1]+data[i+2])/4);
   }
   values.sort((a,b)=>a-b);
   const q=p=>values[Math.floor(values.length*p)];
   return {edge:q(.85)-q(.055),top:q(.85),dark:q(.055)};
 }
 class Reference{
   constructor(){this.reset();}
   reset(){this.signature='';this.cells=new Map();}
   apply(surface,keys,hands,revision){
     if(!keys?.length){this.reset();return;}
     if(!surface)return;
     const sig=surface.signature+'/'+revision;
     if(this.signature!==sig){this.reset();this.signature=sig;}
     const {w,h,local}=surface;
     const points=hands.flatMap(hand=>[8,12,16,20].map(i=>({p:local(hand.points[i]),hand})));
     for(const k of keys){
       const pt=local(k),x=Math.round(pt.x*w),y=Math.round(pt.y*h);
       const pitch=k.pitch*w/surface.area.w,r=Math.min(15,Math.floor(pitch*.27));
       const close=points.filter(({p})=>Math.hypot(p.x*w-x,p.y*h-y)<pitch*1.05);
       if(hands.length&&!close.length)continue;
       const m=measure(surface,x,y,r);
       if(!m)continue;
       const base=this.cells.get(k.id);
       if(!hands.length){
         if(m.edge>44&&m.top>104){
           const same=base&&Math.abs(base.edge-m.edge)<30&&Math.abs(base.top-m.top)<19;
           this.cells.set(k.id,{...m,n:same?base.n+1:1});
         }else this.cells.delete(k.id);
         continue;
       }
       if(!base||base.n<3||m.top>base.top+22||m.top<base.top*.4||
         m.dark<base.dark+10||m.edge>base.edge*.55)continue;
       const score=Math.round(100*(1-m.edge/base.edge))/100;
       for(const {hand} of close)(hand.print??={})[k.id]=score;
     }
   }
 }
 return {Reference,measure};
});
