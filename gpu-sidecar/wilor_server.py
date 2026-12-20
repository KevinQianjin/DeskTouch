"""Optional, licensed local WiLoR-mini shadow lane. No weights, socket server
or network bootstrap. Returns projected distal pad candidates, never keys."""
from pathlib import Path
import os
import cv2
import numpy as np

TIPS=(4,8,12,16,20)


def paper_normal(corners,width,height,focal):
    """Facing-away normal in the model camera coordinate system.
    Invalid marker geometry, severe disagreement or grazing views abstain."""
    points=np.asarray(corners,dtype=np.float64)
    if points.shape!=(4,2) or not np.isfinite(points).all() or not 0<focal<100000:
        return None
    pixels=points*np.array([width,height])
    template=np.float32([[0,0],[257,0],[257,170],[0,170]])
    h=cv2.getPerspectiveTransform(template,np.float32(pixels))
    k=np.array([[focal,0,width/2],[0,focal,height/2],[0,0,1]],float)
    r=np.linalg.solve(k,h)
    axes=r[:,:2]
    length=np.linalg.norm(axes,axis=0)
    if min(length)<1e-8 or not .45<length[0]/length[1]<2.2:
        return None
    x,y=(axes/length).T
    if abs(x@y)>.5:
        return None
    n=np.cross(x,y)
    n=n/np.linalg.norm(n)
    if abs(n[2])<.17:
        return None
    return n if n[2]>0 else -n


def project_pads(pred,observed,corners,width,height):
    """Use only an aligned distal shaft; do not assume a fixed MANO vertex
    index order. Select the part of the surface facing the printed sheet."""
    nil=[None]*5
    try:
        points=np.asarray(pred["pred_keypoints_2d"],float).reshape(-1,2)
        joints=np.asarray(pred["pred_keypoints_3d"],float).reshape(-1,3)
        verts=np.asarray(pred["pred_vertices"],float).reshape(-1,3)
        t=np.asarray(pred["pred_cam_t_full"],float).reshape(3)
        f=float(np.asarray(pred["scaled_focal_length"]).item())
        ref=np.asarray(observed,float).reshape(21,2)
    except (KeyError,ValueError,TypeError):
        return nil
    if points.shape!=(21,2) or joints.shape!=(21,3) or len(verts)<80:
        return nil
    if any(not np.isfinite(v).all() for v in (points,joints,verts,t,ref)):
        return nil
    direction=paper_normal(corners,width,height,f)
    if direction is None:
        return nil
    scale=np.linalg.norm(ref[5]-ref[17])
    errors=np.linalg.norm(points-ref,axis=1)/max(scale,1)
    if scale<24 or np.median(errors)>.16:
        return nil
    output=[]
    for j in TIPS:
        dip=joints[j-1]
        shaft=joints[j]-dip
        length=np.linalg.norm(shaft)
        if length<1e-7 or errors[j]>.18 or errors[j-1]>.21:
            output.append(None)
            continue
        # Select vertices between the distal joint and the visible tip.
        axis=shaft/length
        axial=((verts-dip)@axis)/length
        delta=verts-dip-axial[:,None]*shaft
        perpendicular=np.linalg.norm(delta,axis=1)/length
        ids=(axial>.28)&(axial<1.025)&(perpendicular<.65)
        candidates=verts[ids]
        if len(candidates)<6:
            output.append(None)
            continue
        toward=candidates@direction
        contact=candidates[toward>=np.percentile(toward,74)]
        center=np.median(contact,axis=0)+t
        if len(contact)<2 or center[2]<=1e-5:
            output.append(None)
            continue
        p=center[:2]/center[2]*f+np.array([width,height])*.5
        if np.linalg.norm(p-ref[j])>.23*scale or not (0<p[0]<width and 0<p[1]<height):
            output.append(None)
            continue
        quality=float(np.clip(1-1.8*errors[j]-np.median(errors),0,1))
        output.append(dict(x=float(p[0]/width),y=float(p[1]/height),confidence=quality)
                      if quality>=.65 else None)
    return output


class ManualMesh:
    def __init__(self):
        base=os.environ.get("DESKTOUCH_WILOR_DIR","")
        files=["mano_mean_params.npz","MANO_RIGHT.pkl","wilor_final.ckpt","detector.pt"]
        if not base or not all((Path(base)/"pretrained_models"/p).is_file() for p in files):
            raise FileNotFoundError("Local user-licensed MANO and WiLoR assets required")
        import torch
        from wilor_mini.pipelines.wilor_hand_pose3d_estimation_pipeline import WiLorHandPose3dEstimationPipeline
        self.pipe=WiLorHandPose3dEstimationPipeline(device=torch.device("cuda"),dtype=torch.float32,
                                                     wilor_pretrained_dir=base,verbose=False)

    def attach(self,bgr,crops,valid,out,corners):
        h,w=bgr.shape[:2]
        predictions=self.pipe.predict_with_bboxes(cv2.cvtColor(bgr,cv2.COLOR_BGR2RGB),
                      np.asarray(crops,dtype=np.float32),np.asarray(list(valid),dtype=np.float32),rescale_factor=1.75)
        for sample,entry in zip(predictions,out):
            side=entry["side"]
            if int(sample["is_right"])!=side:
                continue
            entry["pads"]=project_pads(sample["wilor_preds"],valid[side][0],corners,w,h)
