'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const K=require('../app/key-engine.js');
const {Rig,input,aspect}=require('./fixture.cjs');
test('ANSI staggered keyboard geometry and symbols',()=>{
  assert.deepEqual(K.rows.map(r=>r.reduce((n,k)=>n+k.w,0)),[15,15,15,15,15]);
  assert.equal(K.byId.j.x-K.byId.f.x,3);assert.equal(K.byId.e.x-K.byId.d.x,-.25);
  assert.equal(K.printable('1',true,false),'!');assert.equal(K.printable(';',true,false),':');
  assert.equal(K.printable('q',true,true),'q');
});
test('one locked layout remains available for the tracked hand when the other disappears',()=>{
  const r=new Rig(),layout=r.e.layout;
  assert.ok(layout);r.opts={hide:[0]};const half=r.hold(330);
  assert.equal(half.board,layout.board);assert.equal(half.markers.filter(Boolean).length,5);
  assert.ok(half.markers.slice(0,5).every(p=>!p));
  assert.equal(r.tap('j')[0]?.id,'j');
  r.opts={};r.hold(1300);assert.equal(r.e.layout,layout);
  assert.equal(r.events.length,1);
});
test('all letters, digits and punctuation land on the standard key',()=>{
  for(const k of K.keys.filter(k=>k.y<2||k.id==='Space')){
    const rig=new Rig();
    assert.deepEqual(rig.tap(k.id).map(e=>e.id),[k.id],k.id);
  }
});
test('sound alignment permits repeated keys, including consecutive identical letters, at several frame rates',()=>{
  for(const fps of [15,18,24,30,60]){
    const rig=new Rig(true,{},fps);
    const word='hello world 2026';
    for(const c of word)rig.tap(c===' '?'Space':c,{fast:true});
    assert.equal(rig.events.map(e=>K.printable(e.id,false,false)).join(''),word,String(fps));
  }
});
test('the closest hand supplies a visible key preview before a sound and only one output per impulse',()=>{
  const rig=new Rig();
  const r=rig.frame({1:{x:.98,y:.02,z:-.15}});
  assert.equal(r.focus.id,'g');assert.equal(rig.events.length,0);
  rig.frame({1:{x:1,y:.12,z:.05,energy:.6}},true);rig.hold(350);
  assert.deepEqual(rig.events.map(e=>e.id),['g']);
});
test('a microphone without finger evidence, or a moving hand without a sound, cannot type',()=>{
  const r=new Rig();
  for(let i=0;i<120;i++){r.opts.jitter=.007*Math.sin(i);r.frame({},i%8===0);}
  r.tap('m',{sound:false});r.hold(300);
  assert.equal(r.events.length,0);assert.ok(r.rejected.includes('silent'));
});
test('impact with two equally moving fingers is rejected',()=>{
  const rig=new Rig();
  rig.frame({1:{y:-.21},6:{y:-.21}});rig.frame({1:{energy:.7},6:{energy:.7}},true);rig.hold(350);
  assert.equal(rig.events.length,0);assert.ok(rig.rejected.includes('similar'));
});
test('visual fallback accepts abrupt motion and brake, ignores an unchanging pose',()=>{
  const rig=new Rig(false);rig.hold(2000);assert.equal(rig.events.length,0);
  assert.equal(rig.tap('f').length,1);rig.hold(1000);assert.equal(rig.events.length,1);
});
test('a camera gap, pause or hand disappearance never replays pending knocks',()=>{
  for(const action of ['drop','pause','lost']){
    const r=new Rig();r.frame({1:{y:.20,z:-.13,energy:.45}},true);
    if(action==='drop')r.t+=450;
    if(action==='lost')r.opts.hide=[0];
    r.frame({},false,{paused:action==='pause'});r.opts={};r.hold(1400);
    assert.equal(r.events.length,0);
    assert.equal(r.tap('d')[0]?.id,'d');
  }
});
test('translated or rotated hands re-anchor, no typed output while sliding',()=>{
  for(const audio of [false,true]){
    const r=new Rig(audio);
    for(let i=1;i<=13;i++){
      r.opts={dx:i*.009,dy:i*.003,angle:i*.011,scale:1-i*.012};
      r.frame({},i%4===0);
    }
    const rest=r.hold(1400);
    assert.equal(r.events.length,0);assert.ok(rest.board&&rest.sides.every(s=>s.reason==='ready'));
    assert.equal(r.tap('j')[0]?.id,'j');
  }
});
test('replacing a selection, deleting graphemes, case, Enter, undo and redo',()=>{
  const e=new K.Editor();for(const id of ['Shift','h','i','Space','Caps','z','Caps','Enter'])e.key(id);
  assert.equal(e.text,'Hi Z\n');e.select(0,2);e.key('t');assert.equal(e.text,'t Z\n');
  e.key('Undo');assert.equal(e.text,'Hi Z\n');e.key('Redo');assert.equal(e.text,'t Z\n');
  e.external('字🧑‍💻',6,6);e.key('Backspace');assert.equal(e.text,'字');
  e.key('Left');e.key('Delete');assert.equal(e.text,'');
});
test('correction adjusts the chosen key, never a distant key or unrelated text',()=>{
  const a=new Rig().e.layout.board,pt={x:K.byId.f.x+.62,y:0};
  const first=K.rank(a,1,pt)[0];assert.equal(first.id,'g');
  const offsets=K.teach({},a,pt,'f');
  assert.equal(K.rank(a,1,pt,offsets)[0].id,'f');
  assert.equal(K.teach({},a,pt,'q'),null);
  const ed=new K.Editor();ed.key('g',{id:'g',point:pt});assert.equal(ed.correct('f').id,'g');
  assert.equal(ed.text,'f');ed.key('Undo');assert.equal(ed.text,'g');
  ed.external('changed',7,7);assert.equal(ed.correct('t'),null);
});
test('word context only breaks close ties, smart correction is switchable',()=>{
  const a=new Rig().e.layout.board;
  const point={x:K.byId.t.x-.53,y:-1};
  assert.equal(K.rank(a,1,point,{},'wha',false)[0].id,'r');
  assert.equal(K.rank(a,1,point,{},'wha',true)[0].id,'t');
  assert.equal(K.rank(a,1,{x:K.byId.r.x,y:-1},{},'wha',true)[0].id,'r');
});
test('numerical profile omits editor content and all camera coordinates',()=>{
  const p=K.archive({...K.senseDefaults,lag:1000,text:'sensitive'},{f:{x:.4,y:0,n:2,raw:'data'},foo:{x:0,y:0,n:1}});
  assert.equal(p.settings.lag,100);assert.deepEqual(Object.keys(p.offsets),['f']);
  assert.doesNotMatch(JSON.stringify(p),/text|sensitive|raw|wrist|anchor|camera/);
});
test('a momentary occlusion preserves placement but discards stale motion',()=>{
  const rig=new Rig(),a=rig.e.layout.board;
  rig.frame({1:{y:.27,z:-.14,energy:.55}},true);
  rig.opts={hide:[0]};const frame=rig.frame();
  assert.equal(frame.seen,5);assert.equal(frame.focus,null);
  rig.opts={};rig.hold(190);assert.equal(rig.events.length,0);
  assert.equal(rig.e.layout.board,a);assert.equal(rig.tap('r')[0]?.id,'r');
});
test('only a plausible thumb location produces space and either thumb works',()=>{
  const r=new Rig();
  assert.equal(r.tap('Space',{index:0})[0]?.id,'Space');
  assert.equal(r.tap('Space',{index:5})[0]?.id,'Space');
  const a=r.e.layout.board;
  assert.deepEqual(K.rank(a,0,{x:6.25,y:-1.9}),[]);
  assert.equal(K.keyCenter(K.byId.Space).x,7.5);
});
test('microphone onset, warmup, sustained sound and output privacy at three sample rates',()=>{
  const {KnockMeter}=require('../app/knock-worklet.js');
  for(const hz of [16000,44100,48000]){
    const out=[],meter=new KnockMeter(hz,d=>out.push(d));
    const data=new Float32Array(hz*2);
    for(let i=0;i<data.length;i++){
      const t=i/hz;
      data[i]=.001*Math.sin(800*t);
      if((t>.10&&t<.12)||(t>.41&&t<.43)||(t>.7&&t<.73))data[i]+=.12*Math.sin(6600*t);
      if(t>1)data[i]+=.045*Math.sin(1600*t);
    }
    for(let i=0;i<data.length;i+=128)meter.feed(data.subarray(i,i+128),i/hz);
    const hits=out.filter(v=>v.hit);
    assert.equal(hits.filter(v=>v.time<.99).length,2);
    assert.ok(hits.filter(v=>v.time>=.99).length<=1);
    assert.ok(!hits.some(v=>v.time<.27));
    assert.ok(out.every(v=>Object.keys(v).sort().join(',')==='hit,level,ready,time'));
  }
});
test('steady hands and small deterministic jitter remain silent for thirty seconds',()=>{
  for(const audio of [true,false]){
    const r=new Rig(audio);
    for(let f=0;f<900;f++){
      r.opts={jitter:.009*Math.cos(f*.43),dx:.002*Math.sin(f*.2)};
      r.frame({},f%6===2);
    }
    assert.equal(r.events.length,0);
  }
});
test('one rigid grid, one space, and an invertible camera transform regardless of input bias',()=>{
  const rig=new Rig(),board=rig.e.layout.board;
  assert.ok(Object.isFrozen(board));
  assert.equal(K.keys.filter(k=>k.id==='Space').length,1);
  const pre=K.keys.map(k=>K.toImage(board,k.x,k.y));
  rig.e.offsets=K.teach({},board,{x:K.byId.f.x+.59,y:.26},'f');
  assert.ok(rig.e.offsets.f.x>.25);
  assert.deepEqual(K.keys.map(k=>K.toImage(board,k.x,k.y)),pre);
  const unit=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
  const f=K.toImage(board,K.byId.f.x,0),j=K.toImage(board,K.byId.j.x,0);
  assert.ok(Math.abs(unit(f,j)-3*board.pitch)<1e-9);
  for(const [i,k] of K.keys.entries()){
    assert.ok(unit(K.toGrid(board,pre[i]),k)<1e-9);
    assert.ok(Math.abs(unit(K.toImage(board,k.x,k.y+1),pre[i])-board.pitch)<1e-9);
  }
});
test('all ten fingers move independently, between keys as well as over a key',()=>{
  for(let i=0;i<10;i++){
    const r=new Rig(),base=r.frame(),scale=base.board.pitch/.045;
    assert.deepEqual(base.markers.map(p=>p.id),K.homes);
    const moved=r.frame({[i]:{x:.31*scale,y:-.17*scale}});
    assert.equal(moved.board,base.board);
    for(let j=0;j<10;j++){
      assert.equal(moved.markers[j].index,j);
      const dx=moved.markers[j].x-base.markers[j].x,dy=moved.markers[j].y-base.markers[j].y;
      assert.ok(Math.abs(dx-(i===j?.31:0))<1e-8);
      assert.ok(Math.abs(dy-(i===j?-.17:0))<1e-8);
    }
  }
});
test('a reach of one whole hand does not drag the other hand or re-seat the keyboard',()=>{
  const r=new Rig(),start=r.frame();
  for(let i=0;i<48;i++){
    r.t+=r.dt;
    const h=input();
    for(const p of h[0].points){p.x-=.07;p.y+=.04;}
    const out=r.e.update(h,r.t,aspect,{audio:true});
    assert.equal(out.board,start.board);assert.deepEqual(out.markers.slice(5),start.markers.slice(5));
    assert.equal(out.events.length,0);
  }
  assert.equal(r.hold(800).board,start.board);
});
test('move both palms then settle, preserving rotation and uniform scale through a single refit',()=>{
  const r=new Rig(),old=r.frame().board;
  const tx=.046,ty=-.012,s=.84,angle=.21,c=Math.cos(angle),b=Math.sin(angle);
  let out;
  for(let i=0;i<55;i++){
    const hands=input();
    for(const h of hands)for(const p of h.points){
      const x=p.x-old.x,y=p.y/aspect-old.y;
      p.x=old.x+tx+s*(c*x-b*y);p.y=aspect*(old.y+ty+s*(b*x+c*y));p.z*=s;
    }
    r.t+=r.dt;out=r.e.update(hands,r.t,aspect,{audio:true,knocks:i<6?[r.t]:[]});
    if(i===0)assert.equal(out.board,null);
    assert.equal(out.events.length,0);
  }
  assert.ok(Math.abs(out.board.pitch/old.pitch-s)<1e-8);
  assert.ok(Math.abs(out.board.roll-angle)<1e-8);
  assert.deepEqual(out.markers.map(p=>p.id),K.homes);
});
test('missing hand before first placement and hidden fingers never create phantom dots',()=>{
  const rig=new Rig();rig.e.reset();rig.opts={hide:[0]};
  const initial=rig.hold(1600);
  assert.equal(initial.board,null);assert.equal(initial.markers.filter(Boolean).length,0);
  rig.opts={};const full=rig.hold(1250);assert.equal(full.markers.filter(Boolean).length,10);
  const hands=input();hands[1].clipped=[false,true,false,false,false];
  rig.t+=rig.dt;const cut=rig.e.update(hands,rig.t,aspect,{audio:true});
  assert.equal(cut.markers[6],null);assert.equal(cut.markers.filter(Boolean).length,9);
  rig.opts={hide:[0,1]};assert.equal(rig.hold(1050).board,null);
});
test('both thumbs can glide along the same space key, neither is fixed to a single point',()=>{
  const r=new Rig(),a=r.frame(),b=r.frame({0:{x:.36},5:{x:-.22}});
  for(const i of [0,5]){assert.equal(b.markers[i].id,'Space');assert.notEqual(b.markers[i].x,a.markers[i].x);}
  assert.equal(b.events.length,0);assert.equal(b.board,a.board);
});
test('mode and settings store no hand geometry or video frame data',()=>{
  const saved=K.archive({mode:2,mirror:true,board:new Rig().e.layout.board}, {});
  assert.equal(saved.v,410);assert.equal(saved.settings.mode,2);assert.equal(saved.settings.mirror,true);
  assert.ok(!('board' in saved.settings));assert.equal(K.archive({mode:-7},{}).settings.mode,0);
  assert.equal(K.senseDefaults.mode,0);
});
