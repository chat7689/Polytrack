// Coach's analysis engine (Pace, in index.html) against runs whose mistakes
// are known: the test driver drives a map cleanly, then again with one thing
// done worse on purpose in one named part (braking early, a wide line, a lift
// on a straight, wheels on the grass, a lift before a jump). The engine must
// name that part, give that reason, and put a time on it close to the real
// difference between the two runs. Also: the parts' losses add up to the gap
// at the line, a run against itself finds nothing, and a comparison is fast.
//   node tools/sim/coach_check.js          (add `v` to print every finding)
const h = require('./harness.js'), B = require('./bot.js'), L = require('./coach_lib.js');
const m = h.load(), Pace = L.pace();
const verbose = process.argv.includes('v');
let fails = 0, checks = 0;
const ok = (cond, text) => { checks++; if (!cond) { fails++; console.log('   FAIL ' + text); } else if (verbose) console.log('   ok   ' + text); };

const level = (id) => m.LEVELS.find((l) => l.id === id) || (m.NEXT_LEVELS || []).find((l) => l.id === id);
// the clean driver: the quickest of these that keeps its wheels on the road
const DRIVERS = [{ aggr: 1.15, boost: 1 }, { aggr: 1, boost: 1 }, { aggr: 1 }, { aggr: 0.85 }];
let BASE = null;
function drive(data, extra) {
  const r = B.run(m, data, Object.assign({ full: true }, BASE, extra || {}));
  if (!r.finished) return null;
  const g = L.ghost(r);
  g.grass = r.grass;
  return g;
}
const SUM_TOL = 0.005;       // s: the parts' losses against the gap at the line
/** how close a finding's time must be to the real difference: 0.08 s or a quarter of it, whichever is more */
const near = (cost, real) => Math.abs(cost - real) <= Math.max(0.08, Math.abs(real) * 0.25);

const times = [];
function compare(R, a, b, who) {
  const t0 = process.hrtime.bigint();
  const ra = Pace.run(R, a), rb = Pace.run(R, b);
  const C = Pace.compare(R, ra, rb, who);
  times.push(Number(process.hrtime.bigint() - t0) / 1e6);
  return C;
}

function map(id, label, cases) {
  const lv = level(id);
  if (!lv || !lv.build) { console.log(id + ': not in this index.html (' + label + ')'); fails++; return; }
  const data = m.validateCourse(lv.build());
  const R = Pace.road(data);
  let clean = null;
  for (const d of DRIVERS) { BASE = d; clean = drive(data); if (clean && clean.grass < 0.1) break; }
  console.log('\n' + id + ' ' + lv.name + ' (' + label + '): ' + R.parts.length + ' parts, clean run ' + (clean ? clean.t.toFixed(3) + ' s' : 'DID NOT FINISH'));
  if (!clean) { fails++; return; }
  if (verbose) console.log('   ' + R.parts.map((p) => Pace.title(p) + ' ' + Math.round(p.d0) + '-' + Math.round(p.d1)).join(' | '));
  // the road's parts cover it from the start to the finish, in order, with no holes
  let cover = R.parts.length > 0 && Math.abs(R.parts[0].d0 - R.start) < 0.01 && Math.abs(R.parts[R.parts.length - 1].d1 - R.finish) < 0.01;
  for (let k = 1; k < R.parts.length; k++) if (Math.abs(R.parts[k].d0 - R.parts[k - 1].d1) > 1e-6) cover = false;
  ok(cover, 'the parts cover the road with no holes');
  // a run against itself: nothing to say
  const self = compare(R, clean, clean, 'itself');
  ok(self.findings.length === 0 && self.gains.length === 0 && Math.abs(self.total) < 1e-9, 'a run against itself gives no findings');
  const rc = Pace.run(R, clean);
  for (const c of cases(R, rc)) {
    if (!c) continue;
    const bad = drive(data, c.opts);
    if (!bad) { console.log('   ' + c.name + ': the worse run did not finish'); fails++; continue; }
    const C = compare(R, bad, clean, 'the clean run');
    const real = bad.t - clean.t, f = C.findings[0];
    console.log('   ' + c.name + ': really ' + real.toFixed(3) + ' s slower -> ' + (f ? Pace.title(f.part) + ' | ' + f.cause + ' | ' + f.cost.toFixed(3) + ' s | ' + f.verdict : 'no finding') +
      (C.findings.length > 1 ? '  (+' + (C.findings.length - 1) + ' more: ' + C.findings.slice(1, 3).map((x) => x.part.name + ' ' + x.cost.toFixed(2)).join(', ') + ')' : ''));
    if (verbose) for (const x of C.findings) console.log('        ' + x.cost.toFixed(3) + '  ' + x.part.name + '  ' + x.cause + ' [' + x.others.join(',') + ']  ' + x.verdict + ' TRY: ' + x.tryThis);
    ok(real > 0.05, c.name + ': the worse run is slower (' + real.toFixed(3) + ' s)');
    ok(!!f && f.part.name === c.part.name, c.name + ': names ' + c.part.name + (f ? ' (said ' + f.part.name + ')' : ''));
    ok(!!f && c.causes.includes(f.cause), c.name + ': the reason is ' + c.causes.join(' or ') + (f ? ' (said ' + f.cause + ')' : ''));
    ok(!!f && near(f.cost, real), c.name + ': the time is close to the real difference (' + (f ? f.cost.toFixed(3) : '-') + ' against ' + real.toFixed(3) + ')');
    ok(Math.abs(C.sum - C.total) <= SUM_TOL && Math.abs(C.total - real) < 1e-6, c.name + ': the parts add up to the gap (' + C.sum.toFixed(4) + ' against ' + C.total.toFixed(4) + ')');
    ok(!/undefined|NaN|null/.test(C.findings.map((x) => x.verdict + x.tryThis + x.short).join(' ') + Pace.headline(C)), c.name + ': every sentence is whole');
    if (verbose) console.log('        "' + Pace.headline(C) + '"');
    // the other way round the same part is a gain, not a finding
    const back = compare(R, clean, bad, 'the worse run');
    ok(back.gains.length > 0 && back.gains[0].part.name === c.part.name, c.name + ': the other way round it is the biggest gain');
  }
  // a run alone
  const S = Pace.solo(R, rc, { boostTotal: m.CAR.boostTotal });
  ok(Array.isArray(S.findings) && S.rows.length === R.parts.length, 'a run alone is read part by part (' + S.findings.length + ' findings on the clean run' + (S.findings[0] ? ': ' + S.findings[0].short : '') + ')');
}

