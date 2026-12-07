// Season maps served by the database and opening by the clock, and medals.
// 1. A season's maps live in season_maps: a closed one leaks no name or
//    layout and takes no run or time, it opens at its minute by itself, the
//    admin's preview sees everything, and only the owner sets the dates.
// 2. Medals: a best earns every tier it reaches, each paid once; the hidden
//    top tier stays hidden; stars add up; a medal goes when its time goes.
// Needs recs.json (cd ../sim && node recs.js > ../db/recs.json): the test
// driver's recordings stand in for players' runs, as in the older suites.
import { readFileSync } from 'fs';
import { makeDb, ok, done } from './db.mjs';
const t = await makeDb();
const own = (sql, p) => t.owner(sql, p);
const recs = JSON.parse(readFileSync(new URL('./recs.json', import.meta.url), 'utf8'));
const rec = (id) => recs.filter((r) => r.id === id && !r.dnf).sort((a, b) => a.ms - b.ms);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await own("insert into public.access_codes (code, label, expires_at) values ('OPENOPEN', 'tests', now() + interval '1 day')");
async function player(n) { await t.mkUser(n); await t.one(n, "select public.redeem_access('OPENOPEN') as j"); }
const DEV = {}; let devN = 500;
const dev = (n) => DEV[n] || (DEV[n] = (devN++).toString(16).padStart(32, '0'));
// the same run on a line dx metres to the side (another driver), and the same run after waiting k samples at the start (a slower time)
const shift = (samples, dx) => (dx ? samples.split(',').map((v, i) => (i % 8 === 0 ? (Number(v) + dx).toFixed(2) : v)).join(',') : samples);
const pad = (samples, k) => { const a = samples.split(','); let out = []; for (let i = 0; i < k; i++) out = out.concat(a.slice(0, 8)); return out.concat(a).join(','); };
// a whole run as the game makes it: ticket, finish, best
async function drive(n, course, samples, ms) {
  const s = (await t.one(n, "select public.start_run($1, $2, 'fp', false) as j", [course, dev(n)])).j;
  if (!s.ok) return { s };
  await own('update public.runs set started_at = now() - make_interval(secs => $2) where id = $1', [s.run, ms / 1000]);
  const f = (await t.one(n, 'select public.finish_run($1, $2, 100, false) as j', [s.run, ms])).j;
  if (!f.ok) return { s, f };
  const b = (await t.one(n, 'select public.submit_best($1, $2, $3, 2::smallint, $4) as j', [course, ms, samples, s.run])).j;
  return { s, f, b };
}
const medalPay = async (n) => (await own("select coalesce(sum(delta), 0)::int as v from public.credit_events where uid = $1 and kind in ('medal', 'medal_back')", [t.users[n]])).rows[0].v;
const medalRows = async (n, course) => (await own('select tier from public.medals where uid = $1 and course_id = $2 order by tier', [t.users[n], course])).rows.map((r) => r.tier).join();
const bal = async (n) => (await own('select public._balance($1) as b', [t.users[n]])).rows[0].b;
const maps = async (n, arg = '', hdr) => (await t.one(n, 'select public.season_maps(' + arg + ') as j', [], hdr)).j;
const mine = async (n) => (await t.one(n, 'select public.my_medals() as j')).j;
const seasonMaps = async () => (await own('select public._season_maps() as a')).rows[0].a;

for (const n of ['Zed', 'Ann', 'Bob', 'Cyd', 'Dee']) await player(n);
const S1 = rec('s5c1'), S2 = rec('s5c2'), S5 = rec('s5c5');                     // three recordings a map, fastest first
const ref1 = (await own("select ref_ms from public.course_rules where course_id = 's5c1'")).rows[0].ref_ms;
const ref2 = (await own("select ref_ms from public.course_rules where course_id = 's5c2'")).rows[0].ref_ms;
const pct = (ref, p) => Math.round(ref * p / 100);

// ==================================================== nothing changes for today's game
ok((await seasonMaps()).join() === Array.from({ length: 16 }, (_, k) => 's5c' + (k + 1)).join(), 'with no rows in season_maps, the season\'s maps are the ones they were');
let v = await maps('Zed');
ok(v.season === 4 && v.maps.length === 0 && v.preview === false, 'and season_maps() is an empty Season 4: ' + JSON.stringify(v));
let d = await drive('Zed', 's5c1', S1[2].samples, S1[2].ms);
ok(d.f.ok && d.f.credited && d.b.improved === true, 'a run on a map with no row there goes exactly as before: ' + JSON.stringify(d.b));
ok(Array.isArray(d.b.medals) && d.b.medals.length === 0 && d.b.medal_credits === 0, 'a map without target times gives no medals');
// the owner switches medals on for a live map: times already on the board earn theirs at once
let set = (await own("select * from public.set_medal_times('s5c1')")).rows;
ok(set.length === 1 && set[0].bronze === pct(ref1, 135) && set[0].silver === pct(ref1, 115) && set[0].gold === pct(ref1, 104) && set[0].ace === pct(ref1, 98),
  'set_medal_times: 135/115/104/98% of the test driver\'s time ' + JSON.stringify(set[0]));
