/* Input is a transferable clone of the SAME sensor frame sent to the
   landmark lane. No device, file, fetch or persistent storage access. */
'use strict';
let canvas,ctx;
self.onmessage=({data:{frame,token,seq,t,w,h,flipX,flipY,shutdown}})=>{
  if(shutdown){self.close();return;}
  const start=performance.now();
  try{
    if(!canvas||canvas.width!==w||canvas.height!==h){
      canvas=new OffscreenCanvas(w,h);
      ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
    }
    ctx.setTransform(flipX?-1:1,0,0,flipY?-1:1,flipX?w:0,flipY?h:0);
    ctx.drawImage(frame,0,0,w,h);
    const rgba=ctx.getImageData(0,0,w,h).data,pix=new Uint8Array(w*h);
    for(let i=0,j=0;i<pix.length;i++,j+=4)pix[i]=(rgba[j]+2*rgba[j+1]+rgba[j+2])>>2;
    self.postMessage({token,seq,t,w,h,pix,work:performance.now()-start},[pix.buffer]);
  }catch{self.postMessage({token,seq,error:true})}
  finally{frame.close();}
};
