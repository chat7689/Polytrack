// Adds what the open data knows to the city file, WITHOUT touching what the
// game's modes stand on: the streets, junctions, lanes, areas, ground heights
// and the trees already there stay exactly as they are (Eye of the Storm's
// places and leg times are measured on them).
//
//   node tools/city/enrich.js <eugene.js as it is> <private/eugene_src> <eugene.js to write>
//
// Reads <private/eugene_src>/work (tools/city/rasters.py), /eugene_gis, /osm,
// /usgs_3dep (tools/city/fetch_src.py). Adds:
//   buildings   those mapped since (OpenStreetMap again, then the city's own
//               outlines) that the lidar confirms; for every building the
//               shape of its roof read from the lidar, part by part (`rf`)
//   trees       each crown's real width, conifer or broadleaf (the city's
//               species list where it knows the tree, else the infrared),
//               its colour in the 2024 photo; the city's small street trees
//               the lidar was too coarse for
//   furn        street lights, traffic signals, signs on their real posts
//               (STOP, street names, speed, school...), bus stops, power
//               poles and their wires, the real sidewalks, speed bumps
//   horizon     the real skyline round the map, from the wider terrain
//   photo.sharp the nine sharp ground tiles; credits: every source
// Houses and flats get nothing that identifies them: a roof's shape and a
// height, as before.
const fs = require('fs'), path = require('path');
const { readTiff } = require('./tiff.js');
const [, , inFile, srcDir, outFile] = process.argv;
if (!inFile || !srcDir || !outFile) { console.error('usage: node enrich.js <eugene.js> <eugene_src> <out eugene.js>'); process.exit(1); }

const ORIGIN = { lat: 44.0347, lon: -123.0890 };
const M_LAT = 111132, M_LON = 111320 * Math.cos(ORIGIN.lat * Math.PI / 180);
const X = (lon) => (ORIGIN.lon - lon) * M_LON, Z = (lat) => (lat - ORIGIN.lat) * M_LAT;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r1 = (v) => Math.round(v * 10);

globalThis.CityData = {};
require(path.resolve(inFile));
const data = globalThis.CityData.eugene;
const BOX = data.box;
const inBox = (x, z, m) => x >= BOX.x0 + (m || 0) && x <= BOX.x1 - (m || 0) && z >= BOX.z0 + (m || 0) && z <= BOX.z1 - (m || 0);
const pairs = (a) => { const o = []; for (let i = 0; i < a.length; i += 2) o.push({ x: a[i] / 10, z: a[i + 1] / 10 }); return o; };
const flat = (pts) => { const o = []; for (const p of pts) o.push(r1(p.x), r1(p.z)); return o; };
const inPoly = (x, z, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; };
const polyArea = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const q = P[(i + 1) % P.length]; a += P[i].x * q.z - q.x * P[i].z; } return a / 2; };
const distSeg = (x, z, a, b) => { const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1e-9; const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / L2, 0, 1); return Math.hypot(x - a.x - dx * t, z - a.z - dz * t); };
const centroid = (p) => { let x = 0, z = 0; for (const q of p) { x += q.x; z += q.z; } return { x: x / p.length, z: z / p.length }; };
function simplify(pts, d, tol, closed) {
  let out = [];
  for (const p of pts) { const q = out[out.length - 1]; if (!q || Math.hypot(p.x - q.x, p.z - q.z) >= d) out.push(p); }
  if (closed && out.length > 1) { const a = out[0], b = out[out.length - 1]; if (Math.hypot(a.x - b.x, a.z - b.z) < d) out.pop(); }
  for (let pass = 0; pass < 3; pass++) {
    const keep = [], n = out.length;
    for (let i = 0; i < n; i++) {
      if (!closed && (i === 0 || i === n - 1)) { keep.push(out[i]); continue; }
      const a = keep.length ? keep[keep.length - 1] : out[(i - 1 + n) % n], b = out[(i + 1) % n], p = out[i];
      const L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      if (Math.abs((p.x - a.x) * (b.z - a.z) - (p.z - a.z) * (b.x - a.x)) / L >= tol) keep.push(p);
    }
    if (keep.length === out.length || keep.length < 3) break;
    out = keep;
  }
  return out;
}

/* ------------------------------------------------------------ the pictures */
const work = path.join(srcDir, 'work');
const grid = JSON.parse(fs.readFileSync(path.join(work, 'grid.json'), 'utf8'));
const raster = (name, Type) => { const g = grid[name], b = fs.readFileSync(path.join(work, name + (Type === Float32Array ? '.f32' : name === 'photo_1m' ? '.rgb' : '.u8'))); return Object.assign({ d: new Type(b.buffer, b.byteOffset, b.length / Type.BYTES_PER_ELEMENT) }, g); };
const NDSM = raster('ndsm_50', Float32Array), NDVI = raster('ndvi_1m', Uint8Array), NIR = raster('nir_1m', Uint8Array), RGB = raster('photo_1m', Uint8Array);
const at = (R, x, z) => { const i = Math.floor((R.xw - x) / R.px), j = Math.floor((R.zn - z) / R.px); return i < 0 || j < 0 || i >= R.w || j >= R.h ? -1 : j * R.w + i; };
/** height above the ground (lidar), metres */
const hAt = (x, z) => { const k = at(NDSM, x, z); return k < 0 ? 0 : NDSM.d[k]; };
/** growing green there? (near infrared against red: -1..1) */
const ndviAt = (x, z) => { const k = at(NDVI, x, z); return k < 0 ? 0 : NDVI.d[k] / 127.5 - 1; };
const nirAt = (x, z) => { const k = at(NIR, x, z); return k < 0 ? 0 : NIR.d[k]; };
const rgbAt = (x, z) => { const k = at(RGB, x, z); return k < 0 ? null : [RGB.d[k * 3], RGB.d[k * 3 + 1], RGB.d[k * 3 + 2]]; };
const VEG = 0.13;                       // (the photo's infrared is stretched for looking at: crowns read about 0.3, roofs and tarmac about -0.1)

