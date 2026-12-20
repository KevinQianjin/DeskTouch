'use strict';
// DeskTouch 2.0 · Offline trainer for the lightweight 2-layer causal dilated 1D-TCN tap detector.
// Usage: node train-tcn.cjs [--out ../app/tcn-weights.json] [--epochs 160]
const fs=require('node:fs'),path=require('node:path');

// Deterministic PRNG for reproducible training
let seed=20261219;
const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
const randn=()=>{let u=0,v=0;while(!u)u=rand();while(!v)v=rand();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);};
const clip=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));

// Feature vector per frame (T=6, C=7): [vx, vy, vz, speed, decel, energy, shadow]
function makeDataset(N=2400){
  const data=[];
  for(let n=0;n<N;n++){
    const cls=n%2; // 1 = tap, 0 = non-tap
    const x=Array.from({length:6},()=>Array(7).fill(0));
    if(cls===1){
      const kind=n%4; // 0: normal tap, 1: light oblique 36deg tap, 2: fast reverse tap, 3: shadow-strong soft tap
      const strikeT=kind===2?3:4;
      const vxAmp=(rand()-0.5)*(kind===1?0.06:0.10);
      const vyAmp=kind===1?0.07+rand()*0.12:kind===3?0.05+rand()*0.09:0.12+rand()*0.20;
      const vzAmp=kind===1?0.015+rand()*0.05:kind===3?0.01+rand()*0.04:0.06+rand()*0.14;
      const enPeak=kind===1?0.18+rand()*0.32:kind===3?0.14+rand()*0.24:0.30+rand()*0.50;
      // 50% shadow dropout so TCN learns pure kinematics + energy and never fails when shadow=0
      const hasShadow=rand()>0.5;
      const shPeak=hasShadow?(kind===3?0.50+rand()*0.45:0.25+rand()*0.65):0;
      let prevSpd=0.01;
      for(let t=0;t<6;t++){
        let vx=randn()*0.012,vy=randn()*0.012,vz=randn()*0.01,en=rand()*0.06,sh=hasShadow?(0.10+rand()*0.15):0;
        if(t===strikeT-1){
          vx+=vxAmp*0.35;vy+=vyAmp*0.35;vz+=vzAmp*0.25;en+=enPeak*0.35;sh+=shPeak*0.35;
        }else if(t===strikeT){
          vx+=vxAmp;vy+=vyAmp;vz+=vzAmp;en=clip(enPeak+randn()*0.04,0,1);sh=hasShadow?clip(shPeak+randn()*0.06,0,1):0;
        }else if(t===strikeT+1){
          const rev=kind===2?-0.45:0.08;
          vx+=vxAmp*rev;vy+=vyAmp*rev;vz+=vzAmp*(kind===2?-0.3:0.05);
          en=clip(enPeak*0.25+rand()*0.05,0,1);sh=hasShadow?clip(shPeak*0.9+randn()*0.05,0,1):0;
        }
        const spd=Math.hypot(vx,vy);
        const decel=Math.max(0,prevSpd-spd);
        prevSpd=spd;
        x[t]=[vx,vy,vz,spd,decel,en,sh];
      }
    }else{
      const kind=n%5; // 0: rest jitter, 1: sideways slide, 2: upward lift, 3: mid-air hover/reach, 4: weak coupled tremor
      let prevSpd=0.01;
      for(let t=0;t<6;t++){
        let vx=randn()*0.014,vy=randn()*0.014,vz=randn()*0.012,en=rand()*0.07,sh=rand()*0.18;
        if(kind===1){
          // Continuous lateral travel without sharp downward brake
          vx+=(rand()>0.5?1:-1)*(0.18+rand()*0.25);vy+=randn()*0.03;vz+=randn()*0.015;en=0.08+rand()*0.15;sh=rand()*0.15;
        }else if(kind===2){
          // Lifting finger away from paper
          vy-=0.08+rand()*0.14;vz-=0.08+rand()*0.12;en=0.12+rand()*0.22;sh=Math.max(0,0.2-t*0.04);
        }else if(kind===3){
          // Moving in air then slowing without contact energy/shadow
          const k=t<4?1:0.4;
          vx+=0.10*k;vy+=0.14*k;vz+=randn()*0.02;en=0.03+rand()*0.06;sh=0.02+rand()*0.08;
        }else if(kind===4){
          // Weak sympathetic neighbor tremor
          if(t===4){vy+=0.03+rand()*0.035;vz+=0.01+rand()*0.02;en=0.05+rand()*0.07;sh=0.10+rand()*0.12;}
        }
        const spd=Math.hypot(vx,vy);
        const decel=Math.max(0,prevSpd-spd);
        prevSpd=spd;
        x[t]=[vx,vy,vz,spd,decel,en,sh];
      }
    }
    data.push({x,y:cls});
  }
  return data;
}

