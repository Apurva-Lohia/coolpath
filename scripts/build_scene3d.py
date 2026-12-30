"""Build the 3D Darlington scene: dist/3d/scene.json.

    pip install pyarrow numpy scipy shapely pillow
    python scripts/build_scene3d.py [--trees another_inventory.geojson]

Reads data/graph.json (this project) and downloads open data:
  Overture Maps   building outlines, floors, roads, rail, parks, campus trees (mostly OpenStreetMap)
  City of Sydney  trees with their height and crown width, and street lights
  NSW 5 m DEM     ground height without buildings and trees (NSW Spatial Services)

What is measured and what is estimated is recorded for every object, because shade depends on height:
  buildings  "s": 0 = height in the map, 1 = floors x 3.2 m, 2 = guessed from the kind of building
  trees      "s": 0 = height in the council inventory, 2 = guessed from the crown width
  cars       all made up: parked along the kerb so that the streets do not look empty
"""
from __future__ import annotations
import argparse
import io
import json
import math
import random
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
import shapely
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
RELEASE = "2026-12-16.0"
WEST, EAST, SOUTH, NORTH = 151.1792, 151.2063, -33.9006, -33.8816
LAT0, LON0 = -33.891, 151.1928
MY = 111132.954 - 559.822 * math.cos(2 * math.radians(LAT0)) + 1.175 * math.cos(4 * math.radians(LAT0))
MX = 111412.84 * math.cos(math.radians(LAT0)) - 93.5 * math.cos(3 * math.radians(LAT0))
FLOOR = 3.2
GUESS = {"house": 6.0, "terrace": 7.5, "semidetached_house": 6.0, "detached": 6.0, "residential": 7.5, "apartments": 12.0,
         "university": 13.0, "commercial": 9.0, "office": 13.0, "retail": 7.0, "school": 8.0, "industrial": 8.0,
         "warehouse": 8.0, "church": 11.0, "dormitory": 14.0, "hospital": 14.0, "train_station": 6.0, "roof": 4.0,
         "shelter": 3.0, "service": 3.2, "shed": 2.6, "garage": 3.0, "garages": 3.0, "carport": 2.8, "toilets": 3.2, "kiosk": 3.0}
OPEN = {"roof", "carport", "shelter"}          # a roof on posts: you can walk under it, and low sun gets in
WIDTH = {"motorway": 11, "trunk": 11, "primary": 11, "secondary": 11, "tertiary": 11, "residential": 8, "unclassified": 8,
         "living_street": 6, "service": 4, "track": 3, "unknown": 4}
FOOT = {"footway", "path", "steps", "cycleway", "pedestrian"}


def to_xy(lonlat):
    p = np.asarray(lonlat, float)
    return np.c_[(p[:, 0] - LON0) * MX, (p[:, 1] - LAT0) * MY]


def ints(xy):
    """Metres -> a flat list of whole decimetres."""
    return np.round(np.asarray(xy)[:, :2] * 10).astype(int).ravel().tolist()


def overture(cache: Path, theme: str, kind: str):
    import pyarrow.compute as pc
    import pyarrow.dataset as ds
    import pyarrow.fs as fs
    import pyarrow.parquet as pq
    p = cache / f"{kind}.parquet"
    if not p.exists():
        cache.mkdir(parents=True, exist_ok=True)
        d = ds.dataset(f"overturemaps-us-west-2/release/{RELEASE}/theme={theme}/type={kind}/", format="parquet",
                       filesystem=fs.S3FileSystem(anonymous=True, region="us-west-2"))
        box = lambda k: pc.field("bbox", k)
        pq.write_table(d.to_table(filter=(box("xmin") < EAST) & (box("xmax") > WEST) & (box("ymin") < NORTH) & (box("ymax") > SOUTH)), p)
    rows = pq.read_table(p).to_pylist()
    for r in rows:
        r["geom"] = shapely.transform(shapely.from_wkb(r["geometry"]), to_xy)
        r["name"] = (r.get("names") or {}).get("primary")
    return rows


def council(layer: str, fields: str):
    """Points from the City of Sydney open data service (CC BY 4.0)."""
    p = CACHE / f"council_{layer}.json"
    if not p.exists():
        rows = []
        while True:
            q = {"where": "1=1", "geometry": f"{WEST},{SOUTH},{EAST},{NORTH}", "geometryType": "esriGeometryEnvelope", "inSR": 4326, "outSR": 4326,
                 "outFields": fields, "orderByFields": "OBJECTID", "resultOffset": len(rows), "resultRecordCount": 2000, "f": "geojson"}
            url = f"https://services1.arcgis.com/cNVyNtjGVZybOQWZ/arcgis/rest/services/{layer}/FeatureServer/0/query?" + urllib.parse.urlencode(q)
            page = json.load(urllib.request.urlopen(url, timeout=60))["features"]
            rows += page
            if len(page) < 2000:
                break
        CACHE.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps({"features": rows}), encoding="utf-8")
    return p


