'use strict';
// Exercise the real UI controllers with inert DOM, clock, audio and native
// message sinks. No hardware, OS key injection, API keys or network access.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const K=require('../app/key-engine'),A=require('../app/practice'),P=require('../app/precision'),W=require('../app/words');
const {SheetRig}=require('./adjacent-fixture.cjs');
const window={DeskPressure:require('../app/pressure'),DeskSpot:require('../app/spot'),DeskKeys:K,DeskKeys210:require('../app/key-engine-v210'),DeskTemporal:require('../app/temporal'),
  DeskPractice:A,DeskPrecision:P,DeskWords:W,DeskPads:require('../app/pads'),DeskPaper:require('../app/paper'),
  DeskTilt:require('../app/oblique')};
W.load(fs.readFileSync(require.resolve('../app/words-en.txt'),'utf8'));
const clock={t:2200,now(){return this.t;}};
const document={activeElement:null,hasFocus(){return true;},getElementById(){return null;}};
function load(file,exported,imports={}){
 const js=fs.readFileSync(path.join(__dirname,'ui',file),'utf8')
   .replace(/^import [^\n]+$/gm,'').replace('export class','class');
 const vars={window,document,performance:clock,requestAnimationFrame:fn=>fn(),
   setTimeout:()=>0,clearTimeout:()=>{},microphone:()=>({clear(){},stop(){}}),...imports};
 return new Function(...Object.keys(vars),js+'\nreturn '+exported+';')(...Object.values(vars));
}
const Assessment=load('assessment.js','Assessment');
const Services=load('services.js','Services',{Assessment});
const FrameSync=load('frame-sync.mjs','FrameSync');
const Studio=load('camera.js','Studio',{Services,FrameSync});
function setup(){
 const s=new Studio();
 s.options.smart=true;s.options.decoder=true;
 s.devices=[{label:'Test Camera',deviceId:'a'}];s.active={id:'a',running:true};
 s.phase='live';s.live={board:new SheetRig(K,false).board};
 s.box={value:'',selectionStart:0,selectionEnd:0,setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b;}};
 s.paint=()=>{};s.messages=[];s.files={postMessage:m=>s.messages.push(m)};
 document.activeElement=null;clock.t=2200;return s;
}
function hit(s,id,t=clock.t){
 return {id,t,index:1,signalTime:t,anchor:s.live.board,point:{x:K.byId[id].x,y:K.byId[id].y},
   candidates:[{id,prob:.96}],strength:.48};
}
function type(s,value){
 s.testTime??=0;
 for(const c of value){const id=c===' '?'Space':c;s.press(id,hit(s,id,s.testTime+=130));}
}
test('V3 editor requires a supported letter, a real space and one action to undo',()=>{
 const s=setup();
 s.weakTaps=[{t:455,candidates:[{id:'l'}]}];type(s,'helo');
 assert.equal(s.ed.text,'helo');type(s,' ');
 assert.equal(s.ed.text,'hello ');assert.ok(s.wordSuggestions.includes('helo'));
 s.chooseWord('helo');assert.equal(s.ed.text,'helo ');
 assert.equal(s.people.length,0);assert.deepEqual(s.messages,[]);
});
test('V3 literal and pinyin settings disable language changes and remote ranking',()=>{
 for (const mode of ['pinyin','literal']){
  const s=setup();s.inputMode=mode;s.weakTaps=[{t:455,candidates:[{id:'l'}]}];
  type(s,'helo ');
  assert.equal(s.ed.text,'helo ');assert.equal(s.remoteList,null);s.previewCloud();assert.deepEqual(s.messages,[]);
 }
});

test('Session key entry stays native, sends no review and has no route to the saved settings',()=>{
 const s=setup();s.sessionKey();assert.deepEqual(s.messages,[]);
 s.open('options');assert.deepEqual(s.messages,[]);s.sessionKey();
 assert.deepEqual(s.messages,['cloud:key']);
 s.serviceNotice('cloud:session');
 assert.equal(s.cloudReady,true);assert.equal(s.cloudSession,true);
 const data={};s.writeV3(data);
 assert.ok(!Object.keys(data).some(v=>/cloud|secret|token|sessionKey/i.test(v)));
 s.sessionKey(true);assert.equal(s.messages.at(-1),'cloud:clear');
 s.serviceNotice('cloud:available');
 assert.equal(s.cloudSession,false);assert.equal(s.cloudReady,true);
 s.serviceNotice('cloud:missing');assert.equal(s.cloudReady,false);
 s.outState='bound';s.sessionKey();assert.equal(s.messages.length,2);
});

