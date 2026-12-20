'use strict';
const {test,before}=require('node:test');
const assert=require('node:assert/strict');
const {Lab}=require('./oblique-fixture.cjs');
const T=require('../app/oblique.js');
let lensStatus,activationAllowed;
before(async()=>({lensStatus,activationAllowed}=await import('./ui/tilt-state.mjs')));
function active(){
  const lens={index:1};
  return {lens,useLens:true,appliedLens:lens,live:{lensActive:true,board:{paper:true}},
    phase:'live',options:{paper:true},active:{running:true}};
}
test('the live engine has to confirm this specific profile before the active badge appears',()=>{
  const s=active();
  assert.match(lensStatus(s).caption,/左手食指 F\/G · 斜拍补偿中 · 仅本次/);
  s.lens={index:6};
  assert.doesNotMatch(lensStatus(s).caption,/补偿中/);
  s.appliedLens=s.lens;s.live.lensActive=false;
  assert.doesNotMatch(lensStatus(s).caption,/补偿中/);
  s.live.lensActive=true;
  assert.match(lensStatus(s).caption,/右手食指/);
});
test('a previous disk save, incomplete write, or failed write cannot label a new result saved',()=>{
  const s=active();s.savedLens={index:1};s.savedEnabled=true;
  assert.match(lensStatus(s).caption,/仅本次/);
  s.writing={lens:s.lens};assert.match(lensStatus(s).caption,/正在保存/);
  s.writing=null;s.writeError=true;
  assert.match(lensStatus(s).caption,/保存失败/);
  assert.doesNotMatch(lensStatus(s).caption,/已保存/);
  s.writeError=false;s.savedLens=s.lens;
  assert.match(lensStatus(s).caption,/补偿中 · 已保存/);
  s.dirty=true;assert.match(lensStatus(s).caption,/已保存/);
  s.useLens=false;assert.doesNotMatch(lensStatus(s).caption,/已保存/);
});
test('camera off, drift, unlocked paper, pause, settings and disabled states cannot report active',()=>{
  for(const [over,re] of [[{phase:'idle'},/待启动/],[{lensMismatch:true},/视角已变/],
    [{live:{}},/待定位/],[{panel:'options'},/暂停/],[{training:{}},/暂停/],
    [{paused:true},/暂停/],[{trial:{active:false}},/暂停/],[{useLens:false},/关闭/],
    [{options:{paper:false}},/空桌/]]){
    const info=lensStatus({...active(),...over});
    assert.match(info.caption,re);assert.doesNotMatch(info.caption,/补偿中/);
  }
  assert.match(lensStatus({...active(),trial:{active:true}}).caption,/补偿中/);
});
test('a suspended draft does not activate and does not erase the existing model',()=>{
  const s=active();s.savedCourse={error:'retry'};
  assert.equal(lensStatus(s).button,'继续训练');
  assert.match(lensStatus(s).caption,/补偿中.*新训练未通过/);
  s.lens=null;assert.match(lensStatus(s).caption,/未启用/);
  s.savedCourse={allow:true};assert.match(lensStatus(s).caption,/待启用/);
  assert.equal(lensStatus(s).button,'启用结果');
  s.savedCourse={};assert.match(lensStatus(s).caption,/未完成/);
  s.savedCourse=null;s.profileError=true;assert.match(lensStatus(s).caption,/读取失败/);
});
test('paper confirmation and the entire independent switch trial must precede activation',()=>{
  const lab=new Lab();lab.learn();
  const s={...active(),course:lab.q,live:{board:lab.sim.board}};
  const allow=()=>activationAllowed(s,T.matches);
  assert.equal(allow(),false);lab.verify(true);assert.equal(allow(),false);
  lab.q.redo();lab.verify();assert.equal(allow(),true);
  for(const change of [{paused:true},{options:{paper:false}},{saving:false,writing:{}},
    {panel:'options'},{active:null},{live:{}},{live:{board:{...lab.sim.board,flipX:!lab.sim.board.flipX}}}])
    assert.equal(activationAllowed({...s,...change},T.matches),false);
});
test('untrained and failed training have distinct captions and no false activation',()=>{
  const s=active();s.lens=null;assert.match(lensStatus(s).caption,/未启用/);
  s.course={error:'retry'};assert.match(lensStatus(s).caption,/未通过/);
  s.course={allow:true};assert.match(lensStatus(s).caption,/验证通过/);
  assert.doesNotMatch(lensStatus(s).caption,/已保存|补偿中/);
});