/* --------------------------------------------------- what is there already */
const names = data.names;
const nodes = data.nodes.map((n) => ({ x: n[0] / 10, z: n[1] / 10 }));
const edges = data.edges.map((e) => ({ pts: pairs(e.p), hw: e.w / 2, k: e.k, name: names[e.n] || '', a: e.a, b: e.b, one: !!e.o }));
const lanes = data.lanes.map((l) => ({ pts: pairs(l.p), hw: l.w / 2, k: l.k }));
const segGrid = new Map();              // street and lane stretches by 64 m cell
const putSeg = (a, b, hw, kind, E) => { const s = { a, b, hw, kind, E }; for (let i = Math.floor((Math.min(a.x, b.x) - 30) / 64); i <= Math.floor((Math.max(a.x, b.x) + 30) / 64); i++) for (let j = Math.floor((Math.min(a.z, b.z) - 30) / 64); j <= Math.floor((Math.max(a.z, b.z) + 30) / 64); j++) { const k = i + ':' + j; if (!segGrid.has(k)) segGrid.set(k, []); segGrid.get(k).push(s); } };
for (const E of edges) for (let k = 0; k < E.pts.length - 1; k++) putSeg(E.pts[k], E.pts[k + 1], E.hw, 'street', E);
for (const l of lanes) for (let k = 0; k < l.pts.length - 1; k++) putSeg(l.pts[k], l.pts[k + 1], l.hw, l.k === 'f' ? 'path' : 'lane', null);
/** how far (x, z) is from the edge of the nearest street's tarmac (negative: on it), and that street */
const street = (x, z, kinds) => { let bd = Infinity, be = null, bs = null; for (const s of segGrid.get(Math.floor(x / 64) + ':' + Math.floor(z / 64)) || []) { if (kinds && kinds.indexOf(s.kind) < 0) continue; if (!kinds && s.kind !== 'street') continue; const d = distSeg(x, z, s.a, s.b) - s.hw; if (d < bd) { bd = d; be = s.E; bs = s; } } return { d: bd, E: be, s: bs }; };

/* ---------------------------------------------------------------- buildings */
const obb = (P) => {
  let best = null;
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], L = Math.hypot(b.x - a.x, b.z - a.z);
    if (L < 0.5) continue;
    const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const p of P) { const s = p.x * ux + p.z * uz, t = -p.x * uz + p.z * ux; a0 = Math.min(a0, s); a1 = Math.max(a1, s); b0 = Math.min(b0, t); b1 = Math.max(b1, t); }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area - 1e-6) best = { area, ux, uz, a0, a1, b0, b1 };
  }
  if (!best) return null;
  let { ux, uz, a0, a1, b0, b1 } = best;
  if (b1 - b0 > a1 - a0) { const t0 = a0, t1 = a1; a0 = b0; a1 = b1; b0 = -t1; b1 = -t0; const tx = ux; ux = -uz; uz = tx; }
  return { ux, uz, vx: -uz, vz: ux, a0, a1, b0, b1, area: best.area };
};
const rectsOf = (P, O) => {
  const Q = P.map((p) => ({ a: p.x * O.ux + p.z * O.uz, b: p.x * O.vx + p.z * O.vz }));
  for (let i = 0; i < Q.length; i++) {
    const p = Q[i], q = Q[(i + 1) % Q.length], L = Math.hypot(q.a - p.a, q.b - p.b);
    if (L < 0.7) continue;
    if (Math.min(Math.abs(q.a - p.a), Math.abs(q.b - p.b)) / L > 0.2) return null;
  }
  const bs = [];
  for (const q of Q.map((q) => q.b).sort((x, y) => x - y)) if (!bs.length || q - bs[bs.length - 1] > 0.45) bs.push(q);
  let out = [];
  for (let i = 0; i < bs.length - 1; i++) {
    const mid = (bs[i] + bs[i + 1]) / 2, xs = [];
    for (let k = 0; k < Q.length; k++) { const p = Q[k], q = Q[(k + 1) % Q.length]; if ((p.b > mid) !== (q.b > mid)) xs.push(p.a + (mid - p.b) / (q.b - p.b) * (q.a - p.a)); }
    xs.sort((x, y) => x - y);
    for (let k = 0; k + 1 < xs.length; k += 2) if (xs[k + 1] - xs[k] > 0.6) out.push({ a0: xs[k], a1: xs[k + 1], b0: bs[i], b1: bs[i + 1] });
  }
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < out.length && !merged; i++) for (let j = 0; j < out.length; j++) {
      if (i === j) continue;
      const r = out[i], s = out[j];
      if (Math.abs(r.a0 - s.a0) < 0.5 && Math.abs(r.a1 - s.a1) < 0.5 && Math.abs(r.b1 - s.b0) < 0.05) { r.b1 = s.b1; out.splice(j, 1); merged = true; break; }
    }
  }
  return out.length && out.length <= 7 ? out : null;
};

const B0 = data.buildings.length;
const built = data.buildings.map((b) => { const P = pairs(b.p); let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const p of P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); } return { b, P, c: centroid(P), x0, x1, z0, z1 }; });
const bGrid = new Map();
const bPut = (e) => { for (let i = Math.floor(e.x0 / 48); i <= Math.floor(e.x1 / 48); i++) for (let j = Math.floor(e.z0 / 48); j <= Math.floor(e.z1 / 48); j++) { const k = i + ':' + j; if (!bGrid.has(k)) bGrid.set(k, []); bGrid.get(k).push(e); } };
built.forEach(bPut);
const overlaps = (P, c, x0, x1, z0, z1) => {
  for (let i = Math.floor(x0 / 48); i <= Math.floor(x1 / 48); i++) for (let j = Math.floor(z0 / 48); j <= Math.floor(z1 / 48); j++) for (const e of bGrid.get(i + ':' + j) || []) {
    if (e.x1 < x0 - 0.5 || e.x0 > x1 + 0.5 || e.z1 < z0 - 0.5 || e.z0 > z1 + 0.5) continue;
    if (inPoly(c.x, c.z, e.P) || inPoly(e.c.x, e.c.z, P)) return true;
    for (const p of P) if (inPoly(p.x, p.z, e.P)) return true;
    for (const p of e.P) if (inPoly(p.x, p.z, P)) return true;
    // (walls closer than 30 cm would be two faces in one place)
    for (const p of P) for (let k = 0; k < e.P.length; k++) if (distSeg(p.x, p.z, e.P[k], e.P[(k + 1) % e.P.length]) < 0.3) return true;
  }
  return false;
};
/** the lidar's heights over an outline, where nothing green hangs over it */
const roofSamples = (P, x0, x1, z0, z1, step, inset) => {
  const hs = [];
  let all = 0;
  for (let z = z0 + step / 2; z < z1; z += step) for (let x = x0 + step / 2; x < x1; x += step) {
    if (![[0, 0], [inset, 0], [-inset, 0], [0, inset], [0, -inset]].every(([dx, dz]) => inPoly(x + dx, z + dz, P))) continue;
    all++;
    if (ndviAt(x, z) > VEG) continue;
    hs.push(hAt(x, z));
  }
  return { hs, all };
};
const pct = (a, f) => { const q = a.slice().sort((m, n) => m - n); return q[Math.min(q.length - 1, Math.floor(q.length * f))]; };

