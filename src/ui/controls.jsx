import React,{useState} from 'react'
import {Keyboard,ArrowRight,ShieldCheck} from 'lucide-react'
const A=window.DeskPractice,P=window.DeskPrecision
function ApiKey({s}){
 return <div className="line3">
    <span>{s.cloudSession?'本次密钥已设置':s.cloudReady?'使用环境密钥':s.panel==='options'?'发送前逐次确认':'未设置 API 密钥'}</span>
    <span className="measureActions">
      {s.cloudSession&&<button className="action3" id="clearSession" disabled={!!s.remote} onClick={()=>s.sessionKey(true)}>清除临时密钥</button>}
      <button className="action3" id="setSession" disabled={!!s.remote} onClick={()=>s.sessionKey()}>{s.cloudSession?'更换密钥':'本次设置密钥'}</button>
    </span>
  </div>
}
export function MoreControls({s}){
 const p=s.personal(s.live?.board)
 const edges=Object.values(p?.outline||{}).reduce((n,a)=>n+a.length,0)
 const stops=React.useMemo(()=>p?.stops?.length?window.DeskContact.train(p.stops):null,[p])
 const enabled=p?.outline&&window.DeskOutline.fit(p.outline)
 return <div className="precisionPane">
  <div className="line3">
    <b>输入方式</b>
    <div className="seg3" aria-label="文字处理">
     {[['english','英文'],['pinyin','拼音'],['literal','原样']].map(([k,l])=><button key={k}
       id={'input-'+k} aria-pressed={s.inputMode===k} onClick={()=>{s.resetWords();s.inputMode=k;s.dirty=true;s.notify()}}>{l}</button>)}
    </div>
  </div>
  <p className="fineprint">{s.inputMode==='literal'?'直接保留按键，适合代码、数字、网址和拼写测试。':
   s.inputMode==='pinyin'?'输入区保留拼音原文。在 Windows 输出中选择系统拼音，由当前输入法组词。':
   s.dictionaryFailed?'词典未能载入，暂时保留原始文字。':!s.options.decoder?'英文纠错已关，保留原始文字。':
   '敲空格后检查英文拼写。只有落点或弱敲击提供支持时才自动改字，点原词可还原。'}</p>
  <div className="line3">
    <span>个人落点　<b>{p?P.count(p)+' 个样本':s.people.length?'此视角未匹配':'通用估计'}</b></span>
    {s.active?.running&&s.live?.board&&<button id="study" className="action3" onClick={()=>s.startLine('train')}>自然练习<ArrowRight size={14}/></button>}
  </div>
  {(p||!s.options.smart)&&<div className="line3"><label className="jointConsent"><input type="checkbox" checked={!!s.options.smart}
    onChange={()=>s.set('smart',!s.options.smart)}/>使用本视角样本</label>
    {p&&<button className="action3" id="forgetSamples" onClick={()=>s.removePersonal()}>重置本组</button>}</div>}
  {p?.pins&&<div className="line3"><span>邻键定位　{[...new Set(Object.keys(p.pins).map(name=>name.slice(2).toUpperCase()))].join(' · ')}</span>
    <button className="action3" id="forgetPins" onClick={()=>s.removePins()}>仅清除邻键定位</button></div>}
  {s.lens&&s.useLens&&s.live?.lensActive&&<p className="fineprint">已启用 F/G 补偿。该食指的落点由旧校准处理，不重复学习。</p>}
  {p&&s.options.smart&&s.options.tcn&&<p className="fineprint">{window.DeskTemporal.ready(p.temporal)?'已可比较个人时序模型，日常输入不受影响。':'时序对照需要至少 32 个有效动作和 24 个伴随动作，目前 '+(p.temporal?.positive.length||0)+' 和 '+(p.temporal?.negative.length||0)+' 个。'}</p>}
  {s.options.contactClock&&s.options.paper&&<p className="fineprint" id="contactState">
    {s.options.smart&&s.options.tcn&&(stops?'个人敲击辅助已启用。':'个人敲击辅助需 20 组有效样本并通过检验，当前 '+(p?.stops?.length||0)+' 组。')}
    {s.options.ink&&s.options.pads&&s.options.smart&&!s.options.gpuMesh?'请短暂移开双手，让镜头读取纸上字形。':''}
  </p>}
  {!s.options.gpuMesh&&<section className="spotOpt">
    <div className="line3"><b>MediaPipe 手部追踪</b><label className="jointConsent">
      <input id="glToggle" type="checkbox" checked={!!s.options.webgl} onChange={e=>s.set('webgl',e.target.checked)}/>GPU 加速</label></div>
    <p className="fineprint" id="glState">{!s.options.webgl?'CPU 追踪，保留关节深度。':s.glBlocked?'加速不可用，已用 CPU。':
      s.inputSource==='webgl'?'GPU 加速中，保留关节深度。':'自动选择可用的图形加速。'}切换引擎会切换个人样本，无需安装 Python。</p>
  </section>}
  {!s.options.gpuMesh&&s.options.paper&&s.options.pads&&s.options.smart&&<section className="spotOpt">
    <div className="line3"><b>指缘定位</b><label className="jointConsent">
      <input type="checkbox" id="outlineToggle" checked={s.options.outline!==false}
        onChange={e=>s.set('outline',e.target.checked)}/>用轮廓微调</label></div>
    <p className="fineprint" id="outlineState">{s.options.outline===false?'已关闭，保留个人落点样本。':
      enabled?'已验证 '+Object.keys(enabled.bins).length+' 组指键组合。可在「试打对比」查看同一轮关闭指缘的成绩。':
      '已确认 '+edges+' 个清晰轮廓。自然练习时从手指两侧估算中心，留出样本验证后才微调。未验证时仍用原落点。'}</p>
  </section>}
  {s.options.gpuMesh&&<div className="line3"><b>GPU 试打对照</b>
   <select aria-label="GPU 试打对照" id="depthMode" value={s.depthMode} onChange={e=>s.changeDepth(e.target.value)}>
     <option value="gpu">只追踪手部</option><option value="depth">通用深度</option>
     <option value="d405">D405 近距深度</option><option value="mesh">WiLoR 指腹网格</option>
   </select>
  </div>}
  {s.options.gpuMesh&&<p className="fineprint">{s.gpuStatus==='fallback'?'GPU 不可用或失去追踪，已切换 CPU。核对运行环境后可重新开启。':
    s.depthMode==='mesh'?'需自行提供已获授权的 MANO 和 WiLoR 模型，仅在试打中另行评分。':
    s.depthMode==='gpu'?'追踪手部关节。GPU 暂停或断开时自动切回 CPU。':'附加模型单独评分，不改变日常输入。'}</p>}
  {s.files&&<section className="spotOpt">
    <div className="line3"><b>本机指腹复核</b><label className="jointConsent">
      <input type="checkbox" id="pressureCheck" disabled={!s.active?.running||s.options.gpuMesh} checked={['ready','starting'].includes(s.pressure.state)}
        onChange={e=>s.pressure.enable(e.target.checked)}/>PressureVision++</label></div>
    <p className="fineprint" id="pressureState">{s.options.gpuMesh?'请先关闭 RTX GPU 引擎。可同时使用 MediaPipe 的 GPU 加速。':
      s.pressure.state==='starting'?'启动本机模型中…':
      s.pressure.state==='ready'?'GPU 已就绪 · 找到接触区 '+s.pressure.hits+' / '+s.pressure.tries+' 次 · 最近 '+s.pressure.ms+' ms。建议需点选，试打另计成绩。':
      s.pressure.state==='failed'?'本机压力模型未能运行，已保留原判断。请检查 GPU.md。':
      '实验功能。启动摄像头后可开，自动转正暂存在内存里的手部小图，仅在本机估计接触区。默认关闭。'}</p>
  </section>}
  {s.files&&<section className="spotOpt">
    <div className="line3"><b>DeepSeek 落点复核</b>
      <label className="jointConsent"><input id="spotCapture" type="checkbox" checked={s.spotPictures}
         onChange={e=>s.setPictures(e.target.checked)}/>准备局部裁图</label>
    </div>
    <ApiKey s={s}/>
    <p className="fineprint">字母待选或打错时，点「AI 落点」可在本机选择实际按键并学习。开启裁图后在内存短暂保留键区，停止摄像头后关闭。每次先预览，确认才发送。原样、练习和系统输出时停用。</p>
  </section>}
  <div className="line3">
    <span>Windows 输出</span><button className="action3" id="openOutput"
      disabled={!s.live?.board||!s.files||s.paused} onClick={()=>s.open('output')}>选择输入框<ArrowRight size={14}/></button>
  </div>
  <p className="fineprint">启动摄像头并定位纸张后可用。默认只写入本窗口。DeepSeek 仅在你确认当次预览后使用。</p>
 </div>
}
export function Diagnostics({s}){
 const p=A.latency(s.lastLatency),g=s.gpuMesh?.stats||{},f=A.latency(s.frames.delay)
 const origin={captureTime:'相机采集',presentationTime:'画面提交',callback:'浏览器回调'}[s.frames.origin]||'影帧'
 return <div className="diagnostics">
  <div className="line3"><strong>{s.inputSource==='gpu'?'GPU · RTMPose':s.inputSource==='webgl'?'GPU · MediaPipe':'CPU · MediaPipe'}</strong><span>有效帧率 {s.fps||'—'} fps</span></div>
  {f.n>0&&<p>{origin}到追踪　中位 {f.p50} ms · P95 {f.p95} ms{s.frames.sequence?' · 同帧预览':''}</p>}
   {p.n>0&&<p>{origin}到输入　中位 {p.p50} ms · P95 {p.p95} ms</p>}
  {s.mic==='on'&&<p>自动音画对齐　{(s.live?.lagEstimate||0)>0?'+':''}{s.live?.lagEstimate||0} ms</p>}
  <p>跳过 {s.replayStats.skipped||0} 帧　过期或机位变化 {(g.stale||0)+(s.replayStats.stale||0)+(s.replayStats.epoch||0)}　重复 {(g.duplicate||0)+(s.replayStats.duplicate||0)}　回退 {g.fallback||0}</p>
 </div>
}
export function OutputPanel({s}){
 const [mode,select]=useState(s.inputMode==='pinyin'?'ime':'raw')
 return <section className="precisionPane">
   <div className="line3"><b>仅限一个已选输入框</b><div className="seg3">{[['raw','原样'],['ime','系统拼音']].map(([k,l])=>
   <button key={k} aria-pressed={mode===k} onClick={()=>select(k)}>{l}</button>)}</div></div>
   <p>{mode==='ime'?'请先打开 Windows 拼音输入法。送出小写字母、数字与空格，由输入法处理选词。':'送出英文字母、数字、空格与可打印的英文标点。不会自动纠错或转发快捷键、删除、回车。'}</p>
   {mode==='ime'&&<div className="line3"><span>练习最终汉字 · 48 段</span>
     <button id="openHanzi" className="action3" disabled={!s.files} onClick={()=>s.openHanzi()}>打开中文对照<ArrowRight size={15}/></button></div>}
   <p>先打开本地空白文档，与 DeskTouch 并排显示。点击下方按钮，约 3 秒后检测你当前选中的输入框。请勿用于密码、支付、终端或消息发送窗口。</p>
   <p><ShieldCheck size={16}/> 无法核实、切换输入框、修饰键按下或跟踪中断时停止。两分钟无输入也会停止。随时按 <kbd>F8</kbd> 停止。</p>
   <div className="measureActions">
     <button className="action3" onClick={()=>s.startLine('quick')}>先在本窗口试打</button>
     <button className="action3 accent" id="armOutput" disabled={!s.files||!s.live?.board||s.paused} onClick={()=>s.arm(mode)}>开始选择目标</button>
   </div>
 </section>
}
export function LandingPanel({s}){
  const d=s.spot
  if(!s.spotValid)return <section className="precisionPane"><p role="status">本次落点已失效，未更改输入。</p>
    <button className="action3" onClick={()=>s.open('')}>返回输入</button></section>
  const k=window.DeskKeys,f=v=>v>0?'+'+(v/100).toFixed(2):(v/100).toFixed(2)
  return <section className="precisionPane landingReview">
    <div className="line3"><b>{d.pending?'待确认的字母':'已输入 '+k.label(d.stroke.id)}</b><span>{k.fingerName(d.data.finger)}</span></div>
    <div className="spotStats">
      <div className="spotGrid"><span>候选</span><span>横向</span><span>纵向</span><span>本机分数</span></div>
      {d.data.keys.map(r=><div key={r.key} className="spotGrid"><strong>{k.label(r.key)}</strong>
        <span>{f(r.dx)}</span><span>{f(r.dy)}</span><span>{r.score<0?'无':r.score+'/100'}</span></div>)}
    </div>
    <p className="fineprint">指腹相对键中心的偏移，向右、向下为正。单位为键距。接近方向 {d.data.direction.map(f).join(' / ')}。</p>
    {!d.sent&&s.options.smart&&<div className="measureActions" id="localLabel">
      <span>本机确认并学习</span>
      {d.data.keys.map(r=><button type="button" key={r.key} className="action3" disabled={!!s.remote}
        onClick={()=>s.confirmLocal(r.key)}>{k.label(r.key)}</button>)}
    </div>}
    {d.url?<div className="spotWithImage">
      <img width="224" height="224" src={d.url} alt="本次敲击的局部裁图，将按此预览原样发送" draggable={false}/>
      <div>
        <label className="jointConsent"><input type="checkbox" id="spotUseImage" disabled={d.sent} checked={d.includeImage}
          onChange={e=>{d.includeImage=e.target.checked;s.notify()}}/>附上这张裁图</label>
        <p className="fineprint">224 × 224 像素，画面可能含手指和纸面。请检查后再勾选。</p>
      </div>
    </div>:<p className="fineprint">{s.spotPictures?'这次没有匹配的取景，仅可发送落点数字。':'本次没有裁图。需在敲击前到识别设置开启「准备局部裁图」。'}</p>}
    {d.prefix&&<label className="jointConsent"><input id="spotUsePrefix" type="checkbox" disabled={d.sent} checked={d.includeText}
      onChange={e=>{d.includeText=e.target.checked;s.notify()}}/>附上英文前文 <code>「{d.prefix}」</code></label>}
    <p className="fineprint">将发给 DeepSeek 的内容为候选字母、手指编号、方向、偏移及本机分数{d.includeImage?'、上方裁图':''}{d.includeText?'、所选前文':''}。使用你的 API 账户计费。结果不训练模型。</p>
    {!s.cloudReady&&<ApiKey s={s}/>}
    <p id="spotStatus" role="status">{s.remote?'正在复核，返回可取消等待…':s.cloudNotice||'等待确认 · 输入已暂停'}</p>
    <div className="measureActions">
      <button className="action3" id="spotReturn" onClick={()=>s.open('')}>{s.remote?'取消等待':'返回输入'}</button>
      {d.choice?<button className="action3 accent" id="applySpot" onClick={()=>s.useSpot()}>采用 {k.label(d.choice)}</button>:
        !d.sent&&<button className="action3 accent" id="askSpot" disabled={!s.cloudReady||!!s.remote} onClick={()=>s.askSpot()}>仅发送这一次</button>}
    </div>
  </section>
}
export function CloudPanel({s}){
 const list=s.remoteList
 return <section className="precisionPane">
   <p>只发送下方英文内容到 DeepSeek，按你的 API 账户计费。本次排序不会写入系统，也不会教给落点模型。</p>
   {list&&<><div className="line3"><span>前文</span><code>{list.prefix||'无'}</code></div>
   <div className="line3"><span>候选</span><code>{list.words.join(' · ')}</code></div></>}
   {!s.cloudReady&&<ApiKey s={s}/>}
   <p role="status">{s.cloudNotice}</p>
   <div className="measureActions"><button className="action3" onClick={()=>s.open('')}>返回本机候选</button>
     <button id="cloudSend" className="action3 accent" disabled={!list||!s.cloudReady||!!s.remote} onClick={()=>s.requestRemote()}>{s.remote?'排序中…':'仅发送这一次'}</button>
   </div>
 </section>
}
