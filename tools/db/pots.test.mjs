// The season pots: five purses (the season's and one a section) that grow
// with every counted run on a season map and are paid once, at the season's
// end, to whoever leads. (Not the daily "Pot map": that is modes.test.mjs.)
import { makeDb, ok, done } from './db.mjs';
import fs from 'fs';
const t = await makeDb();
const DEV = (k) => String(k).repeat(32).slice(0, 32);
const set = (key, v) => t.owner('insert into public.settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value', [key, JSON.stringify(v)]);
await set('hours', { on: false });
for (const n of ['Ana', 'Ben', 'Cy', 'Dee', 'Eve', 'Fay']) await t.mkUser(n);
const IDS = Array.from({ length: 16 }, (_, k) => 's5c' + (k + 1));
const rule = async (id) => (await t.owner('select * from public.course_rules where course_id = $1', [id])).rows[0];
const start = async (name, course) => (await t.one(name, 'select public.start_run($1, $2, $3, false) as j', [course, DEV(name.charCodeAt(0) % 10), 'fp'])).j;
const age = (run, ms) => t.owner("update public.runs set started_at = now() - ($2 || ' milliseconds')::interval where id = $1", [run, String(ms)]);
async function finish(name, course) {
  const s = await start(name, course), r = await rule(course), ms = r.floor_ms + 1500;
  if (!s.ok) throw new Error(JSON.stringify(s));
  await age(s.run, ms);
  return (await t.one(name, 'select public.finish_run($1, $2, 100, false) as j', [s.run, ms])).j;
}
/** a run given up after 80% of the road, along the map's own checkpoints */
async function partial(name, course) {
  const s = await start(name, course), r = await rule(course), ms = r.floor_ms;
  if (!s.ok) throw new Error(JSON.stringify(s));
  const pts = [[r.sx, r.sz]], upto = Math.ceil(0.8 * r.cps.length / 3);
  for (let j = 0; j < upto; j++) pts.push([r.cps[j * 3], r.cps[j * 3 + 1]]);
  const seg = [0];
  for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const n = Math.ceil(ms * 5 / 1000), out = [];
  for (let k = 0; k < n; k++) {
    const d = seg[seg.length - 1] * k / (n - 1);
    let i = 1; while (i < seg.length - 1 && seg[i] < d) i++;
    const u = seg[i] > seg[i - 1] ? (d - seg[i - 1]) / (seg[i] - seg[i - 1]) : 0;
    out.push((pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * u).toFixed(1), (pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * u).toFixed(1));
  }
  await age(s.run, ms);
  return (await t.one(name, 'select public.partial_run($1, $2) as j', [s.run, JSON.stringify({ t: ms, focus: 100, path: out.join(',') })])).j;
}
const pots = async (name) => (await t.one(name, 'select public.season_pots() as j')).j;
const pot = (j, k) => j.pots.find((x) => x.pot === k);
const best = (name, course, ms, at) => t.owner('insert into public.bests (uid, course_id, display_name, time_ms, updated_ms) values ($1, $2, $3, $4, $5) on conflict (uid, course_id) do update set time_ms = excluded.time_ms, updated_ms = excluded.updated_ms',
  [t.users[name], course, name, ms, at]);
const credits = async (name, kind) => Number((await t.owner('select coalesce(sum(delta), 0) as n from public.credit_events where uid = $1 and kind = $2', [t.users[name], kind])).rows[0].n);
const SEASON = (await t.owner('select public._season_now() as n')).rows[0].n;

// --- before anyone drives
let P = await pots('Ana');
ok(P.on === true && P.season === SEASON && P.pots.length === 5, 'five pots: four sections and the season ' + JSON.stringify(P).slice(0, 200));
ok([0, 1, 2, 3].every((k) => pot(P, k).amount === 1000 && pot(P, k).open && pot(P, k).maps === 4) && pot(P, 4).amount === 2500 && pot(P, 4).maps === 16,
  'each starts at its base: 1 000 a section, 2 500 for the season');
ok(P.pots.every((x) => x.leader === null && x.mine === false && x.me === null && x.today === 0), 'no leaders yet, nothing grown today');

