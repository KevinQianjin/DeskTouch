// A bounded worker, independent of the MediaPipe queue. A late worker
// response is discarded if the sheet, session or orientation changed.
export class MotionLane{
  constructor(){
    this.bank=new window.DeskFlow.Bank()
    this.token=0;this.worker=null;this.pending=0;this.stages={};this.blocked=false
    this.reset()
  }
  reset(){
    // A transferred VideoFrame belongs to the worker until its finally block.
    // Drain the bounded queue in FIFO order before ending this generation.
    const prev=this.worker
    if(prev){
      prev.onmessage=null;prev.onerror=null
      if(!this.pending)prev.terminate()
      else try{prev.postMessage({shutdown:true})}catch{prev.terminate()}
    }
    this.worker=null;this.pending=0;this.token++
    this.board=null;this.bank.reset();this.ranges=[];this.stages={};this.drops=0;this.blocked=false
  }
  stage(name,x){
    if(!Number.isFinite(x)||x<0||x>5000)return
    const a=this.stages[name]??=[]
    a.push(+x.toFixed(2));if(a.length>90)a.shift()
  }
  report(events=[]){
    const b=this.bank
    return {observed:events.filter(e=>e.covered).length,submitted:events.length,
      optical:events.filter(e=>e.method==='optical').length,frames:b.count,fps:b.fps,p95:b.p95,tracked:b.measured,attempts:b.checked,drops:this.drops,
      stages:Object.fromEntries(Object.entries(this.stages).map(([k,r])=>{
        const q=r.slice().sort((a,b)=>a-b)
        return [k,[q[Math.floor(q.length/2)],q[Math.ceil(.95*q.length)-1]]]
      }))}
  }
  submit(bitmap,t,seq,board){
    if(this.board!==board){this.reset();this.board=board}
    if(!board||this.blocked)return
    if(this.pending>=3){this.drops++;return}
    let frame
    try{
      if(!this.worker){
        const worker=this.worker=new Worker('luma.worker.js')
        worker.onmessage=({data:d})=>{
          if(d.token!==this.token||worker!==this.worker)return
          this.pending=Math.max(0,this.pending-1)
          if(d.error){this.drops++;return}
          if(performance.now()-d.t>370){this.drops++;return}
          this.stage('luma',d.work);this.bank.add(d)
        }
        worker.onerror=()=>{if(this.worker===worker){this.reset();this.board=board;this.blocked=true}}
      }
      const w=Math.min(bitmap.width,Math.max(576,Math.min(928,Math.round(17/board.pitch))))
      const h=Math.round(bitmap.height*w/bitmap.width)
      const data={t,seq,w,h,token:this.token,flipX:board.flipX,flipY:board.flipY}
      this.pending++
      if(typeof VideoFrame!=='undefined'){
        frame=new VideoFrame(bitmap,{timestamp:Math.round(t*1000)})
        this.worker.postMessage({...data,frame},[frame])
        frame.close()
      }else{
        createImageBitmap(bitmap,{resizeWidth:w,resizeHeight:h}).then(copy=>{
          if(data.token!==this.token){copy.close();return}
          try{this.worker.postMessage({...data,frame:copy},[copy])}catch{copy.close();this.pending--;this.drops++}
        },()=>{if(data.token===this.token){this.pending--;this.drops++}})
      }
    }catch{frame?.close();this.pending=Math.max(0,this.pending-1);this.drops++}
  }
  // Requires measured motion on the same finger on both sides of the
  // contact. It is possible to have a high sample rate and zero coverage.
  covers(event){
    const time=event.contactTime??event.signalTime??event.t
    return this.ranges.some(q=>q.index===event.index&&q.from<time&&time<q.to)
  }
  measure(raw,t,seq,board){
    if(!board||this.board!==board||!this.bank.buffer.length||!raw.length)return null
    const start=performance.now()
    const groups=this.bank.measure(raw,t,seq,board,window.DeskCameraPose.estimate(board))
    this.ranges=this.ranges.filter(q=>t-q.to<630)
    if(groups){
      const pos=this.bank.buffer.findIndex(f=>f.seq===seq)
      for(const [i,g] of groups.entries()){
        const hand=raw[i].points
        if(!hand?.[17])continue
        const base=hand[5].x>hand[17].x?0:5
        for(const [j,n] of g.segments.entries()){
          if(n>=2)this.ranges.push({index:base+j,from:this.bank.buffer[pos-n].t,to:t})
        }
      }
    }
    this.stage('flow',performance.now()-start)
    return groups?.map(group=>group.out)??null
  }
}
