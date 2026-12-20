// The target selects a label after a complete stroke. Neither the key
// engine nor Gate receives the cue. The second sequence is never fitted.
const sequences=['fgffggfg','gfggffgf']
const median=a=>{const v=a.slice().sort((a,b)=>a-b);return (v[1]+v[2])/2}
export class Rhythm{
  constructor(T,K,lens,options,offsets){
    this.T=T;this.K=K;this.base=T.clean(lens)
    this.guard=options.guard/100;this.offsets={...offsets,f:undefined,g:undefined}
    this.index=this.base.index;this.sig=this.base.view
    this.rhythm=true;this.gate=new T.Gate()
    this.status='intro';this.stage=0;this.samples=[[],[]]
    this.error='';this.hint='';this.tip=null;this.model=null;this.stats=null
  }
  get group(){return this.samples[this.stage]}
  get count(){return this.group.length}
  get text(){return sequences[this.stage]}
  get cue(){return this.status==='run'?this.text[this.count]:null}
  get allow(){return !!(this.status==='report'&&this.model&&!this.error&&this.count===8)}
  interrupt(reason){
    this.gate.reset();this.tip=null;this.last=null;this.since=0
    if(this.status==='run')this.hint=reason
  }
  start(){
    if(this.status==='between')this.stage=1
    else if(this.status!=='intro')return
    this.status='run';this.interrupt('')
  }
  undo(){
    if(!this.count)return
    this.group.pop();this.status='run';this.stats=null;this.error=''
    if(!this.stage)this.model=null
    this.interrupt('')
  }
  skip(){
    if(this.stage&&this.status==='run'){
      this.interrupt('');this.group.push(null)
      if(this.count===8)this.evaluate()
    }
  }
  redo(){
    if(!this.stage)this.model=null
    this.samples[this.stage]=[];this.error='';this.stats=null;this.status='run';this.interrupt('')
  }
  feed(hand,board,t){
    if(this.status!=='run')return
    const T=this.T
    if(!T.matches(this.sig,board))return this.interrupt('请恢复训练时的纸张与镜头位置')
    const raw=T.measure(hand,board,t)
    if(!raw)return this.interrupt('请露出食指和手腕，进度已保留')
    const corrected=T.project(this.base,raw)
    this.tip={raw,corrected:T.personal(this.model||this.base,corrected)}
    const out=this.gate.push(corrected)
    this.since||=t
    if(!out?.tap){
      if(!this.gate.ground&&!this.gate.rise&&!this.gate.wait)this.hint='先把食指放稳在 F 或 G 上'
      else if(t-this.since>4300)this.hint='抬起后再敲一次，等下个字母亮起'
      else if(this.hint.startsWith('先把')||!this.last)this.hint=''
      return
    }
    if(this.last!=null&&t-this.last<210){this.hint='两次太近，请再敲当前键';return}
    this.last=t;this.since=t
    const p=out.tap
    if(p.uncertain&&!this.stage){this.hint='未看清落点，请再敲当前键';return}
    this.hint=''
    this.group.push(p.uncertain?null:{x:p.x,y:p.y})
    if(this.count<8)return
    this.interrupt('')
    if(this.stage)this.evaluate()
    else this.fit()
  }
  fit(){
    const xs=['f','g'].map(k=>this.group.filter((_,i)=>this.text[i]===k).map(p=>p.x))
    const centres=xs.map(median)
    this.model=this.T.clean({...this.base,centres})
    const spread=xs.map((a,i)=>median(a.map(x=>Math.abs(x-centres[i]))))
    if(!this.model||Math.max(...spread)>.23||this.group.filter(p=>Math.abs(p.y)>.42).length>1){
      this.model=null;this.status='fail'
      this.error='两键落点重叠或太分散。请对准纸上 F 和 G 重试，原补偿已保留。'
    }else this.status='between'
  }
  score(m){
    const board={paper:true},K=this.K
    let ok=0,wrong=0,blocked=0,f=0,g=0
    for(const [i,p] of this.group.entries()){
      const point=this.T.personal(m,p)
      const keys=point?K.rank(board,this.index,point,this.offsets):[]
      if(!keys.length||K.boundaryCheck(board,point,this.index,keys,this.offsets,this.guard)){blocked++;continue}
      const key=keys[0].id
      if(key===this.text[i]){ok++;if(key==='f')f++;else g++}
      else wrong++
    }
    return {ok,wrong,blocked,f,g}
  }
  evaluate(){
    const before=this.score(this.base),after=this.score(this.model)
    this.stats={before,after};this.status='report'
    if(Math.min(after.f,after.g)<3||after.ok<before.ok||after.wrong>before.wrong)
      this.error='验证没有通过。需每键至少命中 3 / 4，且命中不减少、错键不增加。原补偿保持不变。'
  }
}
