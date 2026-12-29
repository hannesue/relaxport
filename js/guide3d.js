import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { overpass, projector } from './geo.js';
import { buildGraph, nearest, astar, steps, levelsOf, FLOOR } from './route.js';
import { demoTerminal } from './demo.js';

const $ = id => document.getElementById(id);
let renderer, scene, camera, controls, S, watchId, raf;
const cache = new Map();

const query = ([lon, lat]) => {
  const a = `(around:1800,${lat},${lon})`;
  return `[out:json][timeout:25];(way${a}[indoor];way${a}["highway"~"^(footway|corridor|steps|pedestrian)$"];way${a}["aeroway"="terminal"];node${a}["highway"="elevator"];node${a}["aeroway"="gate"];node${a}[amenity];node${a}[shop];way${a}[amenity];);out body geom;`;
};

function label(text, color = '#eef1fb') {
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = 512; c.height = 96; x.font = 'bold 40px sans-serif'; x.textAlign = 'center';
  x.lineWidth = 8; x.strokeStyle = '#070a14'; x.strokeText(text, 256, 60); x.fillStyle = color; x.fillText(text, 256, 60);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  s.scale.set(34, 6.4, 1); s.renderOrder = 10;
  return s;
}

function setup() {
  if (renderer) return;
  renderer = new THREE.WebGLRenderer({ canvas: $('scene'), antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  camera = new THREE.PerspectiveCamera(48, 1, 1, 6000);
  controls = new OrbitControls(camera, $('scene'));
  controls.enableDamping = true; controls.maxPolarAngle = 1.45;
  let down;
  $('scene').addEventListener('pointerdown', e => down = [e.clientX, e.clientY]);
  $('scene').addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6 || !S?.nodes) return;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1), camera);
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -S.level * FLOOR), new THREE.Vector3());
    if (!hit) return;
    if (S.target) { stopGps(); plan(hit, S.level); return; }
    // First tap on an unpinned spot sets where it is, remembered on this phone
    S.target = { p: { x: hit.x, z: hit.z }, level: S.level, exact: 'the pin you set', mine: true };
    try { localStorage.setItem(S.pinKey, JSON.stringify(S.target)); } catch { /* not remembered */ }
    $('repin').hidden = false;
    plan(S.me || S.start(S.target.p), S.level);
  });
}

function buildScene(elements) {
  scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x101530, 2.4));
  S.floors = new Map();
  const floor = level => {
    if (!S.floors.has(level)) { const g = new THREE.Group(); g.position.y = level * FLOOR; scene.add(g); S.floors.set(level, g); }
    return S.floors.get(level);
  };
  for (const e of elements) {
    const t = e.tags || {};
    if (e.type === 'way' && e.geometry) {
      const pts = e.geometry.map(g => S.project(g.lon, g.lat));
      const closed = pts.length > 3 && Math.hypot(pts[0].x - pts.at(-1).x, pts[0].z - pts.at(-1).z) < .5;
      if (closed && (t.indoor || t.aeroway === 'terminal' || t.amenity)) {
        const shape = new THREE.Shape(pts.map(p => new THREE.Vector2(p.x, -p.z)));
        const base = t.aeroway === 'terminal';
        for (const level of base ? [0] : levelsOf(t)) {
          const geo = new THREE.ExtrudeGeometry(shape, { depth: base ? .4 : 2.2, bevelEnabled: false });
          geo.rotateX(-Math.PI / 2);
          const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: base ? 0x27345f : 0x46548a, transparent: true, opacity: base ? .6 : .38 }));
          if (base) mesh.position.y = -1;
          mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x8d99c4, transparent: true, opacity: .5 })));
          floor(level).add(mesh);
          if (t.name && !base && S.demo) {
            const c = pts.slice(0, -1).reduce((a, p) => ({ x: a.x + p.x / (pts.length - 1), z: a.z + p.z / (pts.length - 1) }), { x: 0, z: 0 });
            const l = label(t.name, '#aab6e8'); l.position.set(c.x, 6, c.z); floor(level).add(l);
          }
        }
      }
      if (t.highway && !closed) {
        const stairs = t.highway === 'steps', lv = levelsOf(t);
        const lo = Math.min(...lv), hi = Math.max(...lv), [a, b] = t.incline === 'down' ? [hi, lo] : [lo, hi];
        const v = pts.map((p, i) => new THREE.Vector3(p.x, (stairs ? (b - a) * i / (pts.length - 1) : 0) * FLOOR + .2, p.z));
        floor(stairs ? a : lv[0]).add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(v), new THREE.LineBasicMaterial({ color: stairs ? 0xf7f4ef : 0x46578f })));
      }
    } else if (e.type === 'node' && t.aeroway === 'gate' && t.ref) {
      const p = S.project(e.lon, e.lat), l = label('Gate ' + t.ref, '#cfd3e6');
      l.position.set(p.x, 5, p.z); l.scale.multiplyScalar(.7); floor(levelsOf(t)[0]).add(l);
    }
  }
  if (!S.floors.size) floor(0);
  S.walker = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xf4b393, emissive: 0xa8684a });
  const cone = new THREE.Mesh(new THREE.ConeGeometry(2, 4, 24), mat); cone.rotation.x = Math.PI; cone.position.y = 2.6;
  const head = new THREE.Mesh(new THREE.SphereGeometry(1.6, 24, 16), mat); head.position.y = 5.8;
  S.ring = new THREE.Mesh(new THREE.RingGeometry(2.4, 3, 40), new THREE.MeshBasicMaterial({ color: 0xf4b393, transparent: true, side: THREE.DoubleSide }));
  S.ring.rotation.x = -Math.PI / 2; S.ring.position.y = .5;
  S.walker.add(cone, head, S.ring); scene.add(S.walker);
  S.routeGroup = new THREE.Group(); scene.add(S.routeGroup);
}

