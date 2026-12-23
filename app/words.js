/* DeskTouch word layer. Local symmetric-delete index with sensor-aware
   restricted Damerau edits. A word suggestion has no path back into training. */
(function(root,make){
  const node=typeof module!=='undefined'&&module.exports;
  const api=make(node?require('./decoder.js'):root.DeskDecoder);
  if(node)module.exports=api;else root.DeskWords=api;
})(globalThis,function(D){
  'use strict';
  const letters=/^[a-z]+$/;
  const dict=new Map(),pinyin=new Set(D.PINYIN);
  const remove=(s,i)=>s.slice(0,i)+s.slice(i+1);
  const swap=(s,i)=>s.slice(0,i)+s[i+1]+s[i]+s.slice(i+2);
  let keys=[],heads,links,ids,ready=false;
  // Hash collisions only generate extra candidates. Check every spelling
  // against the raw input again before it can reach the UI.
  function hash(s){
    let k=2166136261;
    for(let i=0;i<s.length;i++)k=Math.imul(k^s.charCodeAt(i),16777619);
    return k&(heads.length-1);
  }
  function load(text){
    const rows=text.trim().split(/\r?\n/);
    dict.clear();let length=0;
    for(const row of rows){
      const [word,count]=row.split(/\s+/);
      if(!letters.test(word)||word.length>24||!(Number(count)>0)||dict.has(word))continue;
      dict.set(word,Number(count));length+=word.length;
    }
    keys=[...dict.keys()];
    heads=new Int32Array(1<<Math.max(8,Math.ceil(Math.log2(Math.max(length,8)))));
    links=new Int32Array(length+1);ids=new Uint32Array(length+1);let next=1;
    keys.forEach((s,id)=>{
      for(let i=0;i<s.length;i++){
        if(i>0&&s[i-1]===s[i])continue;
        const h=hash(remove(s,i));ids[next]=id;links[next]=heads[h];heads[h]=next++;
      }
    });
    ready=dict.size>0;
    return dict.size;
  }
  function lookup(raw){
    if(!ready)return [];
    const out=new Set();
    const add=s=>{
      if(dict.has(s))out.add(s);
      for(let i=heads[hash(s)];i;i=links[i])out.add(keys[ids[i]]);
    };
    add(raw);for(let i=0;i<raw.length;i++)add(remove(raw,i));
    out.delete(raw);return [...out];
  }
  function pinyinWord(s){
    const path=[true];
    for(let i=0;i<s.length;i++)if(path[i])
      for(let j=i+1;j<=Math.min(s.length,i+6);j++)if(pinyin.has(s.slice(i,j)))path[j]=true;
    return !!path[s.length];
  }
  const tap=t=>({rawId:t.id,t:t.t,pt:t.point,pose:t.pose,index:t.index,source:t.source,
    strength:t.strength,candidates:t.candidates?.slice(0,3).map(c=>({id:c.id,prob:c.prob,d:c.d,cost:c.cost}))});
  function geometry(t,id){
    const c=t.candidates?.find(k=>k.id===id);
    const prob=c?.prob??(c?.d!=null?Math.max(0,.85-c.d):0);
    if(c&&prob>.095)return {score:.63+Math.min(1,prob*2.15),real:prob>=.16};
    const key=D.LETTER_POS[id],other=t.pt||D.LETTER_POS[t.rawId];
    if(!key||!other)return {score:0,real:false};
    const d=Math.hypot(key.x-other.x,key.y-other.y);
    return {score:d<.76?.76:d<1.32?.28:-.45,real:false};
  }
  function between(taps,weak,i,ch){
    const prev=taps[i-1]?.t,next=taps[i]?.t;
    if(!Number.isFinite(prev)&&!Number.isFinite(next))return false;
    return weak.some(w=>Number.isFinite(w.t)&&w.method!=='coupled'&&
      (w.method!=='weak'||w.id===ch&&taps.every(t=>Math.abs(t.t-w.t)>76))&&
      (!Number.isFinite(prev)||w.t>prev+18&&w.t-prev<500)&&
      (!Number.isFinite(next)||w.t<next-18&&next-w.t<500)&&
      w.candidates?.slice(0,2).some(k=>k.id===ch));
  }
  // Exact verification of one substitution, missed/extra letter or swap.
  function reason(raw,w,taps,weak){
    const n=raw.length,m=w.length;
    if(n===m){
      let i=0;while(i<n&&raw[i]===w[i])i++;
      if(i===n)return null;
      if(i+1<n&&swap(raw,i)===w)return {op:'transpose',at:i,score:1.04,real:false};
      if(raw.slice(i+1)!==w.slice(i+1))return null;
      return {op:'substitute',at:i,...geometry(taps[i],w[i])};
    }
    if(n+1===m){
      let best=null;
      for(let i=0;i<m;i++)if(remove(w,i)===raw){
        const real=between(taps,weak,i,w[i]),repeat=w[i]===w[i-1]||w[i]===w[i+1];
        const score=real?2.65:repeat?1.20:.37;
        if(!best||best.score<score)best={op:'insert',at:i,score,real};
      }
      return best;
    }
    if(m+1===n){
      for(let i=0;i<n;i++)if(remove(raw,i)===w){
        const repeat=raw[i-1]===raw[i]||raw[i+1]===raw[i];
        const dt=taps[i+1]?.t-taps[i].t;
        const real=repeat&&dt>0&&dt<92&&Math.min(taps[i].strength,taps[i+1].strength)<.27;
        return {op:'delete',at:i,score:real?2.35:repeat?1.25:.20,real};
      }
    }
    return null;
  }
  function plainContext(prefix,word,suffix=''){
    // Whole isolated tokens only. Never complete identifiers, mail, numbers,
    // contractions, paths, mixed-case, URL fragments or markup.
    return /^[a-z]{3,22}$/.test(word)&&(!prefix||/[\s，。！？”“]$/.test(prefix))&&
      (!suffix||/^[\s，。！？]/.test(suffix));
  }
  // Optional, non-committing candidates while typing. Try one suspect
  // tap plus one independently observed neighbour. No phrase prompts,
  // user text persistence, sentence rewriting, or network calls here.
  // Bounded word search. Keep the literal path and allow two supported
  // changes at most. Multi-edit proposals are always manual.
  function beam(taps,weak=[]){
    if(taps.length<3||taps.length>16)return [];
    let paths=[{text:'',cost:0,edits:0}];
    for(const [i,t] of taps.entries()){
      const next=new Map();
      const push=(text,cost,edits)=>{
        if(edits>2||cost>4.7)return;
        if(!next.has(text)||cost<next.get(text).cost)next.set(text,{text,cost,edits});
      };
      const alt=(t.candidates||[]).slice(0,3).filter(c=>/^[a-z]$/.test(c.id)&&c.id!==t.rawId&&c.prob>=.11);
      const missing=new Set();
      for(const w of weak.slice(-16))for(const c of (w.candidates||[]).slice(0,2)){
        if(/^[a-z]$/.test(c.id)&&c.prob>=.23&&between(taps,[w],i,c.id))missing.add(c.id);
      }
      for(const a of paths){
        push(a.text+t.rawId,a.cost,a.edits);
        if(a.edits===2)continue;
        for(const c of alt)push(a.text+c.id,a.cost-Math.log(Math.min(.85,c.prob)),a.edits+1);
        for(const id of missing)push(a.text+id+t.rawId,a.cost+1.15,a.edits+1);
        if(i&&t.t>taps[i-1].t&&t.t-taps[i-1].t<180&&t.strength<.38)push(a.text,a.cost+1.44,a.edits+1);
      }
      paths=[...next.values()].sort((a,b)=>a.cost-b.cost).slice(0,48);
    }
    return paths.filter(a=>a.edits);
  }
  function live(taps,mode='english',prefix='',suffix='',weak=[]){
    if(!ready||!['english','pinyin'].includes(mode)||!Array.isArray(taps)||taps.length<3||taps.length>16)return [];
    const raw=taps.map(t=>t.rawId).join('');
    const py=mode==='pinyin';
    if(!plainContext(prefix,raw,suffix)||raw.length!==taps.length||
       (py?pinyinWord(raw):dict.has(raw)||pinyin.has(raw)))return [];
    const scores=new Map();
    const add=(word,signal)=>{
      if(word===raw||word.length<3||!letters.test(word)||!(py?pinyinWord(word):dict.has(word)))return;
      const score=signal+(py?(pinyin.has(word)?.20:0):.105*Math.log(Math.max(1,dict.get(word))/1e5));
      scores.set(word,Math.max(scores.get(word)??-Infinity,score));
    };
    for(const a of beam(taps,weak))add(a.text,1.58-.34*a.cost);
    const uncertain=[];
    for(const [i,t] of taps.entries()){
      const close=Math.min(t.t-taps[i-1]?.t||Infinity,taps[i+1]?.t-t.t||Infinity);
      const duplicate=raw[i]===raw[i-1]||raw[i]===raw[i+1];
      const low=t.strength<.38||t.candidates?.[0]?.prob<.50;
      if((duplicate&&close<350)||(low&&close>0&&close<245)){
        uncertain.push(i);
        add(remove(raw,i),duplicate?1.40:.85);
      }
      if(i+1<raw.length&&raw[i]!==raw[i+1]&&taps[i+1].t-t.t<270)add(swap(raw,i),.9);
    }
    for(const [i,t] of taps.entries()){
      for(const c of (t.candidates||[]).slice(0,3)){
        if(!/^[a-z]$/.test(c.id)||c.id===raw[i]||!(c.prob>=.085||c.d<=.70))continue;
        const changed=raw.slice(0,i)+c.id+raw.slice(i+1);
        const score=.96+Math.min(.9,2*(c.prob||0));
        add(changed,score);
        for(const j of uncertain)if(j!==i&&raw.length>=5)add(remove(changed,j),score-.52);
      }
    }
    if(!py)for(const word of lookup(raw)){
      const why=reason(raw,word,taps,[]);
      if(why&&why.score>.25)add(word,why.score*.73);
    }
    return [...scores].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,2).map(q=>q[0]);
  }
  function decode(taps,weak=[],opts={}){
    const raw=taps.map(t=>t.rawId).join('');
    const own={raw,best:raw,suggestions:[],changed:false,choices:[],reason:''};
    if(!ready||opts.mode==='literal'||opts.mode==='pinyin'||!plainContext(opts.prefix,opts.typed??raw,opts.suffix)||
      !letters.test(raw)||raw.length!==taps.length||pinyin.has(raw))return own;
    if(dict.has(raw)&&!weak.length&&!taps.some(t=>t.candidates?.[1]?.prob>.14))return own;
    const candidates=lookup(raw),results=[];
    // Keep the spatial beam as an additional proposal generator, never as
    // authority for skipping a missing physical observation.
    if(taps.every(t=>t.pt&&Number.isFinite(t.pt.x)&&Number.isFinite(t.pt.y))){
      const legacy=D.decodeWord(taps,opts.offsets||{},{});
      for(const w of [legacy.best,...legacy.suggestions])if(w!==raw&&dict.has(w)&&!candidates.includes(w))candidates.push(w);
    }
    for(const word of candidates){
      const why=reason(raw,word,taps,weak);if(!why)continue;
      const freq=dict.get(word);
      const score=why.score+.145*Math.log(Math.max(50,freq)/1e5);
      results.push({word,...why,score,count:freq});
    }
    if(!dict.has(raw))for(const p of beam(taps,weak)){
      if(!dict.has(p.text)||p.edits!==2||results.some(v=>v.word===p.text))continue;
      const count=dict.get(p.text);
      results.push({word:p.text,op:'beam',real:false,score:1.4-.33*p.cost+.105*Math.log(count/1e5),count});
    }
    results.sort((a,b)=>b.score-a.score||b.count-a.count);
    const best=results[0];if(!best)return own;
    // Even a plausible dictionary completion without sensor evidence is
    // offered for manual selection only. A real word always wins verbatim.
    if(pinyinWord(raw)&&!results.some(r=>r.real&&r.op==='insert'||r.score>1.84))return own;
    const apply=opts.mode!=='suggest'&&!dict.has(raw)&&best.count>50000&&(!pinyinWord(raw)||best.op==='insert')&&
      best.real&&best.score>1.46&&best.score-(results[1]?.score??0)>.21;
    const chosen=apply?best.word:raw;
    return {...own,changed:apply,best:chosen,reason:best.op,choices:results.slice(0,4),
      suggestions:(apply?[raw]:[]).concat(results.filter(v=>v.word!==chosen).map(r=>r.word)).slice(0,3)};
  }
  // Only completed words with actual delimiter presses are autocorrected.
  // The final unterminated word is left as it appears in the editor.
  function compose(events,weak=[],enabled=true){
    let raw='',text='',pending=[],fixed=0,manual=0,boundary=-Infinity;const edits=[];
    for(const e of events){
      if(e.id==='Backspace'){
        manual++;raw+='◆';text=text.slice(0,-1);pending=[];boundary=e.t??boundary;continue;
      }
      const ch=e.id==='Space'?' ':e.id.length===1?e.id:'◆';
      if(enabled&&ch===' '&&pending.length>=3){
        const cut=text.length-pending.length;
        const result=decode(pending,weak.filter(v=>v.t>boundary&&v.t<(e.t??Infinity)),{prefix:text.slice(0,cut)});
        if(result.changed){fixed++;edits.push({at:cut,raw:result.raw,to:result.best});text=text.slice(0,cut)+result.best;}
      }
      raw+=ch;text+=ch;
      if(letters.test(ch)&&enabled)pending.push(tap(e));else {pending=[];boundary=e.t??boundary;}
    }
    return {raw,text,fixed,manual,edits};
  }
  function rerank(raw,suggestions,result){
    const safe=[raw,...suggestions].filter(w=>typeof w==='string'&&/^[a-z]{3,22}$/.test(w));
    if(safe.length!==suggestions.length+1||safe.length>4||new Set(safe).size!==safe.length||
      !Number.isInteger(result)||result<0||result>=safe.length)return null;
    return [safe[result],...safe.filter((_,i)=>i!==result)];
  }
  return {load,lookup,beam,live,decode,tap,compose,plainContext,pinyinWord,rerank,get ready(){return ready;}};
});