ok(set[0].medals_given === 2 && await medalRows('Zed', 's5c1') === '1,2' && await medalPay('Zed') === 150,
  'a time already there (' + S1[2].ms + ' ms: silver) gets its bronze and silver, paid 150');

// ==================================================== next season's maps are loaded while this one runs
await own(`insert into public.course_rules (course_id, sx, sy, sz, fx, fy, fz, gate_r, floor_ms, ref_ms, len_m, cps, bots)
  select 's6c' || substr(course_id, 4), sx, sy, sz, fx, fy, fz, gate_r, floor_ms, ref_ms, len_m, cps, bots
  from public.course_rules where course_id ~ '^s5c[0-9]+$'`);
await own(`insert into public.season_maps (id, season, section, pos, name, data)
  select 's6c' || k, 5, (k - 1) / 4, (k - 1) % 4, 'Great Road ' || k,
         jsonb_build_object('w', 14, 'steps', jsonb_build_array('S', 'T', k), 'look', 4, 'blurb', 'SECRET-LAYOUT-' || k)
  from generate_series(1, 16) k`);
v = await maps('Ann');
ok(v.season === 4 && v.maps.length === 0 && !/s6c|SECRET|Great Road/.test(JSON.stringify(v)), 'players are told nothing of a season that hasn\'t begun: ' + JSON.stringify(v));
v = await maps('Ann', '5');
ok(v.season === 4 && v.maps.length === 0, 'asking for it by number makes no difference');
d = await drive('Ann', 's6c1', S1[0].samples, S1[0].ms);
ok(d.s.ok === false && d.s.error === 'unopened' && /isn.t open yet/.test(d.s.message), 'its maps take no runs: ' + JSON.stringify(d.s));
ok((await seasonMaps())[0] === 's5c1', 'and the Podium Pass still pays on the season that is running');
// the table itself: closed to players and to anyone signed out
ok((await t.as('Ann', 'select * from public.season_maps')).rows.length === 0, 'a player reading the table gets no rows');
ok((await t.as(null, 'select * from public.season_maps')).rows.length === 0, 'nor does anyone signed out');
ok(/row-level security/.test(await t.err('Ann', "insert into public.season_maps (id, season, section, pos) values ('s6z1', 5, 3, 9)") || ''), 'a player can\'t add a map');
await t.as('Ann', "update public.season_maps set opens_at = now() - interval '1 day' where true");
await t.as('Ann', 'delete from public.season_maps where true');
ok((await own('select count(*)::int n, count(opens_at)::int o from public.season_maps')).rows[0].n === 16
  && (await own('select count(opens_at)::int o from public.season_maps')).rows[0].o === 0, 'or open one early, or delete one');
ok((await t.as('Ann', "select ace_ms from public.course_rules where course_id = 's5c1'")).rows.length === 0, 'the target times aren\'t readable either (course_rules)');
// the admin's preview
v = (await t.admin('select public.season_maps(5) as j')).rows[0].j;
ok(v.season === 5 && v.preview === true && v.maps.length === 16 && v.maps.every((m) => m.open === false && m.opens_at === null && m.name && m.data && /^SECRET-LAYOUT-/.test(m.data.blurb)),
  'the admin preview sees all 16, whole, before any date is set');
ok(v.maps.map((m) => m.id).join() === Array.from({ length: 16 }, (_, k) => 's6c' + (k + 1)).join() && v.maps[5].section === 1 && v.maps[5].pos === 1, 'in order, by section and place');
const tok = (await t.as(null, "select public.admin_login('testadmin', 'test only password 1') as j")).rows[0].j.token;
v = await maps('Ann', '5', { token: tok });
ok(v.preview === true && v.maps.length === 16 && v.maps[15].data.blurb === 'SECRET-LAYOUT-16', 'so does the game with the admin\'s token (the private preview)');
v = await maps('Ann', '5', { token: 'f'.repeat(64) });
ok(v.preview === false && v.maps.length === 0, 'a made-up token is no token');
ok(/not signed in/.test(await t.err(null, 'select public.season_maps()') || ''), 'signed out and without a token: refused');

