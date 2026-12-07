// Releasing a season whose maps come from the server (Season 5):
// 1. schema.sql can be run days early: Season 4 stays open, untouched.
// 2. When the first section's opening time comes the season is 5 by the
//    clock; the first sign-in or run closes Season 4, exactly once (awards,
//    pots, a new Race Pass); running the file again changes nothing more.
//    settings 'season' = {"n": 5} and a run of the file do the same.
// 3. Later seasons close themselves the same way, from their rows.
// 4. Storm Royale's switch (settings 'royale'), as season_maps() tells it.
// 5. The page that is live today (`git show main:index.html`, admin.html)
//    against this schema: every call it makes still has a function that
//    takes those arguments, the tables it reads still have those columns,
//    and a run, a best, an Escape run and the pass answer as it expects.
// Needs recs.json (cd ../sim && node recs.js > ../db/recs.json).
import { readFileSync } from 'fs';
import { execSync } from 'child_process';
import { makeDb, ok, done } from './db.mjs';
const recs = JSON.parse(readFileSync(new URL('./recs.json', import.meta.url), 'utf8'));
const rec = (id) => recs.filter((r) => r.id === id && !r.dnf).sort((a, b) => a.ms - b.ms);
const schema = readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8');
const S4IDS = Array.from({ length: 16 }, (_, k) => 's5c' + (k + 1));
const shift = (samples, dx) => (dx ? samples.split(',').map((v, i) => (i % 8 === 0 ? (Number(v) + dx).toFixed(2) : v)).join(',') : samples);

async function world() {
  const t = await makeDb();
  const own = (sql, p) => t.owner(sql, p);
  await own("insert into public.access_codes (code, label, expires_at) values ('OPENOPEN', 'tests', now() + interval '1 day')");
  const DEV = {}; let devN = 700;
  const dev = (n) => DEV[n] || (DEV[n] = (devN++).toString(16).padStart(32, '0'));
  const player = async (n) => { await t.mkUser(n); await t.one(n, "select public.redeem_access('OPENOPEN') as j"); };
  const drive = async (n, course, samples, ms) => {
    const s = (await t.one(n, "select public.start_run($1, $2, 'fp', false) as j", [course, dev(n)])).j;
    if (!s.ok) return { s };
    await own('update public.runs set started_at = now() - make_interval(secs => $2) where id = $1', [s.run, ms / 1000]);
    const f = (await t.one(n, 'select public.finish_run($1, $2, 100, false) as j', [s.run, ms])).j;
    if (!f.ok) return { s, f };
    const b = (await t.one(n, 'select public.submit_best($1, $2, $3, 2::smallint, $4) as j', [course, ms, samples, s.run])).j;
    return { s, f, b };
  };
  // next season's maps, as the private file loads them (made-up roads on Season 4's rules)
  const load = async (season, prefix) => {
    await own(`insert into public.course_rules (course_id, sx, sy, sz, fx, fy, fz, gate_r, floor_ms, ref_ms, len_m, cps, bots)
      select $1::text || substr(course_id, 4), sx, sy, sz, fx, fy, fz, gate_r, floor_ms, ref_ms, len_m, cps, bots
      from public.course_rules where course_id ~ '^s5c[0-9]+$'`, [prefix]);
    await own(`insert into public.season_maps (id, season, section, pos, name, data)
      select $2::text || k, $1::integer, (k - 1) / 4, (k - 1) % 4, 'Road ' || $1::integer || '-' || k, jsonb_build_object('w', 14, 'steps', jsonb_build_array('S', 'T', k), 'look', 4)
      from generate_series(1, 16) k`, [season, prefix]);
  };
  const v = async (sql, p) => (await own(sql, p)).rows[0];
  const state = async () => ({
    now: (await v('select public._season_now() as x')).x,
    pass: (await v('select public._pass_season() as x')).x,
    maps: (await v('select public._season_maps() as x')).x,
    closed4: (await v("select count(*)::int as x from public.season_awards where season = 'final:Season 4'")).x,
    finals: (await v("select count(*)::int as x from public.season_awards where season like 'final:%'")).x
  });
  return { t, own, dev, player, drive, load, v, state };
}

