'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {SheetRig}=require('./adjacent-fixture.cjs');
const {example}=require('./benchmark-outline.cjs');
const K=require('../app/key-engine'),P=require('../app/precision'),R=require('../app/outline');
function model(fail=false){
  const p=P.empty(new SheetRig(K,false).board,'cpu',100);
  for(const name of ['f','g'])for(const a of [-.12,-.04,.04,.12,-.15,.15]){
    const k=K.byId[name],bad=fail&&Math.abs(a)>.14;
    P.learn(p,k,{index:1,point:{x:k.x+a*.82,y:0},outline:{x:bad?a:-a,y:0,quality:.88}});
  }
  return p;
}
function stroke(bias,profile,opt={},x=.63){
  const rig=new SheetRig(K,false,30,opt),fn=rig.engine.update.bind(rig.engine);
  let frame=0;
  rig.engine.update=(hands,...args)=>{
    frame++;
    const v=typeof bias==='function'?bias(frame):bias;
    if(v)hands[0].outline=[null,[v*rig.board.pitch,0,.91]];
    return fn(hands,...args);
  };
  const at={1:{x,y:-.31,z:.03,energy:.75}},before={1:{x,y:-.55,z:-.32}};
  rig.stroke(before,at,{1:{x,y:-.31}},{profile,pad:{strength:100}});
  return rig;
}
test('An oblique finger can be centred from both sides in warm and cool lighting',()=>{
  for(let style=0;style<4;style++)for(const delta of [-.18,.2]){
    const v=example(24,.58,delta,style,.75);
    assert.ok(v&&v.error<.043);
  }
  assert.equal(example(32,-.6,.0,0,.78,7,'touching'),null);
  assert.equal(example(34,.25,.0,1,.78,7,'blank'),null);
  assert.equal(example(10,.25,.18),null);
});
test('A single unstable silhouette or an adjacent tap outside the temporal window is not evidence',()=>{
  const h={t:220,point:{x:1,y:1},outline:{x:.2,y:.01,quality:.81}};
  for(const q of [{t:220},{t:90},{t:250,point:{x:2,y:1}},{t:240,outline:{x:-.2,y:0,quality:.84}}])
    assert.equal(R.stable([h,{...h,...q}],h),null);
  assert.deepEqual(R.stable([h,{...h,t:270}],h),h.outline);
});
test('Mirroring and rotation apply before the observed edge is projected into key space',()=>{
  const tip={x:.55,y:.445};
  for(const flipX of [true,false])for(const flipY of [true,false]){
    const b={paper:true,pitch:.04,flipX,flipY,grid:p=>({x:p.x/.04,y:p.y/.04})};
    const z=R.displacement(b,tip,[.004,-.002,.91]);
    assert.ok(Math.abs(z.x-(flipX?-.10:.10))<1e-6&&Math.abs(z.y-(flipY?.05:-.05))<1e-6);
    assert.equal(R.displacement(b,tip,[.04,.01,.99]),null);
    assert.equal(R.displacement(b,tip,[.01,.002,.53]),null);
  }
});
test('Personal contour requires a held-out improvement, several labels and an adequate signal',()=>{
  const good=P.clean(model()),bad=P.clean(model(true));
  assert.ok(P.prepare(good).outline.checked>=4);
  assert.equal(P.prepare(bad).outline,null);
  assert.equal(R.fit({'1:f':good.outline['1:f']}),null);
  const fit=P.prepare(good).outline;
  assert.equal(R.estimate(fit,'1:j',{x:.1,y:0,quality:.9}),null);
  assert.equal(R.estimate(fit,'1:g',{x:.35,y:0,quality:.9}),null);
  assert.equal(R.estimate(fit,'1:g',{x:.16,y:0,quality:.68}),null);
  assert.ok(R.estimate(fit,'1:f',{x:.27,y:0,quality:.9}).x<=.15);
  assert.equal(P.clean({...good,source:'gpu'}).outline,undefined);
  assert.equal(P.clean({...good,outline:{'1:f':[[4,3,2,1]],'6:j':[[0,0,0,0]]}}).outline,undefined);
});
test('Same F/G boundary motion goes left or right only with consistent and validated edge measurements',()=>{
  const p=P.clean(model());
  const basic=stroke(null,p),f=stroke(-.16,p),g=stroke(.16,p);
  assert.equal(basic.output(),'');assert.ok(basic.rejected.includes('boundary'));
  assert.equal(f.output(),'f');assert.equal(g.output(),'g');
  assert.ok(f.events[0].candidates[0].edge.x<0&&g.events[0].candidates[0].edge.x>0);
  assert.deepEqual(f.events[0].point,g.events[0].point);
  assert.equal(stroke(.16,p,{outline:false}).output(),'');
  assert.equal(stroke(.16,model(true)).output(),'');
  assert.equal(stroke(q=>q%2?.16:-.16,p).output(),'');
  assert.equal(stroke(.16,p,{},0).output(),'f');
  assert.equal(stroke(-.16,p,{},1).output(),'g');
});
test('Optional edge state survives archiving and stays separate from the coordinates used for learning',()=>{
  assert.equal(K.archive({outline:false}).settings.outline,false);
  assert.equal(K.archive({}).settings.outline,true);
  const p=P.clean(JSON.parse(JSON.stringify(model())));
  const z=stroke(.16,p).events[0];
  assert.ok(z.outline&&z.candidates[0].edge);
  P.learn(p,K.byId.g,z);
  assert.ok(Math.abs(p.bins['1:g'].at(-1)[0]-(z.point.x-K.byId.g.x))<.001);
});
