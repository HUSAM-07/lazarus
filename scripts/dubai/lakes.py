"""Export OSM lake outlines, rounded and simplified in the projected coordinate system."""
import json,sys
from shapely import Polygon
from projection import project
polys={}
for row in open(sys.argv[1]):
    k,v,t,p=json.loads(row)
    name=t.get('name:en')
    if name not in ('Almas West Lake','Lake Allure','Almas East Lake') or k not in ('natural','water'): continue
    poly=Polygon([tuple(c/2 for c in project(a)) for a in p]).simplify(2.5)
    print(name,poly.bounds,poly.area)
    polys[name]=list(poly.exterior.coords)[:-1]
with open(sys.argv[2],'w') as f:
    json.dump(polys,f,separators=(',',':'))
