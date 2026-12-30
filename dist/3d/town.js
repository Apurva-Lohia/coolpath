// Draws the town in 100 m blocks, only as far as you can see. World metres: x = east, y = north, z = up.
import * as THREE from "three";
import { within } from "./engine.mjs";
import { U, textured, foliage, broadleafCrown } from "./scenery.js";
import { makePhoto } from "./photo.js";

const BLOCK = 100, TILE = 200, FLOOR = 3.2, BODY = 0.35;
const LEAF = ["#5fae3a", "#74c043", "#4f9f3c", "#86c94d", "#9fcb4a", "#549a48"], BRICK = ["#b5654a", "#a8573f", "#c27a5a", "#f3e3c0", "#f6d98c", "#f4efe3", "#bcd6c4", "#e8b08a", "#a5533c", "#e9dcc6", "#a9cfe0", "#f0bfa0"];
const TALL = ["#d9d4c8", "#c9ced0", "#b8786056", "#e4ded0", "#a9b4ba", "#cbb79b"].map(c => c.slice(0, 7));
const ROOFS = ["#8d4a3c", "#6b6f73", "#9a5a44", "#585e63", "#7c6a5c", "#a4634c"], DECK = ["#b7b3aa", "#a7a8a6", "#c4bfb2", "#9a9c9d"];
export const CARS = ["#f4f4f0", "#c8cdd0", "#33383d", "#9aa5ab", "#d9534f", "#3f7fb5", "#f4f4f0", "#f2b632", "#23272b"];
const DOORS = ["#1f5c3a", "#a5473d", "#2f5f8a", "#6b4a35", "#2b2f36"];
export const rand = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const pick = (list, i) => list[Math.floor(rand(i) * list.length)];
const rgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function join(parts) {
  const pos = [], nor = [], col = [];
  for (const [g, hex] of parts) {
    const n = g.index ? g.toNonIndexed() : g, c = rgb(hex); pos.push(...n.attributes.position.array); nor.push(...n.attributes.normal.array);
    for (let i = 0; i < n.attributes.position.count; i++) col.push(...c);
  }
  const g = new THREE.BufferGeometry();
  for (const [k, a] of [["position", pos], ["normal", nor], ["color", col]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3));
  return g;
}
function crown() {                                       // fits the unit ball the shade engine uses
  const blob = (x, y, z, r, seed) => {
    const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = r * (1 + 0.2 * (rand(Math.round(p.getX(i) * 50) + 91 * Math.round(p.getY(i) * 50) + 37 * Math.round(p.getZ(i) * 50) + seed) - 0.5));
      p.setXYZ(i, p.getX(i) * k + x, p.getY(i) * k + y, p.getZ(i) * k + z);
    }
    g.computeVertexNormals(); return [g, "#ffffff"];
  };
  return join([blob(0, 0, 0.18, 0.8, 1), blob(0.42, 0.16, -0.18, 0.6, 2), blob(-0.36, 0.36, -0.12, 0.6, 3), blob(-0.1, -0.44, -0.2, 0.58, 4)]);
}
function carModel() {
  const box = (l, w, h, x, z, tx = 1, ty = 1) => { const g = new THREE.BoxGeometry(l, w, h), p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0) { p.setX(i, p.getX(i) * tx); p.setY(i, p.getY(i) * ty); } g.computeVertexNormals(); return g.translate(x, 0, z); };
  const parts = [[box(4.4, 1.76, 0.6, 0, 0.6), "#ffffff"], [box(2.7, 1.6, 0.5, -0.2, 1.13, 0.76, 0.86), "#39464f"], [box(2.0, 1.34, 0.08, -0.2, 1.4), "#ffffff"]];
  for (const x of [-1.38, 1.38]) for (const y of [-0.78, 0.78]) parts.push([new THREE.CylinderGeometry(0.33, 0.33, 0.24, 12).translate(x, y, 0.33), "#22262a"]);
  for (const y of [-0.58, 0.58]) parts.push([new THREE.BoxGeometry(0.06, 0.34, 0.14).translate(2.2, y, 0.7), "#fff3c4"], [new THREE.BoxGeometry(0.06, 0.34, 0.14).translate(-2.2, y, 0.7), "#c0392b"]);
  return join(parts);
}
/** One storey, one window wide. White takes the wall's own colour. `glow` draws only the lit panes, for the night. */
function facade(glow) {
  const c = document.createElement("canvas"), g = c.getContext("2d"); c.width = c.height = 128;
  g.fillStyle = "#fff"; g.fillRect(0, 0, 128, 128); g.fillStyle = "#e9e5de"; g.fillRect(0, 124, 128, 4);
  g.fillStyle = "#f8f5ec"; g.fillRect(36, 26, 56, 72); g.fillStyle = "#4d6877"; g.fillRect(41, 31, 46, 62);
  g.fillStyle = "#86a6b5"; g.beginPath(); g.moveTo(41, 72); g.lineTo(72, 31); g.lineTo(87, 31); g.lineTo(41, 90); g.fill();
  g.fillStyle = "#f8f5ec"; g.fillRect(62, 31, 4, 62); g.fillRect(41, 60, 46, 4); g.fillStyle = "#c9c2b4"; g.fillRect(32, 98, 64, 6);
  if (glow) { g.fillStyle = "#000"; g.fillRect(0, 0, 128, 128); g.fillStyle = "#ffc36b"; g.fillRect(41, 31, 21, 29); g.fillRect(66, 31, 21, 29); g.fillRect(41, 64, 21, 29); g.fillRect(66, 64, 21, 29); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export function makeTown(town, scene, renderer) {
  const raw = town.raw, gz = (x, y) => town.groundZ(x, y);
  const lambert = (o = {}) => new THREE.MeshLambertMaterial({ vertexColors: true, ...o }), paint = lambert(), leaf = foliage(), bushy = lambert(), shiny = new THREE.MeshPhongMaterial({ vertexColors: true, specular: "#9fb4c4", shininess: 70 });
  const walls = textured(lambert({ map: facade(), emissiveMap: facade(true), emissive: "#ffffff", emissiveIntensity: 0, side: THREE.DoubleSide }), "wall"), deck = textured(lambert({ side: THREE.DoubleSide }), "roof");
  const models = { crown: crown(), leafy: broadleafCrown(), car: carModel(), trunk: join([[new THREE.CylinderGeometry(0.7, 1, 1, 7).rotateX(Math.PI / 2).translate(0, 0, 0.5), "#85644b"]]),
    door: join([[new THREE.BoxGeometry(0.1, 1.2, 2.3), "#f8f5ec"], [new THREE.BoxGeometry(0.16, 0.94, 2.14), "#ffffff"]]) };

  // ---------- which block holds what ----------
  const W = Math.ceil((town.x1 - town.x0) / BLOCK), H = Math.ceil((town.y1 - town.y0) / BLOCK);
  const blocks = Array.from({ length: W * H }, (_, k) => ({ x: town.x0 + (Math.floor(k / H) + 0.5) * BLOCK, y: town.y0 + (k % H + 0.5) * BLOCK, b: [], t: [], c: [], group: null }));
  const home = (x, y) => blocks[clamp(Math.floor((x - town.x0) / BLOCK), 0, W - 1) * H + clamp(Math.floor((y - town.y0) / BLOCK), 0, H - 1)];
  for (const b of town.buildings) home(b.cx, b.cy).b.push(b);
  for (const t of town.trees) home(t.x, t.y).t.push(t);
  const cars = raw.cars.map(([x, y, a], i) => ({ x: x / 10, y: y / 10, a: a / 100, i }));
  for (const c of cars) home(c.x, c.y).c.push(c);
  const roadPts = new Map(), key = (x, y) => Math.floor(x / 25) * 4096 + Math.floor(y / 25), ways = raw.ways.map(w => ({ ...w, xy: pairs(w.p) }));
  for (const w of ways) if (w.k !== "rail") along(w.xy, 4, (x, y) => { const k = key(x, y); if (!roadPts.has(k)) roadPts.set(k, []); roadPts.get(k).push([x, y]); });
  const nearRoad = (x, y) => { let d = 60; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const p of roadPts.get(key(x + i * 25, y + j * 25)) || []) d = Math.min(d, Math.hypot(p[0] - x, p[1] - y)); return d; };

  const size = Math.max(town.x1 - town.x0, town.y1 - town.y0), everything = new THREE.Group(); scene.add(everything);   // the whole drawn town
  function many(geom, items, place, material = paint) {
    if (!items.length) return null;
    const m = new THREE.InstancedMesh(geom, material, items.length), o = new THREE.Object3D(), c = new THREE.Color();
    items.forEach((it, i) => { const q = place(it, i); o.position.set(...q.p); o.rotation.set(0, 0, q.a || 0); o.scale.set(...(q.s || [1, 1, 1])); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.set(q.c || "#ffffff")); });
    m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); return m;
  }
  function buildingMesh(list) {
    const w = { pos: [], col: [], uv: [] }, r = { pos: [], col: [] }, doors = [];
    for (const b of list) {
      const c = rgb(b.h > 13 ? pick(TALL, b.id) : pick(BRICK, b.id)), rc = rgb(b.pitch ? pick(ROOFS, b.id) : pick(DECK, b.id)), top = b.base + b.h, eave = top - b.pitch, floors = Math.max(1, Math.round((b.h - b.low - b.pitch) / FLOOR));
      let low = b.low ? b.base + b.low : b.base; if (!b.low) for (let i = 0; i < b.rings[0].length; i += 2) low = Math.min(low, gz(b.rings[0][i], b.rings[0][i + 1]) - 0.3);
      const plain = 0.02 / 128, wallTop = b.pitch ? eave : top + (b.low ? 0 : 0.5);
      const quad = (ax, ay, bx, by, z0, z1, u, v0, v1) => {
        for (const [x, y, z, s, t] of [[ax, ay, z0, 0, v0], [bx, by, z0, u, v0], [bx, by, z1, u, v1], [ax, ay, z0, 0, v0], [bx, by, z1, u, v1], [ax, ay, z1, 0, v1]]) { w.pos.push(x, y, z); w.col.push(...c); w.uv.push(s || plain, t); }
      };
      let door = null;
      b.rings.forEach((ring, q) => { for (let i = 0, n = ring.length; i < n; i += 2) {
        const ax = ring[i], ay = ring[i + 1], bx = ring[(i + 2) % n], by = ring[(i + 3) % n], len = Math.hypot(bx - ax, by - ay); if (len < 0.05) continue;
        const bays = b.low || len < 2 || b.h < 2.9 ? 0 : Math.max(1, Math.round(len / 3.1));
        if (!b.low && low < b.base) quad(ax, ay, bx, by, low, b.base, 0, 0.5, 0.5);
        quad(ax, ay, bx, by, Math.max(low, b.base + b.low), eave, bays, bays ? 0 : 0.5, bays ? floors : 0.5);
        if (wallTop > eave) quad(ax, ay, bx, by, eave, wallTop, 0, 0.5, 0.5);
        if (q === 0 && len > 2.4 && !b.low && b.h > 2.9 && b.h < 14) {      // the front door faces the closest street
          const t = len > 5 ? 0.25 : 0.5, x = ax + (bx - ax) * t, y = ay + (by - ay) * t, nx = (by - ay) / len, ny = -(bx - ax) / len, d = nearRoad(x + nx * 2, y + ny * 2);
          if (d < 30 && (!door || d < door.d)) door = { d, x: x + nx * 0.03, y: y + ny * 0.03, a: Math.atan2(ny, nx), z: Math.max(b.base, gz(x, y)), i: b.id, along: Math.min(len, 14) };
        }
      } });
      if (door) doors.push(door);
      const tri = (...pts) => { for (const p of pts) { r.pos.push(...p); r.col.push(...rc); } };
      // flat lid (also closes the eaves under a pitched roof, so low sun does not leak in)
      const rings = b.rings.map(g => { const out = []; for (let i = 0; i < g.length; i += 2) out.push(new THREE.Vector2(g[i], g[i + 1])); return out; }), flat = rings.flat();
      const faces = THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1)), lid = b.pitch ? eave : top;
      for (const f of faces) tri(...f.map(k => [flat[k].x, flat[k].y, lid]));
      if (b.low) for (const f of faces) tri(...f.map(k => [flat[k].x, flat[k].y, b.base + b.low]).reverse());
      if (b.pitch) {
        const [mx, my, a, L0, W0] = b.roof, L = L0 + 0.25, S = W0 + 0.25, ca = Math.cos(a), sa = Math.sin(a), at = (u, v, z) => [mx + u * ca - v * sa, my + u * sa + v * ca, z], hip = rand(b.id + 0.3) < 0.3 ? Math.min(S, L * 0.6) : 0, e = eave - 0.1;
        const A = at(-L, -S, e), B = at(L, -S, e), C = at(L, S, e), D = at(-L, S, e), P = at(-L + hip, 0, top), Q = at(L - hip, 0, top);
        tri(A, B, Q, A, Q, P); tri(C, D, P, C, P, Q); tri(B, C, Q); tri(D, A, P);
        if (rand(b.id + 0.7) < 0.55) {                   // chimney
          const s = 0.35, [x, y] = at(L * 0.55, S * 0.35, 0), k = c.map(v => v * 0.8), z0 = eave, z1 = top + 0.7;
          for (const [px, py, qx, qy] of [[-s, -s, s, -s], [s, -s, s, s], [s, s, -s, s], [-s, s, -s, -s]]) for (const v of [[x + px, y + py, z0], [x + qx, y + qy, z0], [x + qx, y + qy, z1], [x + px, y + py, z0], [x + qx, y + qy, z1], [x + px, y + py, z1]]) { r.pos.push(...v); r.col.push(...k); }
          for (const v of [[x - s, y - s, z1], [x + s, y - s, z1], [x + s, y + s, z1], [x - s, y - s, z1], [x + s, y + s, z1], [x - s, y + s, z1]]) { r.pos.push(...v); r.col.push(...k.map(q => q * 0.6)); }
        }
      }
    }
    const g = new THREE.Group();
    r.uv = []; for (let i = 0; i < r.pos.length; i += 3) r.uv.push((r.pos[i] - town.x0) / size, (r.pos[i + 1] - town.y0) / size);
    for (const [d, m] of [[w, walls], [r, deck]]) if (d.pos.length) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(d.pos, 3)); geo.setAttribute("color", new THREE.Float32BufferAttribute(d.col, 3));
      if (d.uv) geo.setAttribute("uv", new THREE.Float32BufferAttribute(d.uv, 2)); geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, m); mesh.castShadow = mesh.receiveShadow = true; g.add(mesh); if (d === r) { g.userData.roof = mesh; geo.computeBoundingBox(); }
    }
    const dm = many(models.door, doors, d => ({ p: [d.x, d.y, d.z + 1.12], a: d.a, c: pick(DOORS, d.i) })); if (dm) g.add(dm);
    g.userData.doors = doors; return g;
  }
  function fill(k) {
    const g = new THREE.Group(), houses = buildingMesh(k.b); k.doors = houses.userData.doors; k.roof = houses.userData.roof; g.add(houses);
    const trunkR = (t) => clamp(t.h * 0.02, 0.1, 0.42);
    k.parked = many(models.car, k.c, c => ({ p: [c.x, c.y, gz(c.x, c.y)], a: c.a, c: pick(CARS, c.i) }), shiny); if (k.parked) { k.parked.visible = look === "drawn"; g.add(k.parked); }
    for (const m of [
      many(models.trunk, k.t, t => ({ p: [t.x, t.y, t.z - 0.2], s: [trunkR(t), trunkR(t), t.low + t.rz * 0.8 + 0.2] })),
    ]) if (m) g.add(m);
    // two sets of crowns: real leaves close by, plain shapes further away
    k.near = many(models.leafy, k.t, t => ({ p: [t.x, t.y, t.z + t.low], a: rand(t.x) * 6.28, s: [t.r, t.r, t.h - t.low], c: pick(LEAF, t.x + t.y) }), leaf);
    k.far = many(models.crown, k.t, t => ({ p: [t.x, t.y, t.cz], a: rand(t.x) * 6.28, s: [t.r, t.r, t.rz], c: pick(LEAF, t.x + t.y) }), bushy);
    if (k.near) { k.near.visible = false; g.add(k.near, k.far); }
    k.group = g; everything.add(g); dress(k);
  }

  // ---------- ground: painted from the map ----------
  const areas = raw.areas.map(a => ({ ...a, xy: pairs(a.p) }));
  for (const f of [...areas, ...ways]) { f.ax = Math.min(...f.xy.map(p => p[0])) - 9; f.bx = Math.max(...f.xy.map(p => p[0])) + 9; f.ay = Math.min(...f.xy.map(p => p[1])) - 9; f.by = Math.max(...f.xy.map(p => p[1])) + 9; }
  function picture(x0, y0, size, px, names) {
    const cv = document.createElement("canvas"), c = cv.getContext("2d"), k = px / size; cv.width = cv.height = px;
    const X = (p) => (p[0] - x0) * k, Y = (p) => px - (p[1] - y0) * k, here = (f) => f.ax < x0 + size && f.bx > x0 && f.ay < y0 + size && f.by > y0;
    c.fillStyle = "#93c95a"; c.fillRect(0, 0, px, px);
    if (names) for (let i = 0; i < 2500; i++) { c.fillStyle = i % 2 ? "#7fba4855" : "#a8d86e55"; c.beginPath(); c.arc(rand(i + x0) * px, rand(i + 0.5 + y0) * px, (0.3 + rand(i + 0.2)) * k, 0, 7); c.fill(); }
    const trace = (xy, close) => { c.beginPath(); xy.forEach((p, i) => i ? c.lineTo(X(p), Y(p)) : c.moveTo(X(p), Y(p))); if (close) c.closePath(); };
    const tint = { green: "#7fc24a", pitch: "#6cb53f", paved: "#d9cfbb", water: "#8fc3d6" };
    for (const kind of ["green", "paved", "pitch", "water"]) for (const f of areas) if (f.k === kind && here(f)) { trace(f.xy, true); c.fillStyle = tint[kind]; c.fill(); }
    c.lineCap = c.lineJoin = "round"; const list = ways.filter(here), line = (f, w, style, dash) => { trace(f.xy); c.lineWidth = Math.max(w * k, 1); c.strokeStyle = style; c.setLineDash((dash || []).map(d => d * k)); c.stroke(); };
    for (const f of list) if (f.k === "rail") line(f, 4.4, "#a89f92");
    if (names) for (const f of list) if (f.k === "rail") { c.lineCap = "butt"; line(f, 2.5, "#7a6a58", [0.3, 0.45]); line(f, 1.7, "#6d6f72"); line(f, 1.45, "#a89f92"); line(f, 1.45, "#7a6a5899", [0.3, 0.45]); c.lineCap = "round"; }
    for (const f of list) if (f.k === "road") line(f, f.w + (f.w > 4 ? 4 : 0.6), "#d8d2c4");
    for (const f of list) if (f.k === "foot") line(f, f.w, "#e2d9c5");
    for (const f of list) if (f.k === "road") line(f, f.w, "#7c8083");
    if (names) {
      for (const f of list) if (f.k === "road" && f.w > 6) { c.lineCap = "butt"; line(f, 0.15, "#f4efdf", [2.4, 3]); c.lineCap = "round"; }
      c.setLineDash([]); c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = "#f4efdfd0"; c.font = `700 ${1.5 * k}px "Segoe UI", system-ui, sans-serif`;
      for (const f of list) if (f.n && f.k === "road") along(f.xy, 45, (x, y, a, n) => {
        if (n % 1) return; c.save(); c.translate(X([x, y]), Y([x, y])); c.rotate(-a + (n % 2 ? Math.PI : 0)); c.fillText(f.n, 0, Math.min(2, f.w / 4) * k); c.restore();
      });
    }
    return cv;
  }
  const overview = picture(town.x0, town.y0, size, 2048, false);
  const far = new THREE.CanvasTexture(overview); far.colorSpace = THREE.SRGBColorSpace; far.anisotropy = 8;
  const farMat = textured(new THREE.MeshLambertMaterial({ map: far }), "ground"), tiles = [];
  for (let x = town.x0; x < town.x1; x += TILE) for (let y = town.y0; y < town.y1; y += TILE) {
    const n = 20, g = new THREE.PlaneGeometry(TILE, TILE, n, n).translate(x + TILE / 2, y + TILE / 2, 0), p = g.attributes.position, uv = g.attributes.uv, wide = uv.clone();
    for (let i = 0; i < p.count; i++) { p.setZ(i, gz(p.getX(i), p.getY(i))); wide.setXY(i, (p.getX(i) - town.x0) / size, (p.getY(i) - town.y0) / size); }
    g.computeVertexNormals(); const own = uv.clone(); g.setAttribute("uv", wide);
    const m = new THREE.Mesh(g, farMat); m.receiveShadow = true; everything.add(m); tiles.push({ x: x + TILE / 2, y: y + TILE / 2, x0: x, y0: y, m, own, wide, sharp: null, shot: null });
  }

  // ---------- the real aerial photo on the ground and on the roofs ----------
  const photo = makePhoto(town, size); let look = "drawn", wide = null, asked = null, busy = 0;
  /** Give the ground tile or block the best surface we have for the chosen look. */
  function dress(o) {
    if (o.m) { const air = look === "photo" && wide; o.m.material = air ? o.shot?.mat || wide.ground : o.sharp || farMat; o.m.geometry.setAttribute("uv", !air && o.sharp ? o.own : o.wide); }
    else { if (o.roof) o.roof.material = look === "photo" && wide ? o.shot?.mat || wide.roof : deck; if (o.parked) o.parked.visible = look === "drawn"; }
  }
  const forget = (o) => { if (o.shot?.mat) { o.shot.mat.map.dispose(); o.shot.mat.dispose(); } o.shot = null; };
  function shoot(o, x0, y0, S, px, z, sides) {
    if (busy > 3 || o.wait || (o.shot && o.shot.z >= z)) return; busy++; o.wait = true;
    photo.square(x0, y0, S, px, z).then(cv => { forget(o); o.shot = { z, mat: photo.material(cv, x0, y0, S, sides) }; }).catch(() => { o.shot ||= { z, mat: null }; }).finally(() => { busy--; o.wait = false; dress(o); });
  }
  /** "photo" or "drawn". Rejects if the photo service can't be reached; the drawn town stays. */
  async function setLook(want) {
    if (want === "photo" && !wide) {
      asked ||= photo.square(town.x0, town.y0, size, 2048, 17); let cv; try { cv = await asked; } catch (e) { asked = null; throw e; }
      wide ||= { cv, ground: photo.material(cv, town.x0, town.y0, size), roof: photo.material(cv, town.x0, town.y0, size, THREE.DoubleSide) };
    }
    look = want; for (const m of [leaf, bushy]) m.color.set(look === "photo" ? "#b4ac9c" : "#ffffff");   // calmer greens beside the photo
    for (const o of tiles) dress(o); for (const k of blocks) if (k.group) dress(k);
  }
  /** Is it grass here? Read from the photo when that is showing, else from the drawn map. */
  function lawns(x0, y0, S) {
    const n = 600, air = look === "photo", cv = air ? document.createElement("canvas") : picture(x0, y0, S, n, false), g = cv.getContext("2d");
    if (air) { const k = wide.cv.width / size; cv.width = cv.height = n; g.drawImage(wide.cv, (x0 - town.x0) * k, wide.cv.height - (y0 + S - town.y0) * k, S * k, S * k, 0, 0, n, n); }
    const d = g.getImageData(0, 0, n, n).data, at = (v) => Math.min(n - 1, Math.max(0, Math.floor(v / S * n)));
    return (x, y) => { const i = (at(S - y) * n + at(x)) * 4; return air ? d[i + 1] > d[i] + 5 && d[i + 1] > d[i + 2] + 14 && d[i + 1] > 70 : d[i + 1] > d[i] + 22; };
  }

  /** Show what is within `reach` of (x, y). Builds at most a few blocks per call so that walking stays smooth. */
  let changed = false;
  function around(x, y, reach, budget = 2) {
    let left = budget;
    const near = blocks.filter(k => { const on = Math.hypot(k.x - x, k.y - y) < reach + 70; if (k.group && k.group.visible !== on) { k.group.visible = on; changed = true; } return on && !k.group; });
    near.sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
    for (const k of near) { if (left-- <= 0) break; fill(k); changed = true; }
    for (const k of blocks) if (k.near && k.group.visible) { const leafy = reach < 500 && Math.hypot(k.x - x, k.y - y) < 150; if (k.near.visible !== leafy) { k.near.visible = leafy; k.far.visible = !leafy; changed = true; } }
    if (look === "photo") {
      const far = (o) => Math.max(Math.abs(o.x - x), Math.abs(o.y - y));
      for (const t of [...tiles].sort((a, b) => far(a) - far(b))) if (far(t) < 280) shoot(t, t.x0, t.y0, TILE, far(t) < 160 ? 1600 : 800, far(t) < 160 ? 20 : 19); else if (far(t) > 420 && t.shot) { forget(t); dress(t); }
      for (const k of blocks) if (k.roof && far(k) < 260) { const b = k.roof.geometry.boundingBox, S = Math.max(b.max.x - b.min.x, b.max.y - b.min.y); shoot(k, b.min.x, b.min.y, S, Math.min(1024, Math.ceil(S * 4)), 19, THREE.DoubleSide); } else if (k.shot && far(k) > 420) { forget(k); dress(k); }
    }
    let art = look === "photo" ? 0 : budget > 5 ? 99 : 1;
    for (const t of tiles) {
      const d = Math.max(Math.abs(t.x - x), Math.abs(t.y - y));
      if (d < 280 && !t.sharp && art-- > 0) {
        const tex = new THREE.CanvasTexture(picture(t.x0, t.y0, TILE, 1024, true)); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
        t.sharp = textured(new THREE.MeshLambertMaterial({ map: tex }), "ground"); dress(t);
      } else if (d > 420 && t.sharp) { t.sharp.map.dispose(); t.sharp.dispose(); t.sharp = null; dress(t); }
    }
    const was = changed; changed = false; return { changed: was, waiting: near.length - Math.min(near.length, budget) };
  }

  // ---------- where you can stand ----------
  const carsNear = (x, y) => { if (look !== "drawn") return []; const out = []; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const k = home(x + i * 6, y + j * 6); if (!out.includes(k)) out.push(k); } return out.flatMap(k => k.c); };
  /** The thing in the way at (x, y), as the direction you can slide along it; null if the spot is free. */
  function obstacle(x, y) {
    if (x < town.x0 + 3 || y < town.y0 + 3 || x > town.x1 - 3 || y > town.y1 - 3) return [0, 0];
    const cell = town.cellAt(x, y);
    for (const b of cell.b) {
      if (b.low > 2 || x < b.ax - BODY || x > b.bx + BODY || y < b.ay - BODY || y > b.by + BODY) continue;
      let best = BODY, dir = null;
      for (const r of b.rings) for (let i = 0, n = r.length; i < n; i += 2) {
        const ax = r[i], ay = r[i + 1], ex = r[(i + 2) % n] - ax, ey = r[(i + 3) % n] - ay, l2 = ex * ex + ey * ey || 1e-9, t = clamp(((x - ax) * ex + (y - ay) * ey) / l2, 0, 1), d = Math.hypot(x - ax - ex * t, y - ay - ey * t);
        if (d < best) { best = d; const l = Math.sqrt(l2); dir = [ex / l, ey / l]; }
      }
      if (dir) return dir; if (within(b, x, y)) return [0, 0];
    }
    for (const t of cell.t) { const d = Math.hypot(x - t.x, y - t.y); if (d < BODY + clamp(t.h * 0.02, 0.1, 0.42)) return [-(y - t.y) / (d || 1), (x - t.x) / (d || 1)]; }
    for (const c of carsNear(x, y)) { const dx = x - c.x, dy = y - c.y, u = dx * Math.cos(c.a) + dy * Math.sin(c.a), v = -dx * Math.sin(c.a) + dy * Math.cos(c.a); if (Math.abs(u) < 2.2 + BODY && Math.abs(v) < 0.9 + BODY) return Math.abs(u) / 2.2 > Math.abs(v) / 0.9 ? [-Math.sin(c.a), Math.cos(c.a)] : [Math.cos(c.a), Math.sin(c.a)]; }
    return null;
  }
  /** Is there nothing solid within r metres? Used to plan everybody's paths. Moving cars don't count. */
  function clear(x, y, r) {
    const seen = new Set();
    for (const [i, j] of [[0, 0], [-r, -r], [r, -r], [-r, r], [r, r]]) {
      const cell = town.cellAt(x + i, y + j); if (!cell) return false; if (seen.has(cell)) continue; seen.add(cell);
      for (const t of cell.t) if (Math.hypot(x - t.x, y - t.y) <= clamp(t.h * 0.02, 0.1, 0.42) + r) return false;
      for (const b of cell.b) {
        if (b.low > 2 || x < b.ax - r || x > b.bx + r || y < b.ay - r || y > b.by + r) continue; if (within(b, x, y)) return false;
        for (const q of b.rings) for (let a = 0, n = q.length; a < n; a += 2) { const ax = q[a], ay = q[a + 1], ex = q[(a + 2) % n] - ax, ey = q[(a + 3) % n] - ay, t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1), 0, 1); if (Math.hypot(x - ax - ex * t, y - ay - ey * t) <= r) return false; }
      }
    }
    for (const c of carsNear(x, y)) { const dx = x - c.x, dy = y - c.y, u = Math.max(Math.abs(dx * Math.cos(c.a) + dy * Math.sin(c.a)) - 2.2, 0), v = Math.max(Math.abs(-dx * Math.sin(c.a) + dy * Math.cos(c.a)) - 0.9, 0); if (Math.hypot(u, v) <= r) return false; }
    return true;
  }
  const inHouse = (x, y, z) => (town.cellAt(x, y)?.b || []).some(b => z < b.base + b.h + 0.3 && z > (b.low ? b.base + b.low - 0.3 : -1e9) && within(b, x, y));
  const inCrown = (x, y, z) => (town.cellAt(x, y)?.t || []).some(t => ((x - t.x) / t.r) ** 2 + ((y - t.y) / t.r) ** 2 + ((z - t.cz) / t.rz) ** 2 < 0.95);
  const night = (v) => { walls.emissiveIntensity = v * 0.85; };
  return { night, clear, lawns, setLook, everything, get look() { return look; }, get photoCanvas() { return look === "photo" ? wide.cv : null; },  carGeometry: models.car, around, obstacle, free: (x, y) => !obstacle(x, y), inHouse, inCrown, overview, size, tiles, ways, blocks };
}
export function pairs(p) { const out = []; for (let i = 0; i < p.length; i += 2) out.push([p[i] / 10, p[i + 1] / 10]); return out; }
function along(xy, step, f) {
  let n = 0;
  for (let i = 0; i + 1 < xy.length; i++) {
    const [ax, ay] = xy[i], [bx, by] = xy[i + 1], d = Math.hypot(bx - ax, by - ay), k = step > 20 ? Math.floor(d / step) : Math.max(1, Math.ceil(d / step)), a = Math.atan2(by - ay, bx - ax);
    for (let j = 0; j < k; j++) { const t = (j + 0.5) / k; f(ax + (bx - ax) * t, ay + (by - ay) * t, a, n++); }
  }
}
