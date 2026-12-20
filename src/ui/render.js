import {frontView} from './front.mjs'
const K=window.DeskKeys
const chains=[[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[17,0]]
const colors={tip:'#53d7ff',candidate:'#ffdb84',hit:'#6af6bc'}
const glyph={Shift:'⇧',ShiftR:'⇧',Enter:'↵',Space:'空格',Backspace:'⌫',Tab:'⇥',Caps:'⇪'}

// The camera and the editor each need a different viewport. The only grid
// is the engine's fixed 15 x 5 definition. No per-hand transform is drawn.
function paperGrid(pen,a,scale,focus,flash,training,debug){
  for(const k of K.keys){
    const hit=flash?.id===k.id,near=focus?.id===k.id,learn=training?.id===k.id
    const points=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([dx,dy])=>a.image(k.x+dx*(k.w-.087)/2,k.y+dy*.456))
    pen.beginPath()
    for(let j=0;j<4;j++){const p=points[j];j?pen.lineTo(p.x*scale,p.y*scale):pen.moveTo(p.x*scale,p.y*scale)}
    pen.closePath()
    pen.strokeStyle=hit?'#05be96':near?'#eb8b11':learn?'#347de4':'#0571acb5'
    pen.lineWidth=hit||near||learn?2.5:1.1;pen.stroke()
    if(hit||near||learn){
      pen.fillStyle=hit?'#08db9f60':near?'#ffbd3c77':'#1c9cff77';pen.fill()
    }
    if(debug){
      const p=a.image(k.x,k.y)
      pen.fillStyle='#0078cd';pen.beginPath();pen.arc(p.x*scale,p.y*scale,1.25,0,2*Math.PI);pen.fill()
    }
  }
}
function glass(pen,a,scale,focus,flash,training,debug){
  if(a.paper){paperGrid(pen,a,scale,focus,flash,training,debug);return}
  const unit=scale*a.pitch
  pen.save()
  pen.translate(a.x*scale,a.y*scale)
  pen.rotate(a.roll)
  pen.translate(-6.75*unit,0)
  pen.lineWidth=.85
  pen.beginPath()
  pen.roundRect(-.03*unit,-2.53*unit,15.06*unit,5.06*unit,.22*unit)
  pen.strokeStyle='#ecfaff9c';pen.stroke()
  pen.fillStyle=debug?'#08214055':'#0925471e';pen.fill()
  for(const k of K.keys){
    if(k.y===2&&k.id!=='Space')continue
    const hit=flash?.id===k.id,active=focus?.id===k.id,teaching=training?.id===k.id
    const x=k.x*unit,y=k.y*unit,w=unit*(k.w-.078),h=unit*.914
    pen.beginPath();pen.roundRect(x-w/2,y-h/2,w,h,.15*unit)
    pen.lineWidth=hit||active||teaching?1.55:.75
    pen.fillStyle=hit?'#65f4bedd':active?'#ffe093e6':teaching?'#9ce4ffdc':'#12365010'
    pen.strokeStyle=active||teaching||hit?'#ffffff':'#ffffffcc'
    pen.fill();pen.stroke()
    const text=glyph[k.id]||K.label(k.id)
    pen.font='600 '+Math.max(7,Math.min(24,unit*.43))+'px Segoe UI, Microsoft JhengHei, sans-serif'
    pen.textAlign='center';pen.textBaseline='middle'
    pen.fillStyle=hit||active||teaching?'#042538':'#fff'
    pen.lineWidth=2.3;pen.lineJoin='round'
    if(!hit&&!active&&!teaching){
      pen.strokeStyle='#061834b3';pen.strokeText(text,x,y,.92*w)
    }
    pen.fillText(text,x,y,.92*w)
  }
  if(debug){
    pen.lineWidth=.9;pen.strokeStyle='#ffcb64bd';pen.setLineDash([4,3])
    pen.beginPath();pen.moveTo(0,0);pen.lineTo(15*unit,0)
    pen.moveTo(6.75*unit,-2.5*unit);pen.lineTo(6.75*unit,2.5*unit);pen.stroke()
  }
  pen.restore()
}
// The blue ring is the tracked fingertip. The amber centre follows
// the contact estimate used by ranking. Green holds the committed point.
function padDots(pen,frame,project,flash,unit){
  const r=Math.min(6,Math.max(3.1,unit*.112))
  for(const [j,c] of frame.contacts.entries()){
    if(!c?.marker)continue
    const tip=project(c.tip),p=project(c.smooth||c.marker),hit=flash?.index===j
    if(![p.x,p.y,tip.x,tip.y].every(Number.isFinite))continue
    pen.save()
    pen.lineCap='round'
    if(Math.hypot(p.x-tip.x,p.y-tip.y)>r){
      pen.beginPath();pen.moveTo(tip.x,tip.y);pen.lineTo(p.x,p.y)
      pen.lineWidth=3.2;pen.strokeStyle='#0b2b4adb';pen.stroke()
      pen.lineWidth=1.3;pen.strokeStyle='#fef5d4';pen.stroke()
    }
    const dot=(a,size,ink,ring)=>{
      pen.beginPath();pen.arc(a.x,a.y,size,0,Math.PI*2)
      pen.strokeStyle='#031e37';pen.lineWidth=ring?4.1:1.65
      if(!ring){pen.fillStyle=ink;pen.fill()}
      pen.stroke()
      if(ring){pen.strokeStyle=ink;pen.lineWidth=2.2;pen.stroke()}
    }
    dot(tip,r+1,'#52d9ff',true)
    dot(p,r*(frame.focus?.index===j?1.22:1),'#ff9e27',false)
    if(hit&&flash.point){
      const k=project(flash.point)
      dot(k,r*1.6,'#51edac',false)
      pen.strokeStyle='#063e36';pen.lineWidth=1.8;pen.beginPath()
      pen.moveTo(k.x-r*.76,k.y);pen.lineTo(k.x-r*.2,k.y+r*.58);pen.lineTo(k.x+r*.77,k.y-r*.58);pen.stroke()
    }
    pen.restore()
  }
}
function frontOverlay(pen,frame,view,flash,training){
  const unit=view.unit
  for(const k of K.keys){
    const hit=flash?.id===k.id,learn=training?.id===k.id,near=frame.focus?.id===k.id
    if(!hit&&!near&&!learn)continue
    const p=view.image(k.x,k.y),w=(k.w-.075)*unit,h=unit*.92
    pen.beginPath();pen.roundRect(p.x-w/2,p.y-h/2,w,h,Math.min(6,unit*.12))
    pen.lineWidth=2;pen.fillStyle=hit?'#00e3ad65':learn?'#1b85ff55':'#ffb20055'
    pen.strokeStyle=hit?'#007d69':learn?'#0062d2':'#dc7900'
    pen.fill();pen.stroke()
  }
  if(frame.contacts){
    padDots(pen,frame,p=>view.image(p.x,p.y),flash,unit)
    return
  }
  for(const tip of frame.markers){
    if(!tip)continue
    const p=view.image(tip.x,tip.y)
    const hit=flash?.index===tip.index,active=frame.focus?.index===tip.index
    const r=Math.max(3,Math.min(8,unit*.15))
    pen.fillStyle=hit?colors.hit:active?colors.candidate:colors.tip
    pen.strokeStyle='#072b49';pen.lineWidth=1.7
    pen.beginPath();pen.arc(p.x,p.y,r,0,2*Math.PI);pen.fill();pen.stroke()
    pen.beginPath();pen.fillStyle='white';pen.arc(p.x,p.y,r*.38,0,2*Math.PI);pen.fill()
  }
}
function restore(video){
  if(!video.classList.contains('front'))return
  video.classList.remove('front');video.style.removeProperty('--warp');video.style.clipPath=''
}
export function draw(canvas,video,output,opt,flash,training,hidden){
  if(hidden)return
  const width=canvas.clientWidth,height=canvas.clientHeight
  if(!width||!height)return
  const dpr=Math.min(2,window.devicePixelRatio||1)
  if(canvas.width!==Math.round(width*dpr)||canvas.height!==Math.round(height*dpr)){
    canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr)
  }
  const pen=canvas.getContext('2d')
  pen.setTransform(dpr,0,0,dpr,0,0);pen.clearRect(0,0,width,height)
  if(!output||!(video.videoWidth||video.width>1)){restore(video);video.style.removeProperty('--frame-fit');return}
  const aspect=video.videoWidth?video.videoWidth/video.videoHeight:video.width/video.height
  if(opt.paper&&opt.mode===3&&output.board?.paper){
    const view=frontView(window.DeskPaper,output.board,width,height,aspect)
    if(view){
      if(video.style.getPropertyValue('--warp')!==view.transform){
        video.style.setProperty('--warp',view.transform);video.style.clipPath=view.clip
        video.classList.add('front')
      }
      frontOverlay(pen,output,view,flash,training)
      return
    }
  }
  restore(video)
  const native=Math.min(width,height*aspect),debug=opt.mode===2,focus=output.focus
  const overlay=output.board&&opt.mode!==0
  let scale=native
  // Fit the full board into the pane, even across the video letterbox.
  // Both video and landmarks use the same viewport. It cannot affect typing.
  if(overlay&&!output.board.paper){
    for(const x of [-.18,15.18])for(const y of [-2.68,2.68]){
      const p=K.toImage(output.board,x,y)
      scale=Math.min(scale,(width-8)/(2*Math.abs(p.x-.5)),(height-8)/(2*Math.abs(p.y-.5/aspect)))
    }
  }
  const size=(scale/native*100).toFixed(3)+'%'
  if(video.style.getPropertyValue('--frame-fit')!==size)video.style.setProperty('--frame-fit',size)
  const h=scale/aspect
  pen.save();pen.translate((width-scale)/2,(height-h)/2)
  if(overlay)glass(pen,output.board,scale,focus,flash,training,debug)
  pen.beginPath();pen.rect(0,0,scale,h);pen.clip()
  if(opt.paper&&(!output.board||debug)){
    for(const tag of (output.tags||[])){
      if(!tag)continue
      const a=output.board,x=(a?.flipX?1-tag.x:tag.x)*scale,y=(a?.flipY?1-tag.y:tag.y)*h
      pen.beginPath();pen.arc(x,y,Math.max(8,scale*.025),0,Math.PI*2)
      pen.lineWidth=2.4;pen.strokeStyle='#1cdbb0';pen.stroke()
    }
  }
  for(const [n,hand] of output.hands.entries()){
    if(!hand)continue
    if(debug){
      pen.beginPath()
      for(const line of chains)for(const [k,j] of line.entries()){
        const p=hand.p[j]
        k?pen.lineTo(p.x*scale,p.y*scale):pen.moveTo(p.x*scale,p.y*scale)
      }
      pen.lineJoin='round';pen.lineWidth=3.8;pen.strokeStyle='#021a3e91';pen.stroke()
      pen.lineWidth=1.55;pen.strokeStyle='#92ecffdc';pen.stroke()
      for(let j=0;j<21;j++)if(!K.tips.includes(j)){
        const q=hand.p[j]
        pen.fillStyle='#d9faff';pen.beginPath();pen.arc(q.x*scale,q.y*scale,1.9,0,Math.PI*2);pen.fill()
      }
    }
    K.tips.forEach((id,i)=>{
      if(!hand.visible[i]||output.contacts)return
      const pos=hand.p[id],j=5*n+i,hit=flash?.index===j,active=focus?.index===j
      const ink=hit?colors.hit:active?colors.candidate:colors.tip
      const x=pos.x*scale,y=pos.y*scale
      if(overlay&&!debug&&!output.board.paper){
        const p=output.markers[j];if(!p)return
        const m=K.toImage(output.board,p.x,p.y+.30)
        pen.fillStyle=ink;pen.strokeStyle='#0b3056';pen.lineWidth=1
        pen.beginPath();pen.arc(m.x*scale,m.y*scale,2.55,0,Math.PI*2);pen.fill();pen.stroke();return
      }
      const r=Math.min(5.8,Math.max(3.3,hand.span*scale*.038))+(hit||active?1.3:0)
      pen.fillStyle=ink;pen.strokeStyle='#032348c9';pen.lineWidth=1.4
      pen.beginPath();pen.arc(x,y,r,0,Math.PI*2);pen.fill();pen.stroke()
      pen.fillStyle='#fff';pen.beginPath();pen.arc(x,y,r*.4,0,Math.PI*2);pen.fill()
      if(debug||(!opt.mode&&(hit||active))){
        const key=hit?flash.id:active?focus.id:output.markers[j]?.id
        const text=debug?String(j+1)+(key?' · '+K.label(key):''):K.label(key)
        pen.font='600 12px Segoe UI, Microsoft JhengHei, sans-serif'
        const tw=pen.measureText(text).width+12,tx=Math.max(tw/2,Math.min(scale-tw/2,x))
        const ty=y<32?y+20:y-19
        pen.fillStyle='#051736e0';pen.beginPath();pen.roundRect(tx-tw/2,ty-10,tw,20,7);pen.fill()
        pen.textAlign='center';pen.textBaseline='middle';pen.fillStyle=ink;pen.fillText(text,tx,ty)
      }
    })
  }
  if(output.contacts){
    padDots(pen,output,p=>{
      const v=output.board.image(p.x,p.y)
      return {x:v.x*scale,y:v.y*scale}
    },flash,scale*output.board.pitch)
  }
  pen.restore()
}

