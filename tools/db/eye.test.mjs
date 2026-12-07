// Eye of the Storm: the switch, the day's eyes (the server's against the JS
// the Node driver uses, tools/sim/eye_seq.js), an honest run, too many eyes
// for the time, a slowed run, a reused ticket, someone else's ticket,
// yesterday's ticket, the pay and its daily cap, the Race Pass and streak,
// the board's order and the next rival, the frame-rate record, a banned
// player, a blocked computer, and who may call what.
import { readFileSync, existsSync } from 'fs';
import { createRequire } from 'module';
import { makeDb, ok, done } from './db.mjs';
const require = createRequire(import.meta.url);
const ES = require('../sim/eye_seq.js');
const t = await makeDb();
const own = t.owner;

await own("insert into public.access_codes (code, label, expires_at) values ('OPENOPEN', 'tests', now() + interval '1 day')");
async function player(n) { await t.mkUser(n); await t.one(n, "select public.redeem_access('OPENOPEN') as j"); }
const DEV = (k) => String(k).repeat(32).slice(0, 32);
const bal = async (n) => Number((await own('select public._balance($1) as b', [t.users[n]])).rows[0].b);
const today = async (n) => (await t.one(n, 'select public.eye_today() as j')).j;
const setEye = (v) => own("insert into public.settings (key, value) values ('eye', $1::jsonb) on conflict (key) do update set value = excluded.value", [JSON.stringify(v)]);
for (const n of ['Ada', 'Bo', 'Cy', 'Dee', 'Eve', 'Zed']) await player(n);

