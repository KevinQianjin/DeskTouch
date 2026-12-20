import React from 'react'
import {Fingerprint,Check,ArrowRight,RotateCcw} from 'lucide-react'
const K=window.DeskKeys,T=window.DeskTilt,P=window.DeskPads
const rows=[[4,3,2,1,0],[5,6,7,8,9]]
export function PadLesson({s}){
 const q=s.course,run=q.status==='run',tap=q.status==='tap',row=q.status==='row',review=q.status==='review',intro=q.status==='intro'
 const ready=!s.paused&&T.matches(q.sig,s.live?.board)
 const wrongView=!!s.live?.board&&!T.matches(q.sig,s.live.board)
 const cmd=(op,j)=>()=>s.padAction(op,j)
 const current=K.fingerName(q.index)
 const label=i=>i%5?K.label(K.homes[i]):i===0?'左空格':'右空格'
 const rowSeq=P?.ROW_TARGETS?.[q.index]?.map(K.label).join('/')
 const poseNote=q.pose&&q.pose.weight>.2?'（已识别镜头仰角 '+Math.round(q.pose.elevationDeg)+'°，自动修正视差）':''
 const help=s.paused?'已暂停，点预览旁的继续按钮':!s.live?.board?'请露出纸张四个角标，已完成的手指会保留':
   wrongView?'视角已变。请恢复原位置，或重新采集。':
   row?(q.hint||'把'+current+'指腹放稳在 '+K.label(q.cue)+' 中心'):
   tap?(q.hint||'先把'+current+'放稳在'+label(q.index)+'上'):
   review?'点下方任意一指可补敲两次或跨排校准。未校准的手指使用通用估计。':
   run?'指腹放在对应键中心，停稳约半秒。可以分手完成。':
   '把指腹自然放在主键行，拇指放在空格上。可以只校准一只手。'+poseNote
 return <section className="tiltLesson padLesson" id="padLesson" aria-label="十指指腹校准">
   <div className="tiltHeading">
    <strong><Fingerprint size={18}/>{row?current+' · 跨排 '+K.label(q.cue):tap?current+' · '+label(q.index):review?'确认指腹落点':'指腹校准'}</strong>
    {review&&s.canActivate?<button className="go" id="savePads" onClick={()=>s.exitCourse('save')}><Check size={15}/>保存并返回输入</button>:
     <button id="holdPads" onClick={()=>s.exitCourse('hold')}>{intro?'退出':'稍后继续'}</button>}
   </div>
   <div className="padMiddle">
    <div className="padProgress">
      <span>{row?'跨排校准 · '+q.rowTargets.map(K.label).join(' '):tap?'单指补敲':intro?'主键行与空格':review?'已校准':'停稳后自动记录'}</span>
      <b aria-live="polite" id="padCount">{row?q.rowStep+' / '+q.rowTargets.length:tap?q.taps.length+' / 2':q.count+' / 10 指'}</b>
    </div>
    <p id="padCue" className={!ready?'tiltWarn':''}>{help}</p>
    <div className="padHands">{rows.map((group,n)=>
      <div className="padHand" key={n}><span>{n?'右手':'左手'}</span>
       {group.map(j=>{
         const v=q.entries[j],mode=(tap||row)&&j===q.index?'current':v?'done':''
         return <button key={j} type="button" className={'padCell '+mode} id={'padFinger'+j}
          aria-label={K.fingerName(j)+' '+label(j)+(v?' 已校准':' 未校准')} disabled={!(review||run)||!ready}
          title={K.fingerName(j)+(review||run?'，点此单独校准':'')} onClick={cmd('tap',j)}>
          <b>{label(j)}</b><small>{v?(v.rows?'已跨排':v.n?'已补敲':'已定位'):K.fingerName(j).slice(2)}</small>
          <i style={{width:(v?100:100*q.progress[j])+'%'}}/>
         </button>
       })}
      </div>)}</div>
   </div>
   <div className="tiltActions">
    {!intro&&<button id="discardPads" onClick={()=>s.exitCourse('discard')}>放弃</button>}
    {(review||wrongView)&&<button id="restartPads" onClick={cmd('restart')}><RotateCcw size={14}/>重采</button>}
    {review&&q.count<10&&<button id="morePads" disabled={!ready} onClick={cmd('run')}>补齐</button>}
    {intro&&<><span>无需开麦</span><button id="startPads" className="go" disabled={!ready} onClick={cmd('run')}>开始定位 <ArrowRight size={14}/></button></>}
    {run&&<button id="reviewPads" className="go" disabled={!q.count} onClick={cmd('review')}>{q.count?'先用这 '+q.count+' 指':'等待放稳'}</button>}
    {tap&&rowSeq&&<button id="rowPads" disabled={!ready} title="依次停稳多个相邻键，同时校准指尖高度与指腹距离" onClick={cmd('row',q.index)}>跨排校准 {rowSeq}</button>}
    {(tap||row)&&<button id="cancelTap" onClick={cmd(q.count?'review':'run')}>返回</button>}
    {review&&<button id="sessionPads" disabled={!s.canActivate} onClick={()=>s.exitCourse('session')}>仅本次启用</button>}
   </div>
 </section>
}
