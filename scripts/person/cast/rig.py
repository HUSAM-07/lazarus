"""Retarget a captured pose to a neutral standing skeleton and pack the cast."""
from atlas import yaw, origin
from source import *
from landmarks import landmarks
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components, maximum_flow, breadth_first_order
import sys,shutil,struct

def smooth(a,b,x):
    v=np.clip((x-a)/(b-a),0,1)
    return v*v*(3-2*v)
def mix(a,b,t):
    return a+(b-a)*t[...,None]
def weights(p, tri, info, colour=None, actor=-1):
    hip,_,sh,l,r,k1,k2,_=info
    x,y,z=p.T
    sides=[]
    for (s,e,w,radius) in (l,r):
        lines=[]
        for a,b in ((np.array([s[0],sh,s[1]]),e),(np.array(e),w),(np.array(w),np.array(w)+[0,-13,0])):
            d=b-a
            u=np.clip((p-a)@d/(d@d),0,1)
            lines.append(np.linalg.norm(p-a-u[:,None]*d,axis=1))
        sides.append(np.minimum.reduce(lines)/radius)
    # Follow the two measured leg centre lines independently. A trailing shoe
    # can be 40 cm behind the other even when the knees cross in projection.
    legs=[]
    for side,(kx,kz,ax,ay,az) in zip([-1,1],(k1,k2)):
        cx=np.interp(y,[ay,hip*.55,hip],[ax,kx,side*9.5])
        cz=np.interp(y,[ay,hip*.55,hip],[az,kz,0])
        legs.append(np.hypot(x-cx,z-cz))
    w=np.zeros((len(p),5))
    w[:,1]=((legs[0]<legs[1])&(y<hip)).astype(float)
    w[:,2]=((legs[1]<=legs[0])&(y<hip)).astype(float)
    w[:,0]=1-w[:,1]-w[:,2]
    for j,(arm,(s,e,wr,rad)) in enumerate(zip(sides,(l,r))):
        score=arm-.21*np.maximum(0,(abs(x)-abs(s[0]))/rad)
        v=(score<1.27)&(y<sh+5)&(y>wr[1]-19)
        # Prevent the inner sleeve from claiming the adjacent coat/hips.
        v&= ((np.sign(s[0])*x>abs(s[0])-.79*rad)|(abs(z)>11))
        w[v]=0;w[v,j+3]=1
    row=np.concatenate((tri[:,0],tri[:,1],tri[:,2]))
    col=np.concatenate((tri[:,1],tri[:,2],tri[:,0]))
    graph=csr_matrix((np.ones(len(row)),(row,col)),shape=(len(p),len(p)))
    graph=graph+graph.T
    adj=graph.multiply(1/np.maximum(1,graph.sum(axis=1).A)).tocsr()
    # Remove small label islands, then diffuse the blend weights along the
    # actual surface. Nearby disconnected fingers and trouser folds stay apart.
    classes=np.argmax(w,axis=1)
    for j in range(5):
        indices=np.where(classes==j)[0]
        _,labels=connected_components(graph[indices][:,indices])
        size=np.bincount(labels)
        bad=indices[size[labels]<min(45,.14*max(size))]
        w[bad]=0
    for _ in range(25):
        missing=w.sum(1)<.1
        if not np.any(missing):break
        w[missing]=(adj@w)[missing]
        w/=np.maximum(w.sum(1,keepdims=True),1e-8)
    w[w.sum(1)<.1,0]=1
    arms=w[:,3:].copy()
    for _ in range(13):
        w=.5*w+.5*(adj@w)
        # Keep a crisp inner seam, soften the shoulder and seat of the jeans.
        w[:,3:]=mix(w[:,3:],arms,.33*smooth(sh-6,sh-25,y))
        w/=np.maximum(w.sum(1,keepdims=True),1e-8)
    # A photogrammetry surface may weld a cuff to a pocket, or touch at
    # the thighs. Split those seams before binding so the neighbours cannot
    # drag one another through space. Share the shoulder and pelvis again
    # over the last centimetres of each cut.
    triweights=w[tri].mean(1)
    labels=triweights.argmax(1)
    near=triweights[:,3:].max(1)>.39
    labels[near]=triweights[near,3:].argmax(1)+3
    # Assign each boot as a whole via connectivity below the knee. Retain
    # only the principal component of a limb and grow into its stray islands.
    height=y[tri].mean(1)
    sub=tri[height<40]
    g=csr_matrix((np.ones(sub.size),(sub.ravel(),sub[:,[1,2,0]].ravel())),shape=graph.shape)
    _,part=connected_components(g,directed=False)
    for k in np.argsort(-np.bincount(part))[:2]:
        labels[(part[tri[:,0]]==k)&(height<35)]=1+int(x[part==k].mean()>0)
    # A disconnected cross-section below the shoulder can only belong to
    # one limb. Give the local circumference a common label, even where a
    # rolled sleeve or a loose cuff strays outside the radius estimate.
    bands=np.floor((height-hip)/5)
    membership=csr_matrix((np.ones(tri.size),(np.repeat(np.arange(len(tri)),3),tri.ravel())),shape=(len(tri),len(p)))
    neighbors=membership@membership.T
    neighbors.data=(neighbors.data>1).astype(float)
    neighbors.eliminate_zeros()
    # A minimal cut across the surface, biased towards anatomically narrow
    # connections, separates wrists from pockets without cutting the hand
    # in two. Local distance alone is ambiguous on a folded sleeve.
    cells=len(tri)
    u,v=neighbors.nonzero()
    delta=p[tri[:,1:]]-p[tri[:,0:1]]
    area=np.linalg.norm(np.cross(delta[:,0],delta[:,1]),axis=1)
    avg=area**.5
    for band in np.unique(bands[(height>56)&(height<sh-9)]):
        ind=np.flatnonzero(bands==band)
        _,components=connected_components(neighbors[ind][:,ind])
        for cid in np.unique(components):
            group=ind[components==cid]
            if len(group)<10:continue
            cloud=p[tri[group]].reshape(-1,3)
            if np.ptp(cloud[:,0])>16 or np.ptp(cloud[:,2])>22:continue
            best=triweights[group,3:].mean(0).argmax()
            if triweights[group,3+best].mean()>.29:
                triweights[group]=0
                triweights[group,3+best]=1
    if colour is not None:
        # In tight poses the palm can be fused to a pair of jeans. Material
        # changes distinguish the fingers from the cloth across the join.
        red,green,blue=colour[tri].mean(1).T
        cx,cy,cz=p[tri].mean(1).T
        for j,(s,el,wr,rad) in enumerate((l,r)):
            same=cx*np.sign(s[0])>7
            wrist=(cy<wr[1]+3)&same&(cy>wr[1]-20)
            hand=wrist&(red>blue*1.18)&(red>green*1.06)
            fabric=wrist&(blue>red*1.18)
            if actor in (0,5,6,7):
                fabric|=same&(cy<hip+19)&(cy>hip-21)&(blue-red>.067)&(green-red>.022)
            if actor in (1,2,4):
                fabric|=wrist&(blue>red*1.03)
            triweights[fabric,3+j]=0
            triweights[hand,3+j]=1
    for j in [3,4]:
        strength=triweights[:,j]
        cost=np.clip(.46-strength,-.5,.5)*np.minimum(area,4.5)
        # An edge costs more than a few uncertain triangles.
        edge=(avg[u]+avg[v])*.99
        where=np.arange(cells)
        cap=csr_matrix(((np.r_[edge,np.maximum(-cost,0),np.maximum(cost,0)]*100).astype('int32'),
                     (np.r_[u,where*0+cells,where],np.r_[v,where,where*0+cells+1])),shape=(cells+2,cells+2))
        result=maximum_flow(cap,cells,cells+1)
        residual=cap-result.flow
        residual.eliminate_zeros()
        reach=breadth_first_order(residual,cells,return_predecessors=False)
        labels[labels==j]=triweights[labels==j,:3].argmax(1)
        labels[reach[reach<cells]]=j
    for j in range(5):
        entries=np.flatnonzero(labels==j)
        _,parts=connected_components(neighbors[entries][:,entries])
        main=np.argmax(np.bincount(parts))
        labels[entries[parts!=main]]=-1
    for _ in range(60):
        missing=labels<0
        if not np.any(missing):break
        votes=neighbors[missing]@(labels[:,None]==np.arange(5)).astype(float)
        labels[missing]=np.where(votes.max(1)>0,votes.argmax(1),-1)
    labels[labels<0]=np.argmax(triweights[labels<0],axis=1)
    label=labels[:,None]
    corners=label*len(p)+tri
    keys,idx=np.unique(corners.ravel(),return_inverse=True)
    src=keys%len(p)
    kind=keys//len(p)
    wt=w[src].copy()
    arms=(kind>=3)
    a=smooth(sh-11,sh-26,y[src])
    b=smooth(hip-7,hip-19,y[src])
    # Normalize the non-arm bones first. Reintroduce upper-body blending
    # only above the armpit, where the original surface should stay sewn.
    split=np.zeros_like(wt)
    split[np.arange(len(src)),kind]=1
    core=wt.copy()
    core[:,3:]=0
    core[core.sum(1)<.02,0]=1
    core/=core.sum(1,keepdims=True)
    split[~arms]=mix(core[~arms],split[~arms],b[~arms])
    wt=mix(wt,split,a)
    wt=mix(wt,split,smooth(hip-4,hip-17,y[src])*(1.-arms))
    return wt,adj,src,idx.reshape(-1,3)

