"""Compact landscape and island outlines from the same clipped OSM ways."""
import json,sys,struct
from shapely import Polygon
from projection import project

cover=[]
islands=[]
for row in open(sys.argv[1]):
    k,v,t,p=json.loads(row)
    if k in ("building","highway") or len(p)<4 or p[0]!=p[-1]:continue
    if v=="coastline":category=-1
    elif v in ("forest","wood","orchard","park","grass","garden","grassland","golf_course","pitch","meadow","scrub","recreation_ground"):category=1 if v in ("golf_course","park","forest","wood") else 2
    elif v in ("residential","commercial","industrial","retail","construction","school","hospital","university","parking"):category=3 if v=="residential" else 4
    else:continue
    g=Polygon([(x/2,z/2) for x,z in map(project,p)])
    if g.area<250:continue
    x,z=g.centroid.coords[0]
    if category==-1:
        if x> -3620 or not 50<z<3580:continue
        g=g.buffer(0).simplify(3)
        if g.geom_type!="Polygon" or g.is_empty:continue
        islands.append([[round(a),round(b)] for a,b in list(g.exterior.coords)[:-1]])
    elif -1800<x<12500 and -13400<z<15200:
        points=[(round(a),round(b)) for a,b in list(g.simplify(3).exterior.coords)[:-1]]
        if len(points)>2:cover.append((category,points))
with open(sys.argv[2],'w') as f:json.dump(islands,f,separators=(',',':'))
with open(sys.argv[3],'wb') as f:
    for category,points in sorted(cover,reverse=True):
        f.write(struct.pack('<HH',category,len(points)))
        for a,b in points:f.write(struct.pack('<hh',a,b))
print(len(cover),'districts and green spaces,',len(islands),'offshore islets')
