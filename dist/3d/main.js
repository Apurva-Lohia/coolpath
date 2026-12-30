// The page around the 3D view: places, clock, route cards, small map.
import { Town, localTime, sunPosition, sunVector } from "./engine.mjs";
import { makeWalk } from "./walk.js";

const $ = (id) => document.getElementById(id), esc = (s) => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const KINDS = [
  { key: "shade", name: "Shadiest right now", color: "#2fbf71", note: "3D shadows of buildings and trees" },
  { key: "canopy", name: "2D CoolPath", color: "#f2a93b", note: "most mapped tree canopy, any time" },
  { key: "short", name: "Shortest", color: "#5b7fd6", note: "" },
];
async function start() {
  const got = await fetch("scene.json"); if (!got.ok) throw new Error("scene.json is missing. Run: python scripts/build_scene3d.py");
  const town = new Town(await got.json()), about = town.about;
  const toXY = (lat, lon) => [(lon - about.lon0) * about.mx, (lat - about.lat0) * about.my];

  // ---------- places: the 2D presets, then streets, then named buildings ----------
  const places = new Map(town.raw.places.map(p => [p.name, p.xy])), mid = new Map();
  for (const e of town.edges) if (e.name) { const p = e.xy[e.xy.length >> 1], d = Math.hypot(...p); if (!mid.has(e.name) || d < mid.get(e.name)[2]) mid.set(e.name, [...p, d]); }
  for (const [n, p] of [...mid].sort()) if (!places.has(n)) places.set(n, p.slice(0, 2));
  for (const b of town.buildings) if (b.name && !places.has(b.name)) places.set(b.name, [b.cx, b.cy]);
  $("places").innerHTML = [...places.keys()].map(n => `<option value="${esc(n)}"></option>`).join("");
  const find = (text) => { const q = text.trim().toLowerCase(); if (!q) return null; const names = [...places.keys()], n = names.find(k => k.toLowerCase() === q) || names.find(k => k.toLowerCase().startsWith(q)) || names.find(k => k.toLowerCase().includes(q)); return n ? { name: n, xy: places.get(n) } : null; };

  let A = null, B = null, chosen = "shade", picking = null, routes = [], minutes = 930, playing = 0, sun = null, edgeSun = null, walk = null;
  const params = new URLSearchParams(location.search), fromLink = (k) => { const v = (params.get(k) || "").split(",").map(Number); return v.length === 2 && v.every(Number.isFinite) && params.get(k) ? { name: params.get(`${k}Name`) || "Point from the 2D map", xy: toXY(...v) } : null; };
  A = fromLink("from") || find("Redfern Station"); B = fromLink("to") || find("University of Sydney · Eastern");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: about.tz }).format(new Date());
  $("date").value = /^\d{4}-\d\d-\d\d$/.test(params.get("date") || "") ? params.get("date") : today;
  if (/^\d\d:\d\d$/.test(params.get("time") || "")) { const [h, m] = params.get("time").split(":").map(Number); minutes = Math.max(300, Math.min(1260, h * 60 + m)); }

  walk = makeWalk({
    town, view: $("view"), isPicking: () => !!picking,
    onPick(xy) { const p = { name: `Point ${picking}`, xy }; if (picking === "A") { A = p; $("from").value = p.name; picking = "B"; $("pick").textContent = "Now click B…"; walk.setPins(A.xy, null); } else { B = p; $("to").value = p.name; picking = null; $("pick").textContent = "⊙ Pick spots"; plan(); } },
    onStatus(s) {
      $("where").innerHTML = `${{ sun: "☀️ In the sun", shade: "🌳 In the shade", down: "🌙 Sun is down" }[s.light]}${s.street ? ` · ${esc(s.street)}` : ""} · facing ${s.facing}`;
      $("above").setAttribute("aria-pressed", s.above); document.querySelectorAll("#faces button").forEach(b => b.classList.toggle("on", b.dataset.id === s.who));
    },
  });
  $("faces").innerHTML = walk.family.map(f => `<button type="button" data-id="${f.id}" title="Walk as ${f.name}"><img alt="" src="${walk.faces[f.id]}">${f.name}</button>`).join("");
  $("faces").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { walk.choose(b.dataset.id); b.blur(); } });

  // ---------- time ----------
  const clock = () => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  function setTime() {
    const s = sunPosition(localTime($("date").value || today, clock(), about.tz), about.lat0, about.lon0), h = Math.floor(minutes / 60);
    $("time").value = minutes; $("clock").textContent = `${(h + 11) % 12 + 1}:${String(minutes % 60).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
    $("sun").textContent = s.elevation > 0 ? `sun ${Math.round(s.elevation)}° up in the ${["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round(s.azimuth / 45) % 8]}` : "sun is down";
    sun = s; edgeSun = town.edgeSun(sunVector(s)); walk.setSun(s); plan();
  }
  // ---------- routes ----------
  function plan() {
    $("from").value = A?.name || ""; $("to").value = B?.name || ""; if (!A || !B) return;
    const a = town.nearestNode(...A.xy), b = town.nearestNode(...B.xy), pref = Number($("pref").value);
    const cost = { short: () => 0, canopy: (i) => 1 - town.edges[i].canopy, shade: (i) => edgeSun[i] };
    routes = KINDS.map(k => ({ ...k, route: town.route(a.node, b.node, cost[k.key], k.key === "short" ? 0 : pref, edgeSun) }));
    show(a.node === b.node);
  }
  function show(same) {
    const night = sun.elevation <= 0, by = Object.fromEntries(routes.map(r => [r.key, r.route]));
    $("cards").innerHTML = same || !by.short ? "" : routes.map(r => `<button type="button" class="card ${r.key === chosen ? "on" : ""}" data-key="${r.key}" aria-pressed="${r.key === chosen}"><i style="background:${r.color}"></i><b>${r.name}</b><b>${Math.round(r.route.length)} m</b><em>${night ? "no direct sun now" : `${Math.round(r.route.sun)} m in the sun (${Math.round(100 * r.route.sun / r.route.length)}%)`} · ${Math.max(1, Math.ceil(r.route.length / 80))} min</em></button>`).join("");
    if (same || !by.short) $("verdict").textContent = "Pick two places that are further apart.";
    else if (night) $("verdict").textContent = "The sun is down, so every way is in shade. Move the clock.";
    else {
      const less = by.short.sun - by.shade.sun, more = by.shade.length - by.short.length, flat = by.canopy.sun - by.shade.sun;
      $("verdict").textContent = less < 5 ? "The shortest way is already about as shady as it gets now." : `Going the shady way saves about ${Math.round(less)} m of sun for ${more < 1 ? "no extra walking" : `${Math.round(more)} m extra walking`}.${flat > 20 ? ` The 2D map's leafy route gets ${Math.round(flat)} m more sun than it.` : ""}`;
    }
    walk.setRoutes(same ? [] : routes, chosen); walk.setPins(A.xy, B.xy);
  }
  $("cards").addEventListener("click", (e) => { const c = e.target.closest(".card"); if (c) { chosen = c.dataset.key; show(false); } });
  for (const [id, put] of [["from", (p) => { A = p; }], ["to", (p) => { B = p; }]]) $(id).addEventListener("change", () => { const p = find($(id).value); if (!p) { $("verdict").textContent = `I can't find "${$(id).value}". Try a street or building name.`; return; } put(p); plan(); });
  $("plan").addEventListener("submit", (e) => { e.preventDefault(); document.activeElement.blur(); });
  $("swap").addEventListener("click", () => { [A, B] = [B, A]; plan(); });
  $("pick").addEventListener("click", () => { picking = picking ? null : "A"; $("pick").textContent = picking ? "Click A…" : "⊙ Pick spots"; if (picking && !walk.above) walk.lookFromAbove(true); });
  $("pref").addEventListener("input", plan); $("date").addEventListener("change", setTime);
  let queued = 0; $("time").addEventListener("input", () => { minutes = Number($("time").value); if (!queued) queued = requestAnimationFrame(() => { queued = 0; setTime(); }); });
  $("play").addEventListener("click", () => { if (playing) { clearInterval(playing); playing = 0; } else playing = setInterval(() => { minutes = minutes >= 1260 ? 300 : minutes + 5; setTime(); }, 220); $("play").textContent = playing ? "❚❚" : "▶"; });
  $("start").addEventListener("click", () => { if (walk.above) walk.lookFromAbove(false); walk.goToStart(); $("start").blur(); });
  $("above").addEventListener("click", () => { walk.lookFromAbove(!walk.above); $("above").blur(); });
  $("together").addEventListener("change", () => { walk.bring($("together").checked); $("together").blur(); }); $("speed").addEventListener("input", () => walk.setSpeed(Number($("speed").value)));

  // ---------- how the town looks ----------
  const KEY = "coolpath-google-key", say = (t) => { $("lookmsg").textContent = t; }; let look = "drawn";
  function credits() {
    const box = $("credits"), [b, span] = box.children; box.hidden = look === "drawn"; b.textContent = look === "google" ? "Google Maps" : "";
    span.textContent = look === "google" ? walk.google?.credits() || "" : "Aerial photo © State Government of NSW and Spatial Services (DCS), January 2021";
  }
  async function setLook(want) {
    const key = localStorage.getItem(KEY); $("keybox").hidden = want !== "google" || !!(key && walk.google); if (want === "google" && !key) { $("gkey").focus(); return; }
    say(want === "drawn" ? "" : "Loading…");
    try { await walk.setLook(want, { key, onFail: () => { walk.dropGoogle(); setLook("photo").then(() => { $("keybox").hidden = false; say("Google did not accept that key. Check that the Map Tiles API and billing are on, and that this address is allowed for the key."); }); } }); look = want; $("keybox").hidden = true; say(want === "google" ? "Shade numbers and routes still use the map, not Google's model." : ""); }
    catch (e) { console.warn(e); say(want === "photo" ? "The NSW photo service can't be reached, so this is the drawn town." : "Google's viewer could not start."); }
    document.querySelectorAll("[data-look]").forEach(b => b.setAttribute("aria-pressed", b.dataset.look === look)); $("liftbox").hidden = look !== "google"; credits();
  }
  document.querySelectorAll("[data-look]").forEach(b => b.addEventListener("click", () => { b.blur(); setLook(b.dataset.look); })); setInterval(credits, 1000);
  const useKey = () => { const v = $("gkey").value.trim(); if (!v) return; localStorage.setItem(KEY, v); $("gkey").value = ""; walk.dropGoogle(); setLook("google"); };
  $("gkeygo").addEventListener("click", useKey); $("gkey").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); useKey(); } });
  $("gkeyforget").addEventListener("click", () => { localStorage.removeItem(KEY); walk.dropGoogle(); setLook("photo").then(() => say("Your key is gone from this browser.")); }); $("lift").addEventListener("input", () => walk.google?.lift(Number($("lift").value)));

  // ---------- small map ----------
  const mini = $("mini"), g = mini.getContext("2d"), VIEW = 620, { overview, size } = walk.world, k = mini.width / VIEW;
  function drawMini() {
    const cx = walk.me.x, cy = walk.me.y, X = (x) => (x - cx + VIEW / 2) * k, Y = (y) => (cy - y + VIEW / 2) * k, s = overview.width / size;
    g.fillStyle = "#93c95a"; g.fillRect(0, 0, 360, 360); g.drawImage(walk.world.photoCanvas || overview, (cx - VIEW / 2 - town.x0) * s, overview.height - (cy + VIEW / 2 - town.y0) * s, VIEW * s, VIEW * s, 0, 0, 360, 360);
    g.fillStyle = "#a99a88"; if (!walk.world.photoCanvas) for (const b of town.buildings) if (Math.abs(b.cx - cx) < VIEW * 0.6 && Math.abs(b.cy - cy) < VIEW * 0.6) { g.beginPath(); const r = b.rings[0]; for (let i = 0; i < r.length; i += 2) g.lineTo(X(r[i]), Y(r[i + 1])); g.fill(); }
    g.lineJoin = "round"; for (const r of [...routes].sort((a, b) => (a.key === chosen) - (b.key === chosen))) if (r.route) { g.strokeStyle = r.color; g.lineWidth = r.key === chosen ? 7 : 3; g.beginPath(); r.route.path.forEach(p => g.lineTo(X(p[0]), Y(p[1]))); g.stroke(); }
    g.save(); g.translate(180, 180); g.rotate(-walk.me.yaw); g.fillStyle = "#174d40"; g.strokeStyle = "#fff"; g.lineWidth = 3; g.beginPath(); g.moveTo(15, 0); g.lineTo(-10, 10); g.lineTo(-5, 0); g.lineTo(-10, -10); g.closePath(); g.fill(); g.stroke(); g.restore();
    g.fillStyle = "#174d40"; g.font = "700 20px system-ui"; g.fillText("N", 172, 24);
  }
  mini.addEventListener("click", (e) => { const b = mini.getBoundingClientRect(); walk.standAt(walk.me.x + ((e.clientX - b.left) / b.width - 0.5) * VIEW, walk.me.y + (0.5 - (e.clientY - b.top) / b.height) * VIEW); if (walk.above) walk.lookFromAbove(true); });

  const n = about.buildings, t = about.trees;
  $("about").innerHTML = `Streets, building outlines and tree positions are real (OpenStreetMap via Overture Maps, City of Sydney trees). <b>Heights are mostly estimates:</b> of ${n.total.toLocaleString()} buildings, ${n.height_in_map} have a mapped height, ${n.from_floors.toLocaleString()} come from the number of floors, and ${n.guessed.toLocaleString()} are guessed from the type of building. ${t.with_real_height ? `${t.with_real_height.toLocaleString()} trees have the height the council recorded; the rest are guessed.` : "Tree heights are guessed from the crown width."} Ground heights are the NSW 5 m model. Street lights are the council's. With <b>Real photo</b> on, the ground and roofs are the NSW Government's aerial photo from January 2021, so the cars you see painted on the road were really there, and some of that morning's shadows still show. <b>Walls, windows, doors</b>, people, traffic, hedges and flowers are made up. Some garden trees are missing. Routes are not checked for steps, access or safety.<br>© OpenStreetMap contributors, Overture Maps (ODbL) · City of Sydney trees and lights (CC BY 4.0) · ground heights © NSW Spatial Services · three.js (MIT)`;
  setTime(); walk.goToStart(); setInterval(drawMini, 150); $("loading").hidden = true; setLook("photo");
  window.coolpath3d = { town, walk, get routes() { return routes; }, get look() { return look; } };
}
start().catch((e) => { console.error(e); $("loading").textContent = `Could not start the 3D view: ${e.message}`; });