// ==================================================== the owner sets the opening days
for (const [who, hdr] of [['Ann', {}], [null, {}], [null, { token: tok }]]) {
  const e = await t.err(who, "select * from public.set_season_opening(5, date '2020-01-06')", [], hdr);
  ok(/permission denied/.test(e || ''), 'set_season_opening is refused for ' + (who || (hdr.token ? 'the admin page' : 'anon')) + ': ' + e);
}
ok((await own('select count(opens_at)::int o from public.season_maps')).rows[0].o === 0, 'so nothing opened');
const opens = async () => (await own(`select section, count(*)::int n, min(to_char(opens_at at time zone 'UTC', 'Dy YYYY-MM-DD HH24:MI')) a,
  max(to_char(opens_at at time zone 'UTC', 'Dy YYYY-MM-DD HH24:MI')) b from public.season_maps where season = 5 group by section order by section`)).rows;
// 2027-01-07 is a Thursday: Thu, Fri, then over the weekend to Mon, Tue (8:30 PST = 16:30 UTC)
let so = (await own("select * from public.set_season_opening(5, date '2027-01-07')")).rows;
ok(so.length === 4 && so.every((r) => r.map_count === 4) && so.map((r) => r.opens_pacific).join('|') === 'Thu 2027-01-07 08:30|Fri 2027-01-08 08:30|Mon 2027-01-11 08:30|Tue 2027-01-12 08:30',
  'a section a school day, skipping the weekend: ' + so.map((r) => r.opens_pacific).join(' | '));
let o = await opens();
ok(o.map((r) => r.a).join('|') === 'Thu 2027-01-07 16:30|Fri 2027-01-08 16:30|Mon 2027-01-11 16:30|Tue 2027-01-12 16:30' && o.every((r) => r.a === r.b && r.n === 4),
  'at 8:30 Pacific, every map of a section together: ' + o.map((r) => r.a).join(' | '));
await own("select * from public.set_season_opening(5, date '2027-06-04')");      // a Friday in summer: Fri, Mon, Tue, Wed at 8:30 PDT = 15:30 UTC
o = await opens();
ok(o.map((r) => r.a).join('|') === 'Fri 2027-06-04 15:30|Mon 2027-06-07 15:30|Tue 2027-06-08 15:30|Wed 2027-06-09 15:30', 'daylight saving time is followed: ' + o.map((r) => r.a).join(' | '));
let e = null; try { await own("select * from public.set_season_opening(5, date '2027-01-09')"); } catch (x) { e = x.message; }
ok(/Saturday/.test(e || '') && (await opens())[0].a === 'Fri 2027-06-04 15:30', 'a Saturday is refused and changes nothing: ' + e);
e = null; try { await own("select * from public.set_season_opening(9, date '2027-01-07')"); } catch (x) { e = x.message; }
ok(/no maps/.test(e || ''), 'so is a season with no maps: ' + e);
// a date in the past would begin the season this minute (and close the one running): refused, nothing opens
e = null; try { await own("select * from public.set_season_opening(5, date '2026-11-02')"); } catch (x) { e = x.message; }
ok(/already passed/.test(e || '') && (await drive('Ann', 's6c1', S1[0].samples, S1[0].ms)).s.error === 'unopened' && (await maps('Ann')).maps.length === 0, 'a date that has passed is refused for a season that hasn\'t begun: ' + e);
so = (await own('select * from public.set_season_opening(5, null)')).rows;
ok(so.every((r) => /closed/.test(r.opens_pacific)) && (await own('select count(opens_at)::int o from public.season_maps')).rows[0].o === 0, 'a null date takes the dates away again');