function findTarget(elements, spot) {
  const at = e => e.lat != null ? e : e.geometry && { lat: e.geometry.reduce((s, g) => s + g.lat, 0) / e.geometry.length, lon: e.geometry.reduce((s, g) => s + g.lon, 0) / e.geometry.length };
  let hit;
  if (spot.lat != null) hit = { lat: spot.lat, lon: spot.lon, tags: { level: spot.level }, exact: 'the place itself' };
  if (!hit && spot.osm) { const re = new RegExp(spot.osm, 'i'); hit = elements.find(e => re.test(e.tags?.name || '')); if (hit) hit = { ...at(hit), tags: hit.tags, exact: 'the place itself' }; }
  if (!hit && spot.gate) { const g = elements.find(e => e.tags?.aeroway === 'gate' && e.tags.ref?.replace(/\s/g, '').toUpperCase() === spot.gate); if (g) hit = { ...at(g), tags: g.tags, exact: 'Gate ' + spot.gate + ', right by it' }; }
  if (!hit && spot.gate) {
    // The exact gate is not mapped: use the closest gate number on the same pier
    const [, pier, num] = spot.gate.match(/^([A-Z]*)(\d+)$/) || [];
    let best = 4;
    for (const e of elements) {
      if (e.tags?.aeroway !== 'gate') continue;
      for (const ref of String(e.tags.ref || '').toUpperCase().replace(/\s/g, '').split(/[;,/]/)) {
        const m = ref.match(/^([A-Z]*)(\d+)$/);
        if (m && m[1] === pier && Math.abs(m[2] - num) < best) { best = Math.abs(m[2] - num); hit = { ...at(e), tags: e.tags, exact: `Gate ${ref}, close to Gate ${spot.gate} (approximate)` }; }
      }
    }
  }
  return hit && { p: S.project(hit.lon, hit.lat), level: levelsOf(hit.tags)[0], exact: hit.exact };
}

function showLevel(level) {
  S.level = level;
  for (const [l, g] of S.floors) g.traverse(o => { if (o.material) { o.material.userData.base ??= o.material.opacity; o.material.transparent = true; o.material.opacity = o.material.userData.base * (l === level ? 1 : .22); } });
  $('levels').replaceChildren(...[...S.floors.keys()].filter(Number.isInteger).sort((a, b) => b - a).map(l => {
    const b = document.createElement('button'); b.textContent = l; b.className = l === level ? 'on' : ''; b.onclick = () => showLevel(l); return b;
  }));
}

const vec = n => new THREE.Vector3(n.x, n.level * FLOOR, n.z);

