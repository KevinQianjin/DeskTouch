"""Reproducible offline conversion. See GPU.md. Use in a separate build environment."""
from pathlib import Path
import hashlib
import argparse
import numpy as np
import cv2
import torch
import onnx
import onnxruntime as ort
from depth_anything_v2.dpt import DepthAnythingV2

SHA256="5215f4cebf4857248d99d7a7bf54e370db8c64a8434db2e4500dba2c91ae6180"
def convert(checkpoint,target,image,side=336):
    if hashlib.sha256(checkpoint.read_bytes()).hexdigest()!=SHA256:
        raise ValueError("Unexpected checkpoint SHA256")
    torch.set_num_threads(4)
    # The model card for this exact checkpoint and the project README
    # specify 0.5. One example manager uses 0.4. The runtime normalises
    # relative inverse-depth changes and does not infer physical mm.
    model=DepthAnythingV2(encoder='vits', features=64, out_channels=[48,96,192,384], max_depth=0.5)
    state=torch.load(checkpoint, map_location="cpu", weights_only=True)['model']
    model.load_state_dict({k.removeprefix('module.'):v for k,v in state.items()},strict=True)
    del state
    model.eval()
    frame=cv2.cvtColor(cv2.imread(str(image)),cv2.COLOR_BGR2RGB)
    frame=cv2.resize(frame,(side,side),interpolation=cv2.INTER_CUBIC)/255.
    test=((frame-np.array([.485,.456,.406]))/np.array([.229,.224,.225])).astype('float32').transpose(2,0,1)[None]
    with torch.no_grad():
        x=torch.from_numpy(test.copy())
        ref=model(x).numpy()
        torch.onnx.export(model,x,str(target),input_names=['rgb'],output_names=['depth_m'],opset_version=17,
                          do_constant_folding=True,dynamo=False)
    onnx.checker.check_model(str(target))
    opts=ort.SessionOptions()
    opts.intra_op_num_threads=4
    y=ort.InferenceSession(str(target),opts,providers=['CPUExecutionProvider']).run(None,{'rgb':test})[0]
    diff=np.abs(ref-y)
    print("ONNX output", y.shape, "min/max",y.min(),y.max(),"mean/peak absolute deviation",diff.mean(),diff.max())
    assert np.isfinite(y).all() and diff.max()<.001 and np.std(y)>.0001
    print("ONNX SHA256",hashlib.sha256(target.read_bytes()).hexdigest())

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument("checkpoint",type=Path)
    p.add_argument("target",type=Path)
    p.add_argument("--image",type=Path,default=Path(__file__).resolve().parents[1]/'app'/'hands-upright.png')
    p.add_argument("--side",type=int,choices=[518,336,280],default=336)
    args=p.parse_args()
    convert(**vars(args))