// ==================================================== Season 4 closes: Season 5 is the season
await own("select public.close_season('Season 4', array[" + Array.from({ length: 16 }, (_, k) => "'s5c" + (k + 1) + "'").join() + '])');
ok((await own('select public._season_now() as s')).rows[0].s === 5, 'closing Season 4 makes 5 the season now running');
ok((await seasonMaps()).length === 0, 'with no date set none of its maps counts yet');
await own("update public.season_maps set opens_at = now() - interval '1 hour' where season = 5 and section = 0");
await own("update public.season_maps set opens_at = now() + interval '1 day' where season = 5 and section = 1");
await own("update public.season_maps set opens_at = now() + interval '2 days' where season = 5 and section = 2");
// (section 3 has no date yet)
v = await maps('Ann');
const openOnes = v.maps.filter((m) => m.open), shut = v.maps.filter((m) => !m.open);
ok(v.season === 5 && v.maps.length === 16 && openOnes.map((m) => m.id).join() === 's6c1,s6c2,s6c3,s6c4', 'the game gets all 16, four of them open');
ok(openOnes.every((m) => m.name === 'Great Road ' + m.id.slice(3) && m.data.blurb === 'SECRET-LAYOUT-' + m.id.slice(3) && m.data.steps.length === 3), 'an open map comes whole: ' + JSON.stringify(openOnes[0]));
ok(shut.length === 12 && shut.every((m) => Object.keys(m).sort().join() === 'id,open,opens_at,pos,section'), 'a closed one is its id, section, place and opening time, nothing else: ' + JSON.stringify(shut[0]));
ok(!/SECRET|Great Road|steps|blurb/.test(JSON.stringify(shut)) && (JSON.stringify(v).match(/SECRET-LAYOUT/g) || []).length === 4, 'no name and no layout of a closed map is anywhere in the answer');
const at5 = Number((await own("select (extract(epoch from opens_at) * 1000)::bigint as ms from public.season_maps where id = 's6c5'")).rows[0].ms);
ok(shut[0].id === 's6c5' && shut[0].opens_at === at5 && Math.abs(v.now - Date.now()) < 60000 && shut[11].opens_at === null, 'with when it opens (ms), the server\'s clock, and null where no date is set');
ok((await seasonMaps()).join() === 's6c1,s6c2,s6c3,s6c4', 'the season\'s maps for pay and medals are the open ones');
// a closed map takes nothing
d = await drive('Ann', 's6c5', S1[0].samples, S1[0].ms);
ok(d.s.ok === false && d.s.error === 'unopened' && d.s.message === 'That map isn\'t open yet.', 'start_run refuses a closed map: ' + JSON.stringify(d.s));
ok((await own("select count(*)::int n from public.runs where course_id = 's6c5'")).rows[0].n === 0, 'and makes no ticket');
// (tickets that could only exist if the opening was put back after a run began)
const forged = (await own("insert into public.runs (uid, course_id, device_id, status, counted, time_ms, ended_at) values ($1, 's6c5', $2, 'done', true, $3, now()) returning id", [t.users.Ann, dev('Ann'), S1[0].ms])).rows[0].id;
e = await t.err('Ann', 'select public.submit_best($1, $2, $3, 2::smallint, $4)', ['s6c5', S1[0].ms, S1[0].samples, forged]);
ok(/isn.t open yet/.test(e || '') && (await own("select count(*)::int n from public.bests where course_id = 's6c5'")).rows[0].n === 0, 'submit_best refuses a closed map even with a finished ticket: ' + e);
const openRun = (await own("insert into public.runs (uid, course_id, device_id, started_at) values ($1, 's6c5', $2, now() - interval '16 seconds') returning id", [t.users.Ann, dev('Ann')])).rows[0].id;
const fin = (await t.one('Ann', 'select public.finish_run($1, 15900, 100, false) as j', [openRun])).j;
ok(fin.ok === false && /isn.t open yet/.test(fin.message) && (await own('select status from public.runs where id = $1', [openRun])).rows[0].status === 'void', 'finish_run too: ' + JSON.stringify(fin));
await own("insert into public.ghosts (uid, course_id, time_ms, samples) values ($1, 's6c5', 20000, '0,0,0')", [t.users.Ann]);
const hid = (await t.one('Ann', "select public.hide_run('s6c5', 1) as j")).j;
ok(hid.ok === false && /isn.t open yet/.test(hid.error), 'and hide_run: ' + JSON.stringify(hid));
await own("delete from public.ghosts where course_id = 's6c5'");
await t.as('Ann', "insert into public.run_log (uid, kind, course_id, time_ms, data) values (auth.uid(), 'campaign', 's6c5', 1000, '{}'), (auth.uid(), 'campaign', 's6c1', 1000, '{}')");
ok((await own("select string_agg(course_id, ',') c from public.run_log where uid = $1", [t.users.Ann])).rows[0].c === 's6c1', 'the run history keeps nothing about a closed map');
// ---- nothing else gives a closed map away: its checkpoints (course_rules.cps) are the road itself
const closedIds = Array.from({ length: 12 }, (_, k) => 's6c' + (k + 5));
ok((await own('select count(*)::int n from public.course_rules where course_id = any($1) and cps is not null and bots is not null', [closedIds])).rows[0].n === 12, '(the closed maps\' rules, checkpoints and test-driver lines are in the database)');
for (const who of ['Ann', null]) {
  const label = who || 'anyone signed out';
  ok((await t.as(who, 'select * from public.course_rules')).rows.length === 0, label + ' reads no row of course_rules: no start, finish, checkpoint, length or reference time of any map');
  // every table there is, read as this role: no closed map's name or blurb, and no row that names a closed map at all
  const tabs = (await own("select tablename from pg_tables where schemaname = 'public' order by 1")).rows.map((r) => r.tablename);
  let seen = '', read = 0;
  for (const tab of tabs) {
    try { const r = await t.as(who, 'select t::text as x from public.' + tab + ' t'); read++; seen += r.rows.map((x) => x.x).join('\n') + '\n'; } catch (x) { /* no access to the table at all */ }
  }
  ok(read >= (who ? 10 : 1) && !/SECRET-LAYOUT-([5-9]|1[0-6])\b|Great Road ([5-9]|1[0-6])\b/.test(seen) && !new RegExp('\\b(' + closedIds.join('|') + ')\\b').test(seen),
    label + ' reading every table (' + read + ' of ' + tabs.length + ' readable) finds no closed map\'s name, layout or id');
}
// the functions that answer about maps: medal times, the player's own day, the pass
const told = JSON.stringify((await t.one('Ann', 'select public.my_medals() as j')).j) + JSON.stringify((await t.one('Ann', 'select public.medal_stars($1::uuid[]) as j', ['{' + t.users.Ann + '}'])).j);
ok(!new RegExp('\\b(' + closedIds.join('|') + ')\\b').test(told), 'my_medals and medal_stars say nothing of a closed map: ' + told.slice(0, 80));
for (const sql of ["select public._ghost_like('s6c5', null::uuid, '0,0,0')","select public._medal_tier('s6c5', 20000)", "select public._season_maps()", "select public.set_medal_times('s6c5')"]) {
  ok(/permission denied/.test(await t.err('Ann', sql) || ''), 'a player can\'t probe a closed map with ' + sql.slice(7, 40));
}
// what a player CAN tell: that the id exists and when it opens (season_maps says so), and nothing about the road
const probe = [(await t.one('Ann', "select public.start_run('s6c5', $1, 'fp', false) as j", [dev('Ann')])).j, (await t.one('Ann', "select public.start_run('s6c99', $1, 'fp', false) as j", [dev('Ann')])).j];
ok(probe[0].error === 'unopened' && probe[1].error === 'course' && Object.keys(probe[0]).sort().join() === 'error,message,ok', 'start_run tells a closed map from one that doesn\'t exist, and no more than that: ' + JSON.stringify(probe[0]));

