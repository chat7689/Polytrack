// Eye of the Storm: what the Node tools share (eye_places.js, eye_check.js).
// Builds the open-world city from private/maps (not in the repo) without
// visuals, picks where each public place's eye stands (a point on the street
// nearest to it, so a car can always reach it and stop there, clear of walls
// and trees), finds the way between two of them by street, and drives it
// with a simple driver that follows the streets.
const path = require('path');
const h = require('./harness.js');
const THREE = h.THREE;
const m = h.load();
const root = path.join(__dirname, '..', '..');
// (CITY_MAPS=<folder> checks another copy of the map, e.g. private/maps_next2)
const MAPS = process.env.CITY_MAPS || path.join(root, 'private', 'maps');
require(path.join(MAPS, 'eugene.js'));
require(path.join(MAPS, 'city.js'));

/* The places an eye can be: PUBLIC places only, by the name the map's data
   gives them (n) and the name shown in the game (as). Houses and flats have
   no name in the data and are never a target. The three with on: false are
   places of worship: in the table, not used unless the owner switches them on. */
const PLACES = [
  { id: 1, n: 'South Eugene High School', as: 'South Eugene High School', start: true },
  { id: 2, n: 'Amazon Pool', as: 'Amazon Pool' },
  { id: 3, n: 'Amazon City Park', as: 'Amazon Park' },
  { id: 4, n: 'Hilyard Community Center', as: 'Hilyard Community Center' },
  { id: 5, n: 'Roosevelt Middle School', as: 'Roosevelt Middle School' },
  { id: 6, n: 'Amazon North/Jack Moore Field', as: 'Jack Moore Field' },
  { id: 7, n: 'New Civic Park', as: 'Civic Park' },
  { id: 8, n: 'Very Little Theater', as: 'Very Little Theatre' },
  { id: 9, n: 'Sundance Natural Foods', as: 'Sundance Natural Foods' },
  { id: 10, n: 'Capella Market', as: 'Capella Market' },
  { id: 11, n: 'Great Harvest Bread Co.', as: 'Great Harvest Bread Co.' },
  { id: 12, n: 'Network Charter School', as: 'Network Charter School' },
  { id: 13, n: 'Safeway', as: 'Safeway' },
  { id: 14, n: 'Café Yumm!', as: 'Café Yumm!' },
  { id: 15, n: 'Emerald Baptist Church', as: 'Emerald Baptist Church', on: false },
  { id: 16, n: 'Peace Lutheran', as: 'Peace Lutheran Church', on: false },
  { id: 17, n: 'New Hope Christian Fellowship', as: 'New Hope Christian Fellowship', on: false }
];

