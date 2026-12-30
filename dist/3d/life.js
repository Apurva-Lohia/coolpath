// Neighbours, traffic, street lights, grass, flowers and birds for the 300 m square around you.
// neighbours.js and scenery.js come from CoolPath 3D unchanged. They want a square that starts at (0, 0), and they
// drive on the RIGHT, so the neighbours live in a mirror-image square: mirrored back, everybody keeps LEFT.
import * as THREE from "three";
import { makeNeighbours } from "./neighbours.js";
import { hedgeTuft, foliage, plants, lamps, birds } from "./scenery.js";
import { pairs, rand, CARS } from "./town.js";

const S = 300, tuft = hedgeTuft();
export function makeLife({ town, world, scene }) {
  let zone = null;
  const lights = town.raw.lights.map(([x, y, a]) => [x / 10, y / 10, a / 100]);
  function drop() {
    if (!zone) return; const keep = new Set([tuft, zone.model]);
    for (const g of [zone.mirror, zone.plain]) { scene.remove(g); g.traverse(o => { if (o.geometry && !keep.has(o.geometry)) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); }); }
    zone = null;
  }
  function settle(cx, cy) {
    drop(); const ox = cx - S / 2, oy = cy - S / 2, gz = (x, y) => town.groundZ(x + ox, y + oy), here = (x, y, m = 0) => x > ox + m && x < ox + S - m && y > oy + m && y < oy + S - m;
    const plain = new THREE.Group(), mirror = new THREE.Group(); plain.position.set(ox, oy, 0); mirror.position.set(ox + S, oy, 0); mirror.scale.x = -1; scene.add(plain, mirror);
    const flip = (x, y) => [ox + S - x, y - oy], clear = (x, y, r) => x > r && y > r && x < S - r && y < S - r && world.clear(x + ox, y + oy, r);
    const doors = world.blocks.flatMap(k => k.doors || []).filter(d => here(d.x, d.y, 3));
    // where the painted ground is green, plants can grow
    const px = 600, data = world.picture(ox, oy, S, px, false).getContext("2d").getImageData(0, 0, px, px).data;
    const isLawn = (x, y) => { const i = (Math.min(px - 1, Math.max(0, Math.floor((1 - y / S) * px))) * px + Math.min(px - 1, Math.max(0, Math.floor(x / S * px)))) * 4; return data[i + 1] > data[i] + 22; };
    // made-up front gardens: hedge tufts and flower beds beside the doors that have lawn in front
    const hedges = [], beds = [];
    for (const d of doors) {
      const c = Math.cos(d.a), s = Math.sin(d.a), at = (f, u) => [d.x - ox + c * f - s * u, d.y - oy + s * f + c * u];
      for (const u of [-2.6, -1.4, 1.4, 2.6]) beds.push([...at(0.1, u), d.a]);
      if (rand(d.i + 0.9) < 0.5) for (const u of [1.6, 2.5, 3.4, 4.3]) { const [x, y] = at(3.2, u); if (isLawn(x, y) && clear(x, y, 0.6)) hedges.push([x, y, 0, 0.7 + 0.5 * rand(d.i + u)]); }
    }
    if (hedges.length) {
      const m = new THREE.InstancedMesh(tuft, foliage(), hedges.length), o = new THREE.Object3D(), c = new THREE.Color(); m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
      hedges.forEach(([x, y, , h], i) => { o.position.set(x, y, gz(x, y) + h * 0.3); o.rotation.z = i; o.scale.set(0.62, 0.62, h * 0.7); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.set(["#6fb044", "#7fbe4c", "#5f9f3f"][i % 3])); }); plain.add(m);
    }
    const grown = plants(plain, S, gz, isLawn, clear, beds), night = lamps(plain, gz, lights.filter(l => here(l[0], l[1])).map(([x, y, a]) => [x - ox, y - oy, a])), sky = gz(S / 2, S / 2), flock = birds(plain, S);
    // their car is one unit long, wide and high; ours is life-size
    const model = world.carGeometry.clone().scale(1 / 4.4, 1 / 1.76, 1 / 1.44), nowhere = [-900, -900];
    const roads = town.raw.ways.filter(w => w.c).map(w => ({ name: w.n, kind: `highway=${w.c}`, xy: pairs(w.p) })).filter(w => w.xy.some((p, i) => here(...p) || (i && here((p[0] + w.xy[i - 1][0]) / 2, (p[1] + w.xy[i - 1][1]) / 2)))).map(w => ({ ...w, xy: w.xy.map(p => flip(...p)) }));
    const folk = makeNeighbours({ scene: mirror, size: S, roads, groundZ: (x, y) => town.groundZ(ox + S - x, y + oy), clear: (x, y, r) => clear(S - x, y, r),
      hedges: hedges.length ? hedges.map(([x, y, z, h]) => [S - x, y, z, h]) : [[...nowhere, 0, 9]], doors: doors.length ? doors.map(d => { const [x, y] = flip(d.x, d.y); return { x, y, angle: Math.PI - d.a, z: d.z, b: d.i }; }) : [{ x: nowhere[0], y: nowhere[1], angle: 0, z: 0, b: 0 }],
      carGeometry: () => model, paintCar: new THREE.MeshPhongMaterial({ vertexColors: true, specular: "#9fb4c4", shininess: 70 }), carColours: CARS });
    // words would read backwards in a mirror, so turn their pictures round
    mirror.traverse(o => { if (o.geometry?.type === "PlaneGeometry" && o.material?.map) { const uv = o.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); } });
    zone = { cx, cy, ox, oy, mirror, plain, folk, grown, night, flock, sky, model, turn: 0, nightNow: -1 };
    plain.children.filter(o => o.isGroup).forEach(o => { o.userData.bird = true; });
  }
  const local = (p) => ({ x: zone.ox + S - p.x, y: p.y - zone.oy });
  return {
    settle, get zone() { return zone; },
    /** True when you have walked far enough from the middle that the square should follow. */
    stale: (x, y) => !zone || Math.hypot(x - zone.cx, y - zone.cy) > 105,
    update(dt, time, { me, family, dir, above, night, day }) {
      if (!zone) return; const sun = { x: -dir.x, y: dir.y, z: dir.z }, here = local(me);
      zone.folk.update(dt, { me: here, family: family.map(local), sun, above });
      const seen = zone.folk.inView(here, above); for (let n = 0; n < Math.min(3, seen.length); n++) { const o = seen[zone.turn++ % seen.length], x = zone.ox + S - o.x, y = o.y + zone.oy; o.sunny = town.light(x, y, town.groundZ(x, y) + 1.2, dir) > 0.5; }
      zone.flock(time, day); for (const o of zone.plain.children) if (o.userData.bird) o.position.z += zone.sky;
      if (night !== zone.nightNow) zone.night(zone.nightNow = night);
    },
    /** Is a moving car or the bus standing here? */
    hits(x, y, body) { if (!zone) return false; const p = local({ x, y }); return zone.folk.cars.some(({ box: b }) => Math.abs((p.x - b.x) * b.c + (p.y - b.y) * b.s) < b.l - 0.4 + body && Math.abs(-(p.x - b.x) * b.s + (p.y - b.y) * b.c) < b.w - 0.4 + body); },
  };
}
