'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const K=globalThis.DeskKeys=require('../app/key-engine');
const A=require('../app/practice');
const P=require('../app/pressure');
const board={paper:true,aspect:1,pitch:.05,grid:p=>({x:(p.x-.2)/.05,y:(p.y-.4)/.05})};
const peak={x:.2+6.25*.05,y:.4,area:192,confidence:.86};
const mat={n:0,aspect:1,span:1,a:1,b:0,u:.5,v:.5,tips:[
  {x:.54,y:.57},{x:.50,y:.41},{x:.442,y:.39},{x:.37,y:.39},{x:.27,y:.42}]};
const event={uid:9,id:'f',signalTime:4500,index:1,anchor:board,point:{x:5.8,y:0},candidates:[{id:'f'},{id:'g'}]};
const hit=(peaks=[],m=mat,e=event)=>P.resolve(K,e,m,peaks);
function fixture(){
  const s={active:{running:true,worker:{postMessage:d=>requests.push(d)}},options:{paper:true},live:{board},
    ed:{start:1,text:'f'},epoch:7,files:{postMessage:v=>sent.push(v)},notify(){},outState:'off'};
  let t=4600;
  const requests=[],sent=[],c=new P.Client(s,()=>t);
  c.enable(true);
  c.receive({kind:'gpu-ready',mode:'pressure',provider:'CUDAExecutionProvider',session:500001});
  return {s,c,requests,sent,advance:n=>t+=n,result:()=>({...requests.at(-1),kind:'pressure-result',peaks:[peak],ms:25})};
}
test('All camera flips, rotated palm and a rectangular sensor round trip in physical pixels',()=>{
  const W=1280,H=720;
  for(const flipX of [false,true])for(const flipY of [false,true])for(const angle of [0,.61,1.1,2.87,3.5]){
    const o={flipX,flipY},a=Math.cos(angle),b=Math.sin(angle);
    const raw=Array.from({length:21},(_,i)=>{
      const x=i?(.04*(Math.floor((i-1)/4)-2)):0,y=i?.06+.037*((i-1)%4):0;
      return {x:.5+x*a-y*b,y:.47+(x*b+y*a)*W/H};
    });
    const m=P.plan(raw,W/H,o);assert.ok(m);
    const T=P.matrix(m,W,o);
    const project=p=>({x:(T[0]*p.x*W+T[2]*p.y*H+T[4])/448,y:(T[1]*p.x*W+T[3]*p.y*H+T[5])/448});
    for(const p of raw){
      const q=project(p),r=P.invert(m,q);
      assert.ok(q.x>.15&&q.x<.85&&q.y>.15&&q.y<.85);
      assert.ok(Math.hypot(r.x-(flipX?1-p.x:p.x),r.y-(flipY?1-p.y:p.y)*H/W)<1e-10);
    }
    assert.ok(project(raw[12]).y>project(raw[0]).y);
  }
  assert.equal(P.plan([],1),null);
  assert.equal(P.plan(Array(21).fill({x:.5,y:.5}),1.5),null);
});
test('Only the striking finger can move the result to a nearby letter in the shortlist',()=>{
  const p=hit([peak]);
  assert.equal(p.id,'g');assert.ok(Math.abs(p.x-6.25)<1e-10);
  assert.equal(hit([peak],{...mat,n:1}),null);
  assert.equal(hit([peak],{...mat,aspect:1.3}),null);
  assert.equal(hit([peak],{...mat,tips:mat.tips.map((t,i)=>i===2?{x:peak.x,y:peak.y}:t)}),null);
  for(const update of [{index:0},{index:NaN},{index:15},{candidates:[{id:'f'},{id:'h'}]},
     {id:'q'},{anchor:{...board,paper:false}},{padPoint:{x:5.25,y:0}}])
    assert.equal(hit([peak],mat,{...event,...update}),null);
});
test('Two contacts, a border, a broad blob and low confidence must all abstain',()=>{
  assert.equal(hit([peak,{...peak,x:peak.x-.003}]),null);
  for(const bad of [{area:12},{area:10000},{confidence:.7},{confidence:1.1},{x:.488},{y:NaN},{x:.55},{x:0},null])
    assert.equal(hit([bad?{...peak,...bad}:bad]),null);
  assert.equal(hit([]),null);
});
test('Missing session, frame or hand never falls back to the newest crop',async()=>{
  const ring=new P.Crops();
  ring.frames=[{t:120,pressure:3,epoch:9,each:[{m:mat,cv:{convertToBlob:async()=>new Blob(['ok'])}}]}];
  const q={t:120,n:0,epoch:9,session:3,seq:8};
  for(const bad of [{t:121},{epoch:10},{n:1},{session:4}]){
    assert.equal((await ring.request({...q,...bad})).jpeg,undefined);
  }
  assert.equal((await ring.request(q)).jpeg,'b2s=');
  ring.save({pressure:false},[]);assert.equal(ring.frames.length,0);
});
test('Only the original result from the exact camera session can create a local suggestion',()=>{
  const {c,s,sent,requests,result}=fixture();
  c.capture(event);
  assert.equal(requests[0].t,event.signalTime);assert.equal(requests[0].n,0);
  c.crop({...requests[0],t:4501,m:mat,jpeg:'bad'});
  assert.equal(sent.length,1);
  c.crop({...requests[0],m:mat,jpeg:'pic'});
  assert.equal(sent.length,2);assert.ok(sent[1].startsWith('gpu:frame:'));
  assert.equal(JSON.parse(sent[1].slice(10)).jpeg,'pic');
  for(const change of [{t:4501},{seq:3},{session:1},{epoch:4}]){c.receive({...result(),...change});assert.equal(c.live,null);}
  c.receive(result());assert.equal(c.live.pick.id,'g');assert.equal(s.ed.text,'f');
  c.receive(result());assert.equal(c.hits,1);
  c.enable(false);assert.equal(c.live,null);assert.equal(sent.at(-1),'gpu:stop');
});
test('Trial change, timeout, pause, board replacement and system typing discard outstanding replies',()=>{
  for(const stop of [(s,c)=>s.epoch++,(s,c)=>s.live.board={...board},(s,c)=>s.trial=null,
      (s,c)=>s.outState='bound',(s,c)=>s.paused=true,(s,c)=>c.clear(),(s,c,advance)=>advance(1100)]){
    const {s,c,requests,advance,result}=fixture();
    const q=s.trial={active:true};
    c.capture(event);c.crop({...requests[0],m:mat,jpeg:'pic'});
    stop(s,c,advance);c.receive(result());assert.equal(q.pressure.done,0);assert.equal(c.hits,0);
    assert.equal(c.live,null);
  }
  const {s,c,advance}=fixture();
  c.capture(event);advance(2000);c.tick();assert.equal(c.state,'failed');
  s.options.gpuMesh=true;c.enable(true);assert.equal(c.observing,false);
});
test('A matched trial writes just its counterfactual contact and no editor data',()=>{
  const {s,c,requests,result}=fixture();
  const q=s.trial={active:true,target:'g',events:[event],elapsed:620};
  c.capture(event);c.crop({...requests[0],m:mat,jpeg:'pic'});c.receive(result());
  assert.equal(c.live,null);assert.equal(q.events[0].id,'f');assert.equal(q.pressure.done,1);
  const v=P.score(A,q);assert.equal(v.text,'g');assert.equal(v.changed,1);assert.equal(v.raw.cer,0);
  assert.ok(!JSON.stringify(q.pressure).includes('jpeg'));
});
test('Scoring preserves overlapping stroke order and inserts pending keys only into isolated gaps',()=>{
  const q={events:[event,{uid:10,signalTime:4470,id:'d'},{uid:11,signalTime:5020,id:'a'}],target:'fdga',elapsed:720,
    pressure:{asked:4,done:3,points:[]}};
  assert.equal(P.score(A,q).text,'fda');
  q.pressure.points=[{t:4410,pending:true,id:'b',uid:15},{t:4680,pending:true,id:'g',uid:16},
    {t:4770,pending:false,id:'r',uid:9}];
  const result=P.score(A,q);
  assert.equal(result.text,'fdga');assert.equal(result.inserted,1);assert.equal(result.changed,0);
  assert.equal(q.events.length,3);
});

