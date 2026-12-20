"""Convert the fixed PressureVision++ paper_29 checkpoint to a local inference graph.
No downloaded Python is executed. The source is a pickle of a module, so this
data reader accepts a pinned SHA-256 and interprets only inert tensor records.
It never resolves a global, imports a module or calls a function from that file.
This is an optional, offline developer tool. See GPU.md for source and licence.
"""
import argparse
from dataclasses import dataclass, field
from pathlib import Path
from zipfile import ZipFile
import hashlib
import pickletools

import numpy as np

SOURCE_SHA = '565f4e766dc860454f620c9df867dd3d86e15377718bc137fd33dae083a9174c'

@dataclass(frozen=True)
class Symbol:
    name: str

@dataclass
class Node:
    name: str
    meta: dict = field(default_factory=dict)
    @property
    def children(self):
        return self.meta.get('_modules',{})

def graph(path):
    if hashlib.sha256(path.read_bytes()).hexdigest()!=SOURCE_SHA:
        raise ValueError('Unexpected source file. No parsing attempted.')
    with ZipFile(path) as z:
        data=z.read('archive/data.pkl')
        tensors={}
        memo,stack={},[]
        mark=object()
        def group():
            stop=len(stack)-1
            while stack[stop] is not mark:
                stop-=1
            items=stack[stop+1:]
            del stack[stop:]
            return items
        for token,val,_ in pickletools.genops(data):
            op=token.name
            if op=='PROTO':
                if val!=2:raise ValueError(op)
            elif op=='MARK':stack.append(mark)
            elif op in ('BININT','BININT1','BININT2','BINUNICODE','BINFLOAT'):stack.append(val)
            elif op in ('BINPUT','LONG_BINPUT'):memo[val]=stack[-1]
            elif op in ('BINGET','LONG_BINGET'):stack.append(memo[val])
            elif op=='GLOBAL':stack.append(Symbol(val))
            elif op=='NONE':stack.append(None)
            elif op in ('NEWTRUE','NEWFALSE'):stack.append(op=='NEWTRUE')
            elif op=='EMPTY_LIST':stack.append([])
            elif op=='EMPTY_DICT':stack.append({})
            elif op=='EMPTY_TUPLE':stack.append(())
            elif op=='SETITEMS':
                items=group()
                stack[-1].update(zip(items[::2],items[1::2]))
            elif op=='SETITEM':
                v=stack.pop()
                k=stack.pop()
                stack[-1][k]=v
            elif op=='TUPLE':stack.append(tuple(group()))
            elif op in ('TUPLE1','TUPLE2','TUPLE3'):
                num=int(op[-1])
                row=tuple(stack[-num:])
                del stack[-num:]
                stack.append(row)
            elif op=='NEWOBJ':
                args=stack.pop()
                typ=stack.pop()
                if not isinstance(typ,Symbol) or args:raise ValueError(op)
                stack.append(Node(typ.name.split(' ')[-1]))
            elif op=='BUILD':
                meta=stack.pop()
                stack[-1].meta.update(meta)
            elif op=='BINPERSID':
                typ,name,ident,place,size=stack.pop()
                dtype={'torch FloatStorage':'<f4','torch LongStorage':'<i8'}[name.name]
                if typ!='storage' or not ident.isdigit():raise ValueError(op)
                raw=z.read('archive/data/'+ident)
                a=np.frombuffer(raw,dtype=dtype)
                if size!=a.size:raise ValueError('Size mismatch')
                stack.append(a)
            elif op=='REDUCE':
                args=stack.pop()
                kind=stack.pop().name
                if kind=='collections OrderedDict':result={}
                elif kind=='__builtin__ set':result=set()
                elif kind=='torch._utils _rebuild_parameter':result=args[0]
                elif kind=='torch._utils _rebuild_tensor_v2':
                    raw,offset,shape,strides=args[:4]
                    if offset!=0 or raw.size!=np.prod(shape):raise ValueError('Unexpected tensor layout')
                    result=raw.reshape(shape)
                    if any(v!=1 and result.strides[i]!=strides[i]*raw.itemsize for i,v in enumerate(shape)):
                        raise ValueError('Noncontiguous weight')
                    tensors[len(tensors)]=result
                else:raise ValueError('Unsupported declaration')
                stack.append(result)
            elif op=='STOP':break
            else:raise ValueError('Unsupported record '+op)
    if len(stack)!=1 or len(tensors)!=445 or stack[0].name!='FPN_DANN_Logits':
        raise ValueError('Bad network graph')
    return stack[0]