// ---- it opens at its time, to the instant
const edge = await t.db.transaction(async (tx) => {
  await tx.query("update public.season_maps set opens_at = now() + interval '1 millisecond' where id = 's6c9'");
  const before = (await tx.query("select public._map_closed('s6c9') as c")).rows[0].c;
  await tx.query("update public.season_maps set opens_at = now() where id = 's6c9'");
  const at = (await tx.query("select public._map_closed('s6c9') as c, 's6c9' = any(public._season_maps()) as s")).rows[0];
  await tx.query("update public.season_maps set opens_at = now() + interval '2 days' where id = 's6c9'");
  return { before, at };
});
ok(edge.before === true && edge.at.c === false && edge.at.s === true, 'closed a millisecond before its time, open at it: ' + JSON.stringify(edge));
await own("update public.season_maps set opens_at = clock_timestamp() + interval '2 seconds' where season = 5 and section = 1");
const early = (await t.one('Ann', "select public.start_run('s6c5', $1, 'fp', false) as j", [dev('Ann')])).j;
v = await maps('Ann');
const still = (await own("select (opens_at > clock_timestamp()) as c from public.season_maps where id = 's6c5'")).rows[0].c;
ok(still && early.ok === false && v.maps[4].open === false && !('data' in v.maps[4]), 'two seconds before the hour: closed, nothing handed out');
await sleep(2300);
v = await maps('Ann');
ok(v.maps[4].open === true && v.maps[4].name === 'Great Road 5' && v.maps[4].data.blurb === 'SECRET-LAYOUT-5' && v.maps[8].open === false, 'at its time the section is open, by itself, and the next one is not');
d = await drive('Dee', 's6c5', pad(S5[0].samples, 200), S5[0].ms + 10000);      // (10 s waiting at the start: slower than any medal)
ok(d.s.ok && d.f.ok && d.f.credited && d.f.bonus === 100 && d.b.improved === true, 'and takes runs, with the season\'s credit and first-finish bonus: ' + JSON.stringify(d.f.bonus));
ok((await seasonMaps()).length === 8, 'eight maps count now');
// last season's maps still take runs, as old maps always have, but pay nothing
const dz = await drive('Zed', 's5c1', S1[0].samples, S1[0].ms);
ok(dz.f.ok && dz.f.credited === false && dz.b.improved === true, 'a map of the season before still takes a time, without the season\'s credit');

// ==================================================== medals
for (const [who, hdr] of [['Ann', {}], [null, {}], [null, { token: tok }]]) {
  const x = await t.err(who, 'select * from public.set_medal_times()', [], hdr);
  ok(/permission denied/.test(x || ''), 'set_medal_times is refused for ' + (who || (hdr.token ? 'the admin page' : 'anon')) + ': ' + x);
}
set = (await own('select * from public.set_medal_times()')).rows;
const m1 = set.find((r) => r.map === 's6c1');
ok(set.length === 16 && m1.bronze === pct(ref1, 135) && m1.silver === pct(ref1, 115) && m1.gold === pct(ref1, 104) && m1.ace === pct(ref1, 98),
  'the owner sets every map of the season at once (the closed ones too): ' + JSON.stringify(m1));
