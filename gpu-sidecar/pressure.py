"""Local, per-tap pressure estimates. No socket, file writes, download or key output."""
from pathlib import Path
import os
import time
import hashlib
import cv2
import numpy as np
import onnxruntime as ort

WEIGHT_SHA='fd7232e6aded8e8a1b83a78b07bd17cba5ad671cbeeb0ae98b1b7cddfdc96665'
SIDE=448

def regions(values):
    """Separate confident contact islands. Measurements in unit crop coordinates."""
    if values.shape!=(SIDE,SIDE) or not np.isfinite(values).all():
        return []
    if values.max()<.62 or np.count_nonzero(values>.5)>SIDE*SIDE*.12:
        return []
    labels,names,boxes,_=cv2.connectedComponentsWithStats(np.uint8(values>.5))
    found=[]
    for i in range(1,labels):
        x,y,w,h,n=map(int,boxes[i])
        if n<32 or n>6300 or min(w,h)<5 or max(w,h)>95 or max(w/h,h/w)>3.0 or n<.28*w*h:
            continue
        if min(x,y,SIDE-x-w,SIDE-y-h)<4:
            continue
        mask=names[y:y+h,x:x+w]==i
        region=values[y:y+h,x:x+w]
        peak=float(region[mask].max())
        if peak<.62:
            continue
        weights=np.where(mask,np.maximum(0,region-.45),0)
        moments=cv2.moments(weights)
        if moments['m00']<=2:
            continue
        cx=(x+.5+moments['m10']/moments['m00'])/SIDE
        cy=(y+.5+moments['m01']/moments['m00'])/SIDE
        found.append(dict(x=round(cx,6),y=round(cy,6),confidence=round(peak,4),
                          area=n,rx=round(w/(2*SIDE),5),ry=round(h/(2*SIDE),5)))
    return sorted(found,key=lambda v:v['confidence'],reverse=True)[:8]

def find_model():
    model=Path(__file__).resolve().parent/'models'/'pressurevision-448.onnx'
    specified=os.environ.get('DESKTOUCH_PRESSURE_MODEL','')
    if specified and Path(specified).is_absolute():model=Path(specified)
    if not model.is_file() or model.stat().st_size>180_000_000:
        raise FileNotFoundError('See GPU.md to prepare the local pressure model')
    if hashlib.sha256(model.read_bytes()).hexdigest()!=WEIGHT_SHA:
        raise ValueError('Different pressure graph')
    return model

class PressureEngine:
    mode='pressure'
    depth_provider='disabled'
    def __init__(self):
        self.net=ort.InferenceSession(str(find_model()),providers=['CUDAExecutionProvider'])
        self.hand_provider=self.net.get_providers()[0]
        if self.hand_provider!='CUDAExecutionProvider':raise RuntimeError('CUDA unavailable')
        self.mean=np.array([.485,.456,.406],dtype=np.float32).reshape(1,3,1,1)
        self.std=np.array([.229,.224,.225],dtype=np.float32).reshape(1,3,1,1)
        self.process(np.zeros((SIDE,SIDE,3),np.uint8))
    def reset(self):
        pass
    def close(self):
        self.net=None
    def process(self,image,corners=None,flip_x=False,flip_y=False):
        if image.shape!=(SIDE,SIDE,3) or flip_x or flip_y:
            raise ValueError('Only aligned single hand crops are allowed')
        t=time.perf_counter()
        rgb=cv2.cvtColor(image,cv2.COLOR_BGR2RGB).astype(np.float32)/255.
        x=np.ascontiguousarray((rgb.transpose(2,0,1)[None]-self.mean)/self.std)
        values=self.net.run(['contact'],{'hand_rgb':x})[0][0,0]
        peaks=regions(values)
        return dict(kind='pressure-result',peaks=peaks,ms=round((time.perf_counter()-t)*1000,2))
