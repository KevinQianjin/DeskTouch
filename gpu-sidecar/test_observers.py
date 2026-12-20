"""Offline numerical tests. No device access, network or licensed mesh files."""
import base64
import contextlib
import hashlib
import io
import json
import os
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT))
import rtm_depth_server as rtm
from rtm_depth_server import fit_paper_plane, cv2, np
from wilor_server import ManualMesh, paper_normal, project_pads, TIPS
import fetch_models

W,H=768,432
CORNERS=[[.14,.11],[.86,.11],[.86,.93],[.14,.93]]


def virtual_hand():
    f=740.
    t=np.array([0.,0.,.7])
    vertices=[]
    joints=np.zeros((21,3))
    joints[0,1]=.045
    for i,j in enumerate(TIPS):
        for k in range(4):
            joints[j-k]=[-.08+.04*i,-.08+.023*k,0]
        for axial in np.linspace(.31,.99,13):
            for z in [-.007,.007]:
                vertices.append(joints[j-1]+[0,-.023*axial,z])
    ref=(joints+t)[:,:2]/(joints+t)[:,2:]*f+[W/2,H/2]
    return dict(pred_keypoints_2d=ref.copy(),pred_keypoints_3d=joints,pred_cam_t_full=t,
                pred_vertices=np.array(vertices),scaled_focal_length=f),ref


class SheetTest(unittest.TestCase):
    def setUp(self):
        ys,xs=np.indices((144,256))
        self.field=(.82+.37*xs/256-.3*ys/144).astype(np.float32)
    def check(self,field,boxes,**kwargs):
        p,s=fit_paper_plane(field,CORNERS,boxes,**kwargs)
        np.testing.assert_allclose(p,[.37,-.30,.82],atol=.002)
        self.assertGreater(s,0)
    def test_hand_mask_and_outliers(self):
        self.field[40:103,84:177]+=3
        self.field[25:27,38:186]+=.3
        self.check(self.field,[[.32,.27,.70,.72]])
    def test_joint_mask(self):
        _,ref=virtual_hand()
        norm=ref/[W,H]
        for x,y in norm:
            cv2.circle(self.field,(round(x*256),round(y*144)),3,2.1,-1)
        self.check(self.field,[[0,0,1,1]],hands=[norm])
    def test_abstain_instead_of_extrapolating(self):
        for corners in [None,[],[[1,1]]*4,[[0,0],[1,1],[0,1],[1,0]],[[0,0],[1,0],[1,1],[np.nan,1]]]:
            self.assertIsNone(fit_paper_plane(self.field,corners,[])[0])
        for a in [np.full_like(self.field,np.nan),np.ones_like(self.field),
                  np.random.default_rng(1).random(self.field.shape)]:
            self.assertIsNone(fit_paper_plane(a,CORNERS,[])[0])
        self.assertIsNone(fit_paper_plane(self.field,CORNERS,[(0,0,1,1)])[0])
    def test_metric_uses_inverse_depth_and_skips_invalid_output(self):
        obj=rtm.DepthAnythingV2.__new__(rtm.DepthAnythingV2)
        obj.w=obj.h=12
        obj.input_name='image'
        obj.sess=mock.Mock()
        obj.sess.run.return_value=[np.full((1,12,12),.25,dtype=np.float32)]
        img=np.zeros((32,24,3),np.uint8)
        obj.metric=True
        np.testing.assert_allclose(obj.infer(img),4.)
        obj.metric=False
        np.testing.assert_allclose(obj.infer(img),.25)
        obj.sess.run.return_value=[np.full((1,12,12),np.nan,dtype=np.float32)]
        with self.assertRaises(ValueError):obj.infer(img)


