// Match the exact bitmap displayed under the dots to the sample that was
// accepted. CPU frames need no queue. For an asynchronous GPU job, keep its
// bitmap and one replacement only. These handles never enter a saved log.
export class FrameSync{
  constructor(){
    this.waiting=[];this.sequence=0;this.delay=[];this.start()
  }
  start(){
    this.origin='';this.delta=0;this.last=-Infinity;this.media=-1;this.presented=0
    this.delay=[];this.drop=''
  }
  // Use the camera clock only when it shares performance.now()'s time origin.
  // Keep one clock for the stream. Do not manufacture a second sample by
  // adding one millisecond when the browser presents the same frame twice.
  stamp(now,m={}){
    this.drop=''
    if(!Number.isFinite(now))return null
    const count=Number.isInteger(m.presentedFrames)?m.presentedFrames:0
    const media=Number.isFinite(m.mediaTime)?m.mediaTime:-1
    if(count>0&&count<=this.presented||media>0&&media<=this.media){
      this.drop='duplicate';return null
    }
    const valid=(v,max)=>Number.isFinite(v)&&v>0&&v<=now+2&&now-v<=max
    if(!this.origin)this.origin=valid(m.captureTime,115)?'captureTime':
      valid(m.presentationTime,70)?'presentationTime':'callback'
    const v=m[this.origin]
    const stamped=this.origin!=='callback'&&valid(v,this.origin==='captureTime'?160:90)
    const t=stamped?Math.min(v,now):now-this.delta
    if(count)this.presented=count
    if(media>=0)this.media=media
    if(t<=this.last){this.drop='duplicate';return null}
    if(stamped)this.delta=this.last===-Infinity?now-t:.9*this.delta+.1*(now-t)
    this.last=t
    return t
  }
  attach(canvas,video){
    this.canvas=canvas;this.video=video
    if(!canvas)return
    try{this.renderer=canvas.getContext('bitmaprenderer')}catch{}
    if(!this.renderer)this.draw=canvas.getContext('2d',{alpha:false})
    this.clear()
  }
  clear(){
    for(const q of this.waiting)q.view.close()
    this.waiting.length=0;this.sequence=0
    if(this.canvas){
      this.video.classList.remove('matched')
      this.canvas.classList.remove('show')
      // Drop the backing texture on stop, hide and camera changes.
      this.canvas.width=1;this.canvas.height=1
    }
  }
  remember(d,busy){
    if(!d.view)return
    const keep=[]
    for(const q of this.waiting){
      if(q.seq===busy&&q.epoch===d.epoch&&q.t>=d.t-240)keep.push(q)
      else q.view.close()
    }
    keep.push({seq:d.seq,t:d.t,epoch:d.epoch,view:d.view})
    this.waiting=keep
    delete d.view
  }
  display(d,visible,now){
    const queued=this.waiting.find(q=>q.seq===d.seq&&q.t===d.t&&q.epoch===d.epoch)
    const image=d.view||queued?.view
    delete d.view
    this.waiting=this.waiting.filter(q=>{
      if(q.seq>d.seq&&q.epoch===d.epoch)return true
      if(q.view!==image)q.view.close()
      return false
    })
    this.delay.push(Math.max(0,now-d.t));if(this.delay.length>150)this.delay.shift()
    if(!image||!visible||!this.canvas){
      image?.close();if(this.sequence)this.clear()
      return false
    }
    try{
      const c=this.canvas
      if(c.width!==image.width||c.height!==image.height){c.width=image.width;c.height=image.height}
      if(this.renderer)this.renderer.transferFromImageBitmap(image)
      else this.draw.drawImage(image,0,0)
      this.sequence=d.seq
      this.video.classList.add('matched')
      c.classList.add('show')
      return true
    }catch{
      this.clear();return false
    }finally{image.close()}
  }
}
