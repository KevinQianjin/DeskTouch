'use strict';
// Procedural silhouette checks only. The white sheet, shadows, markers and
// tapered colour strips below are synthetic, not photographs or tap labels.
const assert=require('node:assert/strict'),fs=require('node:fs');
const R=require('../app/outline');
function example(pitch,slope,shift,style=0,width=.76,seed=7,problem=''){
  const w=176,h=168,rgba=new Uint8ClampedArray(w*h*4);
  const nx=Math.cos(slope),ny=Math.sin(slope),X=-ny,Y=nx;
  const mid={x:89.4,y:67.2};
  const at=s=>({x:mid.x+(s*X+shift*nx)*pitch,y:mid.y+(s*Y+shift*ny)*pitch});
  const ink=[[190,115,94],[99,62,48],[235,188,174],[142,86,73]][style];
  const tint=[[0,0,0],[3,0,9],[18,6,0],[-15,-8,12]][style];
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)-.5;
  for(let i=0;i<h;i++)for(let j=0;j<w;j++){
    const x=j-mid.x,y=i-mid.y,u=(x*nx+y*ny)/pitch,v=(x*X+y*Y)/pitch;
    const edge=Math.hypot(u,Math.min(0,v-.09))-width*.5;
    let finger=edge<0;
    if(problem==='touching'&&u>0&&u<1&&v>-.25)finger=true;
    if(problem==='blank')finger=false;
    const k=4*(i*w+j);
    const dark=Math.abs(x/pitch-Math.round(x/pitch))<.022||Math.abs(y/pitch-Math.round(y/pitch))<.024;
    const shade=edge<.18&&u<0?.59:1;
    const exposure=[.98,.86,1,.74][style],light=(dark?66:216)*shade;
    for(let c=0;c<3;c++){
      rgba[k+c]=((finger?ink[c]+20*(.55+u):light)+tint[c])*exposure+random()*5;
    }
    rgba[k+3]=255;
  }
  const bg=R.paper(rgba,w,h),z=R.measure(rgba,w,h,pitch,at(0),at(.8),at(1.5),bg);
  return z&&z.confidence>=.68?{...z,error:Math.abs(shift+(z.dx*nx+z.dy*ny)/pitch)}:null;
}
function trial(){
  const rows=[],errors=[],before=[];
  const q=(a,v)=>Math.round(10000*a.slice().sort((l,r)=>l-r)[Math.floor((a.length-1)*v)])/10000;
  let abstain=0,unsafe=0,controls=0,broad=0;
  for(const pitch of [15,23,34,47])for(const angle of [-.71,-.31,.11,.56])for(let style=0;style<4;style++){
    for(const width of [.57,.83,.94])for(const delta of [-.205,-.115,.0,.095,.185]){
      const z=example(pitch,angle,delta,style,width,1201+rows.length);
      const original=Math.abs(delta);
      before.push(original);errors.push(z?.error??original);
      if(!z)abstain++;
      if(z&&z.error>original+.08)unsafe++;
      rows.push({pitch,angle,style,width,delta,measured:!!z});
    }
    for(const kind of ['touching','blank']){
      controls++;if(example(pitch,angle,0,style,.8,6607,kind))broad++;
    }
  }
  return {synthetic:true,unit:'key pitch',cases:rows.length,accepted:rows.length-abstain,abstain,
    before:{median:q(before,.5),p95:q(before,.95)},afterOrOriginal:{median:q(errors,.5),p95:q(errors,.95)},
    increasedByOverPoint08:unsafe,controls,controlAcceptances:broad};
}
if(require.main===module){
 const r=trial(); console.log(JSON.stringify(r));
 const argv=process.argv.slice(2);
 if(argv.includes('--report'))fs.writeFileSync(argv[argv.indexOf('--report')+1],JSON.stringify(r,null,2),{flag:'wx'});
 if(argv.includes('--verify'))assert.deepEqual(JSON.parse(fs.readFileSync(require.resolve('../validation/outline.json'),'utf8')),r);
}
module.exports={example,trial};
