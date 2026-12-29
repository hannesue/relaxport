import { km, overpass } from './geo.js';
import { openGuide } from './guide3d.js';

const $ = id => document.getElementById(id);
const [airports, data] = await Promise.all(['data/airports.json', 'data/spots.json'].map(u => fetch(u).then(r => r.json())));
const byCode = new Map(airports.map(a => [a[0], a])); // [code,name,city,country,lat,lon,large]
let current = null, here = null, filter = 'free', osm = {}, map = null;

try {
  map = new maplibregl.Map({ container: 'map', style: 'https://tiles.openfreemap.org/styles/liberty', center: [8, 50], zoom: 3.5, attributionControl: { compact: true } });
  let ready = false, plain = false;
  map.on('error', () => { // street map unreachable: keep the airport dots on a plain background
    if (ready || plain) return;
    plain = true;
    map.setStyle({ version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#1a2347' } }] });
  });
  map.on('load', () => {
    ready = true;
    map.addSource('ap', { type: 'geojson', data: { type: 'FeatureCollection', features: airports.map(a => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [a[5], a[4]] }, properties: { code: a[0], large: a[6], curated: data.airports[a[0]] ? 1 : 0 } })) } });
    map.addLayer({ id: 'ap', type: 'circle', source: 'ap', filter: ['any', ['>=', ['zoom'], 5], ['==', ['get', 'large'], 1], ['==', ['get', 'curated'], 1]],
      paint: { 'circle-radius': ['case', ['==', ['get', 'curated'], 1], 8, 4.5], 'circle-color': ['case', ['==', ['get', 'curated'], 1], '#14b8a6', '#6366f1'], 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' } });
    map.on('click', 'ap', e => select(e.features[0].properties.code));
    if (current) fly(current);
  });
} catch (e) { $('map').textContent = 'The map could not start on this device. Search still works.'; }

const fly = a => map?.flyTo({ center: [a[5], a[4]], zoom: 11, padding: { bottom: innerHeight * .4 } });
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

function select(code, move = true) {
  current = byCode.get(code);
  $('apName').textContent = `${current[1]} (${code})`;
  const d = here ? km(here, [current[5], current[4]]) : null;
  $('apSub').textContent = `${current[2]}, ${current[3]}` + (d != null ? ` · ${d < 10 ? d.toFixed(1) : Math.round(d)} km from you` : '');
  if (move) fly(current);
  render();
  if (!data.airports[code] && !osm[code]) loadOsm(current);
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
  if (!current) return;
  const all = data.airports[current[0]] || osm[current[0]], list = $('list');
  if (all === 'loading') return list.innerHTML = '<p class="meta">Searching OpenStreetMap…</p>';
  if (all === 'error') { delete osm[current[0]]; return list.innerHTML = '<p class="meta">Could not reach the map data. Tap the airport again to retry.</p>'; }
  const spots = (all || []).filter(s => s.t === filter);
  if (!spots.length) return list.innerHTML = `<p class="meta">No ${filter} spot found here yet. Try the other side of the switch.</p>`;
  list.replaceChildren(...spots.map((s, i) => {
    const el = document.createElement('article'); el.className = 'spot';
    el.innerHTML = `${s.price ? `<span class="price">${esc(s.price)}</span>` : ''}<h2>${i + 1}. ${esc(s.n)}</h2><div class="meta">${esc([s.term, s.zone, s.where].filter(Boolean).join(' · '))}</div><p>${esc(s.review)}</p><div class="row"><button class="go">Guide me</button><a href="${esc(s.src)}" target="_blank" rel="noopener">Source</a></div>`;
    el.querySelector('.go').onclick = () => openGuide(current, s, here);
    return el;
  }));
}

document.querySelectorAll('.switch button').forEach(b => b.onclick = () => {
  filter = b.dataset.f;
  document.querySelectorAll('.switch button').forEach(x => x.classList.toggle('on', x === b));
  render();
});

$('search').oninput = e => {
  const q = e.target.value.trim().toLowerCase();
  const hits = q.length < 2 ? [] : airports.filter(a => `${a[0]} ${a[1]} ${a[2]}`.toLowerCase().includes(q))
    .sort((a, b) => (b[0].toLowerCase() === q) - (a[0].toLowerCase() === q) || b[6] - a[6]).slice(0, 6);
  $('results').replaceChildren(...hits.map(a => {
    const li = document.createElement('li'); li.textContent = `${a[0]} · ${a[1]}`;
    li.onclick = () => { $('results').replaceChildren(); $('search').value = ''; select(a[0]); };
    return li;
  }));
};

let marker;
function locate() {
  if (!navigator.geolocation) return fallback();
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    here = [coords.longitude, coords.latitude];
    if (map) { marker ||= new maplibregl.Marker({ color: '#f43f5e' }); marker.setLngLat(here).addTo(map); }
    const near = airports.map(a => [km(here, [a[5], a[4]]), a]).sort((x, y) => x[0] - y[0])[0][1];
    select(near[0]);
  }, fallback, { enableHighAccuracy: true, timeout: 10000 });
}
function fallback() { if (!current) { select('DUB'); $('apSub').textContent += ' · location off, showing Dublin'; } }
$('locate').onclick = locate;
$('grab').onclick = () => $('sheet').classList.toggle('big');
$('demo').onclick = () => openGuide(current || byCode.get('DUB'), { n: 'Quiet lounge (demo)', gate: 'A1', where: 'Demo terminal' }, null, true);
locate();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