def relax_foot(p,active,ankle):
    # Find the sole plane from the original heel and toe. Rotate a raised
    # trailing foot back to level before fitting to the walking solver.
    q=p-ankle
    shoe=q[active&(q[:,1]<6)]
    best=-1
    for deg in range(-12,64,2):
        a=np.radians(deg)
        h=shoe[:,1]*np.cos(a)+shoe[:,2]*np.sin(a)
        floor=np.percentile(h,1)
        hits=np.sum(h<floor+1.1)
        if hits>best: best=hits;angle=a;bottom=floor
    c,s=np.cos(angle),np.sin(angle)
    v=q@np.array([[1,0,0],[0,c,-s],[0,s,c]])
    v[:,1]-=bottom
    # Several poses include a thin patch of studio floor at the heel.
    # Trim the sole footprint to the upper shoe. Level the raised heel
    # of a trailing foot and blend out before the cuff.
    upper=v[active&(v[:,1]>1.6)&(v[:,1]<6.8)]
    toe,heel=np.percentile(upper[:,2],[99,1])
    floor=smooth(2.3,.65,v[:,1])
    v[:,2]+=floor*(np.clip(v[:,2],heel-.32,toe+.32)-v[:,2])
    behind=smooth(0,heel*.82,v[:,2])
    sole=v[active&(behind>.75)&(v[:,1]>.2)&(v[:,1]<6),1]
    if len(sole)>12:
        drop=np.clip(np.percentile(sole,17)-.95,0,3)
        v[:,1]=np.maximum(0,v[:,1]-drop*behind*smooth(13,3,v[:,1]))
    v[:,2]*=1+smooth(18,6,v[:,1])*(np.clip(27/(toe-heel),.88,1.1)-1)
    return v

