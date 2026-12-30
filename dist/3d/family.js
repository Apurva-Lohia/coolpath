// The family you can walk as. Every character is a few simple shapes: hips and shoulders swing, facing +x, z up.
import * as THREE from "three";

export const FAMILY = [
  { id: "mum",     name: "Mum",     h: 1.66, top: "#c2476b", legs: "#2f3f63", hair: "#2b1d18", style: "long" },
  { id: "dad",     name: "Dad",     h: 1.78, top: "#2f6f9f", legs: "#4a4f57", hair: "#231a16", style: "short", beard: true },
  { id: "grandma", name: "Grandma", h: 1.56, top: "#7d5a9c", legs: "#7d5a9c", hair: "#d9d9dc", style: "bun", skirt: true, glasses: true },
  { id: "grandpa", name: "Grandpa", h: 1.68, top: "#6c8a4e", legs: "#8a7357", hair: "#e4e4e6", style: "short", beard: true, glasses: true, cane: true },
  { id: "girl",    name: "Girl",    h: 1.28, top: "#f2b632", legs: "#f2b632", hair: "#2b1d18", style: "pigtails", skirt: true, head: 1.35, bag: "#c2476b" },
  { id: "boy",     name: "Boy",     h: 1.12, top: "#e2643b", legs: "#33638a", hair: "#231a16", style: "cap", head: 1.45 },
  { id: "dog",     name: "Dog",     h: 0.62, dog: true },
];
const BROWN = "#b97f5b", SHOE = "#2b2b30";

export const turnTo = (from, to, k) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * Math.min(1, k);
const zUp = (g) => g.rotateX(Math.PI / 2);
export const tube = (rTop, rLow, z0, z1, x = 0, y = 0) => zUp(new THREE.CylinderGeometry(rTop, rLow, z1 - z0, 10)).translate(x, y, (z0 + z1) / 2);
export const ball = (r, x, y, z, sx = 1, sy = 1, sz = 1) => new THREE.SphereGeometry(r, 12, 9).scale(sx, sy, sz).translate(x, y, z);
export const box = (l, w, h, x, y, z) => new THREE.BoxGeometry(l, w, h).translate(x, y, z);