// buildings mapped since the first extract, then the city's own outlines
let added = { osm: 0, city: 0 }, refused = { overlap: 0, street: 0, nolidar: 0, small: 0 };
const kindOf = (t, area) => {
  const b = t.building;
  if (t.amenity === 'place_of_worship') return 'w';
  if (t.amenity === 'fuel' || b === 'roof' || b === 'carport') return 'r';
  if (b === 'school' || t.amenity === 'school') return 'S';
  if (b === 'university' || b === 'dormitory') return 'a';
  if (b === 'grandstand' || b === 'dugout') return 'd';
  if (b === 'house' || b === 'detached' || b === 'residential' || b === 'terrace') return area > 420 ? 'a' : 'h';
  if (b === 'apartments') return 'a';
  if (b === 'retail' || b === 'commercial' || b === 'sports_centre') return 'c';
  if (b === 'garage' || b === 'garages') return 'g';
  if (b === 'shed') return 's';
  if (t.amenity || t.shop || t.leisure || t.tourism || t.office || t.craft || t.name) return 'c';
  if (area < 22) return 's';
  if (area < 62) return 'g';
  if (area < 380) return 'h';
  return 'c';
};
const tryAdd = (pts, tags, from) => {
  let s = simplify(pts, 0.4, 0.12, true);
  if (s.length < 3) return;
  let area = polyArea(s);
  if (Math.abs(area) < 9) { refused.small++; return; }
  if (area < 0) { s = s.reverse(); area = -area; }
  const c = centroid(s);
  if (!inBox(c.x, c.z, 0)) return;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of s) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  if (overlaps(s, c, x0, x1, z0, z1)) { refused.overlap++; return; }
  // never on or at a street, a lane or a path (a wall there would be in a driver's way)
  for (let i = 0; i < s.length; i++) {
    const p = s[i], q = s[(i + 1) % s.length];
    for (const t of [0, 0.25, 0.5, 0.75]) { const x = p.x + (q.x - p.x) * t, z = p.z + (q.z - p.z) * t; if (street(x, z).d < 2.4 || street(x, z, ['lane', 'path']).d < 0.6) { refused.street++; return; } }
  }
  if (street(c.x, c.z, ['street', 'lane', 'path']).d < 0.5) { refused.street++; return; }
  // and only where the lidar shows something standing
  const S = roofSamples(s, x0, x1, z0, z1, Math.max(0.6, Math.sqrt(area) / 12), 0.5);
  if (S.hs.length < 5 || pct(S.hs, 0.5) < 1.9) { refused.nolidar++; return; }
  const k = from === 'osm' ? kindOf(tags, area) : (area < 22 ? 's' : area < 62 ? 'g' : area < 380 ? 'h' : 'c');
  if (k === 'r') return;
  const b = { k, p: flat(s), h: [Math.round(pct(S.hs, 0.25) * 10), Math.round(pct(S.hs, 0.9) * 10)] };
  const lv = parseFloat(tags['building:levels']); if (lv > 0) b.l = Math.min(8, Math.round(lv));
  const cr = [], cg = [], cb = [];
  for (let z = z0 + 0.5; z < z1; z += 1) for (let x = x0 + 0.5; x < x1; x += 1) if (inPoly(x, z, s)) { const q = rgbAt(x, z); if (q) { cr.push(q[0]); cg.push(q[1]); cb.push(q[2]); } }
  if (cr.length >= 4) b.c = (pct(cr, 0.5) << 16) | (pct(cg, 0.5) << 8) | pct(cb, 0.5);
  data.buildings.push(b);
  const e = { b, P: pairs(b.p), c, x0, x1, z0, z1 };
  built.push(e); bPut(e); added[from]++;
};
{
  const raw = JSON.parse(fs.readFileSync(path.join(srcDir, 'osm', 'eugene_raw.json'), 'utf8'));
  const nd = new Map(), ways = new Map(), rels = [];
  for (const e of raw.elements) { if (e.type === 'node') nd.set(e.id, { x: X(e.lon), z: Z(e.lat) }); else if (e.type === 'way') ways.set(e.id, e); else rels.push(e); }
  const ring = (w) => { const p = w.nodes.map((id) => nd.get(id)).filter(Boolean); if (p.length > 3 && p[0] === p[p.length - 1]) p.pop(); return p; };
  for (const w of ways.values()) { const t = w.tags || {}; if (t.building && w.nodes[0] === w.nodes[w.nodes.length - 1]) tryAdd(ring(w), t, 'osm'); }
  for (const r of rels) { const t = r.tags || {}; if (!t.building) continue; for (const m of r.members) if (m.type === 'way' && m.role !== 'inner' && ways.has(m.ref)) { const w = ways.get(m.ref); if (w.nodes[0] === w.nodes[w.nodes.length - 1] && !(w.tags || {}).building) tryAdd(ring(w), t, 'osm'); } }
  // the crossings that are painted on the street (those at signals are drawn with the signal)
  const marked = [];
  for (const e of raw.elements) {
    if (e.type !== 'node' || !e.tags || e.tags.highway !== 'crossing') continue;
    const c = e.tags.crossing || '', m = e.tags['crossing:markings'] || '';
    if (m === 'no' || c === 'unmarked' || c === 'traffic_signals' || !(c === 'marked' || c === 'zebra' || (m && m !== 'no'))) continue;
    marked.push({ x: X(e.lon), z: Z(e.lat) });
  }
  data._osm2 = { nd, ways, marked };
}
const GIS = (name) => JSON.parse(fs.readFileSync(path.join(srcDir, 'eugene_gis', name + '.json'), 'utf8')).features;
for (const f of GIS('buildings')) for (const rg of (f.geometry && f.geometry.rings) || []) {
  const p = rg.map((q) => ({ x: X(q[0]), z: Z(q[1]) })); if (p.length > 3) p.pop();
  tryAdd(p, {}, 'city');
  break;                                 // (the outer ring only)
}

