// Counted partial runs: a run given up after 70% of the road counts where
// runs are counted (the day's total, the +1 credit, the pass, the free box,
// the streak, XP) and for nothing that needs the finish line; the server
// checks the path and the time; players' own tracks count for none of it.
import { makeDb, ok, done } from './db.mjs';
import fs from 'fs';
const t = await makeDb();
const DEV = (k) => String(k).repeat(32).slice(0, 32);
const set = (key, v) => t.owner('insert into public.settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value', [key, JSON.stringify(v)]);
await set('hours', { on: false });                       // (opening hours get their own test below)
for (const n of ['Ana', 'Ben', 'Cy', 'Dee', 'Eve']) await t.mkUser(n);

const rule = async (id) => (await t.owner('select * from public.course_rules where course_id = $1', [id])).rows[0];
/** an honest path: from the start through the map's own checkpoints, up to `share` of them, in `ms`, five points a second */
function pathFor(r, share, ms, from) {
  const pts = [from || [r.sx, r.sz]], tot = r.cps.length / 3, upto = Math.ceil(share * tot - 1e-9);
  for (let j = 0; j < upto; j++) pts.push([r.cps[j * 3], r.cps[j * 3 + 1]]);
  const seg = [0];
  for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = seg[seg.length - 1], n = Math.ceil(ms * 5 / 1000), out = [];
  for (let k = 0; k < n; k++) {
    const d = L * k / (n - 1);
    let i = 1; while (i < seg.length - 1 && seg[i] < d) i++;
    const u = seg[i] > seg[i - 1] ? (d - seg[i - 1]) / (seg[i] - seg[i - 1]) : 0;
    out.push((pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * u).toFixed(1), (pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * u).toFixed(1));
  }
  return out.join(',');
}
const start = async (name, course, dev) => (await t.one(name, 'select public.start_run($1, $2, $3, false) as j', [course, dev || DEV(name.charCodeAt(0) % 10), 'fp'])).j;
const age = (run, ms) => t.owner("update public.runs set started_at = now() - ($2 || ' milliseconds')::interval where id = $1", [run, String(ms)]);
/** a ticket on `course`, aged `ms`, then given up with a path over `share` of the road */
async function partial(name, course, share, ms, o = {}) {
  const s = o.run ? { ok: true, run: o.run } : await start(name, course, o.dev);
  if (!s.ok) throw new Error(JSON.stringify(s));
  const r = await rule(o.rules || course);
  await age(s.run, o.real === undefined ? ms : o.real);
  const stats = { t: ms, focus: o.focus === undefined ? 100 : o.focus, auto: false, path: o.path || pathFor(r, share, ms, o.from) };
  const j = (await t.one(o.as || name, 'select public.partial_run($1, $2) as j', [s.run, JSON.stringify(stats)])).j;
  return Object.assign({ run: s.run }, j);
}
const g = async (name) => (await t.owner('select * from public.garage where uid = $1', [t.users[name]])).rows[0] || { runs: 0, total: 0, pass_runs: 0, xp: 0, streak: 0, free_boxes: 0 };
const credits = async (name, kind) => Number((await t.owner('select coalesce(sum(delta), 0) as n from public.credit_events where uid = $1 and kind = $2', [t.users[name], kind])).rows[0].n);
const runRow = async (id) => (await t.owner('select * from public.runs where id = $1', [id])).rows[0];
const sec = async (kind) => (await t.owner('select count(*)::int n from public.security_events where kind = $1', [kind])).rows[0].n;
const day = async (name) => (await t.one(name, 'select public.my_day() as j')).j;

const M = 's5c1', R1 = await rule(M);
ok(R1 && R1.cps.length >= 30 && R1.floor_ms > 5000, 'the season map has rules and checkpoints: floor ' + (R1 && R1.floor_ms));
const T70 = Math.round(R1.floor_ms * 0.9);               // a quick driver's 75% of the road

