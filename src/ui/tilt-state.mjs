// Camera feed, training results and saved profiles have different lifetimes.
// Only report "active" after the live key engine has accepted this exact model.
export function activationAllowed(s,matches){
  const q=s.course
  return !!(s.active?.running&&s.options.paper&&!s.paused&&!s.panel&&!s.writing&&q?.allow&&
    q.model&&matches(q.model.view,s.live?.board))
}

export function lensStatus(s){
  const l=s.lens,d=s.savedCourse,q=s.course
  const state=(tone,caption,button='斜拍训练')=>({tone,caption,button})
  if(q?.pad)return state('quiet',q.allow?'指腹校准待应用 · 暂停输入':'指腹校准中 · 暂停输入')
  if(q){
    if(q.allow)return state('ready','验证通过 · 请选择保存或仅本次启用')
    if(q.error)return state('warn','本次验证未通过 · 未应用')
    return state('quiet','训练期间暂停输入')
  }
  if(!s.options.paper)return l||d?state('quiet','空桌模式 · 斜拍补偿仅用于纸键盘'):null
  const pending=d?.allow?'已通过，待启用':d?.error?'未通过，待重试':d?'训练未完成':''
  const resume=d?.allow?'启用结果':'继续训练'
  if(!l){
    if(pending)return state('warn',pending+' · 未启用补偿',resume)
    if(s.profileError)return state('warn','配置读取失败 · 补偿未启用')
    return s.phase==='live'?state('quiet','F/G 斜拍补偿未启用'):null
  }
  const name=(l.index===1?'左':'右')+'手食指 F/G'
  const stored=l===s.savedLens&&s.useLens===s.savedEnabled
  const scope=s.writing?.lens===l?'正在保存':s.writeError?'保存失败，请重试':stored?'已保存':'仅本次'
  const describe=(tone,detail,button='斜拍训练')=>{
    const text=[name,detail,scope]
    if(pending)text.push('新训练'+pending)
    return state(s.writeError?'warn':tone,text.join(' · '),pending?resume:button)
  }
  if(!s.useLens)return describe('quiet','补偿已关闭','补偿已关闭')
  if(s.phase!=='live')return describe('quiet','待启动摄像头')
  if(s.paused||s.panel||s.training||s.trial&&!s.trial.active)return describe('quiet','补偿暂停')
  if(!s.live?.board)return describe('quiet','待定位纸张','等待定位')
  if(s.lensMismatch)return describe('warn','视角已变，补偿暂停','重新训练')
  if(s.live.lensActive&&s.appliedLens===l)return describe('on',l.centres?'斜拍补偿中 · 连打已启用':'斜拍补偿中','斜拍补偿中')
  return describe('quiet','正在确认补偿')
}