// ================================================================ 1-3: the season's end
{
  const W = await world(), { t, own, drive, state, v } = W;
  for (const n of ['Ann', 'Bob', 'Cyd']) await W.player(n);
  const R1 = rec('s5c1'), R2 = rec('s5c2');
  // Season 4 is being played
  ok((await drive('Ann', 's5c1', R1[0].samples, R1[0].ms)).b.improved === true, 'Season 4: Ann sets a time on s5c1');
  ok((await drive('Bob', 's5c1', shift(R1[1].samples, 0.6), R1[1].ms)).b.improved === true, 'and Bob a slower one');
  ok((await drive('Ann', 's5c2', R2[0].samples, R2[0].ms)).b.improved === true, 'Ann on s5c2 as well');
  let s = await state();
  ok(s.now === 4 && s.pass === 'P3' && s.maps.join() === S4IDS.join() && s.closed4 === 0, 'the schema alone (run twice already): Season 4 is the season, not closed ' + JSON.stringify([s.now, s.pass, s.closed4]));
  const potsBefore = JSON.stringify((await own('select season, pot, added from public.season_pots order by 1, 2')).rows);
  ok(/"season":4/.test(potsBefore), 'its pots are growing: ' + potsBefore);
  const boards = async () => (await v("select md5(string_agg(uid::text || course_id || time_ms, ',' order by course_id, time_ms)) as x from public.bests")).x;
  const b0 = await boards();

  // ---- (a) the maps are loaded, a date is set, the file is run again, days early
  await W.load(5, 's6c');
  let e = null; try { await own("select * from public.set_season_opening(5, date '2026-11-02')"); } catch (x) { e = x.message; }
  ok(/already passed/.test(e || '') && (await v('select count(opens_at)::int as x from public.season_maps')).x === 0, 'a date that has passed is refused (it would begin the season this minute): ' + e);
  const far = (await own("select * from public.set_season_opening(5, (now() at time zone 'America/Los_Angeles')::date + 28 + (8 - extract(isodow from (now() at time zone 'America/Los_Angeles')::date + 28)::integer) % 7)")).rows;
  ok(far.length === 4 && /^Mon /.test(far[0].opens_pacific), 'a Monday four weeks off is set: ' + far.map((r) => r.opens_pacific).join(' | '));
  await t.db.exec(schema); await t.db.exec(schema);
  await t.one('Cyd', "select public.touch_device($1, 'fp') as j", [W.dev('Cyd')]);
  const d1 = await drive('Cyd', 's5c1', shift(R1[2].samples, -0.6), R1[2].ms);
  s = await state();
  ok(s.now === 4 && s.pass === 'P3' && s.closed4 === 0 && s.maps.join() === S4IDS.join(), 'maps loaded, date set, file run twice more, a sign-in and a run: Season 4 is still open');
  ok(d1.f.ok && d1.f.credited === true && d1.b.improved === true && (await boards()) !== b0, 'and still takes runs, pays its credit and keeps its boards');
  ok((await drive('Cyd', 's6c1', R1[2].samples, R1[2].ms)).s.error === 'unopened', 'Season 5\'s maps take no run before their day');
  ok((await t.one('Ann', 'select public.season_maps() as j')).j.maps.length === 0, 'and players are told nothing of them');
  const table = async () => JSON.stringify((await v('select jsonb_agg(public._pass_reward(t % 2 = 0, t) order by t) as x from generate_series(1, 50) t')).x);
  const table4 = await table();
  ok(/title:grinder/.test(table4) && !/s5-/.test(table4), 'the Race Pass pays from Season 4\'s table');

  // ---- (b) 8:30 on the day (the opening times as they will be then)
  await own("update public.season_maps set opens_at = now() - interval '1 minute' + ((section) || ' days')::interval where season = 5");
  s = await state();
  ok(s.now === 5 && s.closed4 === 0 && s.pass === 'P3', 'the first section\'s time has come: the season is 5 by the clock, before anyone has done anything');
  const sm = (await t.one('Ann', 'select public.season_maps() as j')).j;
  ok(sm.season === 5 && sm.maps.length === 16 && sm.maps.filter((m) => m.open).map((m) => m.id).join() === 's6c1,s6c2,s6c3,s6c4', 'players get sixteen places, section A open, with nobody at the SQL Editor');
  ok(await table() === table4, 'in that moment a Season 4 pass still pays from its own table');
  const b1 = await boards();
  // the first sign-in closes Season 4
  await t.one('Bob', "select public.touch_device($1, 'fp') as j", [W.dev('Bob')]);
  s = await state();
  ok(s.closed4 === 1 && s.pass === 'P4' && s.now === 5 && s.finals === 4, 'the first sign-in after it closes Season 4 and begins a new Race Pass ' + JSON.stringify([s.closed4, s.pass, s.finals]));
  const aw = (await v("select data as x from public.season_awards where season = 'final:Season 4'")).x;
  ok(aw.maps === 16 && aw.podium[0].n === 'Ann' && aw.podium[0].count === 2 && aw.mapPodiums[0].name === 'Fifth Avenue' && aw.mapPodiums[4].name === 'Champs-Élysées'
    && aw.mapPodiums[0].podium.map((p) => p.n).join() === 'Ann,Bob,Cyd' && aw.sections.length === 4 && aw.sections[0].podium[0].n === 'Ann',
    'its award: Ann the champion, s5c1\'s podium Ann, Bob, Cyd, the maps by name ' + JSON.stringify(aw.podium));
  const wins = (await own('select pot, name, amount from public.season_pot_wins where season = 4 order by pot')).rows;
  const paid = async () => (await v("select count(*)::int as n, coalesce(sum(delta), 0)::int as c from public.credit_events where kind = 'season_pot'"));
  const p1 = await paid();
  ok(wins.length >= 2 && wins.every((w) => w.name === 'Ann' && w.amount > 0) && p1.n === wins.length && JSON.stringify(aw.pots.map((x) => x.pot)) === JSON.stringify(wins.map((w) => w.pot)),
    'Season 4\'s pots are paid to their leaders: ' + JSON.stringify(wins));
  ok((await boards()) === b1, 'its boards are as they were');
  ok(await table() !== table4, 'the new pass pays from Season 5\'s table');
  // Season 5 is played
  const d5 = await drive('Bob', 's6c1', R1[1].samples, R1[1].ms);
  ok(d5.s.ok && d5.f.ok && d5.f.earned === true && d5.f.bonus === 100 && d5.f.pot && d5.f.pot.sec === 0 && d5.b.improved === true, 'a Season 5 map takes a run, pays the first finish, feeds its pots and takes a time ' + JSON.stringify(d5).slice(0, 400));
  ok((await drive('Bob', 's6c5', R1[1].samples, R1[1].ms)).s.error === 'unopened', 'tomorrow\'s section does not');
  ok((await state()).maps.join() === 's6c1,s6c2,s6c3,s6c4', 'the season\'s maps (Podium Pass, pots, medals) are the open four');
  // an open tab of the old page: Season 4's maps still take runs, for nothing but their board
  const old = await drive('Cyd', 's5c2', shift(R2[1].samples, 0.5), R2[1].ms);
  ok(old.s.ok && old.f.ok && old.f.credited === false && old.b.improved === true, 'a run on a Season 4 map from a tab still open goes through, without the season\'s credit');
  // exactly once
  const closedAt = aw.closed_at;
  await t.one('Ann', "select public.touch_device($1, 'fp') as j", [W.dev('Ann')]);
  await drive('Ann', 's6c2', R2[0].samples, R2[0].ms);
  ok((await own('select public._season_roll() as x')).rows[0].x.length === 0, 'asked again, there is nothing to close');
  // ---- (c) the file run again, any number of times
  await t.db.exec(schema); await t.db.exec(schema); await t.db.exec(schema);
  const aw2 = (await v("select data as x from public.season_awards where season = 'final:Season 4'")).x, p2 = await paid();
  s = await state();
  ok(aw2.closed_at === closedAt && JSON.stringify(aw2) === JSON.stringify(aw) && p2.n === p1.n && p2.c === p1.c && s.finals === 4 && s.pass === 'P4' && s.now === 5,
    'more sign-ins, runs and three more runs of the file: closed once, paid once, the record as it was written');
  // a player can't do it by hand
  ok(/permission denied/.test(await t.err('Ann', 'select public._season_roll()') || '') && /permission denied/.test(await t.err(null, 'select public._season_due()') || ''), 'the roll is not a player\'s to call');

  // ---- 3: Season 6 begins the same way, and closes Season 5 from its rows
  await W.load(6, 's7c');
  ok((await state()).now === 5 && (await v("select count(*)::int as x from public.season_awards where season = 'final:Season 5'")).x === 0, 'Season 6 loaded without a date: nothing moves');
  await own("update public.season_maps set opens_at = now() - interval '1 minute' where season = 6 and section = 0");
  const d6 = await drive('Bob', 's7c1', R1[1].samples, R1[1].ms);
  const aw5 = (await v("select data as x from public.season_awards where season = 'final:Season 5'")).x;
  s = await state();
  ok(d6.s.ok && aw5 && aw5.maps === 16 && aw5.mapPodiums[0].id === 's6c1' && aw5.mapPodiums[0].name === 'Road 5-1' && aw5.mapPodiums[0].podium[0].n === 'Bob' && s.now === 6 && s.pass === 'P5',
    'when Season 6\'s first section opens, the first run closes Season 5 with its own maps and names');
  ok(JSON.stringify((await v("select data as x from public.season_awards where season = 'final:Season 4'")).x) === JSON.stringify(aw), 'and Season 4\'s record is not touched');
}

