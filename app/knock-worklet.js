/* DeskTouch 2.1 · High-Frequency Spectral Flux microphone transient detector.
   Inspired by SuperFlux / Web-Onset: uses 2nd-order high-frequency content (1.5-6 kHz)
   and positive spectral flux to catch soft fingertip-on-paper taps while rejecting speech
   and steady fan hum. Worklet output is always silent; no PCM leaves the audio thread. */
'use strict';
class KnockMeter{
  constructor(rate,publish){
    this.rate=rate;this.publish=publish;this.block=Math.round(rate*.006);
    this.count=0;this.energy=0;this.diff=0;this.diff2=0;this.prev=0;this.prevD=0;
    this.floor=.001;this.fluxFloor=.0005;this.prevHfc=0;
    this.recent=0;this.quiet=0;this.blocks=0;this.last=-Infinity;
  }
  feed(samples,begin){
    for(let i=0;i<samples.length;i++){
      const x=samples[i],d=x-this.prev,d2=d-this.prevD;
      this.prev=x;this.prevD=d;
      this.energy+=x*x;this.diff+=d*d;this.diff2+=d2*d2;
      if(++this.count<this.block)continue;
      const rms=Math.sqrt(this.energy/this.count);
      const hfc1=Math.sqrt(this.diff/this.count);
      const hfc2=Math.sqrt(this.diff2/this.count);
      const level=.38*rms+.68*hfc1+.42*hfc2;
      const flux=Math.max(0,hfc2-this.prevHfc*.90);
      this.prevHfc=hfc2;
      this.count=this.energy=this.diff=this.diff2=0;
      const time=begin+(i+1)/this.rate;
      const warming=++this.blocks<=40;
      const strongLevel=level>.0024&&level>this.floor*3.15&&level>this.recent*2.15;
      const crispFlux=flux>.0018&&flux>this.fluxFloor*4.4&&level>this.floor*2.25;
      const hit=!warming&&time-this.last>.068&&this.quiet>=2&&(strongLevel||crispFlux);
      if(hit)this.last=time;
      const rate=warming?.16:level<this.floor?.055:.009;
      this.floor=Math.max(.00030,this.floor+rate*((warming?level:Math.min(this.floor*6,level))-this.floor));
      const fRate=warming?.16:flux<this.fluxFloor?.055:.010;
      this.fluxFloor=Math.max(.00018,this.fluxFloor+fRate*((warming?flux:Math.min(this.fluxFloor*5,flux))-this.fluxFloor));
      this.quiet=level<Math.max(.0024,this.floor*2.1)?this.quiet+1:0;
      this.recent=Math.max(level,this.recent*.81);
      if(hit||this.blocks%12===0)this.publish({time,hit,level:Math.min(1,this.recent*12),ready:!warming});
    }
  }
}
if(typeof registerProcessor==='function'){
  class DeskMeter extends AudioWorkletProcessor{
    constructor(){super();this.meter=new KnockMeter(sampleRate,value=>this.port.postMessage(value));}
    process(inputs,outputs){
      if(inputs[0]?.[0])this.meter.feed(inputs[0][0],currentTime);
      for(const channel of outputs[0]||[])channel.fill(0);
      return true;
    }
  }
  registerProcessor('desk-meter',DeskMeter);
}else if(typeof module!=='undefined')module.exports={KnockMeter};