// ---- the places: public places only, on the map, apart from each other
const places = (await own('select id, name, x, z, start, active from public.eye_places order by id')).rows;
const legs = (await own('select a, b, street_m, bot_ms from public.eye_legs')).rows;
ok(places.length >= 12 && places.filter((p) => p.start).length === 1 && places.find((p) => p.start).name === 'South Eugene High School', places.length + ' places; every run begins at the school');
ok(places.every((p) => p.x > -672 + 45 && p.x < 712 - 45 && p.z > -641 + 45 && p.z < 695 - 45), 'every eye is inside the map, its whole circle');
ok(places.every((p) => !/\d{2,}|\b(house|home|apartment|apartments|flat|residence|terrace)\b/i.test(p.name)), 'no place is a home or carries a number: ' + places.map((p) => p.name).join(', '));
ok(places.every((a) => places.every((b) => a === b || Math.hypot(a.x - b.x, a.z - b.z) >= 150)), 'no two places share an eye');
ok(legs.length === places.length * (places.length - 1) && legs.every((l) => l.street_m > 0 && (l.bot_ms === 0) === (l.street_m < 300)), 'a street distance for every pair, and a driven time for every pair 300 m apart or more');
{
  const src = ES.fromSql(readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8'));
  ok(JSON.stringify(src.places) === JSON.stringify(places) && src.legs.length === legs.length, 'the tools read the same table out of schema.sql');
}

// ---- the switch: closed until the owner opens it
{
  const off = await today('Ada');
  ok(off.on === false && Object.keys(off).length === 1, 'with no setting the mode is closed and names no place: ' + JSON.stringify(off));
  const s = (await t.one('Ada', 'select public.start_eye($1, $2, $3) as j', [null, DEV(1), 'fp'])).j;
  ok(!s.ok && s.error === 'closed', 'and gives no ticket');
  await setEye({ on: false, testers: ['Bo'] });
  ok((await today('Bo')).on === true && (await today('Ada')).on === false, 'a tester sees it while everyone else does not');
  await setEye({ on: false });
  ok((await today('Bo')).on === false, '{"on": false} hides it');
  await setEye({ on: true });
}

// ---- today's eyes: the server's are the JS mirror's, for today and a year of days
const T = await today('Ada');
const sday = (await own('select public._daily_today() as d')).rows[0].d;
const mirror = (day) => ES.seq(day, places, legs).map((e) => ({ k: e.k, id: e.id, name: e.name, x: e.x, z: e.z, r: e.r, t: e.t }));
const same = (a, b) => a.length === b.length && a.every((e, i) => e.id === b[i].id && e.k === b[i].k && e.name === b[i].name && e.x === b[i].x && e.z === b[i].z && e.r === b[i].r && Math.abs(Number(e.t) - b[i].t) < 1e-9);
ok(T.on && T.day === sday && T.eyes.length === 12 && T.grace === ES.RULES.grace && T.beat === ES.RULES.beat && T.start.name === 'South Eugene High School' && T.cap === 60 && T.pay === 3,
  'eye_today names the day, twelve eyes, the start and the rules');
ok(same(T.eyes, mirror(sday)), 'today\'s eyes are the ones the Node driver drives: ' + T.eyes.map((e) => e.name).join(' > '));
ok(JSON.stringify((await today('Bo')).eyes) === JSON.stringify(T.eyes), 'the same eyes for everyone');
{
  const seen = new Map(); let agree = true, shape = true, far = true, dup = 0, first = new Set();
  const d0 = new Date(Date.UTC(2027, 0, 1));
  const odd = [];
  for (let k = 0; k < 730; k++) {
    const d = new Date(d0.getTime() + k * 86400000), day = d.toISOString().slice(0, 10).replace(/-/g, '');
    const sv = (await own('select public._eye_seq($1) as j', [day])).rows[0].j;
    if (!same(sv, mirror(day))) agree = false;
    const key = sv.map((e) => e.id).join(',');
    if (seen.has(key)) dup++; seen.set(key, day);
    first.add(sv[0].id);
    let prev = places.find((p) => p.start).id;
    sv.forEach((e, i) => {
      const l = legs.find((q) => q.a === prev && q.b === e.id), pl = places.find((p) => p.id === e.id);
      if (!l || l.street_m < 350 || !pl.active) far = false;
      if (i && (e.r > sv[i - 1].r || e.r < 15 || e.r > 45)) shape = false;
      if (Number(e.t) < 8 || Number(e.t) > 60) { shape = false; odd.push(day + ' leg ' + e.k + ' ' + e.t + ' s ' + l.street_m + ' m'); }
      prev = e.id;
    });
    if (sv.length !== 12 || sv[0].r !== 45 || sv[11].r !== 15) shape = false;
  }
  ok(agree, 'the server and the JS agree on every day of 2027 and 2028');
  ok(dup === 0, 'no two days of the two years share a sequence (' + dup + ')');
  ok(far, 'every eye is 350 m or more by street from the one before, and none is a place that is switched off');
  ok(shape, 'twelve eyes a day, 45 m down to 15 m, each leg 8 to 60 s ' + odd.slice(0, 4).join('; '));
  ok(first.size >= 4, 'the first eye varies (' + first.size + ' different places over the year)');
}
// a place switched off is never an eye
{
  const id = T.eyes[2].id;
  await own('update public.eye_places set active = false where id = $1', [id]);
  const sv = (await own('select public._eye_seq($1) as j', [sday])).rows[0].j;
  ok(sv.length === 12 && !sv.some((e) => e.id === id), 'a place switched off is never an eye');
  await own('update public.eye_places set active = true where id = $1', [id]);
}

// ---- runs. A run: the ticket, the real time it took (back-dated), the finish
const start = T.start, B = (n) => ES.bounds(T.eyes.map((e) => ({ ...e, t: Number(e.t) })), start, n);
// an honest clock for n eyes: each leg in 70% of its allowed time, then caught on the next
const honest = (n0) => { const n = Math.max(0, Math.min(12, n0)); let ms = 0; for (let k = 0; k < n; k++) ms += (Number(T.eyes[k].t) * 0.7 + (k ? 2 : 0)) * 1000; return { ms: Math.round(ms), el: ms / 1000 + (n < 12 ? 2 + Number(T.eyes[n].t) + 3 + 2 : 0) }; };
async function run(n, eyes, o = {}) {
  const h = honest(eyes), dev = o.dev === undefined ? DEV(n.charCodeAt(0) % 10) : o.dev;
  const s = (await t.one(n, 'select public.start_eye($1, $2, $3) as j', [o.day === undefined ? T.day : o.day, dev, 'fp'])).j;
  if (!s.ok) return s;
  await own('update public.eye_runs set started_at = now() - make_interval(secs => $2) where id = $1', [s.run, o.el === undefined ? h.el : o.el]);
  if (o.moveTo) await own('update public.eye_runs set day = $2 where id = $1', [s.run, o.moveTo]);
  const stats = { ms: o.ms === undefined ? h.ms : o.ms, ...(o.perf ? { perf: o.perf } : {}) };
  const f = (await t.one(o.as || n, 'select public.finish_eye($1, $2, $3::jsonb) as j', [s.run, eyes, JSON.stringify(stats)])).j;
  f.run = s.run;
  return f;
}
const PERF = { avg: 21.5, p99: 48, preset: 'low', tris: 52000, calls: 64, mem: 8, cores: 4, w: 1366, h: 768 };

// the honest run
{
  const b0 = await bal('Ada');
  const f = await run('Ada', 5, { perf: PERF });
  ok(f.ok && f.eyes === 5 && f.ms === honest(5).ms && f.improved && f.rank === 1 && f.mine.eyes === 5 && f.top.length === 1 && f.next === null, 'an honest run of five eyes is taken: ' + JSON.stringify([f.eyes, f.ms, f.rank]));
  ok(f.credits === 15 && f.xp === 25 && f.earns && f.counted && f.pass_runs === 1 && f.streak === 1 && f.streak_bonus === 25 && (await bal('Ada')) === b0 + 15 + 25,
    'it pays 3 credits an eye and 5 XP an eye, and counts for the Race Pass and the streak: ' + JSON.stringify([f.credits, f.xp, f.pass_runs, f.streak_bonus]));
  const p = (await own('select * from public.eye_perf where uid = $1', [t.users.Ada])).rows;
  ok(p.length === 1 && Number(p[0].avg_ms) === 21.5 && Number(p[0].p99_ms) === 48 && p[0].preset === 'low' && p[0].tris === 52000 && p[0].cores === 4 && p[0].eyes === 5, 'its frame-rate record is kept');
  // the reused ticket
  const again = (await t.one('Ada', "select public.finish_eye($1, 5, '{}'::jsonb) as j", [f.run])).j;
  ok(!again.ok && /registered/.test(again.message), 'a ticket is used once');
  const one = await run('Bo', 1);
  ok(one.ok && one.credits === 3 && !one.counted && one.pass_runs === null && one.streak_bonus === 0, 'one eye pays its credits but is not a counted run');
  const zero = await run('Cy', 0, { el: Number(T.eyes[0].t) + 4 });
  ok(zero.ok && zero.eyes === 0 && zero.ms === 0 && zero.credits === 0 && zero.xp === 0, 'a run caught at the first wall is a run with no eye');
  const noDev = await run('Dee', 4, { dev: null });
  ok(noDev.ok && noDev.eyes === 4 && !noDev.earns && noDev.credits === 0 && !noDev.counted && noDev.xp === 20, 'a ticket that named no computer keeps its eyes and XP but earns nothing else');
}

// too many eyes for the time; the bounds are the JS mirror's
{
  const n = 8, b = B(n);
  ok(b.least > 20 && b.most > b.least * 3, n + ' eyes take ' + b.least.toFixed(1) + ' s at the very least, ' + b.most.toFixed(1) + ' s at the most');
  const tooFast = await run('Eve', n, { el: b.least - 2, ms: Math.round((b.least - 2) * 1000) });
  ok(!tooFast.ok && /don't fit the time/.test(tooFast.message), n + ' eyes in less real time than a straight line at 70 m/s needs: refused');
  const ev = (await own("select count(*)::int n, max(detail) as d from public.security_events where kind = 'eye run' and name = 'Eve'")).rows[0];
  ok(ev.n === 1 && /claimed 8 eyes/.test(ev.d), 'and it is in the security feed: ' + ev.d);
  const justOk = await run('Eve', n, { el: b.least + 1, ms: Math.round((b.least + 0.5) * 1000) });
  ok(justOk.ok, 'just over the least, it is not refused by the clock (the bound is the same on both sides)');
  await own('delete from public.eye_days where uid = $1', [t.users.Eve]);
  const early = await run('Eve', n, { ms: Math.round(b.least * 1000 - 3000) });
  ok(!early.ok, 'a clock at the last eye that is under the least: refused');
  const all = await run('Eve', 13);
  ok(!all.ok && /don't fit today/.test(all.message), 'more eyes than the day has: refused');
  const neg = await run('Eve', -1);
  ok(!neg.ok, 'fewer than none: refused');
  const junk = await t.one('Eve', 'select public.start_eye($1, $2, $3) as j', [T.day, DEV(5), 'fp']);
  const jf = (await t.one('Eve', "select public.finish_eye($1, 2, '{\"ms\": \"soon\"}'::jsonb) as j", [junk.j.run])).j;
  ok(!jf.ok && /couldn't be read/.test(jf.message), 'numbers that are not numbers: refused');
  // slowed: the run took far longer in real time than its legs allow
  const slow = await run('Eve', 3, { el: B(3).most * 2, ms: honest(3).ms });
  ok(!slow.ok && slow.slow === true, 'three eyes in twice the real time the storm allows: refused as slowed');
  ok((await own("select count(*)::int n from public.security_events where kind = 'slow motion' and name = 'Eve'")).rows[0].n === 1, 'and logged');
  const edge = await run('Eve', 3, { el: B(3).most - 0.5, ms: honest(3).ms });
  ok(edge.ok, 'just inside the most, it is taken');
  // the tie-break can't be shorter than the real clock leaves room for
  const short = await run('Eve', 3, { el: B(3).most - 0.5, ms: Math.round(B(3).least * 1000) + 10 });
  ok(short.ok && short.ms > honest(3).ms * 0.8, 'a clock claimed far shorter than the real time is put right (' + short.ms + ' ms, not ' + (Math.round(B(3).least * 1000) + 10) + ')');
  await own('delete from public.eye_days where uid = $1', [t.users.Eve]);
}

// someone else's ticket, and yesterday's
{
  const s = (await t.one('Bo', 'select public.start_eye($1, $2, $3) as j', [T.day, DEV(2), 'fp'])).j;
  const f = (await t.one('Ada', "select public.finish_eye($1, 1, '{\"ms\": 9000}'::jsonb) as j", [s.run])).j;
  ok(!f.ok && /registered/.test(f.message), 'a ticket is its player\'s own');
  const y = (await t.one('Ada', 'select public.start_eye($1, $2, $3) as j', ['20200101', DEV(1), 'fp'])).j;
  ok(!y.ok && y.error === 'day' && y.day === sday, 'asking for another day\'s storm gives no ticket and names today');
  const b0 = await bal('Ada');
  const old = await run('Ada', 3, { moveTo: '20200101' });
  ok(!old.ok && old.error === 'day' && (await bal('Ada')) === b0, 'a ticket from yesterday is refused and pays nothing');
  ok((await own("select count(*)::int n from public.eye_days where day = '20200101'")).rows[0].n === 0, 'and writes no board row');
}

// the cap on pay
{
  const b0 = await bal('Cy');
  let paid = 0;
  for (let k = 0; k < 4; k++) { const f = await run('Cy', 12); ok(f.ok, 'run ' + (k + 1) + ' of twelve eyes'); paid += f.credits; }
  const last = await run('Cy', 12);
  ok(paid === 60 && last.credits === 0 && last.credits_today === 60 && last.cap === 60, 'credits stop at the day\'s cap of 60 (' + paid + ' paid, then ' + last.credits + ')');
  const streak = (await own("select coalesce(sum(delta), 0)::int c from public.credit_events where uid = $1 and kind = 'streak'", [t.users.Cy])).rows[0].c;
  ok((await bal('Cy')) === b0 + 60 + streak && streak === 25, 'nothing beyond the cap and one streak bonus reaches the balance');
  ok((await today('Cy')).credits === 60, 'eye_today shows what the day has paid');
  ok((await own('select count(*)::int n from public.eye_perf where uid = $1', [t.users.Cy])).rows[0].n === 0, 'a run with no frame-rate record writes none');
  for (let k = 0; k < 8; k++) await run('Cy', 1, { perf: PERF });
  ok((await own('select count(*)::int n from public.eye_perf where uid = $1', [t.users.Cy])).rows[0].n === 6, 'at most six frame-rate rows a player a day');
  const wild = await run('Bo', 1, { perf: { avg: 'x', p99: 1e12, preset: '<b>ultra</b>!!', tris: -5 } });
  ok(wild.ok && (await own('select count(*)::int n from public.eye_perf where uid = $1', [t.users.Bo])).rows[0].n === 0, 'a record that can\'t be read is dropped, and the run still counts');
  const odd = await run('Bo', 1, { perf: { avg: 99999, p99: 1e12, preset: '<b>ULTRA</b>!!', tris: -5, calls: 1e9, mem: 4, cores: 2, w: 10, h: 10 } });
  const row = (await own('select * from public.eye_perf where uid = $1', [t.users.Bo])).rows[0];
  ok(odd.ok && row && Number(row.avg_ms) === 10000 && Number(row.p99_ms) === 10000 && row.preset === 'b' + 'b' && row.tris === 0 && row.calls === 1000000, 'every number in a record is bounded, and its preset is plain letters: ' + JSON.stringify([row && row.preset, row && row.tris]));
}

// the board: most eyes, then the least time; the next rival
{
  // Cy 12 eyes, Ada 5, Dee 4, Bo 1; Zed ties Ada on eyes with a shorter time
  const z = await run('Zed', 5, { ms: honest(5).ms - 4000, el: honest(5).el });
  ok(z.ok && z.rank === 2 && z.next && z.next.name === 'Cy' && z.next.eyes === 12, 'as many eyes in less time ranks above: Zed 2nd, next above is Cy');
  const b = await today('Ada');
  ok(b.top.map((r) => r.name).join(',') === 'Cy,Zed,Ada,Dee,Bo', 'the day\'s board: ' + b.top.map((r) => r.name + ' ' + r.eyes).join(', '));
  ok(b.mine.eyes === 5 && b.rank === 3 && b.next.name === 'Zed' && b.next.eyes === 5 && b.next.ms < b.mine.ms, 'a player\'s own place and the rival just above: ' + JSON.stringify(b.next));
  ok((await today('Cy')).next === null && (await today('Cy')).rank === 1, 'nobody is above the leader');
  const worse = await run('Ada', 2);
  ok(worse.ok && !worse.improved && worse.mine.eyes === 5 && worse.rank === 3, 'a worse run leaves the day\'s best as it was');
  const eve = await today('Eve');
  ok(eve.mine === null && eve.rank === null && eve.next && eve.next.name === 'Bo', 'with no run yet, the next to beat is the last on the board');
  // a banned player: off the board, and can do none of it
  await own('update public.profiles set banned = true where id = $1', [t.users.Zed]);
  const nb = await today('Ada');
  ok(!nb.top.some((r) => r.name === 'Zed') && nb.next.name === 'Cy', 'a banned player is not on the board and is nobody\'s rival');
  ok(/suspended/.test(await t.err('Zed', 'select public.eye_today()')) && /suspended/.test(await t.err('Zed', 'select public.start_eye()')) &&
    /suspended/.test(await t.err('Zed', "select public.finish_eye(gen_random_uuid(), 1, '{}'::jsonb)")), 'and can call none of it');
  await own('update public.profiles set banned = false where id = $1', [t.users.Zed]);
  // a blocked computer
  await own("insert into public.bans (kind, value, note) values ('device', $1, 'test')", [DEV(7)]);
  const blk = (await t.one('Dee', 'select public.start_eye($1, $2, $3) as j', [T.day, DEV(7), 'fp'])).j;
  ok(!blk.ok && blk.error === 'blocked', 'a blocked computer gets no ticket');
  await own("delete from public.bans where value = $1", [DEV(7)]);
  // tomorrow: a fresh board
  await own("update public.eye_days set day = '20200101'");
  const n = await today('Ada');
  ok(n.top.length === 0 && n.mine === null && n.credits === 0, 'a new day starts with an empty board and a fresh cap');
}

// ---- the driven runs (tools/sim/eye_check.js): the server takes every one of today's
{
  const f = new URL('eye_runs.json', import.meta.url);
  const runs = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).filter((r) => r.day === sday) : [];
  if (!runs.length) console.log('(no driven runs for ' + sday + ' in eye_runs.json: run `node ../sim/eye_check.js` first to send them to the SQL)');
  let k = 0;
  for (const r of runs) {
    const n = 'Drv' + (k++);
    await player(n);
    const res = await run(n, r.eyes, { el: r.el + 3, ms: r.ms, dev: DEV(k % 10) });
    ok(res.ok && res.eyes === r.eyes && res.ms === r.ms, 'the ' + r.kind + ' driver\'s run on today\'s eyes (' + r.eyes + ' eyes, ' + r.el + ' s) is taken as it is');
  }
}

// ---- limits and who may call what
{
  await player('Hal');
  await own("insert into public.eye_runs (uid, day, started_at, done) select $1, $2, now() - interval '10 minutes', true from generate_series(1, 120)", [t.users.Hal, sday]);
  const s = (await t.one('Hal', 'select public.start_eye($1, $2, $3) as j', [T.day, DEV(4), 'fp'])).j;
  ok(!s.ok && /break/.test(s.message), '120 runs in an hour is the limit');
  await own('delete from public.eye_runs where uid = $1', [t.users.Hal]);
  await own('delete from public.access_grants where uid = $1', [t.users.Hal]);
  const closed = (await own('select public._hours_on() and not public._open_at(now()) as closed')).rows[0].closed;
  const c = (await t.one('Hal', 'select public.start_eye($1, $2, $3) as j', [T.day, DEV(4), 'fp'])).j;
  ok(closed ? !c.ok : c.ok, 'outside opening hours there are no tickets (closed now: ' + closed + ')');
  await own("update public.settings set value = '{\"on\": true}' where key = 'hours'");
  await own("insert into public.settings (key, value) values ('hours', '{\"on\": true}') on conflict (key) do update set value = excluded.value");
  const hoursOn = (await own('select public._hours_on() as h, public._open_at(now()) as o')).rows[0];
  const c2 = (await t.one('Hal', 'select public.start_eye($1, $2, $3) as j', [T.day, DEV(4), 'fp'])).j;
  ok(hoursOn.h && (hoursOn.o ? c2.ok : !c2.ok && /closed/.test(c2.message)), 'with school hours on, a ticket only while the game is open (open now: ' + hoursOn.o + ')');
  await t.signIn('Hal', '13 hours');
  ok(/session expired/.test(await t.err('Hal', 'select public.eye_today()')) && /session expired/.test(await t.err('Hal', 'select public.start_eye()')) &&
    /session expired/.test(await t.err('Hal', "select public.finish_eye(gen_random_uuid(), 1, '{}'::jsonb)")), 'a sign-in that has run out can do none of it');
  ok(/permission denied/.test(await t.err(null, 'select public.eye_today()')) && /permission denied/.test(await t.err(null, 'select public.start_eye()')) &&
    /permission denied/.test(await t.err(null, "select public.finish_eye(gen_random_uuid(), 1, '{}'::jsonb)")), 'nobody signed out can call any of it');
  for (const fn of ['_eye_on(\'Ada\')', '_eye_rule(\'cap\', 60)', '_eye_h(\'20270101\', 1)', '_eye_seq(\'20270101\')', '_eye_board(\'20270101\', gen_random_uuid())']) {
    ok(/permission denied/.test(await t.err('Ada', 'select public.' + fn)) && /permission denied/.test(await t.err(null, 'select public.' + fn)), 'players can\'t call ' + fn.split('(')[0] + ' themselves');
  }
  for (const tb of ['eye_places', 'eye_legs', 'eye_runs', 'eye_days', 'eye_perf']) {
    const rd = await t.as('Ada', 'select * from public.' + tb).then((r) => r.rows.length, () => 0);
    const an = await t.as(null, 'select * from public.' + tb).then((r) => r.rows.length, () => 0);
    ok(rd === 0 && an === 0, 'nobody reads ' + tb + ' directly');
  }
  await t.err('Ada', "update public.eye_days set eyes = 99");
  await t.err('Ada', "insert into public.eye_days (day, uid, display_name, eyes) values ('" + sday + "', '" + t.users.Ada + "', 'Ada', 99)");
  await t.err('Ada', "update public.eye_places set x = 0");
  ok((await own('select count(*)::int n from public.eye_days where eyes = 99')).rows[0].n === 0 && (await own('select count(*)::int n from public.eye_places where x = 0')).rows[0].n === 0, 'nor write a board row or move a place');
  // the owner's summary
  ok(/admins only|permission denied/.test(await t.err('Ada', 'select public.admin_eye_perf()')) && /admins only/.test(await t.err(null, 'select public.admin_eye_perf()')), 'the frame-rate summary is the admin\'s');
  const a = (await t.admin('select public.admin_eye_perf() as j')).rows[0].j;
  const low = a.presets.find((p) => p.preset === 'low');
  ok(a.runs >= 7 && a.players >= 2 && low && Number(low.median_fps) === 46.5 && Number(low.median_worst_ms) === 48 && low.runs_under_30fps === 0 && a.players_under_30fps >= 1,
    'admin_eye_perf: the middle frame rate by preset ' + JSON.stringify(a.presets));
  // the pay follows the owner's settings
  await own("insert into public.settings (key, value) values ('eye_rules', '{\"eye\": 1, \"cap\": 2}') on conflict (key) do update set value = excluded.value");
  const f = await run('Bo', 6);
  ok(f.ok && f.credits === 2 && f.cap === 2, 'settings eye_rules sets the pay and the cap');
}
done();