def create(tmp,i):
    src=np.load(tmp/f'{i}-reduced.npz')
    centre=np.load(tmp/f'{i}-centre.npy')*100
    p=src['p']*100
    t=src['tri']
    info=landmarks[i]
    hip,(cx,cz),sh,l,r,k1,k2,marks=info
    w,_,source,faces=weights(p,t,info,src.get('colour'),i)
    initial=p
    p=p[source]
    x,y,z=p.T
    adj=csr_matrix((np.ones(faces.size),(faces.ravel(),faces[:,[1,2,0]].ravel())),shape=(len(p),len(p)))
    adj=adj+adj.T
    adj=adj.multiply(1/np.maximum(1,adj.sum(axis=1).A)).tocsr()
    pilot=i==8
    H,K,A,S,E,W,eyes=(95.5,52.5,9.5,144.5,114.5,88.3,168.1) if pilot else (91,49.3,7.6,141,113,86,163.8)
    mid=np.interp(y,[hip,sh],[0,1])
    scale=np.clip(50/(sh-hip),.94,1.05)
    # Neutralize shoulder yaw, then register each head from its own scan.
    delta=np.degrees(np.arctan2(r[0][1]-l[0][1],r[0][0]-l[0][0]))
    flat=yaw(p-[cx,sh,cz],delta)
    torso=np.column_stack(((x+mid*(flat[:,0]-x))*scale,
                         H+(y-hip)*((S-H)/(sh-hip)),(z+mid*(flat[:,2]-z))*scale))
    head=yaw(p-centre,-origin[i][2])
    ex,ey=(marks[0]+marks[2])/2,(marks[1]+marks[3])/2
    headCentre=np.array([-(ex-137.5)*24.6/275,eyes+(ey-137.5)*24.6/275,0.])
    head+=headCentre
    faceBlend=smooth(sh-1,sh+11,y)*smooth(19,9,abs(x-centre[0]))
    torso=mix(torso,head,faceBlend)
    joints=np.zeros((len(p),15))
    chest=smooth(H-2,S-13,y-hip+H)
    neck=smooth(sh+1,sh+13,y)
    joints[:,0]=w[:,0]*(1-chest)
    joints[:,1]=w[:,0]*chest*(1-neck)
    joints[:,2]=w[:,0]*neck
    q=torso*w[:,:1]
    shoulders=[]
    for side,(shoulder,el,wr,rad),knee,j in zip([-1,1],(l,r),(k1,k2),range(2)):
        kx,kz,ax,ay,az=knee
        ankle=np.array([ax,ay,az])
        bx=side*9.3
        leg=w[:,1+j]
        dy=np.interp(y,[ay,.55*hip,hip],[A,K,H])
        dx=x+bx-np.interp(y,[ay,.55*hip,hip],[ax,kx,bx])
        dz=z-np.interp(y,[ay,.55*hip,hip],[az,kz,0])
        adjusted=relax_foot(p,leg>.6,ankle)
        adjusted[:,0]+=bx
        legPos=mix(np.column_stack((dx,dy,dz)),adjusted,smooth(ay+15,ay+2,y))
        legPos=mix(legPos,torso,smooth(hip-19,hip+2,y))
        q+=leg[:,None]*legPos
        foot=smooth(A+6,A-3,legPos[:,1])
        bend=smooth(K+8,K-8,legPos[:,1])
        joints[:,9+3*j:12+3*j]=np.column_stack((1-bend,bend-foot,foot))*leg[:,None]
        # Arms have a slight rest angle so wrists clear winter coats.
        sx=side*(18.5 if pilot else max(16.4,abs(shoulder[0])*.91+1))
        shoulders.append(sx)
        xx=np.interp(y,[wr[1],el[1],sh],[wr[0],el[0],shoulder[0]])
        zz=np.interp(y,[wr[1],el[1],sh],[wr[2],el[2],shoulder[1]])
        armY=np.interp(y,[wr[1]-22,wr[1],el[1],sh,sh+12],[W-22,W,E,S,S+12])
        armPos=np.column_stack((x-xx+sx+side*smooth(S,W,armY)*(1 if pilot else 4),armY,z-zz))
        cap=smooth(sh-19,sh+3,y)
        armPos=mix(armPos,torso,cap)
        arm=w[:,3+j]
        q+=arm[:,None]*armPos
        hand=smooth(W+4,W-3,armY)
        bend=smooth(E+6,E-6,armY)
        joints[:,3+3*j:6+3*j]=np.column_stack((1-bend,bend-hand,hand))*arm[:,None]
    # Smooth the displacement field around joints without smoothing the scan.
    dis=q-p
    amount=.68*(1-faceBlend)*smooth(23,40,y)
    for _ in range(5):
        dis=mix(dis,adj@dis,amount)
    q=p+dis
    # Shared shoulder vertices can have different labels. Reconcile their
    # positions and skin weights above the cut, including after smoothing.
    # Waist labels only separate torso and legs for computing weights.
    # Keep those surfaces stitched all the way down to the crotch.
    has_arm=np.zeros(len(initial))
    np.maximum.at(has_arm,source,w[:,3:].sum(1))
    weld=np.where(has_arm[source]>.01,smooth(sh-27,sh-13,y),smooth(hip-19,hip-9,y))
    def join(data):
        total=np.zeros((len(initial),data.shape[1]))
        np.add.at(total,source,data)
        avg=total[source]/np.bincount(source)[source,None]
        return mix(data,avg,weld)
    q=join(q)
    joints=join(joints)
    # Trousers photographed with the thighs touching have no inner
    # surface. Open a small gap for independent leg swing.
    for j,sign in enumerate((-1,1)):
        xj=sign*q[:,0]
        strength=joints[:,9+3*j:12+3*j].sum(1)*smooth(H-8,H-24,q[:,1])*smooth(K-4,K+9,q[:,1])
        q[:,0]+=sign*np.maximum(.65-xj,0)*strength
    # When fabric meets fabric the photographed ridge has no reverse
    # side. Round each separated lip towards its own surface, without
    # smoothing the rest of the garment or softening its folds.
    seam=(np.bincount(source)[source]>1).astype(float)
    fade=smooth(hip-7,hip-23,y)
    strength=(.65*seam+.25*(adj@seam))*fade
    for _ in range(6):
        q=mix(q,adj@q,strength)
    q[:,1]=np.maximum(0,q[:,1])
    t=faces
    # Use the same axes as the pilot and orient the triangles outwards.
    q*=np.array([-.01,.01,-.01])
    normals=np.zeros_like(q)
    a,b,c=q[t].transpose(1,0,2)
    n=np.cross(b-a,c-a)
    if np.sum(n*a)<0:
        n=-n
        flip=True
    else: flip=False
    for j in range(3):np.add.at(normals,t[:,j],n)
    normals/=np.maximum(1e-8,np.linalg.norm(normals,axis=1,keepdims=True))
    ids=np.argsort(-joints,axis=1)[:,:4]
    skin=np.take_along_axis(joints,ids,axis=1)
    skin=np.rint(skin/skin.sum(1,keepdims=True)*255)
    skin[:,0]+=255-skin.sum(1)
    original=src['idx']
    keys,ids2=np.unique((original.astype(np.int64)*len(p)+t).ravel(),return_inverse=True)
    remap=keys%len(p)
    uv=src['uv'][keys//len(p)]
    indices=ids2.reshape(-1,3)
    # Skin the unseen undersides left by separation. Each open edge extends
    # into its own limb, with the boundary's UV and joint weights.
    edges=np.stack((indices.ravel(),indices[:,[1,2,0]].ravel()),axis=1)
    pairs=remap[edges]
    _,inv,counts=np.unique(np.sort(pairs,axis=1),axis=0,return_inverse=True,return_counts=True)
    # The source also contains tiny open curls above the hairline. Do
    # not extend those free edges or already-joined shoulder vertices.
    gap=(counts[inv]==1)&(weld[pairs].min(1)<.999)
    edges=edges[gap]
    boundary,emap=np.unique(edges.ravel(),return_inverse=True)
    a,b=edges.T
    c,d=emap.reshape(-1,2).T+len(remap)
    closing=np.vstack((np.column_stack((b,a,c)),np.column_stack((b,c,d))))
    indices=np.vstack((indices,closing))
    srcidx=remap[boundary]
    inside=q[srcidx].copy()
    for j in (0,1):
        hand=joints[srcidx,3+3*j:6+3*j].sum(1)>.5
        leg=joints[srcidx,9+3*j:12+3*j].sum(1)>.5
        # The captured legs can overlap. Route the infill towards the
        # assigned bone even if a seam vertex crosses the centreline.
        sign=1 if j==0 else -1
        inside[hand,0]=sign*(abs(shoulders[j])*.01+.026)
        inside[leg,0]=sign*.093
    trunk=joints[srcidx,:3].sum(1)>=.5
    inside[trunk,0]*=.68
    inside[:,2]*=.18
    inside=mix(q[srcidx],inside,smooth(sh-14,sh-27,y[srcidx]))
    remap=np.r_[remap,np.arange(len(q),len(q)+len(srcidx))]
    q=np.vstack((q,inside))
    normals=np.vstack((normals,normals[srcidx]))
    skin=np.vstack((skin,skin[srcidx]))
    ids=np.vstack((ids,ids[srcidx]))
    # Reserve the first U value for interior vertices. Their inherited
    # texture would otherwise stretch a single texel across the seam.
    uv[:,0]=np.maximum(uv[:,0],1/65535)
    lip=uv[boundary]
    lip[:,0]=0
    uv=np.vstack((uv,lip))
    if flip:indices=indices[:,[0,2,1]]
    assert len(remap)<65536 and np.all(np.isfinite(q)) and q[:,1].max()<2
    meta=[*headCentre*.01,*np.array(shoulders)*.01,*marks]
    # Structure of arrays for direct GPU upload. A two metre signed range
    # gives ~61 micrometres per quantization step, also at the lips.
    # Retain the original vertex colour for a few occluded areas where
    # the source camera texture picked up the neighbouring garment.
    colour=src['colour'][source]
    colour=np.vstack((colour,colour[srcidx]))
    parts=[struct.pack('<4sII12f',b'HSR2',len(remap),indices.size,*meta)]
    for v,dtype in [(q[remap]*16383.5,'<i2'),(uv*65535,'<u2'),(normals[remap]*127,'i1'),(ids[remap],'u1'),(skin[remap],'u1'),(colour[remap]*255,'u1')]:
        raw=np.rint(v).astype(dtype).tobytes()
        parts.append(raw+b'\0'*(-len(raw)%4))
    parts.append(indices.astype('<u2').tobytes())
    return b''.join(parts)

if __name__=='__main__':
    tmp=Path(sys.argv[1])
    target=Path("public/earth/cast")
    target.mkdir(exist_ok=True,parents=True)
    for i in range(len(names)):
        raw=create(tmp,i)
        print(names[i],len(raw))
        (target/f"{i}.bin").write_bytes(raw)
        for label in ('cloth','face'):
            name=f'{i}-{label}.webp'
            shutil.copyfile(tmp/name,target/name)