/* The shape of each roof. An outline whose walls run along two axes is cut
   into rectangles (as the game's builder does); over each, the lidar's
   heights (not where a tree hangs over) are tried against a flat roof, a
   ridge along either axis, a hip and a single slope, and the best kept:
   ro = the long axis of its box (ux, uz); rf = per part:
         kind, a0, a1, b0, b1 (dm, in that frame), eave, ridge (dm above the ground)]
   kind: 0 flat, 1 ridge along a, 2 ridge along b, 3 hip, 4..7 one slope (high side at b1, b0, a1, a0). */
let roofStat = { fitted: 0, parts: 0, kinds: {}, none: 0 };
for (const e of built) {
  const b = e.b, P = e.P;
  if (b.k === 'r' || b.k === 'd') continue;
  const O = obb(P); if (!O) continue;
  const area = Math.abs(polyArea(P));
  let rects = rectsOf(P, O);
  if (!rects && area > 0.72 * O.area) rects = [{ a0: O.a0, a1: O.a1, b0: O.b0, b1: O.b1 }];
  if (!rects) { roofStat.none++; continue; }
  const parts = [];
  let ok = true;
  for (const r of rects) {
    const L = r.a1 - r.a0, W = r.b1 - r.b0, am = (r.a0 + r.a1) / 2, bm = (r.b0 + r.b1) / 2;
    if (Math.min(L, W) < 1.6) { parts.push({ r, kind: 0, eave: null }); continue; }
    const S = [], step = Math.max(0.5, Math.min(1.2, Math.sqrt(L * W) / 16)), ins = 0.45;
    let all = 0;
    for (let a = r.a0 + ins; a <= r.a1 - ins + 1e-6; a += step) for (let t = r.b0 + ins; t <= r.b1 - ins + 1e-6; t += step) {
      const x = a * O.ux + t * O.vx, z = a * O.uz + t * O.vz;
      if (!inPoly(x, z, P)) continue;
      all++;
      if (ndviAt(x, z) > VEG) continue;
      S.push([a, t, hAt(x, z)]);
    }
    // (too much of it under a tree, or nothing standing there in the lidar: it takes the main part's height)
    if (S.length < 10 || S.length < 0.3 * all || pct(S.map((s) => s[2]), 0.5) < 1.7) { parts.push({ r, kind: 0, eave: null, lost: 1 }); continue; }
    const hsS = S.map((s) => s[2]), p10 = pct(hsS, 0.1), p90 = pct(hsS, 0.9), spread = p90 - p10;
    const small = /^[hgsw]$/.test(b.k) || (b.k === 'a' && area < 420);
    // a model: h = c0 + c1 * f(a, t); fitted twice, the second time without the worst sixth
    const fit = (f) => {
      let use = S, c0 = 0, c1 = 0, rms = 0;
      for (let pass = 0; pass < 2; pass++) {
        let n = 0, sf = 0, sh = 0, sff = 0, sfh = 0;
        for (const s of use) { const v = f(s[0], s[1]); n++; sf += v; sh += s[2]; sff += v * v; sfh += v * s[2]; }
        const den = n * sff - sf * sf;
        if (Math.abs(den) < 1e-9) { c1 = 0; c0 = sh / n; } else { c1 = (n * sfh - sf * sh) / den; c0 = (sh - c1 * sf) / n; }
        const res = use.map((s) => Math.abs(s[2] - c0 - c1 * f(s[0], s[1])));
        if (pass === 0) { const cut = pct(res, 0.84); use = use.filter((s, i) => res[i] <= cut); }
        else rms = Math.sqrt(res.reduce((m, v) => m + v * v, 0) / res.length);
      }
      return { c0, c1, rms };
    };
    const hw = W / 2, hl = L / 2, mn = Math.min(hw, hl);
    const M = [
      { kind: 0, f: () => 0 },
      { kind: 1, f: (a, t) => 1 - Math.abs(t - bm) / hw, half: hw },
      { kind: 2, f: (a, t) => 1 - Math.abs(a - am) / hl, half: hl },
      { kind: 3, f: (a, t) => Math.min(hw - Math.abs(t - bm), hl - Math.abs(a - am)) / mn, half: mn },
      { kind: 4, f: (a, t) => (t - r.b0) / W, half: W, shed: 1 }, { kind: 6, f: (a, t) => (a - r.a0) / L, half: L, shed: 1 }
    ].map((m) => Object.assign(m, fit(m.f)));
    const flatM = M[0];
    // A roof whose heights spread is pitched, whatever else: the best of the pitched shapes then. (One slope
    // over a whole simple building is rare, and half a ridged roof under a tree looks like one: a ridge or a
    // hip is preferred unless the single slope fits clearly better.)
    const score = (m) => m.rms * (m.kind === 3 ? 0.92 : m.shed && rects.length === 1 ? 1.35 : 1);
    let best = null;
    for (const m of M.slice(1)) {
      if (m.shed) { if (Math.abs(m.c1) < 0.5 || Math.abs(m.c1) > 3.2 || Math.abs(m.c1) / m.half < 0.06 || Math.abs(m.c1) / m.half > 0.55) continue; }
      else if (m.c1 < 0.4 || m.c1 / m.half < 0.08 || m.c1 / m.half > 1.6) continue;
      if (!best || score(m) < score(best)) best = m;
    }
    const sure = spread > (small ? 0.6 : 1.3) && flatM.rms > 0.16;
    let kind = 0, eave = pct(hsS, 0.5), ridge = eave;
    if (sure && best && best.rms < 0.97 * flatM.rms) {
      kind = best.kind; eave = best.c0; ridge = best.c0 + best.c1;
      if (best.shed && best.c1 < 0) { kind += 1; eave = best.c0 + best.c1; ridge = best.c0; }
    } else if (sure && small) { kind = L >= W ? 1 : 2; eave = p10; ridge = p90 + 0.25 * spread; }
    // (trees still lean over some roofs: a house's figures are kept within reason)
    if (small) { eave = clamp(eave, 2.1, b.k === 'w' ? 14 : 8.5); ridge = clamp(ridge, eave, eave + (b.k === 'w' ? 10 : 6)); }
    else { eave = clamp(eave, 2.4, 45); ridge = clamp(ridge, eave, eave + 9); }
    parts.push({ r, kind, eave, ridge });
  }
  const size = (p) => (p.r.a1 - p.r.a0) * (p.r.b1 - p.r.b0);
  const main = parts.filter((p) => p.eave !== null).sort((p, q) => size(q) - size(p))[0];
  // (unreadable where most of it is: the old rule)
  if (!ok || !main || parts.filter((p) => p.lost).reduce((m, p) => m + size(p), 0) > 0.5 * parts.reduce((m, p) => m + size(p), 0)) { roofStat.none++; continue; }
  for (const p of parts) if (p.eave === null) { p.eave = p.ridge = main.eave; }
  // a big flat-roofed block stays with the builder's own way (its taller parts as boxes)
  if (parts.every((p) => p.kind === 0) && !/^[hgs]$/.test(b.k) && area > 300) { roofStat.none++; continue; }
  b.rf = [];
  for (const p of parts) { b.rf.push(p.kind, r1(p.r.a0), r1(p.r.a1), r1(p.r.b0), r1(p.r.b1), r1(p.eave), r1(p.ridge)); roofStat.kinds[p.kind] = (roofStat.kinds[p.kind] || 0) + 1; }
  // (the frame is kept exactly, so the builder need not work it out again)
  b.ro = [+O.ux.toFixed(5), +O.uz.toFixed(5)];
  roofStat.fitted++; roofStat.parts += parts.length;
}

