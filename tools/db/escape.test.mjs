// Escape, rebuilt: the day's road and board, the storm's timetable (the
// server's against the game's own, read straight out of index.html), a
// distance that fits its real time and one that doesn't (with and without
// flares and surges), the pickups a distance allows, missions paid once, the
// credits per kilometre and their daily cap, the Race Pass and the streak,
// and who may call what.
import { readFileSync } from 'fs';
import { makeDb, ok, done } from './db.mjs';
const t = await makeDb();
const own = t.owner;

// ---- the game's own numbers (the block between ESC-BEGIN and ESC-END in index.html)
const src = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const a0 = src.indexOf('/*ESC-BEGIN'), a1 = src.indexOf('/*ESC-END*/');
ok(a0 > 0 && a1 > a0, 'index.html has the Escape block');
const { ESC, EscTime } = new Function(src.slice(a0, a1) + '\nreturn { ESC, EscTime };')();

// ---- the server's timetable is the game's
{
  const days = ['20261201', '20270104', '20270105', '20270106', '20270107', '20270315', '20271231', '20280229'];
  let worst = 0, n = 0, worstWhen = 0;
  for (const day of days) {
    const seed = EscTime.seedOf(day);
    const sv = (await own('select public._esc_seed($1)::float8 as s, public._esc_off(public._esc_seed($1)) as o', [day])).rows[0];
    ok(Number(sv.s) === seed && sv.o === EscTime.off(seed), 'day ' + day + ': the same seed and first region on both sides');
    const hs = (await own('select array_agg(public._esc_h($1, k)::float8 order by k) as h from generate_series(0, 110) k', [seed])).rows[0].h;
    ok(hs.every((v, k) => Number(v) === EscTime.h(seed, k)), 'day ' + day + ': the same numbers drawn from the seed');
    for (const flares of [0, 1, 3, 6]) {
      const r = (await own('select array_agg(public._esc_storm($1, k * 0.25, $2) order by k) as s from generate_series(0, 1400) k', [seed, flares])).rows[0].s;
      r.forEach((v, k) => { worst = Math.max(worst, Math.abs(Number(v) - EscTime.storm(seed, k * 0.25, flares))); n++; });
    }
    for (const m of [0, 700, 2900, 6400, 12000, 20000]) {
      for (const flares of [0, 2]) {
        const w = Number((await own('select public._esc_when($1, $2, $3) as w', [seed, m, flares])).rows[0].w);
        worstWhen = Math.max(worstWhen, Math.abs(w - EscTime.when(seed, m, flares)));
      }
    }
    // (the storm only moves forward, and a surge is a real lunge)
    const g = EscTime.sched(seed);
    ok(g[0].at >= 40 && g[0].at <= 52 && g.every((x, k) => x.gain >= 60 && x.gain <= 110 && (!k || (x.at - g[k - 1].at >= 26 && x.at - g[k - 1].at <= 38))),
      'day ' + day + ': the first surge 40 to 52 s in, then one every 26 to 38 s, 60 to 110 m each');
    const before = EscTime.storm(seed, g[1].at, 0), after = EscTime.storm(seed, g[1].at + ESC.surge.dur, 0);
    const plain = EscTime.base(g[1].at + ESC.surge.dur) - EscTime.base(g[1].at);
    ok(Math.abs(after - before - plain - g[1].gain) < 1e-6, 'day ' + day + ': the second surge puts the storm ' + g[1].gain + ' m further on in ' + ESC.surge.dur + ' s');
  }
  ok(worst < 1e-6, 'the storm is in the same place on the server and in the game at ' + n + ' moments (worst ' + worst.toExponential(2) + ' m)');
  ok(worstWhen < 1e-5, 'and gets to a distance at the same time (worst ' + worstWhen.toExponential(2) + ' s)');
  ok(Math.abs(EscTime.storm(20261201 * 7 + 77003, 100, 2) - (EscTime.storm(20261201 * 7 + 77003, 100, 0) - 2 * ESC.flare)) < 1e-9 && ESC.flare === 150, 'a flare is 150 m');
  let same = true;
  for (const kind of ['refill', 'flare', 'shield']) {
    const r = (await own('select array_agg(public._esc_slots($1, m) order by m) as s from generate_series(0, 25000, 50) m', [kind])).rows[0].s;
    r.forEach((v, k) => { if (v !== EscTime.slots(kind, k * 50)) same = false; });
  }
  ok(same, 'the pickups a distance allows are the same on both sides');
  ok(EscTime.slots('refill', 0) === 0 && EscTime.slots('refill', 450) === 1 && EscTime.slots('flare', 999) === 0 && EscTime.slots('flare', 1000) === 1 && EscTime.slots('shield', 2100) === 1,
    'none before the first slot comes within reach');
}