function make() {
  const kit = globalThis.CityKit({ THREE, GROUND_Y: m.GROUND_Y });
  const city = kit.build(globalThis.CityData.eugene, { visual: false });
  const world = new m.PhysicsWorld();
  city.intoWorld(world);
  const B = city.box;

  // how far along its street a point is
  const along = (E, x, z) => {
    let bd = Infinity, at = 0;
    for (let k = 0; k < E.pts.length - 1; k++) {
      const a = E.pts[k], b = E.pts[k + 1], dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2)), d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
      if (d < bd) { bd = d; at = E.cum[k] + Math.sqrt(L2) * t; }
    }
    return at;
  };
  const pointAt = (E, s) => {
    let k = 0;
    while (k < E.pts.length - 2 && E.cum[k + 1] < s) k++;
    const a = E.pts[k], b = E.pts[k + 1], u = Math.max(0, Math.min(1, (s - E.cum[k]) / Math.max(1e-6, E.cum[k + 1] - E.cum[k])));
    return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u };
  };

  /* Where each place's eye stands: the middle of the street at the spot
     nearest the place (spots are 8 m or more from a junction), at least 50 m
     inside the map's edge. It is tarmac: no wall, and no trunk stands on it. */
  const places = [];
  const nearest = (p, taken) => {
    let best = null, bd = Infinity;
    for (const s of city.spots) {
      if (!s.name || Math.min(s.x - B.x0, B.x1 - s.x, s.z - B.z0, B.z1 - s.z) < 50) continue;      // (a named street, well inside the map)
      if (taken.some((q) => Math.hypot(q.x - s.x, q.z - s.z) < 150)) continue;      // (two places never share an eye: 150 m apart or more)
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d < bd) { bd = d; best = s; }
    }
    return { s: best, d: bd };
  };
  // (the places nearest a street choose first, so a big park's eye goes to another side of it than the pool's)
  const order = PLACES.map((P) => {
    const p = city.places.find((q) => q.name === P.n);
    if (!p) throw new Error('the map has no place named ' + P.n);
    return { P, p, d: nearest(p, []).d };
  }).sort((a, b) => a.d - b.d);
  for (const o of order) {
    const P = o.P, f = nearest(o.p, places), best = f.s;
    const E = best.E, at = along(E, best.x, best.z), c = pointAt(E, at);
    places.push({ id: P.id, name: P.as, on: P.on !== false, start: !!P.start, x: Math.round(c.x), z: Math.round(c.z), E, at, off: Math.round(f.d), street: E.name });
  }
  places.sort((a, b) => a.id - b.id);

  /* by street from one eye to another (one-way streets count both ways: there is no traffic) */
  function route(a, b) {
    const N = city.nodes.length, dist = new Float64Array(N).fill(Infinity), prev = new Array(N).fill(null), seen = new Uint8Array(N);
    dist[a.E.a] = a.at; dist[a.E.b] = a.E.len - a.at;
    for (;;) {
      let u = -1, bd = Infinity;
      for (let i = 0; i < N; i++) if (!seen[i] && dist[i] < bd) { bd = dist[i]; u = i; }
      if (u < 0) break;
      seen[u] = 1;
      for (const E of city.nodes[u].edges) { const v = E.a === u ? E.b : E.a; if (dist[u] + E.len < dist[v]) { dist[v] = dist[u] + E.len; prev[v] = { u, E }; } }
    }
    let best = Math.min(dist[b.E.a] + b.at, dist[b.E.b] + b.E.len - b.at), endNode = dist[b.E.a] + b.at <= dist[b.E.b] + b.E.len - b.at ? b.E.a : b.E.b;
    const part = (E, s0, s1) => { const o = []; const n = Math.max(1, Math.ceil(Math.abs(s1 - s0) / 3)); for (let k = 0; k <= n; k++) o.push(pointAt(E, s0 + (s1 - s0) * k / n)); return o; };
    if (a.E === b.E && Math.abs(a.at - b.at) <= best) return { len: Math.abs(a.at - b.at), pts: part(a.E, a.at, b.at) };
    const chain = [];
    for (let n = endNode; prev[n]; n = prev[n].u) chain.unshift(prev[n]);
    const first = chain.length ? chain[0].u : endNode;
    let pts = part(a.E, a.at, first === a.E.a ? 0 : a.E.len);
    for (const c of chain) pts = pts.concat(part(c.E, c.E.a === c.u ? 0 : c.E.len, c.E.a === c.u ? c.E.len : 0).slice(1));
    pts = pts.concat(part(b.E, endNode === b.E.a ? 0 : b.E.len, b.at).slice(1));
    return { len: best, pts };
  }

  const insideBuilding = (x, z) => city.inBuilding(x, z);
  const H = 1 / 360;
  /**
   * Drives a route from rest (or with the car as it is: o.car). The driver
   * steers at a point ahead on the line and slows for the bends it can see
   * coming; o.pace scales how hard it corners and brakes (1: brisk, 0.8:
   * careful), o.boost: it uses the boost on straights. It follows the game's
   * put-back rule: pedals held two seconds without moving, and the car goes
   * back on the nearest street. Stops as soon as it is within o.r of the end.
   * -> { t, ok, top, putBacks, bad }
   */
  function drive(rt, o) {
    o = o || {};
    const pace = o.pace || 1, end = rt.pts[rt.pts.length - 1], R = o.r || 15, limit = o.limit || 240;
    let P = rt.pts;
    let car = o.car;
    if (!car) {
      car = new m.Vehicle(null);
      const a = P[0], b = P[Math.min(2, P.length - 1)];
      car.place(new THREE.Vector3(a.x, city.Hs(a.x, a.z) + 0.14 + m.CAR.comHeight + 0.05, a.z), Math.atan2(b.x - a.x, b.z - a.z));
    }
    // the bend at each point: the turn over the next 12 m, as a radius
    const bends = () => P.map((p, i) => {
      const a = P[Math.max(0, i - 2)], b = P[Math.min(P.length - 1, i + 2)], c = P[i];
      let t = Math.atan2(b.x - c.x, b.z - c.z) - Math.atan2(c.x - a.x, c.z - a.z);
      while (t > Math.PI) t -= 2 * Math.PI; while (t < -Math.PI) t += 2 * Math.PI;
      const L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return Math.abs(t) < 0.02 ? 1e4 : L / (2 * Math.sin(Math.min(Math.abs(t), 3) / 2));
    });
    let rad = bends();
    let idx = 0, t = 0, top = 0, held = 0, putBacks = 0, bad = '', slow = 0, rev = 0, revSteer = 0, lastBack = -99, lastRev = -99;
    const input = { throttle: 0, brake: 0, steer: 0, handbrake: 0, boost: 0 };
    let markT = 0, markX = car.pos.x, markZ = car.pos.z;
    while (t < limit) {
      const dEnd = Math.hypot(car.pos.x - end.x, car.pos.z - end.z);
      if (dEnd <= R) return { t, ok: true, top, putBacks, bad, car };
      let bd = Infinity;
      for (let k = idx; k < Math.min(P.length, idx + 40); k++) { const d = (P[k].x - car.pos.x) ** 2 + (P[k].z - car.pos.z) ** 2; if (d < bd) { bd = d; idx = k; } }
      const v = car.speed, tgt = P[Math.min(P.length - 1, idx + Math.max(3, Math.round(v * 0.22)))];
      let err = Math.atan2(tgt.x - car.pos.x, tgt.z - car.pos.z) - car.heading;
      while (err > Math.PI) err -= 2 * Math.PI; while (err < -Math.PI) err += 2 * Math.PI;
      // the speed the bends ahead allow, at the braking the pace gives
      let want = 60;
      const aLat = 11 * pace * pace, aBrk = 9 * pace;
      for (let k = idx; k < Math.min(P.length, idx + 70); k++) {
        const vc = Math.sqrt(aLat * Math.max(rad[k], 6)), d = Math.max(0, (k - idx) * 3 - 4);
        want = Math.min(want, Math.sqrt(vc * vc + 2 * aBrk * d));
      }
      if (Math.abs(err) > 1.2) want = Math.min(want, 9);
      input.throttle = v < want ? 1 : 0; input.brake = v > want + 2 ? 1 : 0;
      input.steer = Math.max(-1, Math.min(1, -err * 2.4));
      input.boost = o.boost && want > v + 8 && Math.abs(err) < 0.12 ? 1 : 0;
      // nose against something (a turn too tight for the street): back away with the wheel the other way, as anyone would
      // (once: if that does not free it, it sits there like a player who has given up, and the game puts it back)
      slow = input.throttle && v < 0.6 && t > 0.5 ? slow + H : 0;
      if (rev <= 0 && slow > 0.5 && t - lastRev > 8) { rev = 1.3; revSteer = -Math.sign(input.steer || 1); slow = 0; lastRev = t; }
      if (rev > 0) { rev -= H; input.throttle = 0; input.brake = 1; input.steer = revSteer; input.boost = 0; }
      if (o.trace && Math.floor(t) !== Math.floor(t + H)) console.log('   ', t.toFixed(0), 's at', car.pos.x.toFixed(0), car.pos.z.toFixed(0), 'v', v.toFixed(1), 'want', want.toFixed(0), 'err', err.toFixed(2), 'idx', idx, rev > 0 ? 'REV' : '');
      if (!car.step(H, world, input)) { bad = 'not finite'; break; }
      t += H;
      top = Math.max(top, car.speed);
      if (insideBuilding(car.pos.x, car.pos.z)) { bad = 'inside a building'; break; }
      if (city.Hs(car.pos.x, car.pos.z) - car.pos.y > 0.8) { bad = 'under the ground'; break; }
      held = (input.throttle || input.brake) && car.speed < 0.35 && rev <= 0 ? held + H : 0;
      // (going nowhere for three seconds, bumping at something: the same as sitting against it)
      if (t - markT >= 3) { if (Math.hypot(car.pos.x - markX, car.pos.z - markZ) < 6) held = 9; markT = t; markX = car.pos.x; markZ = car.pos.z; }
      if (held > 2 || car.stuckTime > 0.9) {
        held = 0; putBacks++; markT = t;
        if (process.env.EYE_DEBUG) console.log('    put back at', car.pos.x.toFixed(0), car.pos.z.toFixed(0), 'after', t.toFixed(1), 's, speed', car.speed.toFixed(1), 'stuckTime', car.stuckTime.toFixed(1));
        const s = backSpot(city, car.pos.x, car.pos.z, end.x, end.z, t - lastBack < 8);
        lastBack = t;
        if (s.inPlace) { car.place(new THREE.Vector3(s.x, city.groundY(s.x, s.z) + 0.3 + m.CAR.comHeight, s.z), car.heading); continue; }
        car.place(new THREE.Vector3(s.x, city.Hs(s.x, s.z) + 0.14 + m.CAR.comHeight + 0.05, s.z), s.heading);
        if (putBacks > 6) { bad = 'put back seven times'; break; }
        // (and, as a player would, it works out the way from where it now is)
        if (o.to) { P = route({ E: s.E, at: along(s.E, s.x, s.z) }, o.to).pts; rad = bends(); idx = 0; }
      }
    }
    return { t, ok: false, top, putBacks, bad: bad || 'out of time', car };
  }
  /** a point on the street network nearest (x, z), as a place to find the way from */
  const near = (x, z) => { const s = city.nearestStreet(x, z); return { E: s.E, at: along(s.E, s.x, s.z) }; };
  return { city, world, places, route, drive, near, m, THREE, H };
}

