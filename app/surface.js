/* Read the locked, oriented model input exactly once. The media stream and
   preview stay in sensor coordinates. No canvas or image crosses frames. */
(function(root,make){
  const value=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=value;
  else root.DeskSurface=value;
})(globalThis,function(){
 'use strict';
 const flip=(x,yes)=>yes?1-x:x;
 function create(data,w,h,area,orientation={}){
   if(!data||w<120||h<100||data.length!==4*w*h||!(area.w>0&&area.h>0))return null;
   const {flipX:fx,flipY:fy}=orientation;
   const local=p=>({...p,x:flip((p.x-area.x)/area.w,fx),y:flip((p.y-area.y)/area.h,fy)});
   const sensor=p=>p&&({...p,x:area.x+area.w*flip(p.x,fx),y:area.y+area.h*flip(p.y,fy)});
   const remap=hands=>hands.map(hand=>({...hand,points:hand.points.map(local)}));
   const offsets=row=>row&&[row[0]*area.w*(fx?-1:1),row[1]*area.w*(fy?-1:1),row[2]];
   return {data,w,h,area,local,sensor,remap,offsets,
     signature:[w,h,area.x,area.y,area.w,area.h,!!fx,!!fy].join('/'),
     tags(detector){return detector(data,w,h).map(sensor)},
     edges(analyse,hands,pitch){
       const entries=remap(hands);
       analyse(data,w,h,{x:0,y:0,w:1,h:1},entries,pitch/area.w);
       for(const [i,q] of entries.entries())if(q.outline)hands[i].outline=q.outline.map(offsets);
     }
   };
 }
 return {create};
});