test('A full paper trial scores its unadjusted lane on identical motion and replays both lanes',()=>{
 const s=setup(),board=s.live.board;
 const profile=P.empty(board,'cpu',100);
 for(const id of ['f','g'])for(const x of [-.12,-.04,.04,.12,-.15,.15]){
   const e=hit(s,id);e.point.x+=.82*x;e.outline={x:-x,y:0,quality:.87};
   P.learn(profile,K.byId[id],e);
 }
 s.rememberModel(null,P.clean(profile),board);
 s.paperLock.board=board;s.paperLock.tick=()=>board;
 s.video={videoWidth:1280,videoHeight:720};
 s.audio.read=()=>({knocks:[]});
 s.startLine('quick');const q=s.trial;
 assert.equal(q.variant,'plain');
 q.recording=true;s.recordTrial=true;
 const rig=new SheetRig(K,false);
 rig.engine.update=(raw,t)=>{
   raw[0].outline=[null,[.16*board.pitch,0,.92]];
   clock.t=t+2000;s.currentSequence++;
   s.accept(raw,clock.t,null);
   return s.live;
 };
 rig.rest(16);
 const x=.63;
 rig.stroke({1:{x,y:-.55,z:-.32}},{1:{x,y:-.31,z:.03,energy:.74}},{1:{x,y:-.31}});
 const saved=[];s.saveTrialLog=log=>saved.push(log);
 s.testEnd(true);
 assert.equal(q.actual,'g');assert.equal(q.shadowText,'');
 assert.equal(q.report.outline.used,1);assert.equal(q.report.outline.found,1);
 assert.equal(q.events.length,1);assert.equal(s.ed.text,'');
 assert.equal(saved.length,1);
 const replayed=require('./replay-v300.cjs').compare(JSON.parse(JSON.stringify(saved[0])));
 assert.equal(replayed.actual,q.actual);assert.equal(replayed.verification.variant,0);
 assert.equal(replayed.verification.current,0);assert.equal(replayed.experimental.plain.missed,q.target.length);
});

