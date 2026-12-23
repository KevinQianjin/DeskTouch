'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const P=require('../app/precision'),K=require('../app/key-engine'),A=require('../app/practice');
const {SheetRig}=require('./adjacent-fixture.cjs');
const src=fs.readFileSync(require.resolve('../app/tracker.worker.js'),'utf8');
async function device(failure=''){
 const status=[],models=[];
 const ctx=vm.createContext({URL,
   importScripts(){},DeskInk:require('../app/ink'),DeskPressure:require('../app/pressure'),postMessage:v=>status.push(v),
   self:{location:{href:'https://desktouch.example/tracker.worker.js'}},
   OffscreenCanvas:class{getContext(){return failure==='probe'?null:{getExtension(){return null}}}},
   Vision:{FilesetResolver:{forVisionTasks:async()=>({})}, HandLandmarker:{
     createFromOptions:async (_,o)=>{
        const delegate=o.baseOptions.delegate;
        models.push(delegate);
        if(failure==='load'&&delegate==='GPU')throw Error('unavailable');
        return {delegate,detectForVideo(){throw Error('lost context')},close(){}};
     }
   }}});
 vm.runInContext(src,ctx);
 await new Promise(r=>setImmediate(r));
 assert.equal(status[0].type,'ready');
 return {ctx,status,models,activate:async flag=>{
   await vm.runInContext('useGraphics('+flag+')',ctx);
   return vm.runInContext('model.delegate',ctx);
 }};
}
test('Normal mode switches keep a single model per delegate and always start with a CPU fallback',async()=>{
 const {activate,models}=await device();
 assert.equal(await activate(true),'GPU');
 assert.equal(await activate(false),'CPU');
 assert.equal(await activate(true),'GPU');
 assert.deepEqual(models,['CPU','GPU']);
});
test('Unavailable graphics and a failed model load fall back without reloading every frame',async()=>{
 for(const why of ['load','probe']){
   const {activate,models}=await device(why);
   assert.equal(await activate(true),'CPU');assert.equal(await activate(true),'CPU');
   assert.equal(models.length,why==='load'?2:1);
 }
});
test('A lost graphics context does not emit an empty hand frame as a fresh keystroke',async()=>{
 const {ctx,status,activate}=await device();
 let closed=0;
 await ctx.self.onmessage({data:{t:341,seq:13,epoch:2,webgl:true,bitmap:{width:640,height:360,close(){closed++}}}});
 assert.equal(status.at(-1).type,'gl-failed');assert.equal(closed,1);assert.equal(await activate(true),'CPU');
});
test('3-D CPU and browser GPU profiles, including contour evidence, remain isolated',()=>{
 const board=new SheetRig(K).board;
 const p=P.empty(board,'webgl',100);
 P.learn(p,K.byId.f,{index:1,point:{x:5.2,y:.03},outline:{x:.05,y:.01,quality:.83}});
 const saved=P.clean(p);
 assert.equal(saved.outline['1:f'].length,1);
 assert.ok(P.matches(saved,board,'webgl',100));
 for(const other of ['cpu','gpu'])assert.equal(P.matches(saved,board,other,100),false);
 assert.equal(K.archive({webgl:false}).settings.webgl,false);
 assert.equal(K.archive({}).settings.webgl,true);
})
