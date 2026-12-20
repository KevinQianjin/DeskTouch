'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const K=require('../app/key-engine'),P=require('../app/precision'),A=require('../app/practice');
const R=require('./replay-v300.cjs'),B=require('./benchmark-v300.cjs'),W=require('../app/words');
test('V3 adjacent pairs combine both directions and only recommend neighbouring letters',()=>{
 const p=A.weakPairs({'m→n':2,'g→f':2,'a→k':30,'f→g':2,'j→k':1});
 assert.deepEqual(p,[{ids:['g','f'],n:4},{ids:['m','n'],n:2}]);
});
test('V3 capture coverage counts only accepted frames, not a repeated result',()=>{
 const log=B.scenario({target:'fg',audio:true,seed:8,drop:0,rate:30});
 const count=log.frames.length;log.frames.splice(20,0,log.frames[19]);
 const q=R.compare(log);
 assert.equal(q.report.tracking.frames,count);
 assert.equal(q.report.tracking.both,count);
 assert.equal(q.verification.skipped,1);assert.ok(Math.abs(q.report.tracking.fresh-30)<.3);
 assert.ok(q.report.tracking.ready<=count);
});
test('each continuous evaluation corpus is distinct from teaching lines and long enough',()=>{
  const train=new Set(A.lines('train'));
  for(const kind of ['english','pinyin','random']){
    const lines=A.lines(kind);
    assert.ok(lines.join('').length>=1000);
    assert.equal(new Set(lines).size,lines.length);
    assert.ok(lines.every(v=>!train.has(v)&&v.length<100));
  }
  assert.deepEqual(A.lines('random'),A.lines('random'));
  assert.equal(A.lines('pair',['r','f'])[0],'rfrffrfrrffr');
});
test('aligned measures keep substitutions, adjacent substitutions, missing, extra and top three separate',()=>{
  const q=A.score('gj','fjx',[{candidates:[{id:'g'},{id:'f'}]},{candidates:[]}],2000);
  assert.deepEqual([q.n,q.wrong,q.near,q.missed,q.extra,q.top3,q.ok,q.total],[3,1,1,1,0,2,1,2]);
  assert.equal(q.cpm,30);assert.equal(q.cer,2/3);assert.deepEqual(A.weakPair(q.confusions),['f','g']);
  assert.equal(A.score('zz','').cer,null);
  assert.equal(A.score('f g','fg').extra,1);
  assert.throws(()=>A.align('x'.repeat(2000),''),RangeError);
  assert.deepEqual(A.latency([-1,NaN,8,17,33,45]),{n:4,p50:17,p95:45});
});
test('backspace is explicit in raw key order and applied once to the final text',()=>{
  const events=['f','j','Backspace','g','Space'].map((id,t)=>({id,t:t*130}));
  for(const enabled of [true,false]){
    const q=W.compose(events,[],enabled);
    assert.equal(q.raw,'fj◆g ');assert.equal(q.text,'fg ');assert.equal(q.manual,1);
  }
});
test('evaluation, cancelled trials, physical events and rejected motions cannot teach a profile',()=>{
  const data=B.scenario({target:'fjgf'}),q=R.compare(data);
  assert.equal(A.proposals(q).length,0);
  q.kind='train';q.final='xxxxx';
  const proposed=A.proposals(q);assert.equal(proposed.length,4);
  assert.deepEqual(proposed.map(r=>r.key),[...'fjgf']);
  for(const key of ['active','physical','mixed','interrupted']){
    assert.equal(A.proposals({...q,[key]:true}).length,0);
  }
  const incomplete={...q,events:[],weak:q.events.map(e=>({...e,method:'weak'}))};
  assert.deepEqual(A.proposals(incomplete),[]);
  const accepted=A.apply(proposed,null,q.board,'cpu',100);
  assert.equal(accepted.learned,4);assert.equal(P.count(accepted.profile),4);
  assert.equal(accepted.profile.temporal.positive.length,4);
  assert.equal(A.apply(proposed.map(row=>({...row,checked:false})),accepted.profile,q.board,'cpu',100).learned,0);
});
test('personal data does not silently learn a substituted letter, invalid offsets or coupled-finger guesses',()=>{
  const q=R.compare(B.scenario({target:'fjgf'}));q.kind='pair';q.target='gjgf';
  const first=A.proposals(q).find(p=>p.position===0);
  assert.ok(!first||!first.checked);
  const v=P.empty(q.board);
  assert.equal(P.learn(v,K.byId.g,{index:1,point:{x:NaN,y:0}}),false);
  assert.equal(P.clean(v),null);
  const bad={rev:3,source:'cpu',strength:100,view:v.view,bins:{'0:Space':[[0,0,0,0]],'19:k':[[0,0,0,0]]},
    pos:[['hello']],temporal:{positive:[{},[]]},text:'daily typing'};
  const safe=P.clean(bad);
  assert.deepEqual(Object.keys(safe.bins),['0:Space']);assert.equal(safe.text,undefined);
  assert.equal(safe.temporal.positive.length,0);assert.equal(safe.pos.length,0);
});
function row(line=0,physical=false,session=1,errors=0,cohort='00000000',mic='on'){
  const target=A.lines('english')[line];
  const report={raw:A.score(target,target,[],7000),final:A.score(target,target,[],7000)};
  report.raw.total=report.final.total=errors;
  return A.row({session,cohort,line,kind:'english',mode:'paper',mic,source:'cpu',physical,report,
    elapsed:7000,decode:true,target:'no personal text',manual:1},session);
}
test('first paired attempt per unique phrase, stable confidence intervals and isolated cohorts',()=>{
  const records=A.lines('english').flatMap((x,i)=>[row(i,false,1+i%2),row(i,true,1+i%2)]);
  const paired=r=>A.paired(r,'english','on','cpu','word');
  assert.equal(paired(records.slice(0,1)),null);
  const a=paired(records);
  assert.equal(a.sessions,2);assert.equal(a.matched,36);assert.deepEqual(a.final95,[0,0]);
  assert.equal(a.within,true);assert.equal(a.speed,1);assert.ok(a.enough&&a.meets);
  assert.deepEqual(paired([...records,...records.map(r=>({...r,session:11,raw:30}))]),a);
  assert.equal(paired(records.map(r=>({...r,session:1}))).enough,false);
  assert.equal(paired(records.map(r=>({...r,ms:r.physical?7000:8800}))).meets,false);
  assert.equal(paired(records.map(r=>({...r,final:r.physical?0:1}))).meets,false);
  assert.equal(paired([row(),row(0,true,1,0,'11111111')]),null);
  assert.equal(A.paired(records,'english','off','cpu','word'),null);
  assert.equal(A.paired(records,'english','on','gpu','word'),null);
  assert.equal(A.paired(records,'english','on','cpu','raw'),null);
  assert.notEqual(A.cohort({camera:'one'}),A.cohort({camera:'two'}));
});
test('comparison ledger keeps counts only and rejects malformed rows',()=>{
  const valid=row(0);
  const safe=A.cleanRows([{...valid,typed:'private',coords:[1,2],camera:'private'},null,
    {...valid,line:600},{...valid,n:500},{...valid,raw:Infinity},{...valid,ms:-21},{...valid,physical:true}]);
  assert.equal(safe.length,1);assert.equal(JSON.stringify(safe).includes('private'),false);
  assert.equal(A.row({kind:'train',mode:'paper',elapsed:1000,report:{}},2),null);
  assert.equal(A.row({kind:'english',mode:'paper',mixed:true,report:{}},2),null);
});
test('timing reference uses only focused local strokes, consumes a sound once, and drops key codes',()=>{
  const clock=new A.Timing();
  const hand=y=>({active:5,span:1,visible:[true],n:0,center:{x:0,y:0},
    p:Array.from({length:21},(_,i)=>({x:0,y:i===4?y:0,z:i===4?y:0})),energy:[.5]});
  clock.feed([hand(0)],30,[30]);assert.equal(clock.knocks.length,0);
  clock.open=true;clock.since=50;
  clock.feed([hand(.03)],60,[30,90]);clock.feed([hand(.10)],98,[90]);clock.feed([hand(.10)],130,[90]);
  clock.press('KeyF',100);clock.press('KeyF',104);clock.release('KeyF',160);
  clock.press('KeyG',210);clock.release('KeyG',280);clock.blur();
  clock.feed([hand(.01)],240,[240]);const report=clock.report();
  assert.equal(report.n,2);assert.equal(report.visual.n,1);assert.equal(report.visual.p50,-2);
  assert.equal(report.hold.n,2);assert.equal(report.sound.n,1);assert.equal(report.sound.p50,-10);
  assert.equal(JSON.stringify(report).includes('KeyF'),false);
});
test('changing a target, pre-recorded output or truth must never change the detector',()=>{
  const log=B.scenario({target:'hello world 2026'}),q=R.compare(log);
  const data=structuredClone(log);data.target='not the same length';data.truth=[];data.summary={actual:'unrelated'};
  for(const f of data.frames){f.trace=[];f.output=['q'];f.old=['w'];}
  const r=R.compare(data);
  assert.equal(q.actual,r.actual);assert.equal(q.oldText,r.oldText);assert.equal(q.final,r.final);
  assert.deepEqual(q.decisions,r.decisions);assert.notEqual(q.report.raw.cer,r.report.raw.cer);
  assert.equal(r.verification.current,data.frames.length);
  assert.equal(q.actual,log.target);
});
test('replay skips duplicate sequence IDs and out of order camera timestamps',()=>{
  const log=B.scenario({target:'fjf'});
  const q=R.compare(log);const b=log.frames[19];
  log.frames.splice(20,0,{...b,t:b.t+2},{...b,seq:b.seq+1,t:b.t-3});
  const r=R.compare(log);
  assert.equal(r.verification.skipped,2);assert.equal(q.actual,r.actual);assert.deepEqual(q.decisions,r.decisions);
});
test('an oriented A4 board can be restored through both camera flips',()=>{
  const S=require('../app/paper');
  for(const flipX of [true,false])for(const flipY of [true,false]){
    const aspect=16/9,points=[[.20,.12],[.80,.15],[.83,.84],[.17,.78]].map(([x,y])=>({x:flipX?1-x:x,y:flipY?1-y:y}));
    const first=S.fit(points,aspect),next=R.restore({points:first.corners.map(c=>[c.x,c.y]),flipX,flipY},aspect);
    assert.equal(next.flipX,flipX);assert.equal(next.flipY,flipY);
    assert.ok(Math.abs(first.pitch-next.pitch)<1e-8);
    assert.ok(Math.abs(first.image(6,0).x-next.image(6,0).x)<1e-8);
  }
});
