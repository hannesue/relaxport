export const km = (a, b) => {
  const r = Math.PI / 180, dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
// Local metres around an origin: x = east, z = south (matches three.js ground plane)
export const projector = ([lon0, lat0]) => {
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
  return (lon, lat) => ({ x: (lon - lon0) * kx, z: -(lat - lat0) * ky });
};
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
export async function overpass(query) {
  for (const url of SERVERS) {
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(30000) });
      if (res.ok) return (await res.json()).elements;
    } catch { /* try the next server */ }
  }
  throw new Error('Map data servers did not answer');
}
