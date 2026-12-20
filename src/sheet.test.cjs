'use strict';
// Verify the actual sheet, including its aspect ratio and four printed codes.
// Poppler is only used by these tests, never at run time.
const test=require('node:test'),assert=require('node:assert/strict');
const S=require('../app/paper.js'),K=require('../app/key-engine.js');
const fs=require('node:fs'),path=require('node:path');
const source=path.join(__dirname,'../DeskTouch-A4.pdf');
const img=require('node:child_process').execFileSync('pdftoppm',['-singlefile','-gray','-scale-to','1485',source],{maxBuffer:5000000});
const p=img.subarray(0,60).toString().match(/^P5\s+(\d+)\s+(\d+)\s+255\s/);
const pixels=img.subarray(p[0].length),W=+p[1],H=+p[2];
const src=[[0,0],[297,0],[297,210],[0,210]].map(([x,y])=>({x,y}));
function simulate(quad,w=960,h=540){
  const dest=quad.map(([x,y])=>({x:x*w,y:y*h}));
  const m=S.map(dest,src),inv=S.map(src,dest),out=new Uint8Array(w*h);
  for(let y=0,j=0;y<h;y++)for(let x=0;x<w;x++,j++){
    const q=S.xy(m,x+.5,y+.5);
    let g=96;
    if(q.x>=0&&q.x<297&&q.y>=0&&q.y<210)g=pixels[Math.floor(q.y*H/210)*W+Math.floor(q.x*W/297)];
    out[j]=Math.min(255,20+g*(.51+.42*x/w)+4*Math.sin(x*81+y*43));
  }
  const soft=new Uint8Array(out);
  for(let i=w+1;i<out.length-w-1;i++)soft[i]=(out[i]*4+out[i-1]+out[i+1]+out[i+w]+out[i-w])/8;
  const found=S.detect(soft,w,h);
  assert.equal(found.filter(Boolean).length,4);
  const board=S.fit(found,w/h);
  assert.ok(board);
  let max=0;
  for(const k of K.keys){
    const xy=S.xy(inv,5.625+19.05*k.x,99.5+19.05*k.y);
    const q=board.grid({x:board.flipX?1-xy.x/w:xy.x/w,y:(board.flipY?h-xy.y:xy.y)/w});
    max=Math.max(max,Math.hypot(q.x-k.x,q.y-k.y)*19.05);
    assert.ok(Math.abs(q.x-k.x)<.20&&Math.abs(q.y-k.y)<.20,k.id);
  }
  console.log('Largest modelled registration error',max.toFixed(3),'mm');
}
test('versioned geometry and distinct marker codebook',()=>{
  assert.deepEqual(S.sheet,JSON.parse(fs.readFileSync(path.join(__dirname,'paper-layout.json'))));
  for(const a of S.codes)for(const b of S.codes)if(a!==b)assert.ok((a.bits^b.bits).toString(2).split('1').length>=7);
  assert.ok(W/H>1.411&&W/H<1.417);
});
test('actual printed PDF yields four target IDs, all sixty centres register',()=>{
  const found=S.detect(pixels,W,H);assert.deepEqual(found.map(k=>k?.id),[0,1,2,3]);
  const b=S.fit(found,W/H);
  for(const k of K.keys){
    const q=b.grid({x:(5.625+k.x*19.05)/297,y:(99.5+k.y*19.05)/297});
    assert.ok(Math.hypot(q.x-k.x,q.y-k.y)<.026,k.id);
  }
});
const views=[
 [[.16,.04],[.86,.04],[.86,.92],[.16,.92]],
 [[.24,.05],[.82,.12],[.91,.94],[.10,.85]],
 [[.13,.18],[.73,.035],[.88,.77],[.25,.94]],
 [[.85,.10],[.15,.10],[.16,.92],[.84,.95]],
 [[.88,.90],[.17,.96],[.12,.06],[.86,.09]],
 [[.26,.16],[.69,.19],[.77,.81],[.23,.77]]
];
// Low front and side views of the same PDF, including blur and uneven illumination.
views.push(...[[[0.17,0.29],[0.83,0.29],[0.95,0.68],[0.05,0.68]],[[0.19,0.32],[0.81,0.32],[0.95,0.65],[0.05,0.65]],[[0.14,0.35],[0.86,0.35],[0.91,0.67],[0.09,0.67]],[[0.34,0.13],[0.68,0.05],[0.68,0.95],[0.34,0.87]],[[0.37,0.1],[0.64,0.05],[0.64,0.95],[0.37,0.9]]]);
test('an almost edge-on, folded or tiny sheet cannot register',()=>{
  for(const v of [
    [[.1,.48],[.9,.48],[.91,.53],[.09,.53]],
    [[.1,.3],[.9,.33],[.4,.25],[.09,.6]],
    [[.41,.33],[.59,.33],[.62,.61],[.39,.61]]
  ])assert.equal(S.fit(v.map(([x,y])=>({x,y})),16/9),null);
});
views.forEach((q,i)=>test('perspective, scale, shadow and blur '+i,()=>simulate(q)));
test('blank pages do not lock, movement suspends input, partial occlusion has a grace period',()=>{
  assert.ok(S.detect(new Uint8Array(500*380).fill(228),500,380).every(x=>!x));
  const tags=S.detect(pixels,W,H),L=new S.Lock(),tick=(p,t)=>L.tick(p,t,W/H);
  assert.equal(tick(tags,0),null);assert.equal(tick(tags,130),null);
  const a=tick(tags,260);assert.ok(a);
  assert.equal(tick(tags.map((p,i)=>i===3?null:p),600),a);
  assert.equal(tick(tags.map(p=>({...p,x:p.x-.04})),750),null);
  assert.ok(!L.board);
  for(let t=800;t<=1300;t+=100)tick(tags,t);
  assert.ok(L.board);
  assert.equal(tick([null,null,null,null],3300),null);
});
test('key ranking follows printed boundaries including the bottom row, and the paper never follows the hand',()=>{
  const points=S.detect(pixels,W,H),board=S.fit(points,W/H);
  const e=new K.Engine();
  assert.equal(e.update([],0,W/H,{paper:board}).board,board);
  for(const k of K.keys){
    const hit=K.rank(board,k.finger,k);
    assert.equal(hit[0]?.id,k.id,k.id);
    const pt=K.toImage(board,k.x,k.y),restored=K.toGrid(board,pt);
    assert.ok(Math.hypot(k.x-restored.x,k.y-restored.y)<1e-8);
  }
  const {input}=require('./fixture.cjs');
  for(let i=1;i<45;i++){
    const frame=e.update(input({},{dx:.04*Math.sin(i*.22)}),i*34,W/H,{paper:board,audio:true});
    assert.equal(frame.board,board);assert.equal(frame.events.length,0);
  }
  assert.equal(e.update(input(),1600,W/H,{paper:null}).board,null);
});
test('trial grades insertions, omissions and incorrect keys with edit alignment',()=>{
  assert.deepEqual(K.compareKeys(K.phrase),{wrong:0,missed:0,extra:0,total:0});
  assert.deepEqual(K.compareKeys('helo world 2026'),{wrong:0,missed:1,extra:0,total:1});
  assert.deepEqual(K.compareKeys('hello  world 2026'),{wrong:0,missed:0,extra:1,total:1});
  assert.deepEqual(K.compareKeys('hello worle 2026'),{wrong:1,missed:0,extra:0,total:1});
});