// --- the path check against real driving: the test driver's own recordings (recs.json, from ../sim/recs.js),
// cut down the way the game cuts a run down (every 4th point of the 20 a second)
{
  let recs = [];
  try { recs = JSON.parse(fs.readFileSync(new URL('./recs.json', import.meta.url), 'utf8')); } catch (e) { console.log('(no recs.json: the path check was not run on real recordings)'); }
  let n = 0, low = 1, lowId = '', early = 0, side = 0;
  for (const rec of recs) {
    const rc = await rule(rec.id);
    if (!rc || !rc.cps) continue;
    const a = rec.samples.split(','), pts = a.length / 8;
    const cut = (upto) => { const o = []; for (let k = 0; k < upto; k += 4) o.push(Number(a[k * 8]).toFixed(1), Number(a[k * 8 + 2]).toFixed(1)); return o.join(','); };
    const whole = (await t.owner('select public._partial_share($1, $2, $3) as j', [rec.id, cut(pts), rec.ms])).rows[0].j;
    const k40 = Math.floor(pts * 0.4);
    const part = (await t.owner('select public._partial_share($1, $2, $3) as j', [rec.id, cut(k40), Math.round(k40 * 50)])).rows[0].j;
    n++;
    if (rc.cp_side !== null) side++;
    if (!whole.ok || whole.share < low) { low = whole.ok ? whole.share : 0; lowId = rec.id; }
    if (!part.ok || part.share >= 0.7) early++;
  }
  if (recs.length) {
    ok(n >= 16 && low >= 0.97, 'the whole of every test-driver run passes through the checkpoints of its map (' + n + ' maps, ' + side + ' with their own tolerance; lowest ' + low.toFixed(3) + ' on ' + lowId + ')');
    ok(early === 0, 'and the first 40% of the time of each is nowhere near 70% of the road');
  }
}

// --- an honest partial run: counted once, for everything that counts runs
let f = await partial('Ana', M, 0.75, T70);
ok(f.ok && f.partial === true && f.earned === true && f.share >= 0.7, 'a run given up after 75% of the road is counted ' + JSON.stringify(f));
ok(f.credited === true && f.bonus === 0 && (await credits('Ana', 'grind')) === 1, 'it pays the +1 credit of a run');
ok(f.day_runs === 1 && (await day('Ana')).runs === 1, 'it is one of today\'s runs');
let ga = await g('Ana');
ok(ga.runs === 1 && ga.total === 1 && ga.pass_runs === 1 && f.pass_runs === 1 && f.box_runs === 1, 'it counts for the free box, the invite total and the Race Pass');
ok(f.streak === 1 && f.streak_bonus === 25 && (await credits('Ana', 'streak')) === 25 && (await day('Ana')).today === true, 'it keeps the streak: played today');
ok(ga.xp === 30 && f.xp === 30, 'driver XP: 10 for the run and 20 for the day of the streak (as a finish gives) ' + ga.xp);
let rr = await runRow(f.run);
ok(rr.status === 'done' && rr.counted && rr.partial && rr.time_ms === T70 && rr.paid, 'the ticket is marked done, counted, partial');
// --- and for nothing that needs the finish line
ok((await credits('Ana', 'first_finish')) === 0, 'no first-finish 100');
ok((await t.owner('select count(*)::int n from public.bests where uid = $1', [t.users.Ana])).rows[0].n === 0, 'no best time');
ok((await t.owner('select count(*)::int n from public.medals where uid = $1', [t.users.Ana])).rows[0].n === 0, 'no medal');
ok((await t.owner('select count(*)::int n from public._season_stand(public._season_maps())')).rows[0].n === 0, 'not in the standings');
ok((await t.owner('select count(*)::int n from public.rival_events')).rows[0].n === 0 && (await t.owner('select count(*)::int n from public.ghosts')).rows[0].n === 0, 'no rival alert, no recording');
// (a fabricated recording for the partial ticket's "time": never a best)
{
  const n = Math.ceil(T70 * 20 / 1000), sm = [];
  for (let k = 0; k < n; k++) { const u = k / (n - 1); sm.push((R1.sx + (R1.fx - R1.sx) * u).toFixed(2), 0, (R1.sz + (R1.fz - R1.sz) * u).toFixed(2), 0, 0, 0, 1, 0); }
  const e = await t.err('Ana', 'select public.submit_best($1, $2, $3, 2::smallint, $4)', [M, T70, sm.join(','), f.run]);
  ok(/isn't from a finished run/.test(e || ''), 'a partial run\'s ticket can never set a time: ' + e);
}
// --- one ticket, one use
let again = (await t.one('Ana', 'select public.partial_run($1, $2) as j', [f.run, JSON.stringify({ t: T70, focus: 100, path: pathFor(R1, 0.75, T70) })])).j;
ok(!again.ok && again.error === 'used', 'the same ticket does not count twice ' + JSON.stringify(again));
let fin = (await t.one('Ana', 'select public.finish_run($1, $2, 100, false) as j', [f.run, R1.floor_ms + 2000])).j;
ok(!fin.ok, 'and cannot also finish ' + JSON.stringify(fin));
ga = await g('Ana');
ok(ga.runs === 1 && ga.total === 1 && ga.pass_runs === 1, 'nothing moved');
{
  // a finished ticket can't be counted again as a partial
  const s = await start('Ana', M);
  await age(s.run, R1.floor_ms + 3000);
  const fr = (await t.one('Ana', 'select public.finish_run($1, $2, 100, false) as j', [s.run, R1.floor_ms + 3000])).j;
  ok(fr.ok && fr.bonus === 100 && fr.earned === true && fr.partial === false, 'a finish still pays its first-finish 100 ' + JSON.stringify(fr));
  const p2 = await partial('Ana', M, 0.75, T70, { run: s.run });
  ok(!p2.ok && p2.error === 'used', 'a finished ticket is not a partial too');
  ga = await g('Ana');
  ok(ga.runs === 2 && ga.total === 2 && ga.pass_runs === 2 && (await day('Ana')).runs === 2, 'one finish, one partial: two counted runs');
}