def inference_graph(root):
    import torch
    import torch.nn.functional as F
    # Inference uses only the SE-ResNeXt image encoder and force pyramid.
    # Auxiliary heads used for domain adaptation are discarded.
    class ForceMap(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.feature=root.children['encoder']
            self.pyramid=root.children['decoder']
            self.head=root.children['segmentation_head']
            for n in [self.feature,self.pyramid,self.head]:
                self.register(n)
        def register(self,n):
            for name in ('_parameters','_buffers'):
                for k,a in n.meta.get(name,{}).items():
                    if isinstance(a,np.ndarray):
                        x=torch.from_numpy(a.copy())
                        n.meta[name][k]=x
                        self.register_buffer('data_'+str(len(self._buffers)),x)
            for v in n.children.values():
                if v is not None:self.register(v)
        def layer(self,n,x):
            call=self.layer
            m=n.meta
            kind=n.name
            modules=n.children
            p=m.get('_parameters',{})
            if kind in ('Sequential','SegmentationHead','Activation','SegmentationBlock'):
                for child in modules.values():x=call(child,x)
                return x
            if kind=='Conv2d':
                return F.conv2d(x,p['weight'],p.get('bias'),m['stride'],m['padding'],m['dilation'],m['groups'])
            if kind=='BatchNorm2d':
                b=m['_buffers']
                return F.batch_norm(x,b['running_mean'],b['running_var'],p['weight'],p['bias'],eps=m['eps'])
            if kind=='GroupNorm':
                return F.group_norm(x,m['num_groups'],p['weight'],p['bias'],m['eps'])
            if kind=='MaxPool2d':
                return F.max_pool2d(x,m['kernel_size'],m['stride'],m['padding'],ceil_mode=m['ceil_mode'])
            if kind=='ReLU':return F.relu(x)
            if kind in ('Dropout2d','Identity'):return x
            if kind=='SEResNeXtBottleneck':
                y=x
                for i in ['1','2','3']:
                    y=call(modules['bn'+i],call(modules['conv'+i],y))
                    if i!='3':y=F.relu(y)
                s=modules['se_module'].children
                gain=call(s['fc2'],F.relu(call(s['fc1'],y.mean((2,3),keepdim=True))))
                skip=call(modules['downsample'],x) if modules.get('downsample') else x
                return F.relu(skip+y*torch.sigmoid(gain))
            if kind=='Conv3x3GNReLU':
                x=call(modules['block'],x)
                return F.interpolate(x,scale_factor=2,mode='bilinear',align_corners=True) if m['upsample'] else x
            if kind=='UpsamplingBilinear2d':
                return F.interpolate(x,scale_factor=m['scale_factor'],mode='bilinear',align_corners=True)
            raise ValueError(kind)
        def forward(self,img):
            levels=[]
            for item in self.feature.children.values():
                img=self.layer(item,img)
                levels.append(img)
            decoder=self.pyramid.children
            if decoder['merge'].meta['policy']!='add':raise ValueError('Unsupported pyramid')
            levels.reverse()
            features=self.layer(decoder['p5'],levels[0])
            planes=[features]
            for n,next_level in zip(['p4','p3','p2'],levels[1:4]):
                lateral=self.layer(decoder[n].children['skip_conv'],next_level)
                features=lateral+F.interpolate(features,scale_factor=2,mode='nearest')
                planes.append(features)
            mixed=sum(self.layer(block,features) for block,features in zip(decoder['seg_blocks'].children.values(),planes))
            logits=self.layer(self.head,mixed)
            # Margin > 0 exactly when one of the positive force classes wins.
            # Retain a score for a local centre of mass, never infer kilograms.
            margin=logits[:,1:].amax(dim=1,keepdim=True)-logits[:,:1]
            return torch.sigmoid(margin)
    return ForceMap().eval()

def convert(checkpoint,output):
    import cv2
    import torch
    import onnx
    import onnxruntime as ort
    torch.set_num_threads(4)
    model=inference_graph(graph(checkpoint))
    image=cv2.imread(str(Path(__file__).resolve().parents[1]/'app'/'hands-upright.png'))
    im=cv2.resize(image,(448,448))[:,:,::-1].astype('float32')/255
    batch=((im-[.485,.456,.406])/[.229,.224,.225]).astype('float32').transpose(2,0,1)[None].copy()
    with torch.no_grad():
        x=torch.from_numpy(batch)
        expected=model(x).numpy()
        torch.onnx.export(model,x,str(output),input_names=['hand_rgb'],output_names=['contact'],
                          opset_version=17,do_constant_folding=True,dynamo=False)
    onnx.checker.check_model(str(output))
    opts=ort.SessionOptions()
    opts.intra_op_num_threads=4
    y=ort.InferenceSession(str(output),opts,providers=['CPUExecutionProvider']).run(None,{'hand_rgb':batch})[0]
    diff=np.abs(expected-y)
    print('contact',y.shape,'range',float(y.min()),float(y.max()),'mean/peak deviation',float(diff.mean()),float(diff.max()))
    if not (np.isfinite(y).all() and diff.max()<.001 and y.shape==(1,1,448,448)):
        raise ValueError('Graph conversion check failed')
    print('ONNX SHA256',hashlib.sha256(output.read_bytes()).hexdigest())

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('checkpoint',type=Path)
    parser.add_argument('output',type=Path)
    args=parser.parse_args()
    if args.output.exists():parser.error('Expected a new output path')
    convert(**vars(args))
