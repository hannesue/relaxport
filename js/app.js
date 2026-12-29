import { km, overpass } from './geo.js';
import { openGuide } from './guide3d.js';

const $ = id => document.getElementById(id);
const [airports, data] = await Promise.all(['data/airports.json', 'data/spots.json'].map(u => fetch(u).then(r => r.json())));
const byCode = new Map(airports.map(a => [a[0], a])); // [code,name,city,country,lat,lon,large]
const countries = new Intl.DisplayNames(['en'], { type: 'region' });
let current = null, here = null, filter = 'free', osm = {}, map = null, pin, you, picked = false;

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const distance = a => here ? km(here, [a[5], a[4]]) : null;
const far = d => `${d < 10 ? d.toFixed(1) : Math.round(d)} km away`;

/* ---------- Map ---------- */
try {
  map = new maplibregl.Map({ container: 'map', style: 'https://tiles.openfreemap.org/styles/positron', center: [8, 50], zoom: 3.5, attributionControl: false });
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-right');
  let ready = false, plain = false;
  map.on('error', () => { // street map unreachable: plain background
    if (ready || plain) return;
    plain = true;
    map.setStyle({ version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#ece7df' } }] });
  });
  map.on('load', () => {
    ready = true;
    // Tint the street map to match the app
    for (const l of map.getStyle().layers) {
      if (l.type === 'background') map.setPaintProperty(l.id, 'background-color', '#f7f4ef');
      else if (l.type === 'fill' && /water/.test(l.id)) map.setPaintProperty(l.id, 'fill-color', '#cdd6e3');
    }
    map.addSource('ap', { type: 'geojson', data: { type: 'FeatureCollection', features: airports.map(a => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [a[5], a[4]] }, properties: { code: a[0] } })) } });
    map.addLayer({ id: 'ap', type: 'circle', source: 'ap', paint: { 'circle-radius': 5, 'circle-color': '#1e2a52', 'circle-opacity': .35, 'circle-stroke-width': 1.5, 'circle-stroke-color': '#fff' } });
    map.on('click', 'ap', e => { picked = true; select(e.features[0].properties.code); });
    if (current) fly();
  });
} catch { /* no WebGL: the rest of the app still works */ }

function fly() {
  if (!map || !current) return;
  const at = [current[5], current[4]];
  if (!pin) { const el = document.createElement('div'); el.className = 'pulse'; pin = new maplibregl.Marker({ element: el }); }
  pin.setLngLat(at).addTo(map);
  map.flyTo({ center: at, zoom: 11.2, padding: { top: 70, bottom: 320, left: 0, right: 0 } });
}

/* ---------- Home ---------- */
function select(code) {
  current = byCode.get(code);
  const d = distance(current);
  $('hName').textContent = current[1];
  $('hSub').textContent = d == null ? current[2] : d < 5 ? 'You are here' : far(d);
  $('relax').disabled = false;
  fly();
}

const nearestList = n => airports.map(a => [distance(a), a]).sort((x, y) => x[0] - y[0]).slice(0, n).map(x => x[1]);

function locate() {
  const fallback = () => { if (!current) { select('DUB'); $('hSub').textContent = 'Location off, showing Dublin'; } };
  if (!navigator.geolocation) return fallback();
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    here = [coords.longitude, coords.latitude];
    if (map) {
      if (!you) { const el = document.createElement('div'); el.className = 'you'; you = new maplibregl.Marker({ element: el }); }
      you.setLngLat(here).addTo(map);
    }
    select(picked && current ? current[0] : nearestList(1)[0][0]);
  }, fallback, { enableHighAccuracy: true, timeout: 10000 });
}

/* ---------- Airport picker ---------- */
function list(items, label) {
  $('pLabel').textContent = label;
  $('results').replaceChildren(...items.map(a => {
    const li = document.createElement('li');
    li.innerHTML = `<span class="code">${a[0]}</span><span class="who"><strong>${esc(a[1])}</strong><small>${esc(a[2])}${distance(a) == null ? '' : ' · ' + far(distance(a))}</small></span>`;
    li.onclick = () => { picked = true; $('picker').hidden = true; select(a[0]); };
    return li;
  }));
}
const suggestions = () => here ? list(nearestList(6), 'Near you') : list(Object.keys(data.airports).map(c => byCode.get(c)), 'With hand-picked spots');
$('change').onclick = () => { $('search').value = ''; suggestions(); $('picker').hidden = false; };
$('pclose').onclick = () => $('picker').hidden = true;
$('search').oninput = e => {
  const q = e.target.value.trim().toLowerCase();
  if (q.length < 2) return suggestions();
  const hits = airports.filter(a => `${a[0]} ${a[1]} ${a[2]}`.toLowerCase().includes(q))
    .sort((a, b) => (b[0].toLowerCase() === q) - (a[0].toLowerCase() === q) || b[6] - a[6]).slice(0, 12);
  list(hits, hits.length ? 'Results' : 'No airport found');
};

/* ---------- Relax page ---------- */
const spotsFor = () => data.airports[current[0]] || osm[current[0]];