// --- what is refused
const before = async (name) => { const x = await g(name); return [x.runs, x.total, x.pass_runs, x.xp].join('/') + '/' + (await day(name)).runs + '/' + (await credits(name, 'grind')); };
let b0 = await before('Ben');
f = await partial('Ben', M, 0.6, T70);
ok(!f.ok && f.error === 'short', 'under 70% of the road: refused ' + JSON.stringify(f));
f = await partial('Ben', M, 0.64, T70);
ok(!f.ok && f.error === 'short' && f.share < 0.7, 'just short of it: refused ' + JSON.stringify(f));
const s0 = await sec('partial run');
f = await partial('Ben', M, 0.75, Math.round(R1.floor_ms * 0.5));
ok(!f.ok && f.error === 'fast', 'too soon (75% of the road in half the fastest finish): refused ' + JSON.stringify(f));
ok((await sec('partial run')) === s0 + 1, 'and it goes to the security feed');
f = await partial('Ben', M, 0.75, Math.round(R1.floor_ms * 0.69));
ok(!f.ok && f.error === 'fast', 'a partial run is never had in under 0.7 of the fastest finish ' + JSON.stringify(f));
f = await partial('Ben', M, 0.75, T70, { real: 1500 });
ok(!f.ok && f.error === 'clock', 'a clock far ahead of the real time since the ticket: refused ' + JSON.stringify(f));
f = await partial('Ben', M, 0.75, T70, { real: T70 * 3 + 5000 });
ok(!f.ok && f.error === 'slow', 'a slowed game (the real time far over the clock): refused ' + JSON.stringify(f));
f = await partial('Ben', M, 0.75, T70, { focus: 40 });
ok(!f.ok && f.error === 'focus', 'a window out of focus: refused');
await t.owner("delete from public.security_events where kind = 'partial run'");
f = await partial('Ben', M, 0.75, T70, { from: [R1.sx + 60, R1.sz + 60] });
ok(!f.ok && f.error === 'path' && (await sec('partial run')) === 1, 'a path that does not begin at the start: refused, and in the security feed ' + JSON.stringify(f));
{
  // a path that jumps down the road
  const far = [R1.cps[R1.cps.length - 6], R1.cps[R1.cps.length - 5]], n = Math.ceil(T70 * 5 / 1000), a = [];
  for (let k = 0; k < n; k++) a.push(k < 3 ? R1.sx : far[0], k < 3 ? R1.sz : far[1]);
  f = await partial('Ben', M, 0.75, T70, { path: a.join(',') });
  ok(!f.ok && f.error === 'path', 'a path that jumps: refused ' + JSON.stringify(f));
  // the right places in the wrong order: the road backwards from the 75% mark
  const fwd = pathFor(R1, 0.75, T70).split(','), back = [];
  for (let k = fwd.length - 2; k >= 0; k -= 2) back.push(fwd[k], fwd[k + 1]);
  f = await partial('Ben', M, 0.75, T70, { path: back.join(',') });
  ok(!f.ok && f.error === 'path', 'the road backwards: refused ' + JSON.stringify(f));
  // too few points for the time
  f = await partial('Ben', M, 0.75, T70, { path: pathFor(R1, 0.75, T70 / 2) });
  ok(!f.ok && f.error === 'path', 'a path too short for its time: refused');
  f = await partial('Ben', M, 0.75, T70, { path: 'x,y,1,2,3,4,5,6' });
  ok(!f.ok && f.error === 'path', 'rubbish for a path: refused');
}
// someone else's ticket
{
  const s = await start('Ana', M);
  const p2 = await partial('Ana', M, 0.75, T70, { run: s.run, as: 'Ben' });
  ok(!p2.ok && p2.error === 'run', 'another player\'s ticket: refused ' + JSON.stringify(p2));
  ok((await runRow(s.run)).status === 'open', 'and that ticket is untouched');
}
// a retired map (it still has rules, and a finish on it still counts as before)
f = await partial('Ben', 's4c1', 0.75, 20000, { path: '0,7,0,8,0,9,0,10' });
ok(!f.ok && f.error === 'course', 'a map that is not this season\'s: refused ' + JSON.stringify(f));
// the Pot map and anything without a season place
{
  const ins = async (course) => (await t.owner('insert into public.runs (uid, course_id, device_id) values ($1, $2, $3) returning id', [t.users.Ben, course, DEV(2)])).rows[0].id;
  for (const c of ['p20990101', 's6c1', 'lobby']) {
    const p2 = await partial('Ben', M, 0.75, T70, { run: await ins(c) });
    ok(!p2.ok && p2.error === 'course', 'a ticket on ' + c + ': refused');
  }
}
ok((await before('Ben')) === b0, 'none of the refused runs moved a counter: ' + b0 + ' -> ' + await before('Ben'));
ok((await t.owner("select count(*)::int n from public.runs where uid = $1 and status = 'open'", [t.users.Ben])).rows[0].n === 0, 'and every one of those tickets is used up');
// signed out, and the helpers
ok(/permission denied/.test(await t.err(null, 'select public.partial_run($1, $2)', ['00000000-0000-0000-0000-000000000000', '{}'])), 'signed out: no partial_run');
for (const q of ["select public._count_run(null, null, true)", "select public._partial_share('s5c1', '0,7,0,8', 1000)", "select public._partial_rule()"]) {
  ok(/permission denied/.test(await t.err('Ben', q)), 'players cannot call ' + q.slice(14, 40));
  ok(/permission denied/.test(await t.err(null, q)), 'nor can anyone signed out');
}
ok(/permission denied|row-level|violates/.test(await t.err('Ben', "update public.runs set counted = true, status = 'done' where uid = $1", [t.users.Ben]) || 'x') ||
   (await t.owner("select count(*)::int n from public.runs where uid = $1 and counted", [t.users.Ben])).rows[0].n === 0, 'a player cannot mark a ticket counted');
