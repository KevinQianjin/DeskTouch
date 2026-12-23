/* One frame in flight. The UI never queues recordings or transfers frames off-device. */
'use strict';
importScripts('vendor/vision_bundle.js','paper.js','pressure.js','outline.js','surface.js','ink.js');
const inkReference=new DeskInk.Reference();
const pressureCrops=new DeskPressure.Crops();
let paperImage=null,paperCtx=null,lastScan=-Infinity;
function scanSheet(bitmap,t,surface){
  if(t-lastScan<130)return null;
  lastScan=t;
  if(surface)return surface.tags(DeskPaper.detect);
  const w=Math.min(960,bitmap.width),h=Math.round(w*bitmap.height/bitmap.width);
  if(!paperImage||paperImage.width!==w||paperImage.height!==h){
    paperImage=new OffscreenCanvas(w,h);
    paperCtx=paperImage.getContext('2d',{willReadFrequently:true,alpha:false});
  }
  paperCtx.drawImage(bitmap,0,0,w,h);
  return DeskPaper.detect(paperCtx.getImageData(0,0,w,h).data,w,h);
}
let model,local,files,path,cpuModel,graphicsModel,glBlocked=false;
const buffers=new WeakMap();
let assisted=null,assistTick=0;
let previous=[null,null],rev=-1,seq=0,front=false;
const clamp=(v,l,h)=>Math.min(h,Math.max(l,v));
const full={x:0,y:0,w:1,h:1};
async function make(numHands,mode,secondary=false,delegate='CPU'){
    return Vision.HandLandmarker.createFromOptions(files, {
        baseOptions:{modelAssetPath:path+'/hand_landmarker.task',delegate},
        numHands,runningMode:mode,
        minHandDetectionConfidence:secondary?.45:numHands===1?.48:.52,minHandPresenceConfidence:secondary?.45:numHands===1?.48:.50,minTrackingConfidence:secondary?.45:numHands===1?.45:.52
    });
}
function plausibleHand(hand,ratio){
    if(!hand||!(hand.score>=.55)||hand.points?.length!==21)return false;
    const p=hand.points;
    const width=Math.hypot(p[5].x-p[17].x,(p[5].y-p[17].y)*ratio);
    if(!(width>=.04&&width<=.48))return false;
    const midLen=Math.hypot(p[12].x-p[9].x,(p[12].y-p[9].y)*ratio);
    const palmLen=Math.hypot(p[9].x-p[0].x,(p[9].y-p[0].y)*ratio);
    return midLen>=width*.22&&midLen<=width*3.6&&palmLen>=width*.30&&palmLen<=width*3.6;
}
async function prepare(){
    path=new URL('./vendor',self.location.href).href;
    files=await Vision.FilesetResolver.forVisionTasks(path);
    model=cpuModel=await make(2,'VIDEO');
    postMessage({type:'ready'});
}
async function useGraphics(requested){
    if(!requested)glBlocked=false;
    if(requested&&!glBlocked&&!graphicsModel){
      try{
        const probe=new OffscreenCanvas(8,8);
        const gl=probe.getContext('webgl2',{failIfMajorPerformanceCaveat:true});
        if(!gl)throw Error('WebGL2 unavailable');
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        graphicsModel=await make(2,'VIDEO',false,'GPU');
      }catch{glBlocked=true;}
    }
    const next=requested&&!glBlocked&&graphicsModel?graphicsModel:cpuModel;
    if(model!==next){model=next;rev=-1;}
}
// Only the optional reacquisition pass expands the compressed vertical axis.
 // Map measured x / y back to the exact unwarped frame for contour extraction.
