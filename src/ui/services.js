import { Assessment } from './assessment'
const K=window.DeskKeys,W=window.DeskWords
export class Services extends Assessment{
  constructor(){
    super()
    this.cloudReady=false;this.cloudSession=false;this.cloudNotice='';this.remote=null;this.requestId=0
    this.outState='off';this.outLabel='';this.outStarted=0;this.outChoice='raw'
    this.spot=null;this.spotPictures=false;this.crops=new window.DeskSpot.Frames()
    this.pressure=new window.DeskPressure.Client(this)
  }
  setPictures(on){
    this.spotPictures=!!on
    this.crops.clear();this.notify()
  }
  get pressureTip(){
    const p=this.pressure.live
    if(!p||!this.pressure.observing||this.trial||this.composing||this.ed.start!==this.ed.end||
      this.ed.text!==p.text||this.ed.start!==p.at||p.event.anchor!==this.live?.board)return null
    const e=p.pending?this.edge?.record:this.ed.last?.event
    if(!e||e.uid!==p.event.uid||e.signalTime!==p.event.signalTime||
       (p.pending?!this.edge.choices.includes(p.pick.id):this.ed.last.at+1!==p.at||e.id===p.pick.id))return null
    return p.pick.id
  }
  usePressure(){
    const id=this.pressureTip
    if(!id||this.box&&(this.box.value!==this.ed.text||this.box.selectionStart!==this.ed.start||this.box.selectionEnd!==this.ed.end))return
    const add=this.pressure.live.pending
    this.pressure.live=null;this.resetWords();this.crops.last=null
    if(add)this.press(id)
    else if(this.ed.correct(id))this.sync()
    else return
    this.lastKey={id,detail:'本机指腹复核'};this.history(K.label(id),'手动采用指腹估计 · 不学习')
    this.mark('已采用 '+K.label(id)+' · 未用于学习')
  }
  get localReview(){return window.DeskSpot.review(this)}
  get canCapture(){
    return !!(this.spotPictures&&this.active?.running&&this.outState==='off'&&!this.hidden&&!this.paused&&
      !this.trial&&!this.training&&!this.course&&!this.panel&&!this.composing&&this.inputMode!=='literal'&&this.live?.board?.paper)
  }
  takeSpot(stroke,choices){
    this.crops.last=null
    if(this.canCapture&&stroke)this.crops.take(stroke,this.epoch,choices)
  }
  previewSpot(){
    const d=this.localReview
    if(!d||this.panel||this.remote)return
    const url=this.spotPictures?this.crops.preview(d.stroke,this.epoch):''
    this.open('spot')
    this.spot={...d,url,includeImage:false,includeText:false,choice:'',sent:false}
    this.cloudNotice='';this.cloudReady=false
    this.files.postMessage('cloud:check');this.notify()
  }
  get spotValid(){
    return this.panel==='spot'&&window.DeskSpot.remains(this,this.spot)
  }
  confirmLocal(id){
    const d=this.spot
    if(!this.spotValid||this.remote||d.sent||!this.options.smart||!d.data.keys.some(k=>k.key===id))return
    if(this.box&&(this.box.value!==this.ed.text||this.box.selectionStart!==this.ed.start||this.box.selectionEnd!==this.ed.end))return
    const stroke=d.stroke
    if(!d.pending&&id!==stroke.id&&!this.ed.correct(id))return
    const learned=this.teachChoice(stroke,id)
    this.open('');this.resetWords();this.crops.last=null
    if(d.pending){this.edge=null;this.press(id)}
    else this.sync()
    this.lastKey={id,detail:'本机确认'}
    this.history(K.label(id),learned?'已手动标注落点':'仅确认输入')
    this.mark(learned?'已学习 '+K.label(id)+' · 保存后下次使用':'已确认输入 · 偏移过大或机位变化，未学习')
  }
  askSpot(){
    const d=this.spot
    if(!this.spotValid||!this.files||!this.cloudReady||this.remote||d.sent||d.includeImage&&!d.url)return
    const id=++this.requestId
    const packet={...d.data,prefix:d.includeText?d.prefix:'',jpeg:d.includeImage?d.url:''}
    // Freeze the exact preview. No telemetry or automatic retry.
    this.remote={kind:'spot',id,draft:d};d.sent=true;this.cloudNotice=''
    this.files.postMessage('cloud:spot:'+id+':'+JSON.stringify(packet));this.notify()
  }
  useSpot(){
    const d=this.spot
    if(!this.spotValid||this.remote||!d.sent||!d.choice||!d.data.keys.some(x=>x.key===d.choice))return
    if(this.box&&(this.box.value!==this.ed.text||this.box.selectionStart!==this.ed.start||this.box.selectionEnd!==this.ed.end))return
    const id=d.choice,pending=d.pending
    this.open('');this.resetWords();this.crops.last=null
    // Only this explicit click may change this editor. Never auto-teach from an API response.
    if(pending){this.edge=null;this.press(id)}
    else if(id!==d.stroke.id){if(!this.ed.correct(id))return;this.sync()}
    this.lastKey={id,detail:'已确认本次落点'}
    this.history(K.label(id),'手动采用落点建议 · 不学习')
    this.mark('已确认 '+K.label(id)+' · 未用于学习')
  }
  get remoteList(){
    const d=this.lastDecoded
    if(!d||!this.wordSuggestions.length||this.inputMode!=='english'||this.outState!=='off'||this.composing||this.trial||
      this.training||this.ed.start!==this.ed.end||this.ed.start!==d.at+d.len+1)return null
    if(this.ed.text.slice(d.at,this.ed.start)!==d.to+' ')return null
    const words=[d.to,...this.wordSuggestions]
    if(!W.rerank(words[0],words.slice(1),0))return null
    const prefix=this.ed.text.slice(0,d.at).match(/(?:^|\s)((?:[a-z]{1,16} )?[a-z]{1,16}) $/)?.[1]||''
    return {prefix,words}
  }
  cancelRemote(){
    if(this.remote)this.files?.postMessage('cloud:cancel')
    this.remote=null;this.cloudNotice=''
    if(this.panel==='spot')this.spot=null
  }
  previewCloud(){
    if(!this.files||!this.remoteList)return
    this.files.postMessage('cloud:check')
    this.open('cloud')
  }
  requestRemote(){
    const list=this.remoteList
    if(this.panel!=='cloud'||!list||!this.cloudReady||!this.files||this.remote)return
    const id=++this.requestId
    this.remote={id,list,at:this.ed.start,text:this.ed.text}
    this.files.postMessage('cloud:rank:'+id+':'+list.prefix+':'+list.words.join(','))
    this.notify()
  }
  openHanzi(){
    if(!this.files||this.panel!=='output'||this.trial||this.training||this.course||this.paused||this.outState!=='off')return
    this.cancelRemote();this.files.postMessage('ime:open')
  }
  sessionKey(clear=false){
    if(!this.files||this.remote||!['options','spot','cloud'].includes(this.panel)||this.outState!=='off')return
    if(clear&&!this.cloudSession)return
    this.files.postMessage(clear?'cloud:clear':'cloud:key')
  }
  serviceNotice(message){
    if(message==='ime:failed'){this.mark('无法打开中文对照窗口');return true}
    if(message.startsWith('cloud:')){
      if(['cloud:available','cloud:missing','cloud:session'].includes(message)){
        this.cloudReady=message!=='cloud:missing';this.cloudSession=message==='cloud:session'
      }
      const q=this.remote
      if(q?.kind==='spot'&&this.panel==='spot'&&message.startsWith('cloud:spot-result:'+q.id+':')){
        this.remote=null
        const d=this.spot,code=message.slice(('cloud:spot-result:'+q.id+':').length)
        const n=/^[0-3]$/.test(code)?Number(code):-1
        if(d===q.draft&&this.spotValid){
          d.choice=d.data.keys[n]?.key||''
          this.cloudNotice=d.choice?'建议 '+K.label(d.choice)+' · 点选后才采用':
            n===d.data.keys.length?'落点不确定，请自行选键':'请求未成功或超时，保留本机结果'
        }else this.cloudNotice='本次输入已变化，已丢弃结果'
      }
      if(q&&this.panel==='cloud'&&message.startsWith('cloud:result:'+q.id+':')){
        this.remote=null
        const payload=message.slice(('cloud:result:'+q.id+':').length)
        const index=/^[0-3]$/.test(payload)?Number(payload):-1
        const ok=this.ed.text===q.text&&this.ed.start===q.at&&JSON.stringify(this.remoteList)===JSON.stringify(q.list)
        const ranked=ok&&W.rerank(q.list.words[0],q.list.words.slice(1),index)
        this.cloudNotice=ranked?'首选 '+ranked[0]+' · 点选后才会替换':'未取得有效排序，保留本机结果'
        if(ranked)this.wordSuggestions=ranked.filter(x=>x!==this.lastDecoded.to)
      }
      this.notify();return true
    }
    if(!message.startsWith('output:'))return false
    const [,state,mode]=message.split(':')
    if(state==='arming'&&this.outState==='arming')this.outLabel='切到目标输入框并保持焦点 · F8 取消'
    else if(state==='bound'&&this.outState==='arming'&&this.active?.running&&!this.panel&&!this.paused&&
      this.live?.board&&!this.trial&&!this.training&&!this.course&&mode===this.outChoice&&['ime','raw'].includes(mode)){
      this.outState='bound';this.outChoice=mode;this.outLabel=(mode==='ime'?'系统拼音':'Windows 原样')+' · F8 停止'
      this.outStarted=performance.now();this.handsLastSeen=this.outStarted;this.outputShift=false;this.outputCaps=false;this.engine.flush();this.audio.clear();this.edge=null;this.resetWords()
    }else{
      if(state==='bound')this.files?.postMessage('output:stop')
      this.outState='off';this.outLabel=''
      const msg={hotkey:'F8 已被其他程序占用，输出未开启',unsafe:'未确认安全可编辑的输入框，输出已取消',lost:'目标或焦点变化，已停止 Windows 输出',stopped:'Windows 输出已停止'}
      if(msg[state])this.mark(msg[state])
      this.engine.flush();this.audio.clear()
    }
    this.notify();return true
  }
  arm(mode){
    if(!this.files||!this.live?.board||this.training||this.trial||this.course||this.paused||!this.active?.running||
      this.panel!=='output'||!['raw','ime'].includes(mode))return
    this.crops.clear();this.resetWords();this.open('');this.outState='arming';this.outChoice=mode;this.outLabel='请切换到目标输入框'
    this.files.postMessage('output:arm:'+mode);this.notify()
  }
  stopOutput(){
    if(this.outState!=='off')this.files?.postMessage('output:stop')
    this.outState='off';this.outLabel='';this.outputShift=false;this.outputCaps=false
  }
  sendKey(id,event){
    const age=event?performance.now()-(event.signalTime??event.t):NaN
    if(!event||!Number.isFinite(age)||age<0||age>=300||event.t<this.outStarted||(event.signalTime??event.t)<this.outStarted||this.outState!=='bound'||
       this.trial||this.training||this.course||this.panel||this.paused||this.composing||!this.live?.board)return
    if(id==='Shift'||id==='ShiftR'||id==='Caps'){
      if(this.outChoice==='raw'){
        if(id==='Caps')this.outputCaps=!this.outputCaps
        else this.outputShift=!this.outputShift
        this.notify()
      }
      return
    }
    const c=K.printable(id,this.outputShift,this.outputCaps)
    if(!c||c.length!==1||!(this.outChoice==='ime'?/^[a-z0-9 ]$/:/^[\x20-\x7e]$/).test(c)){
      this.mark('此键未送出 · 仅允许普通字符')
      return
    }
    // No mirroring of text intended for other programs into the editor or history.
    this.outputShift=false
    this.files?.postMessage('output:key:'+c.charCodeAt(0)+':'+Math.max(1,Math.floor(300-age)))
    this.flash={id,index:event.index,point:event.padPoint,at:performance.now()}
    clearTimeout(this.timer)
    this.timer=setTimeout(()=>{this.flash=null;this.paint();this.notify()},220)
    this.notify()
  }
}
