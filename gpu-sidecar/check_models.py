"""Local static-sample checks. Never reads the camera, microphone or user input."""
import argparse
import sys
import contextlib
import json
from pathlib import Path
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT))
from rtm_depth_server import GpuEngine,cv2,np,fit_paper_plane

def probe(mode,count=24):
    image=cv2.imread(str(ROOT.parent/"app"/"hands-upright.png"))
    if image is None:
        raise FileNotFoundError('Missing bundled test sample')
    image=cv2.resize(image,(768,432))
    image=cv2.imdecode(cv2.imencode('.jpg',image,[cv2.IMWRITE_JPEG_QUALITY,85])[1],cv2.IMREAD_COLOR)
    corners=[[.10,.22],[.90,.22],[.90,.87],[.10,.87]]
    with contextlib.redirect_stdout(sys.stderr):
        engine=GpuEngine(mode)
        try:
            for _ in range(6):engine.process(image,corners)
            batch=[engine.process(image,corners) for _ in range(count)]
            duration=[q['ms'] for q in batch]
            both=sum(len(q['hands'])==2 for q in batch)
            plane=sum(q['depthMatched'] for q in batch)
            print(json.dumps(dict(mode=mode,provider=engine.hand_provider,depth=engine.depth_provider,
                frames=count,both=both,model_ms_p50=round(float(np.percentile(duration,50)),2),
                model_ms_p95=round(float(np.percentile(duration,95)),2),estimated_plane_on_unlabelled_sample=plane,
                late=sum(q['depthStatus']=='late' for q in batch),
                mesh_points=sum(sum(p is not None for p in h.get('pads',[])) for q in batch for h in q['hands'])),
                sort_keys=True),file=sys.__stdout__,flush=True)
            if both<.7*count:
                raise RuntimeError('Static two-hand detection failed')
            if engine.depth:
                sample=cv2.imread(str(ROOT.parent/"app"/"paper-preview.png"))
                if sample is not None:
                    z=engine.depth.infer(sample)
                    anchors=[[20/297,20/210],[277/297,20/210],[277/297,190/210],[20/297,190/210]]
                    plane,_=fit_paper_plane(z,anchors,[])
                    print(json.dumps(dict(mode=mode,depth_shape=z.shape,finite=bool(np.isfinite(z).all()),
                        fitted_plane_on_flat_print_preview=plane is not None)),file=sys.__stdout__,flush=True)
        finally:
            engine.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--mode',choices=['gpu','depth','d405','mesh','all'],default='gpu')
    opt=parser.parse_args()
    for mode in (['gpu','depth','d405'] if opt.mode=='all' else [opt.mode]):
        probe(mode)
