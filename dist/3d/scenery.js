// What makes the town feel alive: sky and clouds, leaves in the wind, grass, flowers, textures, lamps and birds.
import * as THREE from "three";
import { mesh, tube, box } from "./family.js";

export const U = { time: { value: 0 }, night: { value: 0 }, sun: { value: new THREE.Vector3(0, 0, 1) } };
const rand = (() => { let s = 77003; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
const NOISE = `
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 7.1; a *= .5; } return s; }`;

/** Give a plain material some surface, worked out from the position in the world (no image files needed). */
export function textured(material, kind) {
  const paint = {
    ground: `float near = smoothstep(70., 8., vDist), leafy = smoothstep(.0, .06, diffuseColor.g - diffuseColor.r);
      float blades = vn(vW.xy * vec2(26., 19.)) * .6 + vn(vW.yx * 9.) * .4, grain = h21(floor(vW.xy * 26.));
      diffuseColor.rgb *= 1. + leafy * ((fbm(vW.xy * .12) - .5) * .42 + (blades - .5) * .55 * near) + (1. - leafy) * ((grain - .5) * .13 * near + (fbm(vW.xy * .35) - .5) * .16);`,
    wall: `float near = smoothstep(60., 10., vDist), row = fract(vW.z / .24); diffuseColor.rgb *= 1. - .2 * smoothstep(.82, 1., row) * near; diffuseColor.rgb *= .95 + .1 * vn(vec2(vW.x + vW.y, floor(vW.z / .24)) * 1.7);`,
    roof: `float near = smoothstep(80., 12., vDist), k = floor(vW.z / .16), row = fract(vW.z / .16), tile = h21(vec2(floor((vW.x + vW.y) * 1.6 + .5 * mod(k, 2.)), k));
      diffuseColor.rgb *= 1. + ((tile - .5) * .34 - .3 * smoothstep(.75, 1., row)) * near + (fbm(vW.xy * .5) - .5) * .2;`,
    window: `if (diffuseColor.b > diffuseColor.r * 1.08) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.78, .9, .98), .55 * smoothstep(.35, .75, fract((vW.z + (vW.x + vW.y) * .6) * .8))); lamp = step(.42, h21(floor(vW.xy * .35))) * night; }`,
  }[kind];
  material.onBeforeCompile = (s) => {
    s.uniforms.night = U.night;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW; varying float vDist;").replace("#include <project_vertex>", `#include <project_vertex>
      vec4 wp4 = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        wp4 = instanceMatrix * wp4;
      #endif
      vW = (modelMatrix * wp4).xyz; vDist = -mvPosition.z;`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vW; varying float vDist; uniform float night;${NOISE}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\nfloat lamp = 0.;\n${paint}`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1., .74, .36) * lamp;");
  };
  material.customProgramCacheKey = () => kind;
  return material;
}

const ONE_SIDED = THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0");

// ---------- leaves ----------
/** One picture: broad leaves on the left, needles on the right, and a solid patch in the corner. */
function leafPicture() {
  const cv = document.createElement("canvas"); cv.width = 512; cv.height = 256; const c = cv.getContext("2d");
  for (let i = 0; i < 95; i++) {
    const r = 100 * Math.sqrt(rand()), a = rand() * 6.283, v = 185 + rand() * 70; c.save(); c.translate(128 + r * Math.cos(a), 128 + r * Math.sin(a)); c.rotate(rand() * 6.283);
    c.fillStyle = `rgb(${v},${v},${v * 0.9})`; c.beginPath(); c.ellipse(0, 0, 21, 10, 0, 0, 7); c.fill(); c.strokeStyle = "#0002"; c.lineWidth = 1.5; c.beginPath(); c.moveTo(-18, 0); c.lineTo(18, 0); c.stroke(); c.restore();
  }
  c.lineCap = "round";
  for (let i = 0; i < 9; i++) {                           // a fan of fir twigs, tips at the bottom
    const x0 = 382 + (i - 4) * 9, x1 = 382 + (i - 4) * 27, y1 = 236 - Math.abs(i - 4) * 15;
    for (let k = 0; k <= 26; k++) { const t = k / 26, x = x0 + (x1 - x0) * t, y = 14 + (y1 - 14) * t, l = 20 * (1 - t * 0.55), v = 150 + 95 * t + rand() * 15; c.strokeStyle = `rgb(${v},${v},${v})`; c.lineWidth = 4.5; c.beginPath(); c.moveTo(x - l, y + l * 0.75); c.lineTo(x, y); c.lineTo(x + l, y + l * 0.75); c.stroke(); }
  }
  c.fillStyle = "#c4c4c4"; c.fillRect(0, 0, 14, 14);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const leaves = leafPicture();
export function foliage() {
  const m = new THREE.MeshLambertMaterial({ map: leaves, alphaTest: 0.45, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.time = U.time;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform float time;").replace("#include <begin_vertex>", `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * .35 + instanceMatrix[3].y * .27; transformed.xy += vec2(sin(time * 1.5 + ph + position.z * 2.), cos(time * 1.15 + ph + position.x * 3.)) * .028 * position.z;
      #endif`);
    // both sides of a leaf take the light of the crown they sit on
    s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", ONE_SIDED);
  };
  return m;
}
/** Builds a leafy shape: solid cores so you can't see through it, and leaf cards all over the outside. */
function leafy(cores, cards) {
  const pos = [], nor = [], uv = [];
  for (const g of cores) { const n = g.index ? g.toNonIndexed() : g, p = n.attributes.position, q = n.attributes.normal; for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(q.getX(i), q.getY(i), q.getZ(i)); uv.push(0.012, 0.975); } }
  const N = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), up = new THREE.Vector3(0, 0, 1);
  for (const { p, n, w, h, needles, spin } of cards) {
    N.set(...n).normalize(); A.crossVectors(up, N); if (A.lengthSq() < 1e-3) A.set(1, 0, 0); A.normalize(); B.crossVectors(N, A);
    if (spin) { A.applyAxisAngle(N, spin); B.applyAxisAngle(N, spin); }
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [0, 1, 2].map(k => p[k] + A.getComponent(k) * a * w + B.getComponent(k) * b * h)), t = needles ? [[0.52, 0.04], [0.98, 0.04], [0.98, 0.96], [0.52, 0.96]] : [[0.04, 0.06], [0.46, 0.06], [0.46, 0.94], [0.04, 0.94]];
    for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...c[k]); nor.push(N.x, N.y, N.z); uv.push(...t[k]); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); return g;
}
const onBall = () => { const z = rand() * 2 - 1, a = rand() * 6.283, r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; };
export function broadleafCrown() {
  const blobs = [[0, 0, 0.62, 0.66, 0.35], [0.44, 0.16, 0.38, 0.5, 0.28], [-0.36, 0.38, 0.42, 0.5, 0.29], [-0.14, -0.46, 0.36, 0.5, 0.27], [0.3, -0.34, 0.55, 0.42, 0.25]], cards = [];
  for (const [x, y, z, r, h] of blobs) for (let i = 0; i < 34; i++) { const n = onBall(); cards.push({ p: [x + n[0] * r * 0.97, y + n[1] * r * 0.97, z + n[2] * h * 0.97], n: [n[0] + x * 0.6 + rand() * 0.5 - 0.25, n[1] + y * 0.6 + rand() * 0.5 - 0.25, n[2] + 0.25], w: 0.23, h: 0.17, spin: rand() * 3 }); }
  return leafy(blobs.map(([x, y, z, r, h]) => new THREE.IcosahedronGeometry(1, 1).scale(r * 0.9, r * 0.9, h * 0.9).translate(x, y, z)), cards);
}
export function coniferCrown() {
  const tiers = 13, cards = [], cores = [];
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers, r = 1 * (1 - t) ** 0.85 + 0.05, z = t * 0.9, n = Math.round(6 + 10 * (1 - t));
    cores.push(new THREE.ConeGeometry(r * 0.74, 0.2, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, z + 0.1));
    for (let k = 0; k < n; k++) { const a = (k + rand() * 0.7) / n * 6.283 + i, c = Math.cos(a), s = Math.sin(a), q = r * (0.68 + 0.1 * rand()); cards.push({ p: [c * q, s * q, z + 0.035], n: [c * 1.1, s * 1.1, 1.2 + rand() * 0.6], w: r * 0.25 + 0.04, h: r * 0.26 + 0.03, needles: true }); }
  }
  return leafy(cores, cards);
}
export function hedgeTuft() {
  const cards = []; for (let i = 0; i < 15; i++) { const n = onBall(); n[2] = Math.abs(n[2]) * 0.9; cards.push({ p: [n[0] * 0.86, n[1] * 0.86, n[2] * 0.9], n: [n[0], n[1], n[2] + 0.3], w: 0.42, h: 0.4, spin: rand() * 3 }); }
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position, sq = (v) => Math.sign(v) * Math.abs(v) ** 0.6; for (let i = 0; i < p.count; i++) p.setXYZ(i, sq(p.getX(i)) * 0.86, sq(p.getY(i)) * 0.86, p.getZ(i) * 0.92);
  g.setAttribute("normal", new THREE.BufferAttribute(Float32Array.from(p.array), 3)); return leafy([g], cards);
}

