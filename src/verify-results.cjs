'use strict';
/* Offline verification of the frozen procedural run. Never reads real trial
 * logs or device configurations and never rewrites the reference reports. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const digest=name=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,name))).digest('hex');
const checks=read('validation/engine.sha256').trim().split(/\r?\n/);
for(const line of checks){
 const m=/^(\w{64})  ((?:app|src|src\/ui)\/[\w.-]+)$/.exec(line);
 assert.ok(m,line);assert.equal(digest(m[2]),m[1],'Frozen component changed: '+m[2]);
}
console.log('Frozen components checked',checks.length);
const B=require('./benchmark-v300.cjs'),C=require('./benchmark-corpus.cjs'),A=require('../app/practice');
function verify(rows,detail){
 assert.ok(detail.length);
 for(const [i,r] of rows.entries()){
  const total=B.counts();
  for(const v of detail){
    const s=v.rows[i];
    assert.ok(s.near<=s.wrong&&s.missed<=s.n);
    assert.equal(s.cer,B.summarise(s).cer);
    B.add(total,s);
  }
  const actual=B.summarise(total);
  if(r.top3===null)actual.top3=null;
  assert.deepEqual(actual,r);
 }
}
const rerun=process.argv.includes('--reproduce');
for(const xy of [false,true]){
 const suffix=xy?'xy':'xyz';
 const held=JSON.parse(read('validation/holdout-'+suffix+'.json'));
 const corpus=JSON.parse(read('validation/corpus-'+suffix+'.json'));
 assert.ok(held.holdout&&held.synthetic&&held.observation===suffix);
 assert.ok(corpus.synthetic&&corpus.pairedMicrophone&&corpus.simulatedLandmarks===suffix);
 assert.equal(held.detail.length,32); assert.equal(held.still.length,32);
 assert.equal(new Set(held.detail.map(v=>v.seed)).size,held.detail.length);
 assert.equal(held.still.reduce((sum,v)=>sum+v.seconds,0),720);
 assert.equal(held.overall[0].n,2156);
 verify(held.overall,held.detail);
 for(const [key,idx] of Object.entries({v210:0,v400:1,defaultPractice:4,confirmed:2})){
   const t=held.timing[key],r=held.overall[idx];
   assert.equal(t.n,r.n);assert.equal(t.matched+t.missed,t.n);
   assert.equal(t.matched,t.right+t.substitutions);assert.equal(t.matched,t.sameFinger+t.otherFinger);
   assert.equal(t.matched+t.extra,r.n-r.missed+r.extra);
 }
 for(const group of corpus.overall){
   const subset=corpus.detail.filter(g=>g.kind===group.kind&&g.audio===group.audio);
   const texts=A.lines(group.kind);
   assert.equal(subset.length,texts.length);
   assert.equal(group.rows[0].n,texts.join('').length);
   assert.equal(new Set(subset.map(v=>v.line)).size,subset.length);
   verify(group.rows,subset);
   for(const shot of subset){
     const twin=corpus.detail.find(k=>k.kind===shot.kind&&k.line===shot.line&&k.audio!==shot.audio);
     assert.equal(twin.seed,shot.seed);assert.equal(twin.camera,shot.camera);
     if(group.kind!=='english')assert.equal(shot.rows[2].cer,shot.rows[3].cer);
   }
 }
 console.log('Validated',suffix,held.detail.length,'stress trials,',corpus.detail.length,'text trials');
 if(rerun){
   const r=B.run(true,xy);if(!xy)r.geometryRegression=B.clean();
   assert.deepEqual(JSON.parse(JSON.stringify(r)),held);
   assert.deepEqual(JSON.parse(JSON.stringify(C.evaluate(xy))),corpus);
   console.log('Reproduced',suffix,'all four stress conditions and text corpora');
 }
}
const outline=JSON.parse(read('validation/outline.json'));
assert.ok(outline.synthetic&&outline.accepted+outline.abstain===outline.cases);
if(rerun)assert.deepEqual(require('./benchmark-outline.cjs').trial(),outline);
for(const sound of ['off','noise','timed']){
 const ref=JSON.parse(read('validation/neighbours-'+sound+'.json'));
 assert.ok(ref.synthetic&&ref.sound===sound&&ref.details.length===90);
 assert.ok(ref.overall.length===6&&ref.overall.every(v=>v.rows.length===3&&v.rows.every(r=>r.n===540)));
 if(rerun)assert.deepEqual(require('./benchmark-neighbours.cjs').evaluate(sound),ref);
}
const pins=JSON.parse(read('validation/pins.json'));
assert.ok(pins.synthetic&&pins.trials.length===72&&pins.overall.length===3);
assert.equal(pins.applied,pins.trials.filter(v=>v.accepted>0).length);
assert.equal(pins.previous,pins.trials.filter(v=>v.previous).length);
for(const [i,group] of pins.overall.entries()){
 assert.ok(group.rows.every(r=>r.n===1728));
 verify(group.rows,pins.trials.map(v=>v.runs[i]));
}
for(const t of pins.trials){
 const changed=t.runs.find(r=>r.lane==='changed');
 assert.deepEqual(changed.rows[0],changed.rows[2]);
}
if(rerun)assert.deepEqual(require('./benchmark-pins.cjs').evaluate(),pins);
console.log('Valid geometry metrics, 270 neighbour runs, 72 calibration drills with 216 tests and silhouette controls.');
const pixels=JSON.parse(read('validation/interframe.json'));
assert.ok(pixels.synthetic&&pixels.positive.length===2&&pixels.negative.length===12);
for(const v of pixels.positive)assert.ok(v.trials===32&&v.without===0&&v.right===v.trials&&v.events===v.right);
for(const v of pixels.negative)assert.ok(v.trials===32&&v.events===0&&v.without===0);
if(rerun)assert.deepEqual(require('./benchmark-v400.cjs').run(),pixels);
console.log('Verified optical lane, 64 isolated pixel dips, 384 controls.');
const shared=JSON.parse(read('validation/world-motion.json'));
assert.ok(shared.synthetic&&shared.approximateWorldJoints&&shared.rows.length===9);
for(const {rate,group,results} of shared.rows){
  assert.ok([10,20,30].includes(rate)&&['ordinary','fast','hover'].includes(group));
  assert.deepEqual(results.map(q=>q.contactGuard),[false,true]);
  for(const q of results){
    assert.equal(q.n,group==='hover'?0:240);
    assert.equal(q.n,q.ok+q.missed+q.wrong);
    assert.equal(q.events,q.ok+q.wrong+q.extra);
    assert.ok(q.timedRight<=q.matched&&q.matched<=q.n&&q.near<=q.wrong);
  }
}
if(rerun)assert.deepEqual(require('./benchmark-v410.cjs').run(),shared);
console.log('Checked 9 paired joint-motion controls, 10/20/30 fps.');
const clock=JSON.parse(read('validation/contact-500.json'));
assert.equal(clock.rows.length,12);
assert.equal(clock.edges.length,2);
for(const r of clock.edges){
 assert.equal(r.n,512);assert.equal(r.correct+r.wrong+r.abstain,r.n);assert.ok(r.near<=r.wrong);
}
for(const {tracks} of clock.rows){
 assert.deepEqual(tracks.map(t=>t.contactClock),[false,true]);
 for(const {raw,time} of tracks){
   assert.equal(time.matched+time.missed,raw.n);
   assert.equal(time.matched+time.extra,raw.n-raw.missed+raw.extra);
   assert.equal(time.right+time.substitutions,time.matched);
   assert.equal(raw.n,raw.ok+raw.wrong+raw.missed);
 }
}
if(rerun)assert.deepEqual(require('./benchmark-v500.cjs').run(),clock);
console.log('Checked 12 V5 time-matched controls.');
console.log('PASS. Synthetic data only, no evidence of hardware parity.');
