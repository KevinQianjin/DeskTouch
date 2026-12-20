// The default input is requested only by a click while video is running.
export function microphone(change){
  let current=null,hits=[],last=-Infinity,level=0
  function stop(message=''){
    const a=current
    current=null;hits=[];level=0;last=-Infinity
    if(a){
      clearTimeout(a.wait)
      if(a.meter){a.meter.port.onmessage=null;a.meter.port.close();a.meter.disconnect()}
      a.source?.disconnect()
      a.stream?.getTracks().forEach(track=>{track.onended=null;track.stop()})
      a.ctx?.close().catch(()=>{})
    }
    change('off',message)
  }
  async function toggle(){
    if(current){stop();return}
    const a=current={}
    change('starting','')
    try{
      // Request from the same click that starts the audio graph.
      a.ctx=new AudioContext({latencyHint:'interactive'})
      const connect=navigator.mediaDevices.getUserMedia({video:false,
        audio:{channelCount:{ideal:1},echoCancellation:false,noiseSuppression:false,autoGainControl:false}})
      const stream=await connect
      if(a!==current){stream.getTracks().forEach(track=>track.stop());return}
      a.stream=stream
      const track=stream.getAudioTracks()[0]
      if(!track||track.readyState!=='live')throw Error('No audio track')
      track.onended=()=>{if(a===current)stop('麦克风已断开，继续使用视觉识别')}
      a.wait=setTimeout(()=>{if(current===a)stop('麦克风没有信号，请检查默认输入设备')},4500)
      await a.ctx.resume()
      if(current!==a)return
      await a.ctx.audioWorklet.addModule('knock-worklet.js')
      if(current!==a)return
      a.source=a.ctx.createMediaStreamSource(stream)
      a.meter=new AudioWorkletNode(a.ctx,'desk-meter',{channelCount:1,channelCountMode:'explicit',outputChannelCount:[1]})
      a.meter.port.onmessage=({data})=>{
        if(current!==a)return
        const now=performance.now()
        if(data.ready&&!a.ready){
          clearTimeout(a.wait);a.ready=true;change('on','')
        }
        level=data.level
        if(data.hit){
          last=now-Math.max(0,(a.ctx.currentTime-data.time)*1000)
          hits=[...hits.filter(t=>now-t<600),last].slice(-7)
        }
      }
      a.source.connect(a.meter).connect(a.ctx.destination)
    }catch(error){
      if(a===current)stop(error.name==='NotAllowedError'?'未获得麦克风权限，继续使用视觉识别':
        error.name==='NotFoundError'?'没有默认麦克风，继续使用视觉识别':'麦克风启动失败，继续使用视觉识别')
    }
  }
  return {toggle,stop,clear:()=>{hits=[];last=-Infinity},read:()=>({
    knocks:hits,level:Math.round(level*15),hit:performance.now()-last<220
  })}
}
