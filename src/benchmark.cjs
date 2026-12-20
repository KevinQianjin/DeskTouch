'use strict';
// Repeatable pipeline regression. The source gestures are synthetic landmarks,
// not video or human typing samples. This does not estimate real accuracy.
const {Rig}=require('./fixture.cjs');
const {printable}=require('../app/key-engine.js');
const text='hello world 2026';
let problems=0;
for(const fps of [15,18,24,30,60]){
  for(const audio of [true,false]){
    const rig=new Rig(audio,{},fps);
    const strokes=Array.from(text,(ch,i)=>{
      const commanded=ch===' '?'Space':ch;
      rig.prefix=text.slice(0,i);
      const events=rig.tap(commanded,{fast:audio,x:.08*Math.cos(i),y:.06*Math.sin(i),sound:audio});
      return events.map(e=>printable(e.id,false,false)).join('');
    });
    const typed=strokes.join('');
    const ok=strokes.every((c,i)=>c===text[i]);
    console.log(fps+' fps',audio?'audio + motion':'motion only',JSON.stringify(typed),
      'extra or missed strokes',strokes.filter((c,i)=>c!==text[i]).length);
    if(!ok)problems++;
  }
}
if(problems)process.exitCode=1;
