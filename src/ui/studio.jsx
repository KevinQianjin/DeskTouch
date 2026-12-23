import React,{useLayoutEffect,useRef,useState,memo} from 'react'
import {createRoot} from 'react-dom/client'
import {GlassButton,GlassCard} from '@/components/liquid-glass'
import {GlassSelect} from '@/components/liquid-glass/glass-select'
import {Switch} from '@/components/liquid-glass/controls/Switch'
import {RangeSlider} from '@/components/liquid-glass/controls/RangeSlider'
import {Video, Fingerprint, RefreshCw, SlidersHorizontal, CircleHelp, ShieldCheck, Square,
  Scan, History, X, Mic, MicOff, Keyboard, Copy, Trash2, Undo2, Redo2, ArrowLeft, ArrowRight,
  Delete, CornerDownLeft, ArrowBigUp, Check, Pause, Play, Crosshair, Save, ScanLine, AlignLeft,
  MousePointer2,ChevronRight,Volume2,Activity,Hand,Eye,EyeOff} from 'lucide-react'
import {Trial} from './measurement'
import {MoreControls,Diagnostics,OutputPanel,CloudPanel,LandingPanel} from './controls'
import {Studio} from './camera'
import {PadLesson} from './pad-lesson'
import {TiltLesson,RhythmLesson} from './tilt'
const K=window.DeskKeys
const clean=s=>s?.replace(/\s*\(.*\)$/,'')||'USB 摄像头'
const toolIcons={Undo:Undo2,Redo:Redo2,Backspace:Delete,Left:ArrowLeft,Right:ArrowRight,Shift:ArrowBigUp,ShiftR:ArrowBigUp,Enter:CornerDownLeft}
function IconBtn({name,className='',children,...props}){
 return <button className={'icon '+className} aria-label={name} title={name} type="button" {...props}>{children}</button>
}
function Header({s}){
 const idle=s.phase==='idle',loading=s.phase==='loading',live=s.phase==='live'
 const camera=s.devices.find(c=>c.deviceId===s.device)
 return <header>
   <div className="brand"><Fingerprint size={36} strokeWidth={1.6}/><strong>DeskTouch</strong><span>5.0</span></div>
   {idle?<div className="devices">
    <GlassSelect tempo="quick" label={<span className="sr-only">USB 摄像头</span>} value={s.device||null} className="!gap-0 !w-full"
      onValueChange={id=>{s.device=id;s.problem='';s.notify()}} disabled={s.scanning||!s.device}
      placeholder={s.scanning?'查找设备中':'未找到摄像头'}
      options={s.devices.map(c=>({value:c.deviceId,label:<span className="deviceName"><Video size={17}/>{clean(c.label)}</span>}))}/>
    <IconBtn name="重新扫描" id="refresh" disabled={s.scanning} onClick={()=>s.list()}><RefreshCw/></IconBtn>
   </div>:<div className="deviceName current"><i/>{clean(camera?.label)}</div>}
   <div className="headerTools">
    {live&&s.outState!=='off'&&<button className="stopOutput" id="stopOutput" onClick={()=>{s.stopOutput();s.notify()}}>停止输出 · F8</button>}
    {live&&s.outState==='off'&&<GlassButton id="mic" disabled={!!s.trial?.active||!!s.course} size="md" title="点击切换系统默认麦克风" aria-pressed={s.mic==='on'} iconPosition="start" icon={s.mic==='on'?<Mic/>:<MicOff/>} onClick={()=>s.audio.toggle()}>
      {s.mic==='on'?'麦克风开':s.mic==='starting'?'连接中':'开麦克风'}
    </GlassButton>}
    <GlassButton id="settings" size="md" className="!px-0 w-10" aria-label="识别设置" title="识别设置" onClick={()=>s.open('options')}><SlidersHorizontal/></GlassButton>
    {!live&&<GlassButton id="help" className="!px-0 w-10" size="md" aria-label="使用方法" title="使用方法" onClick={()=>s.open('help')}><CircleHelp/></GlassButton>}
    {!idle&&<GlassButton size="md" id="stop" icon={loading?<X/>:<Square fill="currentColor"/>} iconPosition="start" material="tinted" className="bg-[#b82e55] text-white" onClick={()=>s.stop()}>{loading?'取消':'停止'}</GlassButton>}
   </div>
 </header>
}
const modes=['极简','透明键盘','调试','正视']
function Preview({s,video,canvas}){
 const v=s.live,live=s.phase==='live',target=s.training
 const notice=s.micError||s.feedback||(s.lensMismatch?'补偿已停用，请恢复训练时的纸张和镜头位置':'')||(!s.panel&&s.options.mode!==0&&s.outside?'部分键位超出画面，请给双手周围留白':'')
 const pairHint=target?.pair?(target.complete?'两键已采集，确认后应用':target.retry?'请重试这一组':target.id?'请敲 '+K.label(target.id)+' 键三次':'点击下方两个相邻键'):''
 const state=s.paused?'已暂停输入':s.options.paper&&!v?.board?(s.stable||'请让四个黑框完整入镜'):pairHint|| (target?'请敲 '+K.label(target.id)+' 键两次':s.stable||(s.options.paper?'请让四个黑框完整入镜':'把双手放在主键行'))
 const ready=v?.board&&(state==='双手已定位'||state==='纸张已定位')
 const paper=s.options.paper,flips=s.flips
 return <section className={'screen '+(live?'running':'')+(s.hidden?' folded':'')} aria-label="镜头与键位预览">
  <div className="feed" aria-hidden={s.hidden}>
    <video id="video" ref={video} playsInline muted style={{'--live-flip':'scale('+(flips.flipX?-1:1)+','+(flips.flipY?-1:1)+')'}}/>
    <canvas id="analysed" aria-hidden="true" style={{'--live-flip':'scale('+(flips.flipX?-1:1)+','+(flips.flipY?-1:1)+')'}}/>
    <canvas id="overlay" ref={canvas}/>
    {!live&&<div className="welcome">
      <img src={paper?'paper-preview.png':'palms.webp'} className={paper?'paperPreview':''} alt="" draggable="false"/>
      <div className="welcomeCopy">
       <h1>{paper?'在纸键盘上打字':'在桌面上打字'}</h1>
       <p className={s.problem?'danger':''}>{s.problem||(paper?'让四角入镜，定位后即可打字。无需固定手位。':'从上方俯拍桌面，双手自然放在主键行。')}</p>
       <GlassButton id="start" size="lg" icon={<Video/>} iconPosition="start" disabled={s.phase!=='idle'||!s.device||s.scanning} onClick={()=>s.start()}>
          {s.phase==='loading'?'正在连接':'启动摄像头'}
       </GlassButton>
      </div>
    </div>}
    {live&&!s.hidden&&<>
      {paper&&s.options.mode!==2&&<div className={'tagCount '+(v?.board?'ok':'')}><i/>{v?.board?s.options.mode===3?'正视 · 纸张已定位':'纸张已定位':'角标 '+s.paperLock.count+' / 4'}</div>}
      {s.options.mode===2&&<div className="meter"><i/>{s.motion?.bank.fps?'采样 '+s.motion.bank.fps+' fps':'采样等待中'}<span>{s.fps?'关节 '+s.fps+' fps':'连接中'}</span></div>}
      {s.mic==='on'&&<div className={'sound '+(s.meter.hit?'noise':'')}>
        <Volume2 size={16}/><i><b style={{width:s.meter.level*100/15+'%'}}/></i>{s.knockCount}
      </div>}
      <div className="liveHint">
       {notice&&!s.paused&&!target&&!s.course&&<span id="notice">{notice}</span>}
       {!ready&&<div className="stage"><span>{state}</span></div>}
      </div>
    </>}
  </div>
  {live&&<div className="camTools">
    {!s.hidden?<div role="group" aria-label="画面模式" className="modes">
      {modes.slice(0,paper?4:3).map((label,i)=><button key={i} id={'mode'+i} type="button" aria-pressed={s.options.mode===i} onClick={()=>s.setMode(i)}>{label}</button>)}
    </div>:<span className="hiddenInfo"><EyeOff size={16}/>预览已隐藏，设备仍在运行</span>}
    <span className={'lock '+(ready?'ok':'')} title={state}><i/><span id="status" className={s.hidden?'':ready?'aligned':'sr-only'}>{state}</span><span id="found">{v?.seen||0} / 10 指</span></span>
    <IconBtn id="visibility" name={s.hidden?'显示画面':'隐藏画面，继续追踪'} onClick={()=>s.flipView()}>{s.hidden?<Eye/>:<EyeOff/>}</IconBtn>
    <IconBtn id="pause" name={s.paused?'继续输入':'暂停输入'} onClick={()=>s.togglePause()}>{s.paused?<Play/>:<Pause/>}</IconBtn>
  </div>}
 </section>
}
function PairMap({q}){
 const keys=q.ids.map(id=>K.byId[id]),[a,b]=keys
 const ink=['#7affdf','#ffce77'],x0=Math.min(a.x,b.x)-.9,y0=Math.min(a.y,b.y)-.9
 const width=Math.abs(a.x-b.x)+1.8,height=Math.abs(a.y-b.y)+1.8
 const pos=(v,neg,pos)=>Math.abs(v)<.005?'· 0':(v<0?neg:pos)+Math.abs(v).toFixed(2)
 return <div className="pairOverview" id="pairMap">
   <svg role="img" aria-label="两键的原始指腹落点，圆形为第一键，方形为第二键，灰色为排除的样本"
     viewBox={x0+' '+y0+' '+width+' '+height}>
      {keys.map((k,i)=><g key={k.id}>
        <rect x={k.x-.48} y={k.y-.48} width=".96" height=".96" rx=".115"
          fill={ink[i]} fillOpacity=".09" stroke={ink[i]} strokeOpacity=".66" strokeWidth=".018"/>
        <text x={k.x} y={k.y+.105} fill={ink[i]} fillOpacity=".53" textAnchor="middle" fontWeight="600" fontSize=".31">{K.label(k.id)}</text>
      </g>)}
      {q.groups.map((pts,i)=>pts.map((p,m)=>{
        const color=q.fitted?.used[i][m]===false?'#8794ac':ink[i]
        return i===0?<circle key={m} className="landingDot" cx={p.x} cy={p.y} r=".066" fill={color}/>:
          <rect key={m} className="landingDot" x={p.x-.063} y={p.y-.063} width=".126" height=".126" rx=".012" fill={color}/>
      }))}
   </svg>
   <div className="pairMeasure">
     <span>校准前的落点 · 单位为键距</span>
     {keys.map((k,i)=>{
       const p=q.fitted?.centres[i],j=q.fitted?.fingers[i],n=q.groups[i].length
       return <div key={k.id}><b style={{color:ink[i]}}>{i===0?'●':'■'} {K.label(k.id)}</b>
         <span>{p?pos(p.x-k.x,'←','→')+'  '+pos(p.y-k.y,'↑','↓'):n+' / 3'}</span>
         {j!=null&&<small>{K.fingerName(j)}</small>}</div>
     })}
   </div>
 </div>
}
function PairTrainer({s,q}){
 const prompt=q.ids.length===0?'请在下方点击常混淆的第一个键。':q.ids.length===1?'再点一个紧邻 '+K.label(q.ids[0])+' 的键。':'在桌面上按平常指法，轻敲 '+K.label(q.id)+' 的中心。'
 return <div className="teaching">
   <div className="stepTitle"><span>邻键校准</span><strong id="pairTarget">{q.complete?'核对落点':q.id?K.label(q.id):q.ids.map(K.label).join(' / ')||'选键'}</strong>
     <span>{q.ids.map(K.label).join(' / ')}　{q.complete?'6 / 6':q.id?q.taken+' / 3':q.ids.length+' / 2'}</span></div>
   <p id="pairText" role="status">{q.complete||q.retry?q.message:s.feedback||q.message||prompt}</p>
   <div className="steps">
     <button id="exitPair" onClick={()=>s.endTraining(false)}>取消</button>
     <button id="pickAgain" onClick={()=>s.beginPair()}>重选</button>
     {q.complete?<button className="accent" id="applyPair" disabled={!!q.signature&&!s.live?.board} onClick={()=>s.endTraining(true)}>应用两键</button>:
       q.ids.length===2?<button id="retryPair" onClick={()=>s.beginPair(q.ids)}>重试这一组</button>:null}
   </div>
 </div>
}
function TypingArea({s,editor}){
 const live=s.phase==='live',e=s.ed,target=s.training
 const options=e.last?.event?.candidates?.filter(k=>k.id!==e.last.event.id&&k.id.length===1).slice(0,3)||[]
 const showMap=target?.pair&&s.options.paper&&target.ids.length===2
 const previous=s.lastKey
 const assist=<>{s.pressureTip&&<button id="pressureTip" title="仅在本机修改，不作训练" onClick={()=>s.usePressure()}>指腹建议 {K.label(s.pressureTip)}</button>}{s.localReview?<button id="reviewSpot" title="预览本次指腹与候选键，确认后才向 DeepSeek 发送" onClick={()=>s.previewSpot()}>AI 落点</button>:null}</>
 return <GlassCard className="paper !p-0" blur={10} tint={.38}>
  <div className="paperInner" data-glass-skip="">
   {s.course&&(s.course.pad?<PadLesson s={s}/>:s.course.rhythm?<RhythmLesson s={s}/>:<TiltLesson s={s}/>)}
   {s.trial&&<Trial s={s}/>}
   <div className="entryContents" hidden={!!s.trial||!!s.course}>
   <div className="paperTop"><AlignLeft size={20}/><h2>输入区</h2>
      <span id="letters">{[...e.text].length} 字符</span>
      {live&&!target&&s.outState==='off'&&<button className="testButton" id="trial" title="只敲一遍，比较新旧两版的识别结果" disabled={!s.live?.board||s.paused||s.mic==='starting'} onClick={()=>s.testStart(false)}>试打对比</button>}
      {!live&&!target&&s.phase==='idle'&&<button className="testButton" id="physicalPreview" onClick={()=>s.startLine('quick',0,true)}>实体基准</button>}
      <div className="paperActions">
       <IconBtn name="撤销" disabled={!e.undo.length||!!target} onClick={()=>s.press('Undo')}><Undo2/></IconBtn>
       <IconBtn name="复制文本" id="copy" disabled={!e.text} onClick={()=>s.copy()}><Copy/></IconBtn>
       <IconBtn name="清空，可撤销" id="clear" disabled={!e.text||!!target} onClick={()=>s.clear()}><Trash2/></IconBtn>
      </div>
   </div>
   {showMap&&<PairMap q={target}/>}
   <textarea id="editor" style={showMap?{display:'none'}:undefined} ref={editor} aria-label="输入测试" autoComplete="off" spellCheck="false" readOnly={!!target||s.outState!=='off'}
     placeholder={target?'校准时不会输入文字':live?'在桌面敲一下试试…':'点击下方按键，或启动摄像头试打…'}
     onInput={()=>s.external()} onSelect={()=>s.selection()} onCompositionStart={()=>{s.composing=true;s.engine.flush()}}
     onCompositionEnd={()=>{s.composing=false;s.external();s.engine.flush()}}/>
   {target?.pair?<PairTrainer s={s} q={target}/>:target?<div className="teaching">
     <div className="stepTitle"><span>个人键位</span><strong id="target">{K.label(target.id)}</strong>
        <span>{target.single?'单键':(target.idx+1)+' / '+target.order.length}　已采集 {target.taken} / 2</span></div>
     <p id="stepText">{s.feedback||target.message||'按平常的方式敲击，也可点下方键帽单独校准。'}</p>
     <div className="steps">
       <button id="cancelLearn" onClick={()=>s.endTraining(false)}>取消</button>
       <button id="skip" onClick={()=>s.advance()}>跳过</button>
       <button className="accent" id="finish" onClick={()=>s.endTraining(true)}>应用并结束</button>
     </div>
    </div>:<>
    <div className="suggest">
      {s.outState!=='off'?<span className="warn3" role="status">{s.outLabel}</span>:s.edge?<div className="edgeChoice"><span>未输入，补入</span>{s.edge.choices.map(id=><button key={id} data-choice={id} onClick={()=>s.chooseEdge(id)}>{K.label(id)}</button>)}
        {assist}<button title="忽略本次敲击" aria-label="忽略本次敲击" onClick={()=>{s.edge=null;s.feedback='';s.notify()}}><X size={15}/></button></div>
        :s.liveHint&&live&&e.start===e.end&&e.start===s.liveHint.at+s.liveHint.raw.length&&e.text.slice(s.liveHint.at,e.start)===s.liveHint.raw?
          <><span>{s.liveHint.mode==='pinyin'?'拼音':'本机建议'}</span>{s.liveHint.choices.map(w=><button data-live-word={w} key={w} onClick={()=>s.useLiveHint(w)}>{w}</button>)}
            <button title="查看单键候选" aria-label="关闭本机建议" onClick={()=>{s.liveHint=null;s.notify()}}><X size={15}/></button></>
        :s.wordSuggestions?.length&&s.lastDecoded?<><span>{s.lastDecoded.changed?'还原或改为':'建议'}</span>{s.wordSuggestions.map(w=><button key={w} data-word={w} onClick={()=>s.chooseWord(w)}>{w}</button>)}{s.files&&s.remoteList&&<button title="预览将要发送的英文候选" id="cloudPreview" onClick={()=>s.previewCloud()}>AI 排序</button>}</>:s.hidden&&(s.micError||s.feedback)?<span>{s.micError||s.feedback}</span>:s.note?<span role="status">{s.note}</span>:options.length?<><span>改为</span>{options.map(k=><button key={k.id} onClick={()=>s.correct(k.id)}>{K.label(k.id)}</button>)}{assist}<small>{e.last.event.method==='compensated'?'仅改本次输入':'改选后学习落点'}</small></>:
        <span>{live?(s.mic==='on'?'声音定位敲击时刻，手指落点确定键位':'纯视觉 · 可开麦辅助轻敲'):'文字只写入本窗口，可随时复制'}</span>}
    </div>
    <div className="reading">
     <span className={'lastKey '+(previous?'hasKey':'')} id="lastKey">{previous?K.label(previous.id):<Keyboard/>}</span>
     <div className="picked"><b id="source">{previous?.detail||(live?'等待敲击':'键盘就绪')}</b>
      <span>{s.outState!=='off'?'Windows 输出不在此记录':live?'已识别 '+s.accepted+' 次，未采用 '+s.ignored+' 次':'摄像头和麦克风已关闭'}</span>
     </div>
     {live&&s.options.paper&&s.outState==='off'&&<button className="history study3" disabled={!s.live?.board||s.paused} id="naturalStudy" onClick={()=>s.startLine('train')}>自然练习</button>}
     <button className="history" id="history" onClick={()=>s.open('history')} title="查看识别记录"><History size={17}/>记录<ChevronRight size={15}/></button>
    </div>
   </>}
   </div>
  </div>
 </GlassCard>
}
const Key=memo(function Key({s,id,w,lit,active,training,cap,high,shift,trained}){
 const Icon=toolIcons[id]
 const alt=K.shifted[id]
 const text=K.label(id)
 const visible=id==='Backspace'||id==='Left'||id==='Right'||id==='Undo'||id==='Redo'?'':text
 return <button type="button" className={'keycap '+(id.length===1?'print':'fn')+(id==='f'||id==='j'?' home':'')+(lit?' hit':active?' near':training?' learn':cap?' on':'')+(trained?' trained':'')}
  data-key={id} style={{gridColumn:'span '+(w*4)}} aria-label={text} title={text+(trained?' · 已学习':'')}
  onMouseDown={e=>e.preventDefault()} onClick={()=>s.press(id)}>
   {Icon&&<Icon/>}
   {alt?<span className="pair"><small className={shift?'strong':''}>{alt}</small><span className={shift?'muted':''}>{id}</span></span>:visible}
  </button>
})
function Board({s}){
 const focus=s.live?.focus,preview=s.preview,shift=s.ed.shift,lesson=s.course,train=s.training||(lesson?{id:['run','tap','row'].includes(lesson.status)?lesson.cue:null}:null)
 const live=s.phase==='live'
 const last=s.options.mode===2&&!s.paused&&!lesson&&!s.trial?.active?s.lastContact:null
 const cue=s.trial?.active&&s.trial.probe?.cues[s.trial.probe.last]
 const pins=s.options.smart&&s.options.paper&&s.personal(s.live?.board)?.pins
 const trainedKeys=new Set(pins?Object.keys(pins).map(k=>k.slice(2)):[])
 return <section className="deck" aria-label="QWERTY 键盘">
  <div className={'deckTitle'+(s.options.paper&&live?' hasTilt':'')}>
   <div className="modes paperControl" role="group" aria-label="键盘定位">
    <button type="button" id="paper" disabled={!!train||!!s.trial?.active} aria-pressed={s.options.paper} onClick={()=>{if(!s.options.paper)s.switchPaper()}}>纸键盘</button>
    <button type="button" id="free" disabled={!!train||!!s.trial?.active} aria-pressed={!s.options.paper} onClick={()=>{if(s.options.paper)s.switchPaper()}}>空桌</button>
   </div>
   {lesson?<span className="legend">训练中 · 暂停输入</span>:<span className="legend"><i/>指尖<i/>{s.options.paper&&s.options.pads?'指腹':'候选'}<i/>已输入</span>}
   {live&&<span className="pending" id="candidate">{last?(last.pending?'待选 ':'上次 ')+last.choices.map(c=>K.label(c.id)).join(' / '):preview&&!s.paused?K.fingerName(preview.index)+'　'+K.label(preview.id):''}</span>}
   <div className="layoutTools">
    {live&&s.options.paper&&!train&&!s.trial&&<button id="pads" disabled={!s.live?.board||!!s.writing} title={s.padStatus} onClick={()=>s.openPads()}>{s.padDraft?'继续指腹校准':'指腹校准'}</button>}
    {live&&s.options.paper&&!train&&!s.trial&&<button id="tilt" disabled={!!s.writing} className={s.tiltStatus?.tone==='on'?'enabled':''} title={s.savedCourse?'恢复保留的训练进度':s.lens&&!s.useLens?'打开识别设置':'学习原地抬指引起的视差，验证真实换键'} onClick={()=>s.openCourse()}><ScanLine/>{s.tiltStatus?.button}</button>}
    {live&&s.options.paper&&s.lens&&s.useLens&&!train&&!s.trial&&!s.savedCourse&&<button id="rhythm" disabled={!s.live?.lensActive||s.paused||!!s.writing} title="学习自然敲击时 F 与 G 的实际落点" onClick={()=>s.beginRhythm()}>连打训练</button>}
    {live&&!lesson&&<button id="recenter" disabled={!!train} onClick={()=>s.reseat()} title="重新对齐双手"><Crosshair/>重新定位</button>}
    {live&&!train&&!s.trial&&<button id="pair" disabled={!s.live?.board||!!s.writing} onClick={()=>s.beginPair()} title="选择两个常混淆的相邻键，各敲三次">邻键校准</button>}
    {live&&!train&&!s.trial&&<button id="learn" disabled={s.options.paper&&!s.live?.board} onClick={()=>s.beginTraining()}><ScanLine/>个人校准</button>}
    {s.dirty&&!train&&!s.trial&&<button id="saveNow" className={s.writeError?'retryWrite':''} disabled={!!s.writing} onClick={()=>s.save()}><Save/>{s.writing?'保存中':s.writeError?'重试保存':s.lens&&s.lens!==s.savedLens?'保存补偿':'保存'}</button>}
    {!live&&<span><MousePointer2/>点击键帽可直接试用</span>}
   </div>
  </div>
  <div className="board" id="keyboard">
   {K.rows.map((row,i)=><div key={i} className="keyrow">
     {row.map(k=><Key s={s} key={k.id} id={k.id} w={k.w} shift={shift}
       lit={s.flash?.id===k.id} active={!train&&!s.paused&&focus?.id===k.id}
       training={cue===k.id||train?.id===k.id||!!(train?.pair&&(!train.id||train.complete)&&train.ids.includes(k.id))} trained={trainedKeys.has(k.id)||!!(train?.staged||s.offsets)[k.id]}
       cap={(k.id.startsWith('Shift')&&shift)||(k.id==='Caps'&&s.ed.caps)}/>)}
   </div>)}
   <div id="fingerLayer" aria-hidden="true">
     {K.homes.map((_,j)=><span className="finger" key={j} data-finger={j} title={K.fingerName(j)} hidden />)}
      {last?.point&&last.choices[0]?.ellipse&&<svg viewBox="0 0 15 5" preserveAspectRatio="none" className="landingSpread">
        <g transform={'translate('+last.point.x+' '+(last.point.y+2.5)+')'}>
          <ellipse cx="0" cy="0" rx="1" ry="1" transform={ellipseMatrix(last.choices[0].ellipse)} vectorEffect="non-scaling-stroke" />
          <circle r=".048"/>
        </g>
      </svg>}
   </div>
  </div>
 </section>
}
function Options({s}){
 const [confirm,ask]=useState(false)
 const range=(k,title,min,max,step,unit)=>(
  <div key={k} className="tune"><RangeSlider label={title+'　'+s.options[k]+unit} theme="dark" min={min} max={max} step={step}
   value={s.options[k]} name={k} onChange={v=>s.set(k,v)} color="#56dcff" showValue={false} size="sm"/></div>)
 return <>
   {s.options.paper&&!s.course&&!s.training&&!s.trial&&!s.writing&&<>
     <div className="switches">
       <Switch theme="dark" name="pads" label="动态指腹定位" checked={s.options.pads} onChange={()=>s.set('pads',!s.options.pads)} color="#2989fa" size="sm" labelSide="left"/>
       <Switch theme="dark" name="decoder" label="英文纠错和拼音候选" checked={s.options.decoder} onChange={()=>s.set('decoder',!s.options.decoder)} color="#2989fa" size="sm" labelSide="left"/>
       <Switch theme="dark" name="contactClock" label="5.0 敲击定时与落点修正" checked={s.options.contactClock} onChange={()=>s.set('contactClock',!s.options.contactClock)} color="#2989fa" size="sm" labelSide="left"/>
       {s.options.contactClock&&s.options.smart&&s.options.pads&&!s.options.gpuMesh&&<Switch theme="dark" name="ink" label="印刷字形辅助（实验）" checked={s.options.ink} onChange={()=>s.set('ink',!s.options.ink)} color="#2989fa" size="sm" labelSide="left"/>}
       <Switch theme="dark" name="contactGuard" label="过滤移手和重复敲击" checked={s.options.contactGuard} onChange={()=>s.set('contactGuard',!s.options.contactGuard)} color="#2989fa" size="sm" labelSide="left"/>
       <Switch theme="dark" name="tcn" label="时序辅助判敲" checked={s.options.tcn} onChange={()=>s.set('tcn',!s.options.tcn)} color="#2989fa" size="sm" labelSide="left"/>
       <Switch theme="dark" name="gpuMesh" label={'RTX GPU 引擎'+(s.gpuStatus==='connected'?' ('+(s.gpuMesh?.lastMs||0)+'ms)':s.gpuStatus==='fallback'?' · 已回退 CPU':s.gpuStatus==='connecting'?' · 启动中':'')} checked={s.options.gpuMesh} onChange={()=>s.set('gpuMesh',!s.options.gpuMesh)} color="#2989fa" size="sm" labelSide="left"/>
     </div>
     <MoreControls s={s}/>
     {s.options.pads&&<><div className="tunes padRange">{range('padStrength','指腹回退强度',40,150,5,'%')}</div>
     <p className="hint">橙点太靠近指尖时调高，太靠近手掌时调低。100% 为默认估计，会按镜头角度同时缩放高度视差与指腹回退。调整后会切换到匹配的个人样本。F/G 斜拍补偿优先处理对应食指。</p></>}
    </>}
    {s.lens&&s.options.paper&&!s.course&&!s.training&&!s.trial&&<div className="switches"><Switch theme="dark" name="useLens" label={K.fingerName(s.lens.index)+' · F/G 斜拍补偿'} checked={s.useLens} onChange={()=>s.toggleLens()} color="#2989fa" size="sm" labelSide="left"/></div>}
   {!s.options.paper&&<div className="switches">
    {[['smart','智能纠错'],['rotate','旋转 180°'],['mirror','左右镜像']].map(([k,title])=>
     <Switch key={k} theme="dark" label={title} name={k} checked={s.options[k]} onChange={v=>s.set(k,v)} color="#2989fa" size="sm" labelSide="left"/>)}
   </div>}
   <div className="tunes">
    {!s.options.paper&&range('pitch','整体键盘大小',70,135,5,'%')}
    {range('guard','边界保护',0,16,1,'%')}
    {range('sensitivity','敲击灵敏度',-5,5,1,'')}
    {range('lag','声音对齐',-100,100,10,' ms')}
   </div>
   <p className="hint">边界保护按键距计算。调高会减少直接猜键，也可能漏掉轻微偏移的敲击。设为 0 可关闭保护。声音比落点早时，增加对齐时间。{s.options.paper?'纸张的角度和大小由四角标记自动确定。':'修改键盘大小或画面方向后会重新定位。'}</p>
   <p className="storage" id="storage">{s.storage||('通用校准 '+Object.keys(s.offsets).length+' 个键。个人落点单独统计，保存后下次载入。')}</p>
   <div className="optionFoot">
    <button id="forget" disabled={!!s.training||!!s.course||!!s.trial||!!s.writing} onClick={()=>{if(confirm)s.resetLayout();ask(!confirm)}}>{confirm?'确认重置并删除本机配置':'恢复默认'}</button>
    {s.legacy&&<button id="import86" disabled={!!s.training||!!s.course||!!s.trial} onClick={()=>{ask(false);s.message('import')}}>导入 {s.legacy} {['1.2','1.1'].includes(s.legacy)&&s.options.paper?'键位和指腹':['1.0','0.9.2'].includes(s.legacy)&&s.options.paper?'键位和补偿':'键位'}</button>}
    <button id="save" disabled={!!s.training||!!s.course||!!s.writing} className="accent" onClick={()=>{ask(false);s.save()}}>保存配置</button>
   </div>
 </>
}
function Sheet({s}){
 const ref=useRef(null)
 useLayoutEffect(()=>{
   const d=ref.current
   d.showModal();return ()=>d.close()
 },[])
 const title={options:'识别设置',help:'开始打字',history:'本次识别记录',output:'Windows 输出',cloud:'DeepSeek 英文候选排序',spot:'DeepSeek 落点复核'}[s.panel]
 return <dialog ref={ref} onCancel={e=>{e.preventDefault();s.open('')}} onMouseDown={e=>{if(e.target===e.currentTarget)s.open('')}} aria-label={title}>
  <div className="dialogInner">
   <div className="dialogHead"><h2>{title}</h2>
    <IconBtn name="关闭" id="dismiss" onClick={()=>s.open('')}><X/></IconBtn>
   </div>
   {s.panel==='output'?<OutputPanel s={s}/>:s.panel==='cloud'?<CloudPanel s={s}/>:s.panel==='spot'?<LandingPanel s={s}/>:s.panel==='options'?<Options s={s}/>:s.panel==='history'?<>
     <Diagnostics s={s}/>
     <p className="hint">仅保留最近 30 次摄像头识别和手动纠正。打开记录时，暂停写入。</p>
     <div className="numbers"><span>声音 {s.knockCount}</span><span>已输入 {s.accepted}</span><span>未采用 {s.ignored}</span></div>
     {s.log.length===0?<p className="noEvents">尚无识别记录。打开摄像头，按平常的方式敲击桌面。</p>:s.log.map((e,i)=>
     <div className={'item '+e.type} key={i}><b>{e.key}</b><span>{e.detail}</span><time>{e.time}</time></div>)}
   </>:<>
    {s.options.paper?<><figure><img src="paper-preview.png" alt="纸键盘"/><figcaption>DeskTouch-A4.pdf · A4 横向 · 实际大小 100%</figcaption></figure>
    <div className="how"><Video/><p><b>先识别纸张</b>空格朝自己，四角黑框完整入镜。先移开双手，等「纸张已定位」。取景时也要看见手掌和手腕。输入时可以自由移手。</p></div>
    <div className="how"><Hand/><p><b>指腹定位</b>先用默认的 MediaPipe 追踪和动态指腹定位，保留「GPU 加速」。点「自然练习」，按平时的姿势打前五段。每段核对后点「确认并学习」，最后点「保存配置」。看到「个人落点生效」即可。练习可随时退出。</p></div>
    <div className="how"><ScanLine/><p><b>邻键或漏键</b>试打后直接补练最常混淆的两组键。蓝圈是指尖，橙点是估计落点。漏键多时，先看有效帧率和可判键帧数。麦克风只辅助对时，可开关各测一轮。</p></div>
    <div className="how"><ScanLine/><p><b>落点短测</b>在「试打对比」里选「落点短测」。按提示轻敲或只移手，十次敲击结束会自动评分。确认想保留的样本再保存。调试模式下，虚线圈显示上次估计落点的误差范围。</p></div>
    <div className="how"><Keyboard/><p><b>试打与验证</b>在「试打对比」选「落点短测」，每次轻敲一个字母，移手时不敲。普通试打可比较同一轮的 2.1 原始键、4.1 对照、5.0 原始键和文字。可换实体键盘打同一段。仅在主动勾选时保存本轮关节和练习记录。</p></div>
    <div className="how"><Hand/><p><b>两种落点复核</b>设置中可开启本机 PressureVision++ 查看指腹建议和试打对照。点「AI 落点」可请 DeepSeek 复核这一次，裁图要先在设置中开启，再逐次勾选确认。两者都不会自动输入。</p></div>
    <div className="how"><ScanLine/><p><b>旧版斜拍训练可选</b>启用时，对应食指优先走已有的 F/G 校准，不重复学习偏差。如要改用自然练习，可在设置里关闭该食指的斜拍补偿。</p></div>
    <div className="how"><ScanLine/><p><b>正视画面</b>点「正视」可看拉正的纸面和估计落点。手指悬空时仍有视差。切到透明键盘，蓝框应沿着纸上的键帽。若错位，铺平纸张、移开手并点重新定位。用纸胶带固定纸张边缘，避开角标。键盘位置不随手掌移动。</p></div></>:<>
    <figure><img src="hands-upright.png" alt="左右手指尖朝画面上方，拇指相对"/><figcaption>手指方向示意，实际操作时可以自然弯曲</figcaption></figure>
    <div className="how"><Video/><p><b>俯拍桌面</b>建议 75° 至 90°，指尖朝画面上方。方向颠倒时，在设置里选择旋转。</p></div>
    <div className="how"><Hand/><p><b>摆出熟悉的打字姿势</b>左手放在 ASDF，右手放在 JKL 及分号，停约一秒。双手一起换位后停稳，整块键盘会重新定位。</p></div>
    </>}
    <div className="how"><Keyboard/><p><b>观察下方键盘</b>启用指腹定位后，橙色光点对应估计落点，绿色表示已经输入。定位后，单手也能继续打字。可切换极简、透明键盘和调试，纸键盘另有正视画面。隐藏画面仍会追踪，停止才会关闭设备。</p></div>
    <div className="how"><Mic/><p><b>打开麦克风，轻敲桌面</b>声音和指尖动作一起确认输入。关麦或漏掉声音时，仍可通过指尖的下落和停稳判断。拇指敲空格，点一次 Shift 后再输入大写或符号。</p></div>
    <div className="how"><ScanLine/><p><b>试打对比</b>按提示打一次，新旧两个版本分别判断同一组手指动作。先看错键、漏键和多按，再决定是否需要校准。试打不改变输入区的文字。</p></div>
    <div className="how"><ScanLine/><p><b>经常打出隔壁键</b>点邻键校准，在屏幕选择两个相邻键，按提示在桌上各敲三次。检查圆点和方块的位置，灰点不采用。点「应用两键」后保存。纸键盘按本次机位和手指分别学习。再到「试打对比」选这两个键的补练。边界不清时，可点输入区下的候选补入，或继续打字跳过。</p></div>
    <div className="how"><ScanLine/><p><b>校准单个按键</b>点击个人校准，选择下方键帽，再敲目标键两次。也能通过输入框下的候选键纠正上一字符。</p></div>
    <p className="hint">按 Esc 可退出弹窗或校准，再按可停止摄像头。在设置里可选择单个 Windows 输入框，按 F8 立即停止。默认只在本机处理。</p>
   </>}
  </div>
 </dialog>
}
function ellipseMatrix([sx,sy,rho]){
 return 'matrix('+[sx,rho*sy,0,sy*Math.sqrt(1-rho*rho),0,0].join(' ')+')'
}
function App(){
 const [s]=useState(()=>new Studio())
 const [,set]=useState(0)
 const video=useRef(),canvas=useRef(),editor=useRef()
 useLayoutEffect(()=>s.attach(video.current,canvas.current,editor.current,()=>set(n=>n+1)),[s])
 return <div className="studio">
  <img src="tide.webp" className="tide" alt="" draggable="false"/>
  <Header s={s}/>
  <main className={s.hidden?'writing':''}>
   <div className={'upper'+(s.hidden?' noCamera':'')}>
    <Preview s={s} video={video} canvas={canvas}/>
    <TypingArea s={s} editor={editor}/>
   </div>
   <Board s={s}/>
  </main>
  <footer>
   <span className="privacy"><ShieldCheck/>{s.outState!=='off'?s.outLabel:s.panel==='spot'?(s.spot?.sent?'本次落点已请求复核':'待确认 · 尚未发送'):s.cloudNotice?'本次候选排序':s.spotPictures?'本机取景 · 裁图仅暂存内存':'本机识别，不保存影音'}</span>
   {s.padStatus&&<span id="padStatus" role="status" className={s.live?.personalActive?'personalOn':''}><i/>{s.padStatus}</span>}
   {s.tiltStatus&&<span role="status" id="tiltStatus" className={'lensStatus '+s.tiltStatus.tone}><i/>{s.tiltStatus.caption}</span>}
   {s.phase==='live'?<button onClick={()=>s.open('help')}><CircleHelp/>使用方法</button>:<span>摄像头已关闭</span>}
  </footer>
  {s.panel&&<Sheet s={s}/>}
 </div>
}
createRoot(document.getElementById('root')).render(<App/>)
