// The video texture stays in sensor coordinates. Clip it to a paper strip
// around all five rows and let the compositor undo the planar perspective.
// This is a view transform only. Landmarks still come from the original frame.
export function frontView(P,board,width,height,aspect){
  if(!board?.paper||!(width>0&&height>0&&aspect>0))return null
  const {page,pitch,axis}=P.sheet
  const x0=(page[0]-15*pitch)/2
  const mmH=Math.min(160,Math.max(132,height*page[0]/width))
  const zoom=Math.min(width/page[0],height/mmH)
  const scale=Math.min(width,height*aspect)
  const image=(x,y)=>({x:width/2+(x-7.5)*pitch*zoom,y:height/2+y*pitch*zoom})
  const sensor=(x,y)=>{
    const p=board.image(x,y)
    return {x:width/2+scale*(board.flipX?.5-p.x:p.x-.5),y:height/2+scale*(board.flipY?.5/aspect-p.y:p.y-.5/aspect)}
  }
  const bounds=[[0,axis-mmH/2],[page[0],axis-mmH/2],[page[0],axis+mmH/2],[0,axis+mmH/2]]
  const grid=bounds.map(([x,y])=>[(x-x0)/pitch,(y-axis)/pitch])
  const src=grid.map(p=>sensor(...p)),dst=grid.map(p=>image(...p))
  const m=P.map(src,dst)
  if(!m?.every(Number.isFinite))return null
  const d=src.map(p=>m[6]*p.x+m[7]*p.y+1)
  const sign=Math.sign(d[0])
  if(!sign||d.some(q=>q*sign<.001))return null
  const matrix=[m[0],m[3],0,m[6],m[1],m[4],0,m[7],0,0,1,0,m[2],m[5],0,1].map(n=>n*sign)
  return {matrix,image,src,dst,sensor,unit:zoom*pitch,transform:'matrix3d('+matrix.join(',')+')',
    clip:'polygon('+src.map(p=>p.x+'px '+p.y+'px').join(',')+')'}
}