// ---- players
await own("insert into public.access_codes (code, label, expires_at) values ('OPENOPEN', 'tests', now() + interval '1 day')");
async function player(n) { await t.mkUser(n); await t.one(n, "select public.redeem_access('OPENOPEN') as j"); }
const DEV = (k) => String(k).repeat(32).slice(0, 32);
const bal = async (n) => Number((await own('select public._balance($1) as b', [t.users[n]])).rows[0].b);
const paid = async (n, kind) => Number((await own('select coalesce(sum(delta), 0)::int as c from public.credit_events where uid = $1 and kind = $2', [t.users[n], kind])).rows[0].c);
const garage = async (n) => (await own('select * from public.garage where uid = $1', [t.users[n]])).rows[0] || {};
const today = async (n) => (await t.one(n, 'select public.escape_today() as j')).j;
// a run: the ticket, the real time it took (null: as long as the storm takes to get there), the finish
async function run(n, meters, realSecs, stats, o = {}) {
  const dev = o.dev === undefined ? DEV(n.charCodeAt(0) % 10) : o.dev;
  const s = (await t.one(n, 'select public.start_escape($1, $2, $3) as j', [o.day === undefined ? T.day : o.day, dev, 'fp'])).j;
  if (!s.ok) return s;
  await own('update public.escape_runs set started_at = now() - make_interval(secs => $2) where id = $1', [s.run, realSecs === null ? EscTime.when(seed, meters, (stats && stats.flares) | 0) : realSecs]);
  if (o.moveTo) await own('update public.escape_runs set day = $2 where id = $1', [s.run, o.moveTo]);
  return (await t.one(n, 'select public.finish_escape($1, $2, $3::jsonb) as j', [s.run, meters, stats === undefined ? null : JSON.stringify(stats)])).j;
}
// the longest real time the server takes for a distance (the storm 400 m past it, then 3% and 1 s, then 3 s)
const limit = (seed, m, flares) => { const ts = EscTime.when(seed, m + 400, flares); return ts * 1.03 + 1 + 3; };

await player('Ada'); await player('Bo');
const T = await today('Ada');
const seed = Number(T.seed), off = T.off;
const sday = (await own('select public._daily_today() as d')).rows[0].d;
ok(T.day === sday && seed === EscTime.seedOf(sday) && off === EscTime.off(seed), 'escape_today names the server\'s day (Pacific) and its seed ' + T.day);
ok(T.missions.length === 3 && T.missions.every((m) => m.done === false && m.pay > 0) && T.top.length === 0 && T.mine === null && T.credits === 0 && T.cap === 60 && T.km === 3,
  'three missions, an empty board, nothing paid yet ' + JSON.stringify(T.missions));
ok(T.missions[0].k === 'reach' && ['refills', 'flares', 'shields'].includes(T.missions[1].k) && T.missions[2].k === 'clean' && [off, (off + 1) % 4].includes(T.missions[2].n),
  'a distance, a pickup goal, and one of the first two regions to cross cleanly');
ok(JSON.stringify((await today('Bo')).missions) === JSON.stringify(T.missions), 'the same missions for everyone');

