// Eye of the Storm: the day's eyes and the server's time bounds, in JS.
// The same sums as _eye_seq and finish_eye in supabase/schema.sql
// (tools/db/eye.test.mjs holds the two against each other), so the Node
// driver (eye_check.js) can drive the very runs the server will be sent.
// Nothing here needs the map: only the places table.
const RULES = { max: 12, grace: 3, beat: 2, vmax: 70, start_r: 45 };
// (public._eye_h: the whole numbers a day's choices are drawn from)
const h = (day, k) => parseInt(require('crypto').createHash('md5').update('eye:' + day + ':' + k).digest('hex').slice(0, 8), 16);
const radius = (k) => Math.max(15, 45 - Math.round(30 * (k - 1) / 9));
const factor = (k) => 1.6 * Math.pow(0.92, k - 1);

/** the places and legs out of the block eye_places.js makes (tools/sim/eye_places.sql, or schema.sql itself) */
function fromSql(text) {
  const a = text.indexOf('-- EYE-PLACES-BEGIN'), b = text.indexOf('-- EYE-PLACES-END');
  if (a < 0 || b < a) throw new Error('no EYE-PLACES block');
  const blk = text.slice(a, b), cut = blk.indexOf('insert into public.eye_legs');
  const places = [], legs = [];
  for (const m of blk.slice(0, cut).matchAll(/\((\d+), '((?:[^']|'')*)', (-?\d+), (-?\d+), (true|false), (true|false)\)/g))
    places.push({ id: +m[1], name: m[2].replace(/''/g, "'"), x: +m[3], z: +m[4], start: m[5] === 'true', active: m[6] === 'true' });
  for (const m of blk.slice(cut).matchAll(/\((\d+),(\d+),(\d+),(\d+)\)/g)) legs.push({ a: +m[1], b: +m[2], street_m: +m[3], bot_ms: +m[4] });
  return { places, legs };
}

/** the day's eyes, in order: [{k, id, name, x, z, r, t}] */
function seq(day, places, legs) {
  const out = [];
  const start = places.filter((p) => p.start).sort((a, b) => a.id - b.id)[0];
  if (!start) return out;
  const on = new Set(places.filter((p) => p.active).map((p) => p.id));
  let prev = start.id, prev2 = 0;
  for (let k = 1; k <= RULES.max; k++) {
    const from = legs.filter((l) => l.a === prev && on.has(l.b) && l.bot_ms > 0);
    let ids = from.filter((l) => l.b !== prev2 && l.street_m >= 350 + 25 * (k - 1) && l.street_m <= 860 + 30 * (k - 1)).map((l) => l.b).sort((a, b) => a - b);
    if (!ids.length) ids = from.filter((l) => l.street_m >= 350).sort((a, b) => a.street_m - b.street_m || a.b - b.b).slice(0, 3).map((l) => l.b).sort((a, b) => a - b);
    if (!ids.length) break;
    const pick = ids[h(String(day), k) % ids.length], pl = places.find((p) => p.id === pick), lg = legs.find((l) => l.a === prev && l.b === pick);
    out.push({ k, id: pl.id, name: pl.name, x: pl.x, z: pl.z, r: radius(k), t: Math.max(8, Math.round(lg.bot_ms / 1000 * factor(k) * 10 + 1e-7) / 10), street: lg.street_m, bot: lg.bot_ms / 1000 });
    prev2 = prev; prev = pick;
  }
  return out;
}

/**
 * What finish_eye allows a run of n eyes: the least real time (a straight
 * line from eye to eye at RULES.vmax, edge to edge) and the most (every leg's
 * allowed time, the three seconds outside and the beat; then the leg the run
 * ended on; then 6 s and the run clock's tolerance, 3% + 1 s).
 */
function bounds(eyes, start, n) {
  let px = start.x, pz = start.z, pr = RULES.start_r, tMin = 0, tMax = 0;
  for (let k = 0; k < n; k++) {
    const e = eyes[k];
    tMin += Math.max(0, Math.hypot(e.x - px, e.z - pz) - pr - e.r) / RULES.vmax;
    tMax += e.t + RULES.grace + RULES.beat;
    px = e.x; pz = e.z; pr = e.r;
  }
  const tLast = n < eyes.length ? eyes[n].t + RULES.grace : 0;
  return { least: tMin, most: tMax + tLast + 6 + (tMax + tLast) * 0.03 + 1, tLast };
}

module.exports = { RULES, h, radius, factor, fromSql, seq, bounds };