// Plan from a point to the target; falls back to a clearly labelled straight line
function plan(from, level) {
  const t = S.target;
  if (!t) return;
  let route = null;
  const a = nearest(S.nodes, from, level), b = nearest(S.nodes, t.p, t.level);
  if (a && b && a.dist < 120 && b.dist < 80) route = astar(S.nodes, a.node.key, b.node.key);
  S.routeGroup.clear();
  if (route && route.path.length > 1) {
    S.points = route.path.map(vec);
    S.info = steps(route, S.spot.n);
    $('gNote').textContent = `Route to ${t.exact}, from OpenStreetMap paths. Follow airport signs and staff first; security and closed doors are not mapped.`;
  } else {
    S.points = [new THREE.Vector3(from.x, level * FLOOR, from.z), new THREE.Vector3(t.p.x, t.level * FLOOR, t.p.z)];
    const d = S.points[0].distanceTo(S.points[1]);
    S.info = { total: d, list: [{ at: 0, text: `Head towards ${S.spot.n}` }] };
    $('gNote').textContent = 'No connected indoor path is mapped here. The line shows direction only, not a walkway.';
  }
  S.cum = [0];
  for (let i = 1; i < S.points.length; i++) S.cum.push(S.cum[i - 1] + S.points[i - 1].distanceTo(S.points[i]));
  const curve = new THREE.CurvePath();
  for (let i = 1; i < S.points.length; i++) curve.add(new THREE.LineCurve3(S.points[i - 1].clone().setY(S.points[i - 1].y + 1.2), S.points[i].clone().setY(S.points[i].y + 1.2)));
  S.routeGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 400, .8, 8), new THREE.MeshBasicMaterial({ color: 0xf4b393 })));
  S.arrows = Array.from({ length: 6 }, () => { const m = new THREE.Mesh(new THREE.SphereGeometry(1.3, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })); S.routeGroup.add(m); return m; });
  S.curve = curve;
  const pin = label(S.spot.n, '#f4b393'); pin.position.copy(S.points.at(-1)).y += 10; S.routeGroup.add(pin);
  S.done = 0; S.previewing = false;
  place(0);
}

// Put the walker a given distance along the route and update the instruction
function place(d, offRoute) {
  S.done = d;
  let i = 1; while (i < S.points.length - 1 && S.cum[i] < d) i++;
  const f = Math.min(1, Math.max(0, (d - S.cum[i - 1]) / ((S.cum[i] - S.cum[i - 1]) || 1)));
  const pos = S.points[i - 1].clone().lerp(S.points[i], f);
  S.walker.position.copy(pos);
  const level = Math.round(pos.y / FLOOR);
  if (level !== S.level && S.floors.has(level)) showLevel(level);
  const frac = d / (S.cum.at(-1) || 1), along = frac * S.info.total;
  const k = S.info.list.findLastIndex(s => s.at <= along + 1), next = S.info.list[k + 1];
  const left = Math.round(S.info.total * (1 - frac));
  $('gStep').textContent = (offRoute ? 'You are off the path. ' : '') + (next && next.at - along < 25 ? next.text : S.info.list[k].text) + (left > 8 ? ` · ${left} m` : '');
}

function snap(p) {
  let best = { d: Infinity, along: 0 };
  for (let i = 1; i < S.points.length; i++) {
    const a = S.points[i - 1], b = S.points[i], dx = b.x - a.x, dz = b.z - a.z;
    const f = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(p.x - a.x - dx * f, p.z - a.z - dz * f) + Math.abs(a.y / FLOOR - S.level) * 8;
    if (d < best.d) best = { d, along: S.cum[i - 1] + (S.cum[i] - S.cum[i - 1]) * f };
  }
  return best;
}

function stopGps() {
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = null; $('follow').classList.remove('on'); $('follow').textContent = 'Follow my GPS';
}

function startGps() {
  if (watchId != null) return stopGps();
  $('follow').classList.add('on'); $('follow').textContent = 'Stop following';
  S.previewing = false; let first = true;
  watchId = navigator.geolocation.watchPosition(({ coords }) => {
    const p = S.project(coords.longitude, coords.latitude);
    const away = Math.hypot(p.x, p.z);
    if (away > 4000) {
      $('gNote').textContent = `Your phone places you ${(away / 1000).toFixed(1)} km from this airport (accurate to about ${Math.round(coords.accuracy)} m). GPS follow works at the airport. Try Preview walk. If you are there, switch on precise location.`;
      return stopGps();
    }
    if (!S.walker) return; // terminal map still loading
    S.me = p;
    if (!S.target) {
      S.walker.position.set(p.x, S.level * FLOOR, p.z);
      if (first) { controls.target.copy(S.walker.position); camera.position.set(p.x - 60, S.level * FLOOR + 90, p.z + 100); first = false; }
      $('gStep').textContent = 'Showing where you are';
      $('gNote').textContent = `No map pin yet. Tap the floor where this spot is to get a route: ${S.spot.where}`;
      return;
    }
    if (first) { plan(p, S.level); first = false; }
    const s = snap(p);
    if (s.d > 40 && coords.accuracy < 30) plan(p, S.level); else place(s.along, s.d > 20);
    $('gNote').textContent = `GPS accuracy about ${Math.round(coords.accuracy)} m. Indoors it can drift, and it cannot tell floors: pick yours on the right.`;
  }, err => {
    if (err.code === 1) { $('gNote').textContent = 'Location is blocked. Allow it for this site to use GPS.'; stopGps(); }
    else $('gNote').textContent = 'Waiting for a GPS signal…';
  }, { enableHighAccuracy: true, maximumAge: 2000 });
}

