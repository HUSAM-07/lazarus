"""Extract urban Dubai ways from Geofabrik gcc-states-latest.osm.pbf without network access."""
import sys,osmium,json
from collections import Counter
counts=Counter()
f=osmium.FileProcessor(sys.argv[1],osmium.osm.NODE|osmium.osm.WAY).with_locations('flex_mem')
f=f.with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter("highway","building","natural","water","landuse","leisure","aeroway"))
with open(sys.argv[2],"w") as out:
    for w in f:
        if len(w.nodes)<2 or not w.nodes[0].location.valid():continue
        a=w.nodes[0]
        if not (54.925<a.lon<55.56 and 24.86<a.lat<25.36): continue
        key=next((k for k in ['building','highway','water','natural','landuse','leisure','aeroway'] if k in w.tags),None)
        if not key:continue
        counts[key]+=1
        tags={k:w.tags[k] for k in ['height','building:levels','name:en','name','bridge','tunnel','layer','lanes','ref','access','oneway','service'] if k in w.tags}
        out.write(json.dumps([key,w.tags[key],tags,[(n.lon,n.lat) for n in w.nodes if n.location.valid()]],separators=(',',':'))+'\n')
print(counts)
