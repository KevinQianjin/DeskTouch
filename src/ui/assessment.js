// Measurement state lives only inside an explicit trial. No document-level
// physical keyboard hook. The focusable test pad owns its own events.
const Timeline=window.DeskTemporal,K=window.DeskKeys, A=window.DeskPractice, P=window.DeskPrecision, W=window.DeskWords
const now=()=>performance.now()
const clone=v=>JSON.parse(JSON.stringify(v))
const displayChar=e=>A.code(e.id)
const speed=(n,ms)=>n*60000/Math.max(1,ms)
const shapeOf=p=>/^(?:[0-9a-f]{8}|tip|default)$/.test(p?.shape)?p.shape:'default'
const readProfile=p=>p&&typeof p.camera==='string'&&p.camera.length<200?P.clean(p.model):null
export class Assessment {
  constructor(){
    this.people=[];this.ledger=[];this.session=Date.now();this.weakTaps=[]
    this.inputSource='cpu';this.replayStats={};this.lastLatency=[]
    this.inputMode='english';this.resetPhysical()
  }
  get strength(){return this.options.pads?this.options.padStrength:0}
  get cameraKey(){
    // WebView's InPrivate device IDs rotate between launches. Keep the
    // camera name plus identical-name ordinal, never a device ID or serial.
    const id=this.active?.id||this.device,dev=this.devices.find(v=>v.deviceId===id)
    if(!dev?.label)return 'local'
    const label=dev.label.trim().slice(0,175)
    return label+'#'+this.devices.filter(v=>v.label===dev.label).indexOf(dev)
  }
  shape(board){
    if(!this.options.pads)return 'tip'
    if(!this.padModel||!window.DeskTilt.matches(this.padModel.view,board)&&!window.DeskPulse?.transfer(this.padModel.view,board))return 'default'
    return A.cohort(window.DeskPads.clean(this.padModel)?.entries||[])
  }
  personal(board,source=this.inputSource){
    if(!board?.paper||!this.people.length)return null
    const camera=this.cameraKey,shape=this.shape(board)
    return this.people.findLast(v=>v.camera===camera&&shapeOf(v)===shape&&P.matches(v.model,board,source,this.strength))?.model||null
  }
  rememberModel(previous,profile,board){
    this.people=this.people.filter(v=>v.model!==previous).concat({camera:this.cameraKey,shape:this.shape(board),model:profile}).slice(-5)
    this.dirty=true;this.storage=''
  }
  tagStroke(event){
    if(!event?.anchor?.paper)return event
    const setup=A.cohort([this.cameraKey,this.inputSource,this.strength,this.shape(event.anchor)])
    return {...event,setup}
  }
  teachChoice(event,key){
    const board=this.live?.board
    if(!this.options.smart||!event?.setup||!board?.paper||event.anchor!==board||event.method==='compensated'||
      !event.candidates?.slice(0,4).some(v=>v.id===key)||event.setup!==this.tagStroke(event).setup)return false
    const previous=this.personal(board)
    const {profile,learned}=A.apply([{event,key,checked:true}],previous,board,this.inputSource,this.strength)
    if(!learned||!profile)return false
    this.rememberModel(previous,profile,board)
    return true
  }
  readV3(data){
    this.people= Array.isArray(data.people)?data.people.slice(-5).map(v=>({camera:v?.camera,shape:shapeOf(v),model:readProfile(v)})).filter(v=>v.model):[]
    this.ledger=A.cleanRows(data.reports)
    this.inputMode=data.inputMode==='pinyin'?'pinyin':data.inputMode==='literal'?'literal':'english'
    this.depthMode=['d405','depth','mesh'].includes(data.depthMode)?data.depthMode:'gpu'
  }
  writeV3(data){
    data.people=this.people.map(p=>({camera:p.camera,shape:shapeOf(p),model:P.clean(p.model)})).filter(v=>!!v.model)
    data.reports=A.cleanRows(this.ledger)
    data.inputMode=this.inputMode;data.depthMode=this.depthMode||'gpu'
  }
  teachPractice(){
    const q=this.trial
    if(!q||q.active||q.learned||q.interrupted||q.physical||!q.proposed?.length||q.mixed||!q.board||q.camera!==this.cameraKey||
       q.strength!==this.strength||q.shape!==this.shape(q.board)||this.inputSource!==q.source)return
    const previous=this.personal(q.board,q.source)
    const {profile,learned}=A.apply(q.proposed,previous,q.board,q.source,q.strength)
    if(!learned||!profile){this.mark('没有可学习的样本，现有配置已保留');return}
    if(q.probe&&q.useNegatives&&q.probeNegatives?.length){
      profile.neg.push(...q.probeNegatives);profile.neg=profile.neg.slice(-160)
    }
    q.undoStudy={people:this.people.slice(),dirty:this.dirty}
    this.rememberModel(previous,profile,q.board)
    q.learned=learned;this.engine.flush()
    this.mark('已学习 '+learned+' 个落点 · 保存后可在下次使用')
  }
  undoStudy(){
    const q=this.trial
    if(!q?.undoStudy||this.writing)return
    this.people=q.undoStudy.people;this.dirty=true
    q.learned=0;q.undoStudy=null;this.engine.flush()
    this.mark('已还原本轮学习 · 保存后下次生效');this.notify()
  }
  removePins(){
    const board=this.live?.board,current=this.personal(board)
    if(!current?.pins)return
    const profile=P.clean({...current,pins:null})
    if(profile)this.rememberModel(current,profile,board)
    else this.people=this.people.filter(v=>v.model!==current)
    this.engine.flush();this.dirty=true;this.storage='已清除本视角的邻键定位，保存后生效';this.notify()
  }
  removePersonal(){
    const current=this.personal(this.live?.board)
    if(!current)return
    this.people=this.people.filter(v=>v.model!==current);this.engine.flush()
    this.dirty=true;this.storage='已停用本视角的学习结果，保存后生效';this.notify()
  }
  resetPhysical(){this.physKeys=new Set();this.trial?.clock?.blur()}
  refocus(){
    const clock=this.trial?.clock
    if(clock){clock.open=true;clock.since=now()}
  }
  setReference(enabled){
    const q=this.trial
    if(!q?.active||!q.physical||q.actual||!this.active?.running)return
    q.clock=enabled?new A.Timing():null;this.audio.clear();this.notify()
    requestAnimationFrame(()=>document.getElementById('physicalPad')?.focus())
  }
  physicalEvent(e,down){
    const q=this.trial
    if(!q?.active||!q.physical||this.panel||this.paused||document.activeElement!==e.currentTarget||
      document.hidden||!document.hasFocus()||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.key==='Tab'||e.key==='Escape')return
    if(e.key==='Enter'&&down&&!e.repeat){e.preventDefault();this.testEnd(true);return}
    const key=e.key.length===1?e.key.toLowerCase():e.key
    if(!/^[a-z0-9 ,.;\/'=\[\]\\-]$/.test(key)&&key!=='Backspace')return
    e.preventDefault()
    const t=Number.isFinite(e.timeStamp)&&Math.abs(e.timeStamp-now())<300?e.timeStamp:now()
    if(!down){this.physKeys.delete(e.code);q.clock?.release(e.code,t);return}
    if(e.repeat||this.physKeys.has(e.code))return
    this.physKeys.add(e.code);q.first??=t;q.last=t
    q.clock?.press(e.code,t)
    q.events.push({id:key===' '?'Space':key,t,source:'physical'})
    const typed=W.compose(q.events,[],q.decode)
    q.actual=typed.raw;q.final=typed.text;q.manual=typed.manual;q.edits=typed.fixed
    if(q.actual.length>=200)this.testEnd(true)
    this.notify()
  }
  testStart(pair=!!this.live?.lensActive,ten=false){
    this.startLine(ten?'ten':pair?'pair':'quick',0,false)
  }
  startLine(kind='quick',line=0,physical=false){
    if(this.course||this.training||!physical&&!this.live?.board||this.paused||this.mic==='starting')return
    if(kind==='probe'&&(physical||!this.options.paper||!this.live?.board?.paper))return
    if(!A.label[kind]||physical&&['train','pair','idle','ten'].includes(kind))return
    if(this.panel)this.open('')
    this.pressure?.clear();this.stopOutput?.();this.cancelRemote?.();this.resetWords();this.resetPhysical()
    this.engine.flush();this.audio.clear();this.feedback='';this.logNotice='';this.lastTrialLog=null
    const list=A.lines(kind,this.recentPair);line=Math.max(0,Math.min(list.length-1,line|0))
    const board=this.live?.board,source=this.inputSource||'cpu'
    const decode=kind==='english'&&this.inputMode==='english'&&this.options.decoder&&W.ready
    const older=physical?null:K.comparisonEngine(this.engine,window.DeskKeys210)
    // Give V2.1 the same settings, registration and offsets; no personal V3 model.
    const q=this.trial={active:true,pair:kind==='pair',ten:kind==='ten',kind,line,lineCount:list.length,
      target:list[line],blocked:0,mode:this.options.paper?'paper':'free',actual:'',final:'',mic:this.mic,
      older,oldText:'',oldBlocked:0,events:[],oldEvents:[],decisions:[],latencies:[],weak:[],physical,source,
      board,camera:this.cameraKey,shape:this.shape(board),strength:this.strength,mixed:false,decode,first:null,last:null,started:now(),manual:0,
      recording:false,frames:[],savedLog:'',aspect:this.video?.videoWidth?this.video.videoWidth/this.video.videoHeight:16/9,
      initialStats:{...this.replayStats},profile:physical?null:this.personal(board,source),options:K.archive(this.options,this.offsets),
      initialLayout:this.engine.layout&&!board?.paper?clone(this.engine.layout):null}
    this.recordTrial=false
    this.motion?.reset();this.lastContact=null
    if(!physical&&q.mode==='paper'&&source!=='gpu'&&kind!=='probe'&&kind!=='idle'){
      // Same sensor stream and calibration. The comparison cannot insert text.
      const contactClock=!q.options.settings.contactClock
      q.control={engine:new K.Engine({...q.options.settings,contactClock},q.options.offsets),
        contactClock,events:[],text:''}
    }
    if(kind==='probe'){q.probe=window.DeskProbe.create(q.started,line);q.target=q.probe.cues.join('')}
    q.cohort=A.cohort({v:500,camera:this.cameraKey,source,mic:this.mic,pressure:this.pressure?.state==='ready',settings:q.options,
      lens:this.useLens?this.lens:null,pad:this.padModel,profile:this.personal(board,source)})
    if(!physical&&q.profile&&this.options.smart&&this.options.tcn){
      const model=Timeline.fit(q.profile.temporal)
      if(model){
        q.timeModel=model;q.sequenceEngine=K.comparisonEngine(this.engine,K)
        q.sequenceText='';q.sequenceEvents=[]
      }
    }
    if(!physical&&['cpu','webgl'].includes(source)&&q.profile?.outline&&this.options.pads&&this.options.smart&&
        this.options.outline!==false&&P.prepare(q.profile)?.outline){
      q.variant='plain';q.shadow=K.comparisonEngine(this.engine,K)
      q.shadowText='';q.matchedFrames=0
    }
    if(!physical&&source==='gpu'&&this.depthMode!=='gpu'){
      q.variant=this.depthMode;q.shadow=K.comparisonEngine(this.engine,K)
      q.shadowText='';q.matchedFrames=0
    }
    this.edge=null;this.flash=null;this.notify()
    if(q.physical)requestAnimationFrame(()=>document.getElementById('physicalPad')?.focus())
  }
  receiveTrial(result,previous,t,source,board,recFrame,knockCount=0){
    const q=this.trial
    if(!q?.active||q.physical)return
    if(source!==q.source||board!==q.board&&q.mode==='paper'||this.strength!==q.strength)q.mixed=true
    if(q.active&&q.recording&&q.frames.length>=3600)q.truncated=true
    const stats=q.sensors??={first:t,frames:0,locked:0,visible:0,both:0,ready:0,knocks:0}
    stats.last=t;stats.frames++;stats.knocks+=knockCount
    if(result.board)stats.locked++
    const seen=result.hands.filter(h=>h?.active>0).length
    if(seen)stats.visible++
    if(seen===2)stats.both++
    if(result.sides.some(side=>side?.reason==='ready'))stats.ready++
    if(q.probe&&result.board===q.board&&!q.mixed)
      window.DeskProbe.observe(q.probe,result,this.engine.history,t)
    q.decisions.push(...result.diagnostics)
    q.weak.push(...result.weak)
    q.oldEvents.push(...previous.events)
    q.oldText+=previous.events.map(displayChar).join('')
    q.oldBlocked+=previous.rejected.filter(r=>r==='boundary').length
    if(result.diagnostics.some(d=>['submitted','boundary','pending','similar','unstable'].includes(d.reason))||previous.events.length){
      if(q.first==null)q.first=now()
      q.last=now()
    }
    if(recFrame){
      recFrame.trace=result.diagnostics
      recFrame.old=previous.events.map(e=>e.id)
      recFrame.output=result.events.map(e=>e.id)
      recFrame.mic=this.mic;recFrame.lag=result.lagEstimate;recFrame.paused=this.paused||!!this.panel
      recFrame.board=board?.paper?{points:board.corners.map(c=>[c.x,c.y]),flipX:board.flipX,flipY:board.flipY}:null
      q.frames.push(recFrame)
    }
  }
  measure(e){
    const q=this.trial
    if(!q?.active||q.physical)return
    e.covered=this.motion?.covers(e)??false
    q.actual+=displayChar(e);q.events.push(e)
    q.final=W.compose(q.events,q.weak,q.decode).text
    const delay=now()-(e.signalTime??e.t)
    q.latencies.push(delay)
    if(!q.target)return
    this.flash={id:e.id,index:e.index,point:e.padPoint,at:now()}
    clearTimeout(this.timer)
    this.timer=setTimeout(()=>{this.flash=null;this.paint();this.notify()},270)
    this.notify()
  }
  testEnd(score){
    const q=this.trial
    this.recordTrial=false;this.pressure?.clear()
    if(!score||!q){this.trial=null;this.lastTrialLog=null}
    else if(q.active){
      q.active=false;this.resetPhysical()
      q.elapsed=now()-(q.first??q.started)
      if(!q.target)q.elapsed=now()-q.started
      if(!q.physical){
        const out=W.compose(q.events,q.weak,q.decode)
        q.final=out.text;q.edits=out.fixed;q.manual=out.manual
        q.effective=speed(q.framesSeen||0,now()-q.started)/60
      }
      let timed
      if(q.probe){
        timed=window.DeskProbe.finish(q.probe,q.events,q.weak,now())
        q.elapsed=timed.report.completed*window.DeskProbe.period
        const stop=q.probe.start+q.elapsed
        const within=e=>e.t>=q.probe.start&&e.t<stop
        q.events=q.events.filter(within);q.oldEvents=q.oldEvents.filter(within)
        q.actual=q.final=q.events.map(displayChar).join('')
        q.oldText=q.oldEvents.map(displayChar).join('')
        q.probeNegatives=timed.negatives;q.target=q.probe.cues.slice(0,timed.report.completed).join('')
        q.probe.observed=[]
      }
      q.report=A.describe(q)
      const reviewed=q.decisions.filter(d=>d.review)
      if(!q.physical&&q.options.settings.contactClock&&q.mode==='paper'){
        q.report.reviews={drift:this.paperLock?.correction||0,queued:q.decisions.filter(d=>d.reason==='pending'&&d.wait).length,
          inspected:reviewed.filter(d=>d.review.seen>0).length,
          resolved:reviewed.filter(d=>d.review.result==='confirmed').length,
          optical:q.events.filter(e=>e.timing&&e.peakTime!=null).length,
          ink:q.events.filter(e=>e.candidates?.[0]?.cover).length}
      }
      if(timed)q.report.probe=timed.report
      if(!q.physical&&q.mode==='paper'&&this.motion)q.report.motion=this.motion.report(q.events)
      if(q.pressure)q.report.pressure=window.DeskPressure.score(A,q)
      if(!q.physical&&['cpu','webgl'].includes(q.source)&&q.mode==='paper'&&this.options.pads&&this.options.smart&&this.options.outline!==false){
        q.report.outline={found:q.events.filter(e=>e.outline).length,used:q.events.filter(e=>e.candidates?.[0]?.edge).length}
      }
      if(q.clock){q.report.clock=q.clock.report();q.clock=null}
      if(q.sequenceEngine){
        q.report.temporal=A.score(q.sequenceText,q.target,q.sequenceEvents,q.elapsed)
        q.sequenceEngine=null;q.sequenceEvents=[]
      }
      if(q.shadow){
        q.report.variant=A.score(q.shadowText,q.target,[],q.elapsed);q.report.coverage=q.matchedFrames/Math.max(1,q.framesSeen||0);q.shadow=null
      }
      if(q.control){
        if(!q.mixed&&!q.interrupted){
          q.report.control={enabled:q.control.contactClock,
            raw:A.score(q.control.text,q.target,q.control.events,q.elapsed)}
        }
        q.control=null
      }
      q.versions=[q.report.raw,q.report.old]
      q.older=null;q.proposed=timed?timed.proposed:A.proposals(q)
      const row=A.row(q,this.session)
      if(row){
        this.ledger=A.cleanRows([...this.ledger,row]);this.dirty=true
        q.comparison=A.paired(this.ledger,q.kind,this.mic,this.inputSource,q.decode?'word':'raw',q.cohort)
      }
      if(q.recording&&q.frames.length)this.writeCapture(q)
      q.frames=[]
      if(q.report.suggest&&!q.physical&&!q.mixed)this.recentPair=q.report.suggest
    }
    this.motion?.reset();this.engine.flush();this.audio.clear();this.notify()
  }
  writeCapture(q){
    const stats={}
    for(const [k,v] of Object.entries(this.replayStats))stats[k]=v-(q.initialStats[k]||0)
    const s={actual:q.actual,oldText:q.oldText,final:q.final,report:q.report}
    this.saveTrialLog({
      v:500,kind:'trial-log',ts:new Date().toISOString(),mode:q.mode,lesson:q.kind,line:q.line,target:q.target,
      mic:q.mic,aspect:q.aspect,options:q.options.settings,offsets:q.options.offsets,source:q.source,decode:q.decode,
      padModel:window.DeskPads.clean(this.padModel),lens:this.useLens?window.DeskTilt.clean(this.lens):null,
      initialLayout:q.initialLayout,profile:P.clean(q.profile),stats,summary:s,frames:q.frames,
      pressure:q.pressure?{asked:q.pressure.asked,done:q.pressure.done,points:q.pressure.points}:null,
      ...(q.probe?{probe:{start:q.probe.start,slots:q.report.probe.completed,period:window.DeskProbe.period}}:{}),
      mixed:q.mixed,interrupted:!!q.interrupted,truncated:!!q.truncated,oriented:true,temporal:!!q.timeModel,models:{engine:500,comparison:210,tracker:q.source,personal:3}
    })
  }
  resetWords(){
    this.liveHint=null;this.wordBuf=[];this.weakTaps=[];this.wordSuggestions=[];this.lastDecoded=null;this.pendingAdapt=null
    this.cancelRemote?.()
  }
  useLiveHint(word){
    const d=this.liveHint,ed=this.ed
    if(!d||!d.choices.includes(word)||this.outState!=='off'||this.trial||this.training||
       this.composing||this.inputMode!==d.mode||!this.options.decoder||ed.start!==ed.end||
       ed.start!==d.at+d.raw.length||ed.text.slice(d.at,ed.end)!==d.raw||
       !W.plainContext(ed.text.slice(0,d.at),d.raw,ed.text.slice(ed.end)))return
    ed.memorize();ed.select(d.at,ed.end);ed.replace(word,false)
    this.resetWords();this.edge=null;this.preview=null
    this.sync();this.mark('已替换，可撤销')
  }
  composeWord(id,event){
    const ed=this.ed
    this.cancelRemote?.()
    this.liveHint=null
    if(!event||!this.options.decoder||this.inputMode==='literal'||ed.start!==ed.end||ed.shift||ed.caps||!W.ready){
      this.resetWords();return
    }
    if(/^[a-z]$/.test(id)){
      if(this.wordBuf.length&&this.wordBuf.at(-1).at+1!==ed.start)this.resetWords()
      this.wordBuf.push({...W.tap(event),at:ed.start})
      if(this.wordBuf.length>24)this.wordBuf.shift()
      this.wordSuggestions=[];this.lastDecoded=null
      const at=this.wordBuf[0].at,raw=this.wordBuf.map(t=>t.rawId).join('')
      if(ed.text.slice(at,ed.start)+id===raw){
        const choices=W.live(this.wordBuf,this.inputMode,ed.text.slice(Math.max(0,at-2),at),ed.text.slice(ed.end,ed.end+1),this.weakTaps)
        if(choices.length)this.liveHint={at,raw,choices,mode:this.inputMode}
      }
      return
    }
    if(this.inputMode!=='english'||id!=='Space'||this.wordBuf.length<3){this.resetWords();return}
    const taps=this.wordBuf.slice(),at=taps[0].at,typed=ed.text.slice(at,ed.start)
    if(ed.start!==at+taps.length||typed!==taps.map(x=>x.rawId).join('')){this.resetWords();return}
    const prefix=ed.text.slice(Math.max(0,at-32),at),suffix=ed.text.slice(ed.start,ed.start+1)
    const result=W.decode(taps,this.weakTaps.filter(w=>w.t<event.t),{typed,prefix,suffix,offsets:this.offsets})
    this.resetWords()
    if(!result.suggestions.length)return
    const to=result.best
    if(result.changed){ed.select(at,at+typed.length);ed.replace(to,true)}
    this.lastDecoded={at,len:to.length,from:typed,to,taps,changed:result.changed}
    this.wordSuggestions=result.suggestions
  }
}
