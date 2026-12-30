// Walking through the town: camera, keys, family, sun light, route ribbons. Adapted from CoolPath 3D's Walk view.
import * as THREE from "three";
import { OrbitControls } from "../vendor/OrbitControls.js";
import { FAMILY, makeCharacter, portraits } from "./family.js";
import { makeTown } from "./town.js";
import { makeLife } from "./life.js";
import { U, makeSky } from "./scenery.js";
import { sunVector } from "./engine.mjs";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), RUN = 2, SEE = 380;
const turnTo = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * Math.min(1, k);

export function makeWalk({ town, view, onStatus, onPick, isPicking }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true, powerPreference: "high-performance" });
  let sharp = Math.min(devicePixelRatio, 1.5); renderer.setPixelRatio(sharp); view.appendChild(renderer.domElement);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene(); scene.fog = new THREE.Fog("#bfe0f2", 140, SEE);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 3000); camera.up.set(0, 0, 1);
  const orbit = new OrbitControls(camera, renderer.domElement); orbit.enableDamping = true; orbit.maxPolarAngle = 1.4; orbit.minDistance = 20; orbit.maxDistance = 700; orbit.enabled = false;
  const world = makeTown(town, scene, renderer), life = makeLife({ town, world, scene }), gz = (x, y) => town.groundZ(x, y), free = world.free;

  // ---------- sun ----------
  const heaven = makeSky(scene), sky = new THREE.HemisphereLight("#e4f0ff", "#c4bfa0", 1.8), sun = new THREE.DirectionalLight("#fff1d0", 3);
  sun.castShadow = true; sun.shadow.mapSize.setScalar(Math.min(4096, renderer.capabilities.maxTextureSize)); sun.shadow.normalBias = 0.15; sun.shadow.bias = -0.0004;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(14, 24, 16), new THREE.MeshBasicMaterial({ color: "#fff3c0", fog: false }));
  scene.add(sky, sun, sun.target, ball);
  let now = { azimuth: 0, elevation: 45 }, dir = sunVector(now); const lit = { x: 1e9, y: 1e9, r: 0 };
  const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), clamp(t, 0, 1));
  /** Aim the shadow camera at the part of town you are in. */
  function aim(x, y, r, force) {
    if (!force && r === lit.r && Math.hypot(x - lit.x, y - lit.y) < r * 0.2) return;
    Object.assign(lit, { x, y, r }); sun.target.position.set(x, y, gz(x, y)); sun.position.set(x + dir.x * 900, y + dir.y * 900, gz(x, y) + dir.z * 900);
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 1900 }); sun.shadow.camera.updateProjectionMatrix(); renderer.shadowMap.needsUpdate = true;
  }
  function setSun(s) {
    now = s; dir = sunVector(s); const up = s.elevation > 0, day = s.elevation / 18;
    sun.visible = ball.visible = up; sun.color = mix("#ffb066", "#fff1d0", day); sun.intensity = 1.9 + 1.0 * clamp(day, 0, 1);
    sky.intensity = up ? 1.35 + 0.4 * clamp(day, 0, 1) : 0.75; sky.color = up ? mix("#c9cbe6", "#dcecff", day) : new THREE.Color("#7f93c9");
    const haze = up ? mix("#ffc890", "#cfe9f7", day) : mix("#1b2745", "#c98f8a", 1 + s.elevation / 9);
    heaven.low.copy(haze); heaven.top.copy(up ? mix("#5a7fbd", "#2583d8", day) : mix("#0b1230", "#4a5a94", 1 + s.elevation / 9)); scene.fog.color.copy(haze);
    U.night.value = clamp((3 - s.elevation) / 7, 0, 1); U.sun.value.set(dir.x, dir.y, dir.z); world.night(U.night.value);
    aim(lit.x > 1e8 ? me.x : lit.x, lit.y > 1e8 ? me.y : lit.y, lit.r || 190, true); status();
  }

  // ---------- how the town looks: drawn, the real aerial photo, or Google's 3D model ----------
  let google = null;
  async function setLook(want, { key, onFail } = {}) {
    if (want === "google") {
      if (!google) { const { makeGoogle } = await import("./google.js"); google = makeGoogle({ town, scene, camera, renderer, key, onChange: () => { renderer.shadowMap.needsUpdate = true; }, onFail }); }
      if (world.look === "photo") await world.setLook("drawn");
    } else await world.setLook(want);
    const real = want === "google"; world.everything.visible = !real; if (google) google.group.visible = real; life.bare(real);
    if (life.zone) life.settle(life.zone.cx, life.zone.cy); world.around(me.x, me.y, SEE, 99); renderer.shadowMap.needsUpdate = true;
  }
  function dropGoogle() { google?.dispose(); google = null; }

  // ---------- routes and pins ----------
  const ribbons = new THREE.Group(), pins = new THREE.Group(); scene.add(ribbons, pins); let path = null;
  const empty = (g) => { for (const m of [...g.children]) { g.remove(m); m.geometry.dispose(); m.material.dispose(); } };
  function setRoutes(list, selected) {
    empty(ribbons); path = null;
    list.forEach((r, i) => {
      if (!r.route || r.route.path.length < 2) return; const sel = r.key === selected; if (sel) path = r.route.path;
      const w = sel ? 0.55 : 0.2, lift = sel ? 0.14 : 0.08 + 0.01 * i, pts = [], pos = [];
      r.route.path.forEach((p, k, all) => { if (k) { const q = all[k - 1], n = Math.max(1, Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / 4)); for (let j = 1; j <= n; j++) pts.push([q[0] + (p[0] - q[0]) * j / n, q[1] + (p[1] - q[1]) * j / n]); } else pts.push(p); });
      const side = pts.map((_, k) => { const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / d * w, (b[0] - a[0]) / d * w]; });
      const v = (k, s) => { const x = pts[k][0] + side[k][0] * s, y = pts[k][1] + side[k][1] * s; return [x, y, gz(x, y) + lift]; };
      for (let k = 0; k + 1 < pts.length; k++) pos.push(...v(k, -1), ...v(k + 1, -1), ...v(k + 1, 1), ...v(k, -1), ...v(k + 1, 1), ...v(k, 1));
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      ribbons.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: r.color, side: THREE.DoubleSide, transparent: true, opacity: sel ? 0.92 : 0.7 })));
    });
  }
  function setPins(a, b) {
    empty(pins);
    for (const [p, color] of [[a, "#174d40"], [b, "#d9534f"]]) if (p) {
      const mat = () => new THREE.MeshBasicMaterial({ color }), z = gz(...p), head = new THREE.Mesh(new THREE.SphereGeometry(0.8, 18, 12), mat()), tip = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2.6, 14).rotateX(-Math.PI / 2), mat());
      head.position.set(...p, z + 5); tip.position.set(...p, z + 3.4); head.userData.at = tip.userData.at = p; pins.add(head, tip);
    }
  }

  // ---------- you and the family ----------
  const me = { x: 0, y: 0, z: 0, yaw: 0, pitch: -0.04 }, people = FAMILY.map(makeCharacter); for (const p of people) scene.add(p.body, p.shade);
  const marker = new THREE.Mesh(new THREE.ConeGeometry(2.2, 5, 4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#f2b632" })); scene.add(marker);
  let lead = people[0], together = true, eyes = false, speed = 7, back = 8, reach = 8, trail = [], above = false;
  const others = () => together ? people.filter(p => p !== lead) : [];
  function step(dx, dy) {
    if (life.hits(me.x + dx, me.y + dy, 0.35) && !life.hits(me.x, me.y, 0.35)) return;
    if (free(me.x + dx, me.y + dy)) { me.x += dx; me.y += dy; return; }
    const [ux, uy] = world.obstacle(me.x + dx, me.y + dy), along = dx * ux + dy * uy;                    // slide along it
    for (const [x, y] of [[ux * along, uy * along], [dx, 0], [0, dy]]) if (Math.hypot(x, y) > 1e-4 && free(me.x + x, me.y + y)) { me.x += x; me.y += y; return; }
  }
  function standAt(x, y, face) {
    const roomy = (a, b) => [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([p, q]) => free(a + p, b + q));
    search: for (const ok of [roomy, free]) for (let r = 0; r < 60; r += 0.5) for (let k = 0; k < (r ? 24 : 1); k++) {
      const a = x + r * Math.cos(k * 0.2618), b = y + r * Math.sin(k * 0.2618); if (ok(a, b)) { me.x = a; me.y = b; break search; }
    }
    if (face) me.yaw = Math.atan2(face[1] - me.y, face[0] - me.x);
    me.pitch = -0.04; me.z = gz(me.x, me.y); gather(); world.around(me.x, me.y, SEE, 99); if (life.stale(me.x, me.y)) life.settle(me.x, me.y); aim(me.x, me.y, 190, true); status();
  }
  function goToStart() { if (path) { let k = 1, d = 0; while (k < path.length - 1 && d < 18) { d += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]); k++; } standAt(...path[0], path[k]); } if (above) lookFromAbove(true); }
  function gather() {
    lead.x = me.x; lead.y = me.y; lead.heading = me.yaw; trail = [[me.x, me.y]]; const c = Math.cos(me.yaw), s = Math.sin(me.yaw), taken = [[me.x, me.y]];
    others().forEach((p, n) => {
      const bx = me.x - c * (1.1 + n * 0.5) - s * (n % 2 ? 0.8 : -0.8), by = me.y - s * (1.1 + n * 0.5) + c * (n % 2 ? 0.8 : -0.8);
      find: for (let r = 0; r < 12; r += 0.4) for (let k = 0; k < (r ? 12 : 1); k++) { const x = bx + r * Math.cos(k * 0.5236), y = by + r * Math.sin(k * 0.5236); if (free(x, y) && taken.every(q => Math.hypot(q[0] - x, q[1] - y) > 0.75)) { p.x = x; p.y = y; taken.push([x, y]); break find; } }
      p.heading = me.yaw;
    });
  }
  function footprint(d) {
    for (let i = trail.length - 1; i > 0; i--) { const [ax, ay] = trail[i], [bx, by] = trail[i - 1], l = Math.hypot(ax - bx, ay - by); if (d <= l) return { x: ax + (bx - ax) * d / l, y: ay + (by - ay) * d / l, ux: (ax - bx) / l, uy: (ay - by) / l }; d -= l; }
    return null;
  }
  function moveFamily(dt, moved) {
    const [lx, ly] = trail.at(-1); if (Math.hypot(me.x - lx, me.y - ly) > 0.3) { trail.push([me.x, me.y]); if (trail.length > 80) trail.shift(); }
    const stretch = 1 + Math.min(1, moved / Math.max(dt, 1e-3) / 20);
    others().forEach((p, n) => {
      const f = footprint((1.1 + n * 0.55) * stretch); let d = 0;
      if (f) {
        const side = (n % 2 ? 1 : -1) * (n < 2 ? 0.95 : 0.6), wide = free(f.x - f.uy * side, f.y + f.ux * side), tx = f.x - (wide ? f.uy * side : 0), ty = f.y + (wide ? f.ux * side : 0);
        const gap = Math.hypot(tx - p.x, ty - p.y), go = Math.min(gap, Math.max(speed, gap * 3) * 1.15 * (keys.has("run") ? RUN : 1) * dt);
        if (gap > 0.08) { p.x += (tx - p.x) / gap * go; p.y += (ty - p.y) / gap * go; d = go; p.heading = turnTo(p.heading, Math.atan2(ty - p.y, tx - p.x), dt * 10); }
      }
      p.z = gz(p.x, p.y); p.pose(dt, d, dir);
    });
  }
  function choose(id) { const next = people.find(p => p.spec.id === id); if (!next || next === lead) return; const old = lead; [old.x, old.y, old.heading] = [next.x, next.y, next.heading]; lead = next; lead.x = me.x; lead.y = me.y; lead.heading = me.yaw; status(); }
  function bring(on) { together = on; if (on) gather(); }
  function room(cx, cy, cz, dx, dy, dz) { for (let d = 0.6; d <= back; d += 0.3) { const x = cx + dx * d, y = cy + dy * d, z = cz + dz * d; if (world.inHouse(x, y, z) || world.inCrown(x, y, z)) return Math.max(0.9, d - 0.5); } return back; }

  // ---------- keys and mouse ----------
  const keys = new Set(), MOVE = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
  addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return; const el = e.target;
    if (el.matches?.("input, textarea, select") && (el.type !== "range" || e.code.startsWith("Arrow"))) return;
    if (e.code === "KeyV" && !e.repeat) return lookFromAbove(!above);
    if (e.code === "KeyC" && !e.repeat) { if (above) lookFromAbove(false); else eyes = !eyes; return status(); }
    if (e.code.startsWith("Shift")) keys.add("run"); if (!MOVE.has(e.code)) return;
    e.preventDefault(); if (above) lookFromAbove(false); keys.add(e.code);
  });
  addEventListener("keyup", (e) => { keys.delete(e.code); if (e.code.startsWith("Shift")) keys.delete("run"); });
  addEventListener("blur", () => keys.clear());
  const ray = new THREE.Raycaster(), dom = renderer.domElement; let drag = null; dom.style.touchAction = "none";
  dom.addEventListener("pointerdown", (e) => { document.activeElement?.blur?.(); drag = { x: e.clientX, y: e.clientY, far: 0 }; dom.setPointerCapture(e.pointerId); });
  dom.addEventListener("pointermove", (e) => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.far += Math.abs(dx) + Math.abs(dy); if (!above) { me.yaw += dx * 0.0042; me.pitch = clamp(me.pitch + dy * 0.0035, -1.2, 1.2); } });
  dom.addEventListener("wheel", (e) => { if (above) return; e.preventDefault(); back = clamp(back * Math.exp(e.deltaY * 0.001), 2.5, 18); }, { passive: false });
  dom.addEventListener("pointercancel", () => { drag = null; });
  dom.addEventListener("pointerup", (e) => {
    const click = drag && drag.far < 5; drag = null; if (!click || !(above || isPicking())) return;
    const b = dom.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), camera);
    const hit = ray.intersectObjects(world.tiles.map(t => t.m))[0]; if (!hit) return;
    if (isPicking()) onPick([hit.point.x, hit.point.y]); else { me.yaw = Math.atan2(hit.point.y - me.y, hit.point.x - me.x); standAt(hit.point.x, hit.point.y); lookFromAbove(true); }
  });
  function lookFromAbove(on) {
    above = on; orbit.enabled = on; keys.clear();
    if (on) { orbit.target.set(me.x, me.y, me.z); camera.position.set(me.x - Math.cos(me.yaw) * 190, me.y - Math.sin(me.yaw) * 190, me.z + 170); }
    else aim(me.x, me.y, 190, true);
    scene.fog.near = on ? 600 : 140; scene.fog.far = on ? 1300 : SEE; resize(); status();
  }
  function resize() {
    const w = view.clientWidth, h = view.clientHeight; if (!w || !h) return; renderer.setSize(w, h); camera.aspect = w / h; camera.fov = above ? 45 : 62; camera.near = above ? 4 : 0.1;
    camera.setViewOffset(w, h, innerWidth > 820 ? -190 : 0, innerWidth > 820 ? 0 : h * 0.22, w, h);
  }
  addEventListener("resize", resize);

  // ---------- every frame ----------
  let last = "", t0 = 0, checkAt = 0, turnOf = 0, slow = 0, seen = 0, loadAt = 0;
  function status() {
    let street = "", best = 16;
    for (const w of world.ways) if (w.n && me.x > w.ax - 10 && me.x < w.bx + 10 && me.y > w.ay - 10 && me.y < w.by + 10) for (let i = 0; i + 1 < w.xy.length; i++) {
      const [ax, ay] = w.xy[i], ex = w.xy[i + 1][0] - ax, ey = w.xy[i + 1][1] - ay, t = clamp(((me.x - ax) * ex + (me.y - ay) * ey) / (ex * ex + ey * ey || 1), 0, 1), d = Math.hypot(me.x - ax - ex * t, me.y - ay - ey * t); if (d < best) { best = d; street = w.n; }
    }
    const f = ((90 - me.yaw * 180 / Math.PI) % 360 + 360) % 360, light = now.elevation <= 0 ? "down" : town.light(me.x, me.y, me.z + 1.5, dir) > 0.5 ? "sun" : "shade";
    const s = { street, light, facing: ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(f / 45) % 8], above, eyes, who: lead.spec.id }, k = JSON.stringify(s); if (k !== last) { last = k; onStatus(s); }
  }
  function keepSmooth(ms) {
    if (ms > 400) return; slow += ms; if (++seen < 45) return; const mean = slow / seen; slow = seen = 0;
    if (mean > 26 && sharp > 0.6) { sharp = Math.max(0.6, sharp * 0.8); renderer.setPixelRatio(sharp); resize(); }
    else if (mean > 34 && life.zone) life.zone.grown.lawn.visible = false;   // still slow: do without the blades of grass
  }
  function frame(t) {
    requestAnimationFrame(frame); keepSmooth(t - t0);
    const dt = clamp((t - t0) / 1000 || 0, 0.001, 0.25), x0 = me.x, y0 = me.y; t0 = t;
    if (!above) {
      const on = (...k) => k.some(q => keys.has(q)) ? 1 : 0; me.yaw += (on("ArrowLeft", "KeyQ") - on("ArrowRight", "KeyE")) * 2.1 * dt;
      const f = on("KeyW", "ArrowUp") - on("KeyS", "ArrowDown"), s = on("KeyD") - on("KeyA"), n = Math.hypot(f, s);
      if (n) { const v = speed * (keys.has("run") ? RUN : 1) * dt / n, c = Math.cos(me.yaw), q = Math.sin(me.yaw), parts = Math.ceil(v * n / 0.25); for (let k = 0; k < parts; k++) step((f * c + s * q) * v / parts, (f * q - s * c) * v / parts); lead.heading = turnTo(lead.heading, me.yaw - Math.atan2(s, f), dt * 12); }
    }
    const moved = Math.hypot(me.x - x0, me.y - y0); me.z += (gz(me.x, me.y) - me.z) * Math.min(1, dt * 12);
    lead.x = me.x; lead.y = me.y; lead.z = me.z; for (const p of people) p.body.visible = p === lead ? above || !eyes : together;
    lead.pose(dt, moved, dir, above ? 3 : 1); moveFamily(dt, moved); for (const p of people) if (!p.body.visible) p.shade.visible = false;
    const cx = above ? orbit.target.x : me.x, cy = above ? orbit.target.y : me.y;
    if (t > loadAt) { loadAt = t + 60; if (world.around(cx, cy, above ? 750 : SEE, above ? 5 : 2).changed) renderer.shadowMap.needsUpdate = true; aim(cx, cy, above ? 480 : 190); }
    if (!above && life.stale(me.x, me.y)) life.settle(me.x, me.y);
    U.time.value = t / 1000; life.update(dt, t / 1000, { me, family: others(), dir, above, night: U.night.value, day: now.elevation > 1 });
    if (above) orbit.update();
    else {
      const tall = lead.spec.h, cp = Math.cos(me.pitch), dx = Math.cos(me.yaw) * cp, dy = Math.sin(me.yaw) * cp, dz = Math.sin(me.pitch);
      if (eyes) { camera.position.set(me.x, me.y, me.z + tall * 0.94); camera.lookAt(me.x + dx, me.y + dy, me.z + tall * 0.94 + dz); }
      else {
        const cz = me.z + Math.max(tall, 1.1) + 0.25, up = 0.4 - dz, l = Math.hypot(dx, dy, up), want = room(me.x, me.y, cz, -dx / l, -dy / l, up / l); reach = want < reach ? want : reach + (want - reach) * Math.min(1, dt * 4);
        const px = me.x - dx / l * reach, py = me.y - dy / l * reach; camera.position.set(px, py, Math.max(cz + up / l * reach, gz(px, py) + 0.5)); camera.lookAt(me.x + dx * 1.5, me.y + dy * 1.5, cz - 0.3 + dz);
      }
    }
    for (const m of pins.children) m.visible = above || Math.hypot(m.userData.at[0] - me.x, m.userData.at[1] - me.y) > 22;   // not in your face
    marker.visible = above; marker.position.set(me.x, me.y, me.z + 10 + Math.sin(t / 300)); marker.rotation.z = t / 900; ball.position.set(camera.position.x + dir.x * 1500, camera.position.y + dir.y * 1500, camera.position.z + dir.z * 1500); heaven.mesh.position.copy(camera.position);
    if (t > checkAt) { checkAt = t + 40; const p = people[turnOf++ % people.length]; if (p === lead || together) p.sunny = town.light(p.x, p.y, gz(p.x, p.y) + 0.8 * p.spec.h, dir) > 0.5; if (turnOf % 4 === 0) status(); }
    if (google?.group.visible) { camera.updateMatrixWorld(); google.update(); }
    renderer.render(scene, camera);
  }
  resize(); requestAnimationFrame((t) => { t0 = t; frame(t); });
  return { setLook, dropGoogle, get google() { return google; }, setSun, setRoutes, setPins, goToStart, standAt, lookFromAbove, choose, bring, me, free, world, life, faces: portraits(), family: FAMILY, setSpeed(v) { speed = v; }, get above() { return above; }, get eyes() { return eyes; }, set pitch(v) { me.pitch = v; }, info: renderer.info, renderer, scene, camera };
}