// ---- the day's road
{
  const wrong = (await t.one('Ada', "select public.start_escape('20200101', $1, 'fp') as j", [DEV(1)])).j;
  ok(!wrong.ok && wrong.error === 'day' && wrong.day === sday, 'a ticket for another day\'s road is refused, and names today');
  const s = (await t.one('Ada', 'select public.start_escape($1, $2, $3) as j', [T.day, DEV(1), 'fp'])).j;
  const row = (await own('select * from public.escape_runs where id = $1', [s.run])).rows[0];
  ok(s.ok && s.day === sday && Number(s.seed) === seed && row.day === sday && row.device_id === DEV(1), 'the ticket records the day it belongs to');
  const s2 = (await t.one('Ada', 'select public.start_escape($1, $2, $3) as j', [T.day, DEV(1), 'fp'])).j;
  ok(!(await t.one('Ada', "select public.finish_escape($1, 500, '{}'::jsonb) as j", [s.run])).j.ok, 'one run at a time: a new ticket ends the one before');
  await own("update public.escape_runs set started_at = now() - interval '30 seconds' where id = $1", [s2.run]);
  const f = (await t.one('Ada', "select public.finish_escape($1, 900, '{}'::jsonb) as j", [s2.run])).j;
  ok(f.ok && f.day === sday && f.best === 900 && f.day_best === 900 && f.improved && f.day_improved && f.xp === 9, 'a short run counts ' + JSON.stringify(f));
  ok(!(await t.one('Ada', "select public.finish_escape($1, 900, '{}'::jsonb) as j", [s2.run])).j.ok, 'and only once');
  ok(f.credits === 0 && f.counted === false && !(await garage('Ada')).pass_runs, 'under a kilometre: no credits, nothing for the Race Pass');
}

// ---- a distance against the real time it took
{
  ok(!(await run('Ada', 5000, 10)).ok, '5 km in 10 seconds is refused');
  ok(!(await run('Ada', 26000, 600)).ok, 'further than any road goes is refused');
  ok(!(await run('Ada', -5, 60)).ok && !(await run('Ada', null, 60)).ok, 'a distance has to be a number, not below nought');
  ok((await run('Ada', 2500, 60)).ok, '2 500 m in a minute fits');
  const L = limit(seed, 4000, 0);
  ok((await run('Ada', 4000, L - 1.5)).ok, '4 000 m after ' + (L - 1.5).toFixed(1) + ' s (just as long as the storm allows) counts');
  const slow = await run('Ada', 4000, L + 1.5);
  ok(!slow.ok && slow.slow === true, 'but not after ' + (L + 1.5).toFixed(1) + ' s: the game was running slow');
  const slower = await run('Ada', 4000, 600);
  ok(!slower.ok && slower.slow, 'nor after ten minutes');
  const ev = (await own("select count(*)::int n, max(detail) as d from public.security_events where kind = 'slow motion' and name = 'Ada'")).rows[0];
  ok(ev.n === 1 && /Escape run/.test(ev.d) && /x speed/.test(ev.d), 'and the security feed says so: ' + ev.d);
  // flares push the storm back, so they buy real time; but only as many as the road had by then
  const L2 = limit(seed, 4000, 2);
  ok(L2 - L > 1.5 && EscTime.slots('flare', 4000) === 2, 'two flares by 4 km are worth ' + (L2 - L).toFixed(1) + ' s');
  ok((await run('Ada', 4000, L2 - 1, { flares: 2 })).ok, 'with its two flares the same run may take that much longer');
  ok(!(await run('Ada', 4000, L2 - 1, { flares: 1 })).ok && !(await run('Ada', 4000, L2 - 1)).ok, 'without them it may not');
  const many = await run('Ada', 4000, 70, { flares: 3 });
  ok(!many.ok && /pickups/.test(many.message), 'three flares by 4 km is more than the road has: refused');
  // surges bring the storm on sooner than the plain timetable (what the server knew before)
  const m9 = 9000, plain = (-10.4 + Math.sqrt(108.16 + 1.14 * (m9 + 700))) / 0.57, plainL = plain * 1.03 + 1 + 3, L9 = limit(seed, m9, 0);
  ok(plainL - L9 > 2, 'by 9 km the surges have the storm there ' + (plainL - L9).toFixed(1) + ' s sooner');
  ok(!(await run('Ada', m9, plainL - 1)).ok, 'so a time the plain timetable allowed is now refused');
  ok((await run('Ada', m9, L9 - 1)).ok, 'and what the surges allow still counts');
  ok(!(await run('Ada', 3000, 3000)).ok, 'a run can\'t last longer than half an hour');
}

