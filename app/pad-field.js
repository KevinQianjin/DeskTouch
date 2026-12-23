/* DeskTouch 5.0. Learns only from accepted relative pad observations.
   Learn direction within a key, then pool residuals across nearby keys.
   Whole-key shifts must never be confused with the approach effect. */
(function(root,make){
  const api=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DeskPadField=api;
})(globalThis,function(){
  'use strict';
  const clip=(x,n)=>Math.max(-n,Math.min(n,x));
  const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
  const mean=rows=>[0,1,2,3,4].map(j=>avg(rows.map(r=>r[j]||0)));
  function fit(bins,centre){
    const fingers=Array.from({length:10},()=>({anchors:[],res:[],noise:null}));
    const counts={};
    for(const [name,rows] of Object.entries(bins)){
      const j=+name[0],id=name.slice(2),f=fingers[j];
      if(!f||id.length!==1||!rows?.length)continue;
      const count=counts[id]??=Array(10).fill(0);
      count[j]+=rows.length;
      const c=centre(rows);
      if(rows.length<2||Math.max(c.sx,c.sy)>.235)continue;
      const valid=rows.filter(r=>Math.hypot(r[0]-c.x,r[1]-c.y)<.4);
      if(valid.length<2)continue;
      const m=mean(valid);
      f.anchors.push({id,c,m,n:valid.length});
      for(const row of valid)f.res.push(m.map((v,k)=>k===4&&row.length<5?0:clip((row[k]||0)-v,k<2?.32:1.5)));
    }
    for(const f of fingers){
      const a=f.res;
      if(a.length>=6){
        f.noise=centre(a);
        // Regularised least squares with coordinate descent, no matrix inverse.
        const w=[[0,0,0],[0,0,0]];
        for(let pass=0;pass<7;pass++)for(let j=0;j<2;j++)for(let k=0;k<3;k++){
          let dot=0,power=0;
          for(const r of a){
            let d=r[j];
            for(let t=0;t<3;t++)if(t!==k)d-=w[j][t]*r[2+t];
            dot+=d*r[2+k];power+=r[2+k]**2;
          }
          w[j][k]=power>.55?clip(dot/(power+1.15),.27):0;
        }
        f.w=w;
      }
      delete f.res;
    }
    return {fingers,counts};
  }
  function estimate(field,index,k,byId,dir,arc){
    const f=field?.fingers[index];
    if(!f||k.id.length!==1)return null;
    let sum=0,n=0,x=0,y=0,base=null;
    for(const a of f.anchors){
      if(a.id===k.id){base=a.m;continue;}
      const key=byId[a.id];
      if(!key)continue;
      const r2=(key.x-k.x)**2+(key.y-k.y)**2;
      if(r2>6.25)continue;
      const w=Math.exp(-r2/2.9)*Math.min(1,a.n/3)/(1+4*Math.max(a.c.sx,a.c.sy));
      x+=w*a.c.x;y+=w*a.c.y;sum+=w;n++;
    }
    const local=n>=2&&sum>.25?{x:clip(x/sum,.46),y:clip(y/sum,.42),gain:Math.min(.73,sum*.55)}:null;
    let delta=null;
    if(f.w&&(base||local)){
      const v=[...dir,arc].map((q,j)=>clip((q||0)-(base?.[2+j]||0),1));
      const d=f.w.map(row=>clip(row.reduce((s,w,j)=>s+w*v[j],0),base?.14:.085));
      if(Math.hypot(...d)>.002)delta={x:d[0],y:d[1]};
    }
    return {local,delta};
  }
  function prior(field,index,key){
    const counts=field?.counts[key.id],prior=key.finger===index?.105:0;
    if(!counts)return prior;
    const n=counts.reduce((a,b)=>a+b,0);
    return (4*prior+.17*counts[index])/(4+n);
  }
  function noise(field,index,ctx,dir){
    const a=field?.fingers[index]?.noise;
    const t=Math.min(1,Math.max(0,ctx.risk||0));
    return [Math.min(.073,(a?.sx||0)*.36)+t*(.031+.075*Math.abs(dir[0])),
      Math.min(.083,(a?.sy||0)*.40)+t*(.045+.08*Math.abs(dir[1])),
      (a?.rho||0)*.33+t*.2*dir[0]*dir[1]];
  }
  return {fit,estimate,prior,noise};
});
