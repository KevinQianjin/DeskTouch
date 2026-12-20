"""Optional explicit download for a fresh installation.
No camera or local files are transmitted. No MANO or WiLoR licensing actions.
The normal runtime never runs this helper. See GPU.md before using it.
"""
import argparse
import hashlib
import urllib.request
import zipfile
import io
from pathlib import Path

BASE='https://download.openmmlab.com/mmpose/v1/projects/rtmposev1/onnx_sdk/'
FOLDER=Path(__file__).resolve().parent/'models'
RTM={
 'rtmdet_nano_8xb32-300e_hand-267f9c8f.onnx':'568d3ea97a5b142488366b67e036b6a5cb0a1fef9087a710cb8e66b6979fbac2',
 'rtmpose-m_simcc-hand5_pt-aic-coco_210e-256x256-74fb594_20230320.onnx':'39e858936bca0f94c09847d4e70b68a51d6c0adac61f36b457fcadb54621cd29'
}
DEPTH='https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_fp16.onnx'
D_SHA='2df6223f206b5164e21f664ace61dabeb9bb6a49b8b5a3e00510b4807d0f5b04'
MAX=180*1024*1024

def get(name,expected,url,archive):
    dst=FOLDER/name
    if dst.exists():
        if hashlib.sha256(dst.read_bytes()).hexdigest()!=expected:
            raise ValueError('Unexpected file at destination, unchanged: '+name)
        print('Verified existing',name)
        return
    with urllib.request.urlopen(url,timeout=90) as response:
        data=response.read(MAX+1)
    if len(data)>MAX:
        raise ValueError('Model too large')
    if archive:
        with zipfile.ZipFile(io.BytesIO(data)) as src:
            entries=[e for e in src.infolist() if e.filename.endswith('.onnx') and e.file_size<=MAX]
            valid=next((v for v in (src.read(e) for e in entries) if hashlib.sha256(v).hexdigest()==expected),None)
            if not valid:raise ValueError('No matching ONNX checkpoint')
            data=valid
    if hashlib.sha256(data).hexdigest()!=expected:
        raise ValueError('Checksum failed for '+name)
    FOLDER.mkdir(exist_ok=True)
    with dst.open('xb') as f:f.write(data)
    print('Verified',name)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--hands',action='store_true',help='Get two OpenMMLab hand checkpoints')
    parser.add_argument('--generic-depth',action='store_true',help='Get optional generic relative-depth checkpoint')
    args=parser.parse_args()
    if not args.hands and not args.generic_depth:parser.print_help()
    if args.hands:
        for filename,digest in RTM.items():get(filename,digest,BASE+filename[:-5]+'.zip',True)
    if args.generic_depth:get('depth-v2-fp16.onnx',D_SHA,DEPTH,False)
