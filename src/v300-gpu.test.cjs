'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {GpuMeshClient}=require('../app/mesh-contact.js');
function fixture(mode='gpu'){
  let now=100;
  const messages=[],states=[],frames=[];
  const client=new GpuMeshClient(m=>messages.push(m),s=>states.push(s),r=>frames.push(r),()=>now);
  const board={paper:true,flipX:true,flipY:true,corners:[{x:.1,y:.12},{x:.9,y:.10},{x:.88,y:.41},{x:.15,y:.39}],
    aspect:2,grid:p=>({x:p.x*10,y:p.y*10})};
  client.setEnabled(true,mode);
  const receive=(r,b=board,epoch=2)=>client.receive({session:1,...r},epoch,b);
  receive({kind:'gpu-ready',provider:'CUDAExecutionProvider',mode});
  const put=(seq,d=0)=>client.submit({seq,epoch:2,t:now+d,jpeg:'abcd',tags:[seq]},board);
  const result=(seq,t=100,hands=[])=>({kind:'gpu-result',seq,t,epoch:2,hands,ms:23});
  return {client,messages,states,frames,board,receive,put,result,advance:t=>now+=t};
}
test('GPU accepts only the exact request, even after a late duplicate or bad sequence',()=>{
 const {client,messages,frames,receive,put,result,advance}=fixture();
 put(1);advance(30);receive(result(2));assert.equal(frames.length,0);
 receive(result(1,104));assert.equal(frames.length,0);
 receive(result(1));receive(result(1));
 assert.equal(frames.length,1);assert.equal(frames[0].t,100);assert.equal(client.stats.duplicate,3);
 const req=JSON.parse(messages[1].slice('gpu:frame:'.length));
 assert.deepEqual(req.corners[0],[.1,.24]);assert.ok(req.flipX&&req.flipY);
});
test('GPU discards stale frames and paper revisions independently of display refresh',()=>{
 const {client,board,frames,receive,put,result,advance}=fixture();
 put(1);advance(196);receive(result(1));
 put(2);advance(33);receive(result(2,296),{...board});
 put(3);advance(25);receive(result(3,329),board,7);
 assert.equal(client.stats.stale,3);assert.equal(frames.length,0);
});
test('GPU keeps just the newest waiting bitmap and propagates its own markers',()=>{
 const {client,frames,receive,put,result,advance}=fixture();
 put(1);advance(15);put(2);advance(15);put(3);
 receive(result(1));advance(20);receive(result(3,130));
 assert.deepEqual(frames.map(f=>[f.seq,...f.tags]),[[1,1],[3,3]]);
 assert.equal(client.stats.coalesced,1);
});
test('GPU timeout/failure switches to CPU and never delivers an old result after restart',()=>{
 const {client,frames,receive,put,result,advance}=fixture();
 put(1);advance(500);client.tick();assert.equal(client.status,'fallback');
 receive(result(1));client.setEnabled(true);receive(result(1));
 assert.equal(frames.length,0);assert.equal(client.status,'connecting');
 advance(36000);client.tick();assert.equal(client.status,'fallback');
});
test('GPU will not pass through a CPU provider under a CUDA label',()=>{
 const {client,receive}=fixture();
 receive({kind:'gpu-ready',provider:'CPUExecutionProvider',mode:'gpu'});
 assert.equal(client.status,'fallback');
});
test('MANO pad must match the exact frame, anatomical side and alignment threshold',()=>{
 const {client,receive,put,result}=fixture('mesh');
 const h={side:1,points:Array(21).fill({x:.5,y:.5,z:0}),score:.8,pads:[null,{x:.3,y:.4,confidence:.8},{x:.5,y:.3,confidence:.4}]};
 put(6);receive(result(6,100,[h]));
 assert.deepEqual(client.padFor(1,1,100),{x:3,y:2,heightMm:null,confidence:.8});
 assert.equal(client.padFor(0,1,100),null);
 assert.equal(client.padFor(1,1,110),null);assert.equal(client.padFor(1,2,100),null);
});
test('GPU stalls, malformed joints or repeated hand loss fail closed and stop the child',()=>{
 const {client,receive,put,result,advance,messages}=fixture();
 for(let i=0;i<32;i++){put(i+1);receive(result(i+1,100+i*30));advance(30);}
 assert.equal(client.status,'fallback');assert.equal(messages.at(-1),'gpu:stop');
 const f=fixture();f.put(1);f.receive(f.result(1,100,[{points:[]}]));
 assert.equal(f.frames.length,0);assert.equal(f.client.status,'fallback');
});
test('GPU sparse hand observations and slow packets cannot indefinitely hold the active tracker',()=>{
  const hand={points:Array(21).fill({x:.2,y:.5,z:0}),score:.84};
  for(const pattern of ['sparse','slow','good']){
    const f=fixture();let t=100;
    for(let i=1;i<=29;i++){
      f.put(i);const step=pattern==='slow'?199:35;
      f.advance(step);
      f.receive(f.result(i,t,pattern==='sparse'&&i%4?[ ]:[hand]));
      t+=step;
    }
    assert.equal(f.client.status,pattern==='good'?'connected':'fallback');
  }
});
test('orientation-specific sensor crop retains palms, maps landmarks once and never changes calibrated paper geometry',()=>{
 const {cameraBox,orientedBox,toSensor}=require('../app/mesh-contact');
 assert.equal(cameraBox(null),null);
 for(const flipX of [false,true])for(const flipY of [false,true]){
    const board={paper:true,aspect:1.8,pitch:.023,flipX,flipY,corners:[{x:.21,y:.22},{x:.62,y:.23},{x:.63,y:.34},{x:.19,y:.33}]};
    const box=cameraBox(board),a=orientedBox(box,board);
    assert.ok(box.x>=0&&box.y>=0&&box.x+box.w<1.00001&&box.y+box.h<1.00001);
    assert.ok(a.y+a.h>.84);
    for(const p of board.corners){
      const x=(p.x-a.x)/a.w,y=(p.y*board.aspect-a.y)/a.h;
      assert.ok(x>0&&x<1&&y>0&&y<1);
      const h=toSensor({points:[{x:flipX?1-x:x,y:flipY?1-y:y,z:.2}],pads:[{x,y,confidence:.9}]},box,a);
      const u=h.points[0];
      assert.ok(Math.abs(p.x-(flipX?1-u.x:u.x))<1e-9);
      assert.ok(Math.abs(p.y-(flipY?1-u.y:u.y)/board.aspect)<1e-9);
      assert.ok(Math.abs(h.pads[0].x-p.x)<1e-9);
    }
 }
});
