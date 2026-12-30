// The real thing from the air: the NSW Government's aerial photo (about 7 cm per pixel, taken January 2021 here).
// Pictures come straight from the public map service while you walk; none are stored in this repository.
import * as THREE from "three";

const SERVICE = "https://maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Imagery/MapServer/tile";
const LIFT = Uint8ClampedArray.from({ length: 256 }, (_, v) => 20 + 225 * (v / 255) ** 0.72);
export function makePhoto(town, size) {
  const { lat0, lon0, mx, my } = town.about;
  const across = (x, z) => ((x / mx + lon0) + 180) / 360 * 2 ** z, down = (y, z) => (1 - Math.asinh(Math.tan((y / my + lat0) * Math.PI / 180)) / Math.PI) / 2 * 2 ** z;
  async function piece(z, r, c) { const got = await fetch(`${SERVICE}/${z}/${r}/${c}`, { referrerPolicy: "no-referrer" }); if (!got.ok) throw new Error(`photo service said ${got.status}`); return createImageBitmap(await got.blob()); }
  /** The square of side S metres with its south-west corner at (x0, y0), as a canvas of px by px. */
  async function square(x0, y0, S, px, z) {
    const cv = document.createElement("canvas"), g = cv.getContext("2d", { willReadFrequently: true }); cv.width = cv.height = px;
    const c0 = across(x0, z), c1 = across(x0 + S, z), r0 = down(y0 + S, z), r1 = down(y0, z), X = (c) => Math.round((c - c0) / (c1 - c0) * px), Y = (r) => Math.round((r - r0) / (r1 - r0) * px), jobs = [];
    for (let c = Math.floor(c0); c < c1; c++) for (let r = Math.floor(r0); r < r1; r++) jobs.push(piece(z, r, c).then(b => { g.drawImage(b, X(c), Y(r), X(c + 1) - X(c), Y(r + 1) - Y(r)); b.close(); }));
    await Promise.all(jobs);
    // the photo has its own shadows from the morning it was taken: lift them, so that the shade you see is mostly the shade at your chosen time
    const all = g.getImageData(0, 0, px, px), d = all.data; for (let i = 0; i < d.length; i++) if ((i & 3) !== 3) d[i] = LIFT[d[i]]; g.putImageData(all, 0, 0); return cv;
  }
  /** A material that lays the picture flat over whatever uses the town-wide uv (0..1 over `size` metres). */
  function material(cv, x0, y0, S, sides) {
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    t.repeat.setScalar(size / S); t.offset.set((town.x0 - x0) / S, (town.y0 - y0) / S);
    return new THREE.MeshLambertMaterial({ map: t, side: sides || THREE.FrontSide });
  }
  return { square, material };
}
