// A map's own checkpoint tolerance (course_rules.cp_side) against runs that
// cut across a hairpin. The road here is made up, so this needs no data
// files: 120 m along +z, a 180 degree hairpin of radius 20 m round
// (20, 120) turning toward +x, then 120 m back along -z at x = 40. The road
// is 12 m wide and has a checkpoint every 10 m. The two legs are 40 m
// apart, so the usual 25 m beyond the road's edge reaches across the infield.
import { makeDb, ok, done } from './db.mjs';
const t = await makeDb();

const L = 120, R = 20, HW = 6, ARC = Math.PI * R, LEN = 2 * L + ARC;
// the centre line at s metres from the start, moved `off` metres to the
// outside of the road (the left of a car driving it: -x on the first leg)
function road(s, off = 0) {
  if (s <= L) return [-off, s];
  if (s <= L + ARC) {
    const th = (s - L) / R;
    return [20 - (R + off) * Math.cos(th), L + (R + off) * Math.sin(th)];
  }
  return [40 + off, L - (s - L - ARC)];
}
// points every `step` metres along a line of points (and its last point)
function walk(pts, step = 1.25) {
  const out = [pts[0]];
  let need = step;
  for (let i = 1; i < pts.length; i++) {
    let [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    let d = Math.hypot(bx - ax, bz - az);
    while (d >= need) {
      const f = need / d;
      ax += (bx - ax) * f; az += (bz - az) * f; d -= need; need = step;
      out.push([ax, az]);
    }
    need -= d;
  }
  const end = pts[pts.length - 1], last = out[out.length - 1];
  if (Math.hypot(end[0] - last[0], end[1] - last[1]) > 0.01) out.push(end);
  return out;
}
// the road driven with a sideways offset that depends on the distance
const along = (off) => { const p = []; for (let s = 0; s <= LEN; s += 0.05) p.push(road(s, off(s))); p.push(road(LEN, 0)); return p; };
// a recording at 20 Hz and 25 m/s: x, y, z, a level quaternion, flags 1 (no boost)
function rec(pts) {
  const w = walk(pts);
  let top = 0;
  for (let i = 1; i < w.length; i++) top = Math.max(top, Math.hypot(w[i][0] - w[i - 1][0], w[i][1] - w[i - 1][1]) * 20);
  return { ms: w.length * 50, n: w.length, top, samples: w.map(([x, z]) => [x.toFixed(2), 0, z.toFixed(2), 0, 0, 0, 1, 1].join(',')).join(',') };
}
// 0 away from the middle `m`, 1 at it, smoothly, over `half` metres each side
const bump = (s, m, half) => Math.abs(s - m) >= half ? 0 : (1 + Math.cos(Math.PI * (s - m) / half)) / 2;
// 0 before `a`, 1 from a + ramp to b - ramp, 0 after `b`
const shelf = (s, a, b, ramp) => s <= a || s >= b ? 0 : s < a + ramp ? (1 - Math.cos(Math.PI * (s - a) / ramp)) / 2
  : s > b - ramp ? (1 - Math.cos(Math.PI * (b - s) / ramp)) / 2 : 1;

const runs = {
  honest: rec(along(() => 0)),
  // 8 m outside the road's edge (14 m from its middle) at the checkpoint 60 m in, and straight back
  wideOnce: rec(along((s) => 14 * bump(s, 60, 20))),
  // 8 m outside the road's edge from 40 m to 80 m in (checkpoints 40, 50, 60, 70, 80)
  wideLong: rec(along((s) => 14 * shelf(s, 28, 92, 12))),
  // (a) the hairpin skipped along its diameter
  cutA: rec([[0, 0], [0, 120], [40, 120], [40, 0]]),
  // (b) a bigger cut: off the first leg 80 m in, straight across to the return leg
  cutB: rec([[0, 0], [0, 80], [40, 80], [40, 0]]),
  // out to 60 m beside the first leg and back: only the checkpoint 60 m in is more than 25 m from the road's edge
  detour: rec([[0, 0], [0, 20], [-60, 60], [0, 100], ...along(() => 0).filter((p, i) => i * 0.05 > 100)])
};
for (const k in runs) ok(runs[k].top < 100, k + ': no step faster than 100 m/s (' + runs[k].top.toFixed(1) + ')');

const cps = [];
for (let s = 10; s < LEN; s += 10) { const [x, z] = road(s); cps.push(x.toFixed(2), z.toFixed(2), HW); }
const [fx, fz] = road(LEN);
await t.owner(`insert into public.course_rules (course_id, sx, sy, sz, fx, fy, fz, gate_r, floor_ms, ref_ms, len_m, cps)
  values ('cut_test', 0, 0, 0, $1, 0, $2, 9, 1000, null, $3, $4::real[])`, [fx, fz, Math.round(LEN), '{' + cps.join(',') + '}']);
ok((await t.owner("select cp_side from public.course_rules where course_id = 'cut_test'")).rows[0].cp_side === null,
  'a map\'s cp_side is empty unless it is set');
ok((await t.owner("select count(*)::int as n from public.course_rules where cp_side is not null and course_id !~ '^s6'")).rows[0].n === 0,
  'no map before Season 5 (ids s6c*) has a cp_side');

const side = (v) => t.owner("update public.course_rules set cp_side = $1 where course_id = 'cut_test'", [v]);
const check = async (k) => (await t.owner('select public._ghost_check($1, $2, $3) as g', ['cut_test', runs[k].ms, runs[k].samples])).rows[0].g;
const off = (g) => !g.ok && /doesn't follow the road/.test(g.error || '');
const say = (g) => JSON.stringify(g);

// the usual tolerance (cp_side empty): 25 m beyond the road's edge, every checkpoint
await side(null);
const d = {};
for (const k in runs) d[k] = await check(k);
ok(d.honest.ok && !(d.honest.flags || []).length, 'default: the honest run passes, with no flags: ' + say(d.honest));
ok(d.wideOnce.ok, 'default: 8 m outside the edge at one checkpoint passes: ' + say(d.wideOnce));
ok(d.wideLong.ok, 'default: 8 m outside the edge for 40 m passes: ' + say(d.wideLong));
// THE WEAKNESS: every checkpoint of the skipped hairpin is within 6 + 25 m of the diameter
ok(d.cutA.ok, 'default: the hairpin skipped along its diameter PASSES (the weakness cp_side closes): ' + say(d.cutA));
ok(off(d.cutB), 'default: the bigger cut (40 m short of the hairpin) is refused already: ' + say(d.cutB));
ok(off(d.detour), 'default: one checkpoint missed by more than 25 m is refused (nothing is forgiven): ' + say(d.detour));

// the map's own tolerance: 4 m beyond the road's edge, one miss forgiven, two in a row not
await side(4);
const s = {};
for (const k in runs) s[k] = await check(k);
ok(s.honest.ok && !(s.honest.flags || []).length, 'cp_side 4: the honest run passes, with no flags: ' + say(s.honest));
ok(off(s.cutA), 'cp_side 4: the hairpin skipped along its diameter is refused: ' + say(s.cutA));
ok(off(s.cutB), 'cp_side 4: the bigger cut is refused: ' + say(s.cutB));
ok(s.wideOnce.ok, 'cp_side 4: 8 m outside the edge at one checkpoint passes (one miss is forgiven): ' + say(s.wideOnce));
ok(off(s.wideLong), 'cp_side 4: 8 m outside the edge for 40 m is refused (two misses in a row): ' + say(s.wideLong));
ok(off(s.detour), 'cp_side 4: the detour is refused: ' + say(s.detour));

// what "one miss" means: wideOnce really is outside the tolerance at exactly one checkpoint
const misses = (k, tol) => {
  const p = runs[k].samples.split(',').map(Number);
  let n = 0;
  for (let j = 0; j < cps.length; j += 3) {
    let best = 1e9;
    for (let i = 0; i < p.length; i += 8) best = Math.min(best, Math.hypot(p[i] - cps[j], p[i + 2] - cps[j + 1]));
    if (best - HW > tol) n++;
  }
  return n;
};
ok(misses('wideOnce', 4) === 1, 'wideOnce is beyond 4 m at exactly one checkpoint (' + misses('wideOnce', 4) + ')');
ok(misses('wideLong', 4) >= 2, 'wideLong is beyond 4 m at two or more (' + misses('wideLong', 4) + ')');
ok(misses('cutA', 25) === 0 && misses('cutA', 4) >= 2, 'cut (a) is within 25 m of every checkpoint, and beyond 4 m at ' + misses('cutA', 4));
ok(misses('detour', 25) === 1, 'the detour is beyond 25 m at exactly one checkpoint (' + misses('detour', 25) + ')');

// a wide tolerance of the map's own still forgives a single miss, which the default never does
await side(25);
const w = await check('detour');
ok(w.ok, 'cp_side 25: the detour\'s single miss is forgiven (the default refuses it): ' + say(w));
// and back to empty: as before
await side(null);
ok((await check('cutA')).ok && off(await check('detour')), 'cp_side emptied again: the default is back');

await t.owner("delete from public.course_rules where course_id = 'cut_test'");
done();
