# CoolPath — local FastAPI/PostGIS walking pilot

The original CoolPath folder contains the existing map UI, FastAPI backend, OSMnx topology, NetworkX A*, and GeoPandas/Shapely canopy processing. The existing database is `sydney_spatial_db` in Docker container `coolpath_db`, exposed at `127.0.0.1:5433`, with PostGIS 3.3.4. The separate PostgreSQL 17 installation is not used.

## Launch

With the existing Docker container running, open PowerShell and run:

```powershell
& "G:\My Drive\Downloads on Laptop\GeoAI projects\CoolPath\scripts\start-local.ps1"
```

Enter the database password privately at the masked prompt. The launcher defaults to database `sydney_spatial_db` and user `apurva`, checks schema read-only, then serves http://127.0.0.1:8765/. Keep the terminal open; Ctrl+C stops it. Passwords are held only in process memory/environment, not printed or written to files. Previous environment values are restored on exit.

If private PostgreSQL connection variables are already configured, `npm start` launches the same backend. No credentials are embedded in the edited ingestion/processing scripts. Do not send passwords in chat.

## Walk it in 3D

A miniature 3D Darlington (about 2.5 x 2.1 km, from Eveleigh to Victoria Park) that you can walk through, with the shade of buildings and trees at any date and time. It compares three routes: the shadiest one right now, the 2D canopy route, and the shortest.

```powershell
python scripts/serve_3d.py
```

This opens http://127.0.0.1:8100/3d/. It needs Python and a browser, but no database and no installs. When the 2D app is running, the same page is at http://127.0.0.1:8765/3d/, and the "Walk this trip in 3D" link carries your two places across.

Keys: **W A S D** walk, **drag** or **arrows** turn, **Shift** run, **C** see through your character's eyes, **V** view from above (then click to go somewhere). The small map is clickable too.

How it works (`dist/3d/engine.mjs`): NOAA sun equations for Sydney, daylight saving included. From points about every 4 m along each street, at head height, a ray goes toward the sun. A building stops it; a tree crown dims it by its thickness. The route cost has the same form as the 2D app, `length x (1 + preference x exposed share)`, but "exposed" means in the sun at that time instead of outside the canopy.

**What is measured and what is not.**

- Buildings: outlines are real, but most heights are not measured. 110 of 4,412 building pieces have a height in the map, 1,535 use the number of floors x 3.2 m, and 2,767 are guessed from the type of building.
- Trees: 8,965 have the position, height and crown width that the City of Sydney recorded. Another 1,031 come from OpenStreetMap (mostly campus) with a guessed size. Many private garden trees are missing.
- Ground: the NSW 5 m elevation model, without buildings and trees. Street lights: City of Sydney.
- People, traffic, the school bus, parked cars, colours, windows, doors, hedges and flowers are made up.
- Light through a crown falls by exp(-0.35 per metre), an assumption. Only direct sun is counted, not heat.

**How it looks.** Three choices in the panel:

- **Real photo** (default): the NSW Government's aerial photo (about 7 cm per pixel, January 2021) on the ground and roofs, loaded live from `maps.six.nsw.gov.au`, never stored here. Walls are still made up. Without internet you get the drawn town. The NSW catalogue lists this imagery as CC BY 3.0, but a 2022 Spatial Services document says CC BY-ND 4.0, so ask them before using it commercially.
- **Drawn**: the miniature painted from map data.
- **Google 3D**: the real buildings from Google's Photorealistic 3D Tiles, with your own key. In Google Cloud: turn on billing, enable the **Map Tiles API**, make a key limited to that API and to your address (`http://127.0.0.1:8100/*`), and set a daily limit of 30 root tile requests. Each time you open it counts as one load; 1,000 a month are free, then US$6 per 1,000 (checked December 2026). The key is kept only in your browser. It has been tested with a stand-in server, not yet with Google itself. Shade and routes never read Google's model, because its rules forbid extracting data from it.

The 3D page routes on `data/graph.json` (6,315 nodes) and its canopy scores, not on the smaller PostGIS tables, so its 2D route can differ from the one in the 2D app. Rebuild the scene with `python scripts/build_scene3d.py` (`pip install pyarrow numpy scipy shapely pillow`, needs internet). Extra data: Overture Maps 2026-12-16 (buildings and streets, ODbL, © OpenStreetMap contributors), City of Sydney trees and light poles (CC BY 4.0), ground heights © NSW Spatial Services. `neighbours.js`, `scenery.js` and `family.js` are copies from CoolPath 3D; `life.js` places them around you and mirrors them so that everyone keeps left. three.js is MIT, 3d-tiles-renderer (NASA-AMMOS) and the Draco decoder are Apache 2.0.

