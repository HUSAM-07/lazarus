"""Offline geometry preparation. HSRD-100 by Digital Reality Lab, CC BY 4.0."""
from pathlib import Path
import zipfile
import numpy as np

scans = "0015_023 0042_011 0161_006 0081_020 0023_042 0027_053 0102_042 0028_058 0040_037".split()
names = 'Mariam Omar Ravi Noor Salim Leila Asha Dani Pilot'.split()

def source(root, i):
    archive=zipfile.ZipFile(Path(root)/(scans[i]+"-lod1.zip"))
    filename=next(n for n in archive.namelist() if n.endswith(".obj"))
    lines=archive.read(filename).decode().splitlines()
    def array(prefix, n, dtype=float):
        data=' '.join(line[len(prefix):] for line in lines if line.startswith(prefix))
        return np.fromstring(data.replace('/',' '),sep=' ',dtype=dtype).reshape(-1,n)
    vertices=array('v ',6)
    uv=array('vt ',2)
    uv[:,1]=1-uv[:,1]
    faces=array('f ',6,np.int32).reshape(-1,3,2)-1
    tex=next(n for n in archive.namelist() if n.endswith('diffuse.png'))
    return vertices[:,:3], faces[:,:,0].copy(), uv[faces[:,:,1]], vertices[:,3:], lambda: archive.open(tex)
