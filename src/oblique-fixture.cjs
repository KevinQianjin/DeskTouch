'use strict';
const K=require('../app/key-engine.js'),T=require('../app/oblique.js');
const {SheetRig}=require('./adjacent-fixture.cjs');
const {aspect}=require('./fixture.cjs');
class Lab{
  constructor({index=1,ray=[.92,.19],bias=[.12,-.05],fps=30,sound=false,depth=-.33}={}){
    this.sim=new SheetRig(K,sound,fps);this.ray=ray;this.bias=bias;this.depth=depth;
    this.q=new T.Course(index);this.index=index;this.dt=this.sim.dt;this.n=0;
  }
  frame(x,h=0,opts={}){
    const j=this.index;
    const energy=opts.energy||0;
    const jitter=(opts.noise||0)*Math.cos(++this.n*1.4);
    const dx=x+(j===1?0:-3)+this.bias[0]+h*this.ray[0]+jitter;
    const dy=this.bias[1]+h*this.ray[1]-jitter;
    const f=this.sim.step({[j]:{x:dx,y:dy,z:h*this.depth,energy}},opts.knock||false,
       {paused:!opts.live,lens:opts.lens, ...opts.aux});
    if(!opts.live)this.q.feed(f.hands[j<5?0:1],f.board,this.sim.t);
    return f;
  }
  hold(x,h,ms,opt={}){
    let f;
    for(let k=0;k<Math.ceil(ms/this.dt);k++)f=this.frame(x,h,opt);
    return f;
  }
  one(x,scale=1){
    this.hold(x,0,200);
    this.hold(x,.45*scale,68);this.hold(x,scale,145,{noise:.010});
    this.hold(x,.45*scale,65);this.hold(x,0,164);
  }
  learn(){
    for(let x=0;x<2;x++){
      this.q.start();this.hold(x,0,480);
      for(let j=0;j<20;j++)this.one(x,.9+(j%5)*.05);
    }
    return this.q;
  }
  verify(miss=false){
    this.q.start();this.hold(1,0,940);
    for(let j=0;j<20;j++){
      const dst=miss?1:j%2;
      for(let k=0;k<150&&this.q.count===j;k++){
        const p=this.q.fraction;
        this.frame(p<.15?1-dst:dst,p>.09&&p<.4?.95:0);
      }
    }
    return this.q;
  }
  strike(from,to=from,audio=this.sim.audio){
    const opts={live:true,lens:this.q.model};
    this.hold(from,0,245,opts);this.hold(from,.58,60,opts);this.hold(from,1,107,opts);
    this.hold(to,.63,70,opts);
    this.frame(to,.08,{...opts,knock:audio,energy:.68});this.hold(to,0,180,opts);
  }
}
module.exports={Lab};
if(require.main===module){
  for(const sound of [false,true])for(const index of [1,6])for(const fps of [15,18,30,60]){
    const s=new Lab({fps,sound,index});s.learn();
    if(!s.q.model){console.log('FAIL',s.q.status,s.q.count,s.q.error,s.q.stats);continue;}
    s.verify();
    s.strike(0);s.strike(0,1);s.strike(1);s.strike(1,0);
    console.log(fps,sound,index,s.q.status,s.q.stats.before,s.q.stats.after,s.q.stats.swap,s.sim.output(),s.sim.rejected);
  }
}