test('Do not discard a nearer same-row G behind two diagonal keys near F',()=>{
  const Spot=require('../app/spot');
  const e={...event,point:{x:5.43875,y:.32272},candidates:['f','v','c','g'].map(id=>({id}))};
  const x=.2+5.951*.05;
  assert.equal(hit([{...peak,x}],mat,e).id,'g');
  assert.deepEqual(Spot.evidence(e).keys.map(k=>k.key),['f','v','g']);
  assert.deepEqual(Spot.evidence(e,['f','v']).keys.map(k=>k.key),['f','v']);
  assert.equal(Spot.evidence(e,['f']),null);
});

test('Both reviewers request the geometric landing frame, even when the motion peak occurred earlier',()=>{
  const series=[{point:{x:5.29,y:0},t:4467},{point:{x:5.66,y:0},t:4500},{point:{x:6.19,y:0},t:4533},{point:{x:6.21,y:0},t:4566}];
  const pick=K.landing(series,series[1],4500);
  assert.equal(pick.method,'stop');
  const at=K.contactFrame(series,series[1],pick).t;
  assert.equal(at,4533);
  const {c,requests}=fixture();
  const e={...event,contactTime:at};c.capture(e);
  assert.equal(requests[0].t,4533);
  const Spot=require('../app/spot');
  const b=new Spot.Frames();b.board=board;let matched=0;
  b.frames=series.map(z=>({epoch:1,t:z.t,canvas:{getContext(){matched=z.t;throw Error('inert probe')}}}));
  b.take(e,1);assert.equal(matched,4533);
  matched=0;b.frames=b.frames.filter(q=>q.t!==4533);
  b.take(e,1);assert.equal(matched,0);
  const jitter=[{point:{x:5.2,y:0},t:0},{point:{x:5.8,y:0},t:33},{point:{x:5.23,y:0},t:66}];
  const median=K.landing(jitter,jitter[1],33);
  assert.equal(median.method,'median');
  assert.equal(K.contactFrame(jitter,jitter[1],median).t,66);
});
