'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const make=async()=>new (await import('./ui/frame-sync.mjs')).FrameSync();
const packet=(seq,update={})=>({seq,t:seq*33,epoch:3,view:{
  width:1280,height:720,id:seq,closed:0,close(){this.closed++}
},...update});
async function host(){
  const c=await make(),video={classList:new Set()},used=[];
  const canvas={classList:new Set(),getContext:()=>({transferFromImageBitmap:v=>used.push(v.id)})};
  for(const item of [canvas,video])item.classList.remove=item.classList.delete.bind(item.classList);
  c.attach(canvas,video);
  return {c,video,canvas,used};
}
test('Capture time is stable across a missing timestamp and duplicate callbacks do not become taps',async()=>{
  const c=await make();
  assert.equal(c.stamp(1000,{presentedFrames:15,captureTime:942,presentationTime:995,mediaTime:2}),942);
  assert.equal(c.stamp(1033,{presentedFrames:15,captureTime:945,mediaTime:2}),null);
  assert.equal(c.stamp(1033,{presentedFrames:16,mediaTime:2.033}),975);
  assert.equal(c.stamp(1066,{presentedFrames:17,captureTime:1008,mediaTime:2.033}),null);
  assert.equal(c.stamp(1099,{presentedFrames:18,captureTime:1041,mediaTime:2.1}),1041);
  assert.equal(c.origin,'captureTime');
  c.start();
  assert.equal(c.stamp(1300,{presentedFrames:1,presentationTime:1290,captureTime:77}),1290);
  assert.equal(c.origin,'presentationTime');
  c.start();assert.equal(c.stamp(1400,{captureTime:18900000000}),1400);
  assert.equal(c.stamp(1400),null);assert.equal(c.origin,'callback');
});
test('CPU preview consumes only the bitmap returned with the accepted landmarks',async()=>{
  const {c,canvas,video,used}=await host(),d=packet(9),v=d.view;
  assert.ok(c.display(d,true,340));
  assert.deepEqual(used,[9]);assert.equal(c.sequence,9);assert.equal(c.delay[0],43);
  assert.equal(v.closed,1);assert.equal(d.view,undefined);
  assert.equal(canvas.width,1280);assert.ok(video.classList.has('matched'));
  c.clear();assert.equal(canvas.width,1);assert.equal(canvas.classList.size,0);
  assert.equal(video.classList.size,0);
});
test('GPU preview can replace waiting samples but cannot substitute them for the running frame',async()=>{
  const {c,used}=await host();
  const a=packet(11),b=packet(12),d=packet(13),original=[a.view,b.view,d.view];
  c.remember(a);c.remember(b,11);c.remember(d,11);
  assert.deepEqual(original.map(v=>v.closed),[0,1,0]);
  assert.equal(c.waiting.length,2);
  assert.ok(c.display(a,true,444));assert.ok(c.display(d,true,476));
  assert.deepEqual(used,[11,13]);assert.deepEqual(original.map(v=>v.closed),[1,1,1]);
  assert.equal(c.waiting.length,0);
});
test('Changed session, wrong time or a hidden pane release the bitmap without showing it',async()=>{
  for(const override of [{epoch:4},{t:90},{}]){
    const {c,used}=await host(),d=packet(3),image=d.view;
    c.remember(d);assert.equal(c.display({...d,...override},!!Object.keys(override).length,111),false);
    assert.equal(image.closed,1);assert.deepEqual(used,[]);assert.equal(c.sequence,0);
  }
});
