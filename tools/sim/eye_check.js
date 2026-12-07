// Eye of the Storm, driven without a browser:
//   node tools/sim/eye_check.js [days]        (needs the map: private/maps)
// For today and the days after (Pacific; 6 unless told), whole runs on the
// day's eyes (the same sequence the server names: eye_seq.js) with the real
// car on the real streets:
//   - a careful driver who follows the streets (the yardstick the allowed
//     times are set from), and a brisk one who also uses the boost;
//   - a driver who sits still: out at the first wall, no eye;
//   - every eye stands on tarmac clear of walls and trunks;
//   - no run puts the car in a building or under the ground, and a put-back
//     never leaves the car nearer the eye than it was;
//   - every driven run fits the server's bounds (finish_eye's least and most
//     real time, mirrored in eye_seq.js) with room to spare.
// The runs' numbers go to tools/db/eye_runs.json, which eye.test.mjs sends
// to the SQL itself when one of them is for the day the test runs on.
const fs = require('fs');
const path = require('path');
const lib = require('./eye_lib.js');
const ES = require('./eye_seq.js');
const W = lib.make(), city = W.city, m = W.m, THREE = W.THREE;
const T = ES.fromSql(fs.readFileSync(path.join(__dirname, 'eye_places.sql'), 'utf8'));
let bad = 0;
const fail = (msg) => { bad++; console.log('FAIL', msg); };

/* the table is this map's */
for (const p of W.places) {
  const q = T.places.find((x) => x.id === p.id);
  if (!q || q.x !== p.x || q.z !== p.z || q.name !== p.name) fail('eye_places.sql is not this map\'s (' + p.name + '): run eye_places.js again');
}
/* every eye: on a street, clear of buildings and trees, inside the map, and reachable from the start */
{
  let worstTree = Infinity;
  for (const p of W.places) {
    const occ = city.occAt(p.x, p.z);
    if (occ !== 1) fail(p.name + ': its eye is not on street tarmac (' + occ + ')');
    if (city.inBuilding(p.x, p.z)) fail(p.name + ': its eye is inside a building');
    for (const t of city.posts) worstTree = Math.min(worstTree, Math.hypot(t.x - p.x, t.z - p.z) - t.r);
    const B = city.box;
    if (Math.min(p.x - B.x0, B.x1 - p.x, p.z - B.z0, B.z1 - p.z) < 45) fail(p.name + ': its eye reaches over the map\'s edge');
    if (!p.start && !(W.route(W.places.find((q) => q.start), p).len < 5000)) fail(p.name + ': no way to it by street from the start');
  }
  for (const a of T.places) for (const b of T.places) if (a.id < b.id && Math.hypot(a.x - b.x, a.z - b.z) < 150) fail(a.name + ' and ' + b.name + ' share an eye');
  console.log('places:', W.places.length, '(' + W.places.filter((p) => p.on).length + ' in use), every eye on a street; the nearest trunk to an eye\'s middle is', worstTree.toFixed(1), 'm away');
  const used = T.legs.filter((l) => l.bot_ms > 0);
  const sp = used.map((l) => l.street_m / (l.bot_ms / 1000)).sort((a, b) => a - b);
  console.log('legs: ' + used.length + ' pairs driven by the careful driver from rest: ' + sp[0].toFixed(1) + ' to ' + sp[sp.length - 1].toFixed(1) + ' m/s by street, middle ' + sp[sp.length >> 1].toFixed(1));
}

const pacific = (addDays) => {
  const d = new Date(Date.now() + addDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).replace(/-/g, '');
};

/** a whole run on a day's eyes. kind: 'careful', 'brisk' or 'still' */
function run(day, kind) {
  const eyes = ES.seq(day, T.places, T.legs), start = T.places.find((p) => p.start);
  const car = new m.Vehicle(null), s = city.spawn;
  car.place(new THREE.Vector3(s.x, s.y + m.CAR.comHeight + 0.05, s.z), s.heading);
  let clock = 0, ms = 0, n = 0, from = W.places.find((p) => p.start);
  const legs = [];
  for (const e of eyes) {
    // the leg's clock starts a beat after the eye before was reached (at once for the first)
    const open = n ? ES.RULES.beat : 0, limit = open + e.t + ES.RULES.grace;
    const to = W.places.find((p) => p.id === e.id);
    if (kind === 'still') { clock += limit; break; }
    const r = W.drive(W.route(n ? W.near(car.pos.x, car.pos.z) : from, to), { car, to, pace: kind === 'brisk' ? 1 : 0.85, boost: kind === 'brisk', r: e.r, limit });
    if (r.bad && r.bad !== 'out of time') fail(day + ' ' + kind + ' leg ' + e.k + ' to ' + e.name + ': ' + r.bad);
    clock += Math.min(r.t, limit);
    legs.push({ k: e.k, name: e.name, street: e.street, r: e.r, allowed: e.t, took: r.t - open, ok: r.ok, putBacks: r.putBacks });
    if (!r.ok) break;
    n++; ms = Math.round(clock * 1000);
    car.boostLeft = m.CAR.boostTotal;                       // (reaching an eye refills the boost)
    from = to;
  }
  return { day, kind, eyes: n, ms, el: Math.round(clock * 10) / 10, legs, of: eyes.length, seq: eyes, start };
}

