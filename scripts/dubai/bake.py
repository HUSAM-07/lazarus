"""Compact the OSM way extract into the game's coastal coordinate frame.
See docs/earth/dubai-atlas.md. Run on the output of collect.py.
Only geometric data and public street names go into the client.
"""
import json, math, re, struct, sys
from shapely import LineString

from projection import project

widths={'motorway':78,'trunk':73,'primary':63,'secondary':54,'tertiary':47,'unclassified':37,'residential':33,'service':22,'living_street':28,'pedestrian':25,'track':22,'busway':31}
def number(value):
    digits=re.match(r'^(\d+(?:\.\d+)?)',value)
    return float(digits[1]) if digits else 0

names={'':0}
roads=[]; blocks=[]
# The existing coast, islands and specialty sets occupy their own precise meshes.
def inside(x,z):
    return -1700<x<12400 and -12500<z<15200
for row in open(sys.argv[1]):
    k,v,tags,p=json.loads(row)
    if len(p)<2 or k not in ('building','highway'): continue
    lon,lat=p[0]
    if lon>55.53 or lat>25.325: continue
    if k=='highway':
        base=v.removesuffix('_link')
        if base not in widths or tags.get('tunnel')=='yes' or tags.get('access') in ('no','private'):continue
        if v=='service' and tags.get('service') in ('driveway','parking_aisle','drive-through'):continue
        w=31 if v!=base else widths[base]
        if w>=40: w=max(31,min(108,round(number(tags.get('lanes','0'))*14+6))) if 'lanes' in tags else w
        coords=[project(a) for a in p]
        if len(coords)>2: coords=LineString(coords).simplify(1.55,preserve_topology=False).coords
        name=tags.get('name:en',tags.get('name',tags.get('ref','')))
        for a,b in zip(coords,coords[1:]):
            x,z=(a[0]+b[0])/4,(a[1]+b[1])/4
            if not inside(x,z) or not inside(a[0]/2,a[1]/2) or not inside(b[0]/2,b[1]/2):continue
            if math.dist(a,b)<1.7:continue
            roads.append((*a,*b,w, int(base in ('motorway','trunk','primary')),names.setdefault(name,len(names))))
    elif len(p)>3 and v not in ('roof','carport','construction','shed','garage','garages','ruins','greenhouse','no'):
        if not inside(*(i/2 for i in project(p[0]))):continue
        # Longest surveyed wall gives a stable local frame, unlike a bounding
        # box aligned to north. Area reduction keeps L-shaped lots off roads.
        q=[project(a) for a in p]
        dx,dz=max(((b[0]-a[0],b[1]-a[1]) for a,b in zip(q,q[1:])),key=lambda ab:ab[0]**2+ab[1]**2)
        angle=round(math.atan2(-dz,dx)*128/math.pi)%256
        c,s=math.cos(angle*math.pi/128),math.sin(angle*math.pi/128)
        a=[x*c-z*s for x,z in q]; b=[z*c+x*s for x,z in q]
        u,w=(min(a)+max(a))/2,(min(b)+max(b))/2
        x,z=round(c*u+s*w),round(c*w-s*u)
        width,depth=(max(a)-min(a))*.5,(max(b)-min(b))*.5
        if min(width,depth)<2.5 or max(width,depth)>173 or not inside(x/2,z/2):continue
        area=abs(sum(l[0]*r[1]-l[1]*r[0] for l,r in zip(q,q[1:])))/8
        if area<10:continue
        factor=min(.935,math.sqrt(area/(width*depth))*.98)
        h=number(tags.get('height','')) or number(tags.get('building:levels',''))*3.3
        seed=(x*1453+z*131)%251
        if not h:
            h=(4+seed%3*3 if v in ('villa','house','residential','detached') else 6+seed%4*3)
            if v in ('apartments','hotel','office','commercial') and area>180:h=15+seed%8*4
            # A small pavilion or maintenance hut gets one storey. Keep
            # explicit heights and surveyed level counts wherever available.
            if area<32 and v not in ('apartments','hotel','office','commercial'):
                # Classify by the uncompressed surveyed area in square metres.
                ll=[((u-lon)*100780,(w-lat)*110780) for u,w in p]
                actual=abs(sum(a[0]*b[1]-a[1]*b[0] for a,b in zip(ll,ll[1:])))*.5
                if actual<70: h=3.5
                elif actual<115: h=min(7,h)
            if 6450<z/2<7560 and -610<x/2<460 and area>350:h=max(h,53+seed%111)
        blocks.append((x,z,max(1,round(width*factor*4)),max(1,round(depth*factor*4)),min(500,round(h)),angle,seed))
labels=json.dumps(list(names),ensure_ascii=False,separators=(',',':')).encode()
with open(sys.argv[2],'wb') as out:
    out.write(struct.pack('<IIII',0x31425844,len(roads),len(blocks),len(labels)))
    for r in roads: out.write(struct.pack('<hhhhBBH',*map(int,r)))
    for b in blocks:out.write(struct.pack('<hhHHHBB',*b))
    out.write(labels)
print('OSM segments',len(roads),'buildings',len(blocks),'labels',len(names))