/* -------------------------------------------------------------------- trees */
const treeStat = {};
{
  const T0 = data.trees, q = Buffer.from(T0.q, 'base64'), list = [];
  for (let n = 0; n < T0.n; n++) list.push({ x: q.readInt16LE(n * 10) / 10, z: q.readInt16LE(n * 10 + 2) / 10, h: q[n * 10 + 4] / 5, r: q[n * 10 + 5] / 10, col: [q[n * 10 + 6], q[n * 10 + 7], q[n * 10 + 8]], fir: q[n * 10 + 9] });
  const cell = new Map(), key = (x, z) => Math.floor(x / 12) + ':' + Math.floor(z / 12);
  const put = (t) => { const k = key(t.x, t.z); if (!cell.has(k)) cell.set(k, []); cell.get(k).push(t); };
  list.forEach(put);
  const near = (x, z, R, fn) => { for (let i = Math.floor((x - R) / 12); i <= Math.floor((x + R) / 12); i++) for (let j = Math.floor((z - R) / 12); j <= Math.floor((z + R) / 12); j++) for (const t of cell.get(i + ':' + j) || []) fn(t, Math.hypot(t.x - x, t.z - z)); };
  // the city's own list: species and size
  const CONIFER = /fir|cedar|pine|spruce|redwood|sequoia|hemlock|cypress|juniper|arborvit|larch|yew|cryptomeria/;
  const known = [];
  for (const f of GIS('city_trees')) {
    if (!f.geometry) continue;
    const a = f.attributes, x = X(f.geometry.x), z = Z(f.geometry.y), sp = String(a.species || '').toLowerCase().trim();
    if (!inBox(x, z, 2) || a.site_typ !== 'T' || !sp || sp === 'unknown' || /stump|vacant|planting site/.test(sp)) continue;
    known.push({ x, z, sp, conifer: CONIFER.test(sp) && !/douglas-?maple/.test(sp), h: (+a.height || 0) * 0.3048, spread: (+a.spread || 0) * 0.3048 });
  }
  // a known tree and the lidar's tree at the same spot are one tree
  let matched = 0;
  for (const kt of known) { let best = null, bd = 4.5; near(kt.x, kt.z, 5, (t, d) => { if (d < bd) { bd = d; best = t; } }); if (best) { best.known = kt; kt.t = best; matched++; } }
  // what the infrared says of the known ones teaches it the rest
  const feat = (t) => { let s = 0, n = 0; for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const v = nirAt(t.x + dx, t.z + dz); if (v > 0) { s += v; n++; } } return n ? s / n : 0; };
  const lab = list.filter((t) => t.known && t.h >= 9);
  let thr = 0, bestAcc = 0;
  for (let c = 60; c <= 200; c += 4) { let okc = 0; for (const t of lab) if ((feat(t) < c) === t.known.conifer) okc++; const acc = okc / Math.max(1, lab.length); if (acc > bestAcc) { bestAcc = acc; thr = c; } }
  const nCon = lab.filter((t) => t.known.conifer).length;
  treeStat.learned = { labelled: lab.length, conifers: nCon, nirBelow: thr, right: +bestAcc.toFixed(2) };
  // (a threshold that only says "broadleaf" every time has learned nothing: then keep the old rule)
  const useNir = nCon >= 12 && lab.filter((t) => t.known.conifer && feat(t) < thr).length >= 0.5 * nCon;
  let firs = 0;
  for (const t of list) {
    // the crown's width: outwards eight ways until the canopy has dropped to half the tree's height
    const rs = [];
    for (let a = 0; a < 8; a++) { const cx = Math.cos(a * Math.PI / 4), cz = Math.sin(a * Math.PI / 4); let d = 0.5; for (; d < 10; d += 0.5) { const h = hAt(t.x + cx * d, t.z + cz * d); if (h < 0.5 * t.h || h > t.h * 1.12 + 1) break; } rs.push(d); }
    rs.sort((m, n) => m - n);
    let dn = 30; near(t.x, t.z, 20, (o, d) => { if (o !== t && d < dn) dn = d; });
    const meas = (rs[2] + rs[3] + rs[4]) / 3;
    t.r = clamp(Math.min(meas, 0.62 * dn + 0.8), 1.4, 9.5);
    const c = [0, 0, 0]; let m = 0;
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const p = rgbAt(t.x + dx, t.z + dz); if (p) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; m++; } }
    if (m) t.col = c.map((v) => v / m);
    if (t.known) t.fir = t.known.conifer ? 1 : 0;
    else if (useNir) t.fir = (t.h >= 24 || (t.h >= 11 && feat(t) < thr && t.r < 0.3 * t.h + 1.5)) ? 1 : 0;
    if (t.fir) firs++;
  }
  // the city's small street trees the lidar was too coarse to find
  let small = 0;
  for (const kt of known) {
    if (kt.t || kt.h < 3 || kt.h > 9) continue;
    let dn = 30; near(kt.x, kt.z, 6, (o, d) => { if (d < dn) dn = d; });
    if (dn < 3.2) continue;
    if (street(kt.x, kt.z).d < 0.9 || street(kt.x, kt.z, ['lane', 'path']).d < 0.5) continue;
    const hl = hAt(kt.x, kt.z);
    const t = { x: kt.x, z: kt.z, h: Math.max(kt.h, Math.min(hl, 12)), r: clamp(kt.spread / 2 || kt.h * 0.3, 1.2, 4), col: [86, 122, 62], fir: kt.conifer ? 1 : 0, known: kt };
    const p = rgbAt(t.x, t.z); if (p && ndviAt(t.x, t.z) > VEG) t.col = p;
    list.push(t); put(t); small++;
  }
  const buf = Buffer.alloc(list.length * 10);
  list.forEach((t, n) => {
    buf.writeInt16LE(Math.round(t.x * 10), n * 10); buf.writeInt16LE(Math.round(t.z * 10), n * 10 + 2);
    buf[n * 10 + 4] = Math.min(255, Math.round(t.h * 5)); buf[n * 10 + 5] = Math.min(255, Math.round(t.r * 10));
    buf[n * 10 + 6] = Math.round(t.col[0]); buf[n * 10 + 7] = Math.round(t.col[1]); buf[n * 10 + 8] = Math.round(t.col[2]); buf[n * 10 + 9] = t.fir ? 1 : 0;
  });
  data.trees = { n: list.length, q: buf.toString('base64') };
  Object.assign(treeStat, { before: T0.n, now: list.length, cityKnown: known.length, matched, small, conifers: firs, byInfrared: useNir });
}