// --- growth: a finished run and a partial run, each on a season map
let f = await finish('Ana', 's5c1');
ok(f.ok && f.pot && f.pot.sec === 0 && f.pot.section === 2 && f.pot.season === 1, 'a finished run on a season map adds 2 to its section\'s pot and 1 to the season\'s ' + JSON.stringify(f.pot));
f = await partial('Ben', 's5c5');
ok(f.ok && f.partial && f.pot && f.pot.sec === 1 && f.pot.section === 2 && f.pot.season === 1, 'so does a counted partial run ' + JSON.stringify(f.pot));
P = await pots('Ana');
ok(pot(P, 0).amount === 1002 && pot(P, 1).amount === 1002 && pot(P, 2).amount === 1000 && pot(P, 4).amount === 2502, 'the pots show it: ' + P.pots.map((x) => x.amount).join(' '));
ok(pot(P, 0).today === 2 && pot(P, 4).today === 2 && pot(P, 2).today === 0 && P.fed === 1 && P.limit === 200, 'and how much each grew today, and how many of my runs fed them');
// yesterday's growth is not today's
await t.owner("update public.season_pots set day = '20200101' where pot = 0");
ok(pot(await pots('Ana'), 0).today === 0 && pot(await pots('Ana'), 0).amount === 1002, 'what a pot grew on another day is not "today"');

// --- what adds nothing
{
  const before = (await pots('Ana')).pots.map((x) => x.amount).join(' ');
  // a retired map (a finish on it still counts as a run, but it is no season map)
  f = await finish('Cy', 's4c1');
  ok(f.ok && f.earned && f.pot === null, 'a retired map feeds no pot');
  // a player's own track
  const tr = (await t.owner("insert into public.user_tracks (uid, name, is_public, width, pieces, len_m) values ($1, 'Long Road', true, 12, '[[\"S\", 400]]', 400) returning id", [t.users.Ana])).rows[0].id;
  await t.owner("insert into public.course_rules (course_id, sx, sy, sz, fx, fy, fz, gate_r, floor_ms, ref_ms, len_m) values ($1, 0, 0, 0, 0, 0, 400, 12, 8000, 12000, 400)", ['u' + tr]);
  f = await finish('Cy', 'u' + tr);
  ok(f.ok && f.pot === null, 'a player\'s track feeds no pot');
  // today's daily map
  const d = (await t.owner("select 'd' || public._daily_today() as id")).rows[0].id, rd = await rule(d);
  const run = (await t.owner('insert into public.runs (uid, course_id, device_id) values ($1, $2, $3) returning id', [t.users.Cy, d, DEV(3)])).rows[0].id;
  await age(run, rd.floor_ms + 1000);
  f = (await t.one('Cy', 'select public.finish_run($1, $2, 100, false) as j', [run, rd.floor_ms + 1000])).j;
  ok(f.ok && f.earned && f.pot === null, 'the daily map feeds no pot ' + JSON.stringify(f.pot));
  // refused runs: too fast, out of focus, someone else's ticket
  let s = await start('Cy', 's5c2'); await age(s.run, 3000);
  f = (await t.one('Cy', 'select public.finish_run($1, 3000, 100, false) as j', [s.run])).j;
  ok(!f.ok, 'a finish faster than the map allows is refused');
  s = await start('Cy', 's5c2'); await age(s.run, 30000);
  f = (await t.one('Cy', 'select public.finish_run($1, 30000, 10, false) as j', [s.run])).j;
  ok(!f.ok, 'and one out of focus');
  ok((await pots('Ana')).pots.map((x) => x.amount).join(' ') === before, 'none of that moved a pot: ' + before);
}

// --- one player's runs feed the pots only so many times a day
await set('season_pots', { per_player_day: 3 });
f = await finish('Ana', 's5c2'); const f3 = await partial('Ana', 's5c2');
ok(f.pot && f3.pot, 'the 2nd and 3rd run of the day still add');
f = await finish('Ana', 's5c2');
ok(f.ok && f.earned && f.credited !== undefined && f.pot === null, 'the 4th counts as a run but adds nothing to the pots ' + JSON.stringify(f.pot));
P = await pots('Ana');
ok(pot(P, 0).amount === 1006 && pot(P, 4).amount === 2504 && P.fed === 3 && P.limit === 3, 'the pots stand where the 3rd left them: ' + pot(P, 0).amount + ' ' + pot(P, 4).amount);
f = await finish('Dee', 's5c2');
ok(f.pot && f.pot.section === 2, 'another player\'s runs still add');
await t.owner("update public.season_pot_days set day = '20200101' where uid = $1", [t.users.Ana]);
f = await finish('Ana', 's5c2');
ok(f.pot !== null, 'and tomorrow mine do again');
// --- a pot stops at its ceiling
P = await pots('Ana');
await set('season_pots', { ceiling: pot(P, 4).amount + 1 });
f = await finish('Fay', 's5c3'); const g2 = await finish('Fay', 's5c3');
ok(f.pot.season === 1 && g2.pot.season === 0 && g2.pot.section === 2, 'the season pot takes the 1 that fits, then no more; the section\'s still grows ' + JSON.stringify([f.pot, g2.pot]));
ok(pot(await pots('Ana'), 4).amount === pot(P, 4).amount + 1, 'it stands at the ceiling');
// --- the switch
await set('season_pots', { on: false });
f = await finish('Fay', 's5c3');
ok(f.ok && f.pot === null && (await pots('Ana')).on === false && (await pots('Ana')).pots.length === 0, 'switched off: nothing grows and nothing is shown');
await t.owner("delete from public.settings where key = 'season_pots'");