// ---- what a run reports
{
  ok(!(await run('Bo', 3000, 70, { refills: 4 })).ok, 'four refills by 3 km: refused (three slots)');
  ok((await run('Bo', 3000, 70, { refills: 3, flares: 1, shields: 1 })).ok, 'three refills, a flare and a shield by 3 km fit');
  ok(!(await run('Bo', 3000, 70, { refills: -1 })).ok && !(await run('Bo', 3000, 70, { shields: 2 })).ok && !(await run('Bo', 3000, 70, { clean: 70000 })).ok, 'nothing below nought or out of range');
  const bad = await run('Bo', 3000, 70, { refills: 'lots' }), half = await run('Bo', 3000, 70, { flares: 1.5 });
  ok(!bad.ok && /read/.test(bad.message) && !half.ok, 'words or fractions where a whole number belongs: refused');
}

// ---- missions: each paid once a day, only on what the run can have done
await player('Mia');
{
  const M = (await today('Mia')).missions;
  const reach = M[0].n, pick = M[1], cleanKind = M[2].n;
  const ci = [0, 1].find((i) => (i + off) % 4 === cleanKind);
  // short of everything
  const b0 = await bal('Mia'), p0 = await paid('Mia', 'escape_mission');
  let f = await run('Mia', 1200, null, { refills: 1 });
  ok(f.ok && f.mission_credits === 0 && f.missions.every((m) => !m.done), 'a run short of every mission pays none of them');
  // a claim the distance can't back: the region's end not reached
  f = await run('Mia', (ci + 1) * 1500 - 100, null, { clean: 1 << ci });
  ok(f.ok && !f.missions[2].done, 'a region counts as crossed only when its end was reached');
  // the wrong region
  f = await run('Mia', 3100, null, { clean: 1 << (1 - ci) });
  ok(f.ok && !f.missions[2].done, 'and it has to be the region the mission names');
  f = await run('Mia', (ci + 1) * 1500 + 20, null, { clean: 1 << ci });
  ok(f.ok && f.missions[2].done && f.missions[2].now && f.mission_credits >= 40, 'crossing it cleanly pays the mission: +' + f.mission_credits);
  const need = { refills: [0, 700, 1800, 2900, 4000], flares: [0, 1250, 3450], shields: [0, 2350] }[pick.k][pick.n];
  const far = Math.max(reach, need, 3200);
  f = await run('Mia', far, null, { [pick.k]: pick.n });
  ok(f.ok && f.missions[0].done && f.missions[1].done && f.missions[2].done && !f.missions[2].now, 'the distance and the pickups pay theirs; the one already paid is not paid again');
  ok((await paid('Mia', 'escape_mission')) - p0 === 100, 'all three: 100 credits');
  f = await run('Mia', far, null, { [pick.k]: pick.n, clean: 3 });
  ok(f.ok && f.mission_credits === 0 && f.missions.every((m) => m.done && !m.now) && (await paid('Mia', 'escape_mission')) - p0 === 100, 'doing them again the same day pays nothing more');
  ok((await own("select count(*)::int n from public.credit_events where uid = $1 and kind = 'escape_mission'", [t.users.Mia])).rows[0].n === 3, 'one payment a mission');
  ok((await today('Mia')).missions.every((m) => m.done), 'and escape_today shows them done');
  ok((await bal('Mia')) > b0, 'the balance went up');
}

// ---- credits per kilometre, capped per day
await player('Kim');
{
  let f = await run('Kim', 4200, 95, {});
  ok(f.ok && f.credits === 12 && f.credits_today === 12 && f.cap === 60 && f.earns, '4.2 km pays 3 credits a full kilometre: ' + f.credits);
  ok(f.xp === 42, 'and 1 XP a 100 m');
  f = await run('Kim', 6000, 125, {});
  ok(f.ok && f.xp === 60 && f.credits === 18, 'XP is no longer capped at 5 km (60 for 6 km)');
  for (let k = 0; k < 2; k++) f = await run('Kim', 6000, 125, {});
  ok(f.credits === 12 && f.credits_today === 60, 'the last credits up to the cap: ' + f.credits);
  f = await run('Kim', 6000, 125, {});
  ok(f.ok && f.credits === 0 && f.credits_today === 60 && (await paid('Kim', 'escape')) === 60, 'past the day\'s cap a run pays no more (60 in all)');
  ok((await today('Kim')).credits === 60, 'escape_today shows what the day has paid');
  // the owner's switch
  await own(`insert into public.settings (key, value) values ('escape_rules', '{"km": 5, "cap": 75}') on conflict (key) do update set value = excluded.value`);
  f = await run('Kim', 6000, 125, {});
  ok(f.credits === 15 && f.cap === 75, 'settings escape_rules changes the rate and the cap');
  await own("delete from public.settings where key = 'escape_rules'");
}