function show() {
  const relaxing = location.hash === '#relax' && current;
  $('home').hidden = !!relaxing; $('relaxView').hidden = !relaxing;
  if (!relaxing) { map?.resize(); return; }
  const d = distance(current);
  $('apWhere').textContent = d != null && d < 5 ? 'You are at' : 'Relaxing at';
  $('apName').textContent = current[1];
  $('apSub').textContent = `${current[0]} · ${current[2]}, ${countries.of(current[3])}` + (d != null && d >= 5 ? ` · ${far(d)}` : '');
  const all = spotsFor();
  if (Array.isArray(all) && !all.some(s => s.t === filter) && all.length) filter = all[0].t;
  render();
  scrollTo(0, 0);
  if (!all) loadOsm(current);
}

async function loadOsm(a) {
  osm[a[0]] = 'loading'; render();
  const q = `(around:2500,${a[4]},${a[5]})`;
  try {
    const els = await overpass(`[out:json][timeout:25];(nwr${q}["amenity"~"^(lounge|shower)$"];nwr${q}["aeroway"="lounge"];nwr${q}["tourism"~"^(capsule_hotel)$"];nwr${q}["leisure"="outdoor_seating"]["access"!="private"];nwr${q}["room"~"^(quiet|rest)"];nwr${q}["name"~"lounge|nap|sleep|quiet|yoga|relax",i]["indoor"];);out center tags 40;`);
    osm[a[0]] = els.filter(e => e.tags?.name || e.tags?.amenity).map(e => {
      const t = e.tags, paid = t.fee === 'yes' || /lounge|hotel|pod|cab/i.test(`${t.amenity} ${t.aeroway} ${t.tourism} ${t.name}`);
      return { n: t.name || t.amenity, t: t.fee === 'no' ? 'free' : paid || t.amenity === 'shower' ? 'paid' : 'free', where: t.level != null ? `Level ${t.level}` : 'See the 3D guide', zone: '', term: '', review: 'Found on OpenStreetMap. No reviews checked, and free or paid is a best guess.',
        lat: e.lat ?? e.center.lat, lon: e.lon ?? e.center.lon, level: t.level, src: `https://www.openstreetmap.org/${e.type}/${e.id}` };
    });
  } catch { osm[a[0]] = 'error'; }
  if (current === a) render();
}

function render() {
  const all = spotsFor(), box = $('list');
  document.querySelectorAll('.switch button').forEach(b => b.classList.toggle('on', b.dataset.f === filter));
  const empty = text => box.innerHTML = `<p class="empty">${text}</p>`;
  if (all === 'loading') return empty('Looking for calm corners…');
  if (all === 'error') { delete osm[current[0]]; return empty('Could not reach the map data. Go home and tap Relax to retry.'); }
  const spots = (all || []).filter(s => s.t === filter);
  if (!spots.length) return empty(`No ${filter} spot found here yet.`);
  box.replaceChildren(...spots.map((s, i) => {
    const el = document.createElement('article'); el.className = 'spot';
    el.style.animationDelay = `${i * 90}ms`;
    el.innerHTML = `<div class="row1"><div><h2>${esc(s.n)}</h2><div class="where">${s.price ? `<span class="price">${esc(s.price)}</span> · ` : ''}${esc([s.term, s.where].filter(Boolean)[0] || '')}</div></div><button class="go" aria-label="Guide me to ${esc(s.n)}">➤</button></div>
      <div class="more" hidden><p>${esc(s.review)}</p><p class="where">${esc([s.term, s.zone, s.where].filter(Boolean).join(' · '))}</p><a href="${esc(s.src)}" target="_blank" rel="noopener">Source</a></div>`;
    el.onclick = e => { if (!e.target.closest('a,.go')) el.querySelector('.more').hidden = !el.querySelector('.more').hidden; };
    el.querySelector('.go').onclick = () => openGuide(current, s, here);
    return el;
  }));
}

// The Relax button grows into the next page
function bloom() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { location.hash = 'relax'; return; }
  const r = $('relax').getBoundingClientRect(), el = document.createElement('div');
  el.className = 'bloom';
  Object.assign(el.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  document.body.append(el);
  el.getBoundingClientRect(); // start the transition from the button size
  el.style.transform = `scale(${Math.hypot(innerWidth, innerHeight) * 2.2 / r.width})`;
  setTimeout(() => { location.hash = 'relax'; setTimeout(() => { el.style.opacity = 0; setTimeout(() => el.remove(), 500); }, 80); }, 620);
}

document.querySelectorAll('.switch button').forEach(b => b.onclick = () => { filter = b.dataset.f; render(); });
$('relax').onclick = bloom;
$('back').onclick = () => { history.replaceState(null, '', location.pathname); show(); };
addEventListener('hashchange', show);
$('demo').onclick = () => openGuide(current, { n: 'Quiet lounge (demo)', gate: 'A1', where: 'Demo terminal' }, null, true);
history.replaceState(null, '', location.pathname);
locate();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
