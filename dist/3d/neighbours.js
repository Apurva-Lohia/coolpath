// Life in the miniature town: neighbours with things to do, and cars driving the mapped streets.
// Nobody walks or drives through the models from the scan: every path is planned around them first.
// It knows nothing about the scan itself, so any town can use it. makeNeighbours() needs:
//   scene, size        a three.js scene (z up, metres) and the length of the square town's side
//   roads              [{ name, kind: "highway=residential", xy: [[x, y], ...] }]; streets that meet share a point
//   groundZ(x, y)      ground height;   clear(x, y, r)  true when nothing solid is within r metres
//   doors              [{ x, y, angle, z, b }] front doors, angle pointing out of the house, b = house number
//   hedges             [[x, y, z, height], ...];   carGeometry(van), paintCar, carColours  how a car looks
// Then call update(dt, { me, family, sun, above }) every frame. Everyone goes home when it gets dark.
import * as THREE from "three";
import { makeCharacter, mesh, tube, ball, box, SKIN_MAT, SHADOW_MAT, layShadow, turnTo } from "./family.js";

const rand = (() => { let s = 20261230; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();   // same town every time
const any = (list) => list[Math.floor(rand() * list.length)];
const SKINS = ["#8a5a3c", "#b97f5b", "#e0ac86", "#f0c8a8", "#6d4530"], TOPS = ["#d9534f", "#3f7fb5", "#5a9367", "#f2b632", "#7b4b94", "#e2643b", "#4a4f57", "#d8d3c4"];
const LEGS = ["#2f3f63", "#4a4f57", "#7a6a52", "#33383d"], HAIR = ["#231a16", "#5b3a22", "#a8783c", "#d9d9dc", "#8c3b1f"], COATS = [["#b8793f", "#7c4d27"], ["#e9e2d2", "#b9ab8d"], ["#3b3634", "#231f1e"], ["#a7a7a5", "#6e6e6c"]];
const adult = (extra = {}) => ({ h: 1.6 + rand() * 0.22, top: any(TOPS), legs: any(LEGS), hair: any(HAIR), skin: any(SKINS), style: any(["short", "long", "bun", "cap", "short"]), beard: rand() < 0.2, ...extra });
const kid = () => ({ h: 1.1 + rand() * 0.25, top: any(TOPS), legs: any(LEGS), hair: any(HAIR.filter(h => h !== "#d9d9dc")), skin: any(SKINS), style: any(["short", "pigtails", "cap"]), head: 1.4 });

export const roadWidth = (kind) => /tertiary|secondary|primary|trunk/.test(kind) ? 11 : /service|track/.test(kind) ? 4 : 8;
const isStreet = (f) => f.kind.startsWith("highway") && !/footway|path|cycleway|steps|pedestrian|service|track/.test(f.kind) && f.xy.length > 1;
const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Points every `gap` metres along a line. */
function resample(xy, gap = 1) {
  const out = [xy[0]]; let need = gap;
  for (let i = 0; i + 1 < xy.length; i++) {
    const l = far(xy[i], xy[i + 1]); let at = need;
    while (at <= l) { out.push(lerp2(xy[i], xy[i + 1], at / l)); at += gap; }
    need = at - l;
  }
  if (far(out[out.length - 1], xy[xy.length - 1]) > gap * 0.3) out.push(xy[xy.length - 1]);
  return out;
}

export function makeNeighbours({ scene, size: S, roads, groundZ, clear, hedges = [], doors, carGeometry, paintCar, carColours }) {
  const town = new THREE.Group(); scene.add(town);
  // ---------- what is in the way ----------
  const leafy = (x, y, r = 0.8) => hedges.some(h => Math.abs(h[0] - x) < r && Math.abs(h[1] - y) < r);
  const streets = roads.filter(isStreet).map(f => ({ name: f.name, w: roadWidth(f.kind), xy: f.xy }));
  const kerbs = streets.flatMap(s => resample(s.xy, 1.5).map(p => ({ p, w: s.w })));
  const nearestStreet = (x, y) => { let d = 1e9, best = null; for (const k of kerbs) { const q = Math.hypot(k.p[0] - x, k.p[1] - y); if (q < d) { d = q; best = k; } } return best && { ...best, d }; };
  const offStreet = (x, y, gap) => { const k = nearestStreet(x, y); return !k || k.d > k.w / 2 + gap; };

  /** Slide a line sideways, metre by metre, so that it misses everything. Returns null where it can't. */
  function lane(line, lo, hi, want, r, soft = null) {
    const n = Math.round((hi - lo) / 0.4) + 1, off = Array.from({ length: n }, (_, k) => lo + k * 0.4), cost = [], from = [], at = [];
    line.forEach((p, i) => {
      const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = far(a, b) || 1, nx = (b[1] - a[1]) / l, ny = -(b[0] - a[0]) / l;   // to the right
      cost.push([]); from.push([]); at.push(off.map(o => [p[0] + nx * o, p[1] + ny * o]));
      off.forEach((o, k) => {
        const [x, y] = at[i][k]; let c = clear(x, y, r) ? Math.abs(o - want) + (soft && soft(x, y) ? 4 : 0) : Infinity, best = 0, arg = k;
        if (i && c < Infinity) { best = Infinity; for (let q = Math.max(0, k - 1); q <= Math.min(n - 1, k + 1); q++) { const v = cost[i - 1][q] + (q === k ? 0 : 0.6); if (v < best) { best = v; arg = q; } } }
        cost[i].push(c + best); from[i].push(arg);
      });
    });
    const last = cost[cost.length - 1]; let k = last.indexOf(Math.min(...last)); if (last[k] === Infinity) return null;
    const out = []; for (let i = line.length - 1; i >= 0; i--) { out.unshift(at[i][k]); k = from[i][k]; }
    return out.map((p, i) => { let x = 0, y = 0, m = 0; for (let q = Math.max(0, i - 2); q <= Math.min(out.length - 1, i + 2); q++) { x += out[q][0]; y += out[q][1]; m++; } return i && i < out.length - 1 && clear(x / m, y / m, r) ? [x / m, y / m] : p; });
  }
  /** Shortest way on foot between two points, around houses, cars and trunks (A* on a 0.5 m grid). */
  function wayOnFoot(a, b) {
    const c = 0.5, pad = 10, x0 = Math.min(a[0], b[0]) - pad, y0 = Math.min(a[1], b[1]) - pad, nx = Math.ceil((Math.abs(a[0] - b[0]) + 2 * pad) / c), ny = Math.ceil((Math.abs(a[1] - b[1]) + 2 * pad) / c);
    const id = (p) => Math.round((p[0] - x0) / c) * ny + Math.round((p[1] - y0) / c), at = (i) => [x0 + Math.floor(i / ny) * c, y0 + (i % ny) * c];
    const open = new Map(), g = new Map([[id(a), 0]]), prev = new Map(), done = new Set(), ok = new Map(), goal = id(b);
    const can = (i) => { if (!ok.has(i)) { const [x, y] = at(i); ok.set(i, clear(x, y, 0.5) ? (leafy(x, y) ? 5 : 1) : 0); } return ok.get(i); };
    open.set(id(a), far(a, b));
    while (open.size && done.size < 3500) {
      let i = -1, f = Infinity; for (const [k, v] of open) if (v < f) { f = v; i = k; }
      open.delete(i); done.add(i);
      if (i === goal) { const path = []; while (i !== undefined) { path.unshift(at(i)); i = prev.get(i); } return path; }
      const ix = Math.floor(i / ny), iy = i % ny;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const jx = ix + dx, jy = iy + dy, j = jx * ny + jy; if (jx < 0 || jy < 0 || jx >= nx || jy >= ny || done.has(j) || !can(j)) continue;
        const v = g.get(i) + Math.hypot(dx, dy) * can(j); if (v < (g.get(j) ?? Infinity)) { g.set(j, v); prev.set(j, i); open.set(j, v + far(at(j), b) / c); }
      }
    }
    return null;
  }

  // ---------- neighbours ----------
  const actors = [], pets = [], things = [], pairs = [];
  function actor(spec, job) { const a = makeCharacter(spec); Object.assign(a, { job, moved: 0, inside: false, arm: null }); scene.add(a.body, a.shade); actors.push(a); return a; }
  function thing(parts, owner) {                          // something that moves along with its owner, with its own shadow
    const m = mesh(parts, SKIN_MAT), shade = new THREE.Mesh(m.geometry, SHADOW_MAT); shade.matrixAutoUpdate = false; shade.frustumCulled = false; shade.renderOrder = 2; m.castShadow = false;
    town.add(m); scene.add(shade); Object.assign(m.userData, { shade, owner }); things.push(m); return m;
  }
  const put = (m, x, y, a = 0) => { m.position.set(x, y, groundZ(x, y)); m.rotation.z = a; };
  const face = (a, x, y) => Math.atan2(y - a.y, x - a.x);
  function* wait(a, s, each) { while (s > 0) { const dt = yield; s -= dt; each?.(dt, s); } }
  function* walkTo(a, pts, speed, each) {
    for (const [x, y] of pts) while (true) {
      const dt = yield, d = Math.hypot(x - a.x, y - a.y), go = Math.min(d, speed * dt);
      if (d > 1e-3) { a.x += (x - a.x) / d * go; a.y += (y - a.y) / d * go; if (d > 0.05) a.heading = turnTo(a.heading, Math.atan2(y - a.y, x - a.x), dt * 7); a.moved += go; }
      each?.(dt); if (d <= go + 1e-3) break;
    }
  }

  // taking the bin from the house to the kerb, and back again later
  function trash(d) {
    const out = [Math.cos(d.angle), Math.sin(d.angle)], start = [d.x + out[0] * 1.1, d.y + out[1] * 1.1], k = nearestStreet(...start);
    if (!k || k.d < k.w / 2 + 3 || k.d > 32) return false;
    const edge = lerp2(k.p, start, (k.w / 2 + 1) / k.d), home = [start[0] - out[1] * 1.5, start[1] + out[0] * 1.5];
    if (![start, edge, home].every(p => clear(...p, 0.5))) return false;
    const way = wayOnFoot(home, edge), toBin = wayOnFoot(start, home); if (!way || !toBin || way.length < 6) return false;
    const a = actor(adult(), "taking the trash out"), col = any(["#2f6b4a", "#2f5f8a", "#4a4f57"]);
    const bin = thing([[box(0.5, 0.52, 0.85, 0, 0, 0.55), col], [box(0.58, 0.58, 0.08, 0.01, 0, 1.01), "#22262a"], [tube(0.1, 0.1, -0.26, 0.26).rotateX(Math.PI / 2).translate(-0.2, 0, 0.1), "#22262a"], [box(0.06, 0.5, 0.05, -0.32, 0, 0.98), "#22262a"]], a);
    put(bin, ...home, d.angle); [a.x, a.y] = start;
    const pull = () => { a.arm = { right: 0.75, left: null }; const x = a.x - Math.cos(a.heading) * 0.75, y = a.y - Math.sin(a.heading) * 0.75; put(bin, x, y, a.heading); bin.rotation.y = -0.32; };
    const drop = () => { a.arm = null; bin.rotation.y = 0; };
    a.script = (function* () {
      yield* wait(a, rand() * 6);
      while (true) {
        a.inside = false; yield* walkTo(a, toBin, 1.3); yield* walkTo(a, way, 1.15, pull); drop(); yield* wait(a, 1.5);
        yield* walkTo(a, [...way].reverse(), 1.35); yield* walkTo(a, [...toBin].reverse(), 1.3); a.inside = true; yield* wait(a, 8 + rand() * 10);
        a.inside = false; yield* walkTo(a, toBin, 1.3); yield* walkTo(a, way, 1.35); yield* wait(a, 1);
        yield* walkTo(a, [...way].reverse(), 1.15, pull); drop(); yield* walkTo(a, [...toBin].reverse(), 1.3); a.inside = true; yield* wait(a, 8 + rand() * 10);
      }
    })();
    return true;
  }

  // a clear stretch of pavement along a street
  const pavements = [];
  for (const s of streets) for (const side of [1, -1]) {
    const line = resample(side > 0 ? s.xy : [...s.xy].reverse()).filter(p => p[0] > 3 && p[1] > 3 && p[0] < S - 3 && p[1] < S - 3);
    const ok = (p, i) => { const q = line[Math.min(i + 1, line.length - 1)], b = line[Math.max(0, i - 1)], l = far(q, b) || 1; for (let o = s.w / 2 + 0.4; o < s.w / 2 + 2.6; o += 0.4) if (clear(p[0] + (q[1] - b[1]) / l * o, p[1] - (q[0] - b[0]) / l * o, 0.45)) return true; return false; };
    let run = []; const runs = [run]; line.forEach((p, i) => { if (ok(p, i)) run.push(p); else runs.push(run = []); });
    for (const r of runs) if (r.length > 25) { const path = lane(r, s.w / 2 + 0.4, s.w / 2 + 2.6, s.w / 2 + 0.9, 0.45, leafy); if (path) pavements.push(path); }
  }
  pavements.sort((a, b) => b.length - a.length);

  function dogWalker(path) {
    const a = actor(adult(), "walking the dog"), [coat, dark] = any(COATS), d = makeCharacter({ dog: true, h: 0.62, coat, dark, size: 0.75 + rand() * 0.4 });
    scene.add(d.body, d.shade); d.owner = a; pets.push(d);
    const lead = new THREE.Line(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3)), new THREE.LineBasicMaterial({ color: "#7b2d26" })); lead.frustumCulled = false; scene.add(lead); a.lead = lead; a.dog = d;
    let i = Math.floor(rand() * path.length); [a.x, a.y] = path[i]; [d.x, d.y] = path[i];
    a.arm = { left: null, right: -0.45 };
    a.script = (function* () {
      while (true) {
        for (; i < path.length;) { const n = 12 + Math.floor(rand() * 25); yield* walkTo(a, path.slice(i, i + n), 1.35); i += n; d.sniff = true; yield* wait(a, 1.5 + rand() * 2.5); d.sniff = false; }
        path = [...path].reverse(); i = 0;
      }
    })();
  }
  function jogger(path) {
    const a = actor(adult({ legs: "#22262a", style: any(["cap", "bun", "short"]) }), "out for a run"); let i = Math.floor(rand() * path.length * 0.8); [a.x, a.y] = path[i]; a.arm = { bent: true };
    a.script = (function* () { while (true) { yield* walkTo(a, path.slice(i), 3.3); path = [...path].reverse(); i = 0; yield* wait(a, 0.6); } })();
  }

  /** A flat, empty piece of lawn, l by w metres, near a house. */
  const used = [];
  function lawn(l, w) {
    for (let t = 0; t < 900; t++) {
      const d = any(doors), r = 3 + rand() * 13, q = rand() * 6.283, x = d.x + r * Math.cos(q), y = d.y + r * Math.sin(q), a = d.angle, c = Math.cos(a), s = Math.sin(a);
      if (used.some(u => Math.hypot(u[0] - x, u[1] - y) < 14)) continue;
      const at = (u, v) => [x + u * c - v * s, y + u * s + v * c]; let good = true;
      for (let u = -l / 2; good && u <= l / 2 + 0.01; u += l / 6) for (let v = -w / 2; good && v <= w / 2 + 0.01; v += w / 4) { const p = at(u, v); good = clear(...p, 0.8) && !leafy(...p) && offStreet(...p, 2.4); }
      if (good) { used.push([x, y]); return at; }
    }
    return null;
  }
  function mower() {
    const at = lawn(7, 5); if (!at) return;
    const a = actor(adult({ style: "cap" }), "mowing the lawn"), m = thing([[box(0.62, 0.52, 0.2, 0, 0, 0.22), "#d9534f"], [box(0.26, 0.26, 0.16, 0.05, 0, 0.4), "#33383d"], [box(0.36, 0.44, 0.3, -0.48, 0, 0.36), "#4a4f57"],
      ...[[-0.24, -0.29], [-0.24, 0.29], [0.24, -0.29], [0.24, 0.29]].map(([x, y]) => [tube(0.11, 0.11, -0.03, 0.03).rotateX(Math.PI / 2).translate(x, y, 0.11), "#22262a"]), [box(0.95, 0.04, 0.04, 0, 0.2, 0).rotateY(0.75).translate(-0.62, 0, 0.62), "#22262a"], [box(0.95, 0.04, 0.04, 0, -0.2, 0).rotateY(0.75).translate(-0.62, 0, 0.62), "#22262a"]], a);
    const rows = []; for (let i = 0; i <= 8; i++) { const v = -2.5 + i * 0.6; rows.push(...(i % 2 ? [at(3.5, v), at(-3.5, v)] : [at(-3.5, v), at(3.5, v)])); }
    [a.x, a.y] = rows[0]; a.arm = { left: -0.75, right: -0.75 }; a.outdoors = [m];
    a.script = (function* () { while (true) { yield* walkTo(a, rows, 1.0, () => put(m, a.x + Math.cos(a.heading) * 1.05, a.y + Math.sin(a.heading) * 1.05, a.heading)); rows.reverse(); yield* wait(a, 2); } })();
  }
  function gardener() {
    for (let t = 0; t < 400; t++) {
      const h = any(hedges), q = rand() * 6.283, x = h[0] + 1.5 * Math.cos(q), y = h[1] + 1.5 * Math.sin(q);
      if (h[3] > 1.7 || !clear(x, y, 0.5) || leafy(x, y) || !offStreet(x, y, 3) || !doors.some(d => Math.hypot(d.x - x, d.y - y) < 14) || used.some(u => Math.hypot(u[0] - x, u[1] - y) < 14)) continue;
      used.push([x, y]); const a = actor(adult({ style: any(["long", "bun", "cap"]) }), "watering the garden"); a.x = x; a.y = y; a.heading = q + Math.PI; a.arm = { left: null, right: -0.95 };
      const can = thing([[tube(0.13, 0.15, 0, 0.26), "#5a9367"], [tube(0.02, 0.03, 0, 0.36).rotateY(0.95).translate(0.12, 0, 0.1), "#5a9367"], [tube(0.012, 0.05, -0.85, 0).rotateY(-0.12).translate(0.43, 0, 0.28), "#a9d8ee"]], a); a.outdoors = [can];
      a.script = (function* () { let c = rand() * 9; while (true) { const dt = yield; c += dt; const look = a.greet ?? q + Math.PI + Math.sin(c * 0.7) * 0.4; a.heading = turnTo(a.heading, look, dt * 4); can.position.set(a.x + Math.cos(a.heading) * 0.5 + Math.sin(a.heading) * 0.24, a.y + Math.sin(a.heading) * 0.5 - Math.cos(a.heading) * 0.24, groundZ(a.x, a.y) + a.spec.h * 0.5); can.rotation.z = a.heading; } })();
      return;
    }
  }
  function ballGame() {
    const at = lawn(8, 2.4); if (!at) return;
    const ends = [at(-3.6, 0), at(3.6, 0)], kids = ends.map(([x, y]) => Object.assign(actor(kid(), "playing football"), { x, y })), toy = thing([[ball(0.16, 0, 0, 0.16), "#f4f4f0"], [ball(0.1, 0.07, 0.03, 0.21), "#33383d"]], kids[0]);
    kids.forEach((k, i) => { k.heading = face(k, ...ends[1 - i]); }); kids[0].outdoors = [toy];
    kids[0].script = (function* () {
      let from = 0;
      while (true) {
        const a = ends[from], b = ends[1 - from], side = (rand() - 0.5) * 1.2, k = kids[from], high = rand() * 1.6, spot = [b[0] - (b[1] - a[1]) / 7.2 * side, b[1] + (b[0] - a[0]) / 7.2 * side]; let t = 0, dt;
        k.kick = 0.35;
        while (t < 1) { dt = yield; t = Math.min(1, t + dt / 1.1); const p = lerp2(a, spot, 0.07 + 0.86 * t); put(toy, ...p, t * 9); toy.position.z += Math.sin(t * Math.PI) * high; const r = kids[1 - from], w = lerp2(b, spot, t); r.moved += Math.hypot(w[0] - r.x, w[1] - r.y); [r.x, r.y] = w; }
        yield* wait(k, 0.5 + rand() * 0.6);
        const r = kids[1 - from]; t = 0; while (t < 1) { dt = yield; t = Math.min(1, t + dt / 0.5); const p = lerp2(spot, b, t); r.moved += Math.hypot(p[0] - r.x, p[1] - r.y); [r.x, r.y] = p; put(toy, ...lerp2(lerp2(a, spot, 0.93), lerp2(a, b, 0.93), t)); }
        from = 1 - from;
      }
    })();
  }
  function chat() {
    for (const p of pavements) for (let i = 10; i < p.length - 10; i += 7) {
      const [x, y] = p[i], [u, v] = [(p[i + 1][0] - x), (p[i + 1][1] - y)], l = Math.hypot(u, v) || 1, two = [[x + u / l * 0.55, y + v / l * 0.55], [x - u / l * 0.55, y - v / l * 0.55]];
      if (!two.every(q => clear(...q, 0.45) && !leafy(...q)) || used.some(q => Math.hypot(q[0] - x, q[1] - y) < 20)) continue;
      used.push([x, y]); const pair = two.map(([a, b]) => Object.assign(actor(adult(), "having a chat"), { x: a, y: b })); let c = 0;
      pair.forEach((a, n) => { const o = pair[1 - n]; a.heading = face(a, o.x, o.y); a.script = (function* () { while (true) { const dt = yield; c += dt / 2; const talking = Math.floor(c / 4) % 2 === n; a.heading = turnTo(a.heading, a.greet ?? face(a, o.x, o.y), dt * 4); a.arm = talking ? { left: -0.5 - 0.3 * Math.sin(c * 5), right: -0.6 + 0.35 * Math.sin(c * 4.1) } : { left: 0, right: 0 }; } })(); });
      return;
    }
  }

  /** Mum and dad out with the baby, side by side where there is room. */
  function pram(path) {
    const pushers = rand() < 0.5 ? ["short", "long"] : ["long", "short"], a = actor(adult({ style: pushers[0], beard: false }), "out with the pram"), b = actor(adult({ style: pushers[1], beard: false }), "out with the pram"), col = any(["#3f7fb5", "#c2476b", "#5a9367"]);
    const wheel = (x, y, r) => [new THREE.TorusGeometry(r, 0.025, 6, 16).rotateX(Math.PI / 2).translate(x, y, r + 0.02), "#22262a"];
    const p = thing([[new THREE.SphereGeometry(0.34, 14, 8, 0, 6.3, Math.PI / 2, Math.PI / 2).rotateX(Math.PI / 2).scale(1.35, 0.8, 0.95).translate(0, 0, 0.8), col], [ball(0.29, 0.02, 0, 0.78, 1.35, 0.78, 0.35), "#fdf3df"], [new THREE.SphereGeometry(0.33, 14, 8, 0, Math.PI, 0, Math.PI).scale(0.95, 0.88, 1).rotateZ(-Math.PI / 2).rotateY(-0.5).translate(0.16, 0, 0.8), col],
      [ball(0.095, 0.2, 0, 0.92), "#e0ac86"], [box(0.62, 0.03, 0.03, 0, 0.22, 0).rotateY(0.5).translate(-0.62, 0, 0.92), "#33383d"], [box(0.62, 0.03, 0.03, 0, -0.22, 0).rotateY(0.5).translate(-0.62, 0, 0.92), "#33383d"], [box(0.04, 0.5, 0.04, -0.9, 0, 1.07), "#33383d"],
      wheel(-0.3, 0.27, 0.17), wheel(-0.3, -0.27, 0.17), wheel(0.32, 0.25, 0.13), wheel(0.32, -0.25, 0.13), [box(0.66, 0.05, 0.05, 0, 0.2, 0.36), "#8d9690"], [box(0.66, 0.05, 0.05, 0, -0.2, 0.36), "#8d9690"]], a);
    let i = Math.floor(rand() * path.length * 0.6); [a.x, a.y] = path[i]; [b.x, b.y] = path[i]; a.arm = { left: -0.85, right: -0.85 }; pairs.push([a, b]);
    a.script = (function* () { const roll = () => put(p, a.x + Math.cos(a.heading) * 1.2, a.y + Math.sin(a.heading) * 1.2, a.heading); while (true) { for (; i < path.length;) { const n = 25 + Math.floor(rand() * 30); yield* walkTo(a, path.slice(i, i + n), 1.2, roll); i += n; yield* wait(a, 1 + rand() * 2); } path = [...path].reverse(); i = 0; } })();
  }
  /** Cyclists keep to the right-hand edge of the street and turn around at the end. */
  function cyclists() {
    let made = 0;
    for (const s of [...streets].sort((a, b) => b.xy.length * b.w - a.xy.length * a.w)) {
      if (made >= 3) return; const line = resample(s.xy).filter(p => p[0] > 4 && p[1] > 4 && p[0] < S - 4 && p[1] < S - 4); if (line.length < 45) continue;
      const go = lane(line, s.w / 2 - 2.2, s.w / 2 - 0.6, s.w / 2 - 1, 0.6), back = lane([...line].reverse(), s.w / 2 - 2.2, s.w / 2 - 0.6, s.w / 2 - 1, 0.6); if (!go || !back) continue;
      for (let n = 0; n < (made ? 1 : 2); n++, made++) {
        const small = made === 1, a = actor(small ? { ...kid(), h: 1.35, style: "cap" } : adult({ style: "cap", top: ["#e2643b", "#d9f03c"][made % 2] }), "cycling"), k = small ? 0.8 : 1, col = ["#d9534f", "#3f7fb5", "#f2b632"][made], bar = (x0, z0, x1, z1, r = 0.025) => { const l = Math.hypot(x1 - x0, z1 - z0); return [tube(r, r, -l / 2, l / 2).rotateY(Math.atan2(x1 - x0, z1 - z0)).translate((x0 + x1) / 2, 0, (z0 + z1) / 2), col]; };
        const wheel = (x) => [[new THREE.TorusGeometry(0.33, 0.025, 6, 22).rotateX(Math.PI / 2).translate(x, 0, 0.35), "#22262a"], ...[0, 1, 2].map(q => [box(0.62, 0.008, 0.008, 0, 0, 0).rotateY(q * 1.047).translate(x, 0, 0.35), "#b9c0c4"])];
        const bike = thing([...wheel(-0.52), ...wheel(0.52), bar(-0.52, 0.35, -0.05, 0.34), bar(-0.05, 0.34, -0.2, 0.86), bar(-0.17, 0.78, 0.4, 0.82), bar(-0.05, 0.34, 0.4, 0.78), bar(-0.52, 0.35, -0.17, 0.78), bar(0.52, 0.35, 0.36, 1), [box(0.05, 0.48, 0.04, 0.36, 0, 1.02), "#22262a"], [box(0.26, 0.14, 0.06, -0.22, 0, 0.9), "#22262a"]], a);
        bike.scale.setScalar(k); a.arm = { ride: true, left: -1.05, right: -1.05 }; a.lift = 0.93 * k - 0.84 * a.spec.h / 1.75 + 0.02; a.bike = true; a.pace = small ? 3.2 : 4.6;
        let path = go, other = back, i = Math.floor((0.1 + 0.35 * n + 0.2 * rand()) * path.length); [a.x, a.y] = path[i];
        a.script = (function* () { const ride = () => put(bike, a.x + Math.cos(a.heading) * 0.2 * k, a.y + Math.sin(a.heading) * 0.2 * k, a.heading); while (true) { yield* walkTo(a, path.slice(i), a.pace, ride); [path, other] = [other, path]; i = 0; while (cars.some(c => !(c.pause > 0) && c.v > 0.5 && Math.hypot(c.x - a.x, c.y - a.y) < 18)) yield; yield* walkTo(a, [path[0]], 2.4, ride); } })();
      }
    }
  }
  /** A girl selling lemonade by the pavement in front of her house, and neighbours who come to buy a cup. */
  function lemonade() {
    for (const d of doors) {
      const k = nearestStreet(d.x, d.y); if (!k || k.d < k.w / 2 + 6 || k.d > 30) continue;
      const out = [(k.p[0] - d.x) / k.d, (k.p[1] - d.y) / k.d], at = (f, side = 0) => [k.p[0] - out[0] * f - out[1] * side, k.p[1] - out[1] * f + out[0] * side], spot = k.w / 2 + 3.4, [x, y] = at(spot);
      if (![[0, 0], [0, 1.3], [0, -1.3], [1.2, 0], [-1.2, 0], [-1.2, 1]].every(([f, s]) => clear(...at(spot + f, s), 0.5) && !leafy(...at(spot + f, s))) || used.some(u => Math.hypot(u[0] - x, u[1] - y) < 12)) continue;
      const shop = town.children.length, a0 = Math.atan2(out[1], out[0]), stripes = []; used.push([x, y]);
      for (let i = 0; i < 8; i++) stripes.push([box(1.25, 0.25, 0.05, 0, -0.875 + i * 0.25, 0).rotateY(0.22).translate(0, 0, 2.12), i % 2 ? "#ffffff" : "#ffd21f"], [box(0.03, 0.25, 0.18, 0.61, -0.875 + i * 0.25, 1.91), i % 2 ? "#ffffff" : "#ffd21f"]);
      const wood = "#c98f55", stand = thing([[box(0.7, 1.9, 0.06, 0, 0, 0.86), wood], [box(0.05, 1.86, 0.76, 0.3, 0, 0.46), "#ffe678"], ...[[-0.32, -0.92], [-0.32, 0.92], [0.32, -0.92], [0.32, 0.92]].map(([u, v]) => [box(0.06, 0.06, 2.1, u, v, 1.05), "#fbf8ef"]), ...stripes,
        [tube(0.1, 0.12, 0.89, 1.2, 0, 0.45), "#ffe45c"], [tube(0.11, 0.11, 1.2, 1.23, 0, 0.45), "#ffffff"], ...[0, 1, 2, 3].map(i => [tube(0.045, 0.035, 0.89, 1.0, 0.12, -0.05 - i * 0.14), i % 2 ? "#ffffff" : "#ffe45c"]), ...[0, 1, 2, 3, 4].map(i => [ball(0.055, -0.1 + 0.09 * (i % 2), 0.72 - 0.05 * i, 0.94 + 0.03 * (i % 3), 1.25), "#ffd21f"])], null);
      put(stand, x, y, a0);
      const cv = document.createElement("canvas"); cv.width = 512; cv.height = 160; const c = cv.getContext("2d"); c.fillStyle = "#fffdf2"; c.fillRect(0, 0, 512, 160); c.strokeStyle = "#f2b632"; c.lineWidth = 12; c.strokeRect(6, 6, 500, 148); c.fillStyle = "#1f5c3a"; c.textAlign = "center"; c.font = '800 76px "Comic Sans MS", "Segoe UI", sans-serif'; c.fillText("LEMONADE", 256, 82, 470); c.fillStyle = "#e2643b"; c.font = '800 44px "Comic Sans MS", "Segoe UI", sans-serif'; c.fillText("50¢ a cup", 256, 132);
      const pic = new THREE.CanvasTexture(cv); pic.colorSpace = THREE.SRGBColorSpace; const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.47).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(0.34, 0, 0.5), new THREE.MeshLambertMaterial({ map: pic })); stand.add(sign);
      const girl = actor({ h: 1.25, top: "#ff7fb0", legs: "#ff7fb0", skirt: true, hair: "#5b3a22", skin: "#e0ac86", style: "pigtails", head: 1.35 }, "selling lemonade"); [girl.x, girl.y] = at(spot + 0.75); girl.heading = a0; let c0 = 0; stand.userData.owner = girl;
      const served = { at: null }; girl.script = (function* () { while (true) { const dt = yield; c0 += dt; girl.arm = served.at ? { left: null, right: -1.15 + 0.2 * Math.sin(c0 * 4) } : { left: -0.5, right: -0.5 }; girl.wavesNow = !served.at && c0 % 7 < 2.2; girl.heading = turnTo(girl.heading, a0, dt * 4); } })();
      // customers come from their own front doors, one after the other
      const front = at(spot - 1.05), homes = doors.filter(q => q !== d && Math.hypot(q.x - x, q.y - y) < 45).sort((p, q) => Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y)); let customers = 0;
      for (const h of homes) { if (customers >= 3) break; const step = [h.x + Math.cos(h.angle) * 1.1, h.y + Math.sin(h.angle) * 1.1]; if (!clear(...step, 0.5)) continue; const way = wayOnFoot(step, front); if (!way) continue;
        const n = customers++, a = actor(n === 1 ? kid() : adult(), "buying lemonade"); [a.x, a.y] = step; a.inside = true;
        a.script = (function* () { yield* wait(a, 1 + n * 17); while (true) { a.inside = false; yield* walkTo(a, way, 1.4); while (served.at) yield* wait(a, 0.5); served.at = a; yield* wait(a, 2.5, (dt) => { a.heading = turnTo(a.heading, a0 + Math.PI, dt * 6); a.arm = { left: null, right: -1.1 }; }); served.at = null; yield* wait(a, 4, () => { a.arm = { left: null, right: -2.15 }; }); a.arm = null; yield* walkTo(a, [...way].reverse(), 1.4); a.inside = true; yield* wait(a, 14 + rand() * 25); } })();
      }
      return;
    }
  }

  const turns = [...doors].sort((a, b) => ((a.b * 7919) % 101) - ((b.b * 7919) % 101)); let bins = 0;
  for (const d of turns) { if (bins >= 4) break; if (!used.some(u => Math.hypot(u[0] - d.x, u[1] - d.y) < 25) && trash(d)) { bins++; used.push([d.x, d.y]); } }
  pavements.slice(0, 7).forEach((p, i) => [pram, dogWalker, dogWalker, jogger, pram, dogWalker, jogger][i](p));
  lemonade(); mower(); gardener(); gardener(); ballGame(); chat(); cyclists();

  // ---------- moving cars ----------
  const key = (p) => `${Math.round(p[0] * 5)},${Math.round(p[1] * 5)}`, uses = new Map(), exits = new Map(), M = 2.6;
  for (const s of streets) s.xy.forEach((p, i) => uses.set(key(p), (uses.get(key(p)) || 0) + (i && i < s.xy.length - 1 ? 2 : 1)));
  const inTile = (p) => p[0] > M && p[1] > M && p[0] < S - M && p[1] < S - M;
  const lanes = [];
  for (const s of streets) {
    let part = [s.xy[0]]; const parts = [];
    for (let i = 1; i < s.xy.length; i++) { part.push(s.xy[i]); if (i === s.xy.length - 1 || uses.get(key(s.xy[i])) > 2) { parts.push(part); part = [s.xy[i]]; } }
    for (const q of parts) for (const xy of [q, [...q].reverse()]) {
      const line = resample(xy).filter(inTile), a = key(xy[0]), b = key(xy[xy.length - 1]); if (line.length < 3) continue;
      const joinA = uses.get(a) > 1 && inTile(xy[0]), joinB = uses.get(b) > 1 && inTile(xy[xy.length - 1]), cut = Math.max(0, Math.min(6, Math.floor((line.length - 3) / Math.max(1, joinA + joinB))));
      const mid = line.slice(joinA ? cut : 0, joinB ? -cut : undefined); if (mid.length < 2) continue;
      const path = lane(mid, -(s.w / 2 - 1.3), s.w / 2 - 1.3, Math.min(2, s.w / 4), 1.15); if (!path) continue;
      const border = (p) => Math.min(p[0], p[1], S - p[0], S - p[1]) < M + 3;
      const l = { a, b, path, enters: !joinA && border(line[0]), leaves: !joinB && border(line[line.length - 1]) }; lanes.push(l);
      if (joinA) { if (!exits.has(a)) exits.set(a, []); exits.get(a).push(l); }
    }
  }
  /** The curve through a junction from one lane to the next, or null when something stands in it. */
  function bend(p, q) {
    const a = p[p.length - 1], b = q[0], u = [a[0] - p[p.length - 2][0], a[1] - p[p.length - 2][1]], v = [q[1][0] - b[0], q[1][1] - b[1]], det = u[0] * v[1] - u[1] * v[0], d = far(a, b);
    let c = lerp2(a, b, 0.5); if (Math.abs(det) > 0.3) { const t = ((b[0] - a[0]) * v[1] - (b[1] - a[1]) * v[0]) / det; if (t > 0 && t < d * 1.5) c = [a[0] + u[0] * t, a[1] + u[1] * t]; }
    const out = []; for (let i = 1; i < 12; i++) out.push(lerp2(lerp2(a, c, i / 12), lerp2(c, b, i / 12), i / 12));
    return out.every(([x, y]) => clear(x, y, 1.05)) ? out : null;
  }
  // only take turns that lead out of town again, so nobody gets stuck in a dead end
  for (const l of lanes) l.next = (exits.get(l.b) || []).filter(q => q.b !== l.a).map(q => [q, bend(l.path, q.path)]).filter(q => q[1]);
  const through = new Set(lanes.filter(l => l.leaves)); for (let grew = true; grew;) { grew = false; for (const l of lanes) if (!through.has(l) && l.next.some(q => through.has(q[0]))) { through.add(l); grew = true; } }
  const drives = [];
  for (const start of lanes.filter(l => l.enters)) for (let t = 0; t < 14; t++) {
    let l = start, path = [...l.path], ok = false, steps = 0;
    while (steps++ < 14) {
      if (l.leaves) { ok = true; break; }
      const next = l.next.filter(q => through.has(q[0])); if (!next.length) break;
      const [q, curve] = any(next); path = [...path, ...curve, ...q.path]; l = q;
    }
    if (ok && path.length > 40) { const p = resample(path); if (!drives.some(d => far(d[0], p[0]) < 1 && Math.abs(d.length - p.length) < 3)) drives.push(p); }
  }
  const cars = [], CARS = Math.min(7, drives.length * 2);
  for (let i = 0; i < CARS; i++) {
    const van = i % 5 === 4, spec = van ? [5.6, 2.05, 2.5] : [4.4, 1.85, 1.5], body = new THREE.Group(), shade = new THREE.Group(), geo = carGeometry(van);
    const m = new THREE.Mesh(geo, paintCar.clone()); m.material.color.set(carColours[(i * 4 + 1) % carColours.length]); m.receiveShadow = true; m.scale.set(...spec); body.add(m);
    const flat = new THREE.Mesh(geo, SHADOW_MAT); flat.scale.set(...spec); flat.renderOrder = 2; flat.frustumCulled = false; shade.add(flat); shade.matrixAutoUpdate = false; scene.add(body, shade);
    const drive = drives[i % drives.length], c = { body, shade, drive, at: (drive.length - 1) * (0.05 + 0.9 * rand()), v: 6, top: 7 + rand() * 2.5, x: 0, y: 0, z: 0, heading: 0, stuck: 0, pushy: 0, pause: 0, length: spec[0], sunny: true,
      box: { x: -99, y: -99, c: 1, s: 0, l: spec[0] / 2 + 0.4, w: spec[1] / 2 + 0.4 } };
    cars.push(c);
  }
  // ---------- the school bus ----------
  /** Stops where children can walk home: a kerb on its right with a few front doors within reach. */
  const bus = (function () {
    let best = null;
    const straight = [...drives].sort((a, b) => b.length - a.length).slice(0, 12);
    for (const d of straight) {
      if (!d.every(([x, y]) => clear(x, y, 1.25))) continue;
      for (let i = 22; i < d.length - 16; i += 6) {
        const [p, q] = [d[i], d[i + 2]], l = far(p, q) || 1, h = [(q[0] - p[0]) / l, (q[1] - p[1]) / l], right = [h[1], -h[0]], f = d[i - 8]; if (Math.abs((p[0] - f[0]) * right[0] + (p[1] - f[1]) * right[1]) > 0.8) continue;   // on a straight bit
        const s = nearestStreet(...p), off = Math.abs((p[0] - s.p[0]) * right[0] + (p[1] - s.p[1]) * right[1]), exit = [p[0] + h[0] * 3 + right[0] * 1.75, p[1] + h[1] * 3 + right[1] * 1.75], kerb = [p[0] + h[0] * 3 + right[0] * (s.w / 2 - off + 1.3), p[1] + h[1] * 3 + right[1] * (s.w / 2 - off + 1.3)]; if (!clear(...exit, 0.4) || !clear(...kerb, 0.7)) continue;
        const near = doors.map(o => [o, [o.x + Math.cos(o.angle) * 1.1, o.y + Math.sin(o.angle) * 1.1]]).filter(([, e]) => far(e, kerb) < 32 && ((e[0] - p[0]) * right[0] + (e[1] - p[1]) * right[1]) > 2 && clear(...e, 0.5)).sort((a, b) => far(a[1], kerb) - far(b[1], kerb));
        if (near.length > (best?.near.length || 0)) best = { d, i, near, exit, kerb, side: Math.atan2(right[1], right[0]), h };
      }
    }
    if (!best) return null;
    const ways = best.near.slice(0, 6).map(([, e]) => wayOnFoot(best.kerb, e)).filter(Boolean).slice(0, 3); if (!ways.length) return null;
    const yellow = "#ffb81c", black = "#22262a", glass = "#39464f", parts = [[box(7.4, 2.3, 1.75, -0.6, 0, 1.55), yellow], [box(7.2, 2.1, 0.25, -0.6, 0, 2.5), yellow], [box(1.5, 2.0, 0.85, 3.75, 0, 1.1), yellow], [box(0.08, 1.9, 0.75, 3.12, 0, 1.95), glass], [box(9, 2.34, 0.08, 0, 0, 1.0), black], [box(7.42, 2.33, 0.06, -0.6, 0, 1.42), black], [box(0.14, 2.3, 0.22, 4.52, 0, 0.6), black], [box(0.14, 2.3, 0.22, -4.36, 0, 0.6), black], [box(0.06, 1.1, 0.3, 3.12, 0, 2.47), "#fff6d8"]];
    for (const y of [-1.16, 1.16]) for (let i = 0; i < 7; i++) parts.push([box(0.78, 0.03, 0.6, -3.75 + i * 0.98, y, 1.95), glass]);
    for (const x of [-2.6, 3.1]) for (const y of [-1, 1]) parts.push([tube(0.48, 0.48, -0.15, 0.15).rotateX(Math.PI / 2).translate(x, y, 0.48), black], [tube(0.2, 0.2, -0.16, 0.16).rotateX(Math.PI / 2).translate(x, y, 0.48), "#c8cdd0"]);
    for (const x of [3.1, -4.3]) for (const y of [-0.85, 0.85]) parts.push([ball(0.11, x, y, 2.52), "#8c1f1f"]);
    parts.push([box(0.72, 0.04, 1.75, 2.6, -1.17, 1.35), glass]);
    const body = new THREE.Group(), shade = new THREE.Group(), m = mesh(parts, SKIN_MAT); body.add(m); const flat = new THREE.Mesh(m.geometry, SHADOW_MAT); flat.renderOrder = 2; flat.frustumCulled = false; shade.add(flat); shade.matrixAutoUpdate = false;
    const cv = document.createElement("canvas"); cv.width = 512; cv.height = 64; const c = cv.getContext("2d"); c.fillStyle = yellow; c.fillRect(0, 0, 512, 64); c.fillStyle = black; c.font = '800 50px "Segoe UI", sans-serif'; c.textAlign = "center"; c.fillText("SCHOOL BUS", 256, 50); const pic = new THREE.CanvasTexture(cv); pic.colorSpace = THREE.SRGBColorSpace;
    for (const y of [-1, 1]) { const t = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.32).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ map: pic })); if (y > 0) t.rotation.z = Math.PI; t.position.set(-1.2, y * 1.18, 1.2); body.add(t); }
    const stop = mesh([[tube(0.34, 0.34, -0.02, 0.02).rotateX(Math.PI / 2), "#c4161c"], [box(0.36, 0.06, 0.09, 0, 0, 0), "#ffffff"]], SKIN_MAT), hinge = new THREE.Group(); stop.position.set(-0.4, 0, 0); stop.rotation.z = 0; hinge.position.set(2.5, 1.2, 1.55); hinge.add(stop); body.add(hinge);
    const red = new THREE.MeshBasicMaterial({ color: "#ff2a1a" }), lights = [3.1, -4.3].flatMap(x => [-0.85, 0.85].map(y => { const q = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6).translate(x, y, 2.52), red); body.add(q); return q; }));
    scene.add(body, shade);
    const b = { body, shade, drive: best.d, at: Math.max(0, best.i - 45), v: 6, top: 7, x: 0, y: 0, z: 0, heading: 0, stuck: 0, pushy: 0, pause: 0, length: 9, sunny: true, box: { x: -99, y: -99, c: 1, s: 0, l: 4.9, w: 1.55 }, isBus: true, stopAt: best.i, done: false, open: false, timer: 0, hinge, lights };
    const drop = best.exit, parent = actor(adult({ style: "long", beard: false }), "meeting the school bus"), wait0 = [best.kerb[0] + best.h[0] * 1.2, best.kerb[1] + best.h[1] * 1.2], stand = clear(...wait0, 0.45) ? wait0 : best.kerb; [parent.x, parent.y] = stand; parent.heading = best.side + Math.PI;
    b.kids = ways.map((way, n) => { const a = actor({ ...kid(), bag: any(["#c2476b", "#3f7fb5", "#5a9367", "#f2b632"]) }, "home from school"); a.inside = true; a.x = way[way.length - 1][0]; a.y = way[way.length - 1][1];
      a.script = (function* () { while (true) { while (!b.open) yield; yield* wait(a, 1 + n * 2.2); [a.x, a.y] = drop; a.heading = best.side; a.inside = false; a.wavesNow = true; yield* walkTo(a, [best.kerb], 1.5); a.wavesNow = false; a.off = true; yield* walkTo(a, way, n ? 2.3 : 1.35); a.inside = true; while (b.open) yield; } })(); return a; });
    parent.script = (function* () { while (true) { while (!b.open) { const dt = yield; parent.heading = turnTo(parent.heading, best.side + Math.PI, dt * 4); } parent.wavesNow = true; while (!b.kids[0].off) yield; parent.wavesNow = false; yield* walkTo(parent, ways[0], 1.25); parent.inside = true; yield* wait(parent, 9); while (b.open) yield; parent.inside = false; yield* walkTo(parent, [...ways[0]].reverse(), 1.4); yield* walkTo(parent, [stand], 1.2); } })();
    cars.push(b); return b;
  })();
  const point = (d, s) => { const k = Math.max(0, Math.min(d.length - 1.001, s)), i = Math.floor(k); return lerp2(d[i], d[i + 1], k - i); };
  function driveCar(c, dt, walkers) {
    if (c.isBus) {
      const out = c.open ? Math.PI / 2 : 0; c.hinge.rotation.z += (out - c.hinge.rotation.z) * Math.min(1, dt * 4); const blink = Math.floor(performance.now() / 400) % 2; c.lights.forEach((q, i) => { q.visible = c.open && i % 2 === blink; });
      if (c.open) { c.timer += dt; c.v = 0; if (c.timer > 7 && c.kids.every(k => k.off)) { c.open = false; c.done = true; } return; }
    }
    if (c.pause > 0) { c.pause -= dt; if (c.pause > 0) return; c.at = 0; c.v = 6; c.done = false; c.kids?.forEach(k => { k.off = false; }); if (cars.some(o => o !== c && !(o.pause > 0) && far([o.x, o.y], c.drive[0]) < 9)) { c.pause = 1.5; return; } }
    const nose = c.length / 2, reach = 3 + c.v * 0.9; let block = 0;
    for (let s = 0; s <= reach && !block; s += 0.8) {
      const [x, y] = point(c.drive, c.at + nose + s); if (c.at + nose + s > c.drive.length - 1) break;
      if (walkers.some(p => Math.abs(p.x - x) < 1.7 && Math.abs(p.y - y) < 1.7 && Math.hypot(p.x - x, p.y - y) < 1.7)) block = 1;
      else if (cars.some(o => o !== c && !(o.pause > 0) && Math.hypot(o.x - x, o.y - y) < 2.5 && (c.pushy <= 0 || Math.cos(o.heading - c.heading) > 0.7))) block = 2;
    }
    let slow = c.top; for (const a of actors) if (a.bike && !a.inside && Math.hypot(a.x - c.x, a.y - c.y) < 11 && Math.cos(a.heading - c.heading) > 0.7 && (a.x - c.x) * Math.cos(c.heading) + (a.y - c.y) * Math.sin(c.heading) > 0 && Math.abs(-(a.x - c.x) * Math.sin(c.heading) + (a.y - c.y) * Math.cos(c.heading)) < 1.7) slow = Math.min(slow, a.pace * 0.9);
    // in BC everyone stops for a school bus with its red lights on
    if (bus?.open && c !== bus) { const dx = bus.x - c.x, dy = bus.y - c.y; if (Math.hypot(dx, dy) < 17 && dx * Math.cos(c.heading) + dy * Math.sin(c.heading) > 5) block = 1; }
    if (c.isBus && !c.done) { const left = c.stopAt - c.at; if (left < 0.4) { c.v = 0; c.open = true; c.timer = 0; return; } slow = Math.min(slow, Math.sqrt(3.2 * left) + 0.4); }
    const p = point(c.drive, c.at), q = point(c.drive, c.at + 3), r = point(c.drive, c.at + 8), h1 = Math.atan2(q[1] - p[1], q[0] - p[0]), h2 = Math.atan2(r[1] - q[1], r[0] - q[0]), curve = Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1)));
    const want = block ? 0 : Math.min(slow, c.top / (1 + 2.2 * curve)); c.v += Math.max(-9 * dt, Math.min(3 * dt, want - c.v)); if (block && c.v < 0.3) c.v = 0;
    c.stuck = block === 2 && c.v < 0.2 ? c.stuck + dt : 0; if (c.stuck > 3 + (cars.indexOf(c) % 4)) { c.pushy = 4; c.stuck = 0; } c.pushy -= dt;   // someone has to go first
    c.at += c.v * dt;
    if (c.at >= c.drive.length - 1.5) { if (!c.isBus) c.drive = any(drives); c.pause = 1 + rand() * 5; c.body.visible = c.shade.visible = false; c.box.x = -99; c.x = -99; return; }
    const back = point(c.drive, c.at - nose * 0.6), front = point(c.drive, c.at + nose * 0.6), here = point(c.drive, c.at);
    [c.x, c.y] = here; if (far(front, back) > 0.2) c.heading = Math.atan2(front[1] - back[1], front[0] - back[0]); c.z = groundZ(c.x, c.y);
    Object.assign(c.box, { x: c.x, y: c.y, c: Math.cos(c.heading), s: Math.sin(c.heading) });
    const slope = (groundZ(...front) - groundZ(...back)) / Math.max(1, far(front, back)); c.body.position.set(c.x, c.y, c.z); c.body.rotation.set(0, -Math.atan(slope), c.heading, "ZYX");
  }

  let on = true, awake = true; const NEAR = 110, SHADE_NEAR = 55;
  function setOn(v) { on = v; if (!v) hideAll(); }
  function hideAll() { { for (const o of [...actors, ...pets, ...cars]) o.body.visible = o.shade.visible = false; for (const m of things) m.visible = m.userData.shade.visible = false; for (const a of actors) if (a.lead) a.lead.visible = false; for (const c of cars) c.box.x = -99; } }
  /** Move everyone by dt seconds. `me` is where you stand, `family` whoever is with you, `sun` points at the sun. */
  function update(dt, { me, family, sun, above }) {
    if (!on) return;
    // when the sun is almost down everybody goes inside and the streets are empty until morning
    if (sun.z < 0.07) { if (awake) hideAll(); awake = false; return; }
    awake = true; for (const m of things) m.visible = true;
    for (const a of actors) {
      const close = Math.hypot(a.x - me.x, a.y - me.y); a.moved = 0;
      a.greet = !above && close < 6 && close > 0.5 ? face(a, me.x, me.y) : null;             // they wave when you come close
      a.waving = a.greet !== null || !!a.wavesNow;
    }
    for (const a of actors) a.script?.next(dt);
    for (const a of actors) {
      const home = a.inside; a.z = groundZ(a.x, a.y);
      a.body.visible = !home && (above || Math.hypot(a.x - me.x, a.y - me.y) < NEAR); if (home) a.sunny = false;
      for (const m of a.outdoors || []) m.visible = !home;
      if (a.kick > 0) a.kick -= dt;
      a.pose(dt, a.moved, sun); if (Math.hypot(a.x - me.x, a.y - me.y) > SHADE_NEAR && !above) a.shade.visible = false;
    }
    for (const [a, b] of pairs) {                         // the other parent walks alongside, or behind where it is narrow
      const c = Math.cos(a.heading), s = Math.sin(a.heading); let t = [a.x + s * 0.8 + c * 0.15, a.y - c * 0.8 + s * 0.15]; if (!clear(...t, 0.35)) { t = [a.x - s * 0.8, a.y + c * 0.8]; if (!clear(...t, 0.35)) t = [a.x - c * 1.1, a.y - s * 1.1]; }
      const gap = Math.hypot(t[0] - b.x, t[1] - b.y), go = Math.min(gap, Math.max(1.3, gap * 2) * dt); if (gap > 0.1) { b.x += (t[0] - b.x) / gap * go; b.y += (t[1] - b.y) / gap * go; b.moved = go; } b.heading = turnTo(b.heading, gap > 0.5 ? Math.atan2(t[1] - b.y, t[0] - b.x) : a.heading, dt * 5);
      b.pose(dt, b.moved, sun); if (!b.body.visible) b.shade.visible = false;
    }
    for (const m of things) { const q = m.userData.shade, o = m.userData.owner; q.visible = m.visible && !!o?.sunny && (above || Math.hypot(m.position.x - me.x, m.position.y - me.y) < SHADE_NEAR); if (q.visible) layShadow(q, { x: m.position.x, y: m.position.y, z: groundZ(m.position.x, m.position.y) - 0.01, heading: m.rotation.z }, sun, m.scale.x); }
    for (const d of pets) {
      const o = d.owner, c = Math.cos(o.heading), s = Math.sin(o.heading), side = d.sniff ? 0.9 : 0.55, ahead = d.sniff ? 0.4 : 1.1, tx = o.x + c * ahead + s * side, ty = o.y + s * ahead - c * side, gap = Math.hypot(tx - d.x, ty - d.y), go = Math.min(gap, Math.max(1.35, gap * 2.5) * dt * 1.1);
      if (gap > 0.12) { d.x += (tx - d.x) / gap * go; d.y += (ty - d.y) / gap * go; d.heading = turnTo(d.heading, gap > 0.3 ? Math.atan2(ty - d.y, tx - d.x) : o.heading, dt * 6); }
      d.z = groundZ(d.x, d.y); d.body.visible = o.body.visible; d.sunny = o.sunny; d.pose(dt, gap > 0.12 ? go : 0, sun, d.spec.size); d.shade.visible &&= o.shade.visible;
      const p = o.lead.geometry.attributes.position; o.lead.visible = o.body.visible; p.setXYZ(0, o.x + c * 0.32 + s * 0.24, o.y + s * 0.32 - c * 0.24, o.z + o.spec.h * 0.52); p.setXYZ(1, d.x + Math.cos(d.heading) * 0.28 * d.spec.size, d.y + Math.sin(d.heading) * 0.28 * d.spec.size, d.z + 0.47 * d.spec.size); p.needsUpdate = true;
    }
    const walkers = [me, ...family, ...actors.filter(a => !a.inside), ...pets];
    for (const c of cars) {
      driveCar(c, dt, walkers); c.body.visible = !(c.pause > 0);
      c.shade.visible = c.body.visible && c.sunny && sun.z > 0.06 && (above || Math.hypot(c.x - me.x, c.y - me.y) < NEAR);
      if (c.shade.visible) layShadow(c.shade, c, sun);
    }
  }
  /** Those near enough for it to matter whether they stand in the sun. */
  const inView = (me, above) => on && awake ? [...actors, ...cars].filter(o => o.body.visible && (above || Math.hypot(o.x - me.x, o.y - me.y) < SHADE_NEAR)) : [];
  return { update, setOn, inView, actors, pets, cars, bus, drives, pavements };
}
