"""DeskTouch 3.0 local-only, ordered RTM hand observer with optional shadow models.
No socket listener. A single trusted parent passes one JPEG at a time through
anonymous pipes. Neither frames nor results are logged to disk.
"""
import argparse
import base64
import contextlib
import hashlib
import json
import math
import glob
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor, TimeoutError
from pathlib import Path

ROOT = Path(__file__).resolve().parent
os.environ.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", YOLO_OFFLINE="True")
_DLINK = []
import onnxruntime as ort

# Preload NVIDIA CUDA/cuDNN DLLs from the venv before importing rtmlib/creating sessions
_sp = os.path.dirname(os.path.dirname(ort.__file__))
for _d in glob.glob(os.path.join(_sp, "nvidia", "*", "bin")):
    if os.path.isdir(_d):
        try:
            _DLINK.append(os.add_dll_directory(_d))
        except Exception:
            pass
        os.environ["PATH"] = _d + os.pathsep + os.environ.get("PATH", "")
if hasattr(ort, "preload_dlls"):
    try:
        ort.preload_dlls()
    except Exception:
        pass

import cv2
import numpy as np
from rtmlib import Hand
ort.set_default_logger_severity(3)
cv2.setNumThreads(2)
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32).reshape(1, 3, 1, 1)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32).reshape(1, 3, 1, 1)
TIPS = (4, 8, 12, 16, 20)
DET="rtmdet_nano_8xb32-300e_hand-267f9c8f.onnx"
POSE="rtmpose-m_simcc-hand5_pt-aic-coco_210e-256x256-74fb594_20230320.onnx"
D405_SHA="5d7a73c6027328675a22139936b7daeacf589ac3ca811c7f00008dce1bbfe003"


def verify_model(path,digest):
    path=Path(path)
    if hashlib.sha256(path.read_bytes()).hexdigest()!=digest:
        raise ValueError("Model checksum mismatch: "+path.name)
    return str(path)


def model_file(filename):
    """Only local resources. rtmlib will not receive a remote model URL."""
    for root in (ROOT/"models", Path.home()/".cache"/"rtmlib"/"hub"/"checkpoints"):
        if (root/filename).is_file():
            if filename in (DET,POSE):
                sys.path.insert(0,str(ROOT))
                from fetch_models import RTM
                return verify_model(root/filename,RTM[filename])
            return str(root/filename)
    raise FileNotFoundError(filename)


class DepthAnythingV2:
    def __init__(self, mode):
        self.metric = mode=="d405"
        if self.metric:
            path=verify_model(model_file("d405-vits.onnx"),D405_SHA)
            self.h=self.w=336
        else:
            path=ROOT/"models"/"depth-v2-fp16.onnx"
            if not path.is_file():
                from huggingface_hub import hf_hub_download
                path=hf_hub_download(repo_id="onnx-community/depth-anything-v2-small",
                                     filename="onnx/model_fp16.onnx",local_files_only=True)
            sys.path.insert(0,str(ROOT))
            from fetch_models import D_SHA
            path=verify_model(path,D_SHA)
            self.w,self.h=504,280
        self.sess=ort.InferenceSession(str(path),providers=["CUDAExecutionProvider"])
        self.provider=self.sess.get_providers()[0]
        if self.provider!="CUDAExecutionProvider":
            raise RuntimeError("No GPU depth provider")
        self.input_name=self.sess.get_inputs()[0].name
        self.infer(np.zeros((360,640,3),dtype=np.uint8))

    def infer(self,bgr):
        rgb=cv2.cvtColor(cv2.resize(bgr,(self.w,self.h),interpolation=cv2.INTER_CUBIC), cv2.COLOR_BGR2RGB)
        x=np.ascontiguousarray((rgb.astype(np.float32).transpose(2,0,1)[None]/255.0-MEAN)/STD)
        z=self.sess.run(None,{self.input_name:x})[0][0].astype(np.float32).squeeze()
        # A plane has affine *inverse* depth under perspective projection.
        # Learned monocular predictions are not USB distance measurements.
        if z.ndim!=2 or not np.isfinite(z).all():
            raise ValueError("Non-finite depth")
        return 1/np.maximum(z,.035) if self.metric else z