// banned
{
  const s = await start('Cy', M);
  await t.owner('update public.profiles set banned = true where id = $1', [t.users.Cy]);
  const e = await t.err('Cy', 'select public.partial_run($1, $2)', [s.run, JSON.stringify({ t: T70, focus: 100, path: pathFor(R1, 0.75, T70) })]);
  ok(/suspended/.test(e || ''), 'a banned player: refused (' + e + ')');
  await t.owner('update public.profiles set banned = false where id = $1', [t.users.Cy]);
}
// outside opening hours (this can only be seen when the test runs outside them)
{
  const s = await start('Cy', M);
  await set('hours', { on: true });
  const open = (await t.owner('select public._open_at(now()) as o')).rows[0].o;
  const p2 = await partial('Cy', M, 0.75, T70, { run: s.run });
  if (open) { console.log('(run in school hours: the closed-hours refusal was not exercised)'); ok(p2.ok, 'in opening hours it counts'); }
  else ok(!p2.ok && p2.error === 'closed', 'outside opening hours: refused ' + JSON.stringify(p2));
  await set('hours', { on: false });
}
// the switch
await set('partial_runs', { on: false });
f = await partial('Cy', M, 0.75, T70);
ok(!f.ok && f.error === 'off', 'switched off: nothing counts ' + JSON.stringify(f));
ok((await day('Cy')).partial === null, 'and my_day tells the game so');
ok((await runRow(f.run)).status === 'open', '(and the ticket is left alone)');
await set('partial_runs', { on: true, pct: 85 });
f = await partial('Cy', M, 0.75, T70);
ok(!f.ok && f.error === 'short', 'the share is a setting: at 85%, 75% is refused');
f = await partial('Cy', M, 0.9, R1.floor_ms);
ok(f.ok, 'and 90% counts ' + JSON.stringify(f));
ok((await day('Cy')).partial === 85, 'my_day gives the game the share');
await set('partial_runs', { on: true, pct: 70 });

