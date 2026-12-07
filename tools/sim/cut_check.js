// Cutting a hairpin: on the maps that set a checkpoint tolerance (S4.build's
// cpSide), a car that leaves the road before a hairpin and drives straight
// across its infield to the road after it must not be able to finish, in the
// game (courseCheckpoints / passesCheckpoint: one missed checkpoint is
// forgiven, two in a row are not) or on the server (_ghost_check with
// course_rules.cp_side: the same rule, on checkpoints every 10 m), while the
// test driver's own honest runs pass both.
// For every hairpin (140 degrees or more at a radius under 45 m) three cuts
// are tried: across its diameter, and leaving 25 m and 50 m before it to
// rejoin as far after it. A bend of 100 to 140 degrees gets the two early
// ones only: the chord across such a bend runs within a few metres of its
// inside kerb (clipping a corner over the verge, which the tolerance allows
// and the ground punishes), so it is not a cut. Usage: node cut_check.js [id ...]
const h = require('./harness.js');
const m = h.load();
const B = require('./bot.js');
const { checkpoints } = require('./cp_calib.js');
const want = process.argv.slice(2).filter((a) => /^s\d+c\d+$/.test(a));
let bad = 0;

// the game's rule over a list of positions
function clientOk(cps, pts) {
  let next = 0, miss = 0;
  for (const p of pts) {
    for (let g = 0; g < 4 && next < cps.length; g++) {
      if (m.passesCheckpoint(cps[next], p)) { next++; miss = 0; continue; }
      if (cps[next + 1] && miss === 0 && m.passesCheckpoint(cps[next + 1], p)) { next += 2; miss = 1; continue; }
      break;
    }
  }
  return next >= cps.length - 1;
}
// the server's rule (schema.sql, _ghost_check): cps as [x, z, half width]
function serverOk(cps, side, pts) {
  let fr = 0, miss = false;
  for (const c of cps) {
    let best = Infinity, bi = fr;
    for (let i = fr; i < pts.length; i++) { const v = Math.hypot(pts[i].x - c[0], pts[i].z - c[1]); if (v < best) { best = v; bi = i; } }
    if (best - c[2] > (side === null ? 25 : side)) { if (side === null || miss) return false; miss = true; } else { miss = false; fr = bi; }
  }
  return true;
}

for (const lv of m.NEXT_LEVELS.filter((l) => !want.length || want.includes(l.id))) {
  const data = m.validateCourse(lv.build());
  const side = data.s5 && typeof data.s5.cpSide === 'number' ? data.s5.cpSide : null;
  if (side === null) continue;
  const F = B.frameList(data);
  const gate = data.gates.find((g) => g.kind === 'finish');
  const sCps = checkpoints(data, 10, gate.pos), cCps = m.courseCheckpoints(data);
  // hairpins: runs of tight frames that turn 140 degrees or more
  const turn = F.map((f, i) => { if (i === 0 || f.first) return 0; let d = f.yaw - F[i - 1].yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; });
  const pins = [];
  for (let i = 1; i < F.length;) {
    const R = (k) => (F[k].cum - F[k - 1].cum) / Math.max(Math.abs(turn[k]), 1e-6);
    if (!(Math.abs(turn[i]) > 1e-4 && R(i) < 45)) { i++; continue; }
    let j = i, sum = 0;
    while (j < F.length && Math.abs(turn[j]) > 1e-4 && R(j) < 45 && Math.sign(turn[j]) === Math.sign(turn[i])) { sum += turn[j]; j++; }
    if (Math.abs(sum) >= 100 * Math.PI / 180) pins.push([i - 1, j - 1, Math.abs(sum) >= 140 * Math.PI / 180 ? [0, 25, 50] : [25, 50]]);
    i = j;
  }
  const P3 = (f) => ({ x: f.p.x, y: f.p.y, z: f.p.z });
  const cutPath = (a, b) => {
    const pts = [];
    for (let k = 0; k <= a; k++) pts.push(P3(F[k]));
    const A = F[a].p, Bp = F[b].p, n = Math.max(2, Math.ceil(A.distanceTo(Bp) / 1.25));
    for (let s = 1; s < n; s++) pts.push({ x: A.x + (Bp.x - A.x) * s / n, y: A.y + (Bp.y - A.y) * s / n, z: A.z + (Bp.z - A.z) * s / n });
    for (let k = b; k < F.length; k++) pts.push(P3(F[k]));
    return pts;
  };
  const back = (i, d) => { let k = i; while (k > 0 && F[i].cum - F[k].cum < d) k--; return k; };
  const fwd = (i, d) => { let k = i; while (k < F.length - 1 && F[k].cum - F[i].cum < d) k++; return k; };
  let cuts = 0, refused = 0;
  const open = [];
  for (const [a, b, ds] of pins) for (const d of ds) {
    const pts = cutPath(back(a, d), fwd(b, d));
    const c = clientOk(cCps, pts), s = serverOk(sCps, side, pts);
    cuts++;
    if (!c && !s) refused++; else open.push(Math.round(F[a].cum) + ' m, leaving ' + d + ' m early: ' + (c ? 'the game lets it finish' : '') + (c && s ? ', ' : '') + (s ? 'the server takes it' : ''));
  }
  // honest runs: the test driver at four levels
  let honest = 0, runs = 0;
  for (const o of [{ aggr: 0.8 }, { aggr: 1 }, { aggr: 1.3, boost: 1 }, { aggr: 1.3, boost: 1, handbrake: 1 }]) {
    const r = B.run(m, data, o);
    runs++;
    const pts = r.rec.map((q) => ({ x: q[0], y: q[1], z: q[2] }));
    if (r.finished && r.cpOk && serverOk(sCps, side, pts)) honest++;
    else open.push('an honest run at level ' + o.aggr + (o.boost ? ' with boost' : '') + ' is refused (' + (r.finished ? (r.cpOk ? 'by the server' : 'by the game') : 'did not finish') + ')');
  }
  // and what the default tolerance would have done with the same cuts (the weakness this closes)
  const data0 = Object.assign({}, data, { s5: Object.assign({}, data.s5, { cpSide: null }) }), c0 = m.courseCheckpoints(data0), s0 = checkpoints(data, 40, gate.pos);
  let was = 0;
  for (const [a, b, ds] of pins) for (const d of ds) { const pts = cutPath(back(a, d), fwd(b, d)); if (clientOk(c0, pts) || serverOk(s0, null, pts)) was++; }
  console.log(lv.id + ' ' + lv.name + ': tolerance ' + side + ' m, ' + cCps.length + ' checkpoints; ' + pins.length + ' hairpins and sharp bends, ' + refused + ' of ' + cuts + ' cuts refused by the game and the server (' +
    was + ' of them would pass one or the other at the default tolerance); ' + honest + ' of ' + runs + ' honest runs pass');
  for (const s of open) { bad++; console.log('   ! ' + s); }
}
console.log(bad ? bad + ' PROBLEM' + (bad > 1 ? 'S' : '') : 'cutting: every cut refused, every honest run passes');