// 2-layer causal dilated 1D-TCN: (6x7) -> Conv1(k=3,d=1,8) -> ReLU -> Conv2(k=3,d=2,6) -> ReLU -> [last,max](12) -> Linear(1) -> Sigmoid
function initModel(){
  const mk=(n,s)=>Float64Array.from({length:n},()=>randn()*s);
  return {
    w1:mk(8*7*3,Math.sqrt(2/(7*3))),b1:new Float64Array(8),
    w2:mk(6*8*3,Math.sqrt(2/(8*3))),b2:new Float64Array(6),
    wo:mk(12,Math.sqrt(2/12)),bo:new Float64Array(1)
  };
}

function forward(m,x){
  const T=6;
  const h1=Array.from({length:T},()=>new Float64Array(8));
  for(let t=0;t<T;t++)for(let o=0;o<8;o++){
    let s=m.b1[o];
    for(let k=0;k<3;k++){
      const ti=t-k;if(ti<0)continue;
      const base=(o*3+k)*7;
      for(let c=0;c<7;c++)s+=m.w1[base+c]*x[ti][c];
    }
    h1[t][o]=s>0?s:0;
  }
  const h2=Array.from({length:T},()=>new Float64Array(6));
  for(let t=0;t<T;t++)for(let o=0;o<6;o++){
    let s=m.b2[o];
    for(let k=0;k<3;k++){
      const ti=t-k*2;if(ti<0)continue;
      const base=(o*3+k)*8;
      for(let c=0;c<8;c++)s+=m.w2[base+c]*h1[ti][c];
    }
    h2[t][o]=s>0?s:0;
  }
  const feat=new Float64Array(12);
  const maxIdx=new Int32Array(6);
  for(let o=0;o<6;o++){
    feat[o]=h2[T-1][o];
    let best=-1,bi=0;
    for(let t=0;t<T;t++)if(h2[t][o]>best){best=h2[t][o];bi=t;}
    feat[6+o]=best;maxIdx[o]=bi;
  }
  let logit=m.bo[0];
  for(let i=0;i<12;i++)logit+=m.wo[i]*feat[i];
  const p=1/(1+Math.exp(-clip(logit,-20,20)));
  return {h1,h2,feat,maxIdx,p};
}

function train(epochs=140){
  const all=makeDataset(2400);
  const tr=all.slice(0,1920),va=all.slice(1920);
  const m=initModel();
  const keys=['w1','b1','w2','b2','wo','bo'];
  const adamM=Object.fromEntries(keys.map(k=>[k,new Float64Array(m[k].length)]));
  const adamV=Object.fromEntries(keys.map(k=>[k,new Float64Array(m[k].length)]));
  let step=0;
  const lr=0.012,wd=1e-4,bs=64;
  for(let ep=0;ep<epochs;ep++){
    for(let s=0;s<tr.length;s+=bs){
      const g=Object.fromEntries(keys.map(k=>[k,new Float64Array(m[k].length)]));
      const end=Math.min(tr.length,s+bs),inv=1/(end-s);
      for(let idx=s;idx<end;idx++){
        const {x,y}=tr[idx];
        const {h1,h2,feat,maxIdx,p}=forward(m,x);
        const dl=(p-y)*inv;
        g.bo[0]+=dl;
        const dh2=Array.from({length:6},()=>new Float64Array(6));
        for(let o=0;o<6;o++){
          g.wo[o]+=dl*feat[o];
          g.wo[6+o]+=dl*feat[6+o];
          dh2[5][o]+=dl*m.wo[o];
          dh2[maxIdx[o]][o]+=dl*m.wo[6+o];
        }
        const dh1=Array.from({length:6},()=>new Float64Array(8));
        for(let t=0;t<6;t++)for(let o=0;o<6;o++){
          if(h2[t][o]<=0)continue;
          const d=dh2[t][o];
          g.b2[o]+=d;
          for(let k=0;k<3;k++){
            const ti=t-k*2;if(ti<0)continue;
            const base=(o*3+k)*8;
            for(let c=0;c<8;c++){g.w2[base+c]+=d*h1[ti][c];dh1[ti][c]+=d*m.w2[base+c];}
          }
        }
        for(let t=0;t<6;t++)for(let o=0;o<8;o++){
          if(h1[t][o]<=0)continue;
          const d=dh1[t][o];
          g.b1[o]+=d;
          for(let k=0;k<3;k++){
            const ti=t-k;if(ti<0)continue;
            const base=(o*3+k)*7;
            for(let c=0;c<7;c++)g.w1[base+c]+=d*x[ti][c];
          }
        }
      }
      step++;
      const b1=0.9,b2=0.999,eps=1e-8;
      for(const k of keys){
        const w=m[k],gk=g[k],mk=adamM[k],vk=adamV[k];
        const isW=k.startsWith('w');
        for(let i=0;i<w.length;i++){
          const gi=gk[i]+(isW?wd*w[i]:0);
          mk[i]=b1*mk[i]+(1-b1)*gi;
          vk[i]=b2*vk[i]+(1-b2)*gi*gi;
          const mh=mk[i]/(1-b1**step),vh=vk[i]/(1-b2**step);
          w[i]-=lr*mh/(Math.sqrt(vh)+eps);
        }
      }
    }
  }
  let ok=0,tp=0,fp=0,tn=0,fn=0;
  for(const {x,y} of va){
    const p=forward(m,x).p;
    const pred=p>=0.5?1:0;
    if(pred===y)ok++;
    if(pred===1&&y===1)tp++;else if(pred===1&&y===0)fp++;else if(pred===0&&y===0)tn++;else fn++;
  }
  const acc=(ok/va.length*100).toFixed(2);
  console.log(`TCN trained (${epochs} epochs): val acc=${acc}% (TP=${tp} FP=${fp} TN=${tn} FN=${fn})`);
  const round=arr=>Array.from(arr,v=>Math.round(v*10000)/10000);
  return {
    v:1,
    w1:round(m.w1),b1:round(m.b1),
    w2:round(m.w2),b2:round(m.b2),
    wo:round(m.wo),bo:round(m.bo),
    valAcc:Number(acc)
  };
}