// ---------- sky ----------
export function makeSky(scene) {
  const top = { value: new THREE.Color("#2f86d6") }, low = { value: new THREE.Color("#cfe9f7") };
  const m = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { top, low, time: U.time, night: U.night, sun: U.sun },
    vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `varying vec3 d; uniform vec3 top, low, sun; uniform float time, night;${NOISE}
      void main(){ vec3 v = normalize(d); float h = max(v.z, 0.); vec3 c = mix(low, top, pow(smoothstep(0., .75, h), .7));
        float glow = max(dot(v, normalize(sun)), 0.), up = step(0., sun.z); c += up * (vec3(1., .82, .5) * pow(glow, 220.) * .9 + vec3(1., .75, .45) * pow(glow, 9.) * .16);
        vec2 q = v.xy / (h + .16) * 1.25 + time * .006; float cl = smoothstep(.47, .74, fbm(q) + .12 * fbm(q * 3.1)) * smoothstep(.02, .2, h);
        vec3 cc = mix(mix(vec3(1.), low, .25) - .1 * fbm(q + .15), vec3(.2, .24, .36), night); c = mix(c, cc, cl * .88);
        float st = step(.9975, h21(floor(v.xy / (h + .3) * 170.))); c += st * night * (1. - cl) * smoothstep(.05, .3, h) * .8;
        gl_FragColor = vec4(c, 1.); #include <colorspace_fragment>
      }`.replace("#include", "\n#include") }));
  m.renderOrder = -10; m.frustumCulled = false; scene.add(m);
  return { mesh: m, top: top.value, low: low.value };
}