function read(bitmap,area,t,flip=false,which=model,stretch=1,orientation=null){
    const fx=orientation?!!orientation.flipX:!!flip,fy=orientation?!!orientation.flipY:!!flip;
    const W=bitmap.width,H=bitmap.height;
    const w=Math.min(which===model?(area===full?1088:768):which===search?640:720,Math.round(area.w*W));
    const h=Math.max(2,Math.round(w*area.h*H*stretch/(area.w*W)));
    const direct=which===model&&area===full&&!fx&&!fy&&W<=1280;
    let {workspace,ctx}=buffers.get(which)||{};
    if(!direct&&(!workspace||workspace.width!==w||workspace.height!==h)){
      workspace=new OffscreenCanvas(w,h);ctx=workspace.getContext('2d',{alpha:false,willReadFrequently:true});
      buffers.set(which,{workspace,ctx});
    }
    if(!direct)ctx.setTransform(fx?-1:1,0,0,fy?-1:1,fx?w:0,fy?h:0);
    if(!direct)ctx.drawImage(bitmap,area.x*W,area.y*H,area.w*W,area.h*H,0,0,w,h);
    const result=which===search?which.detect(ctx.getImageData(0,0,w,h)):which===model?which.detectForVideo(direct?bitmap:workspace,t):which.detectForVideo(workspace,assistTick=Math.max(t,assistTick+1));
    if(!direct&&which===model)buffers.get(which).stamp=t;
    const info=result.handedness||result.handednesses||[];
    const ratio=bitmap.height/bitmap.width;
    return result.landmarks.map((p,i)=>({
        points:p.map(v=>({x:area.x+area.w*(fx?1-v.x:v.x),
          y:area.y+area.h*(fy?1-v.y:v.y),z:v.z*area.w})),
        clipped:[4,8,12,16,20].map(id=>[id,id-1,id-2].some(k=>p[k].x<0||p[k].x>1||p[k].y<0||p[k].y>1)),
        world:fx||fy?result.worldLandmarks[i].map(v=>({x:fx?-v.x:v.x,y:fy?-v.y:v.y,z:v.z})):result.worldLandmarks[i],label:info[i]?.[0]?.categoryName,score:info[i]?.[0]?.score||0
    })).filter(h=>plausibleHand(h,ratio));
}
function areaFor(hands,limit){
    const ps=hands.flatMap(h=>h.points);
    const xs=ps.map(p=>p.x),ys=ps.map(p=>p.y);
    const x=Math.min(...xs),r=Math.max(...xs),y=Math.min(...ys),b=Math.max(...ys);
    const padX=Math.max(.05,(r-x)*(hands.length===1?.62:.24)),padY=Math.max(.09,(b-y)*.58);
    const x0=clamp(x-padX,limit.x,limit.x+limit.w),x1=clamp(r+padX,limit.x,limit.x+limit.w);
    const y0=clamp(y-padY,limit.y,limit.y+limit.h),y1=clamp(b+padY,limit.y,limit.y+limit.h);
    return x1-x0>.12&&y1-y0>.14?{x:x0,y:y0,w:x1-x0,h:y1-y0}:limit;
}
const wristDistance=(a,b)=>Math.hypot(a.points[0].x-b.points[0].x,a.points[0].y-b.points[0].y);
// Each side has an independent VIDEO track as an additional fallback.
// Preserve the established wide and first-recovery passes verbatim.
// A low view can shift the estimated wrist while leaving the same knuckles
// in place. Check the palm and the fingertips, not the wrist alone.
function sameHand(a,b){
  const p=a.points,q=b.points;
  const dist=(i,j)=>Math.hypot(p[i].x-q[j].x,(p[i].y-q[j].y)*.6);
  const width=x=>Math.hypot(x[5].x-x[17].x,(x[5].y-x[17].y)*.6);
  const size=Math.max(width(p),width(q),.05);
  const palm=[0,5,9,13,17].map(i=>dist(i,i)).sort((a,b)=>a-b)[2];
  const ends=[4,8,12,16,20].map(i=>dist(i,i)).sort((a,b)=>a-b)[2];
  return wristDistance(a,b)<.075||palm<.70*size||ends<.68*size;
}
function sameSide(a,b){
  const shape=h=>{
    const p=h.points,dx=p[5].x-p[17].x,dy=p[5].y-p[17].y;
    if(Math.abs(dx)<Math.max(.028,.57*Math.abs(dy)))return 0;
    return Math.sign(dx);
  };
  return shape(a)!==0&&shape(a)===shape(b);
}
// Low viewing angles can confuse the VIDEO tracker after just one miss.
// A separate IMAGE pass never depends on that track. Search the full width,
// retaining only the successful view transform for the next attempt.
let search=null,view=0,probe=0,disabled=false,lockedUntil=-Infinity;
async function lowSearch(bitmap,found,limit,t,rotate){
  if(disabled||found.length>=2&&t>lockedUntil)return;
  if(found.length===1&&t>lockedUntil&&++probe%4!==1&&!previous.every(h=>h&&t-h.t<280))return;
  try{
    search??=await make(2,'IMAGE',true);
    const variants=[[0,1,1.8],[0,0,1.52],[0,0,1],[.20,1,1]];
    const [crop,flip,stretch]=variants[view];
    const area=crop?{...limit,y:limit.y+(rotate?0:crop*limit.h),h:(1-crop)*limit.h}:limit;
    const measured=read(bitmap,area,t,!!flip!==!!rotate,search,stretch);
    let added=false,confirmed=false;
    for(const hand of measured){
      const p=hand.points;
      // An upright hand already has a long projected palm. Stretching it
      // further can place the little fingertip on the neighbouring finger.
      const ratio=bitmap.height/bitmap.width;
      const width=Math.hypot(p[5].x-p[17].x,(p[5].y-p[17].y)*ratio);
      const height=Math.abs(p[9].y-p[0].y)*ratio;
      if(stretch>1&&height>width*.82)continue;
      if(hand.clipped.filter(Boolean).length>1||hand.score<.52||
         width<.04)continue;
      const duplicate=found.findIndex(h=>sameHand(h,hand)||sameSide(h,hand));
      if(duplicate>=0){
        if(t<lockedUntil||hand.score>found[duplicate].score){found[duplicate]=hand;confirmed=true;}
      }else if(found.length<2){found.push(hand);added=true;}
    }
    if(added||confirmed)lockedUntil=stretch>1?t+480:-Infinity;
    else{view=(view+1)%variants.length;lockedUntil=-Infinity;}
  }catch{disabled=true;}
}
const sides=[{},{}];
async function recover(bitmap,found,limit,t){
  let tried=false;
  for(const h of found){
    const k=found.length===2?Number(h.points[0].x>found[1-found.indexOf(h)].points[0].x):Number(h.points[0].x>=limit.x+limit.w/2);
    const s=sides[k];
    s.last=h;s.ts=t;s.extra=false;s.failure=0;
    s.flip=h.points[9].y>h.points[0].y;
  }
  if(found.length===2)return;
  for(let k=0;k<2;k++){
    const s=sides[k];
    if(s.ts===t||s.failure>4&&!s.extra&&t-(s.checked||0)<100)continue;
    const near=s.last&&t-s.ts<700&&s.failure<3;
    let roi;
    if(near){
      const xs=s.last.points.map(v=>v.x),ys=s.last.points.map(v=>v.y);
      const cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2;
      const aspect=bitmap.width/bitmap.height;
      const width=clamp(Math.max((Math.max(...xs)-Math.min(...xs))*2.05,(Math.max(...ys)-Math.min(...ys))*2/aspect),.18,.62);
      const w=Math.min(limit.w,width),h=Math.min(limit.h,width*aspect);
      roi={x:clamp(cx-w/2,limit.x,limit.x+limit.w-w),y:clamp(cy-h/2,limit.y,limit.y+limit.h-h),w,h};
      if(s.roi&&t-s.ts<420&&s.extra&&s.last.points.every(p=>
        p.x>s.roi.x+.04*s.roi.w&&p.x<s.roi.x+.96*s.roi.w&&
        p.y>s.roi.y+.04*s.roi.h&&p.y<s.roi.y+.96*s.roi.h))roi=s.roi;
    }else if(found[0]){
      const hand=found[0],p=hand.points[0],xs=hand.points.map(q=>q.x),ys=hand.points.map(q=>q.y);
      const width=Math.max(...xs)-Math.min(...xs);
      const w=Math.min(limit.w,clamp(width*2.4,.28,.55));
      const h=Math.min(limit.h,w*bitmap.width/bitmap.height);
      // The second hand can be beside the first on either side of the
      // frame. Search both directions even if both wrists share one half.
      const towardsRight=(k===1)!==(Math.floor((s.failure||0)/2)%2===1);
      const cx=p.x+(towardsRight?1:-1)*clamp(width*1.28,.105,.43);
      const cy=(Math.min(...ys)+Math.max(...ys))/2;
      roi={w,h,x:clamp(cx-w/2,limit.x,limit.x+limit.w-w),y:clamp(cy-h/2,limit.y,limit.y+limit.h-h)};
    }else{
      if(tried||!near&&missing%2!==k)continue;
      const w=limit.w*.59;
      roi={x:k?limit.x+limit.w-w:limit.x,y:limit.y,w,h:limit.h};
    }
    if(s.disabled)continue;
    try{
      if(!s.model)s.model=await make(1,'VIDEO',true);
      s.checked=t;
      tried=true;
      const flip=s.failure%4>=2?!s.flip:!!s.flip;
      const one=read(bitmap,roi,t,flip,s.model)[0];
      if(!one||one.score<.58||one.clipped.filter(Boolean).length>1||
         Math.hypot(one.points[5].x-one.points[17].x,one.points[5].y-one.points[17].y)<.04||
         found.some(v=>sameHand(v,one))||
         (near&&wristDistance(s.last,one)>.21)){
        s.failure=(s.failure||0)+1;s.extra=false;continue;
      }
      s.extra=true;s.roi=roi;s.flip=flip;s.failure=0;s.last=one;s.ts=t;
      found.push(one);
      if(found.length===2)return;
    }catch{s.disabled=true;}
  }
}
// Two consecutive in-memory frames only. Measure local changes around each
// tip relative to the palm and the other fingers to discount lighting jumps.
let lastPixels=null,thumbCanvas,thumbCtx;
function sharedSurface(data){
  if(!data.box||!data.paper||!data.desk)return null;
  const buffer=buffers.get(model);
  if(buffer?.stamp!==data.t)return null;
  const {width:w,height:h}=buffer.workspace;
  if(w<300||h<140||w*h>1200000)return null;
  try{return DeskSurface.create(buffer.ctx.getImageData(0,0,w,h).data,w,h,data.box,data.orientation||{});}
  catch{return null;}
}
function patchChange(bitmap,hands,t,surface){
  const w=surface?.w||480,h=surface?.h||Math.round(w*bitmap.height/bitmap.width);
  const key=surface?.signature||('sensor/'+h);
  let pix=surface?.data;
  if(!surface){
    if(!thumbCanvas||thumbCanvas.height!==h){
      thumbCanvas=new OffscreenCanvas(w,h);
      thumbCtx=thumbCanvas.getContext('2d',{willReadFrequently:true,alpha:false});lastPixels=null;
    }
    thumbCtx.drawImage(bitmap,0,0,w,h);
    pix=thumbCtx.getImageData(0,0,w,h).data;
  }
  const old=lastPixels;lastPixels={pix,t,key};
  if(!old||old.key!==key||t-old.t>165||t<=old.t)return;
  const ratio=surface?w/(surface.area.w*480):1;
  const step=Math.max(2,Math.round(2*ratio));
  for(const hand of hands){
    const p=surface?hand.points.map(surface.local):hand.points;
    const radius=Math.round(clamp(.11*Math.hypot(w*(p[5].x-p[17].x),h*(p[5].y-p[17].y)),3*ratio,17*ratio));
    const changes=[4,8,12,16,20,5,9,13,17].map(k=>{
      const cx=Math.round(w*p[k].x),cy=Math.round(h*p[k].y);
      let total=0,count=0;
      for(let y=Math.max(0,cy-radius);y<=Math.min(h-1,cy+radius);y+=step){
        for(let x=Math.max(0,cx-radius);x<=Math.min(w-1,cx+radius);x+=step){
          const q=4*(y*w+x);
          total+=Math.abs((pix[q]+2*pix[q+1]+pix[q+2])-(old.pix[q]+2*old.pix[q+1]+old.pix[q+2]))*.25;
          count++;
        }
      }
      return total/Math.max(1,count);
    });
    const floor=changes.slice().sort((a,b)=>a-b)[4];
    hand.energy=changes.slice(0,5).map(v=>clamp((v-1.4*floor-3)/34,0,1));
    // Shadow-contact cue (ShadowTouch / virtual-touch): compare brightness right around
    // the fingertip edge (1..3 px) vs outer paper ring (radius..1.7*radius). As the finger
    // touches the white A4 sheet, the shadow collapses directly against the fingertip edge.
    const lumaAt=(x,y)=>{
      const q=4*(clamp(y,0,h-1)*w+clamp(x,0,w-1));
      return (pix[q]+2*pix[q+1]+pix[q+2])*.25;
    };
    hand.shadow=[4,8,12,16,20].map(k=>{
      const cx=Math.round(w*p[k].x),cy=Math.round(h*p[k].y);
      const rIn=Math.max(2,Math.round(radius*.45)),rOut=Math.max(rIn+2,Math.round(radius*1.45));
      let nearSum=0,nearN=0,farSum=0,farN=0;
      for(let dy=-rOut;dy<=rOut;dy+=step)for(let dx=-rOut;dx<=rOut;dx+=step){
        const d=Math.hypot(dx,dy);
        if(d>=rIn&&d<=rIn+2.5*ratio){nearSum+=lumaAt(cx+dx,cy+dy);nearN++;}
        else if(d>=radius&&d<=rOut){farSum+=lumaAt(cx+dx,cy+dy);farN++;}
      }
      if(!nearN||!farN)return 0;
      const contrast=(farSum/farN)-(nearSum/nearN);
      return clamp((contrast-8)/58,0,1);
    });
  }
}
let edgeCanvas,edgeCtx;
function fingerEdges(data,found,surface){
  if(!data.paper||!found.length||!(data.keyPitch>0))return;
  if(surface){surface.edges(DeskOutline.analyse,found,data.keyPitch);return;}
  const {bitmap}=data,area=data.box||full;
  const width=area.w*bitmap.width,height=area.h*bitmap.height;
  const w=Math.min(768,Math.round(width)),h=Math.round(w*height/width);
  if(w*data.keyPitch/area.w<13||h<36||h>960)return;
  if(!edgeCanvas||edgeCanvas.width!==w||edgeCanvas.height!==h){
    edgeCanvas=new OffscreenCanvas(w,h);
    edgeCtx=edgeCanvas.getContext('2d',{willReadFrequently:true,alpha:false});
  }
  edgeCtx.drawImage(bitmap,area.x*bitmap.width,area.y*bitmap.height,width,height,0,0,w,h);
  DeskOutline.analyse(edgeCtx.getImageData(0,0,w,h).data,w,h,area,found,data.keyPitch);
  edgeCtx.clearRect(0,0,w,h);
}
let missing=0,packetCanvas,packetCtx,lastRecovery=-Infinity;
async function encode(bitmap,region){
  const area=region||full,W=area.w*bitmap.width,H=area.h*bitmap.height;
  const w=Math.min(768,Math.round(W)),h=Math.round(w*H/W);
  if(!packetCanvas||packetCanvas.width!==w||packetCanvas.height!==h){
    packetCanvas=new OffscreenCanvas(w,h);
    packetCtx=packetCanvas.getContext('2d',{alpha:false});
  }
  packetCtx.drawImage(bitmap,area.x*bitmap.width,area.y*bitmap.height,W,H,0,0,w,h);
  const blob=await packetCanvas.convertToBlob({type:'image/jpeg',quality:.85});
  const bytes=new Uint8Array(await blob.arrayBuffer());
  let text='';
  for(let i=0;i<bytes.length;i+=16384)text+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(text);
}
self.onmessage=async function(e){
    if(e.data.type==='pressure-request'){postMessage(await pressureCrops.request(e.data));return;}
    const {bitmap,t,box,revision=0}=e.data;
    if(!e.data.pressure)pressureCrops.reset();
    const timer=(globalThis.performance?.now()??Date.now()),timings={};let last=timer;
    const stage=name=>{const end=(globalThis.performance?.now()??Date.now());timings[name]=+(end-last).toFixed(2);last=end;};
    const deliver=data=>{
      timings.worker=+((globalThis.performance?.now()??Date.now())-timer).toFixed(2);
      data.timings={...timings,...e.data.timings};
      if(e.data.matchPreview)postMessage({...data,view:bitmap},[bitmap]);else postMessage(data);
    };
    try{
      if(e.data.gpuActive){
        // Encode the same bitmap that supplied the paper markers. Do not
        // take a second snapshot from the advancing <video> element.
        const tags=e.data.paper?scanSheet(bitmap,t):null;
        try{
          const jpeg=await encode(bitmap,box);
          deliver({type:'result',t,seq:e.data.seq,hands:[],tags,epoch:e.data.epoch,box,jpeg});
        }catch{postMessage({type:'gpu-encode-failed',epoch:e.data.epoch});}
        return;
      }
      await useGraphics(!!e.data.webgl);
      if(rev!==revision){lastPixels=null;previous=[null,null];assisted=null;missing=0;view=probe=0;lockedUntil=-Infinity;for(const s of sides)Object.assign(s,{ts:-Infinity,last:null,roi:null,extra:false,failure:0,flip:false,checked:-Infinity});previous=[null,null];assisted=null;front=false;missing=seq=0;rev=revision;}
      const limit=box||full;
      const area=box||full;
      const prefer=e.data.low&&t<lockedUntil&&!e.data.desk;
      const found=[];
      if(prefer)await lowSearch(bitmap,found,limit,t,!!e.data.rotate);
      if(!found.length||found.length===1&&(missing%5===0||previous.every(h=>h&&t-h.t<270))){
        const candidates=read(bitmap,area,t,false,model,1,e.data.orientation);
        for(const h of candidates)if(!found.some(a=>sameHand(a,h)||prefer&&sameSide(a,h))&&found.length<2)found.push(h);
      }
      if(e.data.low&&!prefer&&(!e.data.desk||missing%4===0))await lowSearch(bitmap,found,limit,t,!!e.data.rotate);
      // Search the missing hand's local window independently. Return measured
      // landmarks only. Never fill a gap with prediction or classify stale points.
      stage('landmarks');
      // Never serialize repeated local searches behind the working hand.
      // Reacquisition gets one pass only if there is remaining frame budget.
      const limited=e.data.paper&&e.data.desk;
      const budget=!limited||t-lastRecovery>220&&(globalThis.performance?.now()??Date.now())-timer<19;
      if(budget&&found.length<2 && (missing<5 || ++seq%4===0) && t>=lockedUntil){
        lastRecovery=t;
        if(!local)local=await make(1,'VIDEO').catch(()=>null);
        const recent=previous.filter(h=>h&&t-h.t<460);
        const absent=recent.filter(h=>!found.some(v=>wristDistance(v,h)<.12));
        if(local){
          let roi=absent.length?areaFor(absent,limit):limit;
          if(!absent.length&&found.length===1){
            // If there is no history yet, search beside the hand already seen.
            const wrist=found[0].points[0],right=wrist.x<limit.x+limit.w/2;
            const edge=clamp(wrist.x+(right?.062:-.062),limit.x+.20*limit.w,limit.x+.80*limit.w);
            const x=right?edge:limit.x,w=right?limit.x+limit.w-edge:edge-limit.x;
            const y=Math.max(limit.y,wrist.y-.49*limit.h),end=Math.min(limit.y+limit.h,wrist.y+.49*limit.h);
            if(end-y>.16)roi={x,y,w,h:end-y};
          }
          // Once a hand has been measured, keep that crop and orientation for
          // the local VIDEO tracker. A global rediscovery supersedes it.
          const continuing=assisted&&t-assisted.t<380&&!found.some(v=>wristDistance(v,assisted.hand)<.125);
          if(continuing)roi=assisted.roi;
          let flip=continuing?assisted.flip:missing%2===0;
          let backup=read(bitmap,roi,t,flip,local);
          if(!limited&&!backup.length&&(absent.length||found.length===1)&&missing<2){
            flip=!flip;backup=read(bitmap,roi,t,flip,local);
          }
          for(const one of backup){
            if(found.some(v=>sameHand(v,one)))continue;
            if(absent.length&&!absent.some(h=>wristDistance(h,one)<.19))continue;
            assisted={hand:one,t,roi,flip};found.push(one);if(found.length>=2)break;
          }
        }
      }
      if(found.length===2){
        found.sort((a,b)=>a.points[0].x-b.points[0].x);
        previous=found.map(h=>({...h,t}));missing=0;
        const dy=found.map(h=>h.points[9].y-h.points[0].y);
        if(dy.every(d=>Math.abs(d)>.025&&Math.sign(d)===Math.sign(dy[0])))front=dy[0]>0;
      }else{
        missing++;
        if(missing>=12)front=false;
        if(found.length===1){
          const k=previous.findIndex(h=>h&&wristDistance(h,found[0])<.13);
          if(k>=0)previous[k]={...found[0],t};
        }
      }
      if(!found.length&&missing>=4){
        assisted=null;
        for(const s of sides){s.last=null;s.extra=false;s.roi=null;}
      }
      if(!limited&&t>=lockedUntil&&(found.length>0||missing<4))await recover(bitmap,found,limit,t);
      stage('recovery');
      const surface=found.length||t-lastScan>=130?sharedSurface(e.data):null;
      stage('surface');
      if(found.length){
        try{patchChange(bitmap,found,t,surface);}catch{lastPixels=null;}
      }else lastPixels=null;
      stage('energy');
      const tags=e.data.paper?scanSheet(bitmap,t,surface):null;
      stage('registration');
      if(e.data.keyPitch){try{fingerEdges(e.data,found,surface);}catch{edgeCanvas=null;edgeCtx=null;}}
      if(e.data.pressure){try{pressureCrops.save(e.data,found);}catch{pressureCrops.reset();}}
      if(e.data.ink||inkReference.signature){
        try{inkReference.apply(surface,e.data.ink,found,e.data.epoch+'/'+revision);}catch{inkReference.reset();}
      }
      stage('outline');
      deliver({type:'result',t,seq:e.data.seq,hands:found,revision,front,area,tags,epoch:e.data.epoch,
        shared:!!surface,delegate:model===graphicsModel?'webgl':'cpu',glBlocked});
    }catch(err){
      if(model&&model===graphicsModel){
        try{graphicsModel.close();}catch{}
        graphicsModel=null;glBlocked=true;model=cpuModel;rev=-1;
        postMessage({type:'gl-failed',epoch:e.data.epoch});
      }else postMessage({type:'error',message:String(err)});
    }
    finally{bitmap.close();}
};
prepare().catch(err=>postMessage({type:'error',message:String(err)}));
