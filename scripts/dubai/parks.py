"""Bake Dubai park outlines and public footways from a local Geofabrik GCC extract (ODbL 1.0)."""
import json
import sys
from collections import Counter

import osmium
from shapely import GeometryCollection, LineString, Polygon, STRtree, box, make_valid, union_all
from shapely.geometry import shape
from shapely.ops import transform

from projection import project

PARKS = {"park", "garden", "dog_park", "recreation_ground", "village_green"}
PATHS = {"footway", "path", "pedestrian", "cycleway", "steps", "track", "bridleway"}
MOTOR = {"motorway": 23, "trunk": 15, "primary": 11, "secondary": 9, "tertiary": 7,
         "unclassified": 5, "residential": 4.7, "living_street": 3.3, "service": 2.7,
         "motorway_link": 9, "trunk_link": 8, "primary_link": 6, "secondary_link": 5}
CLIP = box(-3100, -12800, 12400, 12000)


def components(g, kind):
    if g.geom_type == kind:
        if not g.is_empty:
            yield g
    elif hasattr(g, "geoms"):
        for p in g.geoms:
            yield from components(p, kind)


def region(x, y):
    return 54.92 < x < 55.54 and 24.89 < y < 25.36


def to_game(x, y):
    if hasattr(x, "__len__"):
        items = [project(p) for p in zip(x, y)]
        return [p[0] / 2 for p in items], [p[1] / 2 for p in items]
    u, v = project((x, y))
    return u / 2, v / 2


def points(line):
    packed = []
    for x, z in line:
        pair = [round(x * 2), round(z * 2)]
        if pair != packed[-2:]:
            packed.extend(pair)
    return packed


def tags(t):
    return t.get("leisure") or t.get("landuse") or ""


def collect(file):
    parks, roads, paths, widths = [], [], [], []
    factory = osmium.geom.GeoJSONFactory()
    data = osmium.FileProcessor(file).with_locations().with_areas()
    data = data.with_filter(osmium.filter.KeyFilter("leisure", "landuse", "highway"))
    for item in data:
        if item.is_area():
            use = tags(item.tags)
            if use not in PARKS:
                continue
            try:
                outer = next(iter(item.outer_rings()))
                p = next(iter(outer)).location
                if not p.valid() or not region(p.lon, p.lat):
                    continue
                geom = transform(to_game, shape(json.loads(factory.create_multipolygon(item))))
                if not geom.is_valid:
                    geom = make_valid(geom)
                geom = geom.intersection(CLIP)
            except (ValueError, RuntimeError, StopIteration):
                continue
            if geom.area < 90:
                continue
            title = item.tags.get("name:en") or item.tags.get("name") or ""
            ar = item.tags.get("name:ar") or ""
            if ar == title:
                ar = ""
            parks.append((geom, title, ar, use, item.id))
        elif item.is_way():
            road = item.tags.get("highway", "")
            if road not in MOTOR and road not in PATHS or len(item.nodes) < 2:
                continue
            a = item.nodes[0].location
            if not a.valid() or not region(a.lon, a.lat):
                continue
            if item.tags.get("tunnel") in {"yes", "building_passage"}:
                continue
            coords = [to_game(n.lon, n.lat) for n in item.nodes if n.location.valid()]
            if len(coords) < 2:
                continue
            line = LineString(coords)
            if line.length < 1 or not line.intersects(CLIP):
                continue
            if road in MOTOR:
                if item.tags.get("bridge") not in {"yes", "viaduct"}:
                    roads.append(line.buffer(MOTOR[road], cap_style="flat", join_style="round", quad_segs=2))
            elif item.tags.get("access") not in {"private", "no"} and item.tags.get("foot") != "no":
                paths.append(line)
                widths.append(3.4 if road == "pedestrian" else 2.25 if road in {"cycleway", "track"} else 1.55 if road == "footway" else 1.18)
    return parks, roads, paths, widths


def bake(source, output):
    parks, roads, paths, widths = collect(source)
    roads_index, paths_index = STRtree(roads), STRtree(paths)
    parks.sort(key=lambda p: (-bool(p[1]), -p[0].area, p[4]))
    coverage = STRtree([p[0] for p in parks])
    result, kept = [], set()
    counts = Counter()
    for i, (raw, name, ar, use, identifier) in enumerate(parks):
        for p in coverage.query(raw, predicate="intersects"):
            if p in kept and (not name or name == parks[p][1]) and raw.intersection(parks[p][0]).area >= raw.area * .84:
                break
        else:
            roads_here = roads_index.query(raw, predicate="intersects")
            clear = raw.difference(union_all([roads[j] for j in roads_here])) if len(roads_here) else raw
            polys = [g for g in components(clear.simplify(1.18), "Polygon") if 49 <= g.area]
            if not polys:
                continue
            region = union_all(polys)
            links = []
            for q in sorted(paths_index.query(region, predicate="intersects")):
                cut = paths[q].intersection(region)
                for l in components(cut, "LineString"):
                    if l.length >= 2.8:
                        links.append([round(widths[q] * 10), points(l.simplify(.40).coords)])
            centre = max(polys, key=lambda g: g.area).representative_point()
            outline = [[points(g.exterior.coords[:-1]), *[points(h.coords[:-1]) for h in g.interiors]] for g in polys]
            result.append([identifier, name, ar, use, *points([(centre.x, centre.y)]), outline, links])
            kept.add(i)
            counts["parks"] += 1
            counts["named"] += bool(name)
            counts["mapped paths"] += len(links)
    with open(output, "w", encoding="utf-8") as f:
        json.dump({"version": 1, "parks": result}, f, separators=(",", ":"), ensure_ascii=False)
    print(dict(counts))
    for x in sorted(result, key=lambda p: len(p[7]), reverse=True)[:22]:
        if x[1]:
            print(x[1], x[4] / 2, x[5] / 2, len(x[7]))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: parks.py GCC.osm.pbf public/earth/dubai-parks.json")
    bake(sys.argv[1], sys.argv[2])