def terrain(x0, y0, x1, y1, step=10.0):
    """Bare ground (no roofs or trees) on a step-metre grid, from the NSW 5 m elevation model."""
    from PIL import Image
    pad = 0.0006
    w, s, e, n = WEST - pad, SOUTH - pad, EAST + pad, NORTH + pad
    cols, rows = round((e - w) * MX / 5), round((n - s) * MY / 5)
    p = CACHE / "nsw_5m.tif"
    if not p.exists():
        q = {"bbox": f"{w},{s},{e},{n}", "bboxSR": 4326, "imageSR": 4326, "size": f"{cols},{rows}", "format": "tiff", "pixelType": "F32",
             "interpolation": "RSP_BilinearInterpolation", "f": "image"}
        url = "https://maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_5M_Elevation/ImageServer/exportImage?" + urllib.parse.urlencode(q)
        p.write_bytes(urllib.request.urlopen(url, timeout=90).read())
    h = np.asarray(Image.open(io.BytesIO(p.read_bytes()))).astype(float)
    assert h.shape == (rows, cols), h.shape
    h = ndimage.gaussian_filter(h, 0.8)
    xs, ys = np.arange(x0, x1 + step, step), np.arange(y0, y1 + step, step)
    X, Y = np.meshgrid(xs, ys, indexing="ij")
    col = (LON0 + X.ravel() / MX - w) / (e - w) * cols - 0.5
    row = (n - LAT0 - Y.ravel() / MY) / (n - s) * rows - 0.5
    g = ndimage.map_coordinates(h, [row, col], order=1, mode="nearest").reshape(X.shape)
    return {"x0": x0, "y0": y0, "step": step, "nx": len(xs), "ny": len(ys), "z": np.round(g * 100).astype(int).ravel().tolist()}


def polygons(g):
    return [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and p.area > 3]


def height_of(b):
    if b.get("height") and b["height"] > 2:
        return float(b["height"]), 0
    pitched = b.get("class") in ("house", "terrace", "semidetached_house", "detached")
    if b.get("num_floors"):
        return b["num_floors"] * FLOOR + (1.2 if pitched else 0.6), 1
    if b.get("class") in GUESS:
        return GUESS[b["class"]], 2
    a = b["geom"].area
    return (3.0 if a < 25 else 6.5 if a < 300 else 9.0), 2


def buildings():
    raw = [b for b in overture(CACHE, "buildings", "building") if not b["is_underground"]]
    parts = [p for p in overture(CACHE, "buildings", "building_part") if not p["is_underground"]]
    by_parent = {}
    for p in parts:
        by_parent.setdefault(p["building_id"], []).append(p)
    out = []

    def add(b, geom, h, s, low=0.0, name=None):
        for p in polygons(shapely.make_valid(geom.simplify(0.15))):
            p = shapely.geometry.polygon.orient(p)
            box = shapely.minimum_rotated_rectangle(p)
            tidy = p.area / max(box.area, 1) > 0.82 and not p.interiors
            homely = b.get("class") in ("house", "terrace", "semidetached_house", "detached", "residential", None)
            shape = b.get("roof_shape")
            pitched = tidy and h - low < 14 and p.area < 420 and (shape in ("gabled", "hipped") or (shape is None and homely and p.area > 28))
            o = {"p": [ints(r.coords[:-1]) for r in (p.exterior, *p.interiors)], "h": round(h, 1), "s": s}
            if low > 0:
                o["low"] = round(low, 1)
            if pitched:
                c = np.asarray(box.exterior.coords)
                a, d = c[1] - c[0], c[2] - c[1]
                if np.hypot(*a) < np.hypot(*d):
                    a, d = d, a
                m = c[:4].mean(0)
                o["roof"] = [round(float(v), 2) for v in (m[0], m[1], math.atan2(a[1], a[0]), np.hypot(*a) / 2, np.hypot(*d) / 2)]
            if name:
                o["n"] = name
            out.append(o)

    for b in raw:
        h, s = height_of(b)
        low = float(b.get("min_height") or 0) or (max(h - 0.5, 2.2) if b.get("class") in OPEN else 0.0)
        kids = by_parent.get(b["id"], [])
        rest = b["geom"]
        for k in kids:
            kh, ks = height_of(k) if (k.get("height") or k.get("num_floors")) else (h, s)
            klow = float(k.get("min_height") or 0) or (k.get("min_floor") or 0) * FLOOR
            if kh > klow + 0.3:
                add(k, k["geom"], kh, ks, klow)
        if kids:                                       # the parts replace the ground they cover
            rest = rest.difference(shapely.union_all([k["geom"].buffer(0.05) for k in kids]))
            rest = rest.buffer(-0.4).buffer(0.4)       # no slivers
        add(b, rest, h, s, low, b["name"])
    return out


