import React,{useLayoutEffect,useState} from 'react'
const K=window.DeskKeys,D=window.DeskProbe
export function Probe({s,q}){
 const run=q.probe
 const [step,change]=useState(()=>D.current(run,performance.now()))
 useLayoutEffect(()=>{
   const tick=()=>{
     if(s.trial!==q||!q.active)return
     if(s.paused||document.hidden||q.mixed){q.interrupted=true;s.testEnd(true);return}
     const t=performance.now(),n=D.current(run,t)
     if(n>=run.cues.length&&t>=run.end+D.tail){s.testEnd(true);return}
     if(n!==run.last){run.last=n;change(n);s.notify()}
   }
   tick()
   const id=setInterval(tick,65)
   return ()=>clearInterval(id)
 },[s,q])
 const cue=run.cues[step]
 return <>
   <div className="measureBody probeBody">
     <div className="referenceLine"><span>按提示轻敲一次，自动换键</span><span>{Math.min(12,Math.max(0,step+1))} / 12</span></div>
     <div className={'probeCue'+(cue?'':' quietCue')} aria-live="polite">
       {step<0?'准备双手':step>=12?'正在评分':cue?cue.toUpperCase():'只移手，不敲'}
     </div>
     <div className="probeSteps">{run.cues.map((c,i)=><i key={i} data-state={i===step?'current':i<step?'done':'future'}/>)}</div>
     <div className="referenceLine"><span>有漏判也请继续</span><span>已收到 {q.events.filter(e=>e.t>=run.start&&e.t<run.end).length} 击</span></div>
     <label className="jointConsent"><input id="recordTrial" type="checkbox" disabled={step>=0||!!q.actual.length||!!q.blocked}
       checked={!!q.recording} onChange={e=>s.setRecordTrial(e.target.checked)}/>保存本轮关节与判定，不含影像声音</label>
   </div>
   <div className="measureActions"><span>仅在确认后学习</span><button id="testEnd" onClick={()=>s.testEnd(true)}>提前结束</button></div>
 </>
}
export function ProbeSummary({r}){
 return <div className="probeReport">
   <strong>单次响应 {r.one}/{r.expected}　按对 {r.correct}　移手误触 {r.idle}</strong>
   <p>未出字 {r.expected-r.one-(r.reasons.multiple||0)}　多打 {r.extra}　邻键 {r.reasons.near||0}　前三命中 {r.top3}/{r.expected}</p>
   <div className="probeList">{r.slots.map((v,i)=><span key={i} data-good={['right','idleOk'].includes(v.reason)}>
     {v.goal.toUpperCase()||'移手'} · {v.seen.map(K.label).join(' ')||({missing:'未追踪',idleOk:'正常',weak:'弱动作',quiet:'未见敲击',boundary:'待选',unclear:'多指接近'}[v.reason]||'未输出')}
   </span>)}</div>
 </div>
}
export function MotionReport({r,track}){
 const names={copy:'取帧',fork:'分流',queue:'排队',landmarks:'关节模型',recovery:'找回手部',surface:'共享画面',energy:'局部变化',registration:'纸张',outline:'轮廓',worker:'追踪总计',receive:'收到帧',display:'显示',flow:'光流',decision:'判断',total:'取帧至判定',luma:'灰阶'}
 return <details className="breakdown">
   <summary>高速采样 {r.fps||'—'} fps　关节 {track?.fresh||'—'} fps</summary>
   <p>采样间隔 P95　{r.p95||'—'} ms · 光流轨迹有效 {r.tracked}/{r.attempts} · 高速丢弃 {r.drops}</p>
   <p>提交时有前后轨迹 {r.observed}/{r.submitted} · 光流定位 {r.optical} 击</p>
   <p>采样按最近两秒计算。下表为最近 90 次的中位与 P95 耗时，单位 ms。</p>
   {Object.entries(r.stages).map(([k,v])=><div key={k}>{names[k]||k}　{v[0]} / {v[1]}</div>)}
 </details>
}