def fit_paper_plane(depth: np.ndarray, corners, hand_boxes, hands=None):
    """Fit a robust linear plane D(u, v) = a*u + b*v + c on visible A4 paper pixels,
    excluding hand bounding boxes so hands do not bias the paper depth reference."""
    H, W = depth.shape
    mask = np.zeros((H, W), dtype=np.uint8)
    if not np.isfinite(depth).all() or min(H,W)<8:
        return None,1.0
    raw = np.asarray(corners,dtype=np.float64)
    if raw.shape == (4,2) and np.isfinite(raw).all() and np.max(np.abs(raw))<4:
        pts = np.asarray(raw*[W,H],dtype=np.int32)
        if not cv2.isContourConvex(pts) or cv2.contourArea(pts)<W*H*.01:
            return None,1.0
        cv2.fillConvexPoly(mask, pts, 255)
    else:
        return None, 1.0

    # Tight palm/finger silhouettes preserve unoccluded strips between
    # fingers that a pair of bounding rectangles would throw away.
    count_before=int(cv2.countNonZero(mask))
    if hands:
        for xy in hands:
            pts=np.rint(np.asarray(xy)*[W,H]).astype(np.int32)
            radius=max(3,int(np.linalg.norm(pts[5]-pts[17])*.18))
            palm=pts[[0,1,5,9,13,17]]
            cv2.fillConvexPoly(mask,cv2.convexHull(palm),0)
            cv2.polylines(mask,[palm],True,0,2*radius)
            for j in TIPS:
                cv2.polylines(mask,[pts[j-3:j+1]],False,0,2*radius)
                cv2.circle(mask,tuple(pts[j]),radius,0,-1)
    for x0, y0, x1, y1 in ([] if hands else hand_boxes):
        pad = 0.04
        ix0 = max(0, int((x0 - pad) * W))
        iy0 = max(0, int((y0 - pad) * H))
        ix1 = min(W, int((x1 + pad) * W))
        iy1 = min(H, int((y1 + pad) * H))
        mask[iy0:iy1, ix0:ix1] = 0

    ys, xs = np.where(mask > 0)
    if len(xs)<max(60,.09*count_before):
        return None, 1.0

    # Subsample for speed
    step = max(1, len(xs) // 400)
    zs = depth[ys[::step],xs[::step]].astype(np.float32)
    xs = xs[::step].astype(np.float32) / W
    ys = ys[::step].astype(np.float32) / H

    A = np.stack([xs, ys, np.ones_like(xs)], axis=1)
    coef, _, _, _ = np.linalg.lstsq(A, zs, rcond=None)
    # 1 IRLS outlier-rejection pass
    resid = np.abs(zs - A @ coef)
    thr = max(1e-4, float(np.percentile(resid, 75)) * 1.8)
    keep = resid <= thr
    if np.sum(keep) >= 30:
        coef, _, _, _ = np.linalg.lstsq(A[keep], zs[keep], rcond=None)
        resid = np.abs(zs - A @ coef)

    # Relative cue only. Reject planes that do not explain the unoccluded
    # samples, including a constant prediction or almost collinear support.
    span=float(np.percentile(depth[::4,::4],98)-np.percentile(depth[::4,::4],2))
    if span<1e-5 or not np.isfinite(coef).all() or np.linalg.cond(A)>90 or np.median(resid)>.09*span:
        return None,1.0
    return coef, 7.0/span


class GpuEngine:
    def __init__(self,mode="gpu"):
        if mode not in {"gpu","depth","d405","mesh"}:
            raise ValueError("Unknown mode")
        self.mode=mode
        self.hand=Hand(det=model_file(DET),pose=model_file(POSE),backend="onnxruntime",device="cuda")
        self.hand_provider=self.hand.pose_model.session.get_providers()[0]
        if self.hand_provider!="CUDAExecutionProvider" or self.hand.det_model.session.get_providers()[0]!=self.hand_provider:
            raise RuntimeError("RTM needs CUDA")
        self.depth=DepthAnythingV2(mode) if mode in ("depth","d405") else None
        self.depth_provider=self.depth.provider if self.depth else "disabled"
        self.pool=ThreadPoolExecutor(1) if self.depth else None
        self.future=None
        self.mesh=None
        if mode=="mesh":
            # Optional, locally licensed model. Default installations do not
            # touch MANO, instantiate a pipeline or initiate any download.
            sys.path.insert(0,str(ROOT))
            from wilor_server import ManualMesh
            self.mesh=ManualMesh()
        self.reset()

    def reset(self):
        self.prev_gray=None
        self.track={}
        self.size=None
        self.rois=None
        self.tick=0

    def close(self):
        if self.pool:
            self.pool.shutdown(wait=True,cancel_futures=True)

    def landmarks(self,bgr):
        # Re-localise regularly. Never run the pose net on a full image
        # when the detector returns zero boxes.
        if self.rois is None or self.tick%4==0:
            boxes=self.hand.det_model(bgr)
        else:
            boxes=self.rois
        self.tick+=1
        if boxes is None or not len(boxes):
            self.rois=None
            return [],[]
        keypoints,scores=self.hand.pose_model(bgr,bboxes=boxes[:4])
        return keypoints,scores

    def smooth(self,gray,detected,side,span):
        previous=self.track.get(side)
        if previous is None or self.prev_gray is None:
            return detected
        # Track only independently verified features. When they disappear
        # or disagree by more than a small fraction of the hand, keep RTM.
        flow,status,_=cv2.calcOpticalFlowPyrLK(self.prev_gray,gray,previous,None,winSize=(15,15),maxLevel=2)
        if flow is None:
            return detected
        back,valid,_=cv2.calcOpticalFlowPyrLK(gray,self.prev_gray,flow,None,winSize=(15,15),maxLevel=2)
        if back is None:
            return detected
        error=np.linalg.norm(back-previous,axis=1)
        diff=np.linalg.norm(flow-detected,axis=1)/max(span,10)
        weight=np.clip(.48-diff*4,0,.48)*(error<1.35)*status.ravel()*valid.ravel()
        return np.ascontiguousarray(detected+(flow-detected)*weight[:,None],dtype=np.float32)

    def process(self,bgr,corners=None,flip_x=False,flip_y=False):
        start=time.perf_counter()
        if flip_x or flip_y:
            bgr=cv2.flip(bgr,-1 if flip_x and flip_y else 1 if flip_x else 0)
        H,W=bgr.shape[:2]
        size=(H,W,flip_x,flip_y)
        if size!=self.size:
            self.reset()
            self.size=size
        gray=cv2.cvtColor(bgr,cv2.COLOR_BGR2GRAY)
        diff=cv2.absdiff(gray,self.prev_gray) if self.prev_gray is not None else None
        future=None
        if self.depth and corners and self.tick%2==0 and (self.future is None or self.future.done()):
            future=self.future=self.pool.submit(self.depth.infer,bgr)
        joints,scores=self.landmarks(bgr)
        valid={}
        for kp,sc in zip(joints,scores):
            mean=float(np.mean(sc))
            if mean<.205 or not np.isfinite(kp).all() or not math.isfinite(mean):
                continue
            span=float(np.linalg.norm(kp[5]-kp[17]))
            if not .032<span/W<.55:
                continue
            side=int(kp[5,0]<=kp[17,0])
            if side in valid and mean<=valid[side][2]:
                continue
            pts=self.smooth(gray,np.ascontiguousarray(kp,dtype=np.float32),side,span)
            low,high=pts.min(axis=0),pts.max(axis=0)
            # Reject monochrome paper patterns, avoiding a skin-colour threshold.
            patch=bgr[max(0,int(low[1])):min(H,int(high[1])+1):3,max(0,int(low[0])):min(W,int(high[0])+1):3]
            if not patch.size or np.std(patch)<5 or (mean<.43 and np.mean(np.ptp(patch,axis=2))<5):
                continue
            valid[side]=(pts,sc,mean,span)
        self.prev_gray=gray
        self.track={side:v[0] for side,v in valid.items()}
        boxes=[]
        crop=[]
        for pts,sc,mean,span in valid.values():
            lo,hi=pts.min(axis=0),pts.max(axis=0)
            x,y=lo;u,v=hi
            boxes.append((x/W,y/H,u/W,v/H))
            pad=max(span*.2,6)
            crop.append([max(0,x-pad),max(0,y-pad),min(W,u+pad),min(H,v+pad)])
        self.rois=np.asarray(crop,dtype=np.float32) if len(crop)==2 else None
        plane=None
        depth_status='skipped'
        if future is not None and boxes:
            # Deadline, not an unbounded wait. Never reuse stale depth.
            try:
                remaining=min(.024,max(.0001,.048-(time.perf_counter()-start)))
                field=future.result(timeout=remaining)
                plane,scale=fit_paper_plane(field,corners,boxes,[v[0]/[W,H] for v in valid.values()])
                depth_status="matched" if plane is not None else "plane"
            except TimeoutError:
                depth_status="late"
        candidates=[]
        for side,(pts,sc,mean,span) in valid.items():
            xs,ys=pts[:,0]/W,pts[:,1]/H
            clipped=[bool(sc[j]<.106 or any(xs[k]<.002 or xs[k]>.998 or ys[k]<.002 or ys[k]>.998
                                         for k in (j,j-1,j-2))) for j in TIPS]
            energy=[0.0]*5
            if diff is not None:
                radius=max(4,min(18,int(.11*span)))
                raw=[]
                for k in (*TIPS,5,9,13,17):
                    x,y=np.rint(pts[k]).astype(int)
                    patch=diff[max(0,y-radius):min(H,y+radius+1),max(0,x-radius):min(W,x+radius+1)]
                    raw.append(float(np.mean(patch)) if patch.size else 0)
                floor=sorted(raw)[4]
                energy=[round(min(1,max(0,(v-1.3*floor-2.5)/30)),3) for v in raw[:5]]
            depth=None
            if plane is not None:
                depth=[]
                hh,ww=field.shape
                for tip in TIPS:
                    u,v=xs[tip],ys[tip]
                    x=int(np.clip(u*ww,2,ww-3));y=int(np.clip(v*hh,2,hh-3))
                    value=float(np.median(field[y-2:y+3,x-2:x+3]))
                    base=float(plane[0]*u+plane[1]*v+plane[2])
                    depth.append(round(float(np.clip((value-base)*scale,0,3)),4))
            # Return raw-frame x/y. Paper orientation is applied once in the client.
            points=[dict(x=round(float(1-u if flip_x else u),6),y=round(float(1-v if flip_y else v),6),z=0.0)
                    for u,v in zip(xs,ys)]
            candidates.append(dict(points=points,score=round(min(.99,max(.56,mean*1.65)),3),energy=energy,
                                   clipped=clipped,side=side,depth=depth))
        if self.mesh and candidates and corners:
            self.mesh.attach(bgr,crop,valid,candidates,corners)
        return dict(kind="gpu-result",provider=self.hand_provider,depthProvider=self.depth_provider,
                    depthStatus=depth_status,depthMatched=plane is not None,ms=round((time.perf_counter()-start)*1000,1),hands=candidates)


def serve(engine,session,incoming,outgoing):
    def publish(data):
        outgoing.write(json.dumps(dict(data,session=session),allow_nan=False,separators=(",",":"))+"\n")
        outgoing.flush()
    publish(dict(kind="gpu-ready",mode=engine.mode,provider=engine.hand_provider,depthProvider=engine.depth_provider))
    last_seq=-1
    last_t=None
    last_epoch=None
    for line in incoming:
        if len(line)>950000:
            break
        try:
            data=json.loads(line)
            t,seq,epoch=data["t"],data["seq"],data["epoch"]
            if (data["session"]!=session or type(seq) is not int or type(epoch) is not int
                    or seq<=last_seq or not math.isfinite(t)):
                continue
            if epoch!=last_epoch or last_t is None or t-last_t>200 or t<=last_t:
                engine.reset()
            last_seq,last_t,last_epoch=seq,t,epoch
            jpeg=base64.b64decode(data["jpeg"],validate=True)
            bgr=cv2.imdecode(np.frombuffer(jpeg,np.uint8),cv2.IMREAD_COLOR)
            if bgr is None or max(bgr.shape)>2048:
                raise ValueError("Frame dimensions")
            out=engine.process(bgr,data.get("corners"),data["flipX"],data["flipY"])
            publish(dict(out,t=t,seq=seq,epoch=epoch))
        except (ValueError,KeyError,TypeError,RuntimeError,cv2.error):
            publish({"kind":"gpu-failed"})
            break


def main():
    p=argparse.ArgumentParser()
    p.add_argument("--pipe",action="store_true",required=True)
    p.add_argument("--session",type=int,required=True)
    p.add_argument("--mode",choices=["gpu","depth","d405","mesh","pressure"],default="gpu")
    args=p.parse_args()
    # Libraries sometimes print diagnostics. Keep the event channel JSON only.
    with contextlib.redirect_stdout(sys.stderr):
        if args.mode=='pressure':
            sys.path.insert(0,str(ROOT))
            from pressure import PressureEngine
            engine=PressureEngine()
        else:
            engine=GpuEngine(args.mode)
        try:
            serve(engine,args.session,sys.stdin,sys.__stdout__)
        finally:
            engine.close()


if __name__=="__main__":
    main()
