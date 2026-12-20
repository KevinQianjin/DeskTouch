'use strict';
// Use the same measurements for before/after tests. The printed sheet is
// centred over a 16:9 image and one key measures 19.05 mm.
const {input,aspect}=require('./fixture.cjs');
const S=require('../app/paper.js');
const pitch=19.05*3/1280;
function sheet(){
  const tags=S.sheet.centres.map(([x,y])=>({x:(194.5+x*3)/1280,y:(45+y*3)/720}));
  return S.fit(tags,aspect);
}
class SheetRig{
  constructor(K,audio=true,rate=30,options={},offsets={}){
    this.engine=new K.Engine(options,offsets);this.board=sheet();this.K=K;
    this.audio=audio;this.t=0;this.dt=1000/rate;this.events=[];this.rejected=[];this.sounds=[];this.frames=[];
    this.rest(12);
  }
  step(m={},knock=false,aux={}){
    const hands=input(m,{scale:pitch/.045});
    for(const [n,h] of hands.entries()){
      const center=this.board.image(this.K.byId[n?'j':'f'].x,0);
      for(const p of h.points){
        p.x+=center.x-(n?.605:.395);
        p.y+=center.y*aspect-.485;
      }
    }
    this.t+=this.dt;if(knock)this.sounds.push(this.t+(typeof knock==='number'?knock:0));
    const frame=this.engine.update(hands,this.t,aspect,{paper:this.board,audio:this.audio,knocks:this.sounds.slice(-4),...aux});
    this.events.push(...frame.events);this.rejected.push(...frame.rejected);this.frames.push(frame);
    return frame;
  }
  rest(count=3,m={},aux={}){let f;while(count--)f=this.step(m,false,aux);return f;}
  stroke(before,at,after=at,aux={}){
    this.rest(4,before,aux);this.step(at,true,aux);this.rest(5,after,aux);return this.output();
  }
  output(){return this.events.map(e=>e.id).join(' ');}
}
function cases(K){
  const tap=(x=0,y=0,energy=.66)=>({1:{x,y,z:.03,energy}});
  const approach=(x=0,y=-.16)=>({1:{x,y,z:-.21}});
  const scenarios={
    'F single frame moves past G edge':s=>s.stroke(approach(.10),tap(.56),{1:{x:.09}}),
    'G single frame moves past F edge':s=>s.stroke(approach(.94),tap(.46),{1:{x:.92}}),
    'G moving left to right, sound leads':s=>s.stroke(approach(.08),tap(.45,0,.12),tap(.98,0,.12)),
    'F exact border with G':s=>s.stroke(approach(.5),tap(.50),{1:{x:.5}}),
    'F near G, no reliable winner':s=>s.stroke(approach(.50),tap(.52),{1:{x:.51}}),
    'F tap, D finger slides sideways':s=>s.stroke(approach(),{...tap(),2:{x:-.6}},{2:{x:-.6}}),
    'G lateral motion without a strike':s=>s.stroke({}, {1:{x:1}}, {1:{x:1}}),
    'F near centre':s=>s.stroke(approach(),tap(),{}),
    'G near centre':s=>s.stroke(approach(1),tap(1),{1:{x:1}})
  };
  const res={};
  for(const [name,go] of Object.entries(scenarios)){
    const s=new SheetRig(K);go(s);res[name]=s.output()||'['+(s.rejected.join(',')||'none')+']';
  }
  return res;
}
module.exports={SheetRig,cases};
if(require.main===module)console.table(cases(require('../app/key-engine.js')));