const days = [];
for (let k = 0; k < (Number(process.argv[2]) || 6); k++) days.push(pacific(k));
const out = [], seen = new Set();
let margins = [], reach = { careful: [], brisk: [] };
for (const day of days) {
  const eyes = ES.seq(day, T.places, T.legs);
  const key = eyes.map((e) => e.id).join(',');
  if (seen.has(key)) fail(day + ': the same eyes as another day'); seen.add(key);
  if (eyes.length !== ES.RULES.max) fail(day + ': only ' + eyes.length + ' eyes');
  console.log('\n' + day + ': ' + eyes.map((e) => e.name + ' (' + e.street + ' m, ' + e.t + ' s, r ' + e.r + ')').join(' > '));
  for (const kind of ['careful', 'brisk', 'still']) {
    const R = run(day, kind);
    out.push({ day: R.day, kind, eyes: R.eyes, ms: R.ms, el: R.el });
    if (kind === 'still') {
      if (R.eyes !== 0 || Math.abs(R.el - (eyes[0].t + ES.RULES.grace)) > 0.01) fail(day + ': a car that sits still is not out at the first wall');
      console.log('  still: out after ' + R.el + ' s with no eye');
      continue;
    }
    reach[kind].push(R.eyes);
    console.log('  ' + kind + ': ' + R.eyes + ' eyes, ' + (R.ms / 1000).toFixed(1) + ' s to the last, the run ' + R.el + ' s; legs (took/allowed): ' +
      R.legs.map((l) => l.took.toFixed(1) + '/' + l.allowed + (l.ok ? '' : ' OUT') + (l.putBacks ? ' pb' + l.putBacks : '')).join('  '));
    if (kind === 'careful' && R.eyes < 5) fail(day + ': the careful driver reached only ' + R.eyes + ' eyes');
    if (kind === 'careful') for (const l of R.legs.slice(0, 3)) { margins.push(l.allowed - l.took); if (!l.ok) fail(day + ': the careful driver is out on leg ' + l.k + ' (the first three must be generous)'); }
    // the server's bounds on this very run, for every number of eyes on the way
    for (let n = 0; n <= R.eyes; n++) {
      const b = ES.bounds(R.seq, R.start, n);
      const at = n ? R.legs.slice(0, n).reduce((a, l, i) => a + l.took + (i ? ES.RULES.beat : 0), 0) : 0;
      if (n && at < b.least * 2) fail(day + ' ' + kind + ': ' + n + ' eyes in ' + at.toFixed(1) + ' s is within twice the least the server allows (' + b.least.toFixed(1) + ' s)');
    }
    const b = ES.bounds(R.seq, R.start, R.eyes);
    if (R.el < b.least || R.el > b.most - 6) fail(day + ' ' + kind + ': the run (' + R.el + ' s) is outside what the server allows (' + b.least.toFixed(1) + ' to ' + b.most.toFixed(1) + ' s)');
  }
}
/* a put-back never gains ground: from points all round an eye, the spot the car is put on is no nearer the eye */
{
  let n = 0, gains = 0, far = 0, far2 = 0, edge = 0, edgeGain = 0, stay = 0, last = 0;
  for (const p of W.places) for (let k = 0; k < 400; k++) {
    const a = k * 2.399, d = 5 + (k * 37) % 1500, x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d;
    const B = city.box, out = Math.hypot(x - Math.max(B.x0, Math.min(B.x1, x)), z - Math.max(B.z0, Math.min(B.z1, z)));
    if (out > 60) continue;
    n++;
    // (beyond the last street from the eye: there is nowhere to go but nearer)
    const beyond = city.spots.every((q) => Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(x - p.x, z - p.z) - (out ? out + 12 : 0));
    if (beyond) { last++; continue; }
    for (const again of [false, true]) {
      const s = lib.backSpot(city, x, z, p.x, p.z, again), g = Math.hypot(x - p.x, z - p.z) - Math.hypot(s.x - p.x, s.z - p.z);
      if (s.inPlace) { if (!again) stay++; continue; }
      if (out > 0) { if (!again) { edge++; edgeGain = Math.max(edgeGain, g - out); } }
      else if (g > 1e-6) gains++;
      if (again) far2 = Math.max(far2, Math.hypot(s.x - x, s.z - z)); else far = Math.max(far, Math.hypot(s.x - x, s.z - z));
    }
  }
  console.log('put-backs: ' + n + ' tried all over the map for every eye. On the map, ' + gains + ' left the car nearer the eye than it was. ' + edge +
    ' were off the edge of the map: those go back to the street at the edge, at most ' + Math.max(0, edgeGain).toFixed(0) + ' m nearer than where the car left the map. ' +
    stay + ' had no street behind them within 150 m: the car is stood back on its wheels where it is (stuck again within 8 s, it is moved to a street no nearer, ' + far2.toFixed(0) +
    ' m away at most). ' + last + ' were beyond the last street from the eye. Otherwise the car is moved ' + far.toFixed(0) + ' m at most');
  if (gains) fail('a put-back can carry the car nearer the eye');
  if (edgeGain > 120) fail('a car put back from off the map gains more than 120 m on where it left');
}
margins.sort((a, b) => a - b);
console.log('the careful driver: ' + reach.careful.join(', ') + ' eyes; the brisk one with boost: ' + reach.brisk.join(', ') + ' eyes');
console.log('the careful driver\'s margin on the first three legs: least ' + margins[0].toFixed(1) + ' s, middle ' + margins[margins.length >> 1].toFixed(1) + ' s');
fs.writeFileSync(path.join(__dirname, '..', 'db', 'eye_runs.json'), JSON.stringify(out));
console.log(bad ? bad + ' FAILED' : 'all good');
process.exit(bad ? 1 : 0);