// ================================================================ 2b: by the switch, and a run of the file
{
  const W = await world(), { t, own, state } = W;
  await W.player('Ann');
  const R1 = rec('s5c1');
  await W.drive('Ann', 's5c1', R1[0].samples, R1[0].ms);
  await W.load(5, 's6c');
  await own("insert into public.settings (key, value) values ('season', '{\"n\": 5}') on conflict (key) do update set value = excluded.value");
  let s = await state();
  ok(s.now === 5 && s.closed4 === 0, 'settings season = 5: the season is 5');
  await t.db.exec(schema);
  s = await state();
  ok(s.closed4 === 1 && s.pass === 'P4', 'and running the file closes Season 4 (the block at its end)');
  const a = JSON.stringify((await W.v("select data as x from public.season_awards where season = 'final:Season 4'")).x);
  await t.db.exec(schema);
  ok(JSON.stringify((await W.v("select data as x from public.season_awards where season = 'final:Season 4'")).x) === a, 'once');
  ok((await state()).maps.length === 0, 'with no date set, none of Season 5\'s maps is open yet');

  // ================================================================ 4: Storm Royale's switch
  const roy = async () => (await t.one('Ann', 'select public.season_maps() as j')).j.royale;
  const set = (val) => own("insert into public.settings (key, value) values ('royale', $1) on conflict (key) do update set value = excluded.value", [JSON.stringify(val)]);
  let r = await roy();
  ok(r && r.on === false && r.opens_at === null, 'no row: Storm Royale is closed, and the server says so ' + JSON.stringify(r));
  await set({ on: true }); r = await roy();
  ok(r.on === true && r.opens_at === null, '{"on": true} opens it');
  await set({ on: false }); ok((await roy()).on === false, '{"on": false} closes it');
  const ms = Date.now() + 3600000;
  await set({ opens_at: ms }); r = await roy();
  ok(r.on === false && r.opens_at === ms, 'an opening time to come: closed, with the time for the game\'s own clock ' + JSON.stringify(r));
  await set({ opens_at: Date.now() - 1000 }); r = await roy();
  ok(r.on === true && r.opens_at === null, 'once it has passed: open');
  await set({ day: '2020-01-06' }); ok((await roy()).on === true, 'a day gone by: open');
  await set({ day: '2099-01-05' }); r = await roy();
  ok(r.on === false && new Date(r.opens_at).toISOString() === '2099-01-05T16:30:00.000Z', 'a day to come: 8:30 Pacific that morning ' + new Date(r.opens_at).toISOString());
  for (const bad of [{ day: 'soon' }, { opens_at: 'x' }, { on: 'yes' }, [], 5, { day: '2027-13-45' }]) { await set(bad); r = await roy(); if (r.on !== false || r.opens_at !== null) ok(false, 'a row that can\'t be read must mean closed: ' + JSON.stringify(bad) + ' -> ' + JSON.stringify(r)); }
  ok(true, 'rows that can\'t be read mean closed');
  ok(/row-level security|permission denied/.test(await t.err('Ann', "insert into public.settings (key, value) values ('royale', '{\"on\": true}') on conflict (key) do update set value = excluded.value") || ''), 'a player can\'t set it');
}

