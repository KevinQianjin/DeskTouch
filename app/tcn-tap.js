/* DeskTouch 2.0 · P1 Lightweight 2-layer causal dilated 1D-TCN tap detector (HandFlow-inspired).
   339 trained parameters, pure Float32Array inference (< 0.03 ms for 10 fingers), zero dependencies. */
(function(root,make){
  const api=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DeskTCN=api;
})(globalThis,function(){
  'use strict';
  const W={"w1":[0.0155,-0.6231,-0.239,0.2604,0.0218,-0.899,-0.3767,0.1467,-0.1966,-0.3746,0.5821,0.0737,0.0861,0.8995,0.1462,0.0341,-0.1386,0.5267,0.1381,-0.1557,0.461,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0.013,0.128,-0.0643,0.0093,-0.2595,0.1253,0.0291,-0.1729,-0.0803,-0.0095,-0.3772,-0.0008,-0.7475,-0.1148,-0.0228,-0.2745,0.0054,-0.1273,0,-0.45,-0.2291,0.0202,-0.792,-0.582,0.4276,-0.4512,-1.2699,-0.5889,0.014,-0.6789,-0.9724,0.2936,0.1844,-0.6791,0.6745,0.0959,-0.6485,-0.2797,0.5364,0.2492,-0.8767,0.3589,-0.0055,-0.2328,-0.1318,-0.143,-0.0889,-0.425,-0.2599,-0.1365,-0.1308,-0.1993,-0.1472,-0.0167,-0.1141,0.2281,-0.0588,-0.2015,-0.0738,-0.1412,0.0489,-0.2968,0.0882,0.2018,0.5647,-0.5229,0.2632,-0.7473,0.2512,0.2309,-0.9781,-0.2927,-0.5177,-1.0601,0.0367,-1.5319,0.0171,-0.2911,-1.3163,-0.0634,-0.9736,0.0141,-1.519,-0.2538,0.1181,0.3384,0.3083,0.2446,0.7028,0.5879,0.931,0.3418,0.807,0.6598,0.882,-0.1065,1.2411,0.8557,0.1097,0.9291,0.1491,0.0726,-0.1379,1.0137,0.2544,0.0816,-0.3995,-0.4444,0.5025,-0.3767,-0.7928,-0.3139,-0.0039,-0.4991,-0.7325,0.2776,0.1363,-0.6197,0.6818,0.0393,-0.5399,-0.1952,0.3183,0.1691,-0.7478,0.1661],"b1":[0.1813,-0.0912,-0.1142,0.4455,0.1179,0.6328,0.4752,0.3604],"w2":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,-0.2581,0,-0.8067,-1.43,-0.4242,-2.0925,1.3338,-1.1537,-0.8877,0,0.7434,-0.9309,-0.2374,1.177,0.1802,-0.4781,-0.1498,0,0.2713,0.3563,0.1828,0.6124,-0.7742,0.159,0.3401,0,0.4794,1.0647,0.2173,1.1288,-0.9805,0.7975,0.8277,0,-0.6525,0.6648,0.1356,-0.9433,0.8123,0.4305,0.2242,0,0.248,-0.0161,-0.1395,-0.0463,1.2096,0.3025,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0.0258,0,-0.1587,-0.5452,-0.2627,-1.0017,1.1314,-0.4287,-0.6206,0,0.3766,-0.5106,-0.1907,1.0649,0.2348,-0.1927,-0.4431,0,-0.3368,-0.4116,-0.0332,-0.2542,-1.2744,-0.451],"b2":[-0.1006,0.3668,0.19,-0.0721,-0.0948,0.826],"wo":[0,2.4661,-2.5745,0,0,2.2039,0,2.0737,-0.8946,0,0,-1.5593],"bo":[0.1299]};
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
