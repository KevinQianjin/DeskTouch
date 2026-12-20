'use strict';
// Post-freeze companion experiment. No tuning on these test sequences.
// Use the same posture-specific practice profile on all perturbations, and
// the same camera frames and noise stream within each scenario comparison.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const B=require('./benchmark-v300.cjs'),{compare}=require('./replay-v300.cjs');
const P=require('../app/precision');
const names=['v210','v400','defaultPractice'];
const groups=['fg','hj','jk','mn','rfv'];
const variants=['usual','offsetPlus','offsetMinus','briefLoss','heldFrames','fast'];
const angles=[{cx:-4,cy:-14,cz:20,rate:30},{cx:10,cy:-12,cz:16,rate:24},{cx:4,cy:-10,cz:17,rate:19}];
function sequence(letters,i) {
  // 36 keys. Include reaches, returns and consecutive identical keys.
  const pattern=letters.length===2?'001011101001110010110001011000111010':'010122202100112102210102002211120120';
  return [...pattern].map((n,j)=>letters[(+n+i)%letters.length]).join('');
}
// Replay identical vision/timestamps with a separate deterministic audio
// stream. Miss one strike in six, vary lag and add uncorrelated sounds.
function addSound(log,seed,mode){
  if(mode==='off')return;
  let x=(seed^0x518bc24)>>>0;
  const rnd=()=>{x=(Math.imul(1664525,x)+1013904223)>>>0;return x/4294967296;};
  const sounds=[];
  for(const hit of log.truth){
    const chance=rnd(),t=hit.t-14+(rnd()+rnd()-1)*28;
    if(chance>1/6&&mode==='timed')sounds.push(t);
  }
  for(let t=460;t<log.frames.at(-1).t;t+=570+rnd()*650)sounds.push(t);
  sounds.sort((a,b)=>a-b);
  log.mic='on';
  let i=0;
  for(const f of log.frames)while(i<sounds.length&&sounds[i]<=f.t)f.knocks.push(sounds[i++]);
}
function evaluate(sound='off'){
  assert.ok(['off','noise','timed'].includes(sound));
  const details=[];
  for(const [i,camera] of angles.entries()){
    const regular={...camera,audio:false,bias:.31};
    const profile=B.practice(regular,5);
    assert.ok(P.count(profile)>0);
    for (const [k,group] of groups.entries()) {
      const target=sequence(group,i);
      for(const variant of variants){
        const seed=1588307+i*8111+k*1009;
        const bias=variant==='offsetPlus'?.51:variant==='offsetMinus'?.11:.31;
        const log=B.scenario({...regular,seed,bias,fast:variant==='fast',target});
        log.lesson='random';log.decode=false;addSound(log,seed,sound);
        let altered=0,last=null;
        if(variant==='briefLoss'||variant==='heldFrames'){
          for(const f of log.frames){
            // Same interruptions in both lanes: a 90 ms window every 1.55 s.
            if((f.t+218)%1550<90&&last){
              f.hands=variant==='briefLoss'?[]:last;
              altered++;
            }else last=f.hands;
          }
          assert.ok(altered);
        }
        const base=compare(log),trained=compare(log,{profile});
        assert.ok(P.matches(profile,trained.board,'cpu',100));
        const rows=[base.report.old,base.report.raw,trained.report.raw].map(B.summarise);
        const timing=[base.oldEvents,base.events,trained.events].map(v=>B.timeScore(v,log.truth).sums);
        assert.ok(rows.every(row=>row.n===target.length));
        details.push({angle:i,group,target,variant,bias,seed,frames:log.frames.length,altered,samples:P.count(profile),rows,timing});
      }
    }
  }
  function summary(list){
    return names.map((_,i)=>{
      const total=B.counts(),timed={};
      for(const d of list){
        B.add(total,d.rows[i]);
        for(const [k,v] of Object.entries(d.timing[i]))timed[k]=(timed[k]||0)+v;
      }
      assert.equal(timed.n,total.n);
      assert.equal(timed.matched+timed.missed,total.n);
      return {...B.summarise(total),timed};
    });
  }
  const overall=variants.map(variant=>{
    const members=details.filter(row=>row.variant===variant);
    return {variant,rows:summary(members),groups:Object.fromEntries(groups.map(g=>[g,summary(members.filter(m=>m.group===g))]))};
  });
  return {synthetic:true,observation:'xyz',audio:sound!=='off',sound,decoder:false,practiceBias:.31,names,angles,overall,details};
}
if(require.main===module){
  const args=process.argv.slice(2),sound=args.includes('--sound')?args[args.indexOf('--sound')+1]:'off';
  const result=evaluate(sound);
  if(args.includes('--report'))fs.writeFileSync(args[args.indexOf('--report')+1],JSON.stringify(result,null,2),{flag:'wx'});
  if(args.includes('--verify')){
    const expected=JSON.parse(fs.readFileSync(path.join(__dirname,'../validation/neighbours-'+sound+'.json'),'utf8'));
    assert.deepEqual(result,expected);
    console.log('Reproduced 90 simulated neighbour sequences.');
  }
  for(const r of result.overall){
    console.log(r.variant,r.rows[0].n,r.rows.map(v=>[v.wrong,v.near,v.missed,v.extra,v.cer,v.timed.right].join('/')).join('   '));
  }
}
module.exports={evaluate,addSound};