// --- leaders: the game's own standings (most maps, then the lowest total; banned drivers never)
await best('Ana', 's5c1', 20000, 1000);
await best('Ben', 's5c1', 21000, 1100); await best('Ben', 's5c2', 22000, 1200); await best('Ben', 's5c3', 23000, 1300);
await best('Cy', 's5c9', 30000, 5000); await best('Dee', 's5c9', 30000, 4000);          // level: Dee got there first
await best('Eve', 's5c13', 15000, 2000); await best('Ana', 's5c13', 19000, 2100);
await t.owner('update public.profiles set banned = true where id = $1', [t.users.Eve]);
P = await pots('Ben');
ok(pot(P, 0).mine === true && pot(P, 0).leader.n === 'Ben' && pot(P, 0).leader.count === 3 && pot(P, 0).leader.total_ms === 66000, 'the leader of a section sees the pot is theirs ' + JSON.stringify(pot(P, 0)));
ok(pot(P, 4).mine === true && pot(P, 4).leader.n === 'Ben' && pot(P, 2).mine === false && pot(P, 2).me === null, 'and of the season; other sections are not');
P = await pots('Ana');
ok(pot(P, 0).mine === false && pot(P, 0).leader.n === 'Ben' && pot(P, 0).me.count === 1 && pot(P, 0).me.total_ms === 20000, 'a chaser sees the leader and their own standing ' + JSON.stringify(pot(P, 0).me));
ok(pot(P, 4).me.count === 2 && pot(P, 4).me.total_ms === 39000 && pot(P, 4).leader.count === 3, 'over the season too');
ok(pot(P, 1).leader === null && pot(P, 1).mine === false, 'a section nobody has a time in has no leader');
ok(pot(P, 2).leader.n === 'Dee', 'between equals the one who got there first leads: ' + pot(P, 2).leader.n);
ok(pot(P, 3).leader.n === 'Ana' && pot(P, 3).mine === true, 'a banned driver is never the leader: ' + pot(P, 3).leader.n);
ok(/suspended/.test(await t.err('Eve', 'select public.season_pots()') || ''), 'and a banned player is shown nothing');
ok(/permission denied/.test(await t.err(null, 'select public.season_pots()') || ''), 'nor is anyone signed out');

// --- no way in for a client
for (const who of ['Ana', null]) {
  for (const q of ["select public._season_pot_add('" + t.users.Ana + "', 's5c1')", "select public._season_pots_pay('Season 4', '[]', '[]')",
    "select public.close_season('Season 4', array['s5c1'], array['x'])", "select public._season_pot_amount(4, 0)", "select public._season_pot_rule()",
    "select * from public._season_stand(array['s5c1'])"]) {
    ok(/permission denied/.test(await t.err(who, q) || ''), (who || 'signed out') + ' cannot call ' + q.slice(14, 44));
  }
  const b = (await t.owner('select coalesce(sum(added), 0)::int n from public.season_pots')).rows[0].n;
  await t.err(who, 'update public.season_pots set added = added + 5000');
  const e1 = await t.err(who, 'insert into public.season_pots (season, pot, added) values (99, 0, 5000)');
  const e2 = await t.err(who, "insert into public.season_pot_wins (season, pot, label, uid, name, amount) values (99, 0, 'x', '" + t.users.Ana + "', 'Ana', 5000)");
  ok((await t.owner('select coalesce(sum(added), 0)::int n from public.season_pots')).rows[0].n === b && e1 && e2, (who || 'signed out') + ' cannot write to the pots or the winners');
  ok(((await t.err(who, 'select * from public.season_pot_days')) !== null) || (await t.as(who, 'select * from public.season_pot_days')).rows.length === 0, (who || 'signed out') + ' cannot read who fed them');
}
await t.err('Ana', "insert into public.settings (key, value) values ('season_pots', '{\"ceiling\": 9999999}')");
ok((await t.owner("select count(*)::int n from public.settings where key = 'season_pots'")).rows[0].n === 0, 'a player cannot change the amounts');

