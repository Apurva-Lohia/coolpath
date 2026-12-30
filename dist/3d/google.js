// The real buildings: Google's Photorealistic 3D Tiles, streamed with YOUR Google key. Only loaded when you turn it on.
// Google's rules: show its name and the data credits, keep nothing, and don't measure or copy anything from the tiles.
// So the shade numbers and routes never read this model. They still come from engine.mjs and the open map data.
import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { TilesRenderer } from "../vendor/tiles/index.three.js";
import { GoogleCloudAuthPlugin } from "../vendor/tiles/index.core-plugins.js";

const RAD = Math.PI / 180, SEA = 22.5;     // in Sydney sea level is about 22.5 m above the ellipsoid that Google measures from

/** Matrix from Google's earth-centred metres to our local ones (x east, y north, z up from sea level). */
export function toLocal(lat, lon, up) {
  const a = 6378137, e2 = 0.00669437999014, p = lat * RAD, l = lon * RAD, sp = Math.sin(p), cp = Math.cos(p), sl = Math.sin(l), cl = Math.cos(l), n = a / Math.sqrt(1 - e2 * sp * sp);
  return new THREE.Matrix4().makeBasis(new THREE.Vector3(-sl, cl, 0), new THREE.Vector3(-sp * cl, -sp * sl, cp), new THREE.Vector3(cp * cl, cp * sl, sp))
    .setPosition((n + up) * cp * cl, (n + up) * cp * sl, (n * (1 - e2) + up) * sp).invert();
}
export function makeGoogle({ town, scene, camera, renderer, key, onChange, onFail }) {
  const tiles = new TilesRenderer(); tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: key }));
  const draco = new DRACOLoader().setDecoderPath(new URL("../vendor/draco/", import.meta.url).href); tiles.manager.addHandler(/\.gltf$|\.glb$/, new GLTFLoader(tiles.manager).setDRACOLoader(draco));
  const place = (lift) => { toLocal(town.about.lat0, town.about.lon0, SEA - lift).decompose(tiles.group.position, tiles.group.quaternion, tiles.group.scale); tiles.group.updateMatrixWorld(true); onChange(); };
  let seen = false, failed = false;
  tiles.addEventListener("load-model", ({ scene: model }) => { seen = true; model.traverse(o => {
    if (!o.isMesh) return; const old = o.material; o.material = new THREE.MeshLambertMaterial({ map: old.map, flatShading: true, side: THREE.DoubleSide }); old.dispose(); o.castShadow = o.receiveShadow = true;
  }); });
  tiles.addEventListener("dispose-model", ({ scene: model }) => model.traverse(o => { if (o.isMesh) { o.material.map?.dispose(); o.material.dispose(); } }));
  tiles.addEventListener("tile-visibility-change", onChange);
  tiles.addEventListener("load-error", ({ error }) => { if (!seen && !failed) { failed = true; onFail(error); } });
  scene.add(tiles.group); place(0);
  return {
    group: tiles.group, lift: place,
    update() { tiles.setCamera(camera); tiles.setResolutionFromRenderer(camera, renderer); tiles.update(); },
    credits: () => { const out = []; tiles.getAttributions(out); return out.map(a => a.value).filter(Boolean).join(" · "); },
    dispose() { scene.remove(tiles.group); tiles.dispose(); draco.dispose(); },
  };
}
