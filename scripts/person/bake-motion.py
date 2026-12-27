"""Retarget selected CMU ASF/AMC takes into periodic joint tracks. See docs/earth/person.md."""
from pathlib import Path
import sys
import numpy as np
from scipy.spatial.transform import Rotation
from scipy.ndimage import gaussian_filter1d

source = Path(sys.argv[1])
skeleton = (source / '02.asf').read_text().split(':bonedata')[1]
bones, hierarchy = skeleton.split(':hierarchy')
spec = {}
for block in bones.split('begin')[1:]:
    lines = [line.split() for line in block.splitlines() if line.strip()]
    spec[next(line[1] for line in lines if line[0] == 'name')] = {line[0]:line[1:] for line in lines}
def matrix(xyz):
    return Rotation.from_euler('xyz', xyz, degrees=True).as_matrix()

def read(take):
    frames = []
    for line in (source / ('02_0%d.amc' % take)).read_text().splitlines():
        if not line or line[0] in '#:': continue
        name, *values = line.split()
        if name.isdigit(): frames.append({})
        else: frames[-1][name] = list(map(float, values))
    root = np.array([f['root'] for f in frames])
    world = {'root':matrix(root[:,3:])}
    pos = {'root':root[:,:3]*.0254/.45}
    for line in hierarchy.splitlines():
        if len(line.split()) < 2: continue
        parent, *children = line.split()
        for key in children:
            bone = spec[key]
            axis = matrix(list(map(float, bone['axis'][:3])))
            euler = np.zeros((len(frames),3))
            for i, dof in enumerate(bone.get('dof', [])):
                euler[:,'xyz'.index(dof[1])] = [f[key][i] for f in frames]
            world[key] = world[parent] @ axis @ matrix(euler) @ axis.T
            rest = np.array(bone['direction'],float)*float(bone['length'][0])*.0254/.45
            pos[key] = pos[parent] + world[key] @ rest
    return pos

def cycle(take, start, end):
    # A full left heel to left heel cycle, in metres and radians. Forward is +Z.
    p = read(take)
    def normalize(a):
        return a / np.linalg.norm(a, axis=1, keepdims=True)
    def angle(a, b):
        return np.arccos(np.clip(np.sum(normalize(a)*normalize(b),axis=1),-1,1))
    def yaw(bone):
        delta = p['l'+bone] - p['r'+bone]
        return np.arctan2(delta[:,2],delta[:,0])
    def pitch(bone, parent):
        d = p[bone]-p[parent]
        return np.arctan2(d[:,2], -d[:,1])
    spine = p['thorax'] - p['root']
    tracks = [p['root'][:,1],p['root'][:,0],yaw('hipjoint'),yaw('clavicle'),
              np.arctan2(spine[:,2],spine[:,1]),pitch('upperneck','head')]
    for s in 'lr':
        shoulder, elbow, hand = [p[s+b] for b in ['clavicle','humerus','radius']]
        shin, foot = p[s+'tibia'],p[s+'foot']
        tracks.extend([pitch(s+'humerus',s+'clavicle'),angle(elbow-shoulder, hand-elbow),
                       np.arctan2(foot[:,1]-shin[:,1],foot[:,2]-shin[:,2]),
                       shin[:,1]])
    # Remove drift, close the seam and smooth on the circle before downsampling.
    frames = np.array(tracks).T[start:end+1].copy()
    frames -= np.linspace(0,1,len(frames))[:,None]*(frames[-1]-frames[0])
    frames = gaussian_filter1d(frames[:-1],2.2,axis=0,mode='wrap')
    frames[:,:7] -= frames[:,:7].mean(axis=0)
    frames[:,10] -= frames[:,10].mean()
    for ch in [8,12]:
        frames[:,ch] -= np.percentile(frames[:,ch],66)
    for ch in [9,13]:
        frames[:,ch] -= frames[:,ch].min()
    # Keep each side's own timing, including the elbow lag.
    count = len(frames)
    frames = np.vstack([frames,frames[0]])
    out = np.array([np.interp(np.arange(32)*count/32,np.arange(count+1),channel)
                    for channel in frames.T]).T
    print(take,np.round(out.min(axis=0),2),np.round(out.max(axis=0),2))
    return np.rint(out*10000).astype(int)

def bake():
    data = [cycle(1,133,264), cycle(2,128,244), cycle(3,47,139)]
    lines = ['// CMU Graphics Lab, collection 02. See scripts/person/bake-motion.py and public/credits.txt.',
             'export const takes = new Int16Array([']
    for take in data:
        lines.extend('  '+','.join(str(n) for n in frame)+',' for frame in take)
    Path("src/person/captureData.ts").write_text('\n'.join(lines+["]);",""]))

if __name__ == '__main__':
    bake()