/** the clean run's first braking sample inside a part (its distance), or null */
function brakeAt(rc, p) {
  for (let i = 0; i < rc.n; i++) if (rc.d[i] >= p.d0 && rc.d[i] <= p.apex && (rc.bits[i] & 2)) return rc.d[i];
  return null;
}
const turns = (R) => R.parts.filter((p) => p.kind === 'turn');
const straights = (R) => R.parts.filter((p) => p.kind === 'straight');

// brake hard from N metres before the clean run's own braking point
const earlyBrake = (R, rc, pick) => {
  const p = pick(turns(R).filter((t) => brakeAt(rc, t) !== null));
  if (!p) return null;
  const b = brakeAt(rc, p), from = b - 22;
  return { name: 'brakes 22 m early into ' + p.name, part: p, causes: ['brakeEarly'],
    opts: { tweak: (d, inp, v) => { if (d >= from && d < b && v > 12) { inp.throttle = 0; inp.brake = 1; inp.boost = 0; } } } };
};
// the outside of the road through a corner
const wide = (R, rc, pick) => {
  const p = pick(turns(R));
  if (!p) return null;
  const side = p.dir === 'left' ? -1 : 1;
  return { name: 'runs wide through ' + p.name, part: p, causes: ['wide', 'slowMid'],
    opts: { laneAt: (d) => (d >= p.c0 - 25 && d <= p.c1 + 5 ? side * 0.72 : 0) } };
};
// off the throttle for 30 m in the middle of a straight
const lift = (R, rc, pick) => {
  const p = pick(straights(R).filter((s) => s.len >= 90));
  if (!p) return null;
  const a = p.d0 + p.len * 0.3;
  return { name: 'lifts on the ' + p.name, part: p, causes: ['lift'],
    opts: { tweak: (d, inp) => { if (d >= a && d < a + 30) { inp.throttle = 0; inp.boost = 0; } } } };
};
// two wheels well onto the grass along a straight
const grass = (R, rc, pick) => {
  const p = pick(straights(R).filter((s) => s.len >= 90));
  if (!p) return null;
  const a = p.d0 + p.len * 0.25, b = Math.min(p.d1 - 25, a + 40);
  return { name: 'puts wheels on the grass on the ' + p.name, part: p, causes: ['grass'],
    opts: { laneAt: (d) => (d >= a && d <= b ? 1.22 : 0) } };
};
// a lift on the way up to a jump
const slowJump = (R) => {
  const p = R.parts.find((x) => x.kind === 'jump');
  if (!p) return null;
  return { name: 'lifts before ' + p.name, part: p, causes: ['slowTakeoff'],
    opts: { tweak: (d, inp) => { if (d >= p.d0 - 5 && d < p.c0 - 6) { inp.throttle = 0; inp.boost = 0; } } } };
};
const first = (a) => a[0], last = (a) => a[a.length - 1], longest = (a) => a.slice().sort((p, q) => q.len - p.len)[0];

map('s5c9', 'Season 4', (R, rc) => [earlyBrake(R, rc, first), wide(R, rc, last), lift(R, rc, longest), grass(R, rc, longest)]);
map('s6c1', 'Season 5, real ground', (R, rc) => [earlyBrake(R, rc, (a) => a[2]), wide(R, rc, (a) => a[4]), lift(R, rc, longest)]);
map('s5c2', 'a jump', (R, rc) => [slowJump(R), lift(R, rc, first), earlyBrake(R, rc, first)]);

times.sort((a, b) => a - b);
const mean = times.reduce((s, t) => s + t, 0) / times.length;
console.log('\na comparison (two recordings laid on the road, then compared): mean ' + mean.toFixed(2) + ' ms, slowest ' + times[times.length - 1].toFixed(2) + ' ms over ' + times.length);
ok(times[times.length - 1] < 50, 'every comparison under 50 ms');
console.log('\ncoach_check: ' + (checks - fails) + '/' + checks + ' checks pass' + (fails ? ', ' + fails + ' FAIL' : ''));
process.exit(fails ? 1 : 0);