test('A manual correction to the third visible alternative also teaches the current paper view',()=>{
 const s=setup(),e=hit(s,'f');
 e.candidates=['f','v','c','g'].map(id=>({id}));e.point={x:5.439,y:.323};
 s.press('f',e);s.correct('g');
 assert.equal(s.ed.text,'g');
 const personal=s.personal(s.live.board);
 assert.equal(P.count(personal),1);assert.ok(personal.bins['1:g']);
 const r=s.tagStroke({...e,point:{x:4.86,y:.5}});
 assert.equal(s.teachChoice(r,'g'),false);
 assert.equal(P.count(s.personal(s.live.board)),1);
});
function spotStroke(s,pending=true){
  const e=hit(s,'f');
  e.point.x+=.49;e.direction=[.21,-.16];
  e.candidates=[{id:'f',prob:.53},{id:'g',prob:.42},{id:'p',prob:.05}];
  if(pending)s.edge={choices:['f','g'],record:e};
  else s.press('f',e);
  return e;
}
test('Landing preview has no side effects, requires a click and sends only the agreed fields',()=>{
  const s=setup();spotStroke(s);
  assert.equal(s.spotPictures,false);s.previewSpot();s.askSpot();
  assert.deepEqual(s.messages,['cloud:check']);
  assert.equal(s.spotValid,true);
  s.serviceNotice('cloud:available');s.askSpot();s.askSpot();
  assert.equal(s.messages.length,2);
  const body=JSON.parse(s.messages[1].slice('cloud:spot:1:'.length));
  assert.deepEqual(body,{keys:[{key:'f',dx:49,dy:0,score:53},{key:'g',dx:-51,dy:0,score:42}],
     direction:[21,-16],finger:1,prefix:'',jpeg:''});
  s.serviceNotice('cloud:spot-result:1:1');
  assert.equal(s.ed.text,'');assert.equal(s.spot.choice,'g');s.useSpot();
  assert.equal(s.ed.text,'g');s.useSpot();assert.equal(s.ed.text,'g');
  assert.equal(s.people.length,0);assert.equal(s.panel,'');
});
test('Landing correction stays local and undoable, does not write a teaching label',()=>{
  const s=setup();type(s,'we ');type(s,'jo');spotStroke(s,false);
  const original=s.ed.text;
  s.setPictures(true);
  const image='data:image/jpeg;base64,example';
  s.crops.preview=()=>image;
  s.previewSpot();s.serviceNotice('cloud:available');
  assert.equal(s.spot.includeImage,false);assert.equal(s.spot.includeText,false);
  s.spot.includeImage=true;s.spot.includeText=true;s.askSpot();
  const body=JSON.parse(s.messages.at(-1).slice('cloud:spot:1:'.length));
  assert.equal(body.jpeg,image);assert.equal(body.prefix,'we jo');
  s.serviceNotice('cloud:result:1:0');assert.ok(s.remote);
  s.serviceNotice('cloud:spot-result:1:1');
  assert.equal(s.ed.text,original);s.useSpot();assert.equal(s.ed.text,'we jog');
  s.press('Undo');assert.equal(s.ed.text,original);assert.equal(s.people.length,0);
});
test('Landing review declines late, invalid, uncertain and cancelled decisions',()=>{
  for(const result of ['-1','2','12','0.1','Enter','',null,'stale','cursor','source']){
    const s=setup();spotStroke(s);s.previewSpot();s.serviceNotice('cloud:available');s.askSpot();
    if(result===null){s.open('');assert.ok(s.edge);assert.equal(s.messages.at(-1),'cloud:cancel')}
    if(result==='stale')s.ed.text='moved';
    if(result==='source')s.epoch++;
    if(result==='cursor')s.ed.start=1;
    s.serviceNotice('cloud:spot-result:1:'+(result===null||['stale','cursor','source'].includes(result)?1:result));
    s.useSpot();assert.equal(s.ed.text,result==='stale'?'moved':'');
    assert.ok(!s.spot?.choice);assert.equal(s.people.length,0);
  }
});
test('No review in literal, command, trial, unverified or external output contexts',()=>{
  for(const state of [{inputMode:'literal'},{trial:{active:true}},{training:{}},{course:{}},{outState:'arming'},
     {outState:'bound'},{composing:true},{active:null},{paused:true}]){
    const s=setup();spotStroke(s);Object.assign(s,state);s.previewSpot();assert.deepEqual(s.messages,[]);
  }
  for(const text of ['name@','http://test.co/','id123']){
    const s=setup();s.ed.external(text,text.length,text.length);s.sync();spotStroke(s);s.previewSpot();assert.deepEqual(s.messages,[]);
  }
  const s=setup();const e=spotStroke(s);e.candidates[1].id='Enter';
  s.previewSpot();assert.deepEqual(s.messages,[]);
});
test('Landing crop uses physical paper orientation and exact event time only',()=>{
  const p=window.DeskSpot, cache=new p.Frames();
  const b={paper:true,flipX:true,flipY:true,aspect:1.6,image:(x,y)=>({x:.15+.04*x,y:.3+.042*y})};
  assert.ok(p.safeArea(b));assert.equal(p.geometry(b,5,0).x,.65);
  assert.equal(p.geometry(b,5,0).y,.52);
  const e=spotStroke(setup());
  const src='data:image/jpeg;base64,'+btoa('\xff\xd8\xff\xda\x00\x02\x00\xff\xd9');
  const meta='data:image/jpeg;base64,'+btoa('\xff\xd8\xff\xe2\x00\x05icc\xff\xda\x00\x02\x00\xff\xd9');
  assert.equal(p.minimalJpeg(meta),src);assert.equal(p.minimalJpeg('file:///data'),'');
  cache.last={stroke:e,epoch:1,canvas:{toDataURL:()=>src}};
  assert.equal(cache.preview(e,1),src);assert.equal(cache.preview({...e},1),'');
  assert.equal(cache.preview(e,2),'');
  cache.clear();assert.equal(cache.preview(e,1),'');
  assert.equal(p.safeArea({...b,image:(x,y)=>({x:2*x,y})}),null);
});
test('V3 remote ranking requires an explicit preview and a new matching request ID',()=>{
 const s=setup();type(s,'we say helo ');
 assert.equal(s.remoteList.prefix,'we say');s.requestRemote();assert.equal(s.messages.length,0);
 s.previewCloud();assert.deepEqual(s.messages,['cloud:check']);s.requestRemote();assert.equal(s.messages.length,1);
 s.serviceNotice('cloud:available');s.requestRemote();s.requestRemote();
 assert.equal(s.messages.length,2);assert.match(s.messages[1],/^cloud:rank:1:we say:helo,[a-z,]+$/);
 s.serviceNotice('cloud:result:23:1');assert.ok(s.remote);
 s.serviceNotice('cloud:result:1:');assert.equal(s.remote,null);
 assert.ok(s.cloudNotice.includes('保留'));s.requestRemote();s.ed.select(1);s.serviceNotice('cloud:result:2:1');
 assert.ok(s.cloudNotice.includes('保留'));assert.equal(s.ed.text,'we say helo ');
 assert.equal(s.people.length,0);
});
test('V3 stale cloud content, cursor changes, closing the preview and trials cancel suggestions',()=>{
 const s=setup();type(s,'helo ');s.previewCloud();s.serviceNotice('cloud:available');s.requestRemote();
 s.open('');assert.equal(s.messages.at(-1),'cloud:cancel');
 s.serviceNotice('cloud:result:1:1');assert.equal(s.ed.text,'helo ');
 s.ed.text='test ';assert.equal(s.remoteList,null);
 s.ed.text='helo ';s.trial={active:true};assert.equal(s.remoteList,null);
});
test('V3 manual F/G correction teaches exactly one current profile and survives settings reload',()=>{
 const s=setup(),b=s.live.board;
 const r=hit(s,'g');r.point.x-=.45;r.candidates.push({id:'f',prob:.35});
 s.press('g',r);s.correct('f');assert.equal(s.ed.text,'f');assert.equal(P.count(s.personal(b)),1);
 assert.deepEqual(s.offsets,{});
 const data={};s.writeV3(data);const t=setup();t.readV3(JSON.parse(JSON.stringify(data)));
 assert.equal(P.count(t.personal(t.live.board)),1);
 t.inputSource='gpu';assert.equal(t.personal(t.live.board),null);
 t.inputSource='cpu';t.devices[0].label='Different';assert.equal(t.personal(t.live.board),null);
 t.devices[0].label='Test Camera';t.options.padStrength++;assert.equal(t.personal(t.live.board),null);
 t.options.padStrength--;t.options.pads=false;assert.equal(t.personal(t.live.board),null);
 t.options.pads=true;t.padModel={view:P.view(t.live.board),rev:1,entries:Array(10).fill({trim:[0,.01],ref:[0,.26],n:2})};
 assert.equal(t.personal(t.live.board),null);
 t.padModel=null;t.removePersonal();assert.equal(t.people.length,0);
});
test('V3 ambiguous choice may teach a valid event but never one from a different configuration',()=>{
 const s=setup(),event=s.tagStroke(hit(s,'g'));
 event.candidates.push({id:'f',prob:.35});event.point.x-=.42;
 s.edge={choices:['f','g'],record:event};s.chooseEdge('q');assert.equal(s.ed.text,'');
 s.chooseEdge('f');assert.equal(s.ed.text,'f');assert.equal(P.count(s.personal(s.live.board)),1);
 s.inputSource='gpu';assert.equal(s.teachChoice(event,'f'),false);s.inputSource='cpu';
 s.options.smart=false;assert.equal(s.teachChoice(event,'f'),false);s.options.smart=true;
 assert.equal(s.teachChoice({...event,method:'compensated'},'f'),false);
 assert.equal(s.teachChoice(event,'x'),false);assert.equal(P.count(s.personal(s.live.board)),1);
});
test('V3 trial capture is opt-in per camera trial and never follows onto the physical pad',()=>{
 const s=setup();s.startLine('quick');assert.equal(s.trial.recording,false);
 s.setRecordTrial(true);assert.equal(s.trial.recording,true);
 s.startLine('quick',0,true);s.setRecordTrial(true);assert.equal(s.trial.recording,false);
 s.testEnd(false);assert.equal(s.lastTrialLog,null);assert.equal(s.trial,null);
 s.startLine('quick');assert.equal(s.trial.recording,false);s.measure(hit(s,'f'));
 s.setRecordTrial(true);assert.equal(s.trial.recording,false);assert.deepEqual(s.messages,[]);
});
test('V3 physical test ignores off-focus, modifiers, IME composition and held keys',()=>{
 const s=setup();s.startLine('english',0,true);const pad={};
 const key={key:'f',code:'KeyF',currentTarget:pad,preventDefault(){},timeStamp:2200};
 s.physicalEvent(key,true);assert.equal(s.trial.actual,'');
 document.activeElement=pad;
 for (const x of ['ctrlKey','metaKey','altKey','isComposing','repeat'])s.physicalEvent({...key,[x]:true},true);
 assert.equal(s.trial.actual,'');
 s.physicalEvent(key,true);s.physicalEvent(key,true);assert.equal(s.trial.actual,'f');
 s.physicalEvent(key,false);s.physicalEvent(key,true);
 assert.equal(s.trial.actual,'ff');s.resetPhysical();assert.equal(s.physKeys.size,0);
 s.physicalEvent({...key,key:'Backspace',code:'Backspace'},true);
 assert.equal(s.trial.final,'f');assert.equal(s.trial.manual,1);
 clock.t+=1000;s.testEnd(true);
 assert.equal(s.ledger.length,1);
 assert.deepEqual(Object.keys(s.ledger[0]).sort(),['cohort','final','kind','line','manual','mic','mode','ms','n','ok','physical','raw','session','source']);assert.deepEqual(s.messages,[]);
});
test('V3 system output is default-off, requires binding and excludes stale keys and commands',()=>{
 const s=setup();s.sendKey('f',hit(s,'f'));s.arm('raw');assert.deepEqual(s.messages,[]);
 s.open('output');s.arm('raw');assert.deepEqual(s.messages,['output:arm:raw']);
 s.sendKey('f',hit(s,'f'));assert.equal(s.messages.length,1);
 s.serviceNotice('output:bound:raw');clock.t+=505;
 for(const cmd of ['Tab','Esc','Backspace','Undo','Delete','Enter','Left'])s.sendKey(cmd,hit(s,cmd));
 s.sendKey('g',hit(s,'g',2300));s.sendKey('g',hit(s,'g',clock.t+25));s.sendKey('g');
 assert.equal(s.messages.length,1);
 s.sendKey('f',hit(s,'f'));s.sendKey('j',hit(s,'j'));
 assert.deepEqual(s.messages.slice(1),['output:key:102:300','output:key:106:300']);
 assert.equal(s.ed.text,'');assert.equal(s.log.length,0);assert.equal(s.people.length,0);
 s.serviceNotice('output:lost');s.sendKey('f',hit(s,'f'));assert.equal(s.messages.length,3);
});
test('V3 IME permits only lowercase, digits and space, independent of local caps and shift',()=>{
 const s=setup();s.ed.shift=s.ed.caps=true;s.open('output');s.arm('ime');s.serviceNotice('output:bound:ime');
 for(const c of ['Shift','Caps','f','1','Space',';'])s.sendKey(c,hit(s,c));
 assert.deepEqual(s.messages.slice(1),['output:key:102:300','output:key:49:300','output:key:32:300']);
 assert.equal(s.ed.caps,true);assert.equal(s.ed.shift,true);
 s.open('options');assert.equal(s.messages.at(-1),'output:stop');assert.equal(s.outState,'off');
});
test('V3 the Chinese trial opens only on explicit request and never arms Windows output',()=>{
 const s=setup();s.openHanzi();assert.deepEqual(s.messages,[]);
 s.open('output');s.openHanzi();assert.deepEqual(s.messages,['ime:open']);
 assert.equal(s.outState,'off');s.paused=true;s.openHanzi();assert.equal(s.messages.length,1);
});
test('V3 stale output grants and mismatched mode are refused',()=>{
 for (const changed of [s=>s.live=null,s=>s.paused=true,s=>s.trial={},s=>s.stopOutput(),s=>s.outChoice='ime']){
  const s=setup();s.open('output');s.arm('raw');changed(s);
  s.serviceNotice('output:bound:raw');assert.equal(s.outState,'off');assert.equal(s.messages.at(-1),'output:stop');
 }
});
for(const pending of [true,false])test('V5 explicit local pad label before sending, pending '+pending,()=>{
 const s=setup(),e=spotStroke(s,pending);
 if(pending)s.edge.record=s.tagStroke(e);
 s.previewSpot();s.confirmLocal('p');
 assert.ok(s.spotValid);assert.equal(s.people.length,0);
 s.confirmLocal('g');s.confirmLocal('g');
 assert.equal(s.ed.text,'g');assert.equal(P.count(s.personal(s.live.board)),1);
 assert.deepEqual(s.messages,['cloud:check']);
});
test('V5 a remote response or a stale draft cannot become a local label',()=>{
 for(const stale of [true,false]){
   const s=setup();spotStroke(s,false);s.previewSpot();
   if(stale)s.epoch++;
   else{s.serviceNotice('cloud:available');s.askSpot();s.serviceNotice('cloud:spot-result:1:1');}
   s.confirmLocal('g');
   assert.equal(s.people.length,0);assert.equal(s.ed.text,'f');
 }
});
