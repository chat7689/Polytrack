// The admin dashboard's figures: admin_activity() and admin_stats(), and the
// roll-up tables behind them (stat_days, stat_hours, stat_seen).
// Every expected number is worked out here in JavaScript from the rows the
// test itself put in (Pacific days by Intl, not by the database).
//   node admin_stats.test.mjs          (add "quick" to skip the 50 000-run timing)
import { makeDb, ok, done } from './db.mjs';

const TZ = 'America/Los_Angeles';
const F = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
const local = (ms) => { const p = {}; F.formatToParts(new Date(ms)).forEach((x) => { p[x.type] = x.value; }); return { day: p.year + '-' + p.month + '-' + p.day, hour: Number(p.hour) }; };
const dayAdd = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const monday = (d) => dayAdd(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7));
const uniq = (a) => new Set(a).size;
const MIN = 60000, HOUR = 3600000, DAY = 86400000;
let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

const t = await makeDb();
const j = async (sql, p) => (await t.admin(sql, p)).rows[0].j;
const names = ['Ada', 'Ben', 'Cal', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jon', 'Kit', 'Lou'];
const U = [];
for (const n of names) U.push(await t.mkUser(n));
// nine old accounts, three made today; Kit's was made eight days ago
await t.owner("update public.profiles set created_at = now() - interval '60 days' where display_name = any($1)", [names.slice(0, 9)]);
const base = Date.now();
await t.owner('update public.profiles set created_at = to_timestamp($1) where display_name = $2', [(base - 8 * DAY) / 1000, 'Kit']);
const seasonIds = (await t.owner('select public._season_maps() as a')).rows[0].a;
const MAP = seasonIds[0];

/* ------------------------------------------------------------ no way in */
for (const fn of ['public.admin_activity()', "public.admin_stats('14')", "public.admin_stats('season', 'America/Los_Angeles')"]) {
  ok(/admins only/.test(await t.err(null, 'select ' + fn) || ''), fn + ': nothing without a token');
  ok(/admins only/.test(await t.err(null, 'select ' + fn, [], { token: 'not-a-token' }) || ''), fn + ': nothing with a wrong token');
  ok(/admins only|permission denied/.test(await t.err('Ada', 'select ' + fn) || ''), fn + ': nothing for a signed-in player');
  ok(/admins only|permission denied/.test(await t.err('Ada', 'select ' + fn, [], { token: 'not-a-token' }) || ''), fn + ': nothing for a player with a wrong token');
}
for (const fn of ['public._stat_roll()', "public._stat_span(now() - interval '1 day', now())", 'public._stats_maps()',
  "public._stats_economy(current_date, current_date)", 'public._stats_retention(current_date)', "public._stats_sittings(now() - interval '1 day')"]) {
  ok(/permission denied/.test(await t.err('Ada', 'select ' + fn) || ''), fn + ': not a player\'s to call');
  ok(/permission denied/.test(await t.err(null, 'select ' + fn) || ''), fn + ': not anyone\'s to call');
}

/* ------------------------------------------------------- the made-up play */
// rows: {u (index), ms, kind, c (course), st, part}
const rows = [];
const add = (u, ms, kind, o = {}) => {
  const c = kind === 'season' ? (o.c || MAP) : kind === 'daily' ? 'd20261120' : kind === 'pot' ? 'p20261120' : kind === 'track' ? 'u12' : null;
  const r = { u, ms, kind, c, st: o.st || 'done', part: !!o.part, fin: false };
  r.fin = (kind === 'escape' || kind === 'eye') ? r.st === 'done' : (r.st === 'done' && !r.part);
  rows.push(r); return r;
};
const KINDS = ['season', 'season', 'season', 'season', 'daily', 'pot', 'track', 'escape', 'eye'];
// two to twelve days back: nothing in the last 48 hours, so the tiles below are exact
for (let i = 0; i < 900; i++) {
  const u = Math.floor(rnd() * 9), ms = base - 2 * DAY - Math.floor(rnd() * 10.9 * DAY);
  const kind = KINDS[Math.floor(rnd() * KINDS.length)], x = rnd();
  add(u, ms, kind, x < 0.55 ? {} : x < 0.7 ? { st: 'void', part: kind !== 'escape' && kind !== 'eye' } : { st: x < 0.85 ? 'void' : 'open' });
}
// one player, three runs a minute apart and one ten minutes later: two sittings
[0, 1, 2, 12].forEach((m) => add(9, base - 5 * DAY + m * MIN, 'season'));
// Kit (account made eight days ago): played that day, the next and a week on
add(10, base - 8 * DAY + 2 * MIN, 'season'); add(10, base - 7 * DAY + 2 * MIN, 'daily'); add(10, base - 1 * DAY - 30 * MIN, 'season');
// the tiles: the last 15 minutes, hour, 3 hours, 24 hours
add(0, base - 5 * MIN, 'season'); add(5, base - 10 * MIN, 'escape');
add(1, base - 40 * MIN, 'season'); add(6, base - 50 * MIN, 'eye');
add(2, base - 2 * HOUR, 'track');
const late = add(3, base - 20 * HOUR, 'season', { st: 'open' });
add(7, base - DAY - 5 * MIN, 'season');          // the same stretch a day earlier
add(8, base - 7 * DAY - 5 * MIN, 'season');      // and a week earlier
// fixed moments: either side of midnight UTC and of Pacific midnight, and both clock changes of 2026
const fixed = [
  ['2026-11-20T07:30:00Z', '2026-11-19', 23], ['2026-11-20T08:10:00Z', '2026-11-20', 0], ['2026-11-19T23:59:00Z', '2026-11-19', 15],
  ['2026-11-20T00:01:00Z', '2026-11-19', 16],
  ['2026-11-01T06:59:00Z', '2026-10-31', 23], ['2026-11-01T08:30:00Z', '2026-11-01', 1], ['2026-11-01T09:30:00Z', '2026-11-01', 1],
  ['2026-11-01T10:30:00Z', '2026-11-01', 2],
  ['2026-03-08T09:59:00Z', '2026-03-08', 1], ['2026-03-08T10:00:00Z', '2026-03-08', 3], ['2026-03-08T07:59:00Z', '2026-03-07', 23]];
fixed.forEach(([iso], i) => { if (Date.parse(iso) < base - 2 * DAY) add(i % 9, Date.parse(iso), 'season'); });
fixed.forEach(([iso, d, h]) => { const l = local(Date.parse(iso)); ok(l.day === d && l.hour === h, 'the test\'s own Pacific clock: ' + iso + ' is ' + d + ' ' + h + 'h (got ' + l.day + ' ' + l.hour + ')'); });

const put = async (list) => {
  const mk = (kind) => JSON.stringify(list.filter((r) => (kind === 'runs' ? r.c : r.kind === kind)).map((r) => ({ uid: U[r.u], c: r.c, s: r.ms / 1000, st: r.st, part: r.part, done: r.st === 'done' })));
  await t.owner(`insert into public.runs (uid, course_id, started_at, ended_at, time_ms, status, counted, partial)
    select x.uid, x.c, to_timestamp(x.s), case when x.st = 'done' then to_timestamp(x.s + 20) end, case when x.st = 'done' then 20000 end, x.st, x.st = 'done', x.part
    from jsonb_to_recordset($1::jsonb) as x(uid uuid, c text, s float8, st text, part boolean)`, [mk('runs')]);
  await t.owner(`insert into public.escape_runs (uid, started_at, done) select x.uid, to_timestamp(x.s), x.done
    from jsonb_to_recordset($1::jsonb) as x(uid uuid, s float8, done boolean)`, [mk('escape')]);
  await t.owner(`insert into public.eye_runs (uid, day, started_at, done) select x.uid, '20261120', to_timestamp(x.s), x.done
    from jsonb_to_recordset($1::jsonb) as x(uid uuid, s float8, done boolean)`, [mk('eye')]);
};
await put(rows);
// the game's own notes: two attempts long before the tickets begin, and one inside the tickets' days (not to be counted twice)
await t.owner(`insert into public.run_log (uid, display_name, kind, course_id, outcome, created_at) values
  ($1, 'Ada', 'campaign', $2, 'finished', timestamptz '2026-01-15 18:00+00'), ($1, 'Ada', 'campaign', $2, 'restarted', timestamptz '2026-01-15 18:01+00'),
  ($1, 'Ada', 'campaign', $2, 'finished', now() - interval '4 days')`, [U[0], MAP]);

/* -------------------------------------------------------------- expected */
const today = local(base).day;
const X = () => rows.map((r) => ({ ...r, ...local(r.ms) }));
const inDays = (x, from, to) => x.filter((r) => r.day >= from && r.day <= to);
const sum = (a, f) => a.reduce((s, r) => s + (Number(f(r)) || 0), 0);

async function checkSeries(range, nd, tag) {
  const s = await j('select public.admin_stats($1) as j', [range]);
  const x = X(), from = dayAdd(today, -(nd - 1)), xr = inDays(x, from, today);
  ok(s.from === from && s.to === today && s.days.length === nd, tag + ': ' + nd + ' days, ' + from + ' to ' + today + ' (' + s.from + ', ' + s.days.length + ')');
  ok(sum(s.days, (d) => d.runs) === xr.length, tag + ': the days\' runs add up to every run started (' + sum(s.days, (d) => d.runs) + ' / ' + xr.length + ')');
  let bad = 0;
  for (const d of s.days) {
    const xd = xr.filter((r) => r.day === d.d);
    if (d.runs !== xd.length || d.fin !== xd.filter((r) => r.fin).length || d.part !== xd.filter((r) => r.part).length ||
        d.players !== uniq(xd.map((r) => r.u))) bad++;
    for (const k of ['season', 'daily', 'pot', 'track', 'escape', 'eye']) if (d[k] !== xd.filter((r) => r.kind === k).length) bad++;
    if (d.season + d.daily + d.pot + d.track + d.escape + d.eye !== d.runs) bad++;
  }
  ok(bad === 0, tag + ': every day\'s runs, finishes, part-runs, players and kinds equal a direct count');
  ok(s.players === uniq(xr.map((r) => r.u)), tag + ': the range\'s players are counted once each (' + s.players + ' / ' + uniq(xr.map((r) => r.u)) + ')');
  ok(sum(s.days, (d) => d.players) > s.players, tag + ': and that is fewer than the days\' players added up');
  // weeks: Monday first, each player once a week
  bad = 0;
  for (const w of s.weeks) {
    const xw = xr.filter((r) => monday(r.day) === w.w);
    if (w.runs !== xw.length || w.players !== uniq(xw.map((r) => r.u)) || w.fin !== xw.filter((r) => r.fin).length) bad++;
  }
  ok(bad === 0 && sum(s.weeks, (w) => w.runs) === xr.length && s.weeks.length === uniq(xr.map((r) => monday(r.day))), tag + ': the weeks equal a direct count, players once a week');
  return s;
}
const s14 = await checkSeries('14', 14, '14 days');
await checkSeries('7', 7, '7 days');
await checkSeries('30', 30, '30 days');
const sS = await j("select public.admin_stats('season') as j");
ok(sS.days.length === 60 && sS.from === dayAdd(today, -59), 'a season with no opening date in the database: 60 days');
{
  let msg = '';
  try { await t.admin("select public.admin_stats('14', 'UTC')"); } catch (e) { msg = e.message; }
  ok(/Pacific/.test(msg), 'another time zone is refused in words');
}

// the last 24 hours by the hour
{
  const x = rows.filter((r) => r.ms > base - 22 * HOUR);
  ok(s14.hours24.length === 24 && sum(s14.hours24, (h) => h.runs) === x.length, 'the last 24 hours: 24 bars adding up to the runs started (' + sum(s14.hours24, (h) => h.runs) + ' / ' + x.length + ')');
  const cur = s14.hours24[23], l = local(base);
  ok(cur.hour === l.hour && cur.d === l.day, 'the last bar is this hour, Pacific');
  ok(s14.hours24.every((h) => h.season + h.daily + h.pot + h.track + h.escape + h.eye === h.runs), 'each hour\'s kinds add up to its runs');
}
// the hour of the day, averaged over the days played
{
  const x = X(), from = dayAdd(today, -13), xr = inDays(x, from, today), n14 = uniq(xr.map((r) => r.day));
  const xr7 = inDays(x, dayAdd(today, -6), today), n7 = uniq(xr7.map((r) => r.day));
  let bad = 0;
  for (const h of s14.hod) {
    const e14 = xr.filter((r) => r.hour === h.hour).length / n14, e7 = xr7.filter((r) => r.hour === h.hour).length / n7;
    if (Math.abs(h.runs14 - e14) > 0.051 || Math.abs(h.runs7 - e7) > 0.051 || h.days14 !== n14 || h.days7 !== n7) bad++;
  }
  ok(s14.hod.length === 24 && bad === 0, 'the hour-of-day profile is the average over the days played (' + n7 + ' of 7, ' + n14 + ' of 14)');
}
// Pacific days across midnight UTC and both clock changes, straight from the roll-up
{
  const hrs = (await t.owner("select to_char(day, 'YYYY-MM-DD') as d, hour, runs from public.stat_hours where kind = 'all'")).rows;
  const at = (d, h) => (hrs.find((r) => r.d === d && r.hour === h) || { runs: 0 }).runs;
  const x = X();
  let bad = 0, seen = 0;
  for (const [iso, d, h] of fixed) {
    if (Date.parse(iso) >= base - 2 * DAY) continue;
    seen++;
    if (at(d, h) !== x.filter((r) => r.day === d && r.hour === h).length || at(d, h) < 1) bad++;
  }
  ok(seen >= 7 && bad === 0, 'runs either side of midnight UTC land on their Pacific day and hour (' + seen + ' fixed moments)');
  if (Date.parse('2026-11-01T10:30:00Z') < base - 2 * DAY) {
    ok(at('2026-11-01', 1) >= 2 && at('2026-10-31', 23) >= 1, 'the day the clocks go back: both 1 o\'clock hours are hour 1 of that day');
    const d = (await t.owner("select runs from public.stat_days where kind = 'all' and day = date '2026-11-01'")).rows[0];
    ok(d && d.runs === x.filter((r) => r.day === '2026-11-01').length, 'and its 25 hours are one day');
  }
  ok(at('2026-03-08', 2) === 0 && at('2026-03-08', 3) >= 1 && at('2026-03-08', 1) >= 1, 'the day the clocks go forward: no hour 2');
  const lg = (await t.owner("select kind, runs, finishes, players, src from public.stat_days where day = date '2026-01-15' order by kind")).rows;
  ok(lg.length === 2 && lg.every((r) => r.src === 'log' && r.runs === 2 && r.finishes === 1 && r.players === 1), 'days before the tickets come from the game\'s notes, and say so');
  ok(!(await t.owner("select 1 from public.stat_days where src = 'log' and day > date '2026-03-07'")).rows.length, 'the notes are not used where there are tickets');
  ok(s14.days.every((d) => d.src === 'runs' || d.src === null), 'the tickets\' days are marked as such');
}

/* ----------------------------------------------------------------- tiles */
{
  const a = await j('select public.admin_activity() as j');
  const w = (span) => rows.filter((r) => r.ms > base - span);
  const eq = (key, span) => {
    const x = w(span);
    ok(a[key].players === uniq(x.map((r) => r.u)) && a[key].runs === x.length, key + ': ' + a[key].players + ' players, ' + a[key].runs + ' runs (expected ' + uniq(x.map((r) => r.u)) + ', ' + x.length + ')');
  };
  eq('m5', 4 * MIN); eq('m15', 15 * MIN); eq('h1', HOUR); eq('h3', 3 * HOUR); eq('h24', 24 * HOUR);
  ok(a.m15.players === 2 && a.h1.players === 4 && a.h3.players === 5 && a.h24.players === 6, 'the tiles: 2, 4, 5 and 6 players in 15 minutes, 1, 3 and 24 hours');
  ok(a.m15.day_ago.players === 1 && a.m15.day_ago.runs === 1, 'the same 15 minutes a day earlier: 1');
  ok(a.m15.maps.players === 1 && a.m15.week_ago.players === 1, 'map runs now and the same 15 minutes a week earlier: 1 and 1');
  const x = X(), x7 = inDays(x, dayAdd(today, -6), today), p7 = new Set(x7.map((r) => r.u));
  ok(a.d7.players === p7.size && a.d7.runs === x7.length, '7 days: players once each, from the roll-up (' + a.d7.players + ' / ' + p7.size + ')');
  const xb = inDays(x, dayAdd(today, -13), dayAdd(today, -7));
  ok(a.d7.before.players === uniq(xb.map((r) => r.u)) && a.d7.before.runs === xb.length, 'the 7 days before those');
  const x30 = inDays(x, dayAdd(today, -29), today);
  ok(a.d30.players === uniq(x30.map((r) => r.u)) && a.d30.runs === x30.length, '30 days');
  const old = new Set(x.filter((r) => r.day <= dayAdd(today, -7)).map((r) => r.u));
  ok(a.returning_7d === [...p7].filter((u) => old.has(u) || u === 0 /* Ada, in the notes */).length, 'returning players: played in these 7 days and before them (' + a.returning_7d + ')');
  ok(a.accounts === 12 && a.new_today === 2 && a.new_7d === 2, 'accounts: 12, 2 made today, 2 in 7 days (' + a.accounts + ', ' + a.new_today + ', ' + a.new_7d + ')');
  ok(a.new_7d_before === 1, 'and 1 in the 7 days before (Kit)');
  const xt = x.filter((r) => r.day === today);
  ok(a.today_span.runs === xt.length && a.today_span.players === uniq(xt.map((r) => r.u)), 'runs and players today (' + a.today_span.runs + ')');
  ok(a.first_day === '2026-01-15' && a.tz === TZ && typeof a.open_now === 'boolean', 'history begins with the first day known');
}

/* ------------------------------------------ maps, sittings, retention */
{
  const m = s14.maps.find((r) => r.id === MAP), x = rows.filter((r) => r.c === MAP);
  ok(s14.maps.length === seasonIds.length && m.starts === x.length && m.finishes === x.filter((r) => r.fin).length &&
    m.partials === x.filter((r) => r.part).length && m.players === uniq(x.map((r) => r.u)) && m.median_ms === 20000,
  'the map table: starts, finishes, part-runs, players and the median time');
  // sittings, worked out here: a gap of five minutes or more between starts begins a new one
  const from = dayAdd(today, -13), per = {};
  X().filter((r) => r.c && r.day >= from).forEach((r) => { (per[r.u] = per[r.u] || []).push(r.ms); });
  let n = 0, runs = 0;
  Object.values(per).forEach((a) => { a.sort((p, q) => p - q); a.forEach((ms, i) => { runs++; if (!i || ms - a[i - 1] >= 5 * MIN) n++; }); });
  ok(s14.sittings.sittings === n && Math.abs(s14.sittings.runs_avg - runs / n) < 0.051, 'sittings: ' + n + ' of them, ' + (runs / n).toFixed(1) + ' runs each (' + s14.sittings.sittings + ', ' + s14.sittings.runs_avg + ')');
  ok(sum(s14.sittings.hist, (h) => h.n) === n, 'the sittings by size add up');
  const c = s14.retention.find((r) => r.d === local(base - 8 * DAY).day);
  ok(c && c.signups === 1 && c.d0 === 1 && c.d1 === 1 && c.d7 === 1 && c.wk === 1 && c.d7_known, 'retention: Kit played on day 0, day 1 and day 7');
  const c0 = s14.retention.find((r) => r.d === today);
  ok(c0 && c0.signups === 2 && c0.d0 === 0 && !c0.d1_known, 'today\'s accounts: the next day is not known yet');
}

/* ------------------------------------------------- economy, medals, security */
{
  await t.owner(`insert into public.credit_events (uid, delta, kind) values ($1, 100, 'first_finish'), ($1, 1, 'run'), ($1, -100, 'box'), ($2, -2500, 'pass_tiers')`, [U[0], U[1]]);
  await t.owner(`insert into public.credit_events (uid, delta, kind, created_at) values ($1, 5000, 'purchase', now() - interval '40 days')`, [U[0]]);
  await t.owner(`insert into public.box_log (uid, free, boxes, results) values ($1, false, 2, '[]'), ($1, true, 1, '[]')`, [U[0]]);
  await t.owner(`insert into public.purchases (session_id, uid, credits, amount_cents, currency) values ('cs_a', $1, 30000, 100, 'usd'), ('cs_b', $1, 180000, 500, 'usd')`, [U[0]]);
  await t.owner(`insert into public.purchases (session_id, uid, credits, amount_cents, currency, refunded) values ('cs_c', $1, 30000, 100, 'usd', true)`, [U[0]]);
  await t.owner(`insert into public.medals (uid, course_id, tier, time_ms) values ($1, $2, 1, 30000), ($1, $2, 2, 29000), ($3, $2, 1, 31000)`, [U[0], MAP, U[1]]);
  await t.owner(`insert into public.security_events (kind, name, detail) values ('slow motion', '<img src=x>', 'x'), ('slow motion', 'b', 'y'), ('blocked', 'c', 'z')`);
  await t.owner(`insert into public.account_bans (uid, reason) values ($1, 'test')`, [U[8]]);
  const s = await j("select public.admin_stats('7') as j"), e = s.economy;
  ok(sum(e.credit_days, (d) => d.made) === 101 && sum(e.credit_days, (d) => d.spent) === 2600, 'credits made and spent a day, from the ledger (101, 2600)');
  const box = e.credit_kinds.find((k) => k.kind === 'box'), tiers = e.credit_kinds.find((k) => k.kind === 'pass_tiers');
  ok(box && Number(box.spent) === 100 && tiers && Number(tiers.spent) === 2500 && !e.credit_kinds.find((k) => k.kind === 'purchase'), 'by source and sink, within the range');
  ok(Number(e.in_pockets) === 101 - 2600 + 5000, 'and every credit in players\' pockets');
  ok(sum(e.box_days, (d) => d.opens) === 2 && sum(e.box_days, (d) => d.boxes) === 3 && sum(e.box_days, (d) => d.free) === 1, 'boxes opened');
  ok(e.purchases.n === 2 && Number(e.purchases.cents) === 600 && e.purchases.refunded === 1, 'purchases: 2 kept ($6.00), 1 refunded');
  ok(Array.isArray(e.pots) && e.pots.length >= 1 && e.pots.every((p) => 'amount' in p && 'holder' in p), 'the season\'s pots with their holders');
  ok(e.auctions.open === 0 && e.pass && 'players' in e.pass, 'auctions and the Race Pass');
  const m = s.maps.find((r) => r.id === MAP);
  ok(m.medals[0] === 2 && m.medals[1] === 1 && s.medals.tiers[0] === 2 && sum(s.medals.days, (d) => d.t1 + d.t2) === 3, 'medals by tier, a map and a day');
  ok(sum(s.security.events.filter((v) => v.kind === 'slow motion'), (v) => v.n) === 2 && s.security.account_bans === 1, 'security events a day by kind, bans in force');
  ok(s.modes && Array.isArray(s.modes.escape_best) && s.modes.eye_perf && 'runs' in s.modes.eye_perf, 'Escape, Eye of the Storm and its frame-rate record');
  const txt = JSON.stringify(s) + JSON.stringify(await j('select public.admin_activity() as j'));
  ok(!/device|"ip"|fp"|@chat7689|email/i.test(txt), 'nothing about computers, addresses or emails');
}

/* ------------------------------------- again and again, and after the tickets go */
{
  const snap = async () => JSON.stringify((await t.owner(`select (select jsonb_agg(to_jsonb(a) order by day, kind) from public.stat_days a) as d,
    (select jsonb_agg(to_jsonb(a) order by day, hour, kind) from public.stat_hours a) as h,
    (select count(*) from public.stat_seen) as s`)).rows[0]);
  const a1 = await snap();
  await j("select public.admin_stats('14') as j"); await j('select public.admin_activity() as j');
  ok(a1 === await snap(), 'rolling up again changes nothing');
  // a run that was still open yesterday finishes; a new player starts one now
  const ld = local(late.ms).day;
  const before = (await t.owner("select runs, finishes, players from public.stat_days where kind = 'all' and day = $1::date", [ld])).rows[0];
  await t.owner("update public.runs set status = 'done', counted = true, time_ms = 20000 where uid = $1 and status = 'open' and started_at = to_timestamp($2)", [U[3], late.ms / 1000]);
  late.st = 'done'; late.fin = true;
  rows.push({ u: 11, ms: Date.now() - 1000, kind: 'season', c: MAP, st: 'open', part: false, fin: false });
  await put([rows[rows.length - 1]]);
  const s = await checkSeries('14', 14, 'after more play');
  const after = (await t.owner("select runs, finishes, players from public.stat_days where kind = 'all' and day = $1::date", [ld])).rows[0];
  ok(after.finishes === before.finishes + 1 && (ld === today ? after.runs === before.runs + 1 : after.runs === before.runs), 'a run that finishes late is counted as finished');
  ok(s.days[13].new >= 1, 'a player whose account is new today is a new player');
  // every ticket gone: the history stays
  const keep = JSON.stringify([s.days, s.weeks, s.players, s.hod]), a2 = await snap();
  const d7 = (await j('select public.admin_activity() as j')).d7;
  await t.owner('delete from public.runs'); await t.owner('delete from public.escape_runs'); await t.owner('delete from public.eye_runs'); await t.owner('delete from public.run_log');
  const s2 = await j("select public.admin_stats('14') as j");
  ok(JSON.stringify([s2.days, s2.weeks, s2.players, s2.hod]) === keep && a2 === await snap(), 'with every ticket deleted the days, weeks, players and hours are as they were');
  ok(JSON.stringify((await j('select public.admin_activity() as j')).d7) === JSON.stringify(d7), 'and so is the 7-day tile');
  ok(sum(s2.hours24, (h) => h.runs) === 0 && s2.sittings.sittings === 0, 'what is read from the tickets themselves is empty, not an error');
  ok((await t.as('Ada', 'select count(*)::int as n from public.stat_seen')).rows[0].n === 0 &&
     (await t.as('Ada', 'select count(*)::int as n from public.stat_days')).rows[0].n === 0 &&
     (await t.as(null, 'select count(*)::int as n from public.stat_hours')).rows[0].n === 0, 'no player can read the roll-up tables');
  ok(/row-level security|permission denied/.test(await t.err('Ada', "insert into public.stat_days (day, kind, runs) values (current_date, 'all', 999999)") || ''), 'or write them');
}

/* ------------------------------------------------------- an empty database */
{
  await t.owner('delete from public.stat_days'); await t.owner('delete from public.stat_hours'); await t.owner('delete from public.stat_seen');
  const s = await j("select public.admin_stats('30') as j"), a = await j('select public.admin_activity() as j');
  ok(s.days.length === 30 && sum(s.days, (d) => d.runs) === 0 && s.hod.length === 24 && s.weeks.length === 0 && a.m15.players === 0 && a.d7.players === 0 && a.history_days === 0,
    'no play at all: zeros, not errors');
}

/* -------------------------------------------------------------- timings */
if (!process.argv.includes('quick')) {
  await t.owner(`insert into public.runs (uid, course_id, started_at, ended_at, time_ms, status, counted, partial, wall_ms)
    select ('00000000-0000-4000-8000-' || lpad((i % 400)::text, 12, '0'))::uuid,
      case when i % 10 < 7 then $1 || ((i % 16) + 1) when i % 10 = 7 then 'd20261120' when i % 10 = 8 then 'u7' else 'p20261120' end,
      now() - (i * 24.0) * interval '1 second', now() - (i * 24.0 - 20) * interval '1 second', 20000 + i % 5000,
      case when i % 3 = 0 then 'void' else 'done' end, i % 3 <> 0, i % 9 = 0, 20500
    from generate_series(1, 50000) i`, [MAP.replace(/[0-9]+$/, '')]);
  await t.owner(`insert into public.credit_events (uid, delta, kind, created_at)
    select ('00000000-0000-4000-8000-' || lpad((i % 400)::text, 12, '0'))::uuid, 1, 'run', now() - (i * 24.0) * interval '1 second' from generate_series(1, 50000) i`);
  await t.owner('analyze');
  const time = async (label, sql) => { const t0 = performance.now(); const r = await j(sql); const ms = Math.round(performance.now() - t0); console.log('  ' + label + ': ' + ms + ' ms'); return [ms, r]; };
  console.log('50 000 runs over the last two weeks, 400 players (PGlite):');
  const [m1, a1] = await time('admin_activity, first use (rolls up all 14 days)', 'select public.admin_activity() as j');
  const [m2] = await time('admin_activity again', 'select public.admin_activity() as j');
  const [m3, s3] = await time("admin_stats('14')", "select public.admin_stats('14') as j");
  const [m4] = await time("admin_stats('30')", "select public.admin_stats('30') as j");
  const [m5] = await time("admin_stats('season')", "select public.admin_stats('season') as j");
  ok(sum(s3.days, (d) => d.runs) >= 49000 && s3.players === 400 && a1.d30.players === 400, 'the 50 000 runs are all there, 400 players once each');
  ok(m1 < 30000 && m2 < 10000 && m3 < 15000 && m4 < 15000 && m5 < 15000, 'each call answers in seconds');
}
done();
