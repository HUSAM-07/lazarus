"""Usage: python atlas.py <source folder> <work folder> [actor indices].
Run after compiling transfer.cpp. See docs/earth/person.md for dependencies."""
import sys, ctypes
from source import *
import fast_simplification as fs
import xatlas
from PIL import Image
from scipy.ndimage import distance_transform_edt

# Measured from the camera rig origin (cm), and initial head yaw in degrees.
origin = [(9,-2,0),(8,-1,0),(-3,5,48),(4,13,0),(0,3,44),(4,5,2),(-2,14,-18),(3,8,0),(3,4,-2)]
def coords(i,p):
    x,y,_=origin[i]
    return np.column_stack((x*.01-p[:,0],p[:,2],p[:,1]-y*.01))
def yaw(p,deg):
    a=np.radians(deg)
    c,s=np.cos(a),np.sin(a)
    return p@np.array([[c,0,-s],[0,1,0],[s,0,c]])

def prepare(folder, tmp, i):
    verts,faces,uv,colours,load=source(folder,i)
    p=coords(i,verts)
    with load() as photo:
        tex=np.asarray(Image.open(photo).convert('RGB'))
    assert tex.shape[0]==tex.shape[1] and tex.shape[-1]==3
    lib=ctypes.CDLL(str((tmp/'transfer.so').resolve()))
    call=lib.transfer
    P=ctypes.c_void_p; I=ctypes.c_int
    call.restype=None
    call.argtypes=[I,P,P,I,P,I,P,P,I,I,P]
    # Retain facial contours when reducing the source. Use a reversible
    # stretch of the head and neck around the vertical centreline.
    base=p[:,1].max()-.36
    q=p.copy()
    def factor(h): return 1+np.clip(h/.18,0,1)**2*1.1
    q[:,[0,2]]*=factor(q[:,1:2]-base)
    q[:,1]+=np.maximum(q[:,1]-base,0)
    low,tris=fs.simplify(q,faces,target_count=32500,agg=5)
    from scipy.spatial import cKDTree
    low[:,1]-=.5*np.maximum(low[:,1]-base,0)
    low[:,[0,2]]/=factor(low[:,1:2]-base)
    colour=colours[cKDTree(p).query(low)[1]]
    atlas=xatlas.Atlas()
    atlas.add_mesh(low.astype('f'),tris.astype(np.uint32))
    chart=xatlas.ChartOptions()
    chart.max_cost=1.5
    chart.normal_deviation_weight=3.5
    chart.max_iterations=2
    pack=xatlas.PackOptions()
    pack.padding=4;pack.resolution=1536
    atlas.generate(chart,pack)
    mapping,idx,st=atlas[0]
    assert np.array_equal(mapping[idx],tris)
    np.savez(tmp/f'{i}-reduced',p=low,tri=tris,remap=mapping,idx=idx,uv=st,colour=colour)
    def bake(pp,tt,screen,w,h):
        inputs=[np.ascontiguousarray(v,'f') for v in (pp[faces],uv,pp[tt],screen[tt])]
        out=np.zeros((h,w,4),'B')
        a,b,c,d=[v.ctypes.data for v in inputs]
        call(len(faces),a,b,len(tex),tex.ctypes.data,len(tt),c,d,w,h,out.ctypes.data)
        return out
    def texture():
        inputs=[np.ascontiguousarray(v,'f') for v in (p[faces],uv,low[tris],st[idx]*1536-.5)]
        out=np.zeros((1536,1536,4),'B')
        a,b,c,d=[v.ctypes.data for v in inputs]
        call(len(faces),a,b,len(tex),tex.ctypes.data,len(tris),c,d,1536,1536,out.ctypes.data)
        # Extend each chart into its gutter to prevent dark seams in mipmaps.
        near=distance_transform_edt(out[:,:,3]==0,return_distances=False,return_indices=True)
        Image.fromarray(out[tuple(near)][:,:,:3]).save(tmp/f'{i}-cloth.webp',quality=88,method=4)
    # Full-resolution facial colour, centred on a measured anatomical frame.
    top=p[:,1].max()
    centre=p[p[:,1]>top-.205].mean(0)
    centre[1]=top-.131
    face=yaw(p-centre,-origin[i][2])
    s=512/.246
    patch=bake(face,faces,face[:,:2]*[s,-s]+255.5,512,512)
    Image.fromarray(patch[:,:,:3]).save(tmp/f'{i}-face.webp',quality=94)
    np.save(tmp/f'{i}-centre',centre)
    print(i,names[i],len(low),len(tris),len(mapping),centre.round(4),flush=True)
    texture()

if __name__=='__main__':
    folder,tmp=map(Path,sys.argv[1:3])
    tmp.mkdir(exist_ok=True,parents=True)
    for key in sys.argv[3:] or range(len(scans)):
        prepare(folder,tmp,int(key))