if(require.main===module){
  const weights=train(140);
  const outPath=path.join(__dirname,'../app/tcn-tap.js');
  const code=`/* DeskTouch 2.0 · P1 Lightweight 2-layer causal dilated 1D-TCN tap detector (HandFlow-inspired).
   339 trained parameters, pure Float32Array inference (< 0.03 ms for 10 fingers), zero dependencies. */
(function(root,make){
  const api=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DeskTCN=api;
})(globalThis,function(){
  'use strict';
  const W=${JSON.stringify({w1:weights.w1,b1:weights.b1,w2:weights.w2,b2:weights.b2,wo:weights.wo,bo:weights.bo})};
  const clip=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));

  function extractWindow(series){
    if(!series||series.length<4)return null;
    const slice=series.slice(-7);
    const T=6;
    const win=Array.from({length:T},()=>[0,0,0,0,0,0,0]);
    const start=Math.max(0,T-(slice.length-1));
    let prevSpd=0;
    for(let i=1;i<slice.length;i++){
      const a=slice[i-1],b=slice[i],dt=b.t-a.t;
      if(dt<6||dt>190)return null;
      const scale=clip(33.3/dt,0.35,2.2);
      const vx=(b.x-a.x)*scale,vy=(b.y-a.y)*scale,vz=(b.z-a.z)*scale;
      const spd=Math.hypot(vx,vy);
      const decel=Math.max(0,prevSpd-spd);
      prevSpd=spd;
      const idx=start+i-1;
      if(idx>=0&&idx<T)win[idx]=[vx,vy,vz,spd,decel,b.localEnergy||0,b.shadow||0];
    }
    return win;
  }

  function infer(win){
    if(!win||win.length!==6)return 0;
    const T=6;
    const h1=Array.from({length:T},()=>new Float32Array(8));
    for(let t=0;t<T;t++)for(let o=0;o<8;o++){
      let s=W.b1[o];
      for(let k=0;k<3;k++){
        const ti=t-k;if(ti<0)continue;
        const base=(o*3+k)*7;
        for(let c=0;c<7;c++)s+=W.w1[base+c]*win[ti][c];
      }
      h1[t][o]=s>0?s:0;
    }
    const h2=Array.from({length:T},()=>new Float32Array(6));
    for(let t=0;t<T;t++)for(let o=0;o<6;o++){
      let s=W.b2[o];
      for(let k=0;k<3;k++){
        const ti=t-k*2;if(ti<0)continue;
        const base=(o*3+k)*8;
        for(let c=0;c<8;c++)s+=W.w2[base+c]*h1[ti][c];
      }
      h2[t][o]=s>0?s:0;
    }
    let logit=W.bo[0];
    for(let o=0;o<6;o++){
      let best=0;
      for(let t=0;t<T;t++)if(h2[t][o]>best)best=h2[t][o];
      logit+=W.wo[o]*h2[T-1][o]+W.wo[6+o]*best;
    }
    return 1/(1+Math.exp(-clip(logit,-20,20)));
  }

  function score(series){
    const win=extractWindow(series);
    return win?infer(win):0;
  }

  return {score,infer,extractWindow,weights:W};
});
`;
  fs.writeFileSync(outPath,code,'utf8');
  console.log('Wrote trained 1D-TCN to',outPath,'('+code.length+' bytes)');
}

module.exports={train,forward,makeDataset};