// --- the daily map counts too (no +1 credit, as for a finished daily)
{
  const id = (await t.owner("select 'd' || public._daily_today() as id")).rows[0].id, rd = await rule(id);
  ok(rd && rd.cps, 'today\'s daily map has rules');
  const run = (await t.owner('insert into public.runs (uid, course_id, device_id) values ($1, $2, $3) returning id', [t.users.Dee, id, DEV(4)])).rows[0].id;
  const p2 = await partial('Dee', id, 0.8, rd.floor_ms, { run, rules: id });
  ok(p2.ok && p2.day_runs === 1 && p2.credited === false && p2.pot === null, 'a partial run on today\'s daily is a counted run, with no credit ' + JSON.stringify(p2));
  const old = (await t.owner('insert into public.runs (uid, course_id, device_id) values ($1, $2, $3) returning id', [t.users.Dee, 'd20260105', DEV(4)])).rows[0].id;
  const p3 = await partial('Dee', id, 0.8, rd.floor_ms, { run: old, rules: id });
  ok(!p3.ok && p3.error === 'course', 'not on another day\'s daily');
}

// --- players' own tracks: their board, and nothing else
{
  const tr = (await t.owner("insert into public.user_tracks (uid, name, is_public, width, pieces, len_m) values ($1, 'Long Road', true, 12, '[[\"S\", 400]]', 400) returning id", [t.users.Ana])).rows[0].id;
  const U = 'u' + tr;
  await t.owner('insert into public.course_rules (course_id, sx, sy, sz, fx, fy, fz, gate_r, floor_ms, ref_ms, len_m, cps) values ($1, 0, 0, 0, 0, 0, 400, 12, 8000, 12000, 400, $2)',
    [U, '{0,0,8,0,100,8,0,200,8,0,300,8,0,390,8}']);
  const b1 = await before('Eve'), boxes0 = (await g('Eve')).free_boxes;
  const s = await start('Eve', U);
  ok(s.ok, 'a public track can be driven');
  await age(s.run, 20000);
  const fr = (await t.one('Eve', 'select public.finish_run($1, 20000, 100, false) as j', [s.run])).j;
  ok(fr.ok && fr.earned === false && !fr.credited && !fr.bonus && fr.streak === 0 && fr.streak_bonus === 0 && fr.pot === null,
    'a finish on a player\'s track (20 s: it used to count for the pass, the box, the streak and XP) earns nothing ' + JSON.stringify(fr));
  ok((await before('Eve')) === b1 && (await g('Eve')).free_boxes === boxes0 && (await credits('Eve', 'streak')) === 0 && (await day('Eve')).today === false,
    'no counter moved: ' + b1 + ' -> ' + await before('Eve'));
  const sm = [];
  for (let k = 0; k < 400; k++) sm.push(0, 0, (k * 400 / 399).toFixed(2), 0, 0, 0, 1, 0);
  const sb = (await t.one('Eve', 'select public.submit_best($1, 20000, $2, 2::smallint, $3) as j', [U, sm.join(','), s.run])).j;
  ok(sb.improved === true && (await t.owner('select time_ms from public.bests where uid = $1 and course_id = $2', [t.users.Eve, U])).rows[0].time_ms === 20000,
    'but the time goes on the track\'s own board ' + JSON.stringify(sb));
  const p2 = await partial('Eve', U, 0.8, 9000, { rules: U });
  ok(!p2.ok && p2.error === 'course', 'and a run given up on a player\'s track is never counted ' + JSON.stringify(p2));
  ok((await before('Eve')) === b1, 'still nothing');
}