export function mesh(parts, material) {
  const pos = [], nor = [], col = [], c = new THREE.Color();
  for (const [g, hex] of parts) {
    const n = g.index ? g.toNonIndexed() : g, p = n.attributes.position; c.set(hex);
    pos.push(...p.array); nor.push(...n.attributes.normal.array);
    for (let i = 0; i < p.count; i++) col.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  for (const [name, a] of [["position", pos], ["normal", nor], ["color", col]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, 3));
  const m = new THREE.Mesh(g, material); m.receiveShadow = true; return m;
}
/** A limb that swings around a joint at (x, y, z). The parts are drawn relative to the joint. */
function limb(x, y, z, parts, material, phase, swing) {
  const m = mesh(parts, material); m.position.set(x, y, z); m.userData = { phase, swing }; return m;
}

function person(s, mat) {                                // drawn 1.75 m tall, then scaled
  const SKIN = s.skin || BROWN, g = new THREE.Group(), H = 0.16 * (s.head || 1), hz = 1.42 + H * 1.05, body = [];
  body.push([tube(0.17, 0.2, 0.86, 1.4), s.top], [ball(0.17, 0, 0, 1.39, 1, 1.15, 0.45), s.top], [tube(0.07, 0.08, 1.36, 1.5), SKIN], [tube(0.2, 0.19, 0.76, 0.9), s.legs]);
  if (s.skirt) body.push([tube(0.19, 0.36, 0.42, 0.95), s.legs]);
  body.push([ball(H, 0, 0, hz, 1, 0.95, 1.08), SKIN], [ball(H * 0.17, H * 0.98, 0, hz - H * 0.08), SKIN]);
  for (const y of [-1, 1]) body.push([ball(H * 0.12, H * 0.9, y * H * 0.36, hz + H * 0.14), "#1c1715"], [ball(H * 0.2, 0, y * H * 0.95, hz), SKIN]);
  if (!s.beard) body.push([new THREE.TorusGeometry(H * 0.26, H * 0.045, 5, 10, Math.PI).rotateZ(Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(H * 0.9, 0, hz - H * 0.3), "#8f3b3b"]);
  if (s.beard) body.push([ball(H * 0.72, H * 0.34, 0, hz - H * 0.52, 0.95, 1.05, 0.75), s.hair]);
  if (s.glasses) for (const y of [-1, 1]) body.push([new THREE.TorusGeometry(H * 0.24, H * 0.05, 6, 14).rotateY(Math.PI / 2).translate(H * 1.03, y * H * 0.36, hz + H * 0.14), "#2b2b30"]);
  body.push([ball(H * 1.08, -H * 0.16, 0, hz + H * 0.24, 1, 1, 0.98), s.style === "cap" ? "#2f6f9f" : s.hair]);
  if (s.style === "cap") body.push([tube(H * 0.8, H * 0.8, hz + H * 0.42, hz + H * 0.54, H * 0.75), "#2f6f9f"]);
  if (s.style === "long") body.push([ball(H, -H * 0.5, 0, hz - H * 0.75, 0.62, 1, 1.35), s.hair]);
  if (s.style === "bun") body.push([ball(H * 0.5, -H * 0.75, 0, hz + H * 1.05), s.hair]);
  if (s.style === "pigtails") for (const y of [-1, 1]) body.push([ball(H * 0.4, -H * 0.35, y * H * 1.2, hz - H * 0.25, 1, 0.9, 1.7), s.hair], [ball(H * 0.2, -H * 0.3, y * H * 1.05, hz + H * 0.4), "#c2476b"]);
  if (s.bag) body.push([box(0.16, 0.3, 0.38, -0.25, 0, 1.16), s.bag]);
  g.add(mesh(body, mat));
  for (const y of [-1, 1]) {
    g.add(limb(0, y * 0.1, 0.84, [[tube(0.09, 0.07, -0.76, 0), s.skirt ? SKIN : s.legs], [box(0.26, 0.12, 0.09, 0.05, 0, -0.79), SHOE]], mat, y > 0 ? 0 : Math.PI, 0.62));
    const arm = [[tube(0.065, 0.055, -0.3, 0.02), s.top], [tube(0.045, 0.04, -0.56, -0.28), SKIN], [ball(0.06, 0, 0, -0.6), SKIN]];
    if (s.cane && y < 0) arm.push([tube(0.02, 0.02, -1.3, -0.56, 0.05), "#6b4a35"], [box(0.16, 0.04, 0.04, 0.02, 0, -0.56), "#6b4a35"]);
    const m = limb(0, y * 0.25, 1.36, arm, mat, y > 0 ? Math.PI : 0, s.cane && y < 0 ? 0.2 : 0.5); m.userData.arm = y > 0 ? "left" : "right"; g.add(m);
  }
  g.scale.setScalar(s.h / 1.75);
  return g;
}
function dog(s, mat) {
  const g = new THREE.Group(), coat = s.coat || "#b8793f", dark = s.dark || "#7c4d27";
  g.add(mesh([[ball(0.19, 0, 0, 0.42, 1.9, 0.9, 0.95), coat], [ball(0.13, 0.38, 0, 0.58, 1, 0.9, 1), coat], [ball(0.075, 0.5, 0, 0.54, 1.3, 1, 0.8), "#e8cfae"], [ball(0.03, 0.6, 0, 0.57), "#1c1715"],
    [ball(0.06, 0.34, 0.12, 0.58, 0.7, 0.5, 1.5), dark], [ball(0.06, 0.34, -0.12, 0.58, 0.7, 0.5, 1.5), dark], [ball(0.018, 0.48, 0.06, 0.63), "#1c1715"], [ball(0.018, 0.48, -0.06, 0.63), "#1c1715"],
    [tube(0.11, 0.12, 0.44, 0.49, 0.29), "#c2476b"], [ball(0.05, -0.42, 0, 0.6, 0.8, 0.7, 2.4), dark]], mat));
  for (const x of [-0.22, 0.22]) for (const y of [-0.1, 0.1])
    g.add(limb(x, y, 0.34, [[tube(0.05, 0.04, -0.34, 0), x > 0 ? coat : dark]], mat, x * y > 0 ? 0 : Math.PI, 0.6));
  return g;
}

export const SKIN_MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
// a flat copy of the character laid on the ground. The stencil keeps overlapping limbs from doubling the darkness.
export const SHADOW_MAT = new THREE.MeshBasicMaterial({ color: "#16241c", transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide,
  stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp });

const turn = new THREE.Matrix4(), size = new THREE.Vector3();
/** Flatten something standing at o.x, o.y, o.z onto the ground, away from the sun. */
export function layShadow(shade, o, sun, scale = 1) {
  const k = Math.min(1 / sun.z, 5);
  shade.matrix.set(1, 0, -sun.x * k, o.x, 0, 1, -sun.y * k, o.y, 0, 0, 0.001, o.z + 0.05, 0, 0, 0, 1).multiply(turn.makeRotationZ(o.heading)).scale(size.setScalar(scale));
  shade.matrixWorldNeedsUpdate = true;
}

/** One family member: `body` to look at and `shade`, its own shadow on the ground. */
export function makeCharacter(spec) {
  const build = spec.dog ? dog : person, body = new THREE.Group(), shade = new THREE.Group(), figure = build(spec, SKIN_MAT), flat = build(spec, SHADOW_MAT);
  body.add(figure); shade.add(flat); shade.matrixAutoUpdate = false; shade.traverse(o => { o.frustumCulled = false; o.renderOrder = 2; });
  let phase = 0, amount = 0;
  const me = {
    spec, body, shade, x: 0, y: 0, z: 0, heading: 0, sunny: false,
    /** Move the legs for a step of `dist` metres in `dt` seconds, and lay the shadow away from the sun. */
    pose(dt, dist, sun, scale = 1) {
      const speed = dist / Math.max(dt, 1e-3);
      amount += ((speed > 0.2 ? Math.min(1.25, 0.65 + speed * 0.05) : 0) - amount) * Math.min(1, dt * 10);
      phase += Math.min(speed * 2.4 / Math.sqrt(spec.h), 17) * dt;
      for (const g of [figure, flat]) g.children.forEach(m => { if (m.userData.swing) {
        const side = m.userData.arm, held = side && me.arm ? me.arm[side] : null;     // arms that are busy don't swing
        m.rotation.y = held ?? Math.sin(phase + m.userData.phase) * m.userData.swing * amount; m.rotation.x = 0;
        if (!side && me.arm?.ride) m.rotation.y = -0.95 + 0.42 * Math.sin(phase * 0.6 + m.userData.phase);
        if (side && me.arm?.bent) m.rotation.y = m.rotation.y * 0.9 - 0.55;
        if (side === "left" && me.waving) { m.rotation.y = 0; m.rotation.x = 2.55 + 0.3 * Math.sin(performance.now() / 110); }
        if (!side && me.kick > 0 && m.userData.phase === 0) m.rotation.y = -1.1 * Math.sin(me.kick / 0.35 * Math.PI);
      } });
      const bob = Math.abs(Math.cos(phase)) * 0.045 * amount * spec.h;
      body.position.set(me.x, me.y, me.z + (me.lift || bob)); body.rotation.z = me.heading; body.scale.setScalar(scale);
      shade.visible = body.visible && me.sunny && sun.z > 0.06;
      if (!shade.visible) return;
      layShadow(shade, me, sun, scale);
    },
  };
  return me;
}

/** Small portraits for the picker, drawn once from the same models. */
export function portraits(size = 128) {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true }), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(24, 1, 0.1, 20), out = {};
  r.setSize(size, size); cam.up.set(0, 0, 1);
  const sun = new THREE.DirectionalLight("#fff1d0", 2.6); sun.position.set(3, 2, 4); scene.add(sun, new THREE.HemisphereLight("#ffffff", "#c8c2b0", 2));
  for (const s of FAMILY) {
    const g = (s.dog ? dog : person)(s, SKIN_MAT), z = s.dog ? 0.42 : s.h * 0.86, d = s.dog ? 2.6 : s.h * 1.15 + 0.35;
    cam.position.set(d, d * 0.42, z + 0.12); cam.lookAt(s.dog ? 0.08 : 0, 0, z); scene.add(g); r.render(scene, cam); out[s.id] = r.domElement.toDataURL(); scene.remove(g);
  }
  r.dispose(); r.forceContextLoss();
  return out;
}
