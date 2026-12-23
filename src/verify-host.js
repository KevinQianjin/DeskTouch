/* Loaded by the isolated VERIFY copy only. No real camera, mic, account or keys. */
(()=>{
  const host=chrome.webview,send=s=>host.postMessage(s),assert=(s,msg)=>{if(!s)throw Error(msg)};
  const gpu=document.currentScript.dataset.gpu,pressure=document.currentScript.dataset.pressure==='1';
  const wait=(predicate,ms=12000)=>new Promise((ok,no)=>{
    const timer=setTimeout(()=>{host.removeEventListener('message',f);no(Error('Host response timeout'))},ms)
    const f=e=>{if(predicate(e.data)){host.removeEventListener('message',f);clearTimeout(timer);ok(e.data)}}
    host.addEventListener('message',f)
  })
  const request=(m,p)=>{const result=wait(m=>m.startsWith(p),28000);send(m);return result}
  const delay=t=>new Promise(r=>setTimeout(r,t));
  const step=w=>new Promise((ok,no)=>{
    const timer=setTimeout(()=>no(Error('Worker timeout')),15000)
    w.onerror=e=>no(Error(e.message))
    w.onmessage=({data:d})=>{clearTimeout(timer);if(d.type==='error')no(Error(d.message));else ok(d)}
  })
  Object.defineProperty(navigator,'mediaDevices',{value:Object.assign(new EventTarget(),{
    enumerateDevices:async()=>[],getUserMedia:async()=>{throw Error('Test devices disabled')}
  })})
  addEventListener('error',e=>send('error '+e.message))
  addEventListener('unhandledrejection',e=>send('error '+e.reason))
  document.addEventListener('DOMContentLoaded',async()=>{
    try{
      for(let n=0;n<100;n++){
        if(window.DeskWords?.ready&&document.body.innerText.includes('DeskTouch'))break
        await delay(80)
      }
      assert(DeskWords.ready&&document.body.innerText.includes('DeskTouch'),'UI or dictionary unavailable')
      assert(DeskContact&&DeskPadField&&DeskFlow&&DeskProbe&&DeskPulse&&DeskKeys210&&DeskKeys&&DeskPractice&&DeskTemporal,'Missing module')
      send('UI, dictionary and scoring ready')
      const v=await request('profile:read','profile:data:')
      const imported=JSON.parse(v.slice(13))
      assert(imported.v===410&&imported.settings.guard===9,'First load must prioritize V4.1 over V4.0')
      const content=JSON.stringify({...DeskKeys.archive({guard:11},{}),reports:[]})
      await request('profile:write:'+content,'profile:stored')
      await request('profile:write:'+content,'profile:stored')
      assert((await request('profile:read','profile:data:')).slice(13)===content,'Reload mismatch')
      await request('profile:forget','profile:removed')
      await request('profile:read','profile:empty')
      await request('log:write:'+JSON.stringify({v:500,kind:'trial-log',frames:[]}),'log:saved:')
      send('Profile migration, replace, reset, no reimport and test log ready')
      const im=new Image();im.src='hands-upright.png';await im.decode()
      const motionWorker=new Worker('luma.worker.js')
      const mb=new DeskFlow.Bank(),latencies=[]
      const target=document.createElement('canvas')
      target.width=640;target.height=360
      const lc=target.getContext('2d',{alpha:false});lc.drawImage(im,0,0,640,360)
      for(let i=0;i<40;i++){
        const started=performance.now(),bitmap=await createImageBitmap(target)
        const frame=new VideoFrame(bitmap,{timestamp:Math.round(started*1000)})
        const awaited=step(motionWorker)
        motionWorker.postMessage({seq:i+1,t:i*33.33,token:3,frame,w:640,h:360,flipX:true,flipY:true},[frame])
        assert(bitmap.width===640,'Model lane lost its bitmap')
        bitmap.close()
        const reply=await awaited
        assert(reply.seq===i+1&&mb.add(reply),'Luma returned invalid or incomplete data')
        if(i>=8)latencies.push(performance.now()-started)
      }
      motionWorker.terminate()
      latencies.sort((a,b)=>a-b)
      send('Luma clone and readback 640x360, 32 samples, p50='+latencies[15].toFixed(2)+'ms, p95='+latencies[30].toFixed(2)+'ms')
      assert(mb.buffer.length<=17&&mb.count===40,'Unbounded motion lane')
      const w=new Worker('tracker.worker.js')
      assert((await step(w)).type==='ready','CPU not ready')
      let seq=0
      const run=async(gpuActive,img=im,extra={})=>{
        const bitmap=await createImageBitmap(img),result=step(w)
        w.postMessage({bitmap,t:1000+(++seq)*150,seq,paper:true,epoch:21,desk:true,gpuActive,...extra},[bitmap])
        const d=await result
        assert(d.type==='result'&&d.epoch===21&&d.seq===seq,'Frame identity');return d
      }
      const r=await run(false,im,{matchPreview:true})
      assert(r.view instanceof ImageBitmap&&r.view.width===im.naturalWidth&&r.view.height===im.naturalHeight,'Exact preview bitmap')
      const pixels=document.createElement('canvas')
      pixels.width=r.view.width;pixels.height=r.view.height
      pixels.getContext('2d').drawImage(r.view,0,0);r.view.close()
      assert(pixels.getContext('2d').getImageData(21,24,1,1).data[3]===255,'Transferred preview')
      send('CPU worker static sample hands='+r.hands.length)
      assert(r.hands.length>0&&r.hands.every(h=>h.points.length===21),'Hand inference')
      const count=r=>r.hands.filter(h=>h.points.length===21).length
      // Both the camera rotation and the inverse mapping are exercised on
      // an in-memory static test surface. No real capture is enabled.
      const canvas=document.createElement('canvas')
      canvas.width=im.width;canvas.height=im.height
      const pen=canvas.getContext('2d',{alpha:false})
      pen.setTransform(-1,0,0,-1,canvas.width,canvas.height)
      pen.drawImage(im,0,0)
      const r2=await run(false,canvas,{revision:2,orientation:{flipX:true,flipY:true}})
      assert(count(r2)===2,'Rotated hands')
      const xs=r.hands.map(h=>h.points[8].x).sort()
      const restored=r2.hands.map(h=>1-h.points[8].x).sort()
      const err=Math.max(...xs.map((x,i)=>Math.abs(x-restored[i])))
      assert(err<.04,'Double camera reversal')
      send('Rotated CPU hands='+count(r2)+' index x max difference='+err.toFixed(4))
      for(const want of [false,true]){
        const times=[];let both=0,last,outlined=0
        for(let i=0;i<40;i++){
          const at=performance.now()
          const z=await run(false,im,{revision:want?5:4,webgl:want,keyPitch:.045,matchPreview:true})
          assert(z.view&&z.hands.every(h=>h.points.some(p=>!!p.z)),'Missing relative z')
          z.view.close();last=z
          if(i<8)continue
          times.push(performance.now()-at)
          if(count(z)===2)both++
          if(z.hands.some(h=>h.outline))outlined++
        }
        times.sort((a,b)=>a-b)
        send((want?'Accelerated':'CPU')+' MediaPipe delegate='+last.delegate+', detected='+both+'/32, edge probes='+outlined+
          ', p50='+times[15].toFixed(2)+'ms, p95='+times[30].toFixed(2)+'ms')
        assert(both>=27&&['webgl','cpu'].includes(last.delegate),'Tracking throughput')
        const flip=await run(false,canvas,{revision:want?7:6,webgl:want,orientation:{flipX:true,flipY:true}})
        const diff=flip.hands.map(h=>1-h.points[8].x).sort().map((x,i)=>Math.abs(x-xs[i]))
        assert(count(flip)===2&&Math.max(...diff)<.055,'Rotated hand recovery')
        send('Rotated '+flip.delegate+' index x max difference from CPU='+Math.max(...diff).toFixed(4))
      }
      const paper=new Image();paper.src='paper-preview.png';await paper.decode()
      const page=await run(false,paper)
      assert(page.delegate==='cpu','Automatic switch to CPU')
      send('A4 fixture detected markers='+(page.tags?.filter(Boolean).length||0))
      assert(page.tags?.filter(Boolean).length===4,'Printed marker geometry')
      // Lock a rotated region in a 1080p fixture. Same model, canvas and
      // renderer for both passes. "desk" switches on the shared CPU read.
      const fixture=document.createElement('canvas')
      fixture.width=1920;fixture.height=1080
      const flat=fixture.getContext('2d',{alpha:false})
      const box={x:.16,y:.11,w:.68,h:.78},orientation={flipX:true,flipY:true}
      const drawIntoBox=img=>{
        flat.setTransform(1,0,0,1,0,0);flat.fillStyle='#999';flat.fillRect(0,0,1920,1080)
        flat.setTransform(-1,0,0,-1,1920*(box.x+box.w),1080*(box.y+box.h))
        flat.drawImage(img,0,0,1920*box.w,1080*box.h)
      }
      drawIntoBox(paper)
      const locked=await run(false,fixture,{revision:20,box,orientation})
      assert(locked.shared&&locked.tags?.filter(Boolean).length===4,'Missing ROI markers')
      for(let i=0;i<4;i++){
        const a=locked.tags[i],b=page.tags[i]
        assert(Math.hypot(a.x-box.x-box.w*(1-b.x),a.y-box.y-box.h*(1-b.y))<.009,'Sensor mapping')
      }
      drawIntoBox(im)
      for(const desk of [false,true]){
        const values=[];let both=0,energy=0,edges=0
        for(let i=0;i<40;i++){
          const start=performance.now();
          const v=await run(false,fixture,{revision:desk?22:21,desk,box,orientation,webgl:true,keyPitch:.026,matchPreview:true})
          v.view.close()
          assert(v.shared===desk,'Readback path mismatch')
          if(i<8)continue
          values.push(performance.now()-start)
          if(count(v)===2)both++
          if(v.hands.some(h=>h.energy?.length===5))energy++
          if(v.hands.some(h=>h.outline))edges++
        }
        values.sort((a,b)=>a-b)
        send('1080p ROI '+(desk?'shared':'separate')+' hands='+both+' energy='+energy+' edges='+edges+' /32 p50='+values[15].toFixed(1)+' p95='+values[30].toFixed(1))
        assert(both>26&&energy>=26&&edges>=26,'ROI measurements')
      }
      let crop
      if(pressure){
        const seen=await run(false,im,{pressure:500001,revision:9,webgl:true,keyPitch:.045})
        const pending=step(w)
        w.postMessage({type:'pressure-request',session:500001,seq:1,epoch:21,t:seen.t,n:0})
        crop=await pending
        assert(crop.type==='pressure-crop'&&crop.t===seen.t&&crop.m?.n===0&&crop.jpeg?.length>80,'Pressure crop association')
        const wrong=step(w)
        w.postMessage({type:'pressure-request',session:500001,seq:2,epoch:21,t:seen.t-1,n:0})
        assert(!(await wrong).jpeg,'Pressure frame must be exact')
      }
      const enc=await run(true,im,{matchPreview:true})
      assert(enc.view?.width===im.naturalWidth&&enc.view.height===im.naturalHeight,'Matched GPU input')
      enc.view.close()
      send('Both encoded and plain frames returned with original bitmaps')
      w.terminate()
      assert(enc.jpeg&&enc.jpeg.length>80,'GPU encode')
      if(gpu){
        let session=0
        for(const mode of gpu.split(',')){
          const start=JSON.parse((await request('gpu:start:'+(++session)+':'+mode,'gpu:data:')).slice(9))
          assert(start.kind==='gpu-ready'&&start.provider==='CUDAExecutionProvider','GPU startup '+mode+' '+start.kind)
          const marks=[[.1,.22],[.9,.22],[.9,.87],[.1,.87]]
          let n=0,ms=[],matches=0
          for(let i=1;i<=10;i++){
            const frame={seq:i,epoch:21,t:i*50.1,session,flipX:false,flipY:false,corners:marks,jpeg:enc.jpeg}
            const packet=await request('gpu:frame:'+JSON.stringify(frame),'gpu:data:')
            const d=JSON.parse(packet.slice(9))
            assert(d.kind==='gpu-result'&&d.t===frame.t&&d.session===session&&d.seq===i&&d.epoch===21,'GPU sync '+mode)
            if(d.hands.length===2)n++
            if(d.depthMatched)matches++
            ms.push(d.ms)
          }
          send('GPU '+mode+' two hands='+n+'/10, model median='+ms.sort((a,b)=>a-b)[4]+'ms, plane='+matches+'/10')
          assert(n>=7,'GPU hand inference '+mode)
          send('gpu:stop')
        }
        if(pressure){
          const start=JSON.parse((await request('gpu:start:500001:pressure','gpu:data:')).slice(9))
          assert(start.kind==='gpu-ready'&&start.session===500001&&start.mode==='pressure'&&start.provider==='CUDAExecutionProvider','Pressure startup '+start.kind)
          const frame={session:500001,seq:1,epoch:21,t:crop.t,flipX:false,flipY:false,jpeg:crop.jpeg}
          const d=JSON.parse((await request('gpu:frame:'+JSON.stringify(frame),'gpu:data:')).slice(9))
          assert(d.kind==='pressure-result'&&d.session===500001&&d.epoch===21&&d.t===frame.t&&d.seq===1&&
            Array.isArray(d.peaks)&&d.peaks.length<=8&&Number.isFinite(d.ms),'Pressure result '+d.kind)
          send('PressureVision exact crop, stale frame rejection, CUDA and back-projection input ready, peaks='+d.peaks.length+', '+d.ms+'ms')
          send('gpu:stop')
        }
      }
      send('done offline')
    }catch(e){send('error '+String(e)+' '+e.stack?.slice(0,220))}
  })
})()