/**
 * The game's put-back in the mode (Eye.backSpot in index.html, the same sums).
 * A put-back must never carry the car nearer the eye than it was:
 *   1. the nearest street spot that is no nearer the eye than the car, when
 *      there is one within 150 m. A car that has left the map counts from
 *      where it crossed the edge (less 12 m, so the street it left by will
 *      do): it goes back to the edge, never nearer than where it left;
 *   2. with no such spot that near (the car is out at the map's fringe, every
 *      street between it and the eye), it is stood back on its wheels where
 *      it is: { inPlace: true };
 *   3. and if that was tried in the last few seconds and it is stuck again
 *      (again: true), the nearest spot that is no nearer the eye, however far.
 *   Off the map's edge with no such street within 400 m to go back to, or beyond
 *   the last street from the eye, it is the nearest street, as in free driving.
 */
function backSpot(city, x, z, ex, ez, again) {
  const B = city.box, cx = Math.max(B.x0, Math.min(B.x1, x)), cz = Math.max(B.z0, Math.min(B.z1, z));
  const off = cx !== x || cz !== z, dCar = Math.hypot(cx - ex, cz - ez) - (off ? 12 : 0);
  let best = null, bd = Infinity;
  for (const s of city.spots) {
    if (Math.hypot(s.x - ex, s.z - ez) < dCar) continue;
    const d = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
    if (d < bd) { bd = d; best = s; }
  }
  if (best && bd <= 150 * 150) return best;
  if (!off && !again && !city.inBuilding(x, z)) return { inPlace: true, x, z };
  return ((!off || bd <= 400 * 400) && best) || city.nearestStreet(x, z);
}

module.exports = { make, PLACES, backSpot };