## Original data and topology

The original `darlington_streets` table contains 1,284 records. Original ingestion omitted OSM edge identifiers. `ingest_map.recover_topology` reconstructs the original walking graph offline from the retained place boundary and Overpass cache, following the pinned OSMnx 2.1.1 construction sequence. All 1,284 stored street geometries and lengths uniquely match the 434-node cached graph.

Recovered `u/v/key` are added only to the derived `weighted_streets` table. Routing retains distinct OSM node identities and original directed edges, including the bidirectional walking edges produced by OSMnx. It does not connect nearby or merely crossing streets.

`tree.py` applies the original calculation through `backend/canopy.py`:

1. Project roads and tree points to EPSG:7856.
2. Buffer every tree by `TreeCanopyNS.fillna(4) / 2` metres.
3. Buffer roads by 5 metres.
4. Union all tree crowns, then calculate exact Shapely intersection area divided by road-buffer area × 100.
5. Return geometries to EPSG:4326.

No tree filtering, radius cap, sampling, or changed corridor width is used. Canopy coverage is a static proxy, not live shade or a cooling guarantee.

Both original scripts now refuse to replace existing tables. `tree.py` creates `weighted_streets` only when absent; it does not change `darlington_streets`. Do not rerun ingestion or processing to overwrite existing results.

## Backend and map

FastAPI reads persisted `weighted_streets` in a read-only transaction. OSMnx `graph_from_gdfs` restores its graph and NetworkX A* minimizes:

`length × (1 + preference × (1 − shade_pct / 100))`

Zero preference gives shortest distance. The heuristic is conservatively scaled to remain admissible. The graph is cached in memory; restart FastAPI after an authorized data change. Every API operation checks database availability. There is no bundled-JSON routing fallback.

The existing map calls `/api/network`, `/api/snap`, and `/api/routes`. Route responses include GeoJSON and the map's existing metrics. FastAPI serves only interface assets; historical browser-routing files are not active routes.

Coverage is limited to the original Darlington graph. Presets outside that graph may be rejected by the retained 100 m snap limit. Routes are not safety-validated, accessibility-certified, or live turn-by-turn navigation.

## Checks

```powershell
Set-Location "G:\My Drive\Downloads on Laptop\GeoAI projects\CoolPath"
.\.venv\Scripts\python.exe -m pytest tests/test_backend.py tests/test_live_postgis.py -q
npm run build
```

The opt-in SQLAlchemy/PostGIS test requires private connection configuration and `COOLPATH_LIVE_TEST=1`; a skipped test is not a live-database pass. Browser fixture tests explicitly use synthetic geometry. Eleven retained Node routing tests exercise historical browser code, while static tests check the current UI's FastAPI contract.

Current run verification is recorded in the task result, distinguishing live database processing from private-password-dependent production backend/browser checks.

## Preserved inputs and scope

Original `plan.md`, `test.py`, `docker-compose.yml`, tree inventory, canopy image, and caches are preserved. `ingest_map.py` and `tree.py` are edited in place as requested. No separate project, new dependencies, database migration, Docker repair, Git push, or deployment is involved. Historical static artifacts remain unused by backend routing.

Data attribution: OpenStreetMap contributors (ODbL 1.0), City of Sydney tree inventory (CC BY 4.0), and Leaflet (BSD 2-Clause).

## Verified restoration results

- Created only `public.weighted_streets`: 1,284 rows, original `u/v/key`, mean canopy overlap 10.0047208665%, range 0–73.3796992324%. Exact calculation took about 299 seconds on this run.
- Confirmed `darlington_streets` rows, attributes and geometry were unchanged before/after creation. Verified original plan, tree inventory, canopy image, test.py, Docker Compose and all three cache hashes unchanged.
- Passed 200 A*/Dijkstra comparisons on the real 434-node/1,284-edge network, nine backend tests, 16 Node checks, build and Python/PowerShell syntax checks.
- Passed Chrome desktop/mobile tests with synthetic data, then with real persisted PostGIS data loaded via existing container-local authentication into a test FastAPI service. Valid Gate 3/Abercrombie routes, preference changes and swaps work. Temporary test servers were stopped.
- Production Windows backend SQLAlchemy authentication and its complete live browser connection still require a private launcher login; they are not claimed as verified. No password was retrieved or persisted.
- Coverage decision remains: Redfern preset is 203.34 m and Eastern Avenue 161.86 m from the original graph, beyond the existing 100 m snap limit. Gate 3 (5.15 m) and Abercrombie Street (57.30 m) work within existing coverage. No network expansion, preset relocation or snap-limit change has been made.