// ---- the Race Pass and the streak
await player('Pat');
{
  let f = await run('Pat', 950, 35, {});
  ok(f.ok && !f.counted && !(await garage('Pat')).pass_runs && !f.streak_bonus, 'a run under 1 km counts for neither');
  f = await run('Pat', 1500, 45, {});
  const g = await garage('Pat');
  ok(f.ok && f.counted && f.pass_runs === 1 && g.pass_runs === 1, 'a run of 1 km or more is one finish on the Race Pass');
  ok(f.streak === 1 && f.streak_bonus === 25 && g.streak === 1 && g.streak_day === sday && (await paid('Pat', 'streak')) === 25, 'and keeps the daily streak (25 credits, the first day)');
  f = await run('Pat', 1500, 45, {});
  ok(f.pass_runs === 2 && f.streak_bonus === 0 && (await paid('Pat', 'streak')) === 25, 'the streak pays once a day; the pass counts each run');
  // a season run the same day does not pay the streak again
  const s = (await t.one('Pat', "select public.start_run('s4c1', $1, 'fp', false) as j", [DEV(7)])).j;
  await own("update public.runs set started_at = now() - interval '20 seconds' where id = $1", [s.run]);
  const fr = (await t.one('Pat', 'select public.finish_run($1, 20000, 100, false) as j', [s.run])).j;
  ok(fr.ok && fr.streak_bonus === 0 && fr.pass_runs === 3 && (await paid('Pat', 'streak')) === 25, 'a season finish the same day shares the pass and the streak');
}

// ---- a ticket that names no computer (an older copy of the game) earns nothing but its XP and distance
await player('Old');
{
  const s = (await t.one('Old', 'select public.start_escape() as j')).j;
  await own("update public.escape_runs set started_at = now() - interval '100 seconds' where id = $1", [s.run]);
  const f = (await t.one('Old', 'select public.finish_escape($1, 4200) as j', [s.run])).j;
  ok(f.ok && f.best === 4200 && f.xp === 42 && f.credits === 0 && f.mission_credits === 0 && !f.counted && !f.earns && (await bal('Old')) === 0,
    'the old way of calling still saves the distance and XP, and pays nothing else');
  const f2 = await run('Old', 4200, 100, {}, { dev: 'not-a-device' });
  ok(f2.ok && f2.credits === 0 && !f2.earns, 'a made-up computer name earns nothing either');
  await own("insert into public.bans (kind, value, note) values ('device', $1, 'test')", [DEV(9)]);
  const blocked = await run('Old', 4200, 100, {}, { dev: DEV(9) });
  ok(!blocked.ok && blocked.error === 'blocked', 'a blocked computer gets no ticket');
}