/* ---------------------------------------------------------- street furniture */
const furn = data.furn = {};
const offRoad = (x, z, clear) => street(x, z).d >= clear && street(x, z, ['lane']).d >= 0.3;
{
  // street lights: where, how tall, and what kind of pole (0 a wooden power pole, 1 a metal column, 2 a short lamp post in a park)
  const L = [];
  for (const f of GIS('light_poles')) {
    if (!f.geometry) continue;
    const a = f.attributes, x = X(f.geometry.x), z = Z(f.geometry.y);
    if (!inBox(x, z, 1) || !offRoad(x, z, 0.25)) continue;
    const h = clamp((+a.Pole_Height || 30) * 0.3048, 4, 13.5), wood = /^WP/.test(a.Pole_Material || '');
    L.push(r1(x), r1(z), r1(h), wood ? 0 : h < 6 ? 2 : 1);
  }
  for (const f of GIS('park_lights')) {
    if (!f.geometry) continue;
    const x = X(f.geometry.x), z = Z(f.geometry.y);
    if (!inBox(x, z, 1) || !offRoad(x, z, 0.25)) continue;
    L.push(r1(x), r1(z), r1(clamp((+f.attributes.Pole_Height || 14) * 0.3048, 3.5, 6)), 2);
  }
  furn.lights = L;
  // signals: the junction each stands at (1 = a flashing beacon)
  furn.signals = [];
  for (const f of GIS('signals')) { if (!f.geometry) continue; const x = X(f.geometry.x), z = Z(f.geometry.y); if (inBox(x, z, 0)) furn.signals.push(r1(x), r1(z), /Flasher/i.test(f.attributes.FixtureType || '') ? 1 : 0); }
  // signs, by the post they share. kinds: 1 STOP, 2 YIELD, 3 speed limit (text: the number), 4 school, 5 warning,
  // 6 street name (text), 7 one way (text L/R), 8 do not enter, 9 parking and the other small white ones, 10 bike route
  const texts = [''], tId = (s) => { let i = texts.indexOf(s); if (i < 0) { i = texts.length; texts.push(s); } return i; };
  const posts = new Map();
  const nice = (s) => s.replace(/\s+\d+$/, '').replace(/\s+/g, ' ').trim();
  const sign = (f, kind, text) => {
    if (!f.geometry) return;
    const x = X(f.geometry.x), z = Z(f.geometry.y);
    if (!inBox(x, z, 1)) return;
    const id = f.attributes.SupportID || (r1(x) + ':' + r1(z));
    if (!posts.has(id)) posts.set(id, { x, z, s: [] });
    const p = posts.get(id);
    if (p.s.length < 8 && !p.s.some((q) => q[0] === kind && q[1] === tId(text || ''))) p.s.push([kind, tId(text || '')]);
  };
  for (const f of GIS('signs_regulatory')) {
    const c = f.attributes.MUTCDCode || '', t = f.attributes.SignText || '';
    if (c === 'R1-1') sign(f, 1); else if (c === 'R1-2') sign(f, 2);
    else if (/^R2-/.test(c) && /SPEED\s*(\d+)/i.test(t)) sign(f, 3, RegExp.$1);
    else if (/^R6-1/.test(c)) sign(f, 7, /L/.test(c) ? 'L' : 'R');
    else if (c === 'R5-1') sign(f, 8);
    else if (/^R7-|^R8-/.test(c)) sign(f, 9);
  }
  for (const f of GIS('signs_other')) sign(f, 9);
  for (const f of GIS('signs_school')) { const t = f.attributes.SignText || ''; if (/SPEED\s*(\d+)/i.test(t)) sign(f, 3, RegExp.$1); else if (/^S1-1|School (Advance|Crossing)/i.test((f.attributes.MUTCDCode || '') + t)) sign(f, 4); }
  for (const f of GIS('signs_warning')) { const c = f.attributes.MUTCDCode || ''; if (/^W(1-|2-|3-|4-|5-|7-|8-|11-|14-1$|14-2|15-|6-)/.test(c)) sign(f, 5); }
  for (const f of GIS('signs_guide')) { const c = f.attributes.MUTCDCode || '', t = f.attributes.SignText || ''; if (/^D3/.test(c) && t && !/ALLEY/i.test(t)) sign(f, 6, nice(t)); else if (/^D11-/.test(c)) sign(f, 10); }
  furn.texts = texts;
  furn.signs = [];
  let nSigns = 0;
  for (const p of posts.values()) {
    if (!offRoad(p.x, p.z, 0.2)) { const s = street(p.x, p.z); if (!s.s || s.d < -1.2) continue; const g = s.s, dx = g.b.x - g.a.x, dz = g.b.z - g.a.z, L2 = dx * dx + dz * dz || 1, t = clamp(((p.x - g.a.x) * dx + (p.z - g.a.z) * dz) / L2, 0, 1), fx = g.a.x + dx * t, fz = g.a.z + dz * t, dd = Math.hypot(p.x - fx, p.z - fz) || 1, k = (g.hw + 0.5) / dd; p.x = fx + (p.x - fx) * k; p.z = fz + (p.z - fz) * k; if (!offRoad(p.x, p.z, 0.2)) continue; }
    // (the least telling plates last, so a light setting can leave them off)
    p.s.sort((m, n) => (m[0] === 9 ? 1 : 0) - (n[0] === 9 ? 1 : 0));
    furn.signs.push([r1(p.x), r1(p.z)].concat(...p.s));
    nSigns += p.s.length;
  }
  furn.bus = [];
  for (const f of GIS('bus_stops')) { if (!f.geometry) continue; const x = X(f.geometry.x), z = Z(f.geometry.y); if (inBox(x, z, 1)) furn.bus.push(r1(x), r1(z)); }
  // power: the poles (where a line's stretches meet) and the spans between them
  const poles = [], pcell = new Map();
  const poleAt = (x, z) => { const ci = Math.floor(x / 8), cj = Math.floor(z / 8); for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const k of pcell.get(i + ':' + j) || []) if (Math.hypot(poles[k].x - x, poles[k].z - z) < 4.5) return k; const k = poles.length; poles.push({ x, z, n: 0, hv: 0 }); const key = ci + ':' + cj; if (!pcell.has(key)) pcell.set(key, []); pcell.get(key).push(k); return k; };
  const spans = new Map();
  const line = (path, hv) => {
    const pts = path.map((q) => ({ x: X(q[0]), z: Z(q[1]) }));
    // (kinks a few metres apart are one pole's hardware, not poles)
    const keep = [pts[0]]; for (let i = 1; i < pts.length; i++) { const l = keep[keep.length - 1]; if (Math.hypot(pts[i].x - l.x, pts[i].z - l.z) >= 9 || i === pts.length - 1) keep.push(pts[i]); }
    let prev = -1;
    for (const p of keep) {
      if (!inBox(p.x, p.z, -25)) { prev = -1; continue; }
      const k = poleAt(p.x, p.z); if (hv) poles[k].hv = 1;
      if (prev >= 0 && prev !== k) { const d = Math.hypot(poles[k].x - poles[prev].x, poles[k].z - poles[prev].z); if (d >= 9 && d <= 85) { const id = Math.min(k, prev) + ':' + Math.max(k, prev); spans.set(id, Math.max(spans.get(id) || 0, hv ? 2 : 1)); poles[k].n++; poles[prev].n++; } }
      prev = k;
    }
  };
  for (const f of GIS('power_primary')) for (const p of (f.geometry && f.geometry.paths) || []) if (p.length > 1) line(p, 1);
  for (const f of GIS('power_secondary')) { if (f.attributes.SECONDARYTYPE !== 'SEC') continue; for (const p of (f.geometry && f.geometry.paths) || []) if (p.length > 1) line(p, 0); }
  // a pole must not stand in a carriageway: one that would is moved to the kerb, or dropped with its wires
  const idx = new Map(), P2 = [];
  poles.forEach((p, k) => {
    if (!p.n) return;
    if (!offRoad(p.x, p.z, 0.5)) {
      const s = street(p.x, p.z); if (!s.s) return;
      const g = s.s, dx = g.b.x - g.a.x, dz = g.b.z - g.a.z, L2 = dx * dx + dz * dz || 1, t = clamp(((p.x - g.a.x) * dx + (p.z - g.a.z) * dz) / L2, 0, 1), fx = g.a.x + dx * t, fz = g.a.z + dz * t;
      let ox = p.x - fx, oz = p.z - fz; const dd = Math.hypot(ox, oz); if (dd < 0.05) { ox = -dz; oz = dx; }
      const l = Math.hypot(ox, oz) || 1, kx = fx + ox / l * (g.hw + 0.9), kz = fz + oz / l * (g.hw + 0.9);
      if (!offRoad(kx, kz, 0.5)) return;
      p.x = kx; p.z = kz;
    }
    if (built.some((e) => p.x > e.x0 - 0.6 && p.x < e.x1 + 0.6 && p.z > e.z0 - 0.6 && p.z < e.z1 + 0.6 && (inPoly(p.x, p.z, e.P) || e.P.some((q, i) => distSeg(p.x, p.z, q, e.P[(i + 1) % e.P.length]) < 0.6)))) return;
    idx.set(k, P2.length / 3); P2.push(r1(p.x), r1(p.z), p.hv ? 1 : 0);
  });
  furn.poles = P2; furn.wires = [];
  for (const [id, hv] of spans) { const [a, b] = id.split(':').map(Number); if (idx.has(a) && idx.has(b)) furn.wires.push(idx.get(a), idx.get(b), hv); }
  // the real sidewalks: 1 set back behind a planting strip, 2 at the kerb, 3 a path of its own
  furn.walks = [];
  let walkM = 0;
  for (const f of GIS('sidewalks')) {
    const t = f.attributes.SWTYPE; if (t === 'NONE' || !t) continue;
    for (const p of (f.geometry && f.geometry.paths) || []) {
      const pts = simplify(p.map((q) => ({ x: X(q[0]), z: Z(q[1]) })), 1.2, 0.2, false).filter((q) => inBox(q.x, q.z, -5));
      if (pts.length < 2) continue;
      for (let i = 1; i < pts.length; i++) walkM += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      furn.walks.push([t === 'SB' ? 1 : t === 'CB' ? 2 : 3].concat(flat(pts)));
    }
  }
  furn.bumps = [];
  for (const f of GIS('traffic_calming')) { if (!f.geometry) continue; const t = f.attributes.TYPE, x = X(f.geometry.x), z = Z(f.geometry.y); if (inBox(x, z, 2) && /speed bump|raised crosswalk/.test(t)) furn.bumps.push(r1(x), r1(z), /raised/.test(t) ? 1 : 0); }
  // bike lanes (painted lanes only: the paths and the signed routes are something else), as the lines the city draws along the street
  furn.bike = [];
  for (const f of GIS('bikeways')) {
    if (!/^(Bike Lane|Buffered Bike Lane|Protected Bikeway)$/.test(f.attributes.ftype || '')) continue;
    for (const p of (f.geometry && f.geometry.paths) || []) {
      const pts = simplify(p.map((q) => ({ x: X(q[0]), z: Z(q[1]) })), 2, 0.2, false).filter((q) => inBox(q.x, q.z, -5));
      if (pts.length > 1) furn.bike.push(flat(pts));
    }
  }
  // fire hydrants (never in a carriageway)
  furn.hydrants = [];
  for (const f of GIS('hydrants')) { if (!f.geometry) continue; const x = X(f.geometry.x), z = Z(f.geometry.y); if (inBox(x, z, 1) && offRoad(x, z, 0.4)) furn.hydrants.push(r1(x), r1(z)); }
  furn.cross = [];
  for (const q of data._osm2.marked) if (inBox(q.x, q.z, 2)) furn.cross.push(r1(q.x), r1(q.z));
  furn.stat = { crossings: furn.cross.length / 2, bikeLines: furn.bike.length, hydrants: furn.hydrants.length / 2, lights: L.length / 4, signals: furn.signals.length / 3, posts: furn.signs.length, signs: nSigns, texts: texts.length - 1, bus: furn.bus.length / 2, poles: P2.length / 3, spans: furn.wires.length / 3, walks: furn.walks.length, walkKm: +(walkM / 1000).toFixed(1), bumps: furn.bumps.length / 3 };
}

