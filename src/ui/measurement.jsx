import {Probe,ProbeSummary,MotionReport} from './probe'
import React,{useState,useLayoutEffect} from 'react'
import {ArrowRight,Check,Keyboard,X,RotateCcw,ShieldCheck,ChevronRight} from 'lucide-react'
const A=window.DeskPractice,K=window.DeskKeys,P=window.DeskPrecision
const fmt=(v,dec=1)=>Number.isFinite(v)?(v*100).toFixed(dec)+'%':'—'
const show=k=>k===' '?'␣':k
const text=t=>[...t].map(show).join('')
const variantName={gpu:'RTMPose',depth:'通用深度',d405:'近距深度',mesh:'指腹网格',plain:'关闭指缘',webgl:'MediaPipe · GPU',cpu:'MediaPipe · CPU'}
function SourcePicker({s,q}){
 const main=['quick',...(s.options.paper?['probe']:[]),'train','english','pair','ten','digits','random','pinyin','idle']
 const both=['quick','english','digits','random','pinyin'].includes(q.kind)
 return <div className="measurePick">
   <select aria-label="试打项目" id="lesson" value={q.kind} disabled={q.actual.length>0||q.blocked>0}
     onChange={e=>s.startLine(e.target.value,0,q.physical)}>
     {main.filter(k=>q.physical?['quick','english','digits','random','pinyin'].includes(k):true).map(k=>
       <option value={k} key={k}>{k==='pair'?s.recentPair.join(' / ').toUpperCase()+' 补练':A.label[k]}</option>)}
   </select>
   {both?<div className="seg3" aria-label="试打设备">
     <button id="paperTrial" aria-pressed={!q.physical} disabled={!s.live?.board||!!q.actual.length} onClick={()=>s.startLine(q.kind,q.line,false)}>镜头</button>
     <button id="physicalTrial" aria-pressed={q.physical} disabled={!!q.actual.length} onClick={()=>s.startLine(q.kind,q.line,true)}>实体</button>
   </div>:<span className="taskSource">{variantName[q.source]}</span>}
  </div>
}
function Active({s,q}){
 const [focus,set]=useState(false)
 const idle=q.kind==='idle',blind=['pinyin','english','digits','random'].includes(q.kind)
 return <>
  <div className="measureBody">
   <div className="referenceLine"><span>{idle?'观察误触':q.kind==='train'?'建议先练前五段 · 每段后确认':'照下面的顺序打一遍'}</span>
    <span>{q.lineCount>1?(q.line+1)+' / '+q.lineCount:''}</span>
   </div>
   <div className={'copyLine'+(idle?' quietLine':'')} id="phrase">{idle?'让手指静放，再移手、抬手。期间不要敲键。':q.target}</div>
   {q.physical?<div tabIndex={0} role="textbox" aria-label="实体键盘试打区" aria-multiline="false" id="physicalPad"
     onFocus={()=>{set(true);s.refocus()}} onBlur={()=>{set(false);s.resetPhysical()}}
     onKeyDown={e=>s.physicalEvent(e,true)} onKeyUp={e=>s.physicalEvent(e,false)}>
     {q.final||<span>{focus?'已聚焦，开始打字':'点此处后再用实体键盘打字'}</span>}
   </div>:<div className="liveLine" id="actual" aria-label="本轮输入">
     {q.actual?(q.final?text(q.final):<span>已清空</span>):<span>{idle?'已触发 0 次':s.paused?'已暂停':q.mixed?'设备发生变化，本轮仅供参考':'等待第一击…'}</span>}
   </div>}
   <div className="referenceLine">
     <span>{q.physical?'仅本框聚焦时接收 · 回车结束':idle?'结束后查看每分钟多打':'已收到 '+q.actual.length+' 击'+(q.blocked?' · 待选 '+q.blocked:'')}</span>
     <span>{q.decode?'本机词典':blind?'原始键序':q.physical?'实体键盘':q.mic==='on'?'声音辅助':'纯视觉'}</span>
   </div>
   {q.physical&&s.active?.running&&<label className="jointConsent" title="只在试打框聚焦时比较按下、松开、指尖动作和敲击声的时刻。不保存逐键资料，也不改变纸键盘校准。">
     <input id="timingRef" type="checkbox" disabled={!!q.actual} checked={!!q.clock}
      onChange={e=>s.setReference(e.target.checked)}/>同步比较指尖动作与实体按键时刻（仅本轮）
   </label>}
   {!q.physical&&<label className="jointConsent" title="保存本轮关节、时刻、练习文本与识别记录，供本地回放，不含图像和音频">
    <input id="recordTrial" type="checkbox" disabled={!!q.actual.length||!!q.blocked} checked={!!q.recording}
      onChange={e=>s.setRecordTrial(e.target.checked)}/>保存本轮关节和试打记录
   </label>}
  </div>
  <div className="measureActions">
    {!q.physical&&s.options.paper&&!q.actual.length&&!q.blocked?<button id="quickProbe" onClick={()=>s.startLine('probe')}>落点短测</button>:q.lineCount>1?<button id="nextPrompt" onClick={()=>s.startLine(q.kind,(q.line+1)%q.lineCount,q.physical)}>换一段</button>:<span/>}
    <button id="testEnd" className="accent" onClick={()=>s.testEnd(true)}>结束并评分 <ArrowRight size={15}/></button>
  </div>
 </>
}
function Review({s,q}){
 const selected=q.proposed.filter(v=>v.checked).length
 if(!q.proposed.length)return <p className="fineprint">未取得可配对的落点。请确认纸张已定位，再按自己的节奏敲击。</p>
 return <section className="learnBatch">
   <div className="measureActions">
     <span>{q.learned?'已学习 '+q.learned+' 个落点'+(s.dirty?' · 待保存':''):'已选 '+selected+' / '+q.proposed.length+' 个落点'}</span>
     {q.learned?<button className="accent" id="saveStudy" disabled={!!s.writing||!s.dirty} onClick={()=>s.save()}><Check size={15}/>{s.dirty?'保存配置':'已保存'}</button>:
      <button disabled={!selected} id="confirmPractice" className="accent" onClick={()=>s.teachPractice()}>确认并学习</button>}
   </div>
   {q.learned>0&&q.undoStudy&&<button disabled={!!s.writing} onClick={()=>s.undoStudy()}>撤销本轮学习</button>}
    {!q.learned&&!!q.probeNegatives?.length&&<label className="jointConsent"><input type="checkbox" checked={!!q.useNegatives} onChange={e=>{q.useNegatives=e.target.checked;s.notify()}}/>确认移手时没有敲键，学习这些干扰动作</label>}
    {!q.learned&&<><p className="fineprint">仅勾选你确定敲对的键。黄色为待复核，按下的位置不确定时请跳过。</p>
   <div className="practiceKeys">
    {q.proposed.map((p,i)=><button key={i} className={p.review?'verifyKey':''} aria-pressed={p.checked}
      title={'第 '+(p.position+1)+' 击 · '+K.fingerName(p.event.index)+' · 候选 '+K.label(p.event.id)}
      onClick={()=>{p.checked=!p.checked;s.notify()}}>
      {p.review&&p.event.id!==p.key?K.label(p.event.id)+'→':''}{p.key==='Space'?'␣':K.label(p.key)}{p.review&&p.event.id===p.key?' ?':''}
    </button>)}
   </div></>}
 </section>
}
function Paired({s,v}){
 if(!v)return null
 return <details className="breakdown" open>
   <summary>实体对照 · {v.paper.n} 字符 · {v.sessions} 个时段</summary>
   <p>相同机位配置与题目，按每段首次配对统计。</p>
   <p>原始错误率　纸面 {fmt(v.paper.raw)}　实体 {fmt(v.physical.raw)}</p>
   <p>最终错误率　纸面 {fmt(v.paper.final)}　实体 {fmt(v.physical.final)}</p>
   <p>每分钟正确字符　纸面 {Math.round(v.paper.cpm)}　实体 {Math.round(v.physical.cpm)}</p>
   <p>修正次数　纸面 {v.paper.manual}　实体 {v.physical.manual}</p>
   {v.raw95&&<p>原始差值的 95% 区间　{(100*v.raw95[0]).toFixed(2)} 至 {(100*v.raw95[1]).toFixed(2)} 个百分点</p>}
   {v.final95&&<p>最终差值的 95% 区间　{(100*v.final95[0]).toFixed(2)} 至 {(100*v.final95[1]).toFixed(2)} 个百分点</p>}
   <p>{!v.enough?'至少两个时段，配对题段去重后累计 1,000 字符才作初评。':v.within?'达到初步可用门槛，仍需更多独立试打。':v.meets?'平均值达标，但置信区间仍较宽。':'与实体键盘仍有差距。'}</p>
   {s.dirty?<button className="action3" id="savePairs" disabled={!!s.writing} onClick={()=>s.save()}>保存配置和对照计数</button>:<p>对照计数已保存，不含试打文本。</p>}
  </details>
}
function Results({s,q}){
 const r=q.report,a=r.raw
 const learns=['train','ten','pair','probe'].includes(q.kind)
 const allow=!learns&&q.kind!=='idle'&&q.mode==='paper'
 const rows=q.physical?[['实体原始',a],['实体最终',r.final]]:
   [['2.1 原始',r.old],[q.options.settings.contactClock?'5.0 原始':'4.1 基线',a],...(r.control?[[r.control.enabled?'5.0 对照':'4.1 对照',r.control.raw]]:[]),['最终文字',r.final],...(r.variant?[[variantName[q.variant],r.variant]]:[]),...(r.temporal?[['时序对照',r.temporal]]:[]),...(r.pressure?[['指腹复核',r.pressure.raw]]:[])]
 const label={unsettled:'弱跟随',lifting:'抬手',carried:'跟随动作',sliding:'滑过',uncertain:'动作不确定',sweep:'功能键掠过',echo:'同一次敲击','move':'移手','waiting':'未就绪','silent':'缺少动作','similar':'多指接近','outside':'界外','unstable':'未落稳','merged':'合并','lost':'追踪丢失','boundary':'边界待选','weak':'轻微动作'}
 const reasons=Object.entries(r.counts).filter(([key])=>label[key]).map(([key,n])=>label[key]+' '+n)
 const top=A.common(a.confusions),miss=A.common(a.missing),track=r.tracking
 const next=(q.line+1)%q.lineCount
 return <>
  <div className="measureBody resultBody">
   {q.mixed||q.interrupted?<p className="warn3">本轮设备、机位或状态有变化，已排除实体对照。</p>:null}
   {r.probe&&<><ProbeSummary r={r.probe}/>{!q.mixed&&!q.interrupted&&<Review s={s} q={q}/>}</>}
    {r.probe?null:q.kind==='idle'?<div className="idleResult"><b>{q.actual.length} 次误触</b><p>{(q.elapsed/1000).toFixed(1)} 秒 · 每分钟 {(r.idleRate||0).toFixed(1)} 次</p></div>:<>
    <table className="score3" id="scores"><thead><tr><th>同一轮</th><th>错键</th><th>漏键</th><th>多打</th><th>错误率</th></tr></thead>
     <tbody>{rows.map(([name,d])=><tr key={name}><th>{name}</th><td>{d.wrong}</td><td>{d.missed}</td><td>{d.extra}</td><td>{fmt(d.cer)}</td></tr>)}</tbody>
    </table>
    {r.control&&<div className="scoreNote" id="filterScore">按对 {a.ok}/{a.n} · 同一批画面 {r.control.enabled?'5.0':'4.1'} 对照  {r.control.raw.ok}/{a.n}</div>}
    {r.reviews&&<div className="scoreNote">光流定时 {r.reviews.optical} · 慢帧复核 {r.reviews.inspected}/{r.reviews.queued} · 确认 {r.reviews.resolved}{q.options.settings.ink?' · 字形证据 '+r.reviews.ink:''}</div>}
    <div className="scoreNote">{q.physical?'手动修正 '+q.manual+' 次':'邻键 '+a.near+' · 前三命中 '+a.top3+'/'+a.n+' · 待选 '+q.blocked}　{Math.round(r.final.cpm||0)} 正确字符/分</div>
   </>}
   {r.probe&&<p className="fineprint">每个字母只敲一次。按时段计分，移手时不应出字。</p>}
   {r.motion&&<MotionReport r={r.motion} track={track}/>}
    {r.clock&&<details className="compare3" open><summary>实体按键对时 · {r.clock.n} 次按下</summary>
     <p>配对到指尖运动峰值 {r.clock.visual.n} 次　{r.clock.visual.n?'中位差 '+r.clock.visual.p50+' ms':''}</p>
     <p>配对到敲击声 {r.clock.sound.n} 次　{r.clock.sound.n?'中位差 '+r.clock.sound.p50+' ms':''}</p>
     <p>按下到松开 {r.clock.hold.n} 次　{r.clock.hold.n?'中位 '+r.clock.hold.p50+' ms':''}</p>
     <p>负值表示传感器信号较早。只检查时间，附近运动不一定是触键，不套用实体键盘的落点。</p>
   </details>}
   {r.pressure&&<p className="fineprint">本机指腹复核完成 {r.pressure.done} / {r.pressure.asked} 击，找到接触区 {r.pressure.hits} 次。若采用建议，改键 {r.pressure.changed} 次，补入 {r.pressure.inserted} 次，错误总数{r.pressure.raw.total===a.total?'不变':(r.pressure.raw.total<a.total?'减少 ':'增加 ')+Math.abs(r.pressure.raw.total-a.total)+' 个'}。未更改实际输入。</p>}
   {r.temporal&&<p className="fineprint">时序模型由 {q.timeModel.examples} 个确认动作训练，仅作对照。</p>}
   {r.outline&&r.outline.found>0&&<p className="fineprint">连续画面看清指缘 {r.outline.found} 击，微调首选落点 {r.outline.used} 击。{q.variant==='plain'?'「关闭指缘」使用同一批动作，不应用轮廓修正。':''}</p>}
   {r.variant&&q.variant!=='plain'&&<p className="fineprint">旁路模型覆盖 {fmt(r.coverage)} 的帧，仅供观察。</p>}
   {top.length>0&&<p className="confusions">常见错键　{top.slice(0,3).map(([k,n])=>text(k)+' ×'+n).join('　')}</p>}
   {miss.length>0&&<p className="confusions">常漏按键　{miss.slice(0,4).map(([k,n])=>text(k)+' ×'+n).join('　')}</p>}
   {track&&track.frames>=20&&track.visible<track.frames*.55&&<p className="warn3">超过四成画面没有可用指尖。先让手掌、手腕和纸张同时入镜。</p>}
   {track&&track.frames>=20&&track.fresh<18&&a.missed>0&&<p className="warn3">有效帧率偏低，快速落指可能落在两帧之间。请增加光照或切换追踪方式对照。</p>}
   {!learns&&!q.physical&&q.mode==='paper'&&r.pairs.length>0&&<div className="measureActions">{r.pairs.map(({ids})=>
     <button className="targetedPractice" key={ids.join()} disabled={!s.live?.board||s.paused}
       onClick={()=>{s.recentPair=ids;s.startLine('pair')}}>补练 {ids.join(' / ').toUpperCase()}</button>)}</div>}
   {learns&&!r.probe&&!q.mixed&&!q.interrupted&&<Review s={s} q={q}/>}
   {learns&&(q.mixed||q.interrupted)&&<p className="fineprint">保留了先前的落点。本轮未用于学习，待定位稳定后可单独重试。</p>}
   {q.comparison&&<Paired s={s} v={q.comparison}/>}
   <details className="breakdown">
    <summary>查看键序与拒绝原因</summary>
    <div className="outputLine">目标　<code>{text(q.target)||'静放'}</code></div>
    {!q.physical&&<div className="outputLine">2.1　 <code>{text(q.oldText)||'—'}</code></div>}
    <div className="outputLine">原始　<code>{text(q.actual)||'—'}</code></div>
    {r.variant&&<div className="outputLine">{variantName[q.variant]}　<code>{text(q.shadowText)||'—'}</code></div>}
    {r.pressure&&<div className="outputLine">指腹　<code>{text(r.pressure.text)||'—'}</code></div>}
    <div className="outputLine">最终　<code>{text(q.final)||'—'}</code></div>
    {q.kind==='pinyin'&&<p>仅评估拼音按键。测最终汉字请到 Windows 输出 → 系统拼音 → 打开中文对照。</p>}
    {reasons.length>0&&<p>{reasons.join(' · ')}</p>}
    {r.latency.n>0&&<p>取像到判键　中位 {r.latency.p50} ms　P95 {r.latency.p95} ms</p>}
    {!q.physical&&<p>待选可能已计入漏键。没有触发的动作无法仅凭目标文字归因。</p>}
    {track&&<p>有效 {track.frames} 帧 · {track.fresh!=null?track.fresh+' fps':'帧率样本不足'}　可定位 {track.locked} 帧　有指尖 {track.visible} 帧　双手 {track.both} 帧　可判键 {track.ready} 帧{q.mic==='on'?'　声音脉冲 '+track.knocks+' 次':''}</p>}
    {!q.physical&&a.n>0&&<p>首选命中 {a.ok}/{a.n}　前三命中 {a.top3}/{a.n}　手动修正 {r.manual} 次　词典改字 {r.edits} 次</p>}
   </details>
   {s.logNotice&&<p className="fineprint" id="logNotice">{s.logNotice} {!s.files&&s.lastTrialLog&&<button id="exportLog" onClick={()=>s.downloadTrialLog()}>导出</button>}</p>}
   {q.truncated&&<p className="warn3">本轮记录达到帧数上限，回放只覆盖已记录的部分。</p>}
  </div>
  <div className="measureActions">
    <button id="retry" disabled={!q.physical&&!s.live?.board||s.paused} onClick={()=>s.startLine(q.kind,q.line,q.physical)}><RotateCcw size={14}/>重试</button>
    {allow&&<button id="compareOther" disabled={q.physical&&!s.live?.board} onClick={()=>s.startLine(q.kind,q.line,!q.physical)}><Keyboard size={15}/>{q.physical?'用镜头':'用实体键盘'}</button>}
    {q.lineCount>1?<button id="nextLine" className="accent" onClick={()=>s.startLine(q.kind,next,q.physical)}>下一段<ChevronRight size={14}/></button>:
    <button onClick={()=>s.startLine(q.physical?'english':'train',0,q.physical)}>{q.physical?'英文盲测':'自然练习'}</button>}
  </div>
 </>
}
export function Trial({s}){
 const q=s.trial
 return <section className="measure" aria-label="试打与校准">
   <div className="measureHeader">
     {q.active?<SourcePicker s={s} q={q}/>:<strong>{A.label[q.kind]} · {q.physical?'实体键盘':'识别结果'}</strong>}
     <button className="exitMeasure" id="exitTrial" aria-label="结束试打，返回输入" onClick={()=>s.testEnd(false)}><X size={17}/></button>
   </div>
   {q.active?q.probe?<Probe s={s} q={q} key={q.started}/>:<Active s={s} q={q}/>:<Results s={s} q={q}/>}
 </section>
}
