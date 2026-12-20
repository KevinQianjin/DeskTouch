/* DeskTouch 3 · post-hoc scoring only. No reference string or trial ID is
   supplied to a motion detector, word decoder, or key classifier. */
(function(root,make){
  const node=typeof module!=='undefined'&&module.exports;
  const api=make(node?require('./key-engine.js'):root.DeskKeys,node?require('./precision.js'):root.DeskPrecision);
  if(node)module.exports=api;else root.DeskPractice=api;
})(globalThis,function(K,P){
  'use strict';
  const targets={
    train:['a good friend just had coffee','jump high then move back home','five green frogs have fun','keep going and meet me at noon',
      'quick brown fox jumps over the lazy dog','we will see you in july','read fast and move very slowly','a little book on the shelf'],
    english:[
      'bring the small camera to the front desk','the morning train leaves before sunrise',
      'they walked along the river after dinner','we found a new bakery near the station',
      'please close the window when it gets dark','write the date on the back of the card',
      'my sister picked fresh apples this morning','a silver plane flew above the quiet town',
      'the teacher drew a circle on the board','leave the books beside the kitchen door',
      'he took a short walk under the trees','her favourite song was playing on the radio',
      'everyone on the team joined the meeting','a warm coat will keep you dry in winter',
      'the library is open every day except friday','place a cup of water beside the flowers',
      'our neighbours keep a garden behind the house','the cat jumped off the table and ran away',
      'she filled the blue bottle with cold water','pick a seat near the back of the room',
      'the last bus arrived just before midnight','we like to watch the boats on the lake',
      'remember to bring your notes to class','the children played outside for an hour',
      'a small bird was sitting on the fence','the weather should improve by next week',
      'my brother bought some rice and fresh bread','you can find more details in the report',
      'save the new version before you leave','the first chapter begins with a question',
      'let us try again tomorrow afternoon','the moon rose slowly behind the mountains',
      'several friends arrived in time for lunch','there was a light breeze along the coast',
      'the keys are inside the wooden drawer','we turned around and walked back to school'],
    pinyin:['jintian tianqi hen hao','women mingtian yiqi qu tushuguan','qing ba zhe ben shu fang zai zhuo shang',
      'ta mei tian dou zuo ditie shang ban','wo xiang he yi bei re cha','zhe ge wenti you henduo jiefa',
      'wanshang women zai jia chi fan','xuesheng zai jiaoshi li kan shu','qing gei wo yi zhang bai zhi',
      'cong zheli dao chezhan yao duo jiu','ta zai gongyuan li manman sanbu','zhe jia dian de shuiguo hen xin xian',
      'xingqiliu wo yao qu gongyuan zhao pian','zhe tang lieche huiting ji ge chezhan','qing ba hongse de qianbi di gei wo',
      'xiawu san dian women zai menkou jian','zhe shuang xie chuan qilai hen shufu','wo xiang ba zhexie zhaopian da yin chulai',
      'xuexiao de houmian you yi tiao xiao he','tian hei zhiqian women hui dao le jia','deng yixia wo qu na yi ba yusan',
      'jin wan de yueliang tebie yuan','mingtian zaoshang wo zai lianxi ni','ni de shu fang zai chuangbian de zhuozi shang',
      'xia yu le qing ba chuanghu guan shang','ta ba xin de ditu gua zai qiang shang','wo de tongxue zhu zai fujin de xiaoqu',
      'mei tian chiwan fan wo dou hui sanbu','haibian de feng jintian you yidian da','zhe ge shijian zuo che bi zoulu kuai',
      'ta zhengzai fangjian li zhengli shujia','zhuo shang de kafei yijing liang le','lou xia de huadian ganggang kai men',
      'wo yao qu jichang jie yi ge pengyou','xiangzi li zhi you liang jian yifu','women xiaci keyi yiqi qu pa shan',
      'gangcai de dianhua shi shei da lai de','mingnian wo da suan xue yi men xin ke','qing ba baogao fang zai wenjianjia li',
      'cong zhe li keyi kan dao yuan chu de shan'],
    digits:['8295 6701 3462 9138','10.26 48.53 95.71 67.04','51 37 90 82 64 16 29 75 43 08','8i 9o 0p 5t 6y 7u 3e 4r'],
    probe:['','','',''],idle:[''], ten:['asdf jkl; fj'],quick:[K.phrase]
  };
  const label={probe:'落点短测',train:'自然练习',pair:'邻键补练',english:'英文盲测',pinyin:'拼音键序',digits:'数字与符号',idle:'静放与移手',ten:'十指试打',quick:'快速试打',random:'随机键序'};
  const code=id=>id==='Space'?' ':id.length===1?id:'◆';
  const idOf=ch=>ch===' '?'Space':ch;
  function lines(kind,pair=['f','g']){
    if(kind==='pair')return ['010110100110','100101101001','101001110010'].map(w=>[...w].map(i=>pair[+i]).join(''));
    if(kind==='random'){
      let seed=231337;
      const set='qwertyuiopasdfghjkl;zxcvbnm,./1234567890';
      return Array.from({length:48},()=>Array.from({length:24},()=>{
        seed=(Math.imul(1664525,seed)+1013904223)>>>0;
        return set[Math.floor(seed/4294967296*set.length)];
      }).join(''));
    }
    return targets[kind]||targets.quick;
  }
  function align(actual,target){
    const a=[...actual],t=[...target],n=a.length,m=t.length;
    if(n>1024||m>1024)throw RangeError('Trial too long');
    const cost=Array.from({length:m+1},()=>new Uint16Array(n+1));
    const path=Array.from({length:m+1},()=>new Uint8Array(n+1));
    for(let j=1;j<=n;j++){cost[0][j]=j;path[0][j]=3;}
    for(let i=1;i<=m;i++){cost[i][0]=i;path[i][0]=2;}
    for(let i=1;i<=m;i++)for(let j=1;j<=n;j++){
      const d=cost[i-1][j-1]+(t[i-1]===a[j-1]?0:1),miss=cost[i-1][j]+1,extra=cost[i][j-1]+1;
      const best=cost[i][j]=Math.min(d,miss,extra);
      path[i][j]=d===best?1:miss===best?2:3;
    }
    let i=m,j=n;const pairs=[];
    while(i||j){
      const dir=path[i][j],x=dir===3?null:--i,y=dir===2?null:--j;
      const op=dir===2?'missed':dir===3?'extra':a[y]===t[x]?'ok':'wrong';
      pairs.push({x,y,goal:x===null?'':t[x],seen:y===null?'':a[y],op});
    }
    return pairs.reverse();
  }
  function score(actual,target,events=[],ms=0){
    const ops=align(actual,target),out={wrong:0,missed:0,extra:0,ok:0,near:0,top3:0,total:0,n:[...target].length,
      ms:Math.max(0,Math.round(ms)),confusions:{},missing:{},unmatched:0};
    for(const o of ops){
      out[o.op]++;
      const desired=idOf(o.goal),got=idOf(o.seen);
      if(o.op==='wrong'){
        const tag=o.goal+'→'+o.seen;
        out.confusions[tag]=(out.confusions[tag]||0)+1;
        if(K.byId[desired]&&K.byId[got]&&K.neighbours(desired,got))out.near++;
      }
      if(o.op==='missed')out.missing[o.goal]=(out.missing[o.goal]||0)+1;
      if(o.op==='ok'||(o.op==='wrong'&&events[o.y]?.candidates?.slice(0,3).some(q=>q.id===desired)))out.top3++;
    }
    out.total=out.wrong+out.extra+out.missed;
    out.cer=out.n?out.total/out.n:null;
    out.cpm=out.ms?out.ok*60000/out.ms:null;
    out.unmatched=out.n-out.top3;
    return out;
  }
  const latency=values=>{
    const valid=values.filter(v=>Number.isFinite(v)&&v>=0).sort((a,b)=>a-b);
    const p=q=>valid.length?Math.round(valid[Math.ceil(valid.length*q)-1]):null;
    return {n:valid.length,p50:p(.5),p95:p(.95)};
  };
  // Compare times only inside the focused test pad. No text, camera
  // coordinates or raw audio in the summary, no global key listener.
  class Timing {
    constructor(){this.down=[];this.motion=[];this.knocks=[];this.blur();}
    blur(){this.active=new Map();this.previous=new Map();this.open=false;}
    press(code,t){
      if(this.active.has(code))return;
      const r={t};this.down.push(r);this.active.set(code,r);
    }
    release(code,t){
      const r=this.active.get(code);
      if(r&&t>r.t&&t-r.t<1600)r.up=t;
      this.active.delete(code);
    }
    feed(hands,t,knocks=[]){
      if(!this.open||t<this.since||this.motion.length>7200)return;
      for(const time of knocks)if(Number.isFinite(time)&&time>=this.since&&time>(this.knocks.at(-1)??-Infinity))this.knocks.push(time);
      let best=null;
      const fresh=new Map();
      for(const h of hands){
        if(!h||h.active<2||h.span<.02)continue;
        for(let i=0;i<5;i++){
          if(!h.visible[i])continue;
          const joint=h.p[4+4*i],base=h.p[2+4*i],j=h.n*5+i;
          const frame={x:(joint.x-h.center.x)/h.span,y:(joint.y-h.center.y)/h.span,
            z:(joint.z-base.z)/h.span,t};
          fresh.set(j,frame);
          const a=this.previous.get(j);
          if(!a||t-a.t>112||t-a.t<6)continue;
          const energy=h.energy[i]||0;
          const dz=frame.z-a.z,motion=Math.hypot(frame.x-a.x,frame.y-a.y);
          if(dz<-.02||motion>.25||!((motion>.021||dz>.016)&&energy>.10||dz>.042&&motion>.014))continue;
          const value=Math.min(1,energy*.57+Math.max(0,dz)*4+motion*1.5);
          if(value>.18&&(!best||best.value<value))best={value,j,t};
        }
      }
      this.previous=fresh;
      if(best)this.motion.push(best);
    }
    report(){
      const summarise=arr=>{
        if(!arr.length)return {n:0,p50:null,p95:null};
        const order=arr.slice().sort((a,b)=>a-b),abs=arr.map(Math.abs).sort((a,b)=>a-b);
        return {n:order.length,p50:Math.round(order[Math.floor((order.length-1)/2)]),
          p95:Math.round(abs[Math.ceil(order.length*.95)-1])};
      };
      const pair=items=>{
        const values=[],matches=[],used=new Set();
        for(let i=0;i<this.down.length;i++){
          const a=this.down[i].t,prev=this.down[i-1]?.t??-Infinity,next=this.down[i+1]?.t??Infinity;
          let win=null,max=-Infinity;
          for(const b of items){
            const dt=Math.abs(b.t-a);
            if(dt>118||b.t<=(a+prev)/2||b.t>(a+next)/2||used.has(b))continue;
            const value=b.value*(1-dt/184);
            if(value>max){win=b;max=value;}
          }
          if(win){used.add(win);values.push(win.t-a);matches.push(win);}
        }
        return {stats:summarise(values),matches};
      };
      const visual=pair(this.motion),sound=pair(this.knocks.map(t=>({t,value:1})));
      const fingers=Array(10).fill(0);for(const hit of visual.matches)fingers[hit.j]++;
      return {n:this.down.length,hold:summarise(this.down.filter(d=>d.up).map(d=>d.up-d.t)),
        visual:visual.stats,sound:sound.stats,fingers};
    }
  }
  function common(counts){
    return Object.entries(counts).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,6);
  }
  function weakPairs(counts){
    const groups=new Map();
    for(const [tag,n] of Object.entries(counts)){
      const ids=tag.split('→');if(!K.neighbours(...ids))continue;
      const key=ids.slice().sort().join('');
      const group=groups.get(key)||{ids,n:0};
      group.n+=n;groups.set(key,group);
    }
    return Array.from(groups.values()).sort((a,b)=>b.n-a.n).slice(0,2);
  }
  const weakPair=counts=>weakPairs(counts)[0]?.ids||null;
  function coverage(q){
    if(q.physical||!q.sensors)return null;
    const s=q.sensors,n=s.frames||0;
    return {frames:n,locked:s.locked,visible:s.visible,both:s.both,ready:s.ready,knocks:s.knocks,
      fresh:n>1&&s.last>s.first?Math.round(10000*(n-1)/(s.last-s.first))/10:null};
  }
  function describe(q){
    const ms=q.elapsed;
    const old=q.physical?null:score(q.oldText,q.target,q.oldEvents,ms);
    const raw=score(q.actual,q.target,q.events,ms),final=score(q.final,q.target,[],ms);
    const counts={};
    for(const d of q.decisions)counts[d.reason]=(counts[d.reason]||0)+1;
    return {old,raw,final,counts,suggest:weakPair(raw.confusions),pairs:weakPairs(raw.confusions),tracking:coverage(q),
      latency:latency(q.latencies),edits:q.edits||0,manual:q.manual||0,
      idleRate:!q.target&&ms?q.actual.length*60000/ms:null};
  }
  // A user confirms the full phrase after the trial. Only high-quality,
  // unambiguous matches are checked by default. Every mismatch is opt-in.
  // Never use validation prompts or decoded words as a teaching source.
  function proposals(q){
    if(q.active||q.physical||q.mixed||q.interrupted||!['pair','train','ten'].includes(q.kind)||q.mode!=='paper')return [];
    const all=[...q.events,...q.weak.filter(r=>r.method!=='coupled'&&r.method!=='weak'&&!r.unsettled)]
      .sort((a,b)=>a.t-b.t).filter((v,i,a)=>!i||v.uid!==a[i-1].uid);
    const seq=align(all.map(e=>code(e.id)).join(''),q.target);
    const credible=seq.filter(row=>row.op==='ok').length>=q.target.length*.55;
    const out=[];
    for(let i=0;i<seq.length;i++){
      const row=seq[i],r=row.y===null?null:all[row.y];
      const id=idOf(row.goal),k=K.byId[id];
      if(!r||!k||!r.point||r.method==='compensated'||r.method==='sweep'||r.method==='moving'||r.method==='jump'||
         r.strength<.135||r.unsettled||(r.index%5===0)!==(id==='Space'))continue;
      // The fourth local candidate is reviewable too. Only a correct,
      // unambiguous original winner can ever be preselected below.
      if(!r.candidates.slice(0,4).some(c=>c.id===id))continue;
      const delta=Math.hypot(id==='Space'?0:r.point.x-k.x,r.point.y-k.y);
      if(delta>.90)continue;
      const nearGap=seq.slice(Math.max(0,i-1),i+2).some(c=>c.op==='missed'||c.op==='extra');
      const check=credible&&row.op==='ok'&&delta<.6&&!nearGap&&!q.weak.includes(r);
      out.push({event:r,key:id,position:row.x,checked:check,review:!check});
    }
    return out;
  }
  function apply(proposed,previous,board,source,strength){
    const p=P.matches(previous,board,source,strength)?P.clean(previous):P.empty(board,source,strength);
    let learned=0;
    if(p)for(const v of proposed)if(v.checked&&P.learn(p,K.byId[v.key],v.event))learned++;
    return {profile:P.clean(p),learned};
  }
  // Six user-labelled presses. Direction, distance and the scoring
  // pipeline all have to agree before both centres can be staged together.
  // General offsets and any previous model are immutable until Apply.
  function pinPair(ids,groups,previous,board,source,strength,offsets={}){
    if(!board?.paper||!Array.isArray(ids)||ids.length!==2||!K.neighbours(...ids)||
       !Array.isArray(groups)||groups.length!==2||
       groups.some(g=>!Array.isArray(g)||g.length!==3))return {error:'请选择相邻两键，每键敲三次'};
    const start=P.matches(previous,board,source,strength)?P.clean(previous):P.empty(board,source,strength);
    if(!start)return {error:'请确认纸张和追踪来源'};
    const median=a=>a.slice().sort((x,y)=>x-y)[1];
    const centres=[],used=[],fingers=[],pins={...start.pins};
    for(const [i,group] of groups.entries()){
      const id=ids[i],key=K.byId[id];
      if(group.some(e=>!e||!Number.isInteger(e.index)||e.index<1||e.index>9||e.index===5||
         !Number.isFinite(e.point?.x)||!Number.isFinite(e.point?.y)||
         Math.max(Math.abs(e.point.x-key.x),Math.abs(e.point.y-key.y))>.78))
        return {error:'请敲 '+K.label(id)+' 的中心，检查画面中的纸张位置'};
      const j=median(group.map(v=>v.index)),x=median(group.map(v=>v.point.x)),y=median(group.map(v=>v.point.y));
      const ok=group.map(v=>v.index===j&&Math.hypot(v.point.x-x,v.point.y-y)<=.245);
      const rows=group.filter((_,m)=>ok[m]).map(v=>[v.point.x-key.x,v.point.y-key.y]);
      if(rows.length<2||rows.length===2&&Math.hypot(rows[0][0]-rows[1][0],rows[0][1]-rows[1][1])>.30)
        return {error:K.label(id)+' 落点分散，请用同一根手指重试'};
      const mid=d=>rows.length===3?median(rows.map(a=>a[d])):(rows[0][d]+rows[1][d])/2;
      if(Math.hypot(mid(0),mid(1))>.76)return {error:K.label(id)+' 偏移过大，请先检查纸张位置'};
      centres.push({x:key.x+mid(0),y:key.y+mid(1)});
      pins[j+':'+id]=rows;used.push(ok);fingers.push(j);
    }
    const [a,b]=centres,[u,v]=ids.map(id=>K.byId[id]);
    const gap=((b.x-a.x)*(v.x-u.x)+(b.y-a.y)*(v.y-u.y))/Math.hypot(v.x-u.x,v.y-u.y);
    if(gap<.52)return {error:'两组落点重叠或顺序相反，请按提示重试'};
    const profile=P.clean({...start,pins}),model=P.prepare(profile);
    if(!model||Object.keys(pins).length!==Object.keys(profile.pins||{}).length)
      return {error:'无法保存这组落点，原配置已保留'};
    // A later two-key drill may share only one key with an older pair.
    // Don't pull it onto a different previously protected key of this finger.
    for(const i of [0,1]){
      const j=fingers[i],key=ids[i],a=model.pins[j][key],k=K.byId[key];
      for(const [other,b] of Object.entries(model.pins[j])){
        if(key===other||!K.neighbours(key,other))continue;
        const h=K.byId[other];
        const order=((h.x+b.x-k.x-a.x)*(h.x-k.x)+(h.y+b.y-k.y-a.y)*(h.y-k.y))/Math.hypot(h.x-k.x,h.y-k.y);
        if(order<.49)return {error:K.label(key)+' 靠近已校准的 '+K.label(other)+'，请先一起校准这两键'};
      }
    }
    // Reuse the real inference path. The target label is used to check
    // separation here only, not at run time and not to score later trials.
    for(const i of [0,1]){
      const j=fingers[i],key=ids[i];
      let good=0;
      for(const [m,s] of groups[i].entries()){
        if(!used[i][m])continue;
        const o=P.offsetsAt(model,j,K.byId,s.point,offsets);
        const list=P.rank(K.rank(board,j,s.point,o,'',true),K.byId,j,s.point,model,[0,0],.04,null,o);
        if(list[0]?.id===key&&list[0]?.pin&&list[0].d<.30&&
          (P.confident(list,.08)||!K.boundaryCheck(board,s.point,j,list,o,.08)))good++;
      }
      if(good<2)return {error:K.label(key)+' 与其他键仍难分开，请对准键心重试'};
    }
    return {profile,centres,used,fingers,gap:Math.hypot(b.x-a.x,b.y-a.y),accepted:used.flat().filter(Boolean).length};
  }
  // Aggregate anonymous paired trials. Keep counts and prompt numbers only,
  // never keyboard events, typed text or other applications' data.
  const acceptKinds=['english','pinyin','digits','random','quick'];
  // Anonymous configuration fingerprint used only for keeping local scores
  // apart, never for identity, encryption or network communication.
  function cohort(config){
    const str=JSON.stringify(config);let id=2166136261;
    for(let i=0;i<str.length;i++)id=Math.imul(id^str.charCodeAt(i),16777619);
    return (id>>>0).toString(16).padStart(8,'0');
  }
  function row(q,session){
    if(!q.report||!acceptKinds.includes(q.kind)||q.mixed||q.mode!=='paper'||q.mic==='mixed'||
      q.elapsed<500||!q.report.raw.n||q.interrupted)return null;
    const a=q.report.raw,b=q.report.final;
    return {session,cohort:q.cohort||'00000000',kind:q.kind,line:q.line,physical:q.physical,mode:q.decode?'word':'raw',mic:q.physical?'none':q.mic,
      source:q.physical?'physical':q.source,n:a.n,raw:a.total,final:b.total,ok:b.ok,ms:b.ms,manual:q.manual||0};
  }
  function cleanRows(rows){
    if(!Array.isArray(rows))return [];
    return rows.slice(-320).flatMap(r=>{
      if(!r||typeof r.cohort!=='string'||!/^[0-9a-f]{8}$/.test(r.cohort)||!acceptKinds.includes(r.kind)||!['word','raw'].includes(r.mode)||!['none','off','on'].includes(r.mic)||
         !['cpu','webgl','gpu','depth','mesh','d405','physical'].includes(r.source)||typeof r.physical!=='boolean'||
         r.physical!==(r.source==='physical')||r.physical!==(r.mic==='none'))return [];
      if(![r.session,r.line,r.n,r.raw,r.final,r.ok,r.ms,r.manual].every(v=>Number.isSafeInteger(v)&&v>=0))return [];
      if(r.line>=lines(r.kind).length||r.n!==lines(r.kind)[r.line].length||r.ms<500||r.ms>7200000||
         r.ok>r.n||r.raw>512||r.final>512||r.manual>512)return [];
      const {session,kind,line,physical,mode,mic,source,n,raw,final,ok,ms,manual}=r;
      return [{session,cohort:r.cohort,kind,line,physical,mode,mic,source,n,raw,final,ok,ms,manual}];
    });
  }
  function paired(rows,kind,mic,source,mode,configuration='00000000'){
    const map=new Map(),seen=new Set();
    const matches=[];
    for(const r of cleanRows(rows)){
      if(r.cohort!==configuration||r.kind!==kind||r.mode!==mode||!r.physical&&(r.mic!==mic||r.source!==source))continue;
      const key=r.session+'/'+r.line;
      if(!map.has(key))map.set(key,[]);
      const pair=map.get(key);
      if(!pair[+r.physical])pair[+r.physical]=r;
      if(!pair[0]||!pair[1]||seen.has(r.line))continue;
      seen.add(r.line);matches.push(pair);
    }
    if(!matches.length)return null;
    const stats=(pairs,idx)=>{
      const sum=field=>pairs.reduce((n,row)=>n+row[idx][field],0),n=sum('n');
      return {n,raw:sum('raw')/n,final:sum('final')/n,cpm:60000*sum('ok')/sum('ms'),manual:sum('manual')};
    };
    const paper=stats(matches,0),physical=stats(matches,1);
    const sessions=new Set(matches.map(a=>a[0].session)).size;
    const gap=paper.final-physical.final,rawGap=paper.raw-physical.raw;
    const speed=physical.cpm?paper.cpm/physical.cpm:null;
    let seed=2381;
    const interval=metric=>{
      if(matches.length<5)return null;
      const sample=[];
      for(let i=0;i<1000;i++){
        const batch=matches.map(()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return matches[Math.floor(seed/4294967296*matches.length)];});
        sample.push(stats(batch,0)[metric]-stats(batch,1)[metric]);
      }
      sample.sort((a,b)=>a-b);return [sample[24],sample[974]];
    };
    const raw95=interval('raw'),final95=interval('final');
    const enough=paper.n>=1000&&sessions>=2&&speed!==null&&!!final95;
    return {paper,physical,sessions,matched:matches.length,gap,rawGap,speed,raw95,final95,enough,
      meets:enough&&gap<=.010000001&&speed>=.9,within:enough&&final95[1]<=.010000001&&speed>=.9};
  }
  return {targets,label,Timing,lines,align,score,common,weakPair,weakPairs,latency,describe,proposals,apply,pinPair,cohort,row,cleanRows,paired,code};
});
