'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs');
const K=require('../app/key-engine'),I=require('../app/impact'),Surface=require('../app/surface'),
 W=require('../app/words'),R=require('./replay-v300.cjs'),B=require('./benchmark-v410.cjs');
W.load(fs.readFileSync(require.resolve('../app/words-en.txt'),'utf8'));
test('4.1: settings retain a deliberate guard choice, independent of sensitivity',()=>{
 assert.equal(K.archive({sensitivity:5}).settings.contactGuard,true);
 assert.equal(K.archive({contactGuard:false}).settings.contactGuard,false);
 assert.equal(K.archive({},{}).v,410);
});
test('4.1: cropped image, inverse sensor point and outline units round-trip with both flips',()=>{
 const area={x:.16,y:.14,w:.6,h:.66},bytes=new Uint8Array(640*360*4);
 for(const flipX of [true,false])for(const flipY of [true,false]){
   const s=Surface.create(bytes,640,360,area,{flipX,flipY});
   const point={id:3,x:.4,y:.2,z:-.21},one=s.local(point),two=s.sensor(one);
   assert.ok(Math.hypot(point.x-two.x,point.y-two.y)<1e-9);
   assert.equal(one.z,point.z);
   const tags=s.tags(()=>[one,null,null,null]);assert.equal(tags[0].id,3);assert.equal(tags[1],null);
   const hands=[{points:Array(21).fill(point)}];
   s.edges((b,w,h,a,found,pitch)=>{
     assert.equal(b,bytes);assert.equal(found[0].points[0].x,one.x);
     assert.ok(Math.abs(pitch-.04)<1e-6);
     found[0].outline=[null,[.02,-.01,.83]];
   },hands,.024);
   assert.deepEqual(hands[0].outline[1],[flipX?-.012:.012,flipY?.006:-.006,.83]);
   assert.equal(hands[0].points[0],point);
 }
 assert.equal(Surface.create(bytes,320,120,area),null);
});
function fixture(t=450){
 const a={t:t-92,z:.1,tipDepth:2,point:{x:5.20,y:.74}},
 b={t,z:.21,tipDepth:2.3,reach:.69,clearance:.2,point:{x:5.22,y:.04},normal:.28,plane:.09,
    overlap:3,palmShift:.06,localEnergy:.51,otherPeak:.03},
 c={...a,t:t+88,normal:-.18};
 const r={signal:b,hit:b,strength:.56},row=[a,b,c];
 const judge=()=>r.evidence=I.assess(r,row,1,5);
 return {a,b,c,r,row,judge};
}
test('4.1: motion away from the plane and carried fingers lose to a distinct stop',()=>{
 const {b,judge}=fixture();
 assert.equal(judge().reason,'');
 b.normal=-.14;assert.equal(judge().reason,'lifting');
 b.normal=.03;b.localEnergy=.01;b.otherPeak=.44;
 assert.equal(judge().reason,'carried');
 delete b.reach;assert.equal(judge(),null);
});
test('4.1: moving fingers should not press space or a control, deliberate non-thumb space survives',()=>{
 const {r,b,judge}=fixture();judge();
 assert.equal(I.special(r,'Space',{y:2},.15),false);
 b.palmShift=.47;b.localEnergy=.08;b.normal=.04;judge();
 assert.equal(I.special(r,'Space',{y:2},.15),true);
 assert.equal(I.special(r,'Backspace',{y:-2},.18),true);
 assert.equal(I.special(r,'v',{y:1},.1),false);
});
test('4.1: separate rebounds allow a rapid same-key press but two views of a single strike do not',()=>{
 const {r,b,a,row,judge}=fixture();judge();
 const prev={time:325,sample:330,index:1,x:5.22,y:.04,depth:2.35,z:.22};
 assert.equal(I.conflict(r,prev,row,1,b.t),'');
 a.t=295;assert.equal(I.conflict(r,prev,row,1,b.t),'echo');
 assert.equal(I.conflict(r,prev,row,6,b.t),'');
});
test('4.1: same-side frames can stabilise a row without switching a winner',()=>{
 const {r,b,a,row,judge}=fixture();judge();
 const k=K.byId.f;
 b.point={x:k.x,y:.44};a.point={x:k.x+.04,y:.19};
 const cs=[{id:'f'},{id:'v'}],z=I.rowStop(row,r,b.point,cs,K.byId);
 assert.ok(z&&z.y>.35&&z.y<.44);
 a.point.y=.62;assert.equal(I.rowStop(row,r,b.point,cs,K.byId),null);
 a.point.y=.34;r.flow={};assert.equal(I.rowStop(row,r,b.point,cs,K.byId),null);
});
test('4.1: real-valued joint fixtures can replay without prompts and avoid idle output',()=>{
 const l=B.scenario({cx:4,cy:-18,cz:13,rate:20,seed:17,target:'green and orange',noise:.8});
 const raw=R.compare(l).actual;
 assert.ok(raw.length>=10);
 assert.equal(R.compare({...l,target:'irrelevant'}).actual,raw);
 const empty=B.scenario({cx:4,cy:-18,cz:13,rate:20,seed:17,target:'',rest:true,idle:'hover'});
 assert.equal(R.compare(empty).events.length,0);
});
const taps=(word,map={})=>[...word].map((rawId,i)=>({rawId,t:110*i,strength:.32,
 candidates:[{id:rawId,prob:.55},{id:map[rawId]||'?',prob:.32}]}));
test('4.1: local typing candidates need an isolated token, and never change the raw taps',()=>{
 const a=taps('helllp',{p:'o'}),old=structuredClone(a);
 assert.ok(W.live(a,'english').includes('hello'));
 assert.deepEqual(a,old);
 assert.ok(W.live(taps('flsg'),'english').includes('flag'));
 assert.ok(W.live(taps('zhonh',{h:'g'}),'pinyin').includes('zhong'));
 assert.deepEqual(W.live(taps('hello'),'english'),[]);
 assert.deepEqual(W.live(taps('nihao'),'pinyin'),[]);
 assert.deepEqual(W.live(a,'literal'),[]);
 for(const prefix of ['mail@','x/','1','_','a.'])assert.deepEqual(W.live(a,'english',prefix),[]);
 assert.deepEqual(W.live(a,'english','','.com'),[]);
});