ok(set.find((r) => r.map === 's6c5').medals_given === 0, '(Dee\'s time on s6c5 is slower than bronze: no medal)');
e = null; try { await own("select * from public.set_medal_times('s6c1', 100, 110, 104, 98)"); } catch (x) { e = x.message; }
ok(/must go down/.test(e || ''), 'percentages out of order are refused: ' + e);
e = null; try { await own("select * from public.set_medal_times('s6c1', 135, 115, 104, 60)"); } catch (x) { e = x.message; }
ok(/must go down/.test(e || ''), 'and an ace no car could drive');
// Ann, one tier at a time. The fastest recording after waiting 5 s at the start: bronze
ok(S1[0].ms + 5000 <= m1.bronze && S1[0].ms + 5000 > m1.silver && S1[2].ms <= m1.silver && S1[2].ms > m1.gold && S1[0].ms <= m1.gold && S1[0].ms > m1.ace, '(the recordings sit where the test needs them)');
d = await drive('Ann', 's6c1', pad(S1[0].samples, 100), S1[0].ms + 5000);
ok(d.b.improved === true && d.b.medals.join() === 'bronze' && d.b.medal_credits === 50, 'a first best under the bronze time: bronze, 50 credits ' + JSON.stringify(d.b));
ok(await medalRows('Ann', 's6c1') === '1' && await medalPay('Ann') === 50, 'held and paid');
ok((await own("select kind, delta::int d, note from public.credit_events where uid = $1 and kind = 'medal'", [t.users.Ann])).rows.map((r) => r.d + ' ' + r.note).join() === '50 map s6c1 bronze', 'as a medal line in the credits ledger');
d = await drive('Ann', 's6c1', S1[2].samples, S1[2].ms);
ok(d.b.improved === true && d.b.medals.join() === 'silver' && d.b.medal_credits === 100, 'a faster time earns only the new tier: silver, 100 ' + JSON.stringify(d.b));
d = await drive('Ann', 's6c1', S1[2].samples, S1[2].ms);
ok(d.b.improved === false && d.b.serverMs === S1[2].ms && !d.b.medals && await medalPay('Ann') === 150, 'the same time again: no best, no medal, nothing paid ' + JSON.stringify(d.b));
d = await drive('Ann', 's6c1', pad(S1[0].samples, 100), S1[0].ms + 5000);
ok(d.b.improved === false && await medalPay('Ann') === 150 && await medalRows('Ann', 's6c1') === '1,2', 'nor for a slower one');
d = await drive('Ann', 's6c1', S1[0].samples, S1[0].ms);
ok(d.b.medals.join() === 'gold' && d.b.medal_credits === 200 && await medalPay('Ann') === 350 && await medalRows('Ann', 's6c1') === '1,2,3', 'then gold: 200');
// Bob, all at once
const b0 = await bal('Bob');
d = await drive('Bob', 's6c1', shift(S1[0].samples, 1.5), S1[0].ms);
ok(d.b.improved === true && d.b.medals.join() === 'bronze,silver,gold' && d.b.medal_credits === 350, 'a first best under the gold time earns bronze, silver and gold together: ' + JSON.stringify(d.b));
ok(await medalPay('Bob') === 350 && (await own("select count(*)::int n from public.credit_events where uid = $1 and kind = 'medal'", [t.users.Bob])).rows[0].n === 3
  && d.f.credited && d.f.bonus === 100 && await bal('Bob') === b0 + 350 + 100 + 1 + d.f.streak_bonus + d.f.day_bonus, 'each paid once (with the run\'s own credit, first-finish and streak bonus beside them)');
// the game's list
let mm = await mine('Ann');
ok(mm.season === 5 && mm.maps.map((m) => m.id).join() === 's6c1,s6c2,s6c3,s6c4,s6c5,s6c6,s6c7,s6c8', 'my_medals lists the open maps only');
ok(Object.keys(mm.maps[0]).sort().join() === 'bronze,earned,gold,id,silver,tier' && mm.maps[0].bronze === m1.bronze && mm.maps[0].silver === m1.silver
  && mm.maps[0].gold === m1.gold && mm.maps[0].tier === 3 && mm.maps[0].earned.join() === 'bronze,silver,gold',
  'with the three target times, the best tier held and the medals: ' + JSON.stringify(mm.maps[0]));