// ================================================================ 5: the page that is live today
{
  let pages = null;
  try {
    const sh = (f) => execSync('git show main:' + f, { cwd: new URL('../../', import.meta.url), maxBuffer: 64 << 20, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    pages = { game: sh('index.html'), admin: sh('admin.html') };
  } catch (e) { console.log('(no `main` branch to read the live page from: part 5 skipped)'); }
  if (pages) {
    const W = await world(), { t, own } = W;
    const fns = (await own(`select p.proname as n, coalesce(p.proargnames, '{}') as names, p.pronargs as k, p.pronargdefaults as d,
        coalesce(array_length(p.proargmodes, 1), 0) as modes
      from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public'`)).rows;
    const fits = (name, keys) => fns.some((f) => f.n === name && keys.every((k) => f.names.slice(0, f.k).includes(k))
      && f.names.slice(0, f.k - f.d).every((a) => keys.includes(a)));
    let calls = 0; const bad = [];
    for (const [who, src] of Object.entries(pages)) {
      for (const m of src.matchAll(/rpc\(\s*'(\w+)'\s*(?:,\s*\{([^}]*)\})?/g)) {
        const keys = Array.from(new Set(Array.from((m[2] || '').matchAll(/\b(p(?:_\w+)?)\s*(?::|,|$)/g), (x) => x[1])));
        if (m[2] === undefined && /^\s*,/.test(src.slice(m.index + m[0].length, m.index + m[0].length + 4))) continue;      // (arguments made elsewhere: not read here)
        calls++;
        if (!fits(m[1], keys)) bad.push(who + ': ' + m[1] + '(' + keys.join(', ') + ')');
      }
    }
    ok(calls > 100 && bad.length === 0, 'every call the live game and admin page make (' + calls + ') has a function here that takes those arguments' + (bad.length ? ': NOT ' + bad.join('; ') : ''));
    await W.player('Old');
    let reads = 0; const badReads = [];
    for (const m of pages.game.matchAll(/\.from\('(\w+)'\)\s*\.select\('([^']*)'/g)) {
      reads++;
      const e = await t.err('Old', 'select ' + m[2] + ' from public.' + m[1] + ' limit 1');
      if (e) badReads.push(m[1] + '(' + m[2] + '): ' + e);
    }
    ok(reads >= 10 && badReads.length === 0, 'every table the live game reads (' + reads + ' reads) still has those columns for a player' + (badReads.length ? ': NOT ' + badReads.join('; ') : ''));
    // a run and a best, with the fields the live page reads from the answers
    const R1 = rec('s5c1');
    const d = await W.drive('Old', 's5c1', R1[0].samples, R1[0].ms);
    ok(d.s.ok === true && typeof d.s.run === 'string' && d.f.ok === true && typeof d.f.box_runs === 'number' && typeof d.f.pass_runs === 'number' && 'credited' in d.f && 'streak' in d.f
      && d.b.improved === true, 'start_run, finish_run and submit_best answer as the live page expects ' + JSON.stringify(Object.keys(d.f)));
    // Escape as the live page plays it: no arguments, the old fixed road, the old storm (no surges)
    const s = (await t.one('Old', 'select public.start_escape() as j')).j;
    ok(s.ok === true && typeof s.run === 'string', 'start_escape() with no arguments gives a ticket');
    const tOld = (m) => { const a = 0.285, b = 10.4, c = -300 - m; return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a); };     // when the old storm reaches m (below its top speed)
    await own('update public.escape_runs set started_at = now() - make_interval(secs => $2) where id = $1', [s.run, tOld(3000) + 2]);
    const f = (await t.one('Old', 'select public.finish_escape($1, $2) as j', [s.run, 3000])).j;
    ok(f.ok === true && f.improved === true && f.best === 3000 && typeof f.xp === 'number', 'finish_escape(run, metres): a 3 km run on the old road is taken ' + JSON.stringify(f));
    // how far an honest run on the old road gets before the new storm's timetable would call it slow
    const day = (await own('select public._daily_today() as d')).rows[0].d;
    let firstBad = 0;
    for (let m = 500; m <= 20000 && !firstBad; m += 500) {
      const r = (await own('select public._esc_when(public._esc_seed($1), $2 + 400, 0) as ts', [day, m])).rows[0];
      const slack = (await own('select public._run_slack($1::integer) as s', [Math.round(r.ts * 1000)])).rows[0].s / 1000 + 3;
      if (tOld(m) + 2 > r.ts + slack) firstBad = m;
    }
    ok(firstBad === 0 || firstBad >= 12000, 'an honest Escape run from the live page is taken up to ' + (firstBad ? (firstBad - 500) + ' m (past that the new storm\'s timetable refuses it as slow)' : '20 km and beyond'));
    console.log('  (old page, new schema, Escape: honest runs are taken up to ' + (firstBad ? firstBad - 500 : '20000+') + ' m today)');
    // the pass as the live page shows it: tier and runs from the server, 25 a tier in its own sums
    await own('update public.garage set pass_runs = 100, pass_season = public._pass_season() where uid = $1', [t.users.Old]);
    const P = (await t.one('Old', 'select public.my_pass() as j').catch(() => ({ j: null }))).j;
    // (main's Garage.renderPass: into = P.runs - P.tier * P.perTier, shown as "into / perTier"; pass.test.mjs walks the whole pass)
    ok(P && P.perTier === 25 && P.runs - P.tier * P.perTier >= 0 && P.runs - P.tier * P.perTier < P.perTier && P.done === 100,
      'the Race Pass line on the live page is within its tier ' + JSON.stringify(P && [P.tier, P.runs, P.perTier, P.done]));
    if (P) console.log('  (old page, new schema, Race Pass at 100 runs: the server says tier ' + P.tier + ', the live page\'s line would read "' + (P.runs - P.tier * P.perTier) + ' / ' + P.perTier + ' finished runs to the next")');
  }
}
done();