function frame(time) {
  raf = requestAnimationFrame(frame);
  const w = innerWidth, h = innerHeight;
  if (renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  if (S.previewing) {
    place(Math.min(S.cum.at(-1), S.done + Math.min(.05, (time - (S.last || time)) / 1000) * Math.max(14, S.cum.at(-1) / 25)));
    if (S.done >= S.cum.at(-1)) S.previewing = false;
  }
  S.last = time;
  if (S.walker) {
    S.ring.scale.setScalar(1 + (time % 1400) / 1400); S.ring.material.opacity = 1 - (time % 1400) / 1400;
    if (S.previewing || watchId != null) { const move = S.walker.position.clone().sub(controls.target).multiplyScalar(.06); controls.target.add(move); camera.position.add(move); }
  }
  S.arrows?.forEach((a, i) => S.curve.getPointAt((time / 6000 + i / 6) % 1, a.position));
  controls.update();
  renderer.render(scene, camera);
}

export function closeGuide() { stopGps(); cancelAnimationFrame(raf); $('guide').hidden = true; S = null; }

export async function openGuide(airport, spot, here, demo = false) {
  setup();
  cancelAnimationFrame(raf);
  $('guide').hidden = false;
  $('gTitle').textContent = spot.n; $('gStep').textContent = 'Loading terminal map…'; $('gNote').textContent = spot.where || ''; $('levels').replaceChildren();
  const mine = S = { spot, demo, level: 0, project: projector([airport[5], airport[4]]) };
  $('close').onclick = closeGuide; $('follow').onclick = startGps;
  $('follow').hidden = demo;
  $('repin').hidden = true;
  $('repin').onclick = () => { try { localStorage.removeItem(mine.pinKey); } catch { /* nothing saved */ } stopGps(); openGuide(airport, spot, here, demo); };
  $('preview').onclick = () => { if (!mine.points) { $('gNote').textContent = `No route yet. Tap the floor where this spot is first: ${spot.where}`; return; } stopGps(); if (mine.done >= mine.cum.at(-1) - 1) mine.done = 0; mine.previewing = true; };
  renderer.clear();
  let elements;
  try {
    const key = demo ? 'demo' : airport[0];
    elements = cache.get(key) || (demo ? demoTerminal([airport[5], airport[4]]) : await overpass(query([airport[5], airport[4]])));
    cache.set(key, elements);
  } catch (e) { if (S === mine) $('gStep').textContent = e.message + '. Check your connection and try again.'; return; }
  if (S !== mine) return;
  buildScene(elements);
  S.nodes = buildGraph(elements, S.project);
  S.pinKey = `pin:${airport[0]}:${spot.n}`;
  let saved = null;
  try { saved = !demo && JSON.parse(localStorage.getItem(S.pinKey)); } catch { /* no saved pin */ }
  S.target = saved || findTarget(elements, spot);
  $('repin').hidden = !saved;
  const indoor = [...S.nodes.values()];
  const t = S.target?.p || indoor[0] || { x: 0, z: 0 };
  showLevel(S.target && S.floors.has(S.target.level) ? S.target.level : 0);
  controls.target.set(t.x, 0, t.z); camera.position.set(t.x - 90, 130, t.z + 160);
  raf = requestAnimationFrame(frame);
  const me = here && S.project(here[0], here[1]);
  const atAirport = me && Math.hypot(me.x, me.z) < 2500;
  // Start point: the user if they are at the airport, else the far end of the mapped paths
  S.start = to => {
    if (demo) return S.project(elements[0].geometry[0].lon, elements[0].geometry[0].lat);
    if (atAirport) return me;
    const near = indoor.filter(n => n.level === 0 && Math.hypot(n.x - to.x, n.z - to.z) < 300);
    return near.sort((a, b) => Math.hypot(b.x - to.x, b.z - to.z) - Math.hypot(a.x - to.x, a.z - to.z))[0] || { x: to.x - 120, z: to.z + 60 };
  };
  if (!S.target) {
    const c = atAirport ? me : t;
    S.walker.position.set(c.x, 0, c.z); S.walker.visible = true;
    controls.target.set(c.x, 0, c.z); camera.position.set(c.x - 90, 130, c.z + 160);
    $('gStep').textContent = 'Tap the floor where this spot is';
    $('gNote').textContent = `It is not on the map yet: ${spot.where}. Your tap sets the pin and draws the route.`;
    return;
  }
  const level = 0, from = S.start(t);
  showLevel(level); plan(from, level);
  controls.target.copy(S.walker.position).lerp(S.points.at(-1), .5);
  const span = Math.max(90, Math.min(500, S.points[0].distanceTo(S.points.at(-1)) * 1.3));
  camera.position.copy(controls.target).add(new THREE.Vector3(-span * .35, span * .85, span * .8));
  if (!demo && !atAirport) $('gNote').textContent += ' Starting point is an example: tap the floor to set yours.';
}
