'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const K=require('../app/key-engine'),A=require('../app/practice'),P=require('../app/precision');
const B=require('./benchmark-v300.cjs'),{compare}=require('./replay-v300.cjs');
const board={paper:true,flipX:false,flipY:false,pitch:.046,corners:[{x:.11,y:.11},{x:.87,y:.12},{x:.88,y:.5},{x:.1,y:.51}]};
const tap=(id,dx,dy,index=K.byId[id].finger)=>({index,point:{x:K.byId[id].x+dx,y:K.byId[id].y+dy}});
const groups=(ids,dx,dy=0)=>[...ids].map(id=>[-.025,0,.025].map(d=>tap(id,dx+d,dy-d*.35)));
const drill=(ids='fg',dx=.54,dy=.03,previous=null,g=groups(ids,dx,dy))=>
  A.pinPair([...ids],g,previous,board,'webgl',100,{});
function predict(profile,e,prev={}){
 const model=P.prepare(profile),o=P.offsetsAt(model,e.index,K.byId,e.point,prev);
 return P.rank(K.rank(board,e.index,e.point,o),K.byId,e.index,e.point,model,[0,0],.055,null,o);
}
test('six explicit taps change the intended finger only, with real UI scoring thresholds',()=>{
 const result=drill();assert.equal(result.accepted,6);
 const profile=result.profile,model=P.prepare(profile);
 assert.equal(P.count(profile),6);assert.equal(profile.pos.length,0);
 assert.deepEqual(profile.bins,{});assert.equal(model.shared[1],null);
 assert.equal(model.probability,null);
 const old={j:{x:.13,y:-.2,n:3}},x=tap('f',.56,.04);
 assert.equal(predict(null,x)[0].id,'g');assert.equal(predict(profile,x)[0].id,'f');
 assert.equal(predict(profile,{...x,index:2})[0].id,'g');
 assert.equal(predict(profile,tap('g',.51,.01))[0].id,'g');
 assert.equal(P.offsetsAt(model,1,K.byId,tap('r',.56,0).point,old),old);
 assert.equal(P.offsetsAt(model,6,K.byId,x.point,old),old);
 assert.equal(P.offsetsAt(model,1,K.byId,tap('h',-.07,0).point,old),old);
 assert.deepEqual(old,{j:{x:.13,y:-.2,n:3}});
});
test('calibration follows the finger that actually played each key, including non-standard fingering',()=>{
 const g=groups('jk',-.49);
 for(const row of g[0])row.index=7;
 const result=drill('jk',0,0,null,g);
 assert.deepEqual(result.fingers,[7,7]);
 assert.equal(predict(result.profile,tap('j',-.54,.01,7))[0].id,'j');
 assert.equal(predict(result.profile,tap('j',-.54,.01,6))[0].id,'h');
});
test('horizontal, staggered, vertical, reverse, sign and punctuation pairs',()=>{
 for(const [ids,dx,dy] of [['gf',-.52,.08],['hj',.57,-.02],['rf',.06,.54],['fv',-.07,-.59],['mn',-.48,.15],['jk',-.54,0],[';.',.04,-.26],['io',.12,.05],['[]',.25,.3],['12',-.42,.1]]){
   const q=drill(ids,dx,dy);
   assert.ok(q.profile,ids+' '+q.error);
   for(const k of ids)for(const d of [-.06,.025,.08]){
     const p=tap(k,dx+d,dy-d*.5),rank=predict(q.profile,p);
     assert.equal(rank[0].id,k);assert.ok(rank[0].pin);
     assert.ok(Math.abs(rank[0].correction.x-dx)<.002);
   }
 }
});
test('a single bad point is shown as rejected and cannot move the centre',()=>{
 const g=groups('fg',.46,.02);g[0][0]=tap('f',-.47,.16);
 const f=drill('fg',0,0,null,g);
 assert.equal(f.accepted,5);assert.deepEqual(f.used[0],[false,true,true]);
 assert.equal(P.count(f.profile),5);
 assert.ok(Math.abs(f.centres[0].x-K.byId.f.x-.46)<.03);
 assert.equal(predict(f.profile,tap('f',.51,0))[0].id,'f');
});
test('overlaps, swapped keys, unstable groups, short batches and bad coordinates do not replace an existing profile',()=>{
 const p=drill().profile,prior=structuredClone(p);
 for(const g of [
  [groups('fg',.5)[0],groups('fg',-.5)[1]],
  [groups('fg',.67)[0],groups('fg',-.67)[1]],
  [groups('fg',0)[0].slice(1),groups('fg',0)[1]],
  [[tap('f',-.5,0),tap('f',.11,.42),tap('f',.54,.03)],groups('fg',0)[1]],
  [groups('fg',0)[0].map((e,i)=>({...e,index:i+1})),groups('fg',0)[1]],
  groups('fg',.9),groups('fg',NaN),groups('fg',0,Infinity)
 ]){
   const q=drill('fg',0,0,p,g);assert.ok(q.error);assert.equal(q.profile,undefined);
   assert.deepEqual(p,prior);
 }
 assert.ok(drill('fj').error);assert.ok(drill(';,').error);assert.ok(drill('ff').error);
});
test('a later drill cannot crowd another saved key of the same finger',()=>{
 const p=drill('fg',-.36).profile,prior=structuredClone(p);
 const collision=drill('rf',.46,0,p);
 assert.match(collision.error,/G/);assert.deepEqual(p,prior);
 const safe=drill('rf',-.24,0,p);
 assert.ok(safe.profile);assert.equal(P.count(safe.profile),9);
 assert.equal(predict(safe.profile,tap('g',-.36,0))[0].id,'g');
});
test('explicit profile is isolated by view, tracker, handedness of image and pad mode',()=>{
 const f=drill().profile;assert.ok(P.matches(f,board,'webgl',100));
 assert.ok(!P.matches(f,board,'cpu',100));assert.ok(!P.matches(f,board,'gpu',100));
 assert.ok(!P.matches(f,board,'webgl',0));assert.ok(!P.matches(f,board,'webgl',115));
 for(const b of [{...board,flipY:true},{...board,flipX:true},{...board,pitch:.051},
     {...board,corners:board.corners.map(p=>({...p,x:p.x+.1}))}])assert.ok(!P.matches(f,b,'webgl',100));
});
test('staged two-key anchors do not overwrite phrase data and do not duplicate on replacement',()=>{
 const q=P.empty(board,'webgl',100);
 for(const id of 'fgfgrrfd')assert.ok(P.learn(q,K.byId[id],tap(id,-.24,.07)));
 const saved=P.clean(q),before=structuredClone(saved),p=drill('fg',.57,0,saved).profile;
 assert.deepEqual(saved,before);assert.deepEqual(p.bins,saved.bins);
 assert.equal(predict(p,tap('f',.57,.03))[0].id,'f');
 const next=drill('fg',-.51,.04,p).profile;
 assert.equal(P.count(next),P.count(saved)+6);assert.equal(predict(next,tap('g',-.53,.05))[0].id,'g');
 const other=drill('hj',-.49,0,next).profile;
 assert.equal(P.count(other),P.count(saved)+12);
 const loaded=P.clean(JSON.parse(JSON.stringify(other)));
 assert.deepEqual(loaded,other);assert.deepEqual(P.clean({...loaded,pins:null}),saved);
});
test('discard malformed pins, oversized displacements, object names and invented fingers',()=>{
 const data=P.empty(board,'cpu',100);
 for(const pins of [{'0:x':[[0,0],[0,0]]},{'1:Space':[[0,0],[0,0]]},{'3:f':[[1,.7],[1,.7]]},
   {'6:j':[[NaN,0],[0,0]]},{'2:d':[[0,0]]},{'2:d':[[0,0],[.65,0]]},{'4:a':'abc'},
   {'1:__proto__':[[0,0],[0,0]]},{'7:k':[[0,0],[0,0],[0,0],[0,0]]}]){
    assert.equal(P.clean({...data,pins}),null);
 }
});
test('through the full engine a replay restores the calibration, and Smart off or changed source restores baseline',()=>{
 const log=B.scenario({cx:2,cy:-14,cz:19,seed:8821,rate:30,drop:0,bias:.53,target:'ffggfgffgg'});
 log.decode=false;const base=compare(log);
 const q=A.pinPair(['f','g'],groups('fg',.53,.06),null,base.board,'cpu',100);
 assert.ok(q.profile,q.error);
 const calibrated=compare({...log,profile:q.profile});
 assert.ok(calibrated.report.raw.total<base.report.raw.total);
 assert.ok(calibrated.events.some(e=>e.candidates[0].pin));
 const copy=compare(JSON.parse(JSON.stringify({...log,profile:q.profile})));
 assert.equal(copy.actual,calibrated.actual);
 assert.equal(compare(log,{profile:q.profile,options:{smart:false}}).actual,compare(log,{options:{smart:false}}).actual);
 assert.equal(compare(log,{profile:{...q.profile,source:'gpu'}}).actual,base.actual);
});
