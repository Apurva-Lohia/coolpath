"""Run from the CoolPath repository root with its requirements installed.
Uses the archived graph and City of Sydney tree snapshot. Never drops tables.
"""
import os, sys, json, getpass, subprocess, threading, webbrowser, time
from pathlib import Path
root = Path.cwd()
if not all((root/p).is_file() for p in ['backend/app.py','data/graph.json','data/trees.json','dist/index.html']):
    sys.exit('Open PowerShell in the cloned CoolPath folder containing backend, data and dist.')
sys.path.insert(0,str(root))
import geopandas as gpd
import shapely as sh
import numpy as np
import networkx as nx
from sqlalchemy import text
from backend.routing import road_graph, nearest, solve
from backend.places import PLACES
from backend.config import engine

def build():
    raw=json.loads((root/'data/graph.json').read_text(encoding='utf-8-sig'))
    trees=json.loads((root/'data/trees.json').read_text(encoding='utf-8-sig'))
    edges=raw['edges']
    if (len(raw['nodes']),len(edges),len(trees))!=(6315,7206,10845):
        sys.exit('Unexpected data snapshot. Stopping before making changes.')
    print('Recomputing 5 m corridor overlap with archived tree crowns...')
    lines=gpd.GeoSeries([sh.LineString([(lon,lat) for lat,lon in e['geometry']]) for e in edges],crs=4326)
    points=gpd.GeoSeries([sh.Point(t['lon'],t['lat']) for t in trees],crs=4326)
    crowns=points.to_crs(7856).buffer(np.array([t['radius'] for t in trees])).to_numpy()
    index=sh.STRtree(crowns)
    rows=[]
    for e,line,area in zip(edges,lines,lines.to_crs(7856).buffer(5)):
        # Union only nearby crowns so overlapping trees count once.
        candidates=index.query(area,predicate='intersects')
        pct=0.0
        if len(candidates):
            pct=100*area.intersection(sh.union_all(crowns[candidates])).area/area.area
        if not np.isfinite(pct) or not 0<=pct<=100.000001:
            raise ValueError('Invalid canopy measurement')
        u,v=int(e['u']),int(e['v'])
        for a,b,geom in [(u,v,line),(v,u,sh.reverse(line))]:
            rows.append(dict(u=a,v=b,key=0,length=float(e['length']),name=e['name'],
                highway=e['highway'],osm_way=int(e['osm_way']),shade_pct=min(100.,pct),geometry=geom))
    return gpd.GeoDataFrame(rows,crs=4326)

def verify(df):
    g=road_graph(df)
    if (len(g),g.number_of_edges())!=(6315,14412) or not nx.is_strongly_connected(g):
        raise ValueError('Unexpected graph size or connectivity')
    for i,j in [(2,4),(0,1)]:
        try:
            a,b=[nearest(g,p['lat'],p['lon'])[0] for p in (PLACES[i],PLACES[j])]
        except ValueError:
            if i==2: raise
            print('Redfern/Eastern Avenue outside snap range. Try Gate 3 and Abercrombie.')
            continue
        for k in [0,2]:
            r=solve(g,a,b,k)
            print(PLACES[i]['name'],'to',PLACES[j]['name'], 'preference',k,round(r['distance']),'m',round(100*r['canopyFraction'],1),'% canopy')
    print('Verified 6,315 nodes and 14,412 directed edges.')

TAG='CoolPath reconstructed v1 from data/graph.json and data/trees.json'
def restore(db):
    with db.begin() as c:
        c.execute(text('SET LOCAL search_path TO public'))
        c.execute(text('SELECT PostGIS_Version()'))
        found=dict(c.execute(text("""SELECT relname,obj_description(oid,'pg_class')
        FROM pg_class WHERE relnamespace='public'::regnamespace AND
        relname IN ('weighted_streets','darlington_streets')""")).all())
        if found:
            if len(found)!=2 or any(tag!=TAG for tag in found.values()):
                sys.exit('Existing CoolPath tables detected. Nothing overwritten.')
            print('Existing reconstructed tables found. Verifying...')
        else:
            df=build()
            verify(df)
            df.to_postgis('weighted_streets',c,schema='public',index=False,if_exists='fail',chunksize=1000)
            c.execute(text('ALTER TABLE public.weighted_streets ADD PRIMARY KEY (u,v,key)'))
            c.execute(text('''CREATE TABLE public.darlington_streets AS
                SELECT u,v,key,length,name,highway,osm_way,geometry FROM public.weighted_streets'''))
            for table in ['weighted_streets','darlington_streets']:
                c.exec_driver_sql(f"COMMENT ON TABLE public.{table} IS '{TAG}'")
        for table in ['weighted_streets','darlington_streets']:
            if c.exec_driver_sql('SELECT count(*) FROM public.'+table).scalar_one()!=14412:
                raise ValueError('Row count mismatch')
        verify(gpd.read_postgis('SELECT * FROM public.weighted_streets',c,geom_col='geometry'))
    print('Database ready.')

def serve():
    import uvicorn
    import backend.app as site
    from fastapi.responses import Response
    # Correct the legacy source labels without editing tracked project files.
    old=site.network_display
    def display(*args):
        d=old(*args)
        d['source']=TAG
        return d
    site.network_display=display
    js=(root/'dist/app.mjs').read_text(encoding='utf-8').replace('using the original tree inventory','using the archived tree subset and reconstructed walking graph')
    def script():
        return Response(js,media_type='text/javascript')
    for route in site.app.routes:
        if route.path=='/app.mjs': route.dependant.call=script
    def launch():
        from urllib.request import urlopen
        for _ in range(40):
            try:
                with urlopen('http://127.0.0.1:8765/api/health',timeout=5) as res:
                    if json.load(res).get('edges')==14412:
                        webbrowser.open('http://127.0.0.1:8765/')
                        return
            except OSError: pass
            time.sleep(.5)
    threading.Thread(target=launch,daemon=True).start()
    uvicorn.run(site.app,host='127.0.0.1',port=8765)

if __name__=='__main__':
    if '--offline-test' in sys.argv:
        verify(build())
        sys.exit()
    if '--no-docker' not in sys.argv:
        subprocess.run(['docker','start','coolpath_db'],check=True)
        for _ in range(30):
            if subprocess.run(['docker','exec','coolpath_db','pg_isready','-U','apurva','-d','sydney_spatial_db'],capture_output=True).returncode==0: break
            time.sleep(1)
        else: sys.exit('Postgres not ready. Check docker logs coolpath_db.')
    os.environ.pop('DATABASE_URL',None)
    os.environ.update(PGHOST='127.0.0.1',PGPORT='5433',PGUSER='apurva',PGDATABASE='sydney_spatial_db',
                      PGPASSWORD=getpass.getpass('Local CoolPath database password (hidden): '))
    db=engine()
    restore(db)
    db.dispose()
    serve()
