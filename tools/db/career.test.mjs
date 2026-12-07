// my_career: a player's career for the trophy room and its statistics.
// Your own; another player's public one; a suspended player's (none); a map
// that is not open yet (never named); anon (refused); nothing private.
import { makeDb, ok, done } from './db.mjs';
const t = await makeDb();
const set = (key, v) => t.owner('insert into public.settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value', [key, JSON.stringify(v)]);
await set('hours', { on: false });
for (const n of ['Ana', 'Ben', 'Cy', 'New']) await t.mkUser(n);
const U = t.users;
const career = async (as, of) => (await t.one(as, 'select public.my_career($1) as j', [of ? U[of] || of : null])).j;
const best = (name, course, ms) => t.owner('insert into public.bests (uid, course_id, display_name, time_ms, updated_ms) values ($1, $2, $3, $4, 1)', [U[name], course, name, ms]);
const medal = (name, course, tier) => t.owner('insert into public.medals (uid, course_id, tier, time_ms) values ($1, $2, $3, 30000)', [U[name], course, tier]);
const D = (await t.owner("select to_char(now() at time zone 'America/Los_Angeles', 'YYYYMMDD') as d")).rows[0].d;
const SEASON = (await t.owner('select public._season_now() as n')).rows[0].n;
const PASS = (await t.owner('select public._pass_season() as s')).rows[0].s;

// --- a brand new player
let c = await career('New');
ok(c && c.own === true && c.name === 'New' && c.runs === 0 && c.level === 1 && c.streak === 0 && c.best_streak === 0, 'a new player has a career: ' + JSON.stringify(c).slice(0, 200));
ok(c.maps === 0 && c.seasons === 0 && c.stars === 0 && JSON.stringify(c.medals) === '[0,0,0,0]', 'with nothing in it');
ok(Array.isArray(c.wall) && c.wall.length === 16 && c.wall.every((w) => w.tier === 0) && c.wall[0].id === 's5c1', 'the wall is the season\'s open maps in order, all empty');
ok(c.pots.length === 0 && c.escape === null && c.eye === null && c.tracks.length === 0 && c.pass.tier === 0 && c.pass.tiers === 50, 'no pots, modes, tracks or pass tiers');
ok(Array.isArray(c.days) && c.days.length === 0 && c.fav === null && c.window_days === 14, 'own: the last two weeks, empty');

// --- Ana: a full career
await t.owner('insert into public.garage (uid, runs, total, xp, streak, streak_day, best_streak, pass_season, pass_runs) values ($1, 7, 1234, 5000, 4, $2, 9, $3, 130)', [U.Ana, D, PASS]);
for (const [id, ms] of [['s5c1', 30000], ['s5c2', 31000], ['s5c5', 32000], ['s4c1', 40000], ['c3', 50000], ['u1', 20000]]) await best('Ana', id, ms);
await medal('Ana', 's5c1', 1); await medal('Ana', 's5c1', 2); await medal('Ana', 's5c1', 3);
await medal('Ana', 's5c2', 1);
await medal('Ana', 's5c5', 1); await medal('Ana', 's5c5', 2); await medal('Ana', 's5c5', 3); await medal('Ana', 's5c5', 4);
await medal('Ana', 's4c1', 1); await medal('Ana', 's4c1', 2);
await medal('Ana', 's5c9', 3);                                  // a medal whose time is gone: counts for nothing
await t.owner("insert into public.season_pot_wins (season, pot, label, uid, name, amount) values (4, 4, 'Season 4', $1, 'Ana', 3210), (4, 1, 'Season 4', $1, 'Ana', 1100), (4, 2, 'Season 4', $2, 'Ben', 999)", [U.Ana, U.Ben]);
await t.owner("insert into public.escape_best (uid, display_name, best_m) values ($1, 'Ana', 8421)", [U.Ana]);
await t.owner("insert into public.escape_days (day, uid, display_name, best_m, runs) values ($2, $1, 'Ana', 3100, 2)", [U.Ana, D]);
await t.owner("insert into public.eye_days (day, uid, display_name, eyes, ms, runs) values ('20261201', $1, 'Ana', 7, 90000, 3), ($2, $1, 'Ana', 4, 50000, 1)", [U.Ana, D]);
await t.owner("insert into public.user_tracks (uid, name, is_public, width, pieces, len_m) values ($1, 'Ana Ring', true, 12, '[[\"S\",40]]', 400), ($1, 'Ana Draft', false, 12, '[[\"S\",20]]', 200)", [U.Ana]);
for (let k = 0; k < 5; k++) await t.owner("insert into public.runs (uid, course_id, status, counted, started_at, device_id, ip) values ($1, $2, 'done', true, now() - interval '1 hour', 'devicesecret00000000000000000000', '10.9.8.7')", [U.Ana, k < 3 ? 's5c5' : 's5c1']);
await t.owner("insert into public.runs (uid, course_id, status, counted, started_at) values ($1, 's5c2', 'done', true, now() - interval '30 days'), ($1, 's5c2', 'done', false, now())", [U.Ana]);
await t.owner("insert into public.credit_events (uid, delta, kind, note) values ($1, 98765, 'admin', 'test')", [U.Ana]);

