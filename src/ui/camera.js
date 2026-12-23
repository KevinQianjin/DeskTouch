import {Services} from './services'
import {MotionLane} from './motion.mjs'
import {FrameSync} from './frame-sync.mjs'
import {microphone} from './microphone'
import {Rhythm} from './rhythm.mjs'
import {draw,plot} from './render'
import {activationAllowed,lensStatus} from './tilt-state.mjs'
const K=window.DeskKeys,T=window.DeskTilt,P=window.DeskPads,M=window.DeskMesh
const now=()=>performance.now()
const fileKey='desktouch-layout-500'
const defaults=['f','j','e','i','r','u','v','m']
const title=id=>K.label(id)
const noInternal=d=>d.kind==='videoinput'&&d.deviceId&&d.label&&!/integrated|built[ -]?in|infrared|\bIR\b|virtual|内置|内建|內建|紅外|红外|虛擬|虚拟/i.test(d.label)
export class Studio extends Services {
  constructor(){
    super()
    this.depthMode='gpu'
    this.padModel=null;this.padDraft=null;this.altPaper={};this.savedPad=null
    this.savedCourse=null;this.savedLens=null;this.savedEnabled=true;this.appliedLens=null
    this.writing=null;this.writeError=false;this.profileError=false
    this.course=null;this.lens=null;this.useLens=true;this.tiltTrail=[];this.lensMismatch=false
    this.ed=new K.Editor();this.edge=null;this.trial=null;this.scores={};this.recentPair=['f','g'];this.pairScores={}
    this.recordTrial=false;this.logNotice='';this.lastTrialLog=null
    this.wordBuf=[];this.wordSuggestions=[];this.lastDecoded=null;this.pendingAdapt=null
    this.gpuStatus='off';this.glBlocked=false
    this.frames=new FrameSync();this.captureSeq=0;this.currentSequence=0;this.lastAccepted=-Infinity
    this.gpuMesh=M?new M.GpuMeshClient(
      msg=>{if(this.files)this.files.postMessage(msg);else if(msg!=='gpu:stop')this.gpuMesh.fail()},
      st=>{this.gpuStatus=st;if(st==='fallback')this.stopOutput?.();this.notify()},
      d=>this.tracked(d,'gpu')):null
    this.hidden=false;this.options={...K.senseDefaults,mode:3};this.paperMode=3
    this.paperLock=new window.DeskPaper.Lock();this.epoch=0;this.paperMarks=[];this.offsets={};this.otherOffsets={}
    this.engine=new K.Engine(this.options,this.offsets)
    this.notify=()=>{}
    this.phase='idle';this.mic='off';this.paused=false;this.feedback='';this.help=''
    this.devices=[];this.device='';this.scanning=true;this.fps=0;this.panel='';this.scanId=0
    this.storage='';this.accepted=0;this.ignored=0;this.knockCount=0
    this.log=[];this.note='';this.meter={level:0,hit:false}
    this.audio=microphone((mode,error)=>{
      if(this.trial?.active&&mode!==this.mic){this.trial.mic='mixed';this.trial.mixed=true}
      this.trial?.shadow?.flush();this.trial?.sequenceEngine?.flush()
      this.mic=mode;this.micError=error;this.engine.flush();this.trial?.older?.flush();this.trial?.control?.engine.flush();this.audio?.clear()
      this.unheard=null;this.feedback=''
      clearTimeout(this.micTimer)
      if(error)this.micTimer=setTimeout(()=>{this.micError='';this.notify()},4600)
      this.notify()
    })
  }
  attach(video,canvas,editor,notify){
    this.video=video;this.canvas=canvas;this.layer=document.getElementById('fingerLayer');this.box=editor;this.notify=notify
    this.frames.attach(document.getElementById('analysed'),video)
    const refresh=()=>this.list()
    this.files=window.chrome?.webview
    if(!window.DeskWords.ready)fetch('words-en.txt').then(r=>{if(!r.ok)throw Error();return r.text()})
      .then(src=>{window.DeskWords.load(src);this.notify()}).catch(()=>{this.dictionaryFailed=true;this.notify()})
    const receive=e=>{
      if(typeof e.data!=='string')return
      if(this.serviceNotice(e.data))return
      if(e.data.startsWith('gpu:data:')){
        try{
          const data=JSON.parse(e.data.slice(9))
          if(!this.pressure.receive(data))this.gpuMesh?.receive(data,this.epoch,this.paperLock.board)
        }
        catch{this.gpuMesh?.fail()}
        return
      }
      if(e.data.startsWith('log:')){
        if(e.data.startsWith('log:saved:')){
          const name=e.data.slice('log:saved:'.length)
          this.logNotice='已保存关节日志：DeskTouch500\\logs\\'+name
          if(this.trial)this.trial.savedLog=name
        }else if(e.data==='log:failed'){
          this.logNotice='关节日志保存失败，请检查本机目录权限'
        }
        this.notify();return
      }
      if(!e.data.startsWith('profile:'))return
      if(e.data==='profile:legacy'||e.data==='profile:legacy90'||e.data==='profile:legacy91'||e.data==='profile:legacy92'||e.data==='profile:legacy100'||e.data==='profile:legacy110'||e.data==='profile:legacy120'){
        this.legacy=e.data.endsWith('120')?'1.2':e.data.endsWith('110')?'1.1':e.data.endsWith('100')?'1.0':e.data.endsWith('92')?'0.9.2':e.data.endsWith('91')?'0.9.1':e.data.endsWith('90')?'0.9':'0.8.6'
      }
      else if(e.data.startsWith('profile:imported:')){
        try{
          const data=JSON.parse(e.data.slice('profile:imported:'.length))
          if(![86,90,100,110,120].includes(data.v)||!data.offsets||this.training||this.course||this.trial)throw Error()
          const keys=K.archive({},this.options.paper?data.paperOffsets:data.offsets).offsets
          const legacyOnly=this.options.paper&&this.options.pads&&data.v<110
          const base=legacyOnly?this.altPaper:this.offsets
          const extra=Object.keys(keys).filter(k=>!base[k]&&k.length===1)
          let importedPad=false
          if(extra.length){
            const merged={...base,...Object.fromEntries(extra.map(k=>[k,keys[k]]))}
            if(legacyOnly)this.altPaper=merged
            else this.offsets=merged
            this.engine.offsets=this.offsets;if(this.trial?.older)this.trial.older.offsets=this.offsets;this.engine.flush();this.trial?.older?.flush();this.trial?.control?.engine.flush();this.dirty=true
            this.storage='已导入 '+extra.length+(legacyOnly?' 个旧版指尖偏差，仅用于指尖模式与旧版对比':' 个键位，试打满意后再保存')
          }else this.storage='没有新的个人键位，当前配置保持不变'
          if(this.options.paper&&[110,120].includes(data.v)&&!this.padModel&&!this.padDraft&&data.padModel){
            const pm=P.clean(data.padModel)
            if(pm){this.padModel=pm;this.dirty=true;importedPad=true;this.engine.flush();this.storage='已导入 '+this.legacy+' 指腹校准，确认视角一致后再保存'}
          }
          if(this.options.paper&&['1.2','1.1','1.0','0.9.2'].includes(this.legacy)&&!this.lens&&!this.savedCourse&&data.lens){
            const lens=T.clean(data.lens)
            if(lens){
              if(this.legacy==='0.9.2')delete lens.centres
              this.lens=lens;this.useLens=data.compensate!==false;this.dirty=true
              this.engine.flush()
              this.storage=importedPad?'已导入 '+this.legacy+' 指腹校准和 F/G 补偿，确认视角一致后再保存':'已导入 '+this.legacy+' 补偿，确认视角一致后再保存'
            }else if(!importedPad)this.storage='旧补偿无效，已跳过'
          }
        }catch{this.storage='无法导入旧版键位'} 
      }else if(e.data.startsWith('profile:data:')){
        try{
          const data=JSON.parse(e.data.slice(13))
          if(![200,300,400,410,500].includes(data.v)||!data.settings||!data.offsets)throw Error()
          const clean=K.archive(data.settings,data.offsets)
          this.lens=T.clean(data.lens);this.useLens=data.compensate!==false
          this.savedLens=this.lens;this.savedEnabled=this.useLens;this.profileError=!!data.lens&&!this.lens
          this.options=clean.settings
          if(data.v>=300)this.readV3(data)
          else this.options.gpuMesh=false
          this.runGpu()
          this.padModel=this.savedPad=P.clean(data.padModel)
          this.altPaper=K.archive({},data.altPaper).offsets
          const paper=K.archive({},data.paperOffsets).offsets
          this.offsets=this.options.paper?paper:clean.offsets;this.otherOffsets=this.options.paper?clean.offsets:paper
          this.engine.configure(this.options,this.offsets);this.trial?.older?.configure(this.options,this.offsets)
          this.saved=true;this.storage=data.padModel&&!this.padModel?'指腹配置无效，已恢复通用估计':this.profileError?'补偿文件无效，请重新训练':this.lens?'已载入 F/G 补偿和个人键位':'已载入个人键位'
          if(data.v<500){this.dirty=true;this.saved=false;this.storage='已读取 '+(data.v===410?'4.1':data.v===400?'4.0':data.v===300?'3.0':'2.1')+' 的个人配置 · 保存时将单独写入 5.0'}
        }catch{this.profileError=true;this.storage='校准文件不可用，请重新保存'}
      }else if(e.data==='profile:stored'){
        const w=this.writing
        if(!w)return
        this.writing=null;this.writeError=false;this.profileError=false
        this.savedPad=w.padModel;this.savedLens=w.lens;this.savedEnabled=w.enabled;this.saved=true
        this.dirty=this.serialize()!==w.content
        this.storage=this.dirty?'有新的更改尚未保存':w.padModel?'指腹校准和设置已保存到本机':w.lens?'F/G 补偿和设置已保存到本机':'个人键位已保存到本机'
        if(!this.panel)this.mark(this.storage)
      }else if(e.data==='profile:removed'){this.saved=false;this.savedLens=null;this.storage='已删除本机配置'}
      else if(e.data==='profile:failed'){
        if(this.writing){
          this.writeError=true;this.writing=null;this.dirty=true
          this.storage=this.lens?'保存失败，补偿仅本次可用，请重试保存':'保存失败，请重试'
        }else this.storage='无法读写本机配置'
        if(!this.panel)this.mark(this.storage)
      }
      this.notify()
    }
    this.receive=receive
    this.files?.addEventListener('message',receive)
    this.message('read')
    const exit=()=>this.stop()
    const keys=e=>{
      if(e.isComposing||e.key!=='Escape'||e.defaultPrevented)return
      if(this.outState!=='off'){this.stopOutput();this.notify();return}
      if(this.panel)this.open('')
      else if(this.course)this.exitCourse('hold')
      else if(this.trial)this.testEnd(false)
      else if(this.training)this.endTraining(false)
      else if(this.active)this.stop()
    }
    const visibility=()=>{
      if(document.hidden&&this.active&&!this.paused)this.togglePause()
    }
    document.addEventListener('visibilitychange',visibility)
    document.addEventListener('keydown',keys)
    window.addEventListener('pagehide',exit)
    navigator.mediaDevices?.addEventListener('devicechange',refresh)
    this.list()
    const resize=new ResizeObserver(()=>this.paint())
    resize.observe(canvas.parentElement)
    return ()=>{
      this.notify=()=>{};this.stop();resize.disconnect()
      this.files?.removeEventListener('message',receive)
      navigator.mediaDevices?.removeEventListener('devicechange',refresh)
      window.removeEventListener('pagehide',exit)
      document.removeEventListener('keydown',keys)
      document.removeEventListener('visibilitychange',visibility)
    }
  }
  message(action,data=''){
    try{
      if(this.files){this.files.postMessage('profile:'+action+data);return}
      const saved=localStorage.getItem(fileKey)||(!localStorage.getItem(fileKey+'-skip')&&[410,400,300,200].map(v=>localStorage.getItem('desktouch-layout-'+v)).find(Boolean))
      const v120=localStorage.getItem('desktouch-layout-120')
      const v110=v120||localStorage.getItem('desktouch-layout-110')
      const v100=v110||localStorage.getItem('desktouch-layout-100')
      const latest=v100||localStorage.getItem('desktouch-layout-92')
      const last=latest||localStorage.getItem('desktouch-layout-91')
      const previous=last||localStorage.getItem('desktouch-layout-90')
      if(action==='read'&&(previous||localStorage.getItem('desktouch-layout-86')))this.receive({data:v120?'profile:legacy120':v110?'profile:legacy110':v100?'profile:legacy100':latest?'profile:legacy92':last?'profile:legacy91':previous?'profile:legacy90':'profile:legacy'})
      if(action==='import')this.receive({data:'profile:imported:'+(previous||localStorage.getItem('desktouch-layout-86'))})
      else if(action==='read')this.receive({data:saved?'profile:data:'+saved:'profile:empty'})
      else if(action==='write:'){localStorage.setItem(fileKey,data);this.receive({data:'profile:stored'})}
      else if(action==='forget'){localStorage.setItem(fileKey+'-skip','1');localStorage.removeItem(fileKey);this.receive({data:'profile:removed'})}
    }catch{this.receive({data:'profile:failed'})}
  }
  get tiltStatus(){
    const d=lensStatus(this)
    if(d&&this.options.paper&&this.options.pads&&this.phase==='live'&&!this.lens&&!this.savedCourse&&!this.course&&!this.profileError)
      return {...d,caption:'F/G 斜拍训练可选'}
    return d
  }
  get canActivate(){return activationAllowed(this,T.matches)}
  serialize(){
    const data=K.archive(this.options,this.options.paper?this.otherOffsets:this.offsets)
    data.paperOffsets=K.archive({},this.options.paper?this.offsets:this.otherOffsets).offsets
    data.lens=T.clean(this.lens);data.compensate=this.useLens
    data.padModel=P.clean(this.padModel);data.altPaper=K.archive({},this.altPaper).offsets
    this.writeV3(data)
    return JSON.stringify(data)
  }
  save(){
    if(this.writing||this.course||this.training)return
    const content=this.serialize()
    this.writeError=false;this.storage='正在保存…'
    this.writing={lens:this.lens,enabled:this.useLens,padModel:this.padModel,content}
    this.message('write:',content);this.notify()
  }
  resetLayout(){
    if(this.writing)return
    this.pressure.enable(false);this.spotPictures=false
    this.padModel=null;this.padDraft=null;this.altPaper={};this.savedPad=null
    this.savedCourse=null;this.savedLens=null;this.appliedLens=null;this.writeError=false;this.profileError=false
    this.lens=null;this.useLens=true;this.lensMismatch=false
    this.offsets={};this.otherOffsets={};this.options={...K.senseDefaults,mode:3};this.paperMode=3;this.dirty=false
    this.people=[];this.ledger=[];this.depthMode='gpu';this.inputMode='english';this.resetWords();this.gpuMesh?.setEnabled(false);this.wordBuf=[];this.wordSuggestions=[];this.lastDecoded=null;this.pendingAdapt=null
    this.engine.configure(this.options,this.offsets);this.trial?.older?.configure(this.options,this.options.paper&&this.options.pads?this.altPaper:this.offsets);this.reseat()
    this.message('forget')
  }
  open(panel){
    const keepEdge=panel==='spot'||this.panel==='spot'&&!panel
    if(this.panel==='cloud'||this.panel==='spot')this.cancelRemote()
    if(panel){this.crops.clear();this.pressure.clear()}
    if(panel){this.stopOutput();if(panel!=='cloud')this.resetWords();if(this.trial?.active)this.trial.interrupted=true}
    if(panel&&this.course)this.course.interrupt('已保留本轮进度')
    this.panel=panel;if(!keepEdge)this.edge=null;this.unheard=null;this.preview=null;this.engine.flush();this.trial?.older?.flush();this.trial?.control?.engine.flush();this.audio.clear();this.notify()
  }
  set(k,v){
    if(this.trial?.active)return
    this.resetWords()
    if(k==='pads'&&v!==this.options.pads){
      if(!this.options.paper||this.trial||this.training||this.course||this.writing)return
      const old=this.offsets;this.offsets=this.altPaper;this.altPaper=old
      this.preview=null;this.flash=null;this.edge=null;this.ed.last=null;this.audio.clear()
    }
    this.options={...this.options,[k]:v};this.dirty=true;this.storage=''
    if(k==='gpuMesh')this.runGpu()
    if(k==='webgl'){this.glBlocked=false;this.engine.flush();this.pressure.clear();this.crops.clear()}
    this.engine.configure(this.options,this.offsets);this.trial?.older?.configure(this.options,this.options.paper&&this.options.pads?this.altPaper:this.offsets)
    if(k==='padStrength'&&this.padDraft)this.padDraft.scale=v/100
    if(['mirror','rotate','pitch'].includes(k))this.reseat()
    this.paint();this.notify()
  }
  switchPaper(){
    if(this.training||this.course||this.trial?.active)return
    if(this.options.paper){this.pressure.enable(false);this.spotPictures=false}
    const old=this.offsets;this.offsets=this.otherOffsets;this.otherOffsets=old
    if(this.options.paper)this.paperMode=this.options.mode
    const mode=this.options.paper?(this.options.mode===3?0:this.options.mode):this.paperMode
    this.ed.last=null;this.lastKey=null;this.options={...this.options,paper:!this.options.paper,mode}
    this.engine.configure(this.options,this.offsets);this.trial?.older?.configure(this.options,this.options.paper&&this.options.pads?this.altPaper:this.offsets);this.dirty=true;this.storage='';this.hidden=false;this.reseat()
  }
  runGpu(){
    if(this.options.gpuMesh&&this.pressure.state!=='off')this.pressure.enable(false)
    this.gpuMesh?.setEnabled(!!this.active?.running&&!!this.options.gpuMesh,this.depthMode)
  }
  changeDepth(mode){
    if(this.trial||!['gpu','depth','d405','mesh'].includes(mode))return
    this.depthMode=mode;this.dirty=true
    this.gpuMesh?.setEnabled(false);this.runGpu();this.notify()
  }
  get flips(){
    const {paper,mirror,rotate}=this.options
    return paper?(this.paperLock.board||{flipX:false,flipY:false}):{flipX:mirror!==rotate,flipY:rotate}
  }
  setMode(mode){
    if(this.options.mode!==mode){
      this.options={...this.options,mode};this.dirty=true;this.storage=''
    }
    this.hidden=false;this.paint();this.notify()
  }
  flipView(){
    this.hidden=!this.hidden;this.frames.clear();this.crops.clear();this.notify()
    requestAnimationFrame(()=>this.paint())
  }
  reseat(){
    this.frames.clear();this.motion?.reset();this.lastContact=null
    this.pressure.clear();this.crops.clear();this.resetWords();this.stopOutput?.()
    this.edge=null;this.epoch++;this.paperLock.reset();this.paperMarks=[]
    this.engine.reset();this.trial?.older?.reset();this.trial?.control?.engine.reset();this.trial?.sequenceEngine?.reset();this.trial?.shadow?.reset();this.audio.clear();this.live=null;this.stable='';this.pending=''
    this.appliedLens=null;this.lensMismatch=false
    this.flash=null;this.feedback='';this.unheard=null;this.preview=null;this.outside=false;this.paint();this.notify()
  }
  togglePause(){
    this.pressure.clear();this.crops.clear();this.resetWords();this.stopOutput?.();if(this.trial?.active)this.trial.interrupted=true
    this.course?.interrupt('放稳后继续')
    this.motion?.reset();this.edge=null;this.paused=!this.paused;this.paint();this.unheard=null;this.preview=null;this.feedback=''
    this.engine.flush();this.trial?.older?.flush();this.trial?.control?.engine.flush();this.trial?.sequenceEngine?.flush();this.trial?.shadow?.flush();this.audio.clear();this.flash=null;this.notify()
  }
  mark(msg){
    this.note=msg;clearTimeout(this.noteTimer)
    this.noteTimer=setTimeout(()=>{this.note='';this.notify()},2600)
    this.notify()
  }
  async list(){
    if(this.active)return
    const id=++this.scanId
    this.scanning=true;this.problem='';this.notify()
    try{
      const devices=(await navigator.mediaDevices.enumerateDevices()).filter(noInternal)
        .sort((a,b)=>Number(/2K USB Camera/i.test(b.label))-Number(/2K USB Camera/i.test(a.label)))
      if(id!==this.scanId||this.active)return
      this.devices=devices
      if(!devices.some(d=>d.deviceId===this.device))this.device=devices[0]?.deviceId||''
      if(!this.device)this.problem='未找到外接摄像头，连接后可重新扫描'
    }catch{this.problem='设备列表不可用，请检查相机权限'}
    this.scanning=false;this.notify()
  }
  async connect(a){
    const stream=await navigator.mediaDevices.getUserMedia({
      video:{deviceId:{exact:a.id},width:{ideal:1920,max:2560},height:{ideal:1080,max:1440},frameRate:{ideal:30}},audio:false})
    if(a!==this.active){stream.getTracks().forEach(t=>t.stop());return}
    a.stream=stream
    const track=stream.getVideoTracks()[0]
    if(!track||track.getSettings().deviceId!==a.id){this.stop('设备不符，已停止连接');return}
    if((track.getSettings().frameRate||30)<24&&track.applyConstraints){
      await track.applyConstraints({width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30}}).catch(()=>{})
      if(this.active!==a)return
    }
    track.onended=()=>{if(this.active===a)this.stop('USB 摄像头已断开')}
    this.video.srcObject=stream;await this.video.play()
    if(this.active!==a)return
    this.phase='live';a.start=a.seen=now();a.running=true
    this.fps=0;this.lastLatency=[];this.frames.start();this.motion=new MotionLane();this.reseat();this.runGpu();this.request(a)
  }
  start(){
    if(this.active||this.scanning||!this.device)return
    this.glBlocked=false;this.problem='';this.phase='loading';this.panel='';this.paused=false;this.notify()
    const a=this.active={id:this.device,last:-1,start:now(),count:0}
    a.timer=setInterval(()=>{
      if(!a.running){if(now()-a.start>22000)this.stop('连接超时，请重新连接摄像头');return}
      this.gpuMesh?.tick();this.pressure.tick()
      const wait=now()-a.seen
      if(wait>5200){this.stop('画面中断，请检查 USB 连接');return}
      if(wait>640&&this.live){this.reseat();this.stable=K.reasonText.gap;this.notify()}
    },200)
    const fail=()=>{if(this.active===a)this.stop('无法加载本机模型，请保持程序目录完整')}
    try{
      a.worker=new Worker('tracker.worker.js')
      a.worker.onerror=fail
      a.worker.onmessage=({data:d})=>{
        if(a!==this.active){d.view?.close();return}
        if(d.type==='pressure-crop'){this.pressure.crop(d);return}
        if(d.type==='error'){fail();return}
        if(d.type==='ready'){
          this.connect(a).catch(e=>{
            if(this.active!==a)return
            const errors={NotAllowedError:'未获得摄像头权限',NotReadableError:'摄像头被占用，请先停止其他程序的预览',NotFoundError:'未找到所选 USB 摄像头'}
            this.stop(errors[e.name]||'无法连接摄像头')
          })
          return
        }
        if(d.type==='gl-failed'){
          a.busy=false;a.queued?.bitmap.close();a.queued=null;this.glBlocked=true
          this.pressure.clear();this.stopOutput();this.countDrop('glFallback');this.notify();return
        }
        if(d.type==='gpu-encode-failed'){a.busy=false;this.gpuMesh?.fail();a.queued?.bitmap.close();a.queued=null;return}
        if(d.type!=='result'||!a.running){d.view?.close();return}
        for(const [name,ms] of Object.entries(d.timings||{}))this.motion?.stage(name,ms)
        a.busy=false
        if(a.queued){
          const packet=a.queued;a.queued=null
          if(now()-packet.t>130){packet.bitmap.close();this.countDrop('stale')}else this.push(a,packet)
        }
        if(d.epoch!==this.epoch){d.view?.close();this.countDrop('epoch');return}
        if(this.hidden){d.view?.close();delete d.view}
        if(d.jpeg){
          if(this.gpuStatus==='connected')this.frames.remember(d,this.gpuMesh?.job?.seq)
          else d.view?.close()
          this.gpuMesh?.submit(d,this.paperLock.board);return
        }
        if(this.gpuStatus!=='connected'){
          if(d.glBlocked)this.glBlocked=true
          this.tracked(d,d.delegate==='webgl'?'webgl':'cpu')
        }
        else d.view?.close()
      }
    }catch{fail()}
  }
  countDrop(reason){this.replayStats[reason]=(this.replayStats[reason]||0)+1}
  tracked(d,source){
    const a=this.active,t=now()
    if(!a?.running||d.epoch!==this.epoch||this.gpuStatus!=='connected'&&source==='gpu'){d.view?.close();return}
    if(t-d.t>300||d.t>t+30){d.view?.close();this.countDrop('stale');return}
    if(d.seq<=this.currentSequence||d.t<=this.lastAccepted){d.view?.close();this.countDrop('duplicate');return}
    if(source!==this.inputSource){
      this.engine.reset();this.trial?.older?.reset();this.trial?.control?.engine.reset();this.trial?.shadow?.reset();this.trial?.sequenceEngine?.reset();this.stopOutput()
      this.resetWords();this.audio.clear();this.edge=null;this.preview=null;this.focus=null
      this.pressure.clear();this.crops.clear();this.inputSource=source;this.countDrop('switches')
    }
    if(this.currentSequence&&d.seq>this.currentSequence+1)this.replayStats.skipped=(this.replayStats.skipped||0)+d.seq-this.currentSequence-1
    this.currentSequence=d.seq;this.lastAccepted=d.t;a.seen=t;a.count++
    if(t-a.start>=920){this.fps=+(1000*a.count/(t-a.start)).toFixed(1);a.start=t;a.count=0}
    this.motion?.stage('receive',t-d.t)
    this.frames.display(d,!this.hidden,t)
    this.motion?.stage('display',now()-t)
    this.accept(d.hands,d.t,d.tags,d)
  }
  push(a,packet){
    if(a.busy){if(a.queued)this.countDrop('replaced');a.queued?.bitmap.close();a.queued=packet}
    else{
      if(this.canCapture&&packet.epoch===this.epoch&&packet.revision===a.revision&&a.board===this.paperLock.board)
        this.crops.capture(packet,a.board)
      else if(this.crops.board)this.crops.clear()
      if(packet.timings)packet.timings.queue=now()-packet.enqueued
      packet.webgl=!!this.options.webgl&&!this.options.gpuMesh&&!this.glBlocked
      packet.matchPreview=!this.hidden
      packet.keyPitch=this.options.smart&&this.options.outline!==false&&this.options.pads&&packet.paper&&!packet.gpuActive&&
        !this.panel&&!this.course&&!this.training&&!this.paused&&a.board===this.paperLock.board?a.board?.pitch:0
      if(this.options.ink&&this.options.pads&&this.options.contactClock&&this.options.smart&&packet.paper&&a.board&&
        !packet.gpuActive&&!this.paused&&!this.panel&&!this.course&&!this.training&&a.board===this.paperLock.board){
        packet.ink=K.keys.filter(k=>k.id.length===1).map(k=>{
          const b=a.board,p=b.image(k.x,k.y),y=p.y*b.aspect
          return {id:k.id,pitch:b.pitch,x:b.flipX?1-p.x:p.x,y:b.flipY?1-y:y}
        })
      }
      packet.pressure=this.pressure.observing&&a.board===this.paperLock.board?this.pressure.session:0
      a.busy=true;a.worker.postMessage(packet,[packet.bitmap])
    }
  }
  request(a){
    a.frame=this.video.requestVideoFrameCallback(async (time,metadata)=>{
      if(this.active!==a)return
      this.request(a)
      if(a.grabbing){this.countDrop('busy');return}
      const t=this.frames.stamp(time,metadata)
      if(t===null){this.countDrop('duplicate');return}
      a.grabbing=true;a.last=t
      const seq=++this.captureSeq,epoch=this.epoch
      try{
        const started=now()
        const bitmap=await createImageBitmap(this.video)
        const copied=now()-started
        if(this.active!==a){bitmap.close();return}
        const gpuActive=!!(this.options.gpuMesh&&this.gpuMesh?.status==='connected')
        const board=this.options.paper?this.paperLock.board:null
        if(a.board!==board||a.version!==epoch||a.gpuActive!==gpuActive){
          a.version=epoch;a.board=board;a.gpuActive=gpuActive;a.revision=(a.revision||0)+1
          a.box=M.cameraBox(board)
        }
        const {flipX,flipY}=this.flips
        // Fork before the single-slot model queue can replace this bitmap.
        if(!this.paused&&!this.panel&&!this.course&&!this.training&&!this.trial?.physical&&epoch===this.epoch)
          this.motion?.submit(bitmap,t,seq,board)
        const enqueued=now()
        this.push(a,{bitmap,t,seq,enqueued,timings:{copy:copied,fork:enqueued-started-copied},box:a.box,revision:a.revision,orientation:{flipX,flipY},desk:true,
          low:false,paper:this.options.paper,epoch,gpuActive})
      }catch{if(this.active===a)this.stop('无法读取视频帧')}
      finally{a.grabbing=false}
    })
  }
  stop(error=''){
    this.pressure.enable(false);this.crops.clear();this.spotPictures=false
    const a=this.active;this.active=null
    if(a){
      if(a.frame!=null)this.video.cancelVideoFrameCallback(a.frame)
      clearInterval(a.timer);a.queued?.bitmap.close()
      a.stream?.getTracks().forEach(t=>{t.onended=null;t.stop()});a.worker?.terminate()
    }
    this.gpuMesh?.setEnabled(false);this.inputSource='cpu';this.audio.stop();this.video.pause();this.video.srcObject=null
    this.holdCourse()
    this.course=null;this.tiltTrail=[];this.trial=null;this.recordTrial=false;this.lastTrialLog=null;this.training=null;this.phase='idle';this.paused=false;this.hidden=false;this.problem=error;this.meter={level:0,hit:false}
    this.reseat();this.notify()
  }
  paint(){
    if(!this.canvas)return
    const ready=this.frames.sequence===this.currentSequence&&this.currentSequence>0
    draw(this.canvas,ready?this.frames.canvas:this.video,ready?this.live:null,this.options,this.flash,this.course?{id:this.course.cue}:this.training,this.hidden)
    plot(this.layer,this.live,this.flash,this.paused)
  }
  accept(raw,t,tags,packet={}){
    const paper=this.options.paper,aspect=this.video.videoWidth/this.video.videoHeight
    const old=this.paperLock.board
    const fixed=paper?this.paperLock.tick(tags,t,aspect,this.options.contactClock&&!raw.length&&!this.paused&&
      !this.trial&&!this.training&&!this.course&&!this.panel&&!this.engine.queue.items.length):undefined
    if(paper&&tags)this.paperMarks=tags
    if(paper&&old!==fixed){this.motion?.reset();this.lastContact=null;this.pressure.clear();this.crops.clear();this.stopOutput();this.resetWords();this.edge=null;this.unheard=null;this.feedback='';this.flash=null;this.audio.clear();this.preview=null}
    const round5=v=>v
    const source=this.inputSource||'cpu'
    const {flipX,flipY}=this.flips
    if(flipX||flipY)for(const h of raw)for(const points of [h.points,h.world||[]])for(const p of points){
      if(flipX)p.x=(points===h.points?1:0)-p.x
      if(flipY)p.y=(points===h.points?1:0)-p.y
    }
    const flow=paper&&fixed&&!this.paused&&!this.panel&&!this.training&&!this.course&&!this.trial?.physical?
      this.motion?.measure(raw,t,packet.seq,fixed):null
    const recFrame=this.trial?.active&&this.trial.recording&&this.trial.frames.length<3600?{
      t,seq:this.currentSequence,source,epoch:this.epoch,received:now(),
      ...(flow?.some(g=>g.some(Boolean))?{flow}:{}),
      tags:tags?tags.map(tg=>tg?{id:tg.id,x:round5(tg.x),y:round5(tg.y)}:null):null,
      hands:raw.map(h=>({
        points:h.points.map(p=>[round5(p.x),round5(p.y),round5(p.z||0)]),
        world:h.world?h.world.map(p=>[round5(p.x),round5(p.y),round5(p.z||0)]):undefined,
        clipped:h.clipped?h.clipped.slice():undefined,
        score:h.score,gpu:!!h.gpu,side:h.side,shadow:h.shadow,depth:h.depth,pads:h.pads,energy:h.energy,outline:h.outline,print:h.print
      }))
    }:null
    const mic=this.meter=this.audio.read()
    this.lastNoise??=-Infinity
    for(const k of mic.knocks)if(k>(this.lastNoise||0)){this.knockCount++;this.lastNoise=k}
    if(recFrame){
      recFrame.knocks=mic.knocks.slice()
    }
    const aux={
      source,flow,profile:this.personal(fixed,source),
      lens:this.useLens&&!this.course?this.lens:null,
      meshPad:null,
      pad:paper&&(this.options.pads||this.course?.pad)?{
        model:this.course?.pad?this.course.model:this.padModel,
        strength:this.options.padStrength
      }:null,
      paper:fixed,training:!!this.training,audio:this.mic==='on',knocks:mic.knocks,paused:this.outState==='arming'||!!this.course||this.paused||!!this.panel||!!this.training?.pair&&(!this.training.id||this.training.complete||this.training.retry)||!!this.trial&&(!this.trial.active||this.trial.physical)||this.composing||this.mic==='starting',
      prefix:this.trial?this.trial.actual:this.training?'':this.ed.text.slice(Math.max(0,this.ed.start-20),this.ed.start)
    }
    const q=this.trial
    // Experimental models only score a second lane. Ordinary input always
    // receives the same unmodified RTMPose landmarks as the V2.1 comparator.
    const experiment=raw
    if(source==='gpu')raw=raw.map(h=>({...h,depth:undefined,pads:undefined}))
    const decisionStart=now()
    const result=this.live=this.engine.update(raw,t,aspect,aux)
    this.motion?.stage('decision',now()-decisionStart)
    this.motion?.stage('total',now()-t)
    const recent=result.events.at(-1)||result.pendingKeys.at(-1)
    if(recent)this.lastContact={id:recent.id,point:recent.point,choices:recent.candidates.slice(0,3),index:recent.index,pending:!result.events.length}
    if(this.outState==='bound'){
      if(!result.board)this.stopOutput()
      if(result.hands.some(h=>h&&h.active))this.handsLastSeen=t
      else if(t-(this.handsLastSeen??this.outStarted)>320)this.stopOutput()
    }
    this.appliedLens=result.lensActive?aux.lens:null
    this.lensMismatch=!!(fixed&&this.lens&&this.useLens&&!T.matches(this.lens.view,fixed))
    const lesson=this.course
    if(lesson&&!this.paused&&!this.panel){
      lesson.feed(lesson.pad?result.hands:result.hands[lesson.index<5?0:1],fixed,t)
      const tip=lesson.tip
      if(tip&&tip.raw.t===t){
        this.tiltTrail.push(tip)
        while(this.tiltTrail.length&&(t-this.tiltTrail[0].raw.t>820||this.tiltTrail.length>45))this.tiltTrail.shift()
        if(tip.corrected)result.markers[lesson.index]={index:lesson.index,x:tip.corrected.x,y:tip.corrected.y,id:T.idAt(tip.corrected)}
      }else if(!tip)this.tiltTrail=[]
    }
    if(q?.active&&q.physical&&q.clock?.open){
      if(document.hasFocus()&&!document.hidden&&document.activeElement?.id==='physicalPad'&&!this.panel&&!this.paused)
        q.clock.feed(result.hands,t,mic.knocks)
      else this.resetPhysical()
    }
    if(q?.active&&q.older){
      const previous=q.older.update(raw,t,aspect,{...aux,profile:null,meshPad:null,prefix:q.oldText})
      if(q.control){
        const g=q.control
        const v=g.engine.update(raw,t,aspect,{...aux,prefix:g.text})
        g.events.push(...v.events);g.text+=v.events.map(e=>K.trialCode(e.id)).join('')
      }
      if(q.sequenceEngine){
        const v=q.sequenceEngine.update(raw,t,aspect,{...aux,prefix:q.sequenceText,timeModel:q.timeModel})
        q.sequenceEvents.push(...v.events)
        q.sequenceText+=v.events.map(e=>K.trialCode(e.id)).join('')
        if(recFrame)recFrame.temporal=v.events.map(e=>e.id)
      }
      if(q.shadow){
        const replay=q.variant==='plain'?experiment.map(h=>({...h,outline:undefined})):experiment
        const shadow=q.shadow.update(replay,t,aspect,{...aux,prefix:q.shadowText,
          meshPad:q.variant==='mesh'?(n,i,ts)=>this.gpuMesh.padFor(n,i,ts):null})
        q.shadowText+=shadow.events.map(e=>K.trialCode(e.id)).join('')
        if(q.variant==='plain'?experiment.some(h=>h.outline?.some(Boolean)):packet.depthMatched||experiment.some(h=>h.pads?.some(Boolean)))q.matchedFrames++
        if(recFrame){recFrame.variant=q.variant;recFrame.extra=shadow.events.map(e=>e.id)}
      }
      q.framesSeen=(q.framesSeen||0)+1
      this.receiveTrial(result,previous,t,source,fixed,recFrame,mic.knocks.length)
    }else if(!q&&!this.training&&!this.course){
      this.weakTaps=this.weakTaps.concat(result.weak).filter(w=>w.t>=t-3500).slice(-12)
    }
    // Keep the text hint in sync with the highlighted preview keycap,
    // with only a short debounce to prevent single-frame flicker.
    const focus=result.focus
    if(focus&&(!this.preview||this.preview.id!==focus.id&&t-this.preview.t>180||this.preview.id===focus.id))this.preview=focus
    if(this.preview&&(!focus&&t-this.preview.t>320||result.events.length||!result.hands[this.preview.index<5?0:1]||
      this.preview.index===aux.lens?.index&&(result.tilt?.air||result.tilt?.waiting)))this.preview=null
    if(this.course||this.lastNoise>=t-430||result.events.length||result.rejected.length||this.paused||this.panel||this.mic!=='on')this.unheard=null
    else if(this.unheard&&t-this.unheard.t>=330){
      if(!this.feedback&&this.lastNoise<this.unheard.t-160){
        this.feedback='看到'+K.fingerName(this.unheard.index)+'动作，没听到对应的敲击声';this.feedbackAt=now()
      }
      this.unheard=null
    }else if(focus&&focus.m>.22&&!this.unheard&&!this.feedback)this.unheard=focus
    if(!result.board){this.edge=null;this.stopOutput()}
    if(this.pressure.observing){
      for(const e of result.events)this.pressure.capture(e)
      for(const e of result.pendingKeys)this.pressure.capture(e,true)
    }
    for(const e of result.events){
      if(this.training)this.learn(e)
      else this.press(e.id,e)
    }
    for(const reason of result.rejected){
      this.ignored++
      this.feedback=K.reasonText[reason];this.feedbackAt=now()
      let detail=this.feedback
      if(reason==='boundary'){
        const record=result.pendingKeys.shift()
        if(this.trial?.active&&!this.trial.physical)this.trial.blocked++
        if(record){
          const choices=record.candidates.filter((k,i)=>i<2||k.d-record.candidates[0].d<.12).slice(0,3).map(k=>k.id)
          if(record.unsettled)this.feedback='落点未稳，请选 F 或 G，也可跳过'
          detail=choices.map(title).join(' / ')+' · '+K.fingerName(record.index)+(record.unsettled?' · 落点未稳':' · 边界未输入')
          if(this.outState==='off'&&!this.trial&&!this.training&&choices.length>1&&(!result.events.length||record.t>result.events.at(-1).t)){
            this.edge={choices,record:this.tagStroke(record)};this.ed.last=null;this.note=''
            this.takeSpot(this.edge.record,choices)
          }
        }
      }
      if(this.outState==='off')this.history('—',detail,'rejected')
    }
    if(q?.active&&!q.physical&&(q.actual.length>=200||q.oldText.length>=200||q.decisions.length>6000))this.testEnd(true)
    const codes=result.sides.map(s=>s.reason)
    const ready=codes.filter(q=>q==='ready').length
    const why=['rotate','move','waiting','partial','align'].find(q=>codes.includes(q))
    const board=result.board
    result.tags=this.paperMarks
    this.outside=!!board&&K.keys.some(k=>{
      if(k.id.length!==1)return false
      const p=K.toImage(board,k.x,k.y)
      return p.x<0||p.x>1||p.y<0||p.y*aspect>1
    })
    const msg=ready===2?'双手已定位':board&&ready===1?(codes[0]==='ready'?'左手':'右手')+'已定位':K.reasonText[why]||K.reasonText.waiting
    if(paper){
      this.stable=board?'纸张已定位':this.paperLock.reason==='angle'?'请横放整张纸，稍微抬高镜头':
        this.paperLock.count===4?'保持纸张不动，正在定位':'请让四个黑框完整入镜'
    }else{
      if(this.pending!==msg){this.pending=msg;this.since=t}
      if(!this.stable||t-this.since>390||(!board&&this.stable.includes("已定位")))this.stable=msg
    }
    if(now()-this.feedbackAt>2100)this.feedback=''
    this.paint()
    if(!this.updated||t-this.updated>62||result.events.length||result.rejected.length){this.updated=t;this.notify()}
  }
  history(key,detail,type='ok'){
    this.log.unshift({key,detail,type,time:new Date().toLocaleTimeString('zh-CN',{hour12:false})})
    this.log.length=Math.min(this.log.length,30)
  }
  sync(){
    const b=this.box,e=this.ed
    if(b.value!==e.text)b.value=e.text
    b.setSelectionRange(e.start,e.end)
    if(e.end===e.text.length)b.scrollTop=b.scrollHeight
    this.notify()
  }
  selection(){
    if(!this.box||this.box.value!==this.ed.text)return
    if(this.ed.start!==this.box.selectionStart||this.ed.end!==this.box.selectionEnd)this.resetWords()
    this.ed.select(this.box.selectionStart,this.box.selectionEnd)
  }
  external(){
    this.resetWords();this.edge=null
    const b=this.box
    this.ed.external(b.value,b.selectionStart,b.selectionEnd)
    this.notify()
  }
  get padStatus(){
    if(!this.options.paper||this.phase!=='live'||this.training||this.course)return ''
    const kind=this.options.pads?'指腹':'指尖',personal=this.personal(this.live?.board)
    if(personal&&this.options.smart&&this.live?.personalActive)
      return kind+' · 个人落点生效 · '+window.DeskPrecision.count(personal)+' 个样本'
    if(personal&&!this.options.smart)return kind+' · 个人样本已暂停'
    if(this.live?.board&&this.people.length&&!personal)return kind+' · 通用估计（机位或设置不同）'
    if(!this.options.pads)return '指尖模式'
    if(this.padDraft)return '指腹校准待继续'
    if(!this.live?.board)return '指腹 · 等待定位'
    if(!this.padModel){
      const pose=this.live?.pose
      return pose&&pose.weight>.2?'指腹定位中 · 仰角 '+Math.round(pose.elevationDeg)+'° · 通用估计':'指腹定位中 · 通用估计'
    }
    if(this.live.padMoved)return '个人指腹 · 已按纸张新位置重投影'
    if(!T.matches(this.padModel.view,this.live.board))return '视角差异较大 · 通用指腹'
    const n=this.padModel.entries.filter(Boolean).length
    const state=this.writing?'保存中':this.writeError?'保存失败':this.padModel===this.savedPad?'已保存':'仅本次'
    return '个人指腹 '+n+' / 10 · '+state
  }
  openPads(){
    if(!this.active?.running||!this.options.paper||this.writing||!this.live?.board||this.training||this.course||this.trial)return
    this.open('');this.feedback='';this.note='';this.flash=null;this.paused=false
    const same=T.matches(this.padModel?.view,this.live.board)
    this.course=this.padDraft||new P.Course(K,T,this.live.board,same?this.padModel:null,this.options.padStrength)
    if(!this.padDraft&&same)this.course.review()
    this.padDraft=null
    this.paint();this.notify()
  }
  padAction(action,j){
    const q=this.course
    if(!q?.pad)return
    if(action==='review')q.review()
    else if(action==='restart'&&this.live?.board)this.course=new P.Course(K,T,this.live.board,null,this.options.padStrength)
    else if(!this.paused&&T.matches(q.sig,this.live?.board)){
      if(action==='run')q.start()
      if(action==='tap'&&Number.isInteger(j)&&j>=0&&j<10)q.retry(j)
      if(action==='row'&&Number.isInteger(j)&&j>=0&&j<10)q.retryRow(j)
    }
    this.paint();this.notify()
  }
  exitPads(action){
    const q=this.course
    if(!q?.pad)return
    const apply=action==='save'||action==='session'
    if(apply){
      if(!this.canActivate)return
      this.padModel=q.model
      if(q.scale!==this.options.padStrength/100)this.options={...this.options,padStrength:Math.round(q.scale*100)}
      if(!this.options.pads){
        const old=this.offsets;this.offsets=this.altPaper;this.altPaper=old
        this.options={...this.options,pads:true}
        this.engine.configure(this.options,this.offsets)
      }
      this.ed.last=null;this.dirty=true;this.writeError=false
    }
    if(action==='hold')this.holdCourse()
    else this.padDraft=null
    this.course=null;this.flash=null;this.preview=null;this.edge=null;this.unheard=null
    this.engine.flush();this.audio.clear()
    if(action==='save')this.save()
    else this.mark(apply?'指腹校准仅本次启用':this.padDraft?'进度留在本窗口，点「继续指腹校准」恢复':'原设置保持不变')
    this.paint();this.notify()
  }
  holdCourse(){
    const q=this.course
    if(q?.pad){
      if(q.status!=='intro'){q.interrupt('已保留进度');this.padDraft=q}
      return
    }
    if(q&&q.status!=='intro'){
      q.interrupt('请放稳食指，继续本组')
      this.savedCourse=q
    }
  }
  openCourse(){
    if(!this.active?.running||!this.options.paper||this.training||this.trial||this.writing)return
    if(!this.savedCourse){
      if(this.lens&&!this.useLens){this.open('options');return}
      return this.beginCourse()
    }
    this.open('');this.paused=false;this.feedback='';this.flash=null;this.note=''
    this.course=this.savedCourse;this.savedCourse=null;this.tiltTrail=[]
    this.paint();this.notify()
  }
  beginCourse(index=this.lens?.index||1,pace=1800,reps=12){
    if(!this.active?.running||!this.options.paper||this.training||this.trial)return
    this.open('');this.feedback='';this.flash=null;this.note='';this.tiltTrail=[]
    this.course=new T.Course(index,pace,reps);this.paused=false;this.paint();this.notify()
  }
  beginRhythm(){
    if(!this.active?.running||!this.options.paper||!this.useLens||!this.lens||this.paused||this.writing||
      this.training||this.trial||this.course||this.savedCourse||!T.matches(this.lens.view,this.live?.board))return
    this.open('');this.feedback='';this.flash=null;this.note='';this.tiltTrail=[]
    this.course=new Rhythm(T,K,this.lens,this.options,this.offsets)
    this.paint();this.notify()
  }
  courseAction(action){
    const q=this.course
    if(!q)return
    this.tiltTrail=[]
    if(action==='restart'){this.beginCourse(q.index,q.pace,q.reps);return}
    if(action==='addF'||action==='addG'){
      if(this.paused||!T.matches(q.sig,this.live?.board))return
      q.addSamples(action==='addF'?0:1)
    }
    if(action==='skip'&&q.rhythm)q.skip()
    if(action==='start')q.start()
    if(action==='undo')q.undo()
    if(action==='slow')q.pace=2600
    if(action==='redo'||action==='slow')q.redo()
    this.engine.flush();this.audio.clear();this.paint();this.notify()
  }
  exitCourse(action){
    const q=this.course
    if(q?.pad)return this.exitPads(action)
    if(!q||!['save','session','hold','discard'].includes(action))return
    const apply=action==='save'||action==='session'
    if(apply){
      const lens=T.clean(q.model)
      if(!this.canActivate||!lens)return
      this.lens=lens;this.useLens=true;this.recentPair=['f','g'];this.dirty=true;this.writeError=false;this.profileError=false
      this.ed.last=null;this.feedback='';this.lensMismatch=false
      this.storage='F/G 补偿仅本次启用，保存后下次自动载入'
    }
    if(action==='hold')this.holdCourse()
    else this.savedCourse=null
    this.course=null;this.tiltTrail=[];this.engine.flush();this.audio.clear();this.appliedLens=null
    this.flash=null;this.preview=null;this.unheard=null
    if(action==='save'){this.mark('F/G 补偿已启用，正在保存');this.save()}
    else if(action==='session')this.mark(this.storage)
    else if(this.savedCourse)this.mark('进度留在本次窗口，新训练尚未启用')
    else if(action==='discard')this.mark('本次训练已放弃，原设置不变')
    this.paint();this.notify()
  }
  toggleLens(){
    if(!this.lens||this.course||this.trial||this.training)return
    this.useLens=!this.useLens;this.dirty=true;this.storage='';this.appliedLens=null
    this.engine.flush();this.audio.clear();this.edge=null;this.preview=null
    this.mark(this.useLens?'已启用斜拍补偿':'已关闭斜拍补偿');this.notify()
  }
  setRecordTrial(enabled){
    this.recordTrial=!!enabled&&!!this.trial?.active&&!this.trial.physical&&!this.trial.actual.length&&!this.trial.blocked;this.logNotice=''
    if(this.trial?.active&&!this.trial.physical&&!this.trial.actual.length&&!this.trial.blocked){
      this.trial.recording=!this.trial.physical&&this.recordTrial
      this.trial.frames=[]
      this.trial.captureStart=this.recordTrial?now():null
      if(this.recordTrial){
        this.engine.flush();this.trial.older?.flush();this.trial.shadow?.flush();this.trial.sequenceEngine?.flush()
        this.audio.clear();this.trial.decisions=[];this.trial.weak=[];this.trial.first=null;this.trial.oldEvents=[];this.trial.oldText='';this.trial.oldBlocked=0
        this.trial.sensors=null;this.trial.sequenceText='';this.trial.sequenceEvents=[];this.trial.shadowText='';this.trial.framesSeen=0;this.trial.matchedFrames=0
        const control=this.trial.control
        if(control){control.engine.flush();control.text='';control.events=[]}
        this.trial.started=now();this.trial.initialStats={...this.replayStats}
      }
    }
    this.notify()
  }
  saveTrialLog(payload){
    try{
      const json=JSON.stringify(payload)
      this.lastTrialLog=json
      if(this.files){this.files.postMessage('log:write:'+json);return}
      const name='trial-browser-'+Date.now()+'.json'
      this.logNotice='已记录 '+payload.frames.length+' 帧关节数据（浏览器模式可点导出）'
      if(this.trial)this.trial.savedLog=name
    }catch{this.logNotice='关节日志序列化失败'}
  }
  downloadTrialLog(){
    if(!this.lastTrialLog)return
    const blob=new Blob([this.lastTrialLog],{type:'application/json'})
    const url=URL.createObjectURL(blob)
    const a=document.createElement('a')
    a.href=url;a.download='desktouch-trial-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json'
    a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)
  }
  chooseEdge(id){
    if(!this.edge?.choices.includes(id)||this.trial||this.training||this.composing)return
    const learned=this.teachChoice(this.edge.record,id)
    this.press(id);this.lastKey={id,detail:'手动补入'}
    this.history(title(id),learned?'边界键 · 已学习落点':'边界键 · 手动补入')
    if(learned)this.mark('已补入并学习，保存后下次可用')
    this.notify()
  }
  press(id,event){
    if(this.course)return
    this.edge=null
    if(this.trial){
      if(event)this.measure(event)
      return
    }
    if(this.training&&!event){this.pickTarget(id);return}
    if(this.composing)return
    if(this.outState!=='off'){this.sendKey(id,event);return}
    this.selection()
    this.composeWord(id,event)
    this.ed.key(id,this.tagStroke(event))
    this.takeSpot(this.ed.last?.event)
    this.feedback='';this.note=''
    this.unheard=null;this.preview=null
    this.flash={id,index:event?.index,point:event?.padPoint,at:now()}
    clearTimeout(this.timer)
    this.timer=setTimeout(()=>{this.flash=null;this.paint();this.notify()},290)
    if(event){
      this.accepted++
      const detail=K.fingerName(event.index)+(event.padPoint?' · 指腹':'')+' · '+(event.method==='compensated'?'斜拍补偿'+(event.delay?' · 等待落稳 '+Math.round(event.delay)+' ms':''):event.source==='sound'?'声音与动作':'视觉动作')
      this.history(title(id),detail)
      this.lastKey={id,detail,event}
      this.lastLatency.push(now()-(event.signalTime??event.t));if(this.lastLatency.length>150)this.lastLatency.shift()
    }else this.lastKey={id,detail:'屏幕按键'}
    this.sync();this.paint()
  }
  chooseWord(word){
    const d=this.lastDecoded
    if(!d||!word||!this.wordSuggestions.includes(word)||this.ed.start!==this.ed.end||this.ed.start!==d.at+d.len+1)return
    this.cancelRemote?.()
    const cur=this.ed.text.slice(d.at,d.at+d.len)
    if(cur!==d.to)return
    let styled=word
    if(d.from===d.from.toUpperCase()&&d.from.length>1)styled=word.toUpperCase()
    else if(d.from[0]&&d.from[0]===d.from[0].toUpperCase())styled=word[0].toUpperCase()+word.slice(1)
    const end=this.ed.start
    this.ed.select(d.at,d.at+d.len)
    this.ed.replace(styled,true)
    this.ed.select(end+(styled.length-d.len))
    this.lastDecoded={...d,len:styled.length,to:styled}
    this.wordSuggestions=[cur,...this.wordSuggestions.filter(w=>w!==word)].slice(0,3)
    this.sync();this.mark('已替换为 '+styled)
  }
  correct(id){
    this.resetWords()
    const event=this.ed.correct(id)
    if(!event)return
    const learned=this.teachChoice(event,id)
    const taught=!event.anchor?.paper&&!this.options.paper&&K.teach(this.offsets,event.anchor,event.point,id,.8)
    if(taught){this.offsets=taught;this.engine.offsets=taught;this.dirty=true;this.storage=''}
    this.lastKey={id,detail:'手动纠正'}
    this.history(title(id),'已将 '+title(event.id)+' 改为 '+title(id))
    this.sync();this.mark(learned||taught?'已修正并学习，保存后下次可用':'已修正本次输入')
  }
  clear(){
    this.resetWords();this.edge=null
    if(this.ed.text){this.ed.select(0,this.ed.text.length);this.ed.replace('');this.sync()}
    this.lastKey=null;this.log=[];this.accepted=0;this.ignored=0;this.knockCount=0
    this.notify()
  }
  async copy(){
    if(!this.ed.text)return
    try{await navigator.clipboard.writeText(this.ed.text);this.mark('已复制')}
    catch{
      const a=this.ed.start,b=this.ed.end
      this.box.focus();this.box.select()
      const success=document.execCommand('copy')
      if(success)this.box.setSelectionRange(a,b)
      this.mark(success?'已复制':'内容已选中，请按 Ctrl+C')
    }
  }
  beginPair(ids=[]){
    if(this.course||this.trial||!this.active?.running||this.writing)return
    this.stopOutput?.();this.pressure.clear();this.crops.clear();this.cancelRemote?.()
    this.resetWords();this.ed.last=null;this.preview=null;this.flash=null
    this.open('');this.paused=false;this.feedback=''
    this.training={pair:true,ids:[],id:'',taken:0,staged:{...this.offsets},groups:[[],[]],strokes:[[],[]],step:0,delay:0}
    for(const id of ids.slice(0,2))this.pickTarget(id)
    this.notify()
  }
  pairKey(id){
    const q=this.training
    if(id.length!==1||!K.byId[id]||K.byId[id].y===2){q.message='请选择字母、数字或标点';this.notify();return}
    if(q.ids.length===2){q.message='已经选好两个键，点重选可更换';this.notify();return}
    if(q.ids.length===1&&!K.neighbours(q.ids[0],id)){
      q.message='请选择紧邻 '+title(q.ids[0])+' 的另一个键';this.notify();return
    }
    q.ids.push(id);q.message=''
    if(q.ids.length===2){
      q.id=q.ids[0];q.delay=now()+300;this.engine.flush();this.trial?.older?.flush();this.trial?.control?.engine.flush();this.audio.clear()
    }
    this.notify()
  }
  samePairView(q,board){
    return !!board?.paper&&window.DeskPrecision.matches(q.signature,board,this.inputSource,this.strength)&&
      q.camera===this.cameraKey&&q.shape===this.shape(board)&&q.epoch===this.epoch
  }
  samplePair(e){
    const q=this.training
    if(!q.id||q.retry||q.complete||now()<q.delay)return
    const k=K.byId[q.id]
    if(e.index%5===0||Math.max(Math.abs(e.point.x-k.x),Math.abs(e.point.y-k.y))>.78){
      q.message='请敲 '+title(q.id)+' 的中心，过远的落点已跳过';return
    }
    if(this.options.paper){
      if(!q.signature){
        q.signature=window.DeskPrecision.empty(e.anchor,this.inputSource,this.strength)
        q.epoch=this.epoch;q.shape=this.shape(e.anchor);q.camera=this.cameraKey
      }
      if(!this.samePairView(q,e.anchor)){
        q.retry=true;q.message='机位或追踪方式已变，请重新采集这组';this.feedback='';return
      }
      q.strokes[q.step].push({index:e.index,point:{x:e.point.x,y:e.point.y}})
    }
    this.feedback='';q.message='';q.groups[q.step].push(e.point)
    q.taken=q.groups[q.step].length;q.delay=now()+175
    if(q.taken<3)return
    this.engine.flush();this.trial?.older?.flush();this.trial?.control?.engine.flush();this.audio.clear()
    if(q.step===0){q.step=1;q.id=q.ids[1];q.taken=0;q.delay=now()+370;return}
    if(q.signature){
      q.previous=this.personal(e.anchor)
      const fitted=window.DeskPractice.pinPair(q.ids,q.strokes,q.previous,e.anchor,this.inputSource,this.strength,this.offsets)
      if(fitted.error){q.retry=true;q.message=fitted.error;return}
      q.fitted=fitted;q.learned=2;q.complete=true
      q.turnOff=!!(this.lens&&this.useLens&&T.matches(this.lens.view,e.anchor)&&fitted.fingers.includes(this.lens.index))
      q.message='保留 '+fitted.accepted+' / 6 个落点 · 两组相距 '+fitted.gap.toFixed(2)+' 键距。'+
        (q.turnOff?'应用将停用旧斜拍补偿。':'')+(!this.options.smart?'应用将启用本视角样本。':'')
      return
    }
    const fitted=K.trainPair(this.offsets,q.ids,q.groups)
    if(fitted.error){q.retry=true;q.message=fitted.error;return}
    q.learned=2;q.staged=fitted.offsets;q.complete=true
    q.message='六次敲击已采集，应用后可试打这两个键。'
  }
  beginTraining(){
    if(this.course||!this.active?.running)return
    this.training={staged:{...this.offsets},order:[...defaults],idx:0,id:defaults[0],taken:0,learned:0,delay:0}
    this.open('');this.paused=false;this.feedback='';this.notify()
  }
  pickTarget(id){
    if(this.training?.pair){if(!this.training.complete&&!this.training.retry)this.pairKey(id);return}
    if(K.byId[id]?.y===2||id.length!==1){this.mark('请选择字母、数字或标点键');return}
    const q=this.training;q.id=id;q.taken=0;q.partial=null;q.message='';this.feedback='';q.single=true;q.delay=now()+400
    this.engine.flush();this.trial?.older?.flush();this.trial?.control?.engine.flush();this.audio.clear();this.notify()
  }
  advance(){
    const q=this.training
    if(q.single){q.single=false}else q.idx++
    if(q.idx>=q.order.length){this.endTraining(true);return}
    q.id=q.order[q.idx];q.taken=0;q.partial=null;this.feedback='';q.delay=now()+430;q.message=''
    this.engine.flush();this.trial?.older?.flush();this.trial?.control?.engine.flush();this.audio.clear();this.notify()
  }
  learn(e){
    if(this.training?.pair){this.samplePair(e);return}
    const q=this.training,k=K.byId[q.id]
    if(now()<q.delay)return
    if(k.hand!==Math.floor(e.index/5)||e.index%5===0){q.message='请用'+(k.hand?'右手':'左手')+'敲击 '+title(q.id);return}
    const next=K.teach(q.partial||q.staged,e.anchor,e.point,q.id)
    if(!next){q.message='落点离 '+title(q.id)+' 较远，请对照预览再试';return}
    this.feedback='';q.partial=next;q.taken++;q.message='已采集一次，再敲一次';q.delay=now()+190
    if(q.taken>=2){q.staged=next;q.learned++;this.advance()}
  }
  endTraining(apply){
    if(!this.training)return
    if(apply&&!this.training.learned)this.mark('没有完成两次敲击的键，已保留原配置')
    if(apply&&this.training.learned){
      const q=this.training
      if(q.fitted){
        const board=this.live?.board
        if(!this.samePairView(q,board)||q.previous!==this.personal(board)){
          q.complete=false;q.retry=true;q.message='机位或设置已变，未应用。请重新采集这组';this.feedback='';this.notify();return
        }
        this.rememberModel(q.previous,q.fitted.profile,board)
        if(q.turnOff){this.useLens=false;this.appliedLens=null}
        if(!this.options.smart)this.set('smart',true)
      }else{
        this.offsets=q.staged;this.engine.offsets=this.offsets
      }
      if(q.pair)this.recentPair=q.ids.slice()
      this.dirty=true;this.storage=''
      this.mark(this.training.pair?'已应用两键。点试打对比可做邻键专测，满意后点保存。':'已应用个人键位，可在设置中保存')
    }
    this.training=null;this.feedback='';this.engine.flush();this.trial?.older?.flush();this.trial?.control?.engine.flush();this.audio.clear();this.notify()
  }
}
