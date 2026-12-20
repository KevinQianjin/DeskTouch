"""Offline pressure-island tests. No camera, model, cloud or device needed."""
import unittest
import os
import sys
import tempfile
from unittest import mock
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parent))
import pressure
from pressure import np, SIDE, regions

class Islands(unittest.TestCase):
    def setUp(self):
        self.map=np.zeros((SIDE,SIDE),np.float32)

    def test_rank_and_inverse_pixels(self):
        self.map[180:198,35:49]=.84
        self.map[88:108,50:60]=.92
        r=regions(self.map)
        self.assertEqual([p['area'] for p in r],[200,252])
        self.assertAlmostEqual(r[0]['x']*SIDE,55,3)
        self.assertAlmostEqual(r[0]['y']*SIDE,98,3)
        self.assertAlmostEqual(r[1]['x']*SIDE,42,3)
        self.assertAlmostEqual(r[1]['y']*SIDE,189,3)

    def test_weighted_center(self):
        self.map[117:137,117:127]=.58
        self.map[117:137,127:137]=.94
        r=regions(self.map)
        self.assertGreater(r[0]['x']*SIDE,129)
        self.assertAlmostEqual(r[0]['y']*SIDE,127,3)

    def test_no_context_or_invalid_map(self):
        self.assertEqual(regions(self.map),[])
        self.assertEqual(regions(self.map[:100]),[])
        self.map[45:56,22:44]=.98
        self.map[25,12]=np.nan
        self.assertEqual(regions(self.map),[])
        self.map[:]=.89
        self.assertEqual(regions(self.map),[])

    def test_tiny_weak_streak_clipped_and_huge(self):
        self.map[20:24,100:104]=.99
        self.map[60:85,120:135]=.61
        self.map[120:126,50:95]=.85
        self.map[:18,250:290]=.92
        self.map[180:265,180:270]=.89
        self.assertEqual(regions(self.map),[])

    def test_incompatible_graph(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/'fake.onnx'
            with mock.patch.dict(os.environ,{'DESKTOUCH_PRESSURE_MODEL':str(path)}):
                with self.assertRaises(FileNotFoundError):
                    pressure.find_model()
                path.write_bytes(b'test')
                with self.assertRaises(ValueError):
                    pressure.find_model()

    def test_only_aligned_crops(self):
        engine=pressure.PressureEngine.__new__(pressure.PressureEngine)
        for shape in [(224,224,3),(448,448,4),(720,1280,3),(448,448)]:
            with self.assertRaises(ValueError):
                engine.process(np.zeros(shape,np.uint8))
        with self.assertRaises(ValueError):
            engine.process(np.zeros((SIDE,SIDE,3),np.uint8),flip_x=True)

if __name__=='__main__':
    unittest.main()