/* ------------------------------------------------------------------ horizon
   The real skyline: from the middle of the map, for every half degree round
   the compass, how high the land stands above the level (degrees), in three
   belts of distance (the near hills, the middle ground, the far ranges). The
   Earth's curve and the bending of light are taken off. */
{
  const dem = readTiff(path.join(srcDir, 'usgs_3dep', 'wide.tif'));
  if (!dem.geo) throw new Error('the wide height picture does not say where it lies');
  const hW = (lon, lat) => {
    let u = (lon - dem.geo.w) / dem.geo.px - 0.5, v = (dem.geo.n - lat) / dem.geo.py - 0.5;
    if (u < 0 || v < 0 || u > dem.w - 1.001 || v > dem.h - 1.001) return null;
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, d = dem.data, w = dem.w;
    return (d[j * w + i] * (1 - fu) + d[j * w + i + 1] * fu) * (1 - fv) + (d[(j + 1) * w + i] * (1 - fu) + d[(j + 1) * w + i + 1] * fu) * fv;
  };
  const cx = (BOX.x0 + BOX.x1) / 2, cz = (BOX.z0 + BOX.z1) / 2;
  const lon0 = ORIGIN.lon - cx / M_LON, lat0 = ORIGIN.lat + cz / M_LAT, eye = hW(lon0, lat0) + 6;
  const N = 720, BELTS = [[900, 3500], [3500, 9000], [9000, 30000]], prof = BELTS.map(() => new Array(N).fill(0));
  let top = { ang: 0 };
  for (let k = 0; k < N; k++) {
    // (the bearing: 0 = north (+Z), turning towards +X, which is west)
    const br = k / N * Math.PI * 2, sx = Math.sin(br), sz = Math.cos(br);
    BELTS.forEach(([d0, d1], bi) => {
      let best = -1;
      for (let d = d0; d <= d1; d += Math.max(40, d * 0.012)) {
        const h = hW(ORIGIN.lon - (cx + sx * d) / M_LON, ORIGIN.lat + (cz + sz * d) / M_LAT);
        if (h === null) break;
        const ang = Math.atan2(h - eye - d * d / (2 * 6371000) * 0.87, d) * 180 / Math.PI;
        if (ang > best) best = ang;
        if (ang > top.ang) top = { ang, bearing: k / N * 360, d, h };
      }
      prof[bi][k] = Math.max(0, best);
    });
  }
  // (a far belt hidden behind a nearer one need not be drawn above it, but is kept as it is: the builder draws back to front)
  data.horizon = { n: N, eye: Math.round(eye), belts: prof.map((p) => p.map((v) => Math.round(v * 100))), dist: BELTS.map((b) => (b[0] + b[1]) / 2) };
  data.horizon.stat = { highest: +top.ang.toFixed(2), bearingFromNorthTowardsWest: Math.round(top.bearing), km: +(top.d / 1000).toFixed(1), heightM: Math.round(top.h) };
}

