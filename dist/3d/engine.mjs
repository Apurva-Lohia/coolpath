// The shade engine: sun position, shadows of buildings and trees, and shade-aware routes.
// No drawing in here, so it also runs in Node (tests/engine3d.test.mjs). Metres; x = east, y = north, z = up.
const RAD = Math.PI / 180;
export const HEAD = 1.5;              // shade is judged at head height
const LEAFY = 0.35;                   // light lost per metre of tree crown: exp(-0.35 m), an assumption

// ---------- sun ----------
/** NOAA solar equations. Azimuth clockwise from north, elevation above the horizon, both in degrees. */
export function sunPosition(when, lat, lon) {
  const jc = (when.getTime() / 86400000 + 2440587.5 - 2451545) / 36525;
  const gml = (280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360, gma = (357.52911 + jc * (35999.05029 - 0.0001537 * jc)) * RAD;
  const ecc = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);
  const ctr = Math.sin(gma) * (1.914602 - jc * (0.004817 + 0.000014 * jc)) + Math.sin(2 * gma) * (0.019993 - 0.000101 * jc) + Math.sin(3 * gma) * 0.000289;
  const node = (125.04 - 1934.136 * jc) * RAD, long = (gml + ctr - 0.00569 - 0.00478 * Math.sin(node)) * RAD;
  const tilt = (23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(node)) * RAD;
  const decl = Math.asin(Math.sin(tilt) * Math.sin(long)), y = Math.tan(tilt / 2) ** 2, l0 = gml * RAD;
  const eot = 4 / RAD * (y * Math.sin(2 * l0) - 2 * ecc * Math.sin(gma) + 4 * ecc * y * Math.sin(gma) * Math.cos(2 * l0) - 0.5 * y * y * Math.sin(4 * l0) - 1.25 * ecc * ecc * Math.sin(2 * gma));
  const minutes = when.getUTCHours() * 60 + when.getUTCMinutes() + when.getUTCSeconds() / 60;
  const hour = ((((minutes + eot + 4 * lon) % 1440) + 1440) % 1440 / 4 - 180) * RAD, p = lat * RAD;
  const up = Math.sin(p) * Math.sin(decl) + Math.cos(p) * Math.cos(decl) * Math.cos(hour);
  const east = -Math.cos(decl) * Math.sin(hour), north = Math.cos(p) * Math.sin(decl) - Math.sin(p) * Math.cos(decl) * Math.cos(hour);
  return { azimuth: (Math.atan2(east, north) / RAD + 360) % 360, elevation: Math.asin(Math.max(-1, Math.min(1, up))) / RAD };
}
/** "2026-07-15", "15:30" on a clock in time zone tz -> Date. Handles daylight saving. */
export function localTime(date, clock, tz) {
  const want = Date.parse(`${date}T${clock}:00Z`);
  const shown = (t) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(t)).map(q => [q.type, q.value]));
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
  };
  let t = want; for (let i = 0; i < 3; i++) t += want - shown(t);
  return new Date(t);
}
export function sunVector({ azimuth, elevation }) {
  const a = azimuth * RAD, h = elevation * RAD;
  return { x: Math.sin(a) * Math.cos(h), y: Math.cos(a) * Math.cos(h), z: Math.sin(h) };
}

