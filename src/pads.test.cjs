'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const K=require('../app/key-engine.js'),P=require('../app/pads.js'),T=require('../app/oblique.js');
const {replay,cases}=require('./pads-fixture.cjs');
const {SheetRig}=require('./adjacent-fixture.cjs');
const {Lab}=require('./oblique-fixture.cjs');
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+' vs '+b);
function setup(){
 const rig=new SheetRig(K,false);
 const s=rig.step({},false,{pad:{}});
 const q=new P.Course(K,T,s.board);q.start();
 const feed=(count=26,h=s.hands,b=s.board)=>{
   for(let j=0;j<count;j++)q.feed(h,b,rig.t+=34);
 };
 return {rig,s,q,feed};
}
for(const fps of [18,30,60])for(const audio of [false,true]){
 test('direction reversal, row crossing, straight control, thumbs, centres and boundary '+fps+' Hz mic '+audio,()=>{
   for(const c of cases){
     const result=replay({...c,fps,audio});
     assert.equal(result.after,c.expected,c.name);
     if(c.name==='right diagonal'||c.name==='same tip straight')assert.equal(result.before,'g');
     if(c.expected==='MISS'){assert.equal(result.sim.rejected.at(-1),'boundary');continue;}
     const a=result.event.padPoint,b=result.mark;
     close(a.x,b.x);close(a.y,b.y);assert.equal(result.event.index,c.j??1);
   }
 });
}
test('all 60 keys can be selected by a projected landing, on both input paths',()=>{
 for(const audio of [false,true])for(const k of K.keys){
   const j=k.finger%5===0&&k.id!=='Space'?1:k.finger;
   const r=replay({j,x:k.x,y:k.y-.28,dx:0,dy:.7,audio});
   assert.equal(r.after,k.id);assert.equal(r.event.index,j);
 }
});
test('steeper last segment or a flexed joint reduces projected retreat',()=>{
 const h=setup().s,hand=structuredClone(h.hands[0]),b=h.board;
 const flat=P.geometry(hand,1,b);
 hand.p[7].z=hand.span*.28;hand.p[6].z=hand.span*.56;
 const steep=P.geometry(hand,1,b);
 assert.ok(steep.move.y<flat.move.y);
 hand.p[7].z=hand.p[6].z=0;
 hand.p[6].y=hand.p[7].y;hand.p[6].x+=b.pitch*.8;
 const bent=P.geometry(hand,1,b);assert.ok(bent.move.y<flat.move.y);
 assert.equal(P.geometry(hand,1,null),null);
 hand.p[7].x=NaN;assert.equal(P.geometry(hand,1,b),null);
});
test('both thumb landmarks use their own shorter estimate and do not snap to the centre',()=>{
 const {q,feed,s}=setup();feed();assert.equal(q.count,10);
 for(const j of [0,5]){
   const h=s.hands[j/5],m=q.entries[j],p=P.contact(P.geometry(h,0,s.board),m);
   assert.equal(m.trim[0],0);close(p.x,p.tip.x);close(p.x,j===0?6.38:7.12);assert.notEqual(p.x,K.byId.Space.x);
   assert.ok(Math.hypot(...m.ref)<=.32);
 }
});
test('each hand can complete separately, including a single finger after an interruption',()=>{
 const {s,q,feed}=setup(),[a,b]=s.hands;
 feed(10,[a,null]);q.interrupt('pause');feed(12,[a,null]);assert.equal(q.count,0);
 feed(20,[a,null]);assert.equal(q.count,5);assert.ok(!q.allow);q.review();assert.ok(q.allow);
 const left=JSON.stringify(q.model.entries.slice(0,5));
 q.start();const h=structuredClone(b);h.visible[4]=false;
 feed(24,[null,h]);assert.equal(q.count,9);feed(24,[null,b]);assert.equal(q.count,10);assert.ok(q.allow);
 assert.equal(JSON.stringify(q.model.entries.slice(0,5)),left);
});
test('bad paper geometry cannot capture a profile or apply offsets',()=>{
 const {rig,s,q,feed}=setup();
 const moved={...s.board,corners:s.board.corners.map(p=>({...p,x:p.x+.11}))};
 feed(30,s.hands,moved);assert.equal(q.count,0);feed();
 assert.equal(rig.step({},false,{pad:{model:q.model}}).padMatched,true);
 assert.equal(rig.step({},false,{paper:moved,pad:{model:q.model}}).padMatched,false);
 assert.equal(rig.step({},false,{paper:null,pad:{model:q.model}}).contacts,null);
});
test('two lift-return cycles refine exactly one finger independent of a recognized letter',()=>{
 const {q,s,feed}=setup();feed();
 const before=JSON.stringify(q.model.entries.slice(1));q.retry(0);
 const rising=structuredClone(s.hands);
 rising[0].p[4].z-=s.board.pitch*.38;
 feed(15);feed(6,rising);feed(4,[null,null]);feed(18);assert.equal(q.taps.length,0);
 feed(6,rising);feed(10);assert.equal(q.taps.length,1);
 feed(6,rising);feed(10);assert.ok(q.allow);assert.equal(q.entries[0].n,2);
 assert.equal(JSON.stringify(q.model.entries.slice(1)),before);
});
test('a personal home model follows subsequent movement without fixing a fingertip to the home key',()=>{
 const {q,feed}=setup();feed();const model=q.model;
 const r=replay({model,x:8.25,y:-.21,dx:0,dy:.67,j:1});
 assert.equal(r.after,'j');assert.equal(r.last.padMatched,true);
 assert.equal(replay({model,x:5.25,y:-.21,dx:0,dy:.67,j:1}).after,'f');
});
test('profile validation copies numeric calibration only, bounds inputs and discards samples',()=>{
 const {q,feed}=setup();feed();const m=q.model;
 assert.deepEqual(P.clean({...m,images:['x'],entries:m.entries.map(v=>({...v,hands:[]}))}),m);
 for(const v of [null,{},[1,2],{rev:5}, {...m,entries:[]},{...m,view:[0]},{...m,entries:Array(10).fill(null)}])assert.equal(P.clean(v),null);
 for(const bad of [{trim:[0,Infinity]},{ref:[.46,.46]},{n:-1},{ref:['x',1]}]){
   const a=structuredClone(m);Object.assign(a.entries[4],bad);assert.equal(P.clean(a),null);
 }
 assert.equal(K.archive({padStrength:1},{}).settings.padStrength,40);
 assert.equal(K.archive({padStrength:999},{}).settings.padStrength,150);
});
test('near-zero and clipped landmarks cannot invent strokes, nor do static hands',()=>{
 const {s,rig}=setup();const h=structuredClone(s.hands[1]);
 h.p[8]={...h.p[7]};assert.equal(P.geometry(h,1,s.board),null);
 h.visible[3]=false;assert.equal(P.geometry(h,3,s.board),null);
 const last=rig.rest(60,{}, {pad:{}});
 assert.equal(last.contacts.filter(Boolean).length,10);assert.equal(rig.events.length,0);
 const off=rig.step({},false,{pad:null});assert.equal(off.contacts,null);
});
test('calibrated F/G model centres the pose delta, without applying the paper offset twice',()=>{
 const l=new Lab();l.learn();l.verify();
 const p=l.sim.step({},false,{pad:{}});const r=T.measure(p.hands[0],p.board,l.sim.t);
 const m=T.clean({...l.q.model,padRef:r.pad.shape});
 const plain=T.project(m,{...r,pad:null}),withPad=T.project(m,r);
 close(plain.x,withPad.x);close(plain.y,withPad.y);
 const tilted=T.project(m,{...r,pad:{...r.pad,shape:[-.17,.24]}});
 assert.ok(tilted.x<plain.x);
 assert.equal(T.clean({...m,padRef:[2,1]}),null);
});
