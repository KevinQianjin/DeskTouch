/* DeskTouch 5.0. Width-normalised coordinates, monotonic milliseconds.
   Optional paper-plane lift model & height-aware pad back-projection. A stroke is attributed to one finger at one time. */
(function(root,make){
  const keyboard=make();
  if(typeof module!=='undefined'&&module.exports)module.exports=keyboard;
  else root.DeskKeys=keyboard;
})(globalThis,function(){
  'use strict';
  const T=typeof module!=='undefined'&&module.exports?require('./oblique.js'):globalThis.DeskTilt;
  const P=typeof module!=='undefined'&&module.exports?require('./pads.js'):globalThis.DeskPads;
  const Pose=typeof module!=='undefined'&&module.exports?require('./camera-pose.js'):globalThis.DeskCameraPose;
  const OneEuro=typeof module!=='undefined'&&module.exports?require('./one-euro.js'):globalThis.DeskOneEuro;
  const TCN=typeof module!=='undefined'&&module.exports?require('./tcn-tap.js'):globalThis.DeskTCN;
  const Temporal=typeof module!=='undefined'&&module.exports?require('./temporal.js'):globalThis.DeskTemporal;
  const Precision=typeof module!=='undefined'&&module.exports?require('./precision.js'):globalThis.DeskPrecision;
  const Outline=typeof module!=='undefined'&&module.exports?require('./outline.js'):globalThis.DeskOutline;
  const Strike=typeof module!=='undefined'&&module.exports?require('./strike.js'):globalThis.DeskStrike;
  const Contact=typeof module!=='undefined'&&module.exports?require('./contact-time.js'):globalThis.DeskContact;
  const Impact=typeof module!=='undefined'&&module.exports?require('./impact.js'):globalThis.DeskImpact;
  const Pulse=typeof module!=='undefined'&&module.exports?require('./pulse.js'):globalThis.DeskPulse;
  const Mesh=typeof module!=='undefined'&&module.exports?require('./mesh-contact.js'):globalThis.DeskMesh;
  const clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
  const med=xs=>{if(!xs.length)return 0;const a=xs.slice().sort((x,y)=>x-y);return (a[(a.length-1)>>1]+a[a.length>>1])/2;};
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const average=(p,ids,k)=>ids.reduce((a,i)=>a+p[i][k],0)/ids.length;
  const tips=[4,8,12,16,20],bases=[0,5,9,13,17];
  const fingerName=i=>(i<5?'左手':'右手')+['拇指','食指','中指','无名指','小指'][i%5];
  const homes=['Space','f','d','s','a','Space','j','k','l',';'];
  const shifted=Object.fromEntries([...'~!@#$%^&*()_+{}|:"<>?'].map((v,i)=>[Array.from('\x601234567890-=[]\\;\',./')[i],v]));
  const rows=[],keys=[],byId={};
  function row(tokens,owners){
    let cursor=0;const y=rows.length-2;
    const list=tokens.map((token,i)=>{
      const [id,w=1]=Array.isArray(token)?token:[token];
      const finger=Number(owners[i]),hand=finger>=5?1:0;
      const key={id,w,finger,hand,x:cursor+w/2,y};cursor+=w;
      keys.push(key);byId[id]=key;
      return key;
    });
    rows.push(list);
  }
  row([...'\x601234567890-=', ['Backspace',2]],'44321166789999');
  row([['Tab',1.5],...'qwertyuiop[]',['\\',1.5]],'44321166789999');
  row([['Caps',1.75],..."asdfghjkl;'",['Enter',2.25]],'4432116678999');
  row([['Shift',2.25],...'zxcvbnm,./',['ShiftR',2.75]],'443211667899');
  row([['Undo',1.5],['Left',1.25],['Right',1.25],['Space',7],['Delete',1.5],['Esc',1.25],['Redo',1.25]],'4320789');
  const labels={Shift:'Shift',ShiftR:'Shift',Backspace:'退格',Caps:'Caps',Enter:'回车',Tab:'Tab',Space:'空格',Left:'←',Right:'→',Delete:'删除',Undo:'撤销',Redo:'重做',Esc:'Esc'};
  const label=id=>labels[id]||id?.toUpperCase()||'';
  const senseDefaults={pitch:100,paper:true,mode:0,pads:true,padStrength:100,guard:8,sensitivity:0,contactGuard:true,contactClock:true,ink:false,lag:0,smart:true,outline:true,webgl:true,decoder:true,tcn:true,gpuMesh:false,mirror:false,rotate:false};
  const printable=(id,shift,caps)=>id==='Space'?' ':id==='Tab'?'\t':id==='Enter'?'\n':
    id.length!==1?'':/[a-z]/.test(id)?(shift!==caps?id.toUpperCase():id):shift?(shifted[id]||id):id;
  // All observations use units of the image width, including the vertical axis.
  function observe(raw,aspect){
    const slots=[null,null];
    if(!Number.isFinite(aspect)||aspect<=0)return slots;
    for(const h of raw){
      if(h?.points?.length!==21||!h.points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)))continue;
      if(Number.isFinite(h.score)&&h.score>0&&h.score<.52)continue;
      const p=h.points.map(q=>({x:q.x,y:q.y/aspect,z:Number.isFinite(q.z)?q.z:0}));
      const span=dist(p[5],p[17]);
      if(span<.032||span>.66)continue;
      const n=p[5].x>p[17].x?0:1;
      const facing=med([5,9,13,17].map(i=>p[0].y-p[i].y))/span;
      const dir=n?1:-1;
      const roll=Math.atan2(dir*(p[17].y-p[5].y),dir*(p[17].x-p[5].x));
      const center={x:average(p,bases,'x'),y:average(p,bases,'y')};
      const inside=i=>p[i].x>.002&&p[i].x<.998&&p[i].y>.002&&p[i].y*aspect<.998;
      // Do not require the wrist (landmark 0) to stay inside the frame: on a tight A4
      // paper view the wrists naturally sit below the bottom edge while all 10 fingers are clear.
      const visible=tips.map((id,i)=>[id-2,id-1,id].every(inside)&&!h.clipped?.[i]);
      const active=visible.filter(Boolean).length;
      const score=active+(h.score||0);
      if(slots[n]&&slots[n].score>=score)continue;
      slots[n]={n,p,world:h.world||null,gpu:!!h.gpu,center,span,roll,facing,score,visible,active,energy:h.energy||[],shadow:h.shadow||[],depth:h.depth||[],outline:h.outline||[],print:h.print,flow:h.flow||[]};
    }
    return slots;
  }
  // One least-squares similarity transform for ASDF and JKL; together.
  // Neither a finger's neutral bias nor a learned correction can warp a key.
  const homeX=6.75;
  const midpoint=(list,fn)=>({x:med(list.map(v=>fn(v).x)),y:med(list.map(v=>fn(v).y))});
  function place(buffer,settings){
    const neutral=[],palms=[];
    for(let n=0;n<2;n++){
      const hands=buffer.map(frame=>frame[n]);
      palms.push({center:midpoint(hands,h=>h.center),span:med(hands.map(h=>h.span)),roll:med(hands.map(h=>h.roll))});
      for(const id of tips)neutral.push(midpoint(hands,h=>h.p[id]));
    }
    const ids=[1,2,3,4,6,7,8,9];
    const x=average(neutral,ids,'x'),y=average(neutral,ids,'y');
    let u=0,v=0,den=0;
    for(const i of ids){
      const dx=byId[homes[i]].x-homeX;
      u+=(neutral[i].x-x)*dx;v+=(neutral[i].y-y)*dx;den+=dx*dx;
    }
    if(u<=0)return null;
    const roll=Math.atan2(v,u),pitch=Math.hypot(u,v)/den*settings.pitch/100;
    if(!Number.isFinite(pitch)||pitch<.008||Math.abs(roll)>Math.PI/4)return null;
    const board=Object.freeze({x,y,pitch,roll,cos:Math.cos(roll),sin:Math.sin(roll)});
    const bias=neutral.map((p,i)=>{
      const q=toGrid(board,p),key=byId[homes[i]];
      if(i%5===0){
        const inward=clamp(q.x,i===0?4.65:7.05,i===0?6.48:10.48);
        return {x:clamp(q.x-inward,-1.45,1.45),y:clamp(q.y-2,-1.95,1.95)};
      }
      return {x:clamp(q.x-key.x,-1.25,1.25),y:clamp(q.y,-1.65,1.65)};
    });
    return {board,bias,palms};
  }
  function toGrid(a,p){
    if(a.paper)return a.grid(p);
    const x=p.x-a.x,y=p.y-a.y;
    return {x:homeX+(x*a.cos+y*a.sin)/a.pitch,y:(y*a.cos-x*a.sin)/a.pitch};
  }
  function toImage(a,x,y){
    if(a.paper)return a.image(x,y);
    const dx=(x-homeX)*a.pitch,dy=y*a.pitch;
    return {x:a.x+dx*a.cos-dy*a.sin,y:a.y+dx*a.sin+dy*a.cos};
  }
  function keyCenter(k){return {x:k.x,y:k.y};}
  function pointFor(layout,index,p){
    const q=toGrid(layout.board,p),off=layout.bias[index];
    return {x:q.x-off.x,y:q.y-off.y};
  }
  function onBoard(p,paper=false){
    return paper?(p.x>=-.40&&p.x<=15.40&&p.y>=-2.85&&p.y<=2.95):(p.x>=0&&p.x<=15&&p.y>=-2.5&&p.y<=2.5);
  }
  // The optional prior is used only to break a close tie between letters.
  const words=('a am an and are as at be by can cat code come day desk do for from go good great hand have he hello help here home how i in is it just key keyboard know like live love me my new no not of ok on one or out please real right see she so some test text thank thanks that the their there they this time to today type typing up us use want we well what when where will with world would yes you your').split(' ');
  function prior(prefix,ch){
    const tail=prefix.slice(-18).toLowerCase().match(/[a-z]+$/)?.[0];
    if(!tail||!/[a-z]/.test(ch))return 0;
    const next=tail+ch;
    if(words.includes(next))return .10;
    if(words.some(w=>w.startsWith(next)))return .065;
    return 0;
  }
  // Distance, key width, finger preference, taught offsets, and close word
  // continuations. A context hint cannot overrule a clear geometric hit.
  function rank(a,index,point,offsets={},prefix='',smart=true){
    const local=index%5;
    if(!a||!onBoard(point,!!a.paper))return [];
    if(a.paper){
      if(local===0){
        const k=byId.Space;
        if(point.y<1.15||point.y>2.95||Math.abs(point.x-k.x)>k.w/2+.35)return [];
        return [{id:'Space',cost:0,raw:0,d:0}];
      }
      // Compare physical rectangles on both sides of a shared boundary.
      // A step bonus for being just inside a key would conceal ambiguity.
      const choices=[];
      for(const k of keys){
        const bias=offsets[k.id],dx=Math.max(0,Math.abs(point.x-k.x-(bias?.x||0))-(k.w-1)*.5);
        const dy=Math.abs(point.y-k.y-(bias?.y||0)),d=Math.max(dx,dy);
        if(d>1.25)continue;
        const raw=d+.015*Math.min(dx,dy);
        choices.push({id:k.id,d,raw,cost:raw});
      }
      choices.sort((a,b)=>a.cost-b.cost);
      if(!choices.length||choices[0].d>.96)return [];
      return choices.slice(0,4);
    }
    if(local===0){
      const space=byId.Space;
      if(Math.abs(point.x-space.x)>space.w/2||Math.abs(point.y-space.y)>.68)return [];
      return [{id:'Space',cost:0,d:0,raw:0}];
    }
    const candidates=[];
    for(const k of keys){
      if(k.y===2)continue;
      const offset=offsets[k.id];
      const dx=Math.max(0,Math.abs(point.x-(offset?.x||0)-k.x)-(k.w-1)*.5);
      const dy=Math.abs(point.y-(offset?.y||0)-k.y);
      const d=Math.hypot(dx,dy);
      if(d>1.16)continue;
      const raw=d+(smart&&index!==k.finger?.115:0);
      candidates.push({id:k.id,cost:raw,d,raw});
    }
    candidates.sort((a,b)=>a.raw-b.raw);
    if(!candidates.length||candidates[0].d>.91)return [];
    if(smart&&candidates[0].d>.32){
      const first=candidates[0].raw;
      for(const k of candidates)if(k.raw-first<.13&&k.id.length===1)k.cost-=prior(prefix,k.id);
      candidates.sort((a,b)=>a.cost-b.cost);
    }
    return candidates.slice(0,4);
  }
  function teach(offsets,a,point,id,weight=1){
    const k=byId[id];
    if(!a||!k||k.y===2)return null;
    const c=keyCenter(k),x=point.x-c.x,y=point.y-c.y;
    if(Math.abs(x)>1.22||Math.abs(y)>1.16)return null;
    const old=offsets[id]||{x:0,y:0,n:0};
    const n=Math.min(old.n,5),amount=weight/(n+weight+.5);
    return {...offsets,[id]:{
      x:clamp(old.x+(x-old.x)*amount,-.57,.57),
      y:clamp(old.y+(y-old.y)*amount,-.57,.57),
      n:Math.min(40,n+1)
    }};
  }
  function neighbours(a,b){
    const u=byId[a],v=byId[b];
    return !!(u&&v&&a!==b&&a.length===1&&b.length===1&&
      Math.abs(u.y-v.y)<=1&&Math.abs(u.x-v.x)<=1.01);
  }
  // Each of the two labelled keys is tapped three times. Never apply a
  // partial calibration. Ignore an isolated outlier and reject overlaps.
  function trainPair(offsets,ids,samples){
    if(!neighbours(ids[0],ids[1])||samples.length!==2)return {error:'请选择两个相邻的字符键'};
    const centres=[],keys=ids.map(id=>byId[id]);
    for(let i=0;i<2;i++){
      const seq=samples[i];
      if(seq.length<3||seq.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))return {error:'每个键需要三次敲击'};
      const p={x:med(seq.map(q=>q.x)),y:med(seq.map(q=>q.y))};
      const inliers=seq.filter(q=>dist(p,q)<=.27);
      if(inliers.length<2)return {error:label(ids[i])+' 的三次落点较分散，请重试'};
      const c=midpoint(inliers,x=>x);
      if(Math.max(Math.abs(c.x-keys[i].x),Math.abs(c.y-keys[i].y))>.76)return {error:'偏差过大，请先检查纸张和蓝框的对齐'};
      centres.push(c);
    }
    const [a,b]=centres,[u,v]=keys;
    const delta=((b.x-a.x)*(v.x-u.x)+(b.y-a.y)*(v.y-u.y))/dist(u,v);
    const spread=samples.map((seq,i)=>med(seq.map(p=>dist(p,centres[i]))));
    if(delta<Math.max(.52,spread[0]+spread[1]+.25))return {error:'两键落点重叠或顺序相反，请按提示重试'};
    const result={...offsets};
    for(let i=0;i<2;i++){
      const p=centres[i],k=keys[i];
      result[ids[i]]={x:clamp(p.x-k.x,-.57,.57),y:clamp(p.y-k.y,-.57,.57),n:3};
    }
    for(let i=0;i<2;i++){
      const k=keys[i],c=centres[i];
      const first=rank({paper:true},k.finger,c,result,'',false);
      if(first[0]?.id!==ids[i]||first[1]&&first[1].cost-first[0].cost<.19)return {error:'与其他按键太接近，请检查定位并重试'};
    }
    return {offsets:result};
  }
  function newSide(){return {reason:'waiting',trail:[],noise:[],ready:Infinity,last:null};}
  function displacement(p,q){return {x:p.x-q.x,y:p.y-q.y};}
  function jointMove(layout,hands){
    if(!hands.every(Boolean))return false;
    const {palms,board}=layout;
    const [a,b]=hands.map((h,n)=>displacement(h.center,palms[n].center));
    const da=Math.hypot(a.x,a.y)/board.pitch,db=Math.hypot(b.x,b.y)/board.pitch;
    // A stretch of one hand should never drag the keyboard.
    // A whole-keyboard turn or change of distance may pivot around one
    // wrist. In that case only one centre moves, but both palms transform.
    const rotate=hands.map((h,n)=>h.roll-palms[n].roll);
    const zoom=hands.map((h,n)=>Math.log(h.span/palms[n].span));
    const together=([l,r],limit,spread)=>l*r>0&&Math.min(Math.abs(l),Math.abs(r))>limit&&Math.abs(l-r)<spread;
    if(Math.max(da,db)>.32&&(together(rotate,.155,.14)||together(zoom,.135,.11)))return true;
    if(Math.min(da,db)<.46)return false;
    const coherent=(a.x*b.x+a.y*b.y)/(da*db*board.pitch**2);
    return coherent>.48||Math.min(da,db)>.84;
  }
  function local(h,i,pitch){
    const id=tips[i],p=h.p[id],b=h.p[id-2],joint=h.p[id-1];
    return {x:(p.x-h.center.x)/pitch,y:(p.y-h.center.y)/pitch,
      z:(p.z-b.z)/pitch,arc:(p.y-2*joint.y+b.y)/pitch};
  }
  function shift(h,g,pitch,relaxed=false){
    const palm=dist(h.center,g.center)/pitch;
    const common=tips.slice(1).filter((id,i)=>h.visible[i+1]&&g.visible[i+1]&&
      Math.hypot(h.p[id].x-g.p[id].x-h.center.x+g.center.x,h.p[id].y-g.p[id].y-h.center.y+g.center.y)/pitch<Math.max(.24,.7*palm)).length;
    const pLim=relaxed?.48:.30,maxLim=relaxed?.98:.81;
    return (palm>pLim&&common>=3)||palm>maxLim||Math.abs(h.roll-g.roll)>(relaxed?.38:.32)||
      Math.abs(Math.log(h.span/g.span))>(relaxed?.28:.22);
  }
  // Paper supplies all grid coordinates, including the empty table before
  // hands enter. Never fit the key positions to the hands in this mode.
  function seatPaper(engine,hands,t,board){
    if((engine.layout?.board||null)!==board||!engine.onPaper){
      engine.flush();engine.sides=[newSide(),newSide()];engine.rest=[];engine.onPaper=true;
      engine.layout=board?{board,palms:[null,null],bias:Array.from({length:10},()=>({x:0,y:0}))}:null;
    }
    for(let n=0;n<2;n++){
      const h=hands[n],side=engine.sides[n];
      if(!board||!h||h.facing<-.1){
        side.reason=board&&h?'rotate':'waiting';side.ready=Infinity;side.trail=[];
        if(board)engine.layout.palms[n]=null;
        continue;
      }
      if(!engine.layout.palms[n]){
        engine.layout.palms[n]={span:h.span};side.noise=Array(5).fill(.022);
      }
      const pitch=engine.layout.palms[n].span/3;
      side.trail=side.trail.filter(q=>t-q.t<140);
      const moving=side.trail.some(v=>shift(h,v.h,pitch,true));
      side.trail.push({h,t});side.reason=moving?'move':'ready';
      if(moving)side.ready=Infinity;
      else if(!Number.isFinite(side.ready))side.ready=t;
    }
  }
  function seat(engine,hands,t){
    const {sides,options}=engine;
    const moving=[false,false];
    for(let n=0;n<2;n++){
      const h=hands[n],side=sides[n];
      if(!h){side.trail=[];side.reason='waiting';side.ready=Infinity;continue;}
      if(h.facing<-.08){side.trail=[];side.reason='rotate';side.ready=Infinity;continue;}
      const pitch=engine.layout?.board.pitch||h.span/3;
      side.trail=side.trail.filter(v=>t-v.t<185);
      moving[n]=side.trail.some(v=>shift(h,v.h,pitch));
      side.trail.push({h,t});side.last=t;
      side.reason=moving[n]?'move':engine.layout?'ready':h.visible.slice(1).every(Boolean)?'align':'partial';
      if(moving[n])side.ready=Infinity;
      else if(!Number.isFinite(side.ready))side.ready=t;
    }
    if(!hands.some(Boolean)){
      engine.emptySince??=t;
      if(engine.layout&&t-engine.emptySince>850){engine.layout=null;engine.flush();engine.moved=true;}
    }else engine.emptySince=null;
    if(engine.layout&&jointMove(engine.layout,hands)){
      engine.layout=null;engine.rest=[];engine.moved=true;engine.flush();
      for(const side of sides)side.reason='move';
      return;
    }
    if(engine.layout)return;
    if(!sides.every(side=>side.reason==='align')){
      if(!sides.some(s=>s.reason==='waiting')||t-(engine.rest.at(-1)?.t??0)>150)engine.rest=[];
      return;
    }
    const first=engine.rest[0]?.hands;
    if(first&&hands.some((h,n)=>{
      const pitch=h.span/3,ref=first[n];
      return dist(ref.center,h.center)/pitch>.29||med(tips.slice(1).map(k=>dist(h.p[k],ref.p[k])/pitch))>.44;
    }))engine.rest=[];
    engine.rest.push({hands,t});
    const target=engine.moved?570:860;
    if(engine.rest.length<5||t-engine.rest[0].t<target)return;
    const frames=engine.rest.map(frame=>frame.hands);
    const layout=place(frames,options);engine.rest=[];
    if(!layout){for(const side of sides)side.reason='rotate';return;}
    engine.layout=layout;engine.moved=false;engine.flush();
    for(let n=0;n<2;n++){
      const side=sides[n];
      side.reason='ready';side.ready=t;
      side.noise=tips.map((_,i)=>{
        const seq=frames.map(v=>local(v[n],i,layout.palms[n].span/3));
        return clamp(med(seq.slice(1).map((v,k)=>dist(v,seq[k]))),.009,.135);
      });
    }
  }
  const reasonText={
    waiting:'请让双手与手腕同时入镜',align:'保持自然打字姿势，正在定位',partial:'请露出两手的四根主键手指',
    rotate:'请让指尖朝画面上方，可在设置中旋转',move:'双手停稳后自动定位',
    boundary:'落在相邻键之间，暂未输入',unstable:'落点变化过快，暂未输入',
    silent:'听到声音，未发现对应的手指动作',similar:'两指动作接近，这次没有输入',
    outside:'落点超出键盘范围',noisy:'信号间隔过短',ready:'键盘已就位',gap:'画面中断，已暂停输入'
  };
  function sample(h,layout,i,t){
    const p=pointFor(layout,5*h.n+i,h.p[tips[i]]);
    const tip=h.p[tips[i]],pitch=layout.palms[h.n].span/3;
    return {...local(h,i,pitch),point:p,t,
      palmZ:(tip.z-average(h.p,bases,'z'))/pitch,u:tip.x,v:tip.y,metricMotion:!h.gpu,
      depth:Number.isFinite(h.depth[i])?clamp(h.depth[i],0,3):null,localEnergy:clamp(h.energy[i]||0,0,1),shadow:clamp(h.shadow?.[i]||0,0,1)};
  }
  // Recover displacement relative to the calibrated sheet normal, not
  // the camera's raw y-axis. Use the complete tip-to-palm depth delta,
  // including the ray term in the differential of perspective projection.
  // An image-space move of one whole row can be a pure vertical stroke.
  function sheetMotion(a,b,pose){
    if(!a||!b.metricMotion||!pose?.valid||pose.weight<.08||b.t-a.t>204)return;
    const dz=b.palmZ-a.palmZ;
    if(!Number.isFinite(dz)||Math.abs(dz)>3.2)return;
    const delta=Pose.toPaperDir(pose,b.x-a.x+(b.u-.5)*dz/pose.f,
      b.y-a.y+(b.v-.5/pose.aspect)*dz/pose.f,dz);
    const travel=Math.hypot(delta.x,delta.y);
    if(!Number.isFinite(travel)||!Number.isFinite(delta.z))return;
    b.normal=delta.z;b.plane=travel;
    b.vertical=delta.z>Math.max(.108,.72*travel)&&dz>-.045;
    b.ascending=delta.z<-.136&&(delta.z<-.36*travel&&dz<.045||
      travel>.35&&b.localEnergy<.22);
    b.planar=travel>.47&&Math.abs(delta.z)<.19*travel;
  }
  // Consensus is local to a stroke, never a long-running average. This
  // removes a one-frame boundary jump without dragging a later keystroke.
  function landing(series,hit,when){
    const at=series.indexOf(hit),p=series[at-1],n=series[at+1],r=series[at+2];
    const a=p&&hit.t-p.t<=82?p.point:null,b=hit.point,c=n&&n.t-hit.t<=82?n.point:null;
    const after=r&&r.t-when<=148&&r.t-n.t<=82?r.point:null;
    const median=(u,v,w)=>({x:med([u.x,v.x,w.x]),y:med([u.y,v.y,w.y])});
    const mix=(u,v,k)=>({x:u.x*(1-k)+v.x*k,y:u.y*(1-k)+v.y*k});
    // A finger that travelled through a border then settled before the next
    // sample is better located at the stop than at the earlier sound time.
    if(a&&c&&dist(b,c)>.20&&dist(a,b)>.19&&n.t-when<=82&&
        (b.x-a.x)*(c.x-b.x)+(b.y-a.y)*(c.y-b.y)>.018){
      if(!r)return {point:b,method:'moving',wait:true,uncertain:true};
      if(after&&dist(c,after)<.17)return {point:mix(c,after,.35),method:'stop'};
      return {point:b,method:'sweep',uncertain:true};
    }
    if(a&&c&&dist(a,c)<.38&&Math.min(dist(a,b),dist(b,c))>.26){
      if(dist(a,b)>.91&&dist(b,c)>.91)return {point:b,method:'jump',uncertain:true};
      return {point:median(a,b,c),method:'median'};
    }
    if(c&&dist(b,c)<.34){
      if(after&&dist(b,after)<.35&&dist(c,after)<.26)return {point:median(b,c,after),method:'settled'};
      return {point:mix(b,c,.36),method:'settled'};
    }
    if(a&&dist(a,b)<.33)return {point:mix(b,a,.24),method:'return'};
    if(a&&c&&dist(b,c)>.40&&dist(a,b)>.40)return {point:b,method:'sweep',uncertain:true};
    return {point:b,method:'instant'};
  }
  // A motion peak can precede a landing. Select a real observation used
  // to locate the landing. Do not substitute the latest live camera image.
  function contactFrame(series,hit,pick){
    const at=series.indexOf(hit);
    if(at<0)return hit;
    const next=series[at+1],before=series[at-1];
    if(pick.method==='stop'&&next&&next.t-hit.t<=82)return next;
    if(pick.method==='median'&&before&&next&&hit.t-before.t<=82&&next.t-hit.t<=82)
      return [next,before,hit].sort((a,b)=>dist(a.point,pick.point)-dist(b.point,pick.point))[0];
    return hit;
  }
  function boundaryCheck(board,point,index,candidates,offsets,guard){
    if(!guard||!candidates.length)return false;
    const first=candidates[0],k=byId[first.id],bias=first.correction||offsets[first.id];
    if(board.paper&&index%5===0){
      return point.y<1.25+guard||point.y>2.95-guard||Math.abs(point.x-k.x)>k.w/2+.35-guard;
    }
    if(candidates.length<2)return false;
    // Probability-sorted alternatives need not be the nearest physical
    // neighbours. Keep the edge veto tied to the closest other rectangle.
    const second=candidates.slice(1).reduce((a,b)=>a.d<b.d?a:b),other=byId[second.id];
    // Test geometry before language and finger priors. The separation is
    // twice the distance to a boundary between two normal adjacent keys.
    const gap=Math.abs(first.d-second.d);
    const dx=Math.abs(point.x-k.x-(bias?.x||0)),dy=Math.abs(point.y-k.y-(bias?.y||0));
    const edge=Math.min(k.w/2-dx,.5-dy);
    // A free-hand grid already adapts each fingertip to its resting position.
    if(!board.paper)return gap<guard&&edge<guard*.5;
    if(gap<guard*2)return true;
    return edge<guard*.65&&second.d<.5+guard&&Math.abs(k.y-other.y)<=1;
  }
  // A neighbouring finger sliding along a row can change many pixels
  // without a corresponding bend or downward movement.
  function sideways(a,b){
    return Math.abs(b.x-a.x)>.18&&Math.abs(b.y-a.y)<.075&&
      Math.abs(b.z-a.z)<.042&&Math.abs(b.arc-a.arc)<.04;
  }
  // Motion across the keyboard and flex at the striking fingertip are
  // different signals. Inspect a short path in palm coordinates so a
  // travelling finger cannot win on distance or changing pixels alone.
  function travelling(series,i){
    const a=series[i-1],b=series[i],p=series[i-2],r=series[i+1];
    const dz=b.z-a.z,curl=Math.abs(b.arc-a.arc);
    if(b.ascending||b.planar)return true;
    if(b.vertical&&b.localEnergy>.105)return false;
    if(dz<-.065)return true;
    if(sideways(a,b))return true;
    const dx=b.x-a.x,dy=b.y-a.y;
    let path=Math.hypot(dx,dy);
    const extendsRun=(u,v)=>dx*(v.x-u.x)+dy*(v.y-u.y)>.004;
    if(p&&b.t-p.t<=145&&extendsRun(p,a))path=Math.max(path,dist(p,b));
    if(r&&r.t-a.t<=145&&extendsRun(b,r))path=Math.max(path,dist(a,r));
    // Long reaches need stronger independent flex than a small tap.
    // Scaling is bounded to avoid penalising a strike at a distant key.
    const liftEvidence=.078+clamp(path-.32,0,.72)*.088;
    return path>.32&&dz<liftEvidence&&curl<.14;
  }
  function scoreMotion(series,when,noise,last){
    // Look around the sound timestamp using both earlier and later frames.
    // No elevated pose or previously held key is required.
    const hit=series.reduce((best,q)=>!best||Math.abs(q.t-when)<Math.abs(best.t-when)?q:best,null);
    if(!hit||Math.abs(hit.t-when)>103)return null;
    let strength=0,signal=null;
    for(let i=1;i<series.length;i++){
      const b=series[i],a=series[i-1],dt=b.t-a.t;
      if(b.t<when-112||a.t>when+59||dt<7||dt>210)continue;
      const r=series[i+1];
      if(dt>158){
        // A late video frame can span an impact. Only accept a short
        // displacement with independent sound, bend, pixel evidence and
        // stable samples on both sides. A lost hand has no prior sample.
        const p=series[i-2];
        if(!p||!r||Math.abs(b.t-when)>76||b.localEnergy<.34||b.z-a.z<.11||
          a.t-p.t>96||r.t-b.t>96||dist(a,p)>.10||dist(b,r)>.12||
          dist(a,b)>.40||dist(a.point,b.point)>.42||dist(b.point,r.point)>.15)continue;
      }
      const delta=dist(a,b),change=Math.abs(b.z-a.z),curve=Math.abs(b.arc-a.arc);
      const factor=clamp(44/dt,.45,1.65);
      const xy=Math.max(0,delta-noise*1.32);
      const bend=Math.min(.28,change*.40+curve*.36);
      const px=b.localEnergy;
      // A change in brightness with no fingertip motion is not a press.
      if(xy<.014&&(px<.095||change+.65*curve<.036))continue;
      if(travelling(series,i))continue;
      const brake=r&&r.t-b.t<135&&dist(b,r)<delta*.65;
      const late=clamp(1-Math.abs(when-b.t)/190,.24,1);
      // Suppress the earlier stroke's return, while preserving a fresh
      // impulse at the next sound (including another strike on the same key).
      const returning=b.t-last<165&&b.t<when-23;
      // Lateral travel alone is weak evidence of a tap, particularly
      // when the neighbouring finger is moving at the same time.
      const sliding=delta>.16&&change<.037&&curve<.04&&px<.115;
      const confidence=sliding?.09:(delta>.28&&change<.065&&px<.19?.42:1);
      const energy=(Math.min(.24,xy)*.74+Math.min(bend*1.45,xy*1.7+px*.6)+px*.35)*factor*late*(brake?1.14:1)*(returning?.30:1)*confidence;
      if(energy>strength){strength=energy;signal=b;}
    }
    // Audio chooses a time window. If a clear impulse arrives a frame
    // later and then stops, resolve its position at the impulse, not at the
    // stationary fingertip that happened to be closest to the sound.
    if(signal&&signal!==hit&&Math.abs(signal.t-when)<=75&&dist(signal.point,hit.point)>.22){
      const at=series.indexOf(signal),before=series[at-1],after=series[at+1];
      const struck=signal.z-before.z>.071||Math.abs(signal.arc-before.arc)>.12;
      const stopped=after&&after.t-signal.t<=90&&dist(signal,after)<.19;
      if(struck&&stopped&&signal.localEnergy>.16)return {strength,hit:signal,signal};
    }
    return {strength,hit,signal};
  }
  function visualMotion(series,noise,threshold){
    if(series.length<4)return null;
    const [p,a,b,c]=series.slice(-4),dt=b.t-a.t,after=c.t-b.t;
    if(dt>144||after>144||Math.min(dt,after)<7)return null;
    const reach=dist(a,b),fall=dist(b,c);
    const turn=(b.x-a.x)*(c.x-b.x)+(b.y-a.y)*(c.y-b.y);
    const reverse=turn<-.28*reach*fall&&fall>.035;
    const brake=fall/after<.42*reach/dt;
    if(reach<Math.max(.058,noise*2.55)||reach>1.9||(!reverse&&!brake))return null;
    // An approach can stop in mid-air as the finger travels to a neighbour.
    // A marked bend towards the camera is not the downward impulse.
    if(b.z-a.z<-.065)return null;
    // The largest visual impulse may precede the stop by one frame.
    // Keep the event tied to that impulse and the location tied to the stop.
    if(brake&&reach>.15&&fall<.14&&dist(p,a)>.12&&a.t-p.t<=85&&dt<=82&&
       a.localEnergy>.18&&a.z-p.z>.040&&!travelling(series,series.length-3)&&
       (a.x-p.x)*(b.x-a.x)+(a.y-p.y)*(b.y-a.y)>.014){
      const strike=Math.min(.5,dist(p,a))+Math.min(.30,(a.z-p.z)*.64)+a.localEnergy*.42;
      if(strike>=threshold)return {strength:strike,hit:b,signal:a};
    }
    if(travelling(series,series.length-2))return null;
    const flex=Math.abs(b.z-a.z)+Math.abs(b.arc-a.arc)*.48;
    // Short, isolated taps (especially at oblique camera angles) can have weak
    // monocular depth change. Keep clear optical + brake/reverse impulses.
    const shortTap=reach<=.34&&(Math.abs(b.y-a.y)>.038||Math.abs(b.z-a.z)>.032)&&b.localEnergy>=.16&&
      ((brake&&dist(p,a)<.10)||reverse);
    const size=Math.min(.28,reach)+Math.min(.30,flex*.85)+b.localEnergy*(shortTap?.44:.36);
    if(size<threshold||(!shortTap&&flex<.024&&b.localEnergy<.22)||(flex<.032&&b.localEnergy<.11)||
       (dist(p,b)<.045&&b.localEnergy<.16))return null;
    return {strength:size,hit:b,signal:b};
  }
  // Integrate one or two consecutive downward increments. At 18–30 Hz
  // the largest patch change often belongs to the frame *before* the
  // lowest joint. Deceleration is evaluated along the paper normal only:
  // a finger may already be travelling sideways to the next key.
  function normalImpact(series,when,mic,noise,sensitivity){
    if(series.length<4)return null;
    let best=null;
    for(let i=mic?2:series.length-2;i<series.length-1;i++){
      const a=series[i-1],b=series[i],c=series[i+1];
      if(!Number.isFinite(b.normal)||!Number.isFinite(c.normal)||b.t-a.t>117||c.t-b.t>118||
        b.t-a.t<7||c.t-b.t<7||b.t<when-(mic?85:121)||b.t>when+62)continue;
      if(b.normal<.041||b.plane>.36||c.normal>Math.max(.065,.39*b.normal))continue;
      const joined=a.normal>.06&&a.plane<.28&&a.normal>.54*a.plane&&b.t-a.t<85;
      const height=b.normal+(joined?a.normal:0);
      const parallel=b.plane+(joined?a.plane:0);
      const light=Math.max(0,b.localEnergy,joined?a.localEnergy:0);
      const cleanStop=light>.16&&parallel<.10&&c.plane<.14&&c.normal<.035;
      const tol=(cleanStop?.115:.14)-.009*sensitivity;
      if(height<Math.max(tol,3.55*noise)||height<parallel*.82)continue;
      if(light<.095&&(height<.29||height<parallel*1.5||!mic&&b.t-a.t<44))continue;
      if(mic&&Math.abs(when-b.t)>65&&light<.18)continue;
      const weight=mic?clamp(1-Math.abs(b.t-when)/150,.47,1):1;
      const power=(.19+Math.min(.44,height*.84)+light*.44-Math.min(.12,parallel*.4))*weight;
      if(!best||best.strength<power)best={hit:b,signal:b,strength:power,normalImpact:true,short:true,
        verticalTravel:height,light,departing:c.plane>.12||c.normal<-.09};
    }
    return best;
  }
  class Engine{
    constructor(settings={},offsets={}){
      this.options={...senseDefaults,...settings};this.offsets=offsets;this.counter=0;this.reset();
    }
    reset(){
      this.sides=[newSide(),newSide()];this.audioMode=null;
      this.layout=null;this.rest=[];this.emptySince=null;this.moved=false;this.onPaper=false;
      this.lastFrame=null;this.lastHeard=-Infinity;this.flush();
    }
    flush(){
      this.gate=new T.Gate();this.gate.reset();
      this.history=tips.concat(tips).map(()=>[]);this.pending=[];
      this.fingers=Array.from({length:10},()=>new Strike.Finger());
      this.clock=new Contact.Clock();this.queue=new Strike.Queue();this.sync=new Precision.Synchronizer();this.recent=[];
      this.lastIndex=-1;this.lastHand=[null,null];this.trace=[];this.lastWeak=-Infinity;
      this.filters=tips.concat(tips).map(()=>OneEuro?new OneEuro.PointFilter2D(2.8,0.65,1.0,0.85):null);
      this.latch=Array(10).fill(null);
      this.suppressUntil=[0,0];
      this.used=[];this.previous=Array(10).fill(-Infinity);this.lastStroke=-Infinity;
      this.focus=null;this.wake=Infinity;
    }
    configure(options,offsets=this.offsets){
      const refresh=['pitch','rotate','mirror'].some(k=>options[k]!==this.options[k]);
      this.options={...this.options,...options};this.offsets=offsets;
      if(refresh)this.reset();else this.flush();
    }
    update(raw,t,aspect,aux={}){
      if(this.lastFrame!==null&&(t-this.lastFrame>235||t<=this.lastFrame))this.reset();
      this.lastFrame=t;
      const {audio=false,knocks=[],prefix='',paused=false}=aux;
      const feeds=aux.flow?raw.map((h,i)=>({...h,flow:aux.flow[i]})):raw;
      const hands=observe(feeds,aspect),s=this.options,events=[],rejected=[],pendingKeys=[];
      const mode=paused?'pause':audio?'listening':'visual';
      if(mode!==this.audioMode){this.flush();this.audioMode=mode;this.wake=t;this.lastHeard=t-1;}
      if(!Number.isFinite(this.wake))this.wake=t;
      if(aux.paper!==undefined){
        if(aux.paper?.paper){
          const pose=Pose.estimate(aux.paper,aspect);
          for(const hand of hands)Pulse.orient(hand,aux.paper,pose);
        }
        seatPaper(this,hands,t,aux.paper);
      }
      else{
        if(this.onPaper){this.layout=null;this.onPaper=false;this.flush();this.sides=[newSide(),newSide()];}
        seat(this,hands,t);
      }
      if(!Number.isFinite(this.wake))this.wake=t;
      const board=this.layout?.board||null,markers=Array(10).fill(null);
      const diagnostics=[],weak=[],source=aux.source||(raw.some(h=>h.gpu)?'gpu':'cpu');
      const adaptive=!!(s.contactClock&&board?.paper&&!aux.training&&!paused);
      if(adaptive)this.clock.tick(t);
      const current=board?.paper&&s.smart!==false&&!aux.training&&Precision.matches(aux.profile,board,source,aux.pad?.strength??0)?aux.profile:null;
      if(this.personal!==current){this.personal=current;this.model=Precision.prepare(current);}
      const timeModel=current&&aux.timeModel||null;
      const pose=board?.paper&&Pose?Pose.estimate(board,aspect):null;
      const log=(reason,r=null)=>diagnostics.push({reason,uid:r?.uid??++this.counter,t:r?.t??t,index:r?.index??null,
        ...(r?.review?{review:r.review}:{}),...(r?.window?{cadence:r.window.cadence,wait:r.window.wait}:{}),
        ...(r?.timing?{timing:r.timing}:{}),key:r?.id??null,top:r?.candidates?.slice(0,3).map(c=>c.id)||[],method:r?.method??'',source:r?.source??source});
      const lens=!aux.training&&aux.lens&&T.matches(aux.lens.view,board)?aux.lens:null;
      const usePads=!!(board?.paper&&aux.pad);
      const exact=usePads&&T.matches(aux.pad.model?.view,board);
      const moved=usePads&&!exact&&Pulse.transfer(aux.pad.model?.view,board);
      const trained=exact||moved?aux.pad.model:null;
      const contacts=Array(10).fill(null);
      let tilt=null;
      // Do not apply the legacy F/G offsets a second time to corrected coordinates.
      const tiltOffsets=lens?{...this.offsets,f:undefined,g:undefined}:null;
      if(!lens||paused)this.gate.reset();
      let best=null;
      for(let n=0;n<2;n++){
        const side=this.sides[n],h=hands[n];
        const overlap=board?.paper&&h?.world?tips.filter((id,i)=>{
          const point=board.grid(h.p[id]);
          return h.visible[i]&&onBoard(point,true);
        }).length:null;
        for(let i=0;i<5;i++){
          const j=5*n+i,series=this.history[j];
          if(!h||!board||!h.visible[i]||side.reason==='rotate'){
            if(lens?.index===j)this.gate.reset();
            series.length=0;continue;
          }
          const b=sample(h,this.layout,i,t);
          if(board.paper&&pose?.valid){
            b.palm=board.grid(h.center);
            Pulse.attach(b,h,i,pose);
            if(overlap!=null)b.overlap=overlap;
            if(!aux.training&&h.flow[i]&&lens?.index!==j)b.flow=h.flow[i];
            if(series.at(-1)?.palm)b.palmShift=dist(b.palm,series.at(-1).palm);
            const others=h.energy.filter((_,j)=>i!==j);
            if(others.length>=3)b.otherPeak=Math.max(...others);
            b.texture=h.energy.length===5&&Number.isFinite(h.energy[i]);
            if(h.gpu){
              b.ray=board.grid(h.p[tips[i]]);b.hinge=board.grid(h.p[tips[i]-2]);
              b.otherEnergy=med(others)||0;
            }
          }
          if(usePads){
            const gpuPad=aux.meshPad?aux.meshPad(n,i,t):null;
            let p=P.contact(P.geometry(h,i,board,aspect,true),trained?.entries[j],aux.pad.strength);
            if(gpuPad&&p&&Number.isFinite(gpuPad.x)&&Number.isFinite(gpuPad.y)&&dist(gpuPad,p)<.52){
              p={...p,x:gpuPad.x,y:gpuPad.y,heightMm:gpuPad.heightMm,mesh:true};
            }else if(p&&h.world&&Mesh&&board?.paper){
              const wc=Mesh.worldCue(h,i,Pose?Pose.estimate(board,aspect):null);
              if(wc)p.worldDipMm=wc.dipRiseMm;
            }
            if(!p){
              if(j===lens?.index)this.gate.reset();
              series.length=0;continue;
            }
            if(i&&s.smart&&s.outline!==false&&!h.gpu&&h.outline[i]&&lens?.index!==j&&Outline)
              b.outline=Outline.displacement(board,h.p[tips[i]],h.outline[i]);
            if(adaptive){
              b.tip=p.tip;
              if(s.ink&&h.print&&!h.gpu)b.print=h.print;
            }
            contacts[j]=p;
            if(i===1)h.pad=p;
            b.point={x:p.x,y:p.y};
          }
          if(j===lens?.index&&!paused){
            if(side.reason!=='ready')this.gate.reset();
            else{
              const f=T.measure(h,board,t);
              tilt=b.tilt=this.gate.push(f?T.project(lens,f):null);
              if(tilt)b.point=tilt.point=T.personal(lens,tilt.point);
            }
          }
          const offsets=b.tilt?tiltOffsets:Precision.offsetsAt(this.model,j,byId,b.point,this.offsets);
          let previewList=rank(board,j,b.point,offsets,prefix,s.smart);
          if(this.model&&!b.tilt)previewList=Precision.rank(previewList,byId,j,b.point,this.model,[0,0],0,pose,offsets,s.smart,null,b.outline&&Outline.stable(series,b));
          const candidate=previewList[0],off=candidate?.correction||(candidate&&offsets[candidate.id]);
          const x=b.point.x-(off?.x||0),y=b.point.y-(off?.y||0);
          const disp=this.filters?.[j]&&!b.tilt?this.filters[j].filter({x,y},t):{x,y};
          if(onBoard({x,y},!!board.paper))markers[j]={index:j,x,y,id:candidate?.id||null};
          if(contacts[j]){contacts[j].marker={x,y};contacts[j].smooth=disp;}
          if(paused||side.reason!=='ready'){series.length=0;continue;}
          const prev=series.at(-1);
          if(prev&&t-prev.t>(audio?210:i!==0&&board.paper&&pose?.valid&&!prev.tilt?204:165)){series.length=0;this.latch[j]=null;}
          if(prev&&!b.tilt&&dist(prev,b)>2.1){series.length=0;this.latch[j]=null;}
          series.push(b);while(series.length&&series[0].t<t-440)series.shift();
          if(b.ray)Strike.observe2D(series.at(-2),b,pose);
          else sheetMotion(series.at(-2),b,pose);
          this.fingers[j].step(series);
          // Update per-finger Schmitt-trigger press/release hysteresis latch:
          // once pressed, a finger stays locked until it clearly lifts, moves to another key,
          // or exhibits a second independent descent. A hold alone cannot repeat.
          const lat=this.latch[j];
          if(lat&&lat.pressed){
            const lifted=(b.z-lat.z<-.045)||(b.y-lat.y<-.055);
            const movedKey=dist(b.point,lat.point)>.52;
            if(adaptive&&!b.tilt&&Number.isFinite(b.reach)?this.clock.arm(j,b,lat,this.fingers[j].jitter):
              lifted||movedKey||b.rearmed||b.opticalLift)this.latch[j]=null;
          }
          if(!prev||series.length<2)continue;
          const m=dist(b,prev)-side.noise[i]*1.6+b.localEnergy*.3;
          if(m>.075&&(!best||m>best.m)){
            if(candidate&&!b.tilt?.air&&!b.tilt?.waiting)best={index:j,id:candidate.id,m,t};
          }
        }
        // Whole-hand coherent movement suppression (placing, lifting, or sweeping a hand):
        // if >= 3 non-thumb fingers move coherently in the same direction, suppress visual fires briefly.
        if(h&&board&&side.reason==='ready'){
          const vecs=[];
          for(let i=1;i<5;i++){
            const seq=this.history[5*n+i];
            if(seq.length>=2){
              const a=seq[seq.length-2],b=seq[seq.length-1];
              if(b.t-a.t<=90){
                const dx=b.x-a.x,dy=b.y-a.y;
                if(Math.hypot(dx,dy)>.15)vecs.push({dx,dy});
              }
            }
          }
          if(vecs.length>=3){
            const mx=vecs.reduce((s,v)=>s+v.dx,0)/vecs.length,my=vecs.reduce((s,v)=>s+v.dy,0)/vecs.length;
            const aligned=vecs.filter(v=>v.dx*mx+v.dy*my>0).length;
            if(aligned>=3&&Math.hypot(mx,my)>.14)this.suppressUntil[n]=Math.max(this.suppressUntil[n],t+165);
          }
        }
      }
      if((tilt?.air||tilt?.waiting)&&this.focus?.index===lens.index)this.focus=null;
      if(best)this.focus=best;
      if(this.focus&&(t-this.focus.t>295||!hands[this.focus.index<5?0:1]||!board||this.sides[this.focus.index<5?0:1].reason!=='ready'||paused))this.focus=null;
      if(audio&&!paused&&board)for(const t0 of knocks){
        if(!Number.isFinite(t0)||t0<=this.lastHeard||t0<this.wake||t0<t-340)continue;
        this.lastHeard=t0;
        this.pending.push(t0+s.lag+this.sync.offset);
      }
      const mark=(index,signal)=>{
        this.fingers[index].consume(signal.t);
      };
      const commit=(record,hit)=>{
        const {index,t:instant,point}=record;
        // Only accepted events change the refractory clocks. A rejected
        // impulse consumes exactly one motion observation, never a key.
        this.lastStroke=Math.max(this.lastStroke,instant);this.lastIndex=index;
        this.previous[index]=Math.max(this.previous[index],instant);
        const seq=this.history[index],last=seq.at(-1);
        if(record.rebounded)this.latch[index]=null;
        else if(last&&!seq.some(q=>q.t>hit.t&&(q.y<hit.y-.055||q.z<hit.z-.045||dist(q.point,hit.point)>.52))){
          this.latch[index]={pressed:true,t:instant,point,z:hit.z,y:hit.y};
          this.fingers[index].commit(hit);
        }
        if(adaptive)this.clock.consume(record,hit,last,this.latch[index]?.pressed===true);
        this.used[index]=record.signalTime;
        this.lastHand[Math.floor(index/5)]=Impact.remember(record,hit);
        while(seq.length>1&&seq[1].t<=instant-15)seq.shift();
      };
      const refine=(record,seen)=>{
        const {index,point}=record,seq=this.history[index],last=seq.at(-1),before=seq.at(-2);
        if(!last||last.t!==t||!before||record.anchor!==board||!hands[index<5?0:1])return 'lost';
        if(record.window){
          const reason=Contact.review(record,last,before,this.clock,board,this.lastStroke);
          if(reason)return reason;
        }
        if(record.rebounded||record.unsettled||!record.window&&last.t-record.signalTime>163||last.z<record.bottom.z-.067||
           before.t<record.signalTime||dist(point,last.point)>.29||dist(before.point,last.point)>.155)return 'expired';
        const q={x:.21*point.x+.34*before.point.x+.45*last.point.x,y:.21*point.y+.34*before.point.y+.45*last.point.y};
        const offsets=record.method==='compensated'?tiltOffsets:Precision.offsetsAt(this.model,index,byId,q,this.offsets);
        const original=rank(board,index,q,offsets,prefix,s.smart);
        const model=record.method==='compensated'?null:this.model;
        const edge=model&&last.outline?Outline.stable(seq,last):null;
        const list=Precision.rank(original,byId,index,q,model,record.direction,.02,pose,offsets,s.smart,record.predicted,edge,record.fieldContext);
        if(!list.length||!record.candidates.slice(0,2).some(c=>c.id===list[0].id))return 'expired';
        const win=byId[list[0].id];
        if(win.id.length!==1||dist(last.point,before.point)>.105)return;
        const strong=Precision.confident(list,s.guard/100);
        if(!strong&&boundaryCheck(board,q,index,list,offsets,s.guard/100+.012))return;
        if(model&&list.some(c=>c.learned)&&!strong&&
           !(list[0].learned&&list[0].prob>=.60&&list[0].prob-list[1]?.prob>.30))return;
        const resolve=p=>{
          const o=record.method==='compensated'?tiltOffsets:Precision.offsetsAt(model,index,byId,p,this.offsets);
          return Precision.rank(rank(board,index,p,o,prefix,s.smart),byId,index,p,model,
            record.direction,.02,pose,o,s.smart,record.predicted,edge,record.fieldContext)[0]?.id;
        };
        if(resolve(last.point)!==win.id||resolve(before.point)!==win.id)return;
        record.point=q;record.id=win.id;record.method='refined';record.contactTime=last.t;
        record.candidates=list;
        if(edge)record.outline=edge;else delete record.outline;
        record.margin=(list[1]?.cost||1)-list[0].cost;
        if(usePads){
          const off=list[0].correction||offsets[win.id];
          record.padPoint={x:q.x-(off?.x||0),y:q.y-(off?.y||0)};
        }
        if(this.previous[index]<record.t)commit(record,record.bottom);
        return 'confirmed';
      };
      const emit=item=>{
        const r=item.record;
        delete r.bottom;delete r.fieldContext;r.decided=t;
        if(item.lost){log('lost',r);return;}
        if(item.ambiguous){rejected.push('boundary');pendingKeys.push(r);weak.push(r);log('boundary',r);return;}
        events.push(r);log('submitted',r);
      };
      const choose=(when,mic,fallback=false)=>{
        const all=[];
        for(let j=0;j<10;j++){
          const side=this.sides[j<5?0:1],a=board,series=this.history[j];
          if(!a||series.length<2||when<side.ready+(a.paper?55:110)||when<this.wake+105)continue;
          if(!mic&&when<this.suppressUntil[j<5?0:1])continue;
          if(!mic&&this.latch[j]?.pressed)continue;
          const noise=side.noise[j%5];
          const covered=lens?.index===j&&series.at(-1)?.tilt;
          let r=covered?T.strike(series,when,mic):mic?scoreMotion(series,when,noise,this.previous[j]):visualMotion(series,noise,.24-.022*s.sensitivity);
          const finger=this.fingers[j];
          if(!mic&&!covered&&a.paper&&!r&&j%5!==0)r=finger.seek(series,s.sensitivity,travelling);
          if(!covered&&!mic&&a.paper&&series.at(-1)?.metricMotion===false&&!r)
            r=Strike.depthImpact(series);
          if(!covered&&a.paper&&pose?.valid){
            const aligned=series.at(-1).ray?Strike.projectedImpact(series,when,mic,s.sensitivity):
              normalImpact(series,when,mic,noise,s.sensitivity);
            if(aligned&&(!r?.signal||Math.abs(aligned.hit.t-r.hit.t)<85||aligned.strength>r.strength))r=aligned;
            if(!aligned&&j%5!==0&&!this.latch[j]?.pressed&&when>=this.suppressUntil[j<5?0:1]){
              const burst=Strike.repeatImpact(series,when,mic,this.previous[j],s.sensitivity);
              if(burst&&(!r?.signal||r.strength<burst.strength))r=burst;
            }
          }
          if(!covered&&a.paper&&pose?.valid&&!aux.training&&j%5!==0){
            const fast=Pulse.optical(series,s.sensitivity,t,this.previous[j]??-Infinity);
            if(!r&&!mic&&!fallback)r=Pulse.sparse(series,s.sensitivity)||
              Pulse.learned(series,this.model?.probability,Precision.features)||
              (adaptive&&s.contactGuard?Contact.shortStop(series,s.sensitivity):null);
            if(adaptive&&s.contactGuard&&!mic&&!fallback&&!r)
              r=Contact.bridged(series,s.sensitivity,pose,Pose.backProject);
            if(adaptive&&fast){
              fast.flow=Contact.peak(fast.flow,series.at(-2),series.at(-1));
              fast.point={x:fast.hit.point.x+fast.flow.dx,y:fast.hit.point.y+fast.flow.dy};
            }
            if(fast&&fast.flow.t>this.wake+90&&fast.flow.t>finger.consumed&&
               (!mic||Math.abs(fast.flow.t-when)<72)&&
               (!r||Math.abs(fast.flow.t-r.hit.t)<77&&fast.strength>r.strength*(adaptive&&fast.flow.rebound&&fast.flow.quality>.78&&fast.flow.cross<.08?.68:.85)))r=fast;
          }
          if(!covered&&!r?.flow&&r?.signal?.ray&&!r.projected&&!r.burst){
            const p=r.signal;
            if(p.opticalLift||!mic&&(p.localEnergy<.128||p.transverse>.42&&p.extension<.24)||
               p.palmShift>.054&&p.localEnergy<p.otherEnergy+.075&&p.approach<p.palmShift*2.3)continue;
          }
          if(!mic&&!covered&&a.paper&&r?.signal&&!r.flow&&!r.normalImpact&&!r.projected&&!r.burst){
            const before=series[series.indexOf(r.signal)-1],q=r.signal;
            if(q.ascending||q.planar||before&&q.localEnergy<.075&&
               (dist(before.point,q.point)>.40||q.plane>.20&&q.normal<.065)&&!q.vertical)continue;
          }
          if(!covered&&r?.signal?.tilt)continue;
          if(!r?.signal&&timeModel&&!mic&&!covered&&j%5!==0&&series.length>=4){
            const [a,b,c]=series.slice(-3),power=Strike.faint(a,b,c);
            if(power>.137&&timeModel.predict(Temporal.trace(this.history,j,series.length-2))?.tap>.83)
              r={signal:b,hit:b,strength:.26+power*.34,short:true,experimental:true};
          }
          if(r?.signal&&r.signal.t<=finger.consumed)continue;
          if(a.paper&&!covered&&r?.signal&&!r.flow&&Strike.gliding(series,r.signal))continue;
          if(r?.signal&&r.signal.t-(this.used[j]??-Infinity)<56)continue;
          if(r?.signal&&fallback){
            const thumbHit=(r.normalImpact&&r.light>.155&&r.verticalTravel>.15||r.projected&&r.signal.localEnergy>.17)&&
              r.hit.point.y>1.60&&r.hit.point.y<2.45&&Math.abs(r.hit.point.x-byId.Space.x)<byId.Space.w/2-.15;
            if(covered||j%5===0&&r.strength<.5&&!thumbHit||r.strength<.27-.012*s.sensitivity||
              !Strike.isDescent(series,r.signal)&&!r.short||this.pending.some(at=>Math.abs(at-(r.flow?.t??r.hit.t))<85))continue;
          }
          const pTap=!covered&&s.tcn!==false&&TCN?TCN.score(series):0;
          if(r&&r.signal&&pTap>0&&!r.short)r.strength=Math.max(0,r.strength+(pTap-.5)*.10);
          if(!r||!r.signal||r.strength<(mic?.095-.011*s.sensitivity:.20))continue;
          if(a.paper&&!covered&&!mic&&!aux.training&&Pulse.unconfirmed(r))continue;
          // In pure visual mode, use 1D-TCN to gate borderline jitter/hover while preserving clear strikes,
          // and guard thumbs near the bottom frame edge against crop-induced Spacebar spam.
          const clearDown=a.paper&&r.signal.turn&&Strike.isDescent(series,r.signal)&&
            r.signal.rearmed&&r.signal.localEnergy>=.16&&r.strength>.275;
          if(!mic&&!covered&&!r.short&&!clearDown&&s.tcn!==false&&TCN&&series.length>=6&&pTap<.22&&r.strength<.44)continue;
          if(!mic&&!covered&&!r.normalImpact&&!r.projected&&j%5===0&&r.hit?.point?.y>2.35&&(r.strength<.46||(pTap<.40&&r.strength<.65)))continue;
          const instant=mic?when:r.flow?.t??r.bridge??r.hit.t;
          if(adaptive&&!covered){
            r.moment=Contact.reconstruct(r,series);
            if(r.moment?.optical)r.point=r.moment.point;
            if((r.flow||Number.isFinite(r.signal.reach))&&this.clock.repeated(j,r)){log('echo',{index:j,t:instant});mark(j,r.signal);continue;}
          }
          if(s.contactGuard&&!mic&&a.paper&&!covered&&!aux.training&&!r.signal.ray){
            const evidence=r.evidence=Impact.assess(r,series,j,s.sensitivity);
            if(evidence){
              const reason=evidence.reason||Impact.conflict(r,this.lastHand[Math.floor(j/5)],series,j,instant);
              if(reason){
                log(reason,{index:j,t:instant});
                // A rejected motion cannot be reused as a click next frame.
                if(reason==='echo'||reason==='carried'||reason==='sliding')mark(j,r.signal);
                continue;
              }
              r.strength*=.84+.30*Math.min(1,evidence.power);
            }
          }
          const independent=a.paper&&!covered&&Strike.independent(finger,r,series);
          const rapid=r.burst||independent&&r.signal.rearmed&&r.strength>.25;
          const alternating=independent&&this.lastIndex>=0&&Math.floor(j/5)!==Math.floor(this.lastIndex/5);
          if(instant<this.lastStroke||r.flow&&this.recent.some(v=>Math.abs(instant-v)<58))continue;
          const hold=rapid?73:mic?85:130,roll=alternating?27:independent&&this.lastIndex!==j?44:mic?55:65;
          if(instant-this.previous[j]<hold||instant-this.lastStroke<roll){
            if(independent&&r.signal.t>this.previous[j])log('merged',{index:j,t:instant});
            continue;
          }
          if(r.signal.t<=(this.used?.[j]??-Infinity))continue;
          let personal=.5;
          if(!covered&&this.model?.probability){
            const x=Precision.features(series,series.indexOf(r.signal));
            if(x){personal=this.model.probability(x);r.strength*=1+(personal-.5)*.36;}
          }
          const predicted=timeModel&&!covered?timeModel.predict(Temporal.trace(this.history,j,series.indexOf(r.signal))):null;
          if(predicted){
            r.strength*=1+(predicted.tap-.5)*.66;personal=predicted.tap*.8+personal*.2;
          }
          if(adaptive&&r.evidence){
            const local=s.tcn?this.model?.motion?.(Contact.vector(series,series.indexOf(r.signal))):undefined;
            r.confidence=Contact.fuse(r,personal,pTap,local);
            if(Contact.weakStop(r,this.clock.dt)){
              log('unsettled',{index:j,t:instant});mark(j,r.signal);continue;
            }
            if(r.confidence!=null)r.strength*=.80+.36*r.confidence;
          }
          all.push({...r,pTap,predicted,personal,index:j,anchor:a,instant});
        }
        all.sort((x,y)=>y.strength-x.strength);
        const top=all[0];
        if(mic&&tilt?.waiting&&t-when<285&&!this.pending.length)return 'wait';
        if(!top){
          if(mic&&tilt?.air&&t-when<115&&!this.pending.length)return 'wait';
          if(mic&&t-when<92&&!this.pending.length&&this.history.some(h=>{
            const b=h.at(-1),a=h.at(-2);
            return a&&b&&b.t===t&&b.t-a.t>158&&Math.abs(b.t-when)<=76&&b.z-a.z>=.11&&b.localEnergy>=.34;
          }))return 'wait';
          if(mic){
            const reason=this.sides.some(a=>a.reason==='ready')?'silent':this.sides.some(a=>a.reason==='move')?'move':'waiting';
            if(!this.recent.some(a=>Math.abs(a-when)<85)){rejected.push(reason);log(reason);}
            else log('merged');
          }
          return;
        }
        if(all[1]&&all[1].strength>top.strength*(mic?.94:.91)){
          const second=all[1];
          const sameHand=Math.floor(top.index/5)===Math.floor(second.index/5)&&top.index%5!==0&&second.index%5!==0;
          const energyLead=(top.signal?.localEnergy||0)-(second.signal?.localEnergy||0);
          const tcnLead=(top.pTap||0)-(second.pTap||0);
          const coupledWin=sameHand&&(energyLead>.08||tcnLead>.12||(Math.abs(top.index-second.index)===1&&top.strength>second.strength*1.03));
          if(!coupledWin&&!(adaptive&&Contact.fingerWins(top,second))&&top.personal-second.personal<.18){
            const ids=all.slice(0,2).map(q=>rank(board,q.index,q.hit.point,this.offsets,'',false)[0]).filter(Boolean);
            const uncertain={uid:++this.counter,t:top.instant,index:top.index,id:ids[0]?.id,candidates:ids,point:top.hit.point,method:'coupled',source:mic?'sound':'visual'};
            mark(top.index,top.signal);mark(second.index,second.signal);
            rejected.push('similar');weak.push(uncertain);log('similar',uncertain);return;
          }
        }
        const {index,anchor,hit,instant,signal}=top;
        const pick=top.bridge!=null?{point:top.point,method:'bridge'}:top.flow?{point:top.point,method:'optical'}:top.burst?{point:hit.point,method:'rapid'}:(top.projected||top.normalImpact)&&top.departing?{point:hit.point,method:'bottom'}:top.tiltPoint?{point:T.personal(lens,top.tiltPoint),method:'compensated'}:landing(this.history[index],hit,instant);
        // On slow cameras wait one extra frame only for a crossing where
        // no stop could be observed yet. Never borrow a later keystroke.
        if(mic&&pick.wait&&t-when<99&&this.pending.length===0)return 'wait';
        let point=pick.point;
        if(top.bridge==null&&top.evidence&&pose?.valid&&s.smart&&s.guard){
          const raw=rank(anchor,index,point,{},'',false);
          if(!raw.slice(0,2).some(c=>this.offsets[c.id]||this.model?.pins?.[c.id])){
            const stable=Impact.lateral(this.history[index],top,point,raw,pose,byId)||
              Impact.rowStop(this.history[index],top,point,raw,byId);
            if(stable)point=stable;
          }
        }
        // World-relative or optical motion is needed to separate approach
        // direction from planar drift. Retain the calibrated fallback otherwise.
        const context=adaptive&&!top.tiltPoint&&s.smart&&(Number.isFinite(signal.reach)||top.flow||signal.print)?Contact.context(top,this.history[index],point):null;
        const offsets=top.tiltPoint?tiltOffsets:Precision.offsetsAt(this.model,index,byId,point,this.offsets);
        const descriptor=Precision.describe(this.history[index],hit,signal,this.history,index);
        if(context&&Number.isFinite(context.arc))descriptor.flex=context.arc;
        const contact=contactFrame(this.history[index],hit,pick);
        if(!top.flow&&!top.tiltPoint&&contact.outline&&dist(point,contact.point)<.23){
          const measure=Outline.stable(this.history[index],contact);
          if(measure)descriptor.outline=measure;
        }
        const list=rank(anchor,index,point,offsets,prefix,s.smart);
        const candidates=anchor.paper&&!top.tiltPoint?
          Precision.rank(list,byId,index,point,this.model,descriptor.direction,descriptor.scatter,pose,offsets,s.smart,top.predicted,descriptor.outline,context):list;
        mark(index,signal);
        const id=candidates[0]?.id,uid=++this.counter;
        if(!id){rejected.push('outside');log('outside',{uid,index,t:instant});return;}
        if(top.bridge!=null&&(id.length!==1||candidates[0].d>.38||candidates[0].prob<.50)){
          log('unstable',{uid,index,t:instant,id});return;
        }
        if(Impact.special(top,id,point,candidates[0].d)){
          log('sweep',{uid,index,t:instant,id});return;
        }
        if(!mic&&!aux.training&&anchor.paper&&signal.texture&&!top.flow&&!top.tiltPoint&&
           id.length>1&&id!=='Space'&&(signal.localEnergy<.08||
             signal.palmShift>.40&&signal.localEnergy<signal.otherPeak+.05)){
          log('unstable',{uid,index,t:instant,id});return;
        }
        if(top.burst&&(!mic&&candidates[0].d>.41||id.length!==1)){
          log('unstable',{uid,index,t:instant,id});return;
        }
        const record={id,uid,index,t:instant,signalTime:top.flow?.t??top.bridge??signal.t,contactTime:top.flow?.t??top.bridge??contact.t,point,anchor,pose,candidates,method:pick.method,
          source:mic?'sound':fallback?'visual-fallback':'visual',...descriptor,personal:top.personal,predicted:top.predicted,
          normal:signal.normal,parallel:signal.plane,verticalTravel:top.verticalTravel,
          ...(top.flow?{rebounded:top.flow.rebound}:{}),
          alternative:all[1]?{index:all[1].index,strength:all[1].strength}:null,phase:signal.turn||this.fingers[index].phase,
          strength:top.strength,pTap:top.pTap||0,margin:candidates.length>1?candidates[1].cost-candidates[0].cost:1};
        if(adaptive&&top.moment&&(top.flow||Number.isFinite(signal.reach))){
          const m=top.moment;
          if(m.optical)record.peakTime=m.t;
          record.timing={dt:Math.round(m.dt),peakAge:Math.round(t-(top.bridge??m.t)),quality:Math.round(100*m.trust),
            score:Math.round((top.confidence??.5)*100),shift:Math.round(m.shift*1000)};
        }
        this.focus=null;
        this.recent.push(top.flow?.t??top.bridge??signal.t);if(this.recent.length>10)this.recent.shift();
        if(mic&&top.flow?.rebound&&top.flow.quality>=.68&&top.strength>.40&&!all[1])
          this.sync.pair(top.flow.t,when-this.sync.offset);
        else if(mic&&!top.flow&&top.strength>=.26&&Strike.isDescent(this.history[index],signal)&&!top.uncertain)
          this.sync.pair(signal.t,when-this.sync.offset);
        if(usePads){
          const off=candidates[0].correction||offsets[id];
          record.padPoint={x:point.x-(off?.x||0),y:point.y-(off?.y||0)};
        }
        if(top.tiltPoint){
          record.delay=top.delay;
          if(top.uncertain){
            if(id==='f'||id==='g'){
              const other=id==='f'?'g':'f';
              record.unsettled=true;
              record.candidates=[candidates[0],candidates.find(k=>k.id===other)||{id:other}];
              rejected.push('boundary');pendingKeys.push(record);weak.push(record);log('boundary',record);
            }else{rejected.push('unstable');log('unstable',record);}
            return;
          }
        }
        // A slow landing may yield two adjacent impulses on the same finger.
        // A clearer second observation can settle a pending strike, but must
        // never be delivered as a second key. A real repeat has its own cycle.
        const earlier=this.queue.items.find(item=>item.hold&&item.record.index===index&&
          Math.abs(record.signalTime-item.record.signalTime)<56);
        if(earlier&&(earlier.record.anchor!==record.anchor||dist(earlier.record.point,point)>.52||
           !earlier.record.candidates.slice(0,2).some(c=>c.id===id)))return;
        if(!aux.training&&s.guard){
          if(pick.uncertain){rejected.push('unstable');log('unstable',record);return;}
          if(!Precision.confident(candidates,s.guard/100)&&
             (boundaryCheck(anchor,point,index,candidates,offsets,s.guard/100)||
             (candidates[1]&&candidates[0].d>candidates[1].d&&candidates[0].prob<.70&&anchor.paper))){
            if(!earlier){
              if(context)record.fieldContext={arc:context.arc,risk:context.risk,print:context.print};
              if(adaptive&&!top.tiltPoint&&this.clock.dt>=60)record.window=this.clock.window(record.signalTime,t);
              record.bottom=hit;this.queue.push(record,true,t);log('pending',record);
            }
            return;
          }
        }
        if(earlier){
          record.uid=earlier.record.uid;record.method='refined';
          log('merged',{index,t:instant});
          earlier.hold=false;earlier.record=record;
          this.queue.items.sort((a,b)=>a.record.t-b.record.t||a.record.uid-b.record.uid);
        }else this.queue.push(record,false,t);
        commit(record,hit);
      };
      if(!paused){
        if(audio){
          while(this.pending.length&&t>=this.pending[0]+55){
            const when=this.pending.shift();
            if(t-when<=350&&choose(when,true)==='wait'){
              this.pending.unshift(when);break;
            }
          }
          if(board?.paper&&!aux.training)choose(t,false,true);
        }else choose(t,false);
        this.queue.release(t,refine,emit);
        // A faint *distinct* strike may help rank a word. It has no effect
        // on the press lifecycle or cooldown, never emits a key and never
        // enters the automatic calibration set.
        if(board?.paper&&s.decoder&&!aux.training&&!weak.length&&!events.length&&!this.queue.items.length){
          const faint=[];
          for(let j=0;j<10;j++){
            const seq=this.history[j],b=seq.at(-2),a=seq.at(-3),c=seq.at(-1);
            if(!a||!b||j%5===0||b.t<this.suppressUntil[j<5?0:1]||b.t-this.wake<125||
               this.latch[j]?.pressed||b.t<=this.fingers[j].consumed||b.t-this.lastWeak<92||
               this.recent.some(v=>Math.abs(v-b.t)<86)||this.pending.some(v=>Math.abs(v-b.t)<90))continue;
            const power=Strike.faint(a,b,c);
            if(!power)continue;
            const candidates=Precision.rank(rank(board,j,b.point,this.offsets,'',s.smart),byId,j,b.point,
              this.model,[0,0],.05,pose,this.offsets,s.smart);
            const k=candidates[0];
            if(k&&/^[a-z]$/.test(k.id)&&k.d<.4&&k.prob>.52){
              faint.push({t:b.t,id:k.id,point:b.point,index:j,strength:power,source:'visual',method:'weak',candidates});
            }
          }
          faint.sort((a,b)=>b.strength-a.strength);
          if(faint.length&&(!faint[1]||faint[0].strength>1.55*faint[1].strength)){
            const e=faint[0];e.uid=++this.counter;weak.push(e);log('weak',e);this.lastWeak=e.t;
          }
        }
      }
      return {hands,sides:this.sides,board,pose,markers,weak,diagnostics,lagEstimate:this.sync.offset,
        queued:this.queue.items.length,personalActive:!!this.model,phases:this.fingers.map(f=>f.phase),contacts:usePads?contacts:null,padMatched:!!trained,padMoved:!!moved,focus:this.focus,events,rejected,pendingKeys,tilt,lensActive:!!lens,
        seen:hands.reduce((x,h)=>x+(h?.active||0),0)};
    }
  }
  // Single editor, with selection-aware edits. Nothing goes to Windows input.
  const clusters=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
  function boundary(text,pos,direction){
    if(!clusters)return clamp(pos+direction,0,text.length);
    if(direction<0)return clusters.segment(text).containing(pos-1)?.index??0;
    const q=clusters.segment(text).containing(pos);
    return q?q.index+q.segment.length:text.length;
  }
  class Editor{
    constructor(){this.text='';this.start=0;this.end=0;this.caps=false;this.shift=false;this.undo=[];this.redo=[];this.last=null;}
    snapshot(){return {text:this.text,start:this.start,end:this.end};}
    select(a,b=a){this.start=clamp(a,0,this.text.length);this.end=clamp(b,this.start,this.text.length);}
    memorize(){
      this.undo.push(this.snapshot());if(this.undo.length>80)this.undo.shift();this.redo=[];
    }
    external(value,a,b){
      if(value!==this.text){this.memorize();this.text=value;this.last=null;}
      this.select(a,b);
    }
    replace(s,record=true){
      if(record)this.memorize();
      this.text=this.text.slice(0,this.start)+s+this.text.slice(this.end);
      this.select(this.start+s.length);this.last=null;
    }
    key(id,event=null){
      const {start:a,end:b}=this;
      if(id==='Shift'||id==='ShiftR'){this.shift=!this.shift;return;}
      if(id==='Caps'){this.caps=!this.caps;return;}
      if(id==='Esc'){this.shift=false;this.caps=false;this.last=null;return;}
      if(id==='Undo'||id==='Redo'){
        const [from,to]=id==='Undo'?[this.undo,this.redo]:[this.redo,this.undo];
        if(from.length){to.push(this.snapshot());Object.assign(this,from.pop());}
        this.last=null;return;
      }
      if(id==='Left'||id==='Right'){
        const dir=id==='Left'?-1:1;
        this.select(a!==b?(dir<0?a:b):boundary(this.text,a,dir));this.last=null;return;
      }
      if(id==='Backspace'||id==='Delete'){
        if(a===b&&((id==='Delete'&&b===this.text.length)||(id==='Backspace'&&!a)))return;
        this.memorize();
        if(a===b){
          if(id==='Backspace')this.start=boundary(this.text,a,-1);else this.end=boundary(this.text,a,1);
        }
        this.replace('',false);return;
      }
      if(!Object.prototype.hasOwnProperty.call(byId,id))return;
      const char=printable(id,this.shift,this.caps);
      if(!char)return;
      const shift=this.shift,caps=this.caps;
      this.replace(char);this.shift=false;
      if(event&&id.length===1)this.last={event,shift,caps,char,at:a};
    }
    correct(id){
      const l=this.last;
      if(!l||id.length!==1||!byId[id]||this.text.slice(l.at,l.at+l.char.length)!==l.char)return null;
      this.memorize();this.select(l.at,l.at+l.char.length);
      this.replace(printable(id,l.shift,l.caps),false);
      return l.event;
    }
  }
  const phrase='hello world 2026';
  function compareKeys(actual,target=phrase){
    // Edit-distance alignment counts an inserted press once instead of
    // declaring every subsequent correctly typed key to be a mismatch.
    const table=Array.from({length:target.length+1},()=>[]);
    for(let i=0;i<=target.length;i++)for(let j=0;j<=actual.length;j++){
      if(!i||!j){table[i][j]={wrong:0,missed:i,extra:j,total:i+j};continue;}
      const sub=table[i-1][j-1],del=table[i-1][j],add=table[i][j-1];
      const wrong=Number(actual[j-1]!==target[i-1]);
      table[i][j]=[{...sub,wrong:sub.wrong+wrong,total:sub.total+wrong},
        {...del,missed:del.missed+1,total:del.total+1},
        {...add,extra:add.extra+1,total:add.total+1}].sort((a,b)=>a.total-b.total)[0];
    }
    return table[target.length][actual.length];
  }
  // Only created for a comparison trial. Copy registration, not editor
  // state, queued sound, recent strokes, or the text the user is asked for.
  // Both engines then get the same new frames from a single tracker.
  function comparisonEngine(current,reference){
    const copy=new reference.Engine({...current.options},{...current.offsets});
    const layout=current.layout;
    if(layout)copy.layout={board:layout.board,palms:layout.palms.slice(),bias:layout.bias.slice()};
    copy.sides=current.sides.map(side=>({...side,noise:side.noise.slice(),trail:side.trail.slice()}));
    copy.rest=current.rest.slice();
    for(const name of ['onPaper','moved','emptySince','lastFrame','audioMode','lastHeard'])copy[name]=current[name];
    return copy;
  }
  const trialCode=id=>id==='Space'?' ':id.length===1?id:'◆';
  function archive(settings,offsets){
    const data={v:500,settings:{},offsets:{}};
    for(const [k,v] of Object.entries(senseDefaults)){
      const raw=k==='mode'?Math.round(settings?.[k]):settings?.[k];
      const limits={pitch:[70,135],mode:[0,3],padStrength:[40,150],guard:[0,16],sensitivity:[-5,5],lag:[-100,100]};
      data.settings[k]=typeof v==='boolean'?(typeof raw==='boolean'?raw:v):
        (Number.isFinite(raw)?clamp(raw,...limits[k]):v);
    }
    if(!data.settings.paper&&data.settings.mode===3)data.settings.mode=0;
    for(const k of keys){
      const q=offsets?.[k.id];
      if(q&&[q.x,q.y,q.n].every(Number.isFinite)&&Math.abs(q.x)<=.57&&Math.abs(q.y)<=.57&&q.n>=1&&q.n<=40){
        data.offsets[k.id]={x:q.x,y:q.y,n:q.n};
      }
    }
    return data;
  }
  return {Engine,Editor,archive,comparisonEngine,trialCode,phrase,compareKeys,rows,keys,byId,homes,tips,shifted,label,printable,senseDefaults,reasonText,
    observe,place,rank,teach,neighbours,trainPair,landing,contactFrame,boundaryCheck,toImage,toGrid,keyCenter,pointFor,onBoard,fingerName};
});