c = await career('Ana');
ok(c.own && c.runs === 1234 && c.streak === 4 && c.best_streak === 9, 'own career: counted runs and streaks ' + JSON.stringify([c.runs, c.streak, c.best_streak]));
ok(c.level === (await t.owner('select public._level(5000) as n')).rows[0].n && c.level > 1, 'driver level from xp: ' + c.level);
ok(c.maps === 5 && c.seasons === 3, 'maps finished (season maps only, not a builder track) and seasons played: ' + c.maps + ' ' + c.seasons);
ok(JSON.stringify(c.medals) === '[1,1,1,1]' && c.stars === 10, 'medals by best tier on each map, and stars: ' + JSON.stringify(c.medals) + ' ' + c.stars);
const w = Object.fromEntries(c.wall.map((x) => [x.id, x.tier]));
ok(w.s5c1 === 3 && w.s5c2 === 1 && w.s5c5 === 4 && w.s5c9 === 0 && w.s5c3 === 0, 'the wall: the best medal on each of this season\'s maps');
ok(c.pots.length === 2 && c.pots[0].pot === 1 && c.pots[0].amount === 1100 && c.pots[1].pot === 4 && c.pots[1].amount === 3210 && c.pots[1].label === 'Season 4', 'the pots won, not another player\'s');
ok(c.escape.best_m === 8421 && c.escape.today_m === 3100, 'Escape: best ever and today');
ok(c.eye.eyes === 7 && c.eye.ms === 90000 && c.eye.today === 4, 'Eye of the Storm: best day and today');
ok(c.pass.tier === 5, 'Race Pass tier (130 counted runs at 25 a tier, the pace until Season 5 begins): ' + c.pass.tier);
ok(c.tracks.length === 1 && c.tracks[0].name === 'Ana Ring' && c.tracks[0].drivers === 1 && Array.isArray(c.tracks[0].pieces), 'published tracks only, with their drivers');
ok(c.days.length === 1 && c.days[0].day === D && c.days[0].runs === 5, 'own: counted runs a day in the last two weeks ' + JSON.stringify(c.days));
ok(c.fav && c.fav.id === 's5c5' && c.fav.runs === 3, 'own: the most driven map of the last two weeks');
ok(c.streak === 4 && (await t.owner("update public.garage set streak_day = '20200101' where uid = $1", [U.Ana])) && (await career('Ana')).streak === 0 && (await career('Ana')).best_streak === 9,
  'a streak that has lapsed shows 0; the longest stays');

// --- Ben looks at Ana
const v = await career('Ben', 'Ana');
ok(v && v.own === false && v.name === 'Ana' && v.runs === 1234 && v.stars === 10 && v.pots.length === 2 && v.escape.best_m === 8421 && v.tracks.length === 1,
  'another player\'s public career');