// ---------- the town ----------
export const CELL = 20;
export class Town {
  constructor(scene) {
    this.about = scene.about; this.raw = scene;
    [this.x0, this.y0, this.x1, this.y1] = scene.about.bounds;
    const g = scene.ground; this.ground = g;
    this.nx = Math.ceil((this.x1 - this.x0) / CELL) + 1; this.ny = Math.ceil((this.y1 - this.y0) / CELL) + 1;
    this.cells = Array.from({ length: this.nx * this.ny }, () => ({ top: -1e9, b: [], t: [] }));
    this.top = -1e9;
    this.buildings = scene.buildings.map((b, id) => {
      const rings = b.p.map(r => Float64Array.from(r, v => v / 10)), o = rings[0];
      let ax = 1e9, ay = 1e9, bx = -1e9, by = -1e9, cx = 0, cy = 0;
      for (let i = 0; i < o.length; i += 2) { ax = Math.min(ax, o[i]); bx = Math.max(bx, o[i]); ay = Math.min(ay, o[i + 1]); by = Math.max(by, o[i + 1]); cx += o[i]; cy += o[i + 1]; }
      cx /= o.length / 2; cy /= o.length / 2;
      const base = this.groundZ(cx, cy), pitch = b.roof ? Math.min(2.6, b.roof[4] * 0.62, b.h * 0.35) : 0;
      // a pitched roof shades like a flat one at half its rise
      return { id, rings, ax, ay, bx, by, cx, cy, base, h: b.h, pitch, z1: base + b.h - pitch / 2, z0: b.low ? base + b.low : -1e9, low: b.low || 0, roof: b.roof, name: b.n, source: b.s, seen: 0 };
    });
    this.trees = [];
    for (let i = 0, t = scene.trees; i < t.length; i += 5) {
      const x = t[i] / 10, y = t[i + 1] / 10, r = t[i + 2] / 10, h = t[i + 3] / 10, low = Math.min(Math.max(2.2, h * 0.28), h * 0.6), z = this.groundZ(x, y);
      this.trees.push({ x, y, r, h, low, z, cz: z + (h + low) / 2, rz: (h - low) / 2, source: t[i + 4], seen: 0 });
    }
    for (const b of this.buildings) this.file("b", b, b.ax, b.ay, b.bx, b.by, b.z1);
    for (const t of this.trees) this.file("t", t, t.x - t.r, t.y - t.r, t.x + t.r, t.y + t.r, t.z + t.h);
    this.stamp = 0;
    this.nodes = []; for (let i = 0; i < scene.nodes.length; i += 2) this.nodes.push({ x: scene.nodes[i] / 10, y: scene.nodes[i + 1] / 10, out: [] });
    this.edges = scene.edges.map(([u, v, length, canopy, name, p], id) => {
      const xy = []; for (let i = 0; i < p.length; i += 2) xy.push([p[i] / 10, p[i + 1] / 10]);
      this.nodes[u].out.push([id, v]); this.nodes[v].out.push([id, u]);
      return { u, v, length, canopy, name: name < 0 ? "" : scene.names[name], xy };
    });
  }
  groundZ(x, y) {
    const g = this.ground, fx = Math.max(0, Math.min(g.nx - 1.001, (x - g.x0) / g.step)), fy = Math.max(0, Math.min(g.ny - 1.001, (y - g.y0) / g.step));
    const i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j, z = (p, q) => g.z[p * g.ny + q] / 100;
    return (z(i, j) * (1 - a) + z(i + 1, j) * a) * (1 - b) + (z(i, j + 1) * (1 - a) + z(i + 1, j + 1) * a) * b;
  }
  file(kind, item, ax, ay, bx, by, top) {
    const c = (v, o, n) => Math.max(0, Math.min(n - 1, Math.floor((v - o) / CELL)));
    this.top = Math.max(this.top, top);
    for (let i = c(ax, this.x0, this.nx); i <= c(bx, this.x0, this.nx); i++) for (let j = c(ay, this.y0, this.ny); j <= c(by, this.y0, this.ny); j++) {
      const q = this.cells[i * this.ny + j]; q[kind].push(item); q.top = Math.max(q.top, top);
    }
  }
  cellAt(x, y) {
    const i = Math.floor((x - this.x0) / CELL), j = Math.floor((y - this.y0) / CELL);
    return i < 0 || j < 0 || i >= this.nx || j >= this.ny ? null : this.cells[i * this.ny + j];
  }
  /** Direct sun reaching a point: 0 = full shade, 1 = full sun. */
  light(x, y, z, sun) {
    if (sun.z <= 0.01) return 0;
    const flat = Math.hypot(sun.x, sun.y) || 1e-9, dx = sun.x / flat, dy = sun.y / flat, rise = sun.z / flat, stamp = ++this.stamp;
    let i = Math.floor((x - this.x0) / CELL), j = Math.floor((y - this.y0) / CELL), t = 0, light = 1;
    const si = dx > 0 ? 1 : -1, sj = dy > 0 ? 1 : -1, ti = Math.abs(CELL / dx), tj = Math.abs(CELL / dy);
    let ni = Math.abs((this.x0 + (i + (dx > 0 ? 1 : 0)) * CELL - x) / dx), nj = Math.abs((this.y0 + (j + (dy > 0 ? 1 : 0)) * CELL - y) / dy);
    while (i >= 0 && j >= 0 && i < this.nx && j < this.ny && z + t * rise < this.top) {
      const c = this.cells[i * this.ny + j];
      if (z + t * rise < c.top) {
        for (const b of c.b) if (b.seen !== stamp) { b.seen = stamp; if (blocks(b, x, y, z, dx, dy, rise)) return 0; }
        for (const o of c.t) if (o.seen !== stamp) { o.seen = stamp; light *= Math.exp(-LEAFY * crownPath(o, x, y, z, sun)); }
        if (light < 0.02) return 0;
      }
      if (ni < nj) { t = ni; ni += ti; i += si; } else { t = nj; nj += tj; j += sj; }
    }
    return light;
  }
  /** Mean direct sun on every street segment, sampled about every 4 m at head height. */
  edgeSun(sun) {
    return Float32Array.from(this.edges, (e) => {
      let sum = 0, n = 0;
      for (let i = 0; i + 1 < e.xy.length; i++) {
        const [ax, ay] = e.xy[i], [bx, by] = e.xy[i + 1], d = Math.hypot(bx - ax, by - ay), k = Math.max(1, Math.round(d / 4));
        for (let s = 0; s < k; s++) { const q = (s + 0.5) / k, x = ax + (bx - ax) * q, y = ay + (by - ay) * q; sum += this.light(x, y, this.groundZ(x, y) + HEAD, sun) * d / k; n += d / k; }
      }
      return n ? sum / n : 0;
    });
  }
  nearestNode(x, y) {
    let best = -1, d = 1e9; this.nodes.forEach((n, i) => { const q = Math.hypot(n.x - x, n.y - y); if (q < d) { d = q; best = i; } });
    return { node: best, distance: d };
  }
  /** Cheapest walk from node a to node b. Cost of a segment = length x (1 + preference x exposed share), as in the 2D CoolPath. */
  route(a, b, exposed, preference, edgeSun) {
    const N = this.nodes.length, dist = new Float64Array(N).fill(Infinity), via = new Int32Array(N).fill(-1), from = new Int32Array(N).fill(-1), done = new Uint8Array(N), heap = [[0, a]];
    const push = (v) => { let i = heap.push(v) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[i], heap[c]] = [heap[c], heap[i]]; i = c; } } return top; };
    dist[a] = 0;
    while (heap.length) {
      const [d, n] = pop(); if (done[n]) continue; done[n] = 1; if (n === b) break;
      for (const [id, m] of this.nodes[n].out) { const q = d + this.edges[id].length * (1 + preference * exposed(id)); if (q < dist[m]) { dist[m] = q; via[m] = id; from[m] = n; push([q, m]); } }
    }
    if (!isFinite(dist[b])) return null;
    const steps = []; for (let n = b; n !== a; n = from[n]) steps.unshift([via[n], from[n]]);
    const path = [[this.nodes[a].x, this.nodes[a].y]], edges = []; let length = 0, inSun = 0, canopy = 0;
    for (const [id, start] of steps) {
      const e = this.edges[id]; edges.push(id); length += e.length; inSun += e.length * edgeSun[id]; canopy += e.length * e.canopy;
      path.push(...(e.u === start ? e.xy : [...e.xy].reverse()).slice(1));
    }
    return { path, edges, cost: dist[b], length, sun: inSun, canopy: length ? canopy / length : 0 };
  }
}
/** Does the ray from (x,y,z) hit this building? Pairs of wall crossings are the stretches spent over its footprint. */
function blocks(b, x, y, z, dx, dy, rise) {
  // quick miss: the footprint's box lies to one side of the ray, or behind it
  const s = [(b.ax - x) * dy - (b.ay - y) * dx, (b.bx - x) * dy - (b.ay - y) * dx, (b.ax - x) * dy - (b.by - y) * dx, (b.bx - x) * dy - (b.by - y) * dx];
  if ((s[0] > 0 && s[1] > 0 && s[2] > 0 && s[3] > 0) || (s[0] < 0 && s[1] < 0 && s[2] < 0 && s[3] < 0)) return false;
  const hits = [];
  for (const r of b.rings) for (let i = 0, n = r.length, k = n - 2; i < n; k = i, i += 2) {
    const px = r[k] - x, py = r[k + 1] - y, qx = r[i] - x, qy = r[i + 1] - y, a = px * dy - py * dx, c = qx * dy - qy * dx;
    if ((a > 0) === (c > 0)) continue;
    const f = a / (a - c), t = (px + (qx - px) * f) * dx + (py + (qy - py) * f) * dy; if (t > 0) hits.push(t);
  }
  hits.sort((p, q) => p - q); if (hits.length % 2) hits.unshift(0);
  for (let i = 0; i < hits.length; i += 2) if (z + hits[i] * rise < b.z1 && z + hits[i + 1] * rise > b.z0) return true;
  return false;
}
/** Metres of crown (an ellipsoid) between the point and the sun. */
function crownPath(o, x, y, z, s) {
  const px = (x - o.x) / o.r, py = (y - o.y) / o.r, pz = (z - o.cz) / o.rz, vx = s.x / o.r, vy = s.y / o.r, vz = s.z / o.rz;
  const a = vx * vx + vy * vy + vz * vz, h = px * vx + py * vy + pz * vz, q = h * h - a * (px * px + py * py + pz * pz - 1);
  if (q <= 0) return 0;
  const w = Math.sqrt(q), far = (-h + w) / a; return far <= 0 ? 0 : far - Math.max(0, (-h - w) / a);
}
/** Is (x, y) inside the building's outline (courtyards are outside)? */
export function within(b, x, y) {
  if (x < b.ax || x > b.bx || y < b.ay || y > b.by) return false; let odd = false;
  for (const r of b.rings) for (let i = 0, n = r.length, k = n - 2; i < n; k = i, i += 2)
    if ((r[i + 1] > y) !== (r[k + 1] > y) && x < (r[k] - r[i]) * (y - r[i + 1]) / (r[k + 1] - r[i + 1]) + r[i]) odd = !odd;
  return odd;
}