// --- the 300th run of a day may be a partial one
{
  await t.owner("insert into public.runs (uid, course_id, status, counted, ended_at, started_at) select $1, 's5c2', 'done', true, now() - interval '2 hours', now() - interval '2 hours' from generate_series(1, 298)", [t.users.Dee]);
  const p2 = await partial('Dee', M, 0.75, T70);
  ok(p2.ok && p2.day_runs === 300 && p2.day_bonus === 300 && (await credits('Dee', 'daily_runs')) === 300, 'the day\'s 300th counted run pays the 300, partial or not ' + JSON.stringify(p2));
}

// --- a season whose maps are rows (Season 5 on): open maps only
{
  const now = (await t.owner('select public._season_now() as n')).rows[0].n;
  await t.owner(`insert into public.season_maps (id, season, section, pos, opens_at, name) values
    ('s9a1', $1, 0, 0, now() - interval '1 day', 'Open'), ('s9b1', $1, 1, 0, now() + interval '1 day', 'Closed')`, [now]);
  for (const id of ['s9a1', 's9b1']) {
    await t.owner(`insert into public.course_rules (course_id, sx, sy, sz, fx, fy, fz, gate_r, floor_ms, ref_ms, len_m, cps)
      select $1, sx, sy, sz, fx, fy, fz, gate_r, floor_ms, ref_ms, len_m, cps from public.course_rules where course_id = 's5c1'`, [id]);
  }
  let p2 = await partial('Cy', 's9a1', 0.75, T70);
  ok(p2.ok && p2.earned && p2.pot && p2.pot.sec === 0, 'an open map of the season counts ' + JSON.stringify(p2));
  const st = await start('Cy', 's9b1');
  ok(!st.ok && st.error === 'unopened', 'a closed map gives no ticket');
  const run = (await t.owner('insert into public.runs (uid, course_id, device_id) values ($1, $2, $3) returning id', [t.users.Cy, 's9b1', DEV(3)])).rows[0].id;
  p2 = await partial('Cy', 's9b1', 0.75, T70, { run });
  ok(!p2.ok && p2.error === 'course', 'and a ticket on a closed map counts for nothing ' + JSON.stringify(p2));
  p2 = await partial('Cy', M, 0.75, T70);
  ok(!p2.ok && p2.error === 'course', 'last season\'s maps no longer count');
}
done();
