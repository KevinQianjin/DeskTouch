'use strict';
// Procedural hand landmarks for repeatable tests. No recording is included.
const K=require('../app/key-engine.js');
const aspect=16/9;
function input(motions={},options={}){
  const {dx=0,dy=0,angle=0,scale=1,hide=[],jitter=0}=options;
  const pitch=.045*scale,sy=Math.sin(angle),cx=Math.cos(angle);
  return [0,1].map(n=>{
    const sign=n?1:-1;
    function point(x,y,z=0){
      return {x:(n?.605:.395)+dx+pitch*(cx*x-sy*y),
        y:.485+dy+pitch*aspect*(sy*x+cx*y),z:z*pitch};
    }
    const points=[point(sign*1.38,4.4)],energy=[];
    for(let i=0;i<5;i++){
      const j=n*5+i,m=motions[j]||{};
      const tx=i?(i-1)*sign:-1.13*sign,ty=i?0:1.87;
      for(let k=0;k<4;k++){
        const r=[0,.18,.55,1][k];
        points.push(point(tx+(m.x||0)*r+(i===2&&k===3?jitter:0),
          ty+(3-k)*(i?.67:.43)+(m.y||0)*r,(m.z||0)*r));
      }
      energy.push(m.energy||0);
    }
    return {points,score:.95,energy};
  }).filter((h,n)=>!hide.includes(n));
}
class Rig{
  constructor(audio=true,settings={},fps=30){
    this.e=new K.Engine(settings);this.audio=audio;this.t=0;this.dt=1000/fps;this.sounds=[];this.events=[];this.rejected=[];this.opts={};
    this.hold(1350);this.prefix='';
  }
  frame(m={},knock=false,aux={}){
    this.t+=this.dt;
    if(knock)this.sounds.push(this.t);
    const r=this.e.update(input(m,this.opts),this.t,aspect,{audio:this.audio,knocks:this.sounds.slice(-4),prefix:this.prefix,...aux});
    this.events.push(...r.events);this.rejected.push(...r.rejected);return r;
  }
  hold(ms,m={}){
    let r;for(let i=0;i<Math.ceil(ms/this.dt);i++)r=this.frame(m);
    return r;
  }
  tap(id,{x=0,y=0,index=K.byId[id].finger,fast=false,sound=true}={}){
    const k=K.byId[id],n=index>=5?1:0;
    const home=K.byId[K.homes[index]];
    const X=index%5===0?0:k.x-home.x+x,Y=index%5===0?0:k.y+y;
    const count=this.events.length;
    if(!fast)this.hold(90,{[index]:{x:X,y:Y-.16,z:-.22}});
    else this.frame({[index]:{x:X,y:Y-.16,z:-.22}});
    const stroke={[index]:{x:X,y:Y,z:.01,energy:.58}};
    this.frame(stroke,sound);
    const still={[index]:{x:X,y:Y,z:.01}};
    this.hold(72,still);
    this.hold(fast?30:136);
    return this.events.slice(count);
  }
}
module.exports={input,Rig,aspect};
