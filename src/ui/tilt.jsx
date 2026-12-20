import React from 'react'
import {ScanLine,Check,ArrowRight,RotateCcw,Undo2} from 'lucide-react'
const T=window.DeskTilt
const mark=['F 原地抬放','G 原地抬放','F / G 换键']
const which=i=>i===1?'左手食指':'右手食指'
const act=(s,id)=>()=>s.courseAction(id)

function Traces({s,q}){
 const trail=s.tiltTrail
 const xy=p=>[150+(p.x-5.75)*48,57+p.y*48]
 const path=k=>trail.filter(v=>v[k]).map(v=>xy(v[k]).join(',')).join(' ')
 const tip=q.tip
 const point=k=>tip?.[k]?xy(tip[k]):null
 const a=point('raw'),b=point('corrected')
 const describe=p=>p?(T.idAt(p)?.toUpperCase()||'区外'):'—'
 const name=q.cue
 return <div className="tiltScope">
   <svg viewBox="0 0 300 114" className="tiltTrace" role="img" aria-label="原始指尖轨迹与补偿后的纸面投影">
    {['d','f','g','h'].map((id,i)=><g key={id} transform={'translate('+(78+48*i)+' 57)'}>
       <rect x="-22" y="-22" width="44" height="44" rx="7" fill={id===name?'#ffdd8733':'#eefaff0a'} stroke={id===name?'#ffd786':'#c7edff75'}/>
       <text x="0" y="6" textAnchor="middle" fill={id===name?'#ffe19e':'#bdcdf3'} fontSize="17" fontWeight="600">{id.toUpperCase()}</text>
    </g>)}
    <path d="M6 57H42M258 57H294M150 3V25M150 89V111" stroke="#adcdff60" strokeDasharray="3 4"/>
    <polyline points={path('raw')} fill="none" stroke="#ffbd78" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
    {q.model&&<polyline points={path('corrected')} fill="none" stroke="#71fadb" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>}
    {a&&<circle cx={a[0]} cy={a[1]} r="7" fill="none" stroke="#ffbd78" strokeWidth="2.6"/>}
    {b&&<circle cx={b[0]} cy={b[1]} r="5" fill="#71fadb" stroke="#0b274e" strokeWidth="1.5"/>}
   </svg>
   <div className="tiltLabels">
    <span><i/>原始 {describe(tip?.raw)}</span>
    {q.model?<span><i/>补偿 {describe(tip?.corrected)}</span>:<span>收集原始轨迹</span>}
   </div>
 </div>
}
function Totals({q}){
 const d=q.stats
 if(!d)return null
 const final=d.swap!=null
 return <>
   <div className="tiltScores" id="tiltScores">
    <span>{final?'换键验证':'原地抬放'}</span><span>原始</span><span>补偿后</span>
    {final?<><span>换键落点命中</span><b>{d.rawSwap} / 20</b><b>{d.swap} / 20</b>
      <span>完整抬落命中</span><b>—</b><b>{d.full} / 20</b></>:
     <><span>落回原键</span><b>{d.rawRest} / {d.total}</b><b>{d.rest} / {d.total}</b>
       <span>空中仍在原键</span><b>{d.before} / {d.total}</b><b>{d.after} / {d.total}</b>
       <span>中位漂移</span><b>{d.drift.toFixed(2)} 键</b><b>{d.residual.toFixed(2)} 键</b></>}
   </div>
   <div className="tiltBreakdown" id="tiltBreakdown">
    {d.perKey.map((r,i)=>{
     const key=i?'G':'F'
     return <div key={key} className={q.error&&i===q.weak?'weak':''}>
        <b>{key}</b>{final?<span>完整抬落 {d.fullByKey[i]} / 10</span>:<span>抬起 {r.lifts}/4　落回 {r.rest}/4</span>}
     </div>
    })}
   </div>
 </>
}
export function TiltLesson({s}){
 const q=s.course
 const stage=q.stage,run=q.status==='run',intro=q.status==='intro',between=q.status==='between'
 const ready=s.live?.board&&!s.paused
 const misaligned=ready&&q.sig&&!T.matches(q.sig,s.live.board)
 const canContinue=!!ready&&!misaligned
 const ref=which(q.index)
 const current=q.cue.toUpperCase()
 const other=q.index===1?'右手':'左手'
 const help=!s.live?.hands?.[q.index===1?0:1]&&s.live?.hands?.[q.index===1?1:0]&&q.hint.startsWith('请露出')?
   '只看到'+other+'，请露出'+ref+'和手腕，或重新选择手指':q.hint
 const info=s.paused?'已暂停，点击预览旁的继续按钮':!ready?'请让纸上四角入镜，已完成的次数保留':misaligned?'角度已变，请放回原位或重新开始':help
 const failed=q.status==='fail'
 const second=between&&stage===1,whole=failed&&!q.stats
 const completed=q.lastExtra==null?'F / G 采集完成':(q.lastExtra?'G':'F')+(q.replacing?' 已重新采集':' 已补采 4 次')
 const beginText=stage===0?'下一组 G':'开始换键'
 return <section className="tiltLesson" id="tiltLesson" aria-label="斜拍训练">
  <div className="tiltHeading">
    <strong><ScanLine size={18}/>{intro?'斜拍训练':run?(q.extra?(q.replacing?'重采 ':'补采 ')+current:mark[stage]):second?completed:between?'本组完成':failed?(whole?'选择要重采的键':'需要补采'):q.error?'验证未通过':'验证通过'}</strong>
    {q.allow&&s.canActivate?
      <button id="applyTilt" className="go" onClick={()=>s.exitCourse('save')}><Check size={15}/>保存并返回输入</button>:
      <button id="exitTilt" onClick={()=>s.exitCourse('hold')}>{intro?'退出':q.allow?'保留结果':'稍后继续'}</button>}
  </div>
  {intro?<div className="tiltIntro">
    <p>用同一根食指完成三组动作。训练期间暂停输入。</p>
    <div className="tiltPlan">{['F','G','F ⇄ G'].map((label,i)=><div key={label}><b>{label}</b><span>{i===2?'换键':'原地抬放'} × {i===2?20:q.reps}</span></div>)}</div>
    <div className="tiltChoice"><span>训练手指</span>
      <div className="modes">{[1,6].map(j=><button id={'tiltHand'+j} key={j} aria-pressed={q.index===j} onClick={()=>s.beginCourse(j,q.pace,q.reps)}>{which(j)}</button>)}</div>
    </div>
    <div className="tiltChoice"><span>每键抬放</span>
      <div className="modes">{[12,20].map(n=><button id={'tiltReps'+n} key={n} aria-pressed={q.reps===n} onClick={()=>s.beginCourse(q.index,q.pace,n)}>{n===12?'快速 12 次':'标准 20 次'}</button>)}</div>
    </div>
    <div className="tiltChoice"><span>换键节奏</span>
      <div className="modes">{[1800,2600].map(p=><button id={'tiltPace'+p} key={p} aria-pressed={q.pace===p} onClick={()=>s.beginCourse(q.index,p,q.reps)}>{p===1800?'常规 1.8 秒':'慢速 2.6 秒'}</button>)}</div>
    </div>
   </div>:run?<div className="tiltRun">
    <div className="tiltTarget">
     <strong id="tiltTarget">{current}</strong>
     <div><b>{ref}</b><p id="tiltCue">{info||(stage===2?'移到 '+current+' 并落稳，等提示换键':'在 '+current+' 上原地抬起，落回后稍停')}</p></div>
     <span id="tiltCount" aria-live="polite">{q.count}<small> / {q.goal}</small></span>
    </div>
    <div className="tiltRail" role="progressbar" aria-label={stage===2?'本次换键计时':'本组进度'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((stage===2?q.fraction:q.count/q.goal)*100)}><i style={{width:(stage===2?q.fraction:q.count/q.goal)*100+'%'}}/></div>
    <Traces s={s} q={q}/>
   </div>:between?<div className="tiltBrief">
    <p className="tiltDone"><Check size={16}/>{second?'空中位置仅供参考，下一步验证落键':mark[stage]+'　'+q.reps+' / '+q.reps}</p>
    {stage===1?<><Totals q={q}/><p>先放稳 G，再跟提示换键。每 {q.pace/1000} 秒换一次，落稳后等下个字母。</p></>:
     <><p className="tiltNext">F <ArrowRight size={24}/> G</p><p>下一组把{ref}放在 G 上，按自己的速度抬起再落回。请保持镜头和纸张不动。</p></>}
   </div>:<div className="tiltBrief">
    <Totals q={q}/>
    {failed&&!q.stats&&<p className="tiltDone">F 已采集 {q.groups[0].length} 次　G 已采集 {q.groups[1].length} 次</p>}
    <p className={q.error?'tiltWarn':''} id="tiltVerdict">{q.error||(!canContinue?info:ref+' · 仅限 F/G。点右上角保存并启用，下次启动后自动载入。')}</p>
    {failed&&<p>{!canContinue?info:whole?'只重采一个键，另一键的进度保留。':'抬起并落回 '+q.stats.pairs+'/8，至少 4 次，每键至少 1 次。'}</p>}
    {q.stats?.unstable>0&&<p>有 {q.stats.unstable} 次未停稳，已计入未命中。</p>}
   </div>}
   <div className="tiltActions">
    {intro?<><span>{!ready?info:'无需开麦'}</span><button id="tiltStart" className="go" disabled={!ready} onClick={act(s,'start')}>开始训练 <ArrowRight size={15}/></button></>:
     <>
     {q.allow?<button id="discardTilt" onClick={()=>s.exitCourse('discard')}>放弃结果</button>:
      <button id="tiltRestart" onClick={act(s,'restart')}><RotateCcw size={14}/>重新开始</button>}
     {(run||between)&&<button id="tiltUndo" disabled={!q.count} onClick={act(s,'undo')}><Undo2 size={14}/>撤回一次</button>}
     {run&&<span>{q.extra?'另一键已保留':(stage+1)+' / 3 组'}</span>}
     {failed&&['F','G'].map((k,i)=><button key={k} className={i===q.weak||q.weak==null?'go':''} id={'tiltAdd'+k} disabled={!canContinue} onClick={act(s,'add'+k)}>{whole?'重采':'补采'} {k} {whole?q.reps:4} 次</button>)}
     {q.status==='report'&&q.error&&<button id="tiltAddWeak" disabled={!canContinue} onClick={act(s,q.weak?'addG':'addF')}>补采 {q.weak?'G':'F'} 4 次</button>}
     {between&&<button className="go" id="tiltNext" disabled={!canContinue} onClick={act(s,'start')}>{canContinue?beginText:'请恢复定位'}</button>}
     {q.status==='report'&&<button id="tiltRetry" className={q.error?'go':''} disabled={!canContinue} onClick={act(s,q.error&&q.pace===1800?'slow':'redo')}>{!canContinue?'请恢复定位':q.error&&q.pace===1800?'慢速重试':'重试换键'}</button>}
     {q.allow&&<button id="sessionTilt" disabled={!s.canActivate} onClick={()=>s.exitCourse('session')}>仅本次启用</button>}
    </>}
   </div>
 </section>
}