// --- a season whose maps are rows: a section that hasn't opened shows only when it opens
{
  await t.owner(`insert into public.season_maps (id, season, section, pos, opens_at, name) values
    ('s9a1', $1, 0, 0, now() - interval '1 day', 'Open Road'), ('s9b1', $1, 1, 0, now() + interval '1 day', 'Secret Road')`, [SEASON]);
  for (const id of ['s9a1', 's9b1']) {
    await t.owner(`insert into public.course_rules (course_id, sx, sy, sz, fx, fy, fz, gate_r, floor_ms, ref_ms, len_m, cps)
      select $1, sx, sy, sz, fx, fy, fz, gate_r, floor_ms, ref_ms, len_m, cps from public.course_rules where course_id = 's5c1'`, [id]);
  }
  await best('Cy', 's9b1', 9000, 1);                        // (a time that somehow sits on the closed map)
  const b1 = (await t.owner('select coalesce((select added from public.season_pots where season = $1 and pot = 1), 0)::int n', [SEASON])).rows[0].n;
  P = await pots('Ana');
  const c = pot(P, 1);
  ok(P.pots.length === 3 && pot(P, 0).open && pot(P, 4).open && pot(P, 4).maps === 1, 'the open section and the season: ' + P.pots.map((x) => x.pot + ':' + x.open).join(' '));
  ok(c.open === false && typeof c.opens_at === 'number' && c.opens_at > P.now && Object.keys(c).sort().join() === 'open,opens_at,pot',
    'a closed section says when it opens and nothing else: ' + JSON.stringify(c));
  ok(!/Secret|Cy|s9b1/.test(JSON.stringify(P)), 'no name, no leader, no map of it');
  const st = await start('Ana', 's9b1');
  ok(!st.ok, 'no run starts on a closed map');
  const run = (await t.owner('insert into public.runs (uid, course_id, device_id) values ($1, $2, $3) returning id', [t.users.Ana, 's9b1', DEV(1)])).rows[0].id;
  await age(run, 30000);
  f = (await t.one('Ana', 'select public.finish_run($1, 30000, 100, false) as j', [run])).j;
  ok(!f.ok && (await t.owner('select coalesce((select added from public.season_pots where season = $1 and pot = 1), 0)::int n', [SEASON])).rows[0].n === b1, 'and its pot does not grow before it opens');
  f = await partial('Ana', 's9a1');
  ok(f.ok && f.pot && f.pot.sec === 0, 'the open map feeds its section\'s pot');
  await t.owner("delete from public.season_maps where id in ('s9a1', 's9b1')");
  await t.owner("delete from public.bests where course_id = 's9b1'");
}

// --- the season's end: each pot to its leader, once
f = await partial('Cy', 's5c9'); const f13 = await partial('Cy', 's5c13');
ok(f.pot && f.pot.sec === 2 && f13.pot && f13.pot.sec === 3, 'sections 3 and 4 have grown too');
P = await pots('Ana');
const A = [0, 1, 2, 3, 4].map((k) => pot(P, k).amount);
ok(A[1] > 1000 && pot(P, 1).leader === null, 'section 2\'s pot has grown but has no leader');
const cr0 = { Ana: await credits('Ana', 'season_pot'), Ben: await credits('Ben', 'season_pot') };
const NAMES = IDS.map((id) => 'Map ' + id);
const award = (await t.owner('select public.close_season($1, $2, $3) as j', ['Season ' + SEASON, IDS, NAMES])).rows[0].j;
const wins = (await t.owner('select * from public.season_pot_wins order by pot')).rows;
ok(wins.length === 4 && wins.map((w) => w.pot).join() === '0,2,3,4', 'four pots are paid; the one with no leader is not: ' + wins.map((w) => w.pot + ':' + w.name + ':' + w.amount).join(' '));
ok(wins[0].name === 'Ben' && wins[0].amount === A[0] && wins[3].name === 'Ben' && wins[3].amount === A[4], 'Ben takes section 1\'s and the season\'s (one player can win several)');
ok(wins[1].name === 'Dee' && wins[1].amount === A[2], 'the tie goes the way the standings had it: ' + wins[1].name);
ok(wins[2].name === 'Ana' && wins[2].amount === A[3], 'the banned leader is passed over: ' + wins[2].name);
ok((await credits('Ben', 'season_pot')) === cr0.Ben + A[0] + A[4] && (await credits('Ana', 'season_pot')) === A[3] && (await credits('Dee', 'season_pot')) === A[2]
   && (await credits('Eve', 'season_pot')) === 0 && (await credits('Cy', 'season_pot')) === 0, 'the credits are in the winners\' accounts, and nobody else\'s');