/* -------------------------------------------------------------------- output */
delete data._osm2;
data.photo = { dir: 'eugene/', half: 768, quarters: ['q00.jpg', 'q01.jpg', 'q10.jpg', 'q11.jpg'], all: 'all.jpg',
  sharp: { n: 3, files: ['h00.jpg', 'h01.jpg', 'h02.jpg', 'h10.jpg', 'h11.jpg', 'h12.jpg', 'h20.jpg', 'h21.jpg', 'h22.jpg'] } };
data.credit = 'Map data © OpenStreetMap contributors (ODbL) · Imagery: Oregon Statewide Imagery Program 2024 · Lidar: Oregon DOGAMI · City of Eugene GIS · USGS 3DEP';
data.credits = [
  { what: 'Streets, building outlines, parks, places', who: 'Map data © OpenStreetMap contributors', licence: 'Open Database License (ODbL) 1.0', url: 'openstreetmap.org/copyright' },
  { what: 'The aerial photo on the ground and the roofs', who: 'Oregon Statewide Imagery Program (OSIP) 2024, State of Oregon', licence: 'Public imagery of the State of Oregon', url: 'imagery.oregonexplorer.info' },
  { what: 'Heights of buildings and trees, roof shapes', who: 'Oregon Department of Geology and Mineral Industries (DOGAMI), Oregon Lidar Consortium', licence: 'Public lidar of the State of Oregon', url: 'oregon.gov/dogami/lidar' },
  { what: 'Street lights, signals, signs, bus stops, power lines, sidewalks, street trees, more building outlines', who: 'City of Eugene GIS (bus stops: Lane Transit District; power lines: Eugene Water & Electric Board)', licence: 'Public records of the City of Eugene, for information only', url: 'eugene-or.gov' },
  { what: 'The ground and the hills on the horizon', who: 'U.S. Geological Survey, 3D Elevation Program', licence: 'Public domain', url: 'usgs.gov/3dep' }
];
const js = '/* aiPolytrack city data: South Eugene. Made by tools/city/osm2city.js and tools/city/enrich.js: edit those, not this.\n' +
  '   Map data (c) OpenStreetMap contributors, Open Database License (openstreetmap.org/copyright).\n' +
  '   Imagery: Oregon Statewide Imagery Program 2024. Lidar: Oregon DOGAMI. Street furniture, sidewalks, trees: City of Eugene GIS.\n' +
  '   Heights: U.S. Geological Survey 3D Elevation Program (public domain). */\n' +
  '(function (g) { (g.CityData = g.CityData || {}).eugene = ' + JSON.stringify(data) + '; })(typeof self !== \'undefined\' ? self : globalThis);\n';
fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
fs.writeFileSync(outFile, js);
console.log('buildings', B0, '->', data.buildings.length, 'added', JSON.stringify(added), 'refused', JSON.stringify(refused));
console.log('roofs read from the lidar', roofStat.fitted, 'of', data.buildings.length, '(', roofStat.parts, 'parts; kinds', JSON.stringify(roofStat.kinds), '); left to the old rule', roofStat.none);
console.log('trees', JSON.stringify(treeStat));
console.log('street furniture', JSON.stringify(furn.stat));
console.log('horizon', JSON.stringify(data.horizon.stat));
console.log('wrote', outFile, (js.length / 1024).toFixed(0), 'KB');