// ---- the boards: today's beside the all-time best
{
  await player('Zed');
  await run('Zed', 5000, 110, {});
  const b = await today('Ada');
  ok(b.top[0].name === 'Ada' && b.top[0].m === 9000 && b.mine === 9000 && b.rank === 1 && b.best === 9000, 'the day\'s board, farthest first ' + JSON.stringify(b.top.map((r) => [r.name, r.m])));
  ok(b.top.length === 7 && b.top.every((r, k) => !k || r.m <= b.top[k - 1].m) && b.top.some((r) => r.name === 'Zed' && r.m === 5000), 'everyone who drove today is on it');
  const z = await today('Zed');
  ok(z.mine === 5000 && z.rank === 3, 'a player\'s own place ' + z.rank);
  await own('update public.profiles set banned = true where id = $1', [t.users.Zed]);
  ok(!(await today('Ada')).top.some((r) => r.name === 'Zed'), 'a banned player is not listed');
  await own('update public.profiles set banned = false where id = $1', [t.users.Zed]);
  const old = (await t.one('Ada', 'select public.escape_board() as j')).j;
  ok(old.top[0].name === 'Ada' && old.mine === 9000 && old.rank === 1, 'the all-time board still answers as it did');
  // tomorrow: yesterday's rows are another day's
  await own("update public.escape_days set day = '20200101'");
  const n = await today('Ada');
  ok(n.top.length === 0 && n.mine === null && n.rank === 1 && n.credits === 0 && n.missions.every((m) => !m.done), 'a new day starts with a fresh board, missions and cap');
  ok(n.best === 9000 && n.all[0].name === 'Ada' && n.all[0].m === 9000, 'beside the all-time best, which stays');
  const f = await run('Kim', 2000, 60, {});
  ok(f.ok && f.credits === 6 && f.day_improved && f.rank === 1 && !f.improved && f.best === 6000, 'and pays again: ' + JSON.stringify([f.credits, f.day_best, f.best]));
  // a run begun before midnight belongs to the road it was driven on
  const y = await run('Kim', 2600, 70, {}, { moveTo: '20200101' });
  ok(y.ok && y.day === '20200101' && (await today('Kim')).mine === 2000, 'a ticket keeps its own day: yesterday\'s run goes on yesterday\'s board');
}

// ---- limits and who may call what
{
  await player('Hal');
  await own("insert into public.escape_runs (uid, started_at, done) select $1, now() - interval '10 minutes', true from generate_series(1, 300)", [t.users.Hal]);
  const s = (await t.one('Hal', 'select public.start_escape($1, $2, $3) as j', [T.day, DEV(4), 'fp'])).j;
  ok(!s.ok && /break/.test(s.message), '300 runs in an hour is the limit');
  await own('delete from public.access_grants where uid = $1', [t.users.Hal]);
  await own("delete from public.escape_runs where uid = $1", [t.users.Hal]);
  const closed = (await own('select public._hours_on() and not public._open_at(now()) as closed')).rows[0].closed;
  const c = (await t.one('Hal', 'select public.start_escape($1, $2, $3) as j', [T.day, DEV(4), 'fp'])).j;
  ok(closed ? !c.ok : c.ok, 'outside opening hours there are no tickets (closed now: ' + closed + ')');
  await t.signIn('Hal', '13 hours');
  ok(/session expired/.test(await t.err('Hal', 'select public.escape_today()')) && /session expired/.test(await t.err('Hal', 'select public.start_escape()')) &&
    /session expired/.test(await t.err('Hal', "select public.finish_escape(gen_random_uuid(), 100, '{}'::jsonb)")), 'a sign-in that has run out can do none of it');
  ok(/permission denied/.test(await t.err(null, 'select public.escape_today()')) && /permission denied/.test(await t.err(null, 'select public.start_escape()')), 'nobody signed out can call any of it');
  for (const fn of ['_esc_storm(1, 1, 0)', '_esc_when(1, 1, 0)', '_esc_seed(\'20270101\')', '_esc_h(1, 1)', '_esc_off(1)', '_esc_slots(\'flare\', 1000)', '_esc_missions(\'20270101\')', '_esc_rule(\'cap\', 60)']) {
    ok(/permission denied/.test(await t.err('Ada', 'select public.' + fn)), 'players can\'t call ' + fn.split('(')[0] + ' themselves');
  }
  ok(/permission denied|row-level/.test((await t.err('Ada', "update public.escape_days set credits = 0, best_m = 99999")) || '') ||
    (await own("select count(*)::int n from public.escape_days where best_m = 99999")).rows[0].n === 0, 'nor write their own day');
  const rd = await t.as('Ada', 'select * from public.escape_days').then((r) => r.rows.length, () => 0);
  ok(rd === 0, 'nor read the table directly');
  // someone else's ticket
  const sb = (await t.one('Bo', 'select public.start_escape($1, $2, $3) as j', [T.day, DEV(2), 'fp'])).j;
  ok(!(await t.one('Ada', "select public.finish_escape($1, 100, '{}'::jsonb) as j", [sb.run])).j.ok, 'a ticket is its player\'s own');
}
done();