export function RhythmLesson({s}){
 const q=s.course,run=q.status==='run',intro=q.status==='intro',between=q.status==='between'
 const ref=which(q.index),ready=!s.paused&&T.matches(q.sig,s.live?.board)
 const info=s.paused?'已暂停，请先继续输入':!ready?'请恢复训练时的镜头和纸张位置':''
 const report=q.status==='report',d=q.stats
 return <section className="tiltLesson" id="rhythmLesson" aria-label="F G 连打训练">
   <div className="tiltHeading">
     <strong><ScanLine size={18}/>{q.allow?'连打验证通过':q.error?'暂未应用':between?'已学习两个落点':q.stage?'独立验证':'F / G 连打训练'}</strong>
     {q.allow&&s.canActivate?
      <button className="go" id="applyRhythm" onClick={()=>s.exitCourse('save')}><Check size={15}/>保存并返回输入</button>:
      <button id="exitRhythm" onClick={()=>s.exitCourse('hold')}>{intro?'退出':'稍后继续'}</button>}
   </div>
   {report?<div className="tiltBrief">
     <div className="tiltScores" id="rhythmScores">
       <span>验证落点</span><span>当前设置</span><span>连打学习后</span>
       <span>命中</span><b>{d.before.ok} / 8</b><b>{d.after.ok} / 8</b>
       <span>错键</span><b>{d.before.wrong}</b><b>{d.after.wrong}</b>
       <span>未输入</span><b>{d.before.blocked}</b><b>{d.after.blocked}</b>
     </div>
     <p className={q.error?'tiltWarn':''}>{q.error||info||'仅验证落点。保存后点「试打对比」，测完整的输入过程。'}</p>
   </div>:<div className="tiltBrief">
     {run?<div className="tiltTarget">
       <strong id="rhythmTarget">{q.cue.toUpperCase()}</strong>
       <div><b>{ref}</b><p id="rhythmCue">{info||q.hint||'按平常节奏敲，亮起下一个再继续'}</p></div>
       <span id="rhythmCount" aria-live="polite">{q.count}<small> / 8</small></span>
     </div>:<p className={q.error?'tiltWarn':''}>{q.error||info||(between?'再敲一组新顺序，仅用于验证。这组从 G 开始。':'用'+ref+'按顺序敲。先学 8 次落点，再换顺序验证 8 次。')}</p>}
     <div className="rhythmKeys" aria-label="敲击顺序">{[...(between?'gfggffgf':q.text)].map((k,i)=>
       <b key={i} className={run&&i===q.count?'now':!between&&i<q.count?q.group[i]?'done':'missed':''}>{k.toUpperCase()}</b>)}</div>
     <p className="rhythmNote">{run?(q.stage?'若敲后没有推进，可点「记为漏键」。':'重复字母也要抬起再敲。敲错可撤回。'):between?'请先将手指放稳，再开始验证。':'先轻放在 F 上，再抬起敲下。无需开麦。'}</p>
   </div>}
   <div className="tiltActions">
     {!intro&&<button id="dropRhythm" onClick={()=>s.exitCourse('discard')}>放弃</button>}
     {run||between?<button id="undoRhythm" disabled={!q.count} onClick={act(s,'undo')}><Undo2 size={14}/>撤回一次</button>:null}
     {run&&!!q.stage&&<button id="skipRhythm" disabled={!ready} onClick={act(s,'skip')}>记为漏键</button>}
     {(intro||between)&&<button className="go" id="startRhythm" disabled={!ready} onClick={act(s,'start')}>{intro?'开始连打':'开始验证'}<ArrowRight size={15}/></button>}
     {(report||q.error)&&<button id="retryRhythm" disabled={!ready} onClick={act(s,'redo')}>重试本组</button>}
     {q.allow&&<button id="sessionRhythm" disabled={!s.canActivate} onClick={()=>s.exitCourse('session')}>仅本次启用</button>}
   </div>
 </section>
}
