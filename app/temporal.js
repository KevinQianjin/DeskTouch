/* Personal temporal candidate for trial comparison only. Inspired by the two
   tasks in inKey. A causal shared time-delay layer sees five movement intervals
   up to a *candidate* impact, with co-motion features from both hands.
   Output heads estimate tap likelihood and 2D key-centre residual in pitches.
   Neither future frames, text, layout key IDs nor target labels are features. */
(function(root,make){
  const api=make();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.DeskTemporal=api;
})(globalThis,function(){
  'use strict';
  const H=12,STEPS=5,CH=9,D=STEPS*CH+10,MIN=32,MAX=128;
  const clip=(v,k=1)=>Number.isFinite(v)?Math.min(k,Math.max(-k,v)):0;
  const valid=x=>Array.isArray(x)&&x.length===D&&x.every(v=>Number.isInteger(v)&&Math.abs(v)<=63);
  const row=x=>Array.isArray(x)&&x.length===3&&valid(x[0])&&Number.isInteger(x[1])&&Number.isInteger(x[2])&&
    Math.hypot(x[1],x[2])<=105;
  function clean(v){
    const take=(a,test)=>Array.isArray(a)?a.slice(-MAX).filter(test).map(t=>t.map(v=>Array.isArray(v)?v.slice():v)):[];
    return {positive:take(v?.positive,row),negative:take(v?.negative,valid)};
  }
  function trace(hist,j,at){
    if(!hist?.[j]||at<2||!Number.isInteger(j)||j<0||j>9)return null;
    const samples=hist[j],last=samples[at];
    if(!last||!Number.isFinite(last.t))return null;
    const out=new Array(D).fill(0);out[STEPS*CH+j]=63;
    let count=0;
    for(let k=0;k<STEPS;k++){
      const b=samples[at-k],a=samples[at-k-1];if(!a||!b)break;
      const dt=b.t-a.t;
      if(dt<7||dt>112||last.t-b.t>228)break;
      let same=0,other=0;
      for(let s=0;s<10;s++){
        if(s===j||!hist[s])continue;
        const h=hist[s];
        for(let i=h.length-1;i>=0;i--){
          if(h[i].t<b.t)break;
          if(h[i].t!==b.t)continue;
          if((j<5)===(s<5))same=Math.max(same,h[i].localEnergy||0);
          else other=Math.max(other,h[i].localEnergy||0);
          break;
        }
      }
      const rate=clip(33.33/dt,1.7);
      const f=[(b.x-a.x)*rate*3,(b.y-a.y)*rate*3,(b.z-a.z)*rate*4,
        (b.arc-a.arc)*rate*5,b.localEnergy,same,other,(b.normal??b.z-a.z)*rate*2.4,dt/85];
      for(let i=0;i<CH;i++)out[(STEPS-1-k)*CH+i]=Math.round(63*clip(f[i]));
      count++;
    }
    return count<2?null:out;
  }
  function add(store,positive,negative,dx,dy){
    if(!valid(positive)||![dx,dy].every(Number.isFinite)||Math.hypot(dx,dy)>1.04)return;
    store.positive.push([positive.slice(),Math.round(dx*100),Math.round(dy*100)]);
    if(valid(negative))store.negative.push(negative.slice());
    if(store.positive.length>MAX)store.positive.shift();
    if(store.negative.length>MAX)store.negative.shift();
  }
  function ready(s){return s?.positive?.length>=MIN&&s?.negative?.length>=MIN*.75}
  const memo=new WeakMap();
  function fit(data){
    if(!ready(data))return null;
    const last=memo.get(data);
    if(last&&last.tail===data.positive.at(-1)&&last.neg===data.negative.at(-1))return last.model;
    const s=clean(data);
    if(!ready(s))return null;
    const examples=s.positive.map(([x,a,b])=>[x,1,a/100,b/100,.5/s.positive.length])
      .concat(s.negative.map(x=>[x,0,0,0,.5/s.negative.length]));
    const X=D+1,Y=H+1;
    let seed=78671;
    const init=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed/4294967296-.5)*.41;};
    const w=Float64Array.from({length:X*H},init),v=Float64Array.from({length:Y*3},init);
    const a=new Float64Array(Y),y=new Float64Array(3);a[H]=1;
    const forward=x=>{
      for(let i=0;i<H;i++){
        let z=w[X*i+D];
        for(let k=0;k<D;k++)z+=w[X*i+k]*(x[k]/63);
        a[i]=Math.tanh(z);
      }
      for(let i=0;i<3;i++){
        let z=0;for(let j=0;j<=H;j++)z+=v[Y*i+j]*a[j];
        y[i]=i===0?1/(1+Math.exp(-z)):Math.tanh(z);
      }
    };
    // Full batches, balanced classes. The two regression outputs are trained
    // only on confirmed positive samples with a bounded Huber gradient.
    const dw=new Float64Array(w.length),dv=new Float64Array(v.length),dy=new Float64Array(3);
    for(let epoch=0;epoch<46;epoch++){
      dw.fill(0);dv.fill(0);
      for(const [x,t,u,b,weight] of examples){
        forward(x);
        dy[0]=(t-y[0])*weight;
        dy[1]=t*weight*clip(u-y[1],.34)*(1-y[1]**2);
        dy[2]=t*weight*clip(b-y[2],.34)*(1-y[2]**2);
        for(let i=0;i<=H;i++){
          let f=0;
          for(let k=0;k<3;k++){dv[Y*k+i]+=dy[k]*a[i];f+=v[Y*k+i]*dy[k];}
          if(i===H)break;
          f*=1-a[i]**2;
          dw[X*i+D]+=f;
          for(let k=0;k<D;k++)dw[X*i+k]+=f*(x[k]/63);
        }
      }
      const rate=.62/(1+.027*epoch);
      for(let i=0;i<w.length;i++)w[i]+=rate*(dw[i]-.009*w[i]);
      for(let i=0;i<v.length;i++)v[i]+=rate*(dv[i]-.011*v[i]);
    }
    const model={examples:s.positive.length,predict(x){
      if(!valid(x))return null;
      forward(x);
      return {tap:y[0],x:clip(y[1],.55),y:clip(y[2],.55)};
    }};
    memo.set(data,{model,tail:data.positive.at(-1),neg:data.negative.at(-1)});
    return model;
  }
  return {valid,trace,clean,add,fit,ready,MIN,MAX,D};
});