def main():
    global CACHE
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--trees", help="use this City of Sydney tree GeoJSON instead of downloading today's")
    ap.add_argument("--cache", default=str(ROOT / "data" / "raw" / "overture"))
    ap.add_argument("--out", default=str(ROOT / "dist" / "3d" / "scene.json"))
    a = ap.parse_args()
    CACHE = Path(a.cache)
    graph = json.loads((ROOT / "data" / "graph.json").read_text(encoding="utf-8"))
    (x0, y0), (x1, y1) = to_xy([(WEST, SOUTH), (EAST, NORTH)]).round(1)

    # ---------- trees ----------
    trees, tree_src = [], {"inventory": 0, "with_real_height": 0, "map_only": 0}
    for f in json.loads(Path(a.trees or council("Trees", "TreeHeight,TreeCanopyNS")).read_text(encoding="utf-8"))["features"]:
        p = {k.lower(): v for k, v in (f.get("properties") or {}).items()}
        if not f.get("geometry"):
            continue
        lon, lat = f["geometry"]["coordinates"][:2]
        d = 4.0 if p.get("treecanopyns") is None else float(p["treecanopyns"])
        h = float(p.get("treeheight") or 0)
        if WEST < lon < EAST and SOUTH < lat < NORTH and 0 < d <= 80:
            trees.append((*to_xy([(lon, lat)])[0], d / 2, h if 1 < h < 60 else None))
    tree_src["inventory"] = len(trees)
    tree_src["with_real_height"] = sum(t[3] is not None for t in trees)
    index = shapely.STRtree(shapely.points([t[:2] for t in trees]))
    # the inventory only has street and park trees, so take campus and garden trees from the map
    for t in overture(CACHE, "base", "land"):
        if t["class"] == "tree" and t["geom"].geom_type == "Point":
            x, y = t["geom"].x, t["geom"].y
            near = index.query_nearest(t["geom"], return_distance=True)[1]
            if x0 < x < x1 and y0 < y < y1 and near[0] > 4:
                trees.append((x, y, 3.5, None))
                tree_src["map_only"] += 1
    rng = random.Random(7)
    out_trees = []
    for x, y, r, h in trees:
        r = min(max(r, 0.8), 14)
        guess = h is None
        h = min(max(3 + 0.95 * 2 * r, 3.5), 26) * rng.uniform(0.92, 1.08) if guess else h
        out_trees += [round(x * 10), round(y * 10), round(r * 10), round(h * 10), 2 if guess else 0]

    # ---------- streets, rail, parks ----------
    ways, park = [], []
    lines = []
    for s in overture(CACHE, "transportation", "segment"):
        flags = {v for r in (s["road_flags"] or []) + (s["rail_flags"] or []) for v in r["values"]}
        if flags & {"is_tunnel", "is_indoor"} or s["geom"].geom_type != "LineString":
            continue
        if any((r["value"] or 0) < 0 for r in s["level_rules"] or []):
            continue
        k = "rail" if s["subtype"] == "rail" else "foot" if s["class"] in FOOT else "road"
        w = 2.6 if k == "rail" else {"steps": 2, "pedestrian": 5}.get(s["class"], 2) if k == "foot" else WIDTH.get(s["class"], 6)
        street = k == "road" and s["class"] in ("trunk", "primary", "secondary", "tertiary", "residential", "unclassified")
        ways.append({"k": k, "w": w, **({"c": s["class"]} if street else {}), "p": ints(s["geom"].coords), **({"n": s["name"]} if s["name"] else {})})
        lines.append((k, s["class"], w, s["geom"]))
    for s in overture(CACHE, "base", "land_use"):
        green = s["class"] in ("park", "garden", "grass", "pitch", "playground", "recreation_ground", "nature_reserve", "grave_yard")
        paved = s["class"] in ("pedestrian",)
        if green or paved:
            for p in polygons(s["geom"]):
                if p.area < 4e5:
                    park.append({"k": "pitch" if s["class"] == "pitch" else "green" if green else "paved", "p": ints(p.exterior.coords[:-1])})
    for s in overture(CACHE, "base", "water"):
        if s["class"] in ("pond", "swimming_pool"):
            park += [{"k": "water", "p": ints(p.exterior.coords[:-1])} for p in polygons(s["geom"])]

    blds = buildings()
    foot = [shapely.Polygon(np.array(b["p"][0]).reshape(-1, 2) / 10) for b in blds]
    hit = shapely.STRtree(foot)

    # ---------- made-up parked cars ----------
    roads = [g for k, c, w, g in lines if k == "road"]
    road_tree, cars, spots = shapely.STRtree(roads), [], []
    for k, cls, w, g in lines:
        if k != "road" or cls not in ("residential", "living_street", "tertiary", "unclassified") or g.length < 24:
            continue
        for side in (-1, 1):
            d = 9.0
            while d < g.length - 9:
                p, q = g.interpolate(d - 1), g.interpolate(d + 1)
                ang = math.atan2(q.y - p.y, q.x - p.x)
                off = side * (w / 2 - 1.1)
                x, y = (p.x + q.x) / 2 - math.sin(ang) * off, (p.y + q.y) / 2 + math.cos(ang) * off
                d += 6.2
                if rng.random() < 0.45:
                    continue
                c, sn = math.cos(ang), math.sin(ang)
                car = shapely.Polygon([(x + u * c - v * sn, y + u * sn + v * c) for u, v in ((-2.2, -.9), (2.2, -.9), (2.2, .9), (-2.2, .9))])
                if len(hit.query(car, "intersects")) or any(roads[i] is not g for i in road_tree.query(car.buffer(1.5), "intersects")):
                    continue
                spots.append(car)
                cars.append([round(x * 10), round(y * 10), round((ang if side < 0 else ang + math.pi) * 100)])
    clash = shapely.STRtree(spots)
    cars = [c for i, c in enumerate(cars) if not any(j < i for j in clash.query(spots[i], "intersects"))]

    # ---------- street lights ----------
    lights = []
    carriage = [(g, w) for k, c, w, g in lines if k == "road"]
    for f in json.loads(council("Light_poles", "Height").read_text(encoding="utf-8"))["features"]:
        x, y = to_xy([f["geometry"]["coordinates"][:2]])[0]
        q = shapely.Point(x, y)
        g, w = carriage[road_tree.nearest(q)]
        c = g.interpolate(g.project(q))
        lights.append([round(x * 10), round(y * 10), round(math.atan2(c.y - y, c.x - x) * 100)])

    # ---------- the walking network, exactly as the 2D app has it ----------
    ids = {n["id"]: i for i, n in enumerate(graph["nodes"])}
    nodes = to_xy([(n["lon"], n["lat"]) for n in graph["nodes"]])
    names = sorted({e["name"] for e in graph["edges"] if e["name"]})
    edges = [[ids[e["u"]], ids[e["v"]], round(e["length"], 2), round(e["shade"], 3), names.index(e["name"]) if e["name"] else -1,
              ints(to_xy([(lon, lat) for lat, lon in e["geometry"]]))] for e in graph["edges"]]
    n_src = [sum(b["s"] == k for b in blds) for k in range(3)]
    scene = {
        "about": {"site": "Darlington, Sydney", "lat0": LAT0, "lon0": LON0, "mx": MX, "my": MY, "tz": "Australia/Sydney",
                  "bounds": [x0, y0, x1, y1], "overture": RELEASE,
                  "buildings": {"total": len(blds), "height_in_map": n_src[0], "from_floors": n_src[1], "guessed": n_src[2]},
                  "trees": tree_src, "cars": "made up"},
        "ground": terrain(x0, y0, x1, y1), "buildings": blds, "trees": out_trees, "cars": cars, "lights": lights, "ways": ways, "areas": park,
        "names": names, "nodes": ints(nodes), "edges": edges,
        "places": [{"name": p["name"], "xy": to_xy([(p["lon"], p["lat"])])[0].round(1).tolist()} for p in graph["places"]],
    }
    out = Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(scene, separators=(",", ":"), ensure_ascii=False, default=float), encoding="utf-8")
    print(json.dumps(scene["about"], indent=1, default=float), f"\ncars {len(cars)}, {out} {out.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