class SurfaceTest(unittest.TestCase):
    def test_pads_are_between_tip_and_distal_joint(self):
        pred,ref=virtual_hand()
        normal=paper_normal(CORNERS,W,H,740)
        np.testing.assert_allclose(normal,[0.,0.,1.],atol=1e-5)
        out=project_pads(pred,ref,CORNERS,W,H)
        for i,point in zip(TIPS,out):
            self.assertIsNotNone(point)
            self.assertGreater(point['y']*H,ref[i,1])
            self.assertLess(point['y']*H,ref[i-1,1])
            self.assertGreater(point['confidence'],.9)
    def test_wrong_view_or_detached_mesh_is_not_applied(self):
        pred,ref=virtual_hand()
        for data,observed,corners in [(pred,ref+70,CORNERS),(pred,ref,[[0,0]]*4),({},ref,CORNERS)]:
            self.assertEqual(project_pads(data,observed,corners,W,H),[None]*5)
        pred['pred_keypoints_2d'][8]+=110
        out=project_pads(pred,ref,CORNERS,W,H)
        self.assertIsNone(out[1])
        self.assertIsNotNone(out[2])
    def test_missing_licensed_files_do_not_start_pipeline(self):
        with mock.patch.dict(os.environ,{'DESKTOUCH_WILOR_DIR':''}):
            with self.assertRaises(FileNotFoundError):ManualMesh()


class PipeTest(unittest.TestCase):
    def stream(self,keys):
        image=cv2.imencode('.jpg',np.zeros((22,32,3),np.uint8))[1]
        message=dict(session='A',t=0,seq=1,epoch=1,flipX=False,flipY=False,
                     jpeg=base64.b64encode(image).decode('ascii'))
        incoming=io.StringIO(''.join(json.dumps(dict(message,**d))+'\n' for d in keys))
        out=io.StringIO()
        engine=mock.Mock(mode='gpu',hand_provider='cuda',depth_provider='disabled')
        engine.process.return_value={'kind':'gpu-result','hands':[]}
        rtm.serve(engine,'A',incoming,out)
        return engine,[json.loads(v) for v in out.getvalue().splitlines()]
    def test_one_observation_per_sequence_and_session(self):
        engine,rows=self.stream([{},dict(session='B',seq=7),dict(t=5),dict(t=6,seq=0),
              dict(t=10,seq=2),dict(t=20,seq=3,epoch=2),dict(t=400,seq=4,epoch=2)])
        self.assertEqual(rows[0]['kind'],'gpu-ready')
        self.assertEqual([r['seq'] for r in rows[1:]],[1,2,3,4])
        self.assertEqual(engine.reset.call_count,3)
        self.assertTrue(all(v['session']=='A' for v in rows))
        self.assertFalse(any('jpeg' in v for v in rows))
    def test_broken_frame_closes_stream(self):
        engine,rows=self.stream([dict(jpeg='???'),dict(seq=2)])
        self.assertEqual(rows[-1]['kind'],'gpu-failed')
        engine.process.assert_not_called()


class FilesTest(unittest.TestCase):
    def test_distributed_model(self):
        path=rtm.model_file('d405-vits.onnx')
        self.assertEqual(rtm.verify_model(path,rtm.D405_SHA),path)
    def test_offline_archive_only_accepts_verified_onnx(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(fetch_models,'FOLDER',Path(d)):
            buf=io.BytesIO()
            with zipfile.ZipFile(buf,'w') as z:
                z.writestr('nested/model.onnx',b'good')
                z.writestr('ignored.bin',b'other')
            digest=hashlib.sha256(b'good').hexdigest()
            with mock.patch.object(fetch_models.urllib.request,'urlopen',return_value=io.BytesIO(buf.getvalue())) as http:
                with contextlib.redirect_stdout(io.StringIO()):
                    fetch_models.get('local.onnx',digest,'mock',True)
                    fetch_models.get('local.onnx',digest,'mock',True)
                http.assert_called_once()
            file=Path(d)/'local.onnx'
            self.assertEqual(file.read_bytes(),b'good')
            with self.assertRaises(ValueError):rtm.verify_model(file,'0'*64)
            with self.assertRaises(ValueError):fetch_models.get('local.onnx','0'*64,'mock',False)
            self.assertEqual(file.read_bytes(),b'good')
            with mock.patch.object(fetch_models.urllib.request,'urlopen',return_value=io.BytesIO(b'bad')):
                with self.assertRaises(ValueError):fetch_models.get('other.onnx',digest,'mock',False)
            self.assertFalse((Path(d)/'other.onnx').exists())


if __name__=='__main__':
    unittest.main()
