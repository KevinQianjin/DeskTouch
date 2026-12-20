'use strict';
// Controlled geometric probes. The same landmarks and timing are supplied to both engines.
const K=require('../app/key-engine.js'),Old=require('../app/key-engine-v100.js');
const {SheetRig}=require('./adjacent-fixture.cjs');
function replay({j=1,x=5.87,y=-.22,dx=-.72,dy=.52,fps=30,audio=false,model=null,strength=100}={}){
  const sim=new SheetRig(K,audio,fps),ref=new SheetRig(Old,audio,fps);
  const update=sim.engine.update.bind(sim.engine),old=[];
  let move=0;const i=j%5;
  sim.engine.update=(raw,t,aspect,aux)=>{
    const h=raw[j<5?0:1],tip=K.tips[i];
    for(let k=0;k<3;k++){
      const q=sim.board.image(x+k*dx,y+k*dy-move*(1-k*.45));
      Object.assign(h.points[tip-k],{x:q.x,y:q.y*aspect,z:move*(k*.5-1)*sim.board.pitch});
    }
    const before=ref.engine.update(raw,t,aspect,aux);
    old.push(...before.events);
    return update(raw,t,aspect,{...aux,pad:{strength,model}});
  };
  move=.21;
  sim.rest(14);
  move=0;
  sim.step({[j]:{energy:.64}},audio);
  const last=sim.rest(9);
  const text=ev=>ev.map(e=>e.id).join(',')||'MISS';
  return {before:text(old),after:text(sim.events),mark:last.markers[j],event:sim.events[0],last,sim};
}
const cases=[
  {name:'right diagonal',expected:'f'},
  {name:'same tip straight',expected:'g',dx:0,dy:.84},
  {name:'left diagonal',expected:'g',x:5.63,dx:.72},
  {name:'from row above',expected:'f',x:5.25,y:-.60,dx:0,dy:.8},
  {name:'other hand',expected:'j',j:6,x:7.61,dx:.72},
  {name:'left thumb',expected:'Space',j:0,x:6.2,y:1.44,dx:-.4,dy:.64},
  {name:'right thumb',expected:'Space',j:5,x:7.5,y:1.44,dx:.4,dy:.64},
  {name:'near F centre',expected:'f',x:5.25,y:-.15,dx:0,dy:.62},
  {name:'near G centre',expected:'g',x:6.25,y:-.15,dx:0,dy:.62},
  {name:'shared edge',expected:'MISS',x:5.75,y:-.18,dx:0,dy:.55}
];
if(require.main===module){
 console.log('case,fps,simulated_knock,expected,v100,v110,contact_x,contact_y');
 for(const fps of [18,30,60])for(const audio of [false,true])for(const c of cases){
   const {before,after,mark}=replay({...c,audio,fps});
   console.log([c.name,fps,+audio,c.expected,before,after,mark?.x.toFixed(3),mark?.y.toFixed(3)].join(','));
 }
}
module.exports={replay,cases};