// Update only the ten dots when a frame arrives. Letter keys need no layout
// reads, React renders or per-frame measure calls. A lost tip disappears now.
export function plot(layer,frame,flash,paused){
  if(!layer)return
  for(let i=0;i<10;i++){
    const node=layer.children[i],isHit=!paused&&flash?.index===i
    const p=frame?.contacts&&isHit&&flash.point?{...flash.point,id:flash.id}:frame?.markers[i]
    const visible=!!p
    if(!node)continue
    if(node.hidden===visible)node.hidden=!visible
    if(!p){node.last=null;node.dataset.mapped='';continue}
    const old=node.last,d=old?Math.hypot(p.x-old.x,p.y-old.y):Infinity
    const hit=!paused&&flash?.index===i,active=!paused&&!hit&&frame.focus?.index===i
    const alpha=frame.contacts||d>.28||active||hit?1:d<.045?.36:.68
    const x=old?old.x+(p.x-old.x)*alpha:p.x,y=old?old.y+(p.y-old.y)*alpha:p.y
    node.last={x,y}
    node.dataset.mapped=p.id||''
    node.dataset.state=hit?'hit':frame.contacts?'pad':active?'near':'tip'
    node.style.left=(x/15*100)+'%'
    node.style.top=((y+2.5)/5*100)+'%'
  }
}
