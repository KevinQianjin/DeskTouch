/* Lateral finger measurement in a printed keyboard view. Uses differential
   chroma relative to the actual paper and bilateral boundaries, no fixed
   skin-colour classification. The tip is never extended along the bone. */
(function(root,make){
  const api=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DeskOutline=api;
})(globalThis,function(){
  'use strict';
  const clip=(x,l,h)=>Math.max(l,Math.min(h,x));
  function median(a){
    a.sort((x,y)=>x-y);
    return .5*(a[a.length>>1]+a[(a.length-1)>>1]);
  }
  const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
  // Red chroma divided by the local luma floor. Neutral black key outlines
  // and shadows usually preserve the paper chroma.
  function colour(bytes,i){
    const r=bytes[i],g=bytes[i+1],b=bytes[i+2];
    return (2*r-g-b)*255/(r+2*g+b+128);
  }
  function paper(bytes,w,h){
    if(!bytes||bytes.length!==4*w*h||w<62||h<36)return null;
    const grid=[];
    for(let y=1;y<=19;y++)for(let x=1;x<=29;x++){
      const k=4*(Math.floor(h*y/20)*w+Math.floor(w*x/30));
      grid.push([bytes[k]+2*bytes[k+1]+bytes[k+2],colour(bytes,k)]);
    }
    grid.sort((a,b)=>b[0]-a[0]);
    if(grid[70][0]<294)return null;
    const top=grid.slice(0,105).map(v=>v[1]),c=median(top);
    if(Math.abs(c)>48||median(top.map(v=>Math.abs(v-c)))>9)return null;
    return c;
  }
  // Measure the visible sides at five distances along the distal phalanx.
  // Require background just past both sides. One edge cannot localise the
  // finger, nor can a line running into a neighbouring finger.
  function measure(bytes,w,h,pitch,p0,p1,p2,bg){
    if(!Number.isFinite(bg)||!finite(p0)||!finite(p1)||!finite(p2)||!(pitch>=13&&pitch<=140))return null;
    const dx=.74*(p1.x-p0.x)+.13*(p2.x-p0.x),dy=.74*(p1.y-p0.y)+.13*(p2.y-p0.y);
    const len=Math.hypot(dx,dy);
    if(len<.22*pitch||len>1.86*pitch)return null;
    const ax=dx/len,ay=dy/len,nx=ay,ny=-ax;
    const rows=[],samples=[],R=Math.ceil(.94*pitch),inner=Math.floor(.15*pitch);
    for(const shift of [.04,.14,.24,.34,.44]){
      const x=p0.x+ax*shift*pitch,y=p0.y+ay*shift*pitch;
      const row=[];
      for(let j=-R;j<=R;j++){
        const u=Math.round(x+nx*j),v=Math.round(y+ny*j);
        if(u<0||v<0||u>=w||v>=h)return null;
        const c=colour(bytes,4*(v*w+u))-bg;
        row.push(c);if(Math.abs(j)<=inner)samples.push(c);
      }
      rows.push(row);
    }
    const contrast=median(samples);
    if(!(contrast>=10&&contrast<=125))return null;
    const mid=[],width=[],level=clip(.38*contrast,6,34);
    const margin=Math.max(2,Math.round(.055*pitch));
    for(const row of rows){
      const valid=i=>row[i]>=level;
      let seed=R;
      for(let j=1;j<=inner&&!valid(seed);j++){
        if(valid(R-j))seed=R-j;
        else if(valid(R+j))seed=R+j;
      }
      if(!valid(seed))continue;
      const boundary=d=>{
        let gap=0;
        for(let i=seed+d;i>=0&&i<row.length;i+=d){
          gap=valid(i)?0:gap+1;
          if(gap>=margin){
            const a=i-d*(gap-1),b=a-d;
            return b+d*clip((row[b]-level)/(row[b]-row[a]),0,1);
          }
        }
        return NaN;
      };
      const lo=boundary(-1),hi=boundary(1),span=(hi-lo)/pitch;
      if(!(span>=.415&&span<=1.12))continue;
      const centre=(.5*(lo+hi)-R)/pitch;
      if(Math.abs(centre)>.35)continue;
      mid.push(centre);width.push(span);
    }
    if(mid.length<3)return null;
    const m=median(mid),span=median(width);
    const spread=median(mid.map(v=>Math.abs(v-m)));
    if(spread>.056||median(width.map(v=>Math.abs(v-span)))>.115||
       mid.filter(v=>Math.abs(v-m)<.078).length<3)return null;
    const confidence=clip(.42+.1*mid.length-2.2*spread+(contrast>20?.05:0),0,.99);
    return {dx:nx*m*pitch,dy:ny*m*pitch,confidence,width:span};
  }
  // Return only a displacement and a quality value. No image, sampled
  // colour, brightness value or predicted pressure is retained.
  function analyse(bytes,w,h,area,hands,pitch){
    const bg=paper(bytes,w,h);
    if(bg===null||!area||!(area.w>0&&area.h>0))return;
    const scale=w/area.w;
    const local=p=>({x:(p.x-area.x)*scale,y:(p.y-area.y)*h/area.h});
    for(const hand of hands){
      if(hand.points?.length!==21||hand.score<.63)continue;
      const q=hand.points.map(local);
      hand.outline=[null,...[8,12,16,20].map((k,i)=>{
        if(hand.clipped?.[i+1])return null;
        const p=measure(bytes,w,h,pitch*scale,q[k],q[k-1],q[k-2],bg);
        if(!p||p.confidence<.68)return null;
        const x=q[k].x+p.dx,y=q[k].y+p.dy;
        if([4,8,12,16,20].some(j=>j!==k&&Math.hypot(x-q[j].x,y-q[j].y)<.57*pitch*scale))return null;
        return [p.dx/scale,p.dy/scale,Math.round(p.confidence*100)/100];
      })];
    }
  }
  function displacement(board,tip,row){
    if(!board?.paper||!finite(tip)||!Array.isArray(row)||row.length!==3||
        !row.every(Number.isFinite)||row[2]<.68||row[2]>1||Math.hypot(row[0],row[1])>.36*board.pitch)return null;
    const p=board.grid(tip),q=board.grid({x:tip.x+(board.flipX?-row[0]:row[0]),y:tip.y+(board.flipY?-row[1]:row[1])});
    const x=q.x-p.x,y=q.y-p.y;
    return finite({x,y})&&Math.hypot(x,y)<=.36?{x,y,quality:row[2]}:null;
  }
  const norm=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const sound=p=>finite(p)&&Math.hypot(p.x,p.y)<=.36&&p.quality>=.68&&p.quality<=1;
  function stable(series,hit){
    if(!sound(hit?.outline)||!finite(hit.point))return null;
    const pos=series.indexOf(hit);
    const neighbours=pos===-1?[series.at(-1)]:[series[pos-1],series[pos+1]];
    const near=neighbours.filter(q=>q&&q.t!==hit.t&&Math.abs(q.t-hit.t)<=83&&
      sound(q.outline)&&finite(q.point)&&norm(q.point,hit.point)<=.29);
    if(!near.length||near.some(q=>norm(q.outline,hit.outline)>.073))return null;
    const values=[hit,...near].map(v=>v.outline);
    const mid=k=>median(values.map(q=>q[k]));
    return {x:mid('x'),y:mid('y'),quality:mid('quality')};
  }
  function teach(profile,id,dx,dy,seen){
    if(!sound(seen)||seen.quality<.72||!['cpu','webgl'].includes(profile.source)||!profile.strength||!/^([1-4]|[6-9]):[a-z]$/.test(id))return;
    const rows=(profile.outline??={})[id]??=[];
    rows.push([dx,dy,seen.x,seen.y].map(x=>Math.round(1000*x)/1000));
    if(rows.length>12)rows.shift();
  }
  function clean(data,bins){
    if(!data||typeof data!=='object')return null;
    const out={};let n=0;
    for(const id of Object.keys(bins)){
      if(!/^([1-4]|[6-9]):[a-z]$/.test(id)||!Array.isArray(data[id]))continue;
      const rows=data[id].slice(-12).filter(a=>Array.isArray(a)&&a.length===4&&a.every(Number.isFinite)&&
        Math.hypot(a[0],a[1])<=1.05&&Math.hypot(a[2],a[3])<=.361).map(a=>a.map(v=>Math.round(v*1000)/1000));
      if(rows.length&&n+rows.length<=360){out[id]=rows;n+=rows.length;}
    }
    return n?out:null;
  }
  // Predict only the deviation from a particular finger/key's typical
  // lateral shift. Calibration already handles the constant part. Split
  // chronologically within each key, and never fit on the validation tail.
  const centre=rows=>[0,1,2,3].map(k=>median(rows.map(row=>row[k])));
  const sub=(v,c)=>v.map((x,i)=>x-c[i]);
  function coefficients(samples){
    let xy=0,xx=0;
    for(const [x,y,u,v] of samples){
      const w=.25/Math.max(.25,Math.hypot(x,y));
      xy-=w*(x*u+y*v);xx+=w*(u*u+v*v);
    }
    return clip(xy/(xx+.018),0,.85);
  }
  function fit(groups){
    if(!groups)return null;
    const train=[],check=[],bins={};
    for(const [id,rows] of Object.entries(groups)){
      if(rows.length<4)continue;
      const split=rows.length-Math.max(1,Math.floor(rows.length/3)),head=rows.slice(0,split);
      const mid=centre(head);
      for(const r of head)train.push(sub(r,mid));
      for(const r of rows.slice(split))check.push(sub(r,mid));
      bins[id]=mid;
    }
    if(Object.keys(bins).length<2||train.length<8||check.length<4)return null;
    const gain=coefficients(train);
    if(gain<.25)return null;
    let raw=0,adjusted=0,better=0,worse=0;
    for(const [x,y,u,v] of check){
      const dist=Math.hypot(u,v);
      const g=dist>.29||gain*dist<.018?0:Math.min(gain,.15/dist);
      const before=Math.hypot(x,y),after=Math.hypot(x+g*u,y+g*v);
      raw+=before;adjusted+=after;
      if(before-after>.01)better++;
      if(after-before>.04)worse++;
    }
    if(better<Math.ceil(.55*check.length)||worse>.12*check.length||adjusted>raw*.88||raw-adjusted<.012*check.length)return null;
    return {gain,bins,checked:check.length,raw:raw/check.length,adjusted:adjusted/check.length};
  }
  function estimate(model,id,seen){
    if(!model||!sound(seen)||seen.quality<.72)return null;
    const centre=model.bins[id];
    if(!centre)return null;
    const dx=seen.x-centre[2],dy=seen.y-centre[3];
    if(Math.hypot(dx,dy)>.29)return null;
    const gain=Math.min(.15/Math.max(.01,Math.hypot(dx,dy)),model.gain);
    if(Math.hypot(dx,dy)*gain<.018)return null;
    return {x:dx*gain,y:dy*gain};
  }
  return {measure,paper,analyse,displacement,stable,teach,clean,fit,estimate};
});