// ---------- grass, flowers, lamps, birds ----------
/** `isLawn(x, y)` says where grass grows, `beds` are [x, y, angle] spots along house walls. */
export function plants(group, S, groundZ, isLawn, clear, beds) {
  const o = new THREE.Object3D(), c = new THREE.Color();
  const scatter = (geometry, material, list) => { const m = new THREE.InstancedMesh(geometry, material, list.length); list.forEach((q, i) => { o.position.set(q[0], q[1], groundZ(q[0], q[1])); o.rotation.set(0, 0, q[2]); o.scale.setScalar(q[3]); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.set(q[4])); }); m.receiveShadow = true; m.frustumCulled = false; group.add(m); return m; };
  const swaying = () => { const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }); m.onBeforeCompile = (s) => { s.uniforms.time = U.time; s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform float time;").replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed.xy += vec2(sin(time * 2.2 + instanceMatrix[3].x), cos(time * 1.8 + instanceMatrix[3].y)) * .12 * position.z;"); s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", ONE_SIDED); }; m.customProgramCacheKey = () => "sway"; return m; };
  const pos = [], nor = [], col = []; for (let i = 0; i < 7; i++) { const a = i * 0.9, r = 0.1 * (i % 3), x = r * Math.cos(a * 3), y = r * Math.sin(a * 3), h = 0.17 + 0.05 * (i % 4), lean = 0.07; pos.push(x - 0.016 * Math.cos(a), y - 0.016 * Math.sin(a), 0, x + 0.016 * Math.cos(a), y + 0.016 * Math.sin(a), 0, x + lean * Math.sin(a), y + lean * Math.cos(a), h); for (let k = 0; k < 3; k++) { nor.push(0, 0, 1); const v = k === 2 ? 1.15 : 0.8; col.push(v, v, v); } }
  const blade = new THREE.BufferGeometry(); for (const [n, a] of [["position", pos], ["normal", nor], ["color", col]]) blade.setAttribute(n, new THREE.Float32BufferAttribute(a, 3));
  const grass = [], wild = [], greens = ["#7fbf45", "#94cf55", "#6cae3c", "#a5d862"];
  for (let i = 0; i < 60000 && grass.length < 22000; i++) { const x = rand() * S, y = rand() * S; if (isLawn(x, y) && clear(x, y, 0.1)) { grass.push([x, y, rand() * 6.28, 0.8 + rand() * 0.9, greens[i % 4]]); if (i % 19 === 0) wild.push([x, y, rand() * 6.28, 0.6 + rand() * 0.4, ["#ffffff", "#ffe14a", "#ffffff", "#e9b7ff"][i % 4]]); } }
  const lawn = scatter(blade, swaying(), grass);
  const flower = mesh([[new THREE.PlaneGeometry(0.025, 0.3).rotateX(Math.PI / 2).translate(0, 0, 0.15), "#4d8f34"], [new THREE.PlaneGeometry(0.05, 0.05).translate(0, 0, 0.345), "#f7c531"], ...[0, 1, 2, 3, 4].map(k => [new THREE.CircleGeometry(0.055, 3).rotateY(-0.5).translate(0.06, 0, 0.32).rotateZ(k * 1.257), "#ffffff"])]).geometry;
  const bed = [], bright = ["#ff4f79", "#ffb02e", "#ff7b54", "#c86bff", "#ffffff", "#ff3d3d", "#ffd93b", "#ff8fc7"];
  for (const [x, y, a] of beds) { const tone = Math.floor(rand() * 8); for (let k = 0; k < 9; k++) { const u = (k - 4) * 0.2 + rand() * 0.1, v = 0.3 + rand() * 0.45, px = x + Math.cos(a) * v - Math.sin(a) * u, py = y + Math.sin(a) * v + Math.cos(a) * u; if (clear(px, py, 0.05) && isLawn(px, py)) bed.push([px, py, rand() * 6, 1 + rand() * 0.7, bright[(tone + (k % 3)) % 8]]); } }
  scatter(flower, swaying(), [...wild, ...bed]);
  return { grass: grass.length, flowers: wild.length + bed.length, lawn };
}
export function lamps(group, groundZ, spots) {
  const o = new THREE.Object3D(), pole = mesh([[tube(0.05, 0.09, 0, 4.6), "#2f3b3a"], [tube(0.13, 0.15, 0, 0.35), "#2f3b3a"], [box(1.1, 0.07, 0.07, 0.5, 0, 4.6), "#2f3b3a"], [box(0.5, 0.2, 0.09, 1, 0, 4.57), "#2f3b3a"]], new THREE.MeshLambertMaterial({ vertexColors: true }));
  const lit = new THREE.MeshBasicMaterial({ color: "#fff6d8" }), glow = new THREE.MeshBasicMaterial({ color: "#ffcf7a", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, map: halo() });
  const parts = [[pole.geometry, pole.material, 0], [new THREE.BoxGeometry(0.4, 0.15, 0.04).translate(1, 0, 4.51), lit, 0], [new THREE.PlaneGeometry(13, 13).translate(1, 0, 0.12), glow, 1]];
  for (const [g, m, soft] of parts) { const mesh2 = new THREE.InstancedMesh(g, m, spots.length); spots.forEach(([x, y, a], i) => { o.position.set(x, y, groundZ(x, y)); o.rotation.set(0, 0, a); o.updateMatrix(); mesh2.setMatrixAt(i, o.matrix); }); mesh2.castShadow = !soft && m !== lit; mesh2.frustumCulled = false; mesh2.raycast = () => {}; group.add(mesh2); }
  return (night) => { glow.opacity = 0.5 * night; lit.color.set(night > 0.3 ? "#fff0b8" : "#dfe3dc"); };
}
let haloPicture; export function halo() { if (haloPicture) return haloPicture; const cv = document.createElement("canvas"); cv.width = cv.height = 64; const c = cv.getContext("2d"), g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, "#fff"); g.addColorStop(0.4, "#888"); g.addColorStop(1, "#000"); c.fillStyle = g; c.fillRect(0, 0, 64, 64); return haloPicture = new THREE.CanvasTexture(cv); }
export function birds(scene, S, n = 16) {
  const wing = new THREE.BufferGeometry(); wing.setAttribute("position", new THREE.Float32BufferAttribute([0.18, 0, 0, -0.16, 0, 0, -0.05, 0.62, 0.03], 3)); const mat = new THREE.MeshBasicMaterial({ color: "#39424a", side: THREE.DoubleSide }), all = [];
  for (let i = 0; i < n; i++) { const g = new THREE.Group(), l = new THREE.Mesh(wing, mat), r = new THREE.Mesh(wing, mat); r.scale.y = -1; g.add(l, r); scene.add(g); all.push({ g, l, r, flock: i % 3, k: i, h: 22 + rand() * 12 }); }
  return (t, day) => { for (const b of all) { b.g.visible = day; const a = t * (0.13 + b.flock * 0.02) + b.flock * 2.1 + (b.k % 6) * 0.07, R = 45 + b.flock * 22 + (b.k % 5) * 2.4; b.g.position.set(S / 2 + Math.cos(a) * R + b.flock * 14 - 14, S / 2 + Math.sin(a) * R, b.h + Math.sin(t * 0.7 + b.k) * 1.3); b.g.rotation.z = a + Math.PI / 2; const f = Math.sin(t * 9 + b.k) * 0.7 * (Math.sin(t * 0.5 + b.k) > -0.3 ? 1 : 0.1); b.l.rotation.x = f; b.r.rotation.x = -f; } };
}