const keys = new Set(); (function walk(o) { if (o && typeof o === 'object') for (const k of Object.keys(o)) { if (!Array.isArray(o)) keys.add(k); walk(o[k]); } })(v);
const txt = JSON.stringify(v);
ok(!['days', 'fav', 'window_days', 'xp', 'balance', 'credits', 'email', 'device', 'device_id', 'ip', 'inventory', 'loadout', 'plus'].some((k) => keys.has(k)), 'a visitor gets no day-by-day play and nothing private: ' + [...keys].join(' '));
ok(!/98765|devicesecret|10\.9\.8\.7|chat7689|Ana Draft/.test(txt), 'no balance, computer, address, login or unpublished track in it');
ok(JSON.stringify(Object.keys(v).sort()) === JSON.stringify(['best_streak', 'escape', 'eye', 'level', 'maps', 'medals', 'name', 'own', 'pass', 'pots', 'runs', 'season', 'seasons', 'since', 'stars', 'streak', 'tracks', 'uid', 'wall']),
  'exactly the public fields: ' + Object.keys(v).sort().join(' '));
ok(v.season === SEASON, 'the season it is');

// --- nobody, anon, the suspended
ok((await career('Ben', '00000000-0000-0000-0000-000000000001')) === null, 'no such player: no career');
ok(/permission denied|not signed in/i.test(await t.err(null, 'select public.my_career(null)') || ''), 'anon cannot call it');
ok(/permission denied|not signed in/i.test(await t.err(null, 'select public.my_career($1)', [U.Ana]) || ''), 'nor for a named player');
await best('Cy', 's5c1', 29000); await medal('Cy', 's5c1', 1);
ok((await career('Ben', 'Cy')).stars === 1, 'Cy has a room');
await t.owner('update public.profiles set banned = true where id = $1', [U.Cy]);
await t.owner('update public.bests set banned = true where uid = $1', [U.Cy]);
ok((await career('Ben', 'Cy')) === null, 'a suspended player has no room');
ok(/suspended/i.test(await t.err('Cy', 'select public.my_career(null)') || ''), 'and cannot read their own');
await t.owner("insert into public.account_bans (uid, reason, until) values ($1, 'test', now() - interval '1 hour') on conflict (uid) do update set until = excluded.until", [U.Cy]);
ok((await career('Ben', 'Cy')) !== null && (await career('Ben', 'Cy')).stars === 0, 'a ban that has run out: the room is back, its hidden times still count for nothing');

// --- a map that is not open yet is never named or counted
await t.owner("insert into public.season_maps (id, season, section, pos, opens_at, name) values ('s5c1', $1, 0, 0, now() - interval '1 day', 'Open Road'), ('s5c2', $1, 0, 1, now() + interval '3 days', 'Secret Road'), ('s5c5', $1, 1, 0, null, 'No Date Road')", [SEASON]);
await t.owner("insert into public.runs (uid, course_id, status, counted, started_at) select $1, 's5c2', 'done', true, now() from generate_series(1, 9)", [U.Ana]);
for (const who of ['Ana', 'Ben']) {
  c = await career(who, 'Ana');
  const s = JSON.stringify(c);
  ok(c.wall.length === 1 && c.wall[0].id === 's5c1' && c.wall[0].tier === 3, who + ': the wall has only the open map');
  ok(!/s5c2|s5c5|Secret Road|No Date Road/.test(s), who + ': a closed map\'s id and name are nowhere in it');
  ok(c.maps === 3 && JSON.stringify(c.medals) === '[0,1,1,0]' && c.stars === 5, who + ': its time and medals are not counted ' + c.maps + ' ' + JSON.stringify(c.medals) + ' ' + c.stars);
}
c = await career('Ana');
ok(c.fav && c.fav.id === 's5c1', 'own: the favourite map is never a closed one ' + JSON.stringify(c.fav));

// --- grants: a function players may call, and nothing it leaves callable by anon
const g = (await t.owner("select has_function_privilege('anon', 'public.my_career(uuid)', 'execute') as a, has_function_privilege('authenticated', 'public.my_career(uuid)', 'execute') as b")).rows[0];
ok(g.a === false && g.b === true, 'granted to signed-in players only');
const again = (await t.owner("select count(*)::int as n from pg_proc where proname = 'my_career'")).rows[0].n;
ok(again === 1, 'schema.sql run twice leaves one my_career');
done();