ok(mm.stars === 3 && mm.maps[1].tier === 0 && mm.maps[1].earned.length === 0, 'three stars for a gold');
ok(!/ace/.test(JSON.stringify(mm)), 'and no word of a fourth tier, even with a gold');
// the hidden tier: on s6c2 the owner makes it reachable for the test driver's recordings
set = (await own("select * from public.set_medal_times('s6c2', 140, 130, 120, 110)")).rows;
ok(S2[0].ms <= set[0].ace && S2[2].ms <= set[0].gold && S2[2].ms > set[0].ace, '(s6c2: the fastest recording beats the ace time, the slowest only gold)');
d = await drive('Cyd', 's6c2', shift(S2[0].samples, 3), S2[0].ms);
ok(d.b.medals.join() === 'bronze,silver,gold,ace' && d.b.medal_credits === 750, 'beating the hidden time earns all four: 50 + 100 + 200 + 400 ' + JSON.stringify(d.b));
mm = await mine('Cyd');
ok(mm.maps[1].id === 's6c2' && mm.maps[1].ace === set[0].ace && mm.maps[1].tier === 4 && mm.stars === 4 && !('ace' in mm.maps[0]), 'only now does its holder see the ace time, on that map only: ' + JSON.stringify(mm.maps[1]));
d = await drive('Ann', 's6c2', S2[2].samples, S2[2].ms);
ok(d.b.medals.join() === 'bronze,silver,gold' && d.b.medal_credits === 350, 'Ann gets gold there');
mm = await mine('Ann');
ok(mm.stars === 6 && !/ace/.test(JSON.stringify(mm)), 'six stars, and still nothing about an ace: ' + JSON.stringify(mm.maps[1]));
// stars for boards and profiles
let st = (await t.one('Dee', 'select public.medal_stars($1::uuid[]) as j', ['{' + ['Ann', 'Bob', 'Cyd', 'Dee', 'Zed'].map((n) => t.users[n]).join() + '}'])).j;
ok(st[t.users.Ann].stars === 6 && st[t.users.Ann].best.join() === '0,0,2,0', 'stars add up, the best tier of each map: Ann 6 ' + JSON.stringify(st[t.users.Ann]));
ok(st[t.users.Bob].stars === 3 && st[t.users.Cyd].stars === 4 && st[t.users.Cyd].best.join() === '0,0,0,1', 'Bob 3, Cyd 4');
ok(!(t.users.Dee in st), 'a player with no medals is left out');
// only this season's maps: Zed's gold-worthy time on last season's s5c1 earned nothing new
ok(dz.b.medals.length === 0 && dz.b.medal_credits === 0 && await medalRows('Zed', 's5c1') === '1,2' && await medalPay('Zed') === 150 && !(t.users.Zed in st),
  'a map of a season that is over earns no medal and counts for no stars');

// ==================================================== when a time goes, its medals go
// the player's own reset: medals go, credits stay, earning them again pays nothing
await t.as('Ann', 'select public.reset_my_scores()');
ok(await medalRows('Ann', 's6c1') === '' && await medalRows('Ann', 's6c2') === '' && (await mine('Ann')).stars === 0, 'a reset takes the medals with the times');
ok(await medalPay('Ann') === 700, 'the credits they paid stay');
d = await drive('Ann', 's6c1', S1[0].samples, S1[0].ms);
ok(d.b.improved === true && d.b.medals.join() === 'bronze,silver,gold' && d.b.medal_credits === 0 && await medalPay('Ann') === 700, 'earned again, they are held again but not paid twice: ' + JSON.stringify(d.b));
ok((await mine('Ann')).stars === 3, 'and count again');
// the admin removes a flagged time: the credits come back off
const b1 = await bal('Bob');
await t.admin("select public.admin_remove_best($1, 's6c1')", [t.users.Bob]);
ok(await medalRows('Bob', 's6c1') === '' && await medalPay('Bob') === 0 && await bal('Bob') === b1 - 350, 'the admin\'s "remove time" takes the medals and the 350 they paid');
ok(/350 medal credits taken back/.test((await own("select detail from public.admin_log where action = 'remove time' order by id desc limit 1")).rows[0].detail), 'and says so in the admin log');
d = await drive('Bob', 's6c1', shift(S1[0].samples, 1.5), S1[0].ms);
ok(d.b.medals.join() === 'bronze,silver,gold' && d.b.medal_credits === 350 && await medalPay('Bob') === 350, 'an honest time afterwards earns and pays again');
// a plain delete on the admin page's Times list (straight on the table): medals go, credits stay
await t.admin("delete from public.bests where uid = $1 and course_id = 's6c2'", [t.users.Cyd]);
ok(await medalRows('Cyd', 's6c2') === '' && await medalPay('Cyd') === 750, 'a time deleted any other way takes its medals too (credits stay)');
// a ban hides the times and the medals with them
await t.admin('select public.admin_ban_player($1, $2, 0, false, false, false, false)', [t.users.Bob, 'test']);
st = (await t.one('Dee', 'select public.medal_stars($1::uuid[]) as j', ['{' + t.users.Bob + ',' + t.users.Ann + '}'])).j;
ok(!(t.users.Bob in st) && st[t.users.Ann].stars === 3, 'a banned player\'s medals count for nothing');
await t.admin('select public.admin_unban_player($1, false)', [t.users.Bob]);
st = (await t.one('Dee', 'select public.medal_stars($1::uuid[]) as j', ['{' + t.users.Bob + '}'])).j;
ok(st[t.users.Bob].stars === 3, 'and are back with the times when the ban is lifted');
// a time made slower by hand keeps only what it still reaches
await own("update public.bests set time_ms = $2 where uid = $1 and course_id = 's6c1'", [t.users.Bob, m1.gold + 1]);
ok(await medalRows('Bob', 's6c1') === '1,2', 'a time put back by hand to just over gold loses the gold only');
await t.admin('select public.admin_delete_player($1)', [t.users.Cyd]);
ok((await own('select count(*)::int n from public.medals where uid = $1', [t.users.Cyd])).rows[0].n === 0, 'a deleted player leaves no medals');

