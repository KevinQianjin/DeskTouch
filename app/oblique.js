/* DeskTouch 1.1 · Local index-finger parallax experiment.
   Positions are measured in paper key pitches. Lift is dimensionless.
   No microphone event, predicted key or text is used as a training label. */
(function(root,make){
  const api=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.DeskTilt=api;
})(globalThis,function(){
  'use strict';
  const clip=(x,l,h)=>Math.min(h,Math.max(l,x));
  const len=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
  const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
  const sub=(a,b)=>a.map((v,i)=>v-b[i]);
  const mag=v=>Math.sqrt(dot(v,v));
  const med=values=>{const v=values.slice().sort((a,b)=>a-b);return (v[(v.length-1)>>1]+v[v.length>>1])/2;};
  const avg=(s,key)=>med(s.map(p=>p[key]));
  const centre=s=>({x:avg(s,'x'),y:avg(s,'y'),v:s[0].v.map((_,i)=>med(s.map(k=>k.v[i]))),t:s.at(-1).t,
    pad:s.every(p=>p.pad)?{shape:[0,1].map(i=>med(s.map(p=>p.pad.shape[i]))),scale:s[0].pad.scale,ref:s[0].pad.ref}:null});
  const F=5.25,G=6.25,N=20,holdout=4;
  const idAt=p=>Math.abs(p.y)>=.5?'':Math.abs(p.x-F)<.5?'f':Math.abs(p.x-G)<.5?'g':'';
  const valid=(v,n,b)=>Array.isArray(v)&&v.length===n&&v.every(a=>Number.isFinite(a)&&Math.abs(a)<=b);
  // Relative depth and curvature are predictors. Absolute x/y never enter
  // the lift estimator, so a lateral translation alone is not a lift.
  function measure(hand,board,t){
    if(!board?.paper||!hand?.visible[1]||hand.span<.032||hand.facing<-.10)return null;
    const p=hand.p,q=board.grid(p[8]),scale=3/hand.span;
    const arc=k=>(p[8][k]-2*p[7][k]+p[6][k])*.48;
    const z=i=>p[8].z-p[i].z;
    const v=[z(6),z(5)*.7,z(7),arc('x'),arc('y')].map(x=>x*scale);
    if(!valid(v,5,6)||![q.x,q.y,t].every(Number.isFinite))return null;
    return {x:q.x,y:q.y,t,v,pad:hand.pad||null};
  }
  // Only paper geometry and fitted coefficients can leave the session.
  function view(board){
    if(!board?.paper||board.corners?.length!==4)return null;
    return [Number(board.flipX),Number(board.flipY),board.pitch,...board.corners.flatMap(p=>[p.x,p.y])];
  }
  function matches(sig,b){
    const v=view(b);
    return !!(v&&sig&&sig[0]===v[0]&&sig[1]===v[1]&&Math.abs(v[2]/sig[2]-1)<.085&&
      v.slice(3).every((q,i)=>Math.abs(q-sig[3+i])<Math.max(.014,sig[2]*.82)));
  }
  function clean(m){
    if(!m||m.rev!==1||![1,6].includes(m.index)||!valid(m.view,11,2)||m.view[2]<.012||
      m.view[2]>.101||!m.view.slice(0,2).every(x=>x===0||x===1)||
      !valid(m.base,5,6)||!valid(m.weights,5,20)||mag(m.weights)<.08||mag(m.weights)>24||
      !valid(m.ray,2,2.65)||mag(m.ray)>2.65||!valid(m.bias,2,.76))return null;
    const result={rev:1,index:m.index,view:m.view.slice(),base:m.base.slice(),weights:m.weights.slice(),
      ray:m.ray.slice(),bias:m.bias.slice()};
    if(m.padRef!==undefined){
      if(!valid(m.padRef,2,.46)||mag(m.padRef)>.461)return null;
      result.padRef=m.padRef.slice();
    }
    if(m.centres!==undefined){
      if(!validCentres(m.centres))return null;
      result.centres=m.centres.slice();
    }
    return result;
  }
  function validCentres(v){
    return valid(v,2,7)&&Math.abs(v[0]-F)<=.39&&Math.abs(v[1]-G)<=.39&&v[1]-v[0]>=.48;
  }
  // Keep D/F, G/H and the neighbouring rows fixed. Two robust centres
  // change only the horizontal coordinate within the trained pair.
  function personal(m,p){
    if(!m?.centres||!p||Math.abs(p.y)>=.5||p.x<=F-.5||p.x>=G+.5)return p;
    const [a,b]=m.centres;
    const x=p.x<a?F-.5+.5*(p.x-F+.5)/(a-F+.5):p.x>b?G+.5-.5*(G+.5-p.x)/(G+.5-b):F+(p.x-a)/(b-a);
    return {...p,x};
  }
  function project(m,p){
    const level=clip(dot(m.weights,sub(p.v,m.base)),0,1.45);
    // Don't turn residual height noise at a settled fingertip into a lateral
    // key change. Blend in the airborne projection between the two gate levels.
    const up=level*clip((level-.31)/.15,0,1);
    let x=p.x-m.bias[0]-m.ray[0]*up,y=p.y-m.bias[1]-m.ray[1]*up;
    // Home (static) bias already lives in this model. Apply only the
    // change of pad direction/length relative to the resting pose.
    if(p.pad){
      const ref=m.padRef||p.pad.ref,weight=clip(1-up/.46,0,1)*p.pad.scale;
      x+=clip((p.pad.shape[0]-ref[0])*weight,-.42,.42);
      y+=clip((p.pad.shape[1]-ref[1])*weight,-.42,.42);
    }
    return {x,y,t:p.t,level,ray:m.ray,raw:{x:p.x,y:p.y},inside:x>=F-.57&&x<=G+.57&&Math.abs(y)<.59};
  }
  // Solve a five-feature regularized least-squares system by pivoting.
  function solve(rows){
    const n=5,A=Array.from({length:n},(_,i)=>Array.from({length:n+1},(_,j)=>+(i===j)*.001));
    const norm=1/rows.reduce((sum,q)=>sum+q.w,0);
    for(const {x,y,w} of rows)for(let i=0;i<n;i++){
      for(let j=0;j<=n;j++)A[i][j]+=norm*w*x[i]*(j===n?y:x[j]);
    }
    for(let i=0;i<n;i++){
      let k=i;
      for(let j=i+1;j<n;j++)if(Math.abs(A[j][i])>Math.abs(A[k][i]))k=j;
      [A[i],A[k]]=[A[k],A[i]];
      const pivot=A[i][i];
      for(let j=i;j<=n;j++)A[i][j]/=pivot;
      for(let j=0;j<n;j++)if(j!==i){
        const ratio=A[j][i];
        for(let u=i;u<=n;u++)A[j][u]-=A[i][u]*ratio;
      }
    }
    return A.map(r=>r[n]);
  }
  function fit(groups,index,sig,reps=N){
    if(groups.length!==2||![12,N].includes(reps)||groups.some(s=>s.length<reps))return {error:'请先完成两组原地抬放'};
    // Each batch reserves exactly the last four cycles of that key. A
    // supplement replaces a whole validation block, never selected misses.
    const training=groups.map(s=>s.slice(-36,-holdout)),all=training.flat();
    const [a,b]=training.map(g=>centre(g.map(c=>c.rest)));
    if(b.x-a.x<.53||b.x-a.x>1.52||Math.abs(b.y-a.y)>.46)
      return {error:'F 和 G 的落点分不开，请核对蓝框后重采偏离的键'};
    const bias=[(a.x-F+b.x-G)/2,(a.y+b.y)/2];
    const base=a.v.map((v,i)=>(v+b.v[i])/2);
    const ray=['x','y'].map(k=>med(all.map(c=>c.peak[k]-c.rest[k])));
    const span=mag(ray);
    if(span<.085)return {error:'抬指投影漂移很小，无需强行补偿。若动作太小，可提高抬指幅度再试'};
    if(span>2.65)return {error:'漂移过大，请减小抬指幅度。若调整镜头，请重新开始'};
    const along=(p,c)=>((p.x-c.x)*ray[0]+(p.y-c.y)*ray[1])/(span*span);
    const rows=[];
    let accepted=0;
    for(const group of training)for(const {rest,peak,path} of group){
      const amount=along(peak,rest);
      if(amount<.32||amount>1.95||len(rest,peak)>Math.max(.5,span*2))continue;
      accepted++;
      const weight=all.length/(2*group.length),w=weight/path.length;
      rows.push({x:sub(rest.v,base),y:0,w:1.35*weight});
      rows.push({x:sub(peak.v,base),y:amount,w:weight});
      for(const p of path)rows.push({x:sub(p.v,base),y:clip(along(p,rest),0,1.5),w});
    }
    if(accepted<Math.ceil(all.length*.70))
      return {error:'两组抬指方向不一致，请保持镜头不动，原地抬放'};
    const weights=solve(rows);
    const padRef=a.pad&&b.pad?a.pad.shape.map((v,i)=>(v+b.pad.shape[i])/2):undefined;
    const model=clean({rev:1,index,view:sig,base,weights,ray,bias,padRef});
    if(!model)return {error:'没有可靠的高度线索，请让镜头看清食指的两个关节'};
    // Keep the peak projection as a diagnostic. A tap is decided at landing.
    const perKey=groups.map(()=>({lifts:0,rest:0,pairs:0}));
    const stats={before:0,after:0,rawRest:0,rest:0,lifts:0,pairs:0,perKey,total:holdout*2};
    const err0=[],err1=[];
    for(const [i,g] of groups.entries())for(const c of g.slice(-holdout)){
      const key=i?'g':'f',p=c.peak,tip=project(model,p);
      // Evaluate the actual end of the gesture, not the average of the
      // initial and final points used by the fitter.
      const end=c.end||c.rest,rest=project(model,end);
      const up=tip.level>=.46,down=rest.level<.31&&idAt(rest)===key;
      if(idAt(p)===key)stats.before++;
      if(idAt(tip)===key)stats.after++;
      if(idAt(end)===key)stats.rawRest++;
      if(down){stats.rest++;perKey[i].rest++;}
      if(up){stats.lifts++;perKey[i].lifts++;}
      if(up&&down){stats.pairs++;perKey[i].pairs++;}
      err0.push(len(p,c.rest));err1.push(len(tip,project(model,c.rest)));
    }
    stats.drift=med(err0);stats.residual=med(err1);
    const score=a=>a.pairs*10+a.rest+a.lifts;
    const weak=score(perKey[0])<score(perKey[1])?0:1;
    // This only authorizes a separate 20-transition trial. No weight,
    // threshold or key is adjusted using the validation outcomes.
    if(stats.pairs<4||perKey.some(a=>!a.pairs)){
      const d=perKey[weak],name=weak?'G':'F';
      const reason=d.lifts<d.rest?'抬起信号偏弱，露出指关节，抬起后稍停':
        d.rest<d.lifts?'落点不稳，放回键中心后稍停':'抬起与落回未配对，每次放稳再抬起';
      return {stats,weak,error:name+' '+reason};
    }
    return {model,stats,weak};
  }
  function motionDistance(p,r){
    return Math.max(len(p,r),mag(sub(p.v,r.v))*1.4);
  }
  function cycle(begin,path,end){
    const rest=centre([begin,end]);
    // Several samples near the largest displacement suppress single-frame errors.
    const top=path.slice().sort((p,q)=>motionDistance(q,rest)-motionDistance(p,rest));
    const zone=top.filter(p=>motionDistance(p,rest)>=motionDistance(top[0],rest)*.77).slice(0,5);
    return {rest,end,peak:centre(zone),path:path.filter((_,i)=>i%Math.ceil(path.length/18)===0)};
  }
  class Course{
    constructor(index=1,pace=1800,reps=N){
      this.reps=reps===12?12:N;this.replacing=false;this.extra=null;this.lastExtra=null;this.weak=null;
      this.index=index===6?6:1;this.pace=pace===2600?2600:1800;
      this.stage=0;this.groups=[[],[]];this.swaps=[];this.status='intro';
      this.model=null;this.stats=null;this.error='';this.sig=null;this.clear();
    }
    get count(){return this.stage===2?this.swaps.length:this.extra?this.extra.length:this.groups[this.stage].length;}
    get goal(){return this.stage===2?N:this.extra&&!this.replacing?holdout:this.reps;}
    get canAdd(){return this.status==='fail'||this.status==='report'&&!!this.error||this.status==='between'&&this.stage===1;}
    addSamples(i){
      if(!this.canAdd||![0,1].includes(i))return;
      this.replacing=this.status==='fail'&&!this.stats;
      this.stage=i;this.extra=[];this.lastExtra=null;this.model=null;this.stats=null;
      this.error='';this.status='run';this.swaps=[];this.clear();
    }
    evaluate(){
      const result=fit(this.groups,this.index,this.sig,this.reps);
      this.stage=1;this.extra=null;
      this.model=result.model||null;this.stats=result.stats||null;this.error=result.error||'';
      this.weak=result.weak??null;this.status=this.error?'fail':'between';
    }
    get target(){return this.stage===2?(this.count%2?'g':'f'):this.stage===0?'f':'g';}
    get cue(){return this.stage===2&&!this.clock&&this.status==='run'?(this.count%2?'f':'g'):this.target;}
    get allow(){return !!(this.status==='report'&&this.model&&!this.error&&this.swaps.length===N);}
    clear(){
      this.anchor=null;this.trail=[];this.path=[];this.beganAt=null;
      this.clock=0;this.fraction=0;this.last=null;this.progressAt=0;
      this.gap=false;this.warm=null;this.resumeAt=null;
      this.checkGate=null;this.taps=[];this.tip=null;this.high=0;this.quiet=0;this.hint='';this.readyAfter=0;
    }
    start(){
      if(this.status==='report'||this.status==='fail')return;
      if(this.status==='between'){
        if(this.stage===1&&!this.model)return;
        this.stage++;
      }
      this.status='run';this.clear();
    }
    redo(){
      if(this.stage===2&&this.model){this.swaps=[];this.error='';}
      else {this.replacing=false;this.extra=null;this.lastExtra=null;this.weak=null;this.stage=0;this.groups=[[],[]];this.sig=null;this.stats=null;this.model=null;this.error='';this.swaps=[];}
      this.status='run';this.clear();
    }
    undo(){
      if(this.status==='intro'||this.status==='fail'||!this.count)return;
      if(this.stage===2)this.swaps.pop();
      else if(this.extra)this.extra.pop();
      else if(this.lastExtra!=null){
        this.stage=this.lastExtra;this.lastExtra=null;
        this.extra=this.groups[this.stage].splice(this.replacing?-this.reps:-holdout);this.extra.pop();
        this.stats=null;this.model=null;
      }else {this.groups[this.stage].pop();this.stats=null;this.model=null;}
      this.error='';this.status='run';this.clear();
    }
    interrupt(msg){
      if(this.status!=='run')return;
      this.clear();this.hint=msg;
    }
    feed(hand,board,t){
      if(this.status!=='run')return;
      if(!board)return this.interrupt('纸张定位中，进度已保留');
      if(!this.sig)this.sig=view(board);
      if(!matches(this.sig,board))return this.interrupt('角度已变，请放回原位或重新开始');
      const p=measure(hand,board,t);
      if(!p){
        // Never join two halves of a lift across a gap. On a short dropout
        // freeze the cue, rather than reversing the direction of the prompt.
        if(this.last&&t>this.last.t&&t-this.last.t<=215){
          this.tip=null;this.gap=true;this.path=[];this.quiet=0;this.high=0;
          this.trail=[];this.checkGate?.reset();return;
        }
        return this.interrupt('请露出所选食指和手腕，进度已保留');
      }
      if(this.last&&(t-this.last.t>235||t<=this.last.t))this.interrupt('画面中断，重新放稳即可');
      if(this.gap){
        if(this.clock)this.clock+=t-this.last.t;
        else if(this.anchor)this.resumeAt=t;
        this.gap=false;
      }
      this.last=p;
      this.tip={raw:p,corrected:this.model?project(this.model,p):null};
      this.trail.push(p);
      while(this.trail.length>1&&this.trail[0].t<t-420)this.trail.shift();
      if(!this.anchor){
        const expected=this.stage===2?(this.count%2?F:G):this.stage?G:F;
        const recent=this.trail.filter(q=>q.t>=t-345);
        if(Math.abs(p.x-expected)>.83||Math.abs(p.y)>.83){
          this.warm=null;
          this.hint='请将食指放在 '+(expected===G?'G':'F')+' 中心，检查纸面是否对齐';return;
        }
        this.hint='轻触 '+(expected===G?'G':'F')+' 并暂时保持不动';
        if(recent.length<4||t-recent[0].t<205)return;
        const c=centre(recent);
        const noise=med(recent.map(v=>motionDistance(v,c)));
        if(noise>.108||motionDistance(c,p)>.20){this.warm=null;return;}
        if(this.stage===2){
          this.warm??=t;
          if(t-this.warm<560)return;
        }
        this.threshold=clip(noise*3.6+.09,.155,.43);
        this.anchor=c;this.progressAt=t;this.hint='';
        if(this.stage===2){
          this.clock=t;this.checkGate=new Gate();
          for(const point of recent)this.checkGate.push(project(this.model,point));
        }
        return;
      }
      if(this.stage===2)return this.checkSwitch(p,t);
      const d=motionDistance(p,this.anchor);
      if(this.resumeAt!=null){
        if(d<this.threshold)this.resumeAt=null;
        else if(t-this.resumeAt>800)this.interrupt('回到原键，已完成的次数保留');
        return;
      }
      if(!this.path.length){
        if(t<this.readyAfter)return;
        if(d<this.threshold){
          this.hint=t-this.progressAt>5800?'还没看到明显抬指，请稍微抬高再落回原键':'';
          return;
        }
        this.beganAt=t;this.path=[p];this.high=d;this.quiet=0;this.hint='';
        return;
      }
      this.path.push(p);this.high=Math.max(d,this.high);
      if(t-this.beganAt>3800||this.path.length>360){
        this.interrupt('先回到原键再试，已完成的次数保留');return;
      }
      const back=d<Math.min(.34,Math.max(this.threshold*.80,this.high*.29));
      if(!back){this.quiet=0;return;}
      this.quiet||=t;
      if(t-this.quiet<62)return;
      const tail=this.path.filter(q=>q.t>=this.quiet);
      const excursion=this.path.filter(q=>q.t<this.quiet);
      const end=centre(tail);
      if(excursion.length>=2&&this.quiet-this.beganAt>=65&&len(end,this.anchor)<.34&&this.high<3.1){
        const c=cycle(this.anchor,this.path,end);
        (this.extra||this.groups[this.stage]).push(c);
        this.progressAt=t;this.anchor=end;this.hint='';
        if(this.count===this.goal){
          if(this.extra){
            if(this.replacing)this.groups[this.stage]=this.extra.slice();
            else this.groups[this.stage].push(...this.extra);
            this.lastExtra=this.stage;this.evaluate();
          }else if(this.stage===1)this.evaluate();
          else this.status='between';
        }
      }
      this.path=[];this.high=0;this.quiet=0;this.readyAfter=t+110;
    }
    checkSwitch(p,t){
      // Cues advance by elapsed time only. Neither the key estimate nor
      // the trained lift threshold controls the scoring window.
      const event=this.checkGate.push(project(this.model,p));
      if(event?.tap)this.taps.push(event.tap.uncertain?'':idAt(event.tap));
      this.fraction=clip((t-this.clock)/this.pace,0,1);
      if(this.fraction<1)return;
      const samples=this.trail.filter(q=>q.t>=t-310);
      const rest=centre(samples);
      const ok=samples.length>=3&&t-samples[0].t>=120&&med(samples.map(q=>len(q,rest)))<=.16;
      const after=project(this.model,rest);
      const fixed=ok&&after.level<.36?idAt(after):'';
      const full=this.taps.length===1&&this.taps[0]===fixed?fixed:'';
      this.swaps.push({target:this.target,raw:ok?idAt(rest):'',fixed,full,stable:ok});
      this.taps=[];
      this.clock=t;this.fraction=0;
      if(this.count<N)return;
      const hits=k=>this.swaps.filter(q=>q.target===q[k]).length;
      this.stats={...this.stats,rawSwap:hits('raw'),swap:hits('fixed'),full:hits('full'),unstable:this.swaps.filter(q=>!q.stable).length};
      const fullByKey=['f','g'].map(k=>this.swaps.filter(q=>q.full===k&&q.target===k).length);
      this.stats.fullByKey=fullByKey;
      this.weak=fullByKey[0]<fullByKey[1]?0:1;
      if(this.stats.swap<14)
        this.error='落点命中不足 14 次。请落在键中心，停稳后再换键';
      else if(this.stats.swap<this.stats.rawSwap)
        this.error='补偿后的落点命中少于原始值，请重试或补采';
      else if(this.stats.full<14)
        this.error='完整抬落不足 14 次。每次抬起再落稳，避免贴纸滑动';
      else if(Math.min(...fullByKey)<6)
        this.error=(this.weak?'G':'F')+' 的完整抬落不足 6 / 10，请补采这一个键';
      this.status='report';
    }
  }
  // A single instrumented finger. Only a complete down-up-down path
  // can emit a strike. Independent of the calibration targets and labels.
  class Gate{
    constructor(){this.reset();}
    reset(){this.prev=null;this.ground=null;this.rise=null;this.firstLow=null;this.wait=null;}
    push(q){
      const out=this.cycle(q);
      if(!out||out.air){this.wait=null;return out;}
      // A weak depth estimate can make an airborne finger look like a
      // landing one key away. Keep the original sound timestamp while the
      // final stop is resolved. A new lift or a gap cancels the old tap.
      const w=this.wait;
      if(out.tap&&(q.level>.12||out.tap.conflict)){
        this.wait={tap:out.tap,start:q.t,level:q.level,prev:null};
        out.tap=null;
      }else if(w){
        const a=w.prev,delay=q.t-w.start;
        const floor=clip(w.level-.04,.045,.16);
        // At low frame rates the first clear drop may itself arrive at
        // the deadline. Allow just one more exposure to confirm it.
        const lastChance=!w.extended&&delay<185&&q.level<floor&&a&&a.level>=floor;
        if(a&&delay<=240&&len(a,q)<.15&&Math.max(a.level,q.level)<floor){
          out.tap={...w.tap,x:(a.x+q.x)/2,y:(a.y+q.y)/2,landed:a.t,delay};
          this.wait=null;
        }else if(delay>=132&&!lastChance){
          out.tap={...w.tap,landed:q.t,uncertain:true,delay};
          this.wait=null;
        }else {
          w.prev=q;
          if(delay>=132)w.extended=true;
        }
      }
      out.waiting=!!this.wait;
      out.settling||=out.waiting;
      return out;
    }
    cycle(q){
      if(!q||this.prev&&(q.t<=this.prev.t||q.t-this.prev.t>175))this.reset();
      if(!q)return null;
      const prev=this.prev;this.prev=q;
      let tap=null;
      if(!this.rise&&this.ground&&q.t-this.ground.t>550)this.ground=null;
      if(q.level>=.46&&this.ground){
        if(!this.rise)this.rise={start:q.t,peak:q.level,count:0};
        this.rise.count++;this.rise.peak=Math.max(this.rise.peak,q.level);
        this.rise.penultimate=this.rise.last;
        this.rise.last=q;
        this.firstLow=null;
      }
      if(q.level>.31)this.firstLow=null;
      if(!q.inside&&q.level<.32){this.reset();return null;}
      if(!q.inside&&!this.ground&&!this.rise)return null;
      if(q.level<.31&&q.inside){
        if(this.rise){
          const from=this.rise;
          if(!this.firstLow||len(this.firstLow,q)>.26)this.firstLow=q;
          if(q.t-this.firstLow.t>=22){
            const a=this.firstLow;
            if(from.count>=2&&a.t-from.start>=24&&a.t-from.start<3400){
              // If the depth channel collapses, two low samples alone
              // can be convincing. Check whether the new location jumped
              // along the measured parallax ray after a coherent approach.
              // This can only request more evidence, never select a key.
              const high=from.last,older=from.penultimate;
              const [rx,ry]=q.ray||[0,0],norm=Math.hypot(rx,ry);
              const dx=q.x-high.x,dy=q.y-high.y;
              const conflict=norm>.35&&a.t-high.t<170&&len(high,older)<.24&&
                dx*rx+dy*ry>.40*norm&&Math.abs(dx*ry-dy*rx)<.27*norm;
              tap={t:a.t,x:.42*a.x+.58*q.x,y:.42*a.y+.58*q.y,power:clip(from.peak,.51,1),conflict};
            }
            this.rise=null;this.firstLow=null;this.ground=q;
          }
        }else if(prev?.inside&&prev.level<.31&&len(prev,q)<.32)this.ground=q;
      }
      return {point:{x:q.x,y:q.y},raw:q.raw,level:q.level,air:!!this.rise||q.level>.32,
        settling:!!this.firstLow,tap};
    }
  }
  function strike(seq,t,audio){
    const last=seq.at(-1);
    const event=audio?seq.slice().reverse().find(b=>b.tilt?.tap&&Math.min(Math.abs(b.tilt.tap.t-t),Math.abs((b.tilt.tap.landed??b.tilt.tap.t)-t))<=115):last;
    const tap=event?.tilt?.tap;
    return tap?{strength:.52+.38*tap.power,signal:event,hit:event,uncertain:!!tap.uncertain,delay:tap.delay||0,tiltPoint:{x:tap.x,y:tap.y}}:null;
  }
  return {measure,view,matches,clean,project,personal,fit,idAt,Course,Gate,strike};
});
