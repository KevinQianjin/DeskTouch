/* DeskTouch 2.0 · Adaptive 1€ Filter (Casiez et al., CHI 2012).
   Smooths low-speed jitter aggressively while preserving near-zero phase lag during fast taps. */
(function(root,make){
  const api=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DeskOneEuro=api;
})(globalThis,function(){
  'use strict';
  const alpha=(cutoff,dt)=>{
    const tau=1/(2*Math.PI*Math.max(1e-4,cutoff));
    return 1/(1+tau/Math.max(1e-4,dt));
  };

  class LowPass{
    constructor(){this.y=null;}
    reset(){this.y=null;}
    filter(x,a){
      if(this.y===null){this.y=x;return x;}
      this.y=a*x+(1-a)*this.y;
      return this.y;
    }
  }

  class OneEuro1D{
    constructor(minCutoff=2.5,beta=0.45,dCutoff=1.0){
      this.minCutoff=minCutoff;this.beta=beta;this.dCutoff=dCutoff;
      this.x=new LowPass();this.dx=new LowPass();this.t=null;
    }
    reset(){this.x.reset();this.dx.reset();this.t=null;}
    filter(val,tMs){
      if(!Number.isFinite(val))return val;
      if(this.t===null||tMs<=this.t||tMs-this.t>180){
        this.reset();this.t=tMs;return this.x.filter(val,1);
      }
      const dt=(tMs-this.t)/1000;
      this.t=tMs;
      const dval=(val-this.x.y)/dt;
      const edval=this.dx.filter(dval,alpha(this.dCutoff,dt));
      const cutoff=this.minCutoff+this.beta*Math.abs(edval);
      return this.x.filter(val,alpha(cutoff,dt));
    }
  }

  class PointFilter2D{
    constructor(minCutoff=2.6,beta=0.55,dCutoff=1.0,jumpReset=0.85){
      this.fx=new OneEuro1D(minCutoff,beta,dCutoff);
      this.fy=new OneEuro1D(minCutoff,beta,dCutoff);
      this.jumpReset=jumpReset;
      this.last=null;
    }
    reset(){this.fx.reset();this.fy.reset();this.last=null;}
    filter(pt,tMs){
      if(!pt||!Number.isFinite(pt.x)||!Number.isFinite(pt.y))return pt;
      if(this.last&&Math.hypot(pt.x-this.last.x,pt.y-this.last.y)>this.jumpReset){
        this.reset();
      }
      const x=this.fx.filter(pt.x,tMs);
      const y=this.fy.filter(pt.y,tMs);
      this.last={x,y};
      return {x,y};
    }
  }

  return {OneEuro1D,PointFilter2D,alpha};
});