// ==================================================== who can call what
const privs = (await own(`select p.proname as f, has_function_privilege('anon', p.oid, 'execute') as a, has_function_privilege('authenticated', p.oid, 'execute') as u
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('season_maps', 'my_medals', 'medal_stars', 'set_season_opening', 'set_medal_times') order by 1`)).rows;
ok(privs.map((r) => r.f + ':' + (r.a ? 'a' : '-') + (r.u ? 'u' : '-')).join() === 'medal_stars:-u,my_medals:-u,season_maps:au,set_medal_times:--,set_season_opening:--',
  'anon can call only season_maps (which wants the admin token); the owner\'s two are closed to everyone: ' + privs.map((r) => r.f + ':' + (r.a ? 'a' : '-') + (r.u ? 'u' : '-')).join());
const openHelpers = (await own(`select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  cross join (values ('anon'), ('authenticated')) r(role)
  where n.nspname = 'public' and p.proname like '\\_%' and has_function_privilege(r.role, p.oid, 'execute')`)).rows;
ok(openHelpers.length === 0, 'no internal helper is open: ' + openHelpers.map((r) => r.name).join());
for (const sql of ['select public.my_medals()', "select public.medal_stars('{}'::uuid[])"]) {
  ok(/permission denied/.test(await t.err(null, sql) || ''), 'anon: ' + sql + ' is refused');
}
for (const [sql, args] of [['select public._medals_award($1, $2, 1)', [t.users.Ann, 's6c1']], ['select public._medals_take_back($1, $2)', [t.users.Bob, 's6c1']],
  ['select public._map_closed($1)', ['s6c9']], ['select public._medal_tier($1, 1)', ['s6c1']], ['select public._season_now()', []]]) {
  ok(/permission denied/.test(await t.err('Ann', sql, args) || ''), 'a player: ' + sql + ' is refused');
}
ok((await t.as('Ann', 'select * from public.medals')).rows.length === 0, 'the medals table is read through the functions only');
ok(/row-level security/.test(await t.err('Ann', "insert into public.medals (uid, course_id, tier, time_ms) values (auth.uid(), 's6c3', 4, 1)") || ''), 'and nobody gives themselves a medal');

// ==================================================== the table's own limits
e = null; try { await own("insert into public.season_maps (id, season, section, pos, data) values ('s7c1', 6, 0, 0, jsonb_build_object('x', repeat('a', 70000)))"); } catch (x) { e = x.message; }
ok(/check constraint/.test(e || ''), 'a map\'s data is capped in size: ' + e);
e = null; try { await own("insert into public.season_maps (id, season, section, pos, data) values ('s7c1', 6, 0, 0, '[1, 2]')"); } catch (x) { e = x.message; }
ok(/check constraint/.test(e || ''), 'and has to be an object');
e = null; try { await own("insert into public.season_maps (id, season, section, pos) values ('d20270104', 6, 0, 0)"); } catch (x) { e = x.message; }
ok(/check constraint/.test(e || ''), 'an id that could be a daily, a Pot map or a player\'s track is refused');

// ==================================================== running schema.sql again changes none of it
const snap = async () => JSON.stringify((await own(`select
  (select count(*) from public.season_maps) as maps, (select count(opens_at) from public.season_maps) as dated,
  (select count(*) from public.medals) as medals, (select count(*) from public.course_rules where gold_ms is not null) as timed,
  (select gold_ms from public.course_rules where course_id = 's5c1') as g, public._season_now() as season,
  (select coalesce(sum(delta), 0) from public.credit_events where kind in ('medal', 'medal_back')) as paid`)).rows[0]);
const before = await snap();
await t.db.exec(readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8'));
ok(await snap() === before, 'maps, dates, target times and medals survive a re-run: ' + before);
ok((await maps('Ann')).maps.filter((m) => m.open).length === 8 && (await mine('Ann')).stars === 3 && (await t.err('Ann', 'select * from public.set_medal_times()')), 'and so do the answers and the locks');
done();
