// A made-up two-floor terminal in the same shape as OpenStreetMap data, so the 3D guide can be tried anywhere.
export function demoTerminal([lon, lat]) {
  const kx = 111320 * Math.cos(lat * Math.PI / 180);
  const ll = (x, y) => ({ lon: lon + x / kx, lat: lat + y / 110540 });
  const pts = { 1: [-90, -30], 2: [-30, -30], 3: [-30, 10], 4: [-5, 10], 5: [15, 10], 6: [15, 35], 7: [80, 35] };
  const way = (id, ids, tags) => ({ type: 'way', id, nodes: ids, geometry: ids.map(i => ll(...pts[i])), tags });
  const room = (id, x, y, w, h, level, name) => ({ type: 'way', id, nodes: [], tags: { indoor: 'room', level: String(level), name },
    geometry: [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]].map(p => ll(...p)) });
  return [
    way(100, [1, 2, 3, 4], { highway: 'corridor', level: '0' }),
    way(101, [4, 5], { highway: 'steps', level: '0;1', incline: 'up', conveying: 'yes' }),
    way(102, [5, 6, 7], { highway: 'corridor', level: '1' }),
    room(200, -105, -45, 150, 72, 0, 'Check-in hall'), room(201, -75, -24, 30, 18, 0, 'Security'),
    room(202, 5, -5, 95, 58, 1, 'Departures'), room(203, 62, 38, 30, 16, 1, 'Quiet lounge'), room(204, 25, 0, 28, 24, 1, 'Food court'),
    { type: 'node', id: 300, ...ll(80, 35), tags: { aeroway: 'gate', ref: 'A1', level: '1' } }
  ];
}