ok(wins.every((w) => w.season === SEASON && w.label === 'Season ' + SEASON), 'the record says which season');
ok(Array.isArray(award.pots) && award.pots.length === 4 && award.pots[0].n === 'Ben' && award.pots[0].amount === A[0] && award.pots[3].pot === 4,
  'and the season\'s awards carry the pots for the game to show ' + JSON.stringify(award.pots));
ok((await t.one('Ana', "select data -> 'pots' as j from public.season_awards where season = $1", ['final:Season ' + SEASON])).j.length === 4
  && (await t.as('Ana', 'select * from public.season_pot_wins')).rows.length === 4, 'players can read who won them');
// closing again, and running the whole file again: nothing twice
const total = async () => Number((await t.owner("select coalesce(sum(delta), 0) n from public.credit_events where kind = 'season_pot'")).rows[0].n);
const paid = await total();
ok(paid === A[0] + A[2] + A[3] + A[4], 'paid in all: ' + paid);
const again = (await t.owner('select public.close_season($1, $2, $3) as j', ['Season ' + SEASON, IDS, NAMES])).rows[0].j;
ok((await total()) === paid && again.pots.length === 4 && again.pots[3].amount === A[4], 'closing the season again pays nothing more, and keeps the record');
await best('Fay', 's5c5', 9000, 1);                       // a leader for the unpaid pot, after the close
await t.owner('select public.close_season($1, $2, $3)', ['Season ' + SEASON, IDS, NAMES]);
ok((await total()) === paid + A[1] && (await credits('Fay', 'season_pot')) === A[1], 'a pot not yet paid goes out when a later close finds its leader, once');
await t.owner('select public.close_season($1, $2, $3)', ['Season ' + SEASON, IDS, NAMES]);
await t.db.exec(fs.readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8'));
ok((await total()) === paid + A[1] && (await t.owner('select count(*)::int n from public.season_pot_wins')).rows[0].n === 5, 'running schema.sql again pays nothing twice');
// the next season starts from the base
P = await pots('Ana');
ok(P.season === SEASON + 1 && pot(P, 4).amount === 2500 && pot(P, 0).amount === 1000, 'the next season\'s pots start again from the base');
// an old season that never had pots: nothing
await t.owner("select public.close_season('Season 2', array['s3c1', 's3c2', 's3c3', 's3c4'], array['a', 'b', 'c', 'd'])");
ok((await total()) === paid + A[1], 'closing an old season again pays nothing');
// switched off at the close: nothing is paid
{
  f = await finish('Ana', 's5c1');
  ok(f.pot && f.pot.sec === 0, 'the new season\'s pot grows');
  await set('season_pots', { on: false });
  const aw = (await t.owner('select public.close_season($1, $2, $3) as j', ['Season ' + (SEASON + 1), IDS, NAMES])).rows[0].j;
  ok((await total()) === paid + A[1] && aw.pots.length === 0, 'with the pots switched off a close pays none');
  await t.owner("delete from public.settings where key = 'season_pots'");
}
// a season with a name of its own: paid at its first close, and a second close does not reach into the next season's pots
{
  const s6 = (await t.owner('select public._season_now() as n')).rows[0].n;
  await finish('Dee', 's5c1');
  const amt = (await pots('Ana')).pots.filter((x) => x.pot === 0 || x.pot === 4).reduce((a, x) => a + x.amount, 0), t0 = await total();
  let aw = (await t.owner('select public.close_season($1, $2, $3) as j', ['Autumn Cup', IDS, NAMES])).rows[0].j;
  ok((await total()) === t0 + amt && aw.pots.length === 2 && (await t.owner('select count(*)::int n from public.season_pot_wins where season = $1', [s6])).rows[0].n === 2,
    'a season with its own name pays its pots at its close: ' + JSON.stringify(aw.pots));
  await finish('Dee', 's5c1');
  aw = (await t.owner('select public.close_season($1, $2, $3) as j', ['Autumn Cup', IDS, NAMES])).rows[0].j;
  ok((await total()) === t0 + amt && aw.pots.length === 2 && (await t.owner('select count(*)::int n from public.season_pot_wins where season > $1', [s6])).rows[0].n === 0,
    'closing it again leaves the pots of the next season alone');
}
done();
