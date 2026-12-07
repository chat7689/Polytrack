// The private file tools/sim/season_sql.js writes, run against the real
// schema: it loads, it loads twice, players learn nothing from it until a
// section opens, the admin's preview gets every map back exactly as it was
// exported, and once open every map takes the test driver's own recordings
// through start_run / finish_run / submit_best (the server's run check).
//   node season_sql.test.mjs [path to the .sql]     (made with the `json` option, so <path>.json is beside it)
// Default: C:\Users\malon\skyframe\private\season5_maps.sql. The file is
// private and not in the repo, so this suite is skipped where it is missing.
import { readFileSync, existsSync } from 'fs';
import { makeDb, ok, done } from './db.mjs';
const file = process.argv[2] || 'C:/Users/malon/skyframe/private/season5_maps.sql';
if (!existsSync(file) || !existsSync(file + '.json')) {
  console.log('skipped: ' + file + ' (and its .json) is not here. Make it with: node tools/sim/season_sql.js 5 <path> json');
  process.exit(0);
}
const sqlText = readFileSync(file, 'utf8'), exp = JSON.parse(readFileSync(file + '.json', 'utf8'));
const t = await makeDb();
const own = (sql, p) => t.owner(sql, p);
const ids = exp.maps.map((m) => m.id), S = exp.season;
await own("insert into public.access_codes (code, label, expires_at) values ('OPENOPEN', 'tests', now() + interval '1 day')");
async function player(n) { await t.mkUser(n); await t.one(n, "select public.redeem_access('OPENOPEN') as j"); }
await player('Ann');

await t.db.exec(sqlText);
const count = async () => (await own(`select (select count(*)::int from public.season_maps where season = $1) as maps,
  (select count(*)::int from public.course_rules where course_id = any($2) and ref_ms is not null and cps is not null) as rules,
  (select count(*)::int from public.course_rules where course_id = any($2) and array_length(bots, 1) = 240) as lines,
  (select count(*)::int from public.course_rules where course_id = any($2) and bronze_ms > silver_ms and silver_ms > gold_ms and gold_ms > ace_ms) as medals,
  (select count(opens_at)::int from public.season_maps where season = $1) as dated`, [S, ids])).rows[0];
let c = await count();
ok(c.maps === ids.length && c.rules === ids.length && c.lines === ids.length && c.medals === ids.length && c.dated === 0,
  'the file loads: ' + ids.length + ' maps with rules, the test driver\'s three lines and medal times, and no opening time: ' + JSON.stringify(c));
// what a player and a stranger can get at before anything opens
let v = (await t.one('Ann', 'select public.season_maps() as j')).j;
ok(v.maps.length === 0, 'a player is told nothing of the season before it begins');
for (const tab of ['season_maps', 'course_rules', 'medals']) {
  ok((await t.as('Ann', 'select * from public.' + tab)).rows.length === 0 && (await t.as(null, 'select * from public.' + tab)).rows.length === 0, 'no row of ' + tab + ' can be read by a player or signed out');
}
// the admin's preview: every map, exactly as exported
v = (await t.admin('select public.season_maps($1) as j', [S])).rows[0].j;
ok(v.preview === true && v.maps.length === ids.length && v.maps.every((m, k) => m.id === exp.maps[k].id && m.section === exp.maps[k].section && m.pos === exp.maps[k].pos
  && m.name === exp.maps[k].name && JSON.stringify(sortKeys(m.data)) === JSON.stringify(sortKeys(exp.maps[k].data))), 'the admin preview gets every map back exactly as it was exported');
function sortKeys(x) {
  if (Array.isArray(x)) return x.map(sortKeys);
  if (x && typeof x === 'object') { const o = {}; for (const k of Object.keys(x).sort()) o[k] = sortKeys(x[k]); return o; }
  return x;
}
// a date set, then the file run again: nothing moves
await own("select * from public.set_season_opening($1, date '2027-01-04')", [S]);
const snap = async () => JSON.stringify((await own("select id, section, pos, name, opens_at, md5(data::text) d from public.season_maps order by id")).rows)
  + JSON.stringify((await own('select course_id, ref_ms, floor_ms, gold_ms, md5(bots::text) b from public.course_rules where course_id = any($1) order by 1', [ids])).rows);
const before = await snap();
await t.db.exec(sqlText);
ok(await snap() === before && (await count()).dated === ids.length, 'running the file again changes nothing and keeps the opening times');

// the season before closes; the first section opens, the rest are a day or more off
const live = (await own('select public._season_maps() as a')).rows[0].a;
await own('select public.close_season($1, $2::text[])', ['Season ' + (S - 1), '{' + live.join() + '}']);
ok((await own('select public._season_now() as s')).rows[0].s === S, 'the season before is closed: this is season ' + S);
await own("update public.season_maps set opens_at = now() - interval '1 hour' where season = $1 and section = 0", [S]);
await own("update public.season_maps set opens_at = now() + (section || ' days')::interval where season = $1 and section > 0", [S]);
v = (await t.one('Ann', 'select public.season_maps() as j')).j;
const shut = v.maps.filter((m) => !m.open);
ok(v.maps.length === ids.length && v.maps.filter((m) => m.open).length === 4 && shut.every((m) => Object.keys(m).sort().join() === 'id,open,opens_at,pos,section'),
  'a player gets ' + ids.length + ' places, four maps whole, and of the other ' + shut.length + ' only id, section, place and opening time');
const closedNames = exp.maps.filter((m) => m.section > 0).map((m) => m.name);
const text = JSON.stringify(v) + JSON.stringify((await t.one('Ann', 'select public.my_medals() as j')).j);
ok(!closedNames.some((n) => text.includes(n)) && !/steps|blurb|terrain/.test(JSON.stringify(shut)), 'no closed map\'s name or road is in what the player was sent');
ok((await t.one('Ann', 'select public.my_medals() as j')).j.maps.map((m) => m.id).join() === ids.slice(0, 4).join(), 'medal times are given for the open four only');

// everything open: each map takes the test driver's recordings
await own("update public.season_maps set opens_at = now() - interval '1 hour' where season = $1", [S]);
const dev = '0'.repeat(31) + '9';
let pass = 0; const fails = [];
for (const id of ids) {
  const rr = exp.recs.filter((r) => r.id === id && !r.dnf).sort((a, b) => b.ms - a.ms);      // slowest first, so each one is a new best
  let good = rr.length === 3;
  for (const r of rr) {
    const s = (await t.one('Ann', "select public.start_run($1, $2, 'fp', false) as j", [id, dev])).j;
    if (!s.ok) { good = false; fails.push(id + ' start: ' + JSON.stringify(s)); break; }
    await own('update public.runs set started_at = now() - make_interval(secs => $2) where id = $1', [s.run, r.ms / 1000]);
    const f = (await t.one('Ann', 'select public.finish_run($1, $2, 100, false) as j', [s.run, r.ms])).j;
    let b = null, e = null;
    if (f.ok) { try { b = (await t.one('Ann', 'select public.submit_best($1, $2, $3, 2::smallint, $4) as j', [id, r.ms, r.samples, s.run])).j; } catch (x) { e = x.message; } }
    if (!f.ok || !b || b.improved !== true) { good = false; fails.push(id + ' ' + r.ms + ' ms: ' + JSON.stringify(f.ok ? b || e : f)); }
  }
  if (good) pass++;
}
ok(pass === ids.length, 'every map takes the test driver\'s three recordings as a player\'s runs: ' + pass + '/' + ids.length + (fails.length ? ' ' + fails.slice(0, 4).join(' | ') : ''));
done();
