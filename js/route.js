// Builds a walkable graph from OpenStreetMap indoor data and finds routes with A*.
export const levelsOf = tags => {
  const raw = tags?.level;
  if (raw == null) return [0];
  const out = String(raw).split(';').flatMap(s => {
    const m = s.trim().match(/^(-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)$/);
    if (!m) return [parseFloat(s)];
    const [a, b] = [+m[1], +m[2]];
    return Array.from({ length: Math.floor(b - a) + 1 }, (_, i) => a + i);
  }).filter(Number.isFinite);
  return out.length ? out : [0];
};
export const FLOOR = 9; // metres between floors in the 3D view

export function buildGraph(elements, project) {
  const nodes = new Map(), byOsm = new Map();
  const get = (osm, level, p) => {
    const key = osm + '@' + level;
    if (!nodes.has(key)) {
      nodes.set(key, { key, level, x: p.x, z: p.z, edges: [] });
      if (!byOsm.has(osm)) byOsm.set(osm, new Set());
      byOsm.get(osm).add(key);
    }
    return nodes.get(key);
  };
  const link = (a, b, via, cost = 1) => {
    const d = (Math.hypot(a.x - b.x, a.z - b.z) + Math.abs(a.level - b.level) * 15) * cost;
    a.edges.push({ to: b.key, d, via }); b.edges.push({ to: a.key, d, via });
  };
  const elevators = new Set(elements.filter(e => e.type === 'node' && e.tags?.highway === 'elevator').map(e => e.id));
  for (const w of elements) {
    const t = w.tags || {};
    if (w.type !== 'way' || !w.geometry || !w.nodes) continue;
    const walk = ['footway', 'corridor', 'steps', 'pedestrian', 'path'].includes(t.highway) || t.indoor === 'corridor' || t.indoor === 'area';
    if (!walk) continue;
    const pts = w.geometry.map(g => project(g.lon, g.lat));
    const lv = levelsOf(t);
    if (t.highway === 'steps' || (t.conveying && lv.length > 1)) {
      // Spread the floor change along the stairs; "incline=down" flips the direction
      let lo = Math.min(...lv), hi = Math.max(...lv);
      if (t.incline === 'down') [lo, hi] = [hi, lo];
      const via = t.conveying ? 'escalator' : 'stairs';
      const seq = w.nodes.map((id, i) => get(id, i === 0 ? lo : i === w.nodes.length - 1 ? hi : (lo + hi) / 2, pts[i]));
      for (let i = 1; i < seq.length; i++) link(seq[i - 1], seq[i], via);
    } else {
      for (const level of lv) {
        const seq = w.nodes.map((id, i) => get(id, level, pts[i]));
        for (let i = 1; i < seq.length; i++) link(seq[i - 1], seq[i], 'walk');
      }
    }
  }
  // Lifts join every floor that shares their node
  for (const id of elevators) {
    const keys = [...(byOsm.get(id) || [])].map(k => nodes.get(k)).sort((a, b) => a.level - b.level);
    for (let i = 1; i < keys.length; i++) link(keys[i - 1], keys[i], 'lift');
  }
  stitch(nodes, link, 4, 1);
  // Real airport maps have bigger holes too: bridge them, but at a high cost so mapped paths win
  stitch(nodes, link, 25, 4);
  return nodes;
}

// Mappers often leave gaps between paths: join separate pieces on one floor that are within `max` metres
function stitch(nodes, link, max, cost) {
  const up = new Map();
  const root = k => { while (up.has(k)) k = up.get(k); return k; };
  const join = (a, b) => { const x = root(a), y = root(b); if (x !== y) up.set(x, y); };
  for (const n of nodes.values()) for (const e of n.edges) join(n.key, e.to);
  const grid = new Map();
  for (const n of nodes.values()) {
    const cx = Math.floor(n.x / max), cz = Math.floor(n.z / max);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const m of grid.get(`${n.level}:${cx + i}:${cz + j}`) || [])
      if (root(n.key) !== root(m.key) && Math.hypot(n.x - m.x, n.z - m.z) <= max) { link(n, m, 'walk', cost); join(n.key, m.key); }
    const key = `${n.level}:${cx}:${cz}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(n);
  }
}

export function nearest(nodes, p, level) {
  let best = null, bd = Infinity;
  for (const n of nodes.values()) {
    if (!Number.isInteger(n.level)) continue;
    const d = Math.hypot(n.x - p.x, n.z - p.z) + (level == null ? 0 : Math.abs(n.level - level) * 500);
    if (d < bd) { bd = d; best = n; }
  }
  return best && { node: best, dist: Math.hypot(best.x - p.x, best.z - p.z) };
}

export function astar(nodes, from, to) {
  const goal = nodes.get(to), h = n => Math.hypot(n.x - goal.x, n.z - goal.z);
  const open = [[0, from]], g = new Map([[from, 0]]), prev = new Map(), done = new Set();
  const push = item => { open.push(item); let i = open.length - 1; while (i) { const p = (i - 1) >> 1; if (open[p][0] <= open[i][0]) break; [open[p], open[i]] = [open[i], open[p]]; i = p; } };
  const pop = () => { const top = open[0], last = open.pop(); if (open.length) { open[0] = last; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= open.length) break; if (c + 1 < open.length && open[c + 1][0] < open[c][0]) c++; if (open[i][0] <= open[c][0]) break; [open[i], open[c]] = [open[c], open[i]]; i = c; } } return top; };
  while (open.length) {
    const key = pop()[1];
    if (key === to) {
      const path = [goal]; let via = [];
      for (let k = key; prev.has(k); k = prev.get(k)[0]) { path.unshift(nodes.get(prev.get(k)[0])); via.unshift(prev.get(k)[1]); }
      return { path, via };
    }
    if (done.has(key)) continue;
    done.add(key);
    for (const e of nodes.get(key).edges) {
      const cost = g.get(key) + e.d;
      if (cost < (g.get(e.to) ?? Infinity)) { g.set(e.to, cost); prev.set(e.to, [key, e.via]); push([cost + h(nodes.get(e.to)), e.to]); }
    }
  }
  return null;
}

// Turn a path into short instructions, each tagged with the distance at which it starts
export function steps({ path, via }, name) {
  const out = [{ at: 0, text: 'Start walking along the lit path' }];
  let dist = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], c = path[i + 1];
    const before = dist;
    dist += Math.hypot(b.x - a.x, b.z - a.z) + Math.abs(b.level - a.level) * 15;
    const v = via[i - 1];
    if (v !== 'walk' && (i === 1 || via[i - 2] !== v)) {
      let j = i; while (j < via.length && via[j] === v) j++;
      const end = path[j].level;
      out.push({ at: before, text: `Take the ${v} ${end > a.level ? 'up' : 'down'} to level ${end}` });
    } else if (c && v === 'walk' && via[i] === 'walk') {
      const turn = Math.atan2((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x), (b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z)) * 180 / Math.PI;
      if (Math.abs(turn) > 45) out.push({ at: dist, text: turn > 0 ? 'Turn right' : 'Turn left' });
    }
  }
  out.push({ at: Math.max(0, dist - 8), text: `You have arrived: ${name}` });
  return { list: out, total: dist };
}
