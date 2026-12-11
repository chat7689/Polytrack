// The December 2026 security review: what must stay true of the whole
// schema, read from the database's own catalog so a new table or function
// is covered the day it is added, plus the admin log (who, from where, and
// that nobody rewrites it) and the auction feed.
//   node audit2.test.mjs
import { makeDb, ok, done } from './db.mjs';
const t = await makeDb();
const own = t.owner;
const rows = async (sql, p) => (await own(sql, p)).rows;
await own("insert into public.access_codes (code, label, expires_at) values ('OPENOPEN', 'tests', now() + interval '1 day')");
for (const n of ['Ann', 'Ben', 'Cat']) { await t.mkUser(n); await t.one(n, "select public.redeem_access('OPENOPEN') as j"); }
const uid = t.users;
const give = (n, c) => own("insert into public.credit_events (uid, delta, kind, note) values ($1, $2, 'admin', 'test')", [uid[n], c]);
const bal = async (n) => Number((await own('select public._balance($1) as b', [uid[n]])).rows[0].b);

// ------------------------------------------------------------ 1. the catalog
const tables = (await rows(`select c.relname as t, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') order by 1`));
ok(tables.length > 50 && tables.every((r) => r.rls), 'every table has row level security: ' + tables.filter((r) => !r.rls).map((r) => r.t).join());
ok((await rows("select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('v', 'm')")).length === 0,
  'there is no view (a view would read past row level security)');
const fns = await rows(`select p.oid::regprocedure::text as sig, p.proname as name, p.prosecdef as def, p.proconfig as cfg, p.pronargs as n,
    pg_get_function_identity_arguments(p.oid) as args, pg_get_function_result(p.oid) as ret,
    has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as auth
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f'
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') order by 1`);
ok(fns.length > 200, 'the functions are read from the catalog (' + fns.length + ')');
const open_ = fns.filter((f) => f.name.startsWith('_') && (f.anon || f.auth));
ok(open_.length === 0, 'no internal helper (_name) can be called by a player or a visitor: ' + open_.map((f) => f.sig).join());
const loose = fns.filter((f) => f.def && !(f.cfg || []).some((c) => /^search_path=/.test(c)));
ok(loose.length === 0, 'every function that runs as the owner has its search path pinned: ' + loose.map((f) => f.sig).join());
for (const name of ['grant_purchase', 'refund_purchase', 'close_season', 'set_season_opening', 'set_medal_times', 'admin_set_login']) {
  const f = fns.filter((x) => x.name === name);
  ok(f.length > 0 && f.every((x) => !x.anon && !x.auth), name + ' is not for players or the admin page');
}
// what a visitor who is not signed in may call at all
const anonOk = ['device_status', 'get_notice', 'is_admin', 'name_check', 'online_now', 'returning_player', 'season_maps', 'server_ms', 'shop_link', 'shop_links',
  'box_odds', 'login_email', 'valid_hsl'];
const anonOdd = fns.filter((f) => f.anon && !f.name.startsWith('admin_') && !anonOk.includes(f.name) && f.ret !== 'trigger');
ok(anonOdd.length === 0, 'a visitor can call only the sign-in page\'s functions: ' + anonOdd.map((f) => f.sig).join());

// every admin function refuses without a token: as a visitor, and as a signed-in player
const types = await rows(`select p.proname as name, p.oid::regprocedure::text as sig, (select array_agg(format_type(x, null) order by k) from unnest(p.proargtypes) with ordinality u(x, k)) as ty
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'admin\\_%'`);
let refused = 0; const let_in = [];
for (const f of types) {
  if (['admin_login', 'admin_logout', 'admin_set_login'].includes(f.name)) continue;
  const sql = 'select public.' + f.name + '(' + (f.ty || []).map((x) => 'null::' + x).join(', ') + ')';
  for (const who of [null, 'Ann']) {
    const e = await t.err(who, sql);
    if (/admins only/.test(e || '')) refused++; else let_in.push((who || 'visitor') + ' ' + f.sig + ': ' + String(e).slice(0, 60));
  }
}
ok(refused > 80 && let_in.length === 0, 'every admin function says "admins only" without an admin token (' + refused + ' calls): ' + let_in.join(' | '));
ok((await t.one(null, "select public.admin_login('testadmin', 'not the password') as j")).j.error, 'a wrong admin password signs nobody in');

// ------------------------------------------------- 2. the tables, as a player
// something in the tables that matter, then every direct write a player or a
// visitor could try on every table: nothing may change but their own colours
// and their own run history
await give('Ann', 500); await give('Ben', 500);
await own("insert into public.inventory (uid, item, count) values ($1, 'car:wedge', 1) on conflict do nothing", [uid.Ben]);
await own("insert into public.bests (uid, course_id, display_name, time_ms, updated_ms) values ($1, 's5c1', 'Ben', 20000, 1)", [uid.Ben]);
await own(`insert into public.season_maps (id, season, section, pos, name, data, opens_at)
  values ('s6c1', 5, 0, 0, 'Open Road', '{"steps":["S"],"blurb":"OPEN-LAYOUT"}', now() - interval '1 day'),
         ('s6c5', 5, 1, 0, 'Sealed Road', '{"steps":["T"],"blurb":"SECRET-LAYOUT"}', now() + interval '1 day')`);
await own("insert into public.settings (key, value) values ('season', '{\"n\": 5}') on conflict (key) do update set value = excluded.value");
const mine = ['car_customization', 'run_log'];
const snap = async () => {
  const o = {};
  for (const r of tables) o[r.t] = (await rows('select count(*)::int n, coalesce(md5(string_agg(md5(x::text), \'\' order by md5(x::text))), \'\') h from public.' + r.t + ' x'))[0];
  return o;
};
const cols = {};
for (const r of await rows("select table_name t, column_name c from information_schema.columns where table_schema = 'public' order by ordinal_position")) (cols[r.t] = cols[r.t] || []).push(r.c);
const before = await snap();
for (const who of [null, 'Ann']) {
  for (const r of tables) {
    if (mine.includes(r.t)) continue;
    const c = '"' + cols[r.t][0] + '"';
    for (const sql of ['update public.' + r.t + ' set ' + c + ' = ' + c + ' where true', 'delete from public.' + r.t + ' where true',
      'insert into public.' + r.t + ' select * from public.' + r.t + ' limit 0', 'insert into public.' + r.t + ' default values']) await t.err(who, sql);
  }
  // the pointed ones: credits, items, a time, somebody else's colours, an admin row
  await t.err(who, "insert into public.credit_events (uid, delta, kind, note) values ($1, 1000000, 'admin', 'x')", [uid.Ann]);
  await t.err(who, "insert into public.inventory (uid, item, count) values ($1, 'car:gt', 5)", [uid.Ann]);
  await t.err(who, "insert into public.bests (uid, course_id, display_name, time_ms, updated_ms) values ($1, 's5c2', 'Ann', 1, 1)", [uid.Ann]);
  await t.err(who, 'insert into public.admins (user_id) values ($1)', [uid.Ann]);
  await t.err(who, "insert into public.garage (uid, free_boxes) values ($1, 999)", [uid.Ann]);
  await t.err(who, "insert into public.settings (key, value) values ('eye', '{\"on\": true}')");
  await t.err(who, "insert into public.car_customization (uid, primary_color, secondary_color, unlocked) values ($1, '{\"h\":1,\"s\":1,\"l\":1}', '{\"h\":1,\"s\":1,\"l\":1}', '[]')", [uid.Ben]);
}
const after = await snap();
const moved = tables.map((r) => r.t).filter((x) => !mine.includes(x) && (before[x].n !== after[x].n || before[x].h !== after[x].h));
ok(moved.length === 0, 'no table changes when a player or a visitor writes to it directly: ' + moved.join());
ok((await bal('Ann')) === 500, 'and nobody gave themselves credits');

// what nobody but the owner and the admin page may read
const secret = ['season_maps', 'course_rules', 'settings', 'runs', 'devices', 'device_accounts', 'signup_log', 'session_info', 'security_events', 'admin_log', 'admin_notes',
  'access_codes', 'podium_passes', 'stat_days', 'stat_hours', 'stat_seen', 'bans', 'best_flags', 'box_log', 'legacy_ids', 'referrals', 'run_log',
  ...tables.map((r) => r.t).filter((x) => /^eye_/.test(x))];
for (const who of [null, 'Ann']) {
  const seen = [];
  for (const x of secret) {
    if (!cols[x]) { seen.push(x + ' (missing)'); continue; }
    let n; try { n = (await t.as(who, 'select count(*)::int n from public.' + x)).rows[0].n; } catch (e) { n = 0; }
    if (n) seen.push(x);
  }
  ok(seen.length === 0, (who || 'a visitor') + ' reads nothing from the private tables: ' + seen.join());
}
for (const x of ['admin_accounts', 'admin_sessions', 'admin_login_fails']) {
  ok(/permission denied/.test(await t.err('Ann', 'select * from public.' + x) || '') && /permission denied/.test(await t.err(null, 'select * from public.' + x) || ''), x + ' is closed outright');
}
// a visitor reads no player data at all
for (const x of ['profiles', 'bests', 'ghosts', 'credit_events', 'inventory', 'purchases', 'garage', 'car_customization', 'account_bans']) {
  ok((await t.as(null, 'select count(*)::int n from public.' + x)).rows[0].n === 0, 'a visitor reads nothing from ' + x);
}
// a player reads their own money and items, nobody else's
ok((await t.as('Ann', 'select distinct uid from public.credit_events')).rows.every((r) => r.uid === uid.Ann), 'a player reads only their own credit lines');
ok((await t.as('Ann', 'select * from public.inventory')).rows.length === 0, 'and not another player\'s items');

// --------------------------------------- 3. a section that has not opened yet
const sm = (await t.one('Ann', 'select public.season_maps(5) as j')).j;
ok(!/SECRET-LAYOUT|Sealed Road/.test(JSON.stringify(sm)), 'season_maps() gives no name or layout of a map that has not opened');
ok(/OPEN-LAYOUT/.test(JSON.stringify(sm)), '(and does give the open one)');
ok(/sign|Sign|logged|player|JWT|auth/i.test(await t.err(null, 'select public.season_maps(5)') || ''), 'a visitor gets nothing from season_maps()');
for (const [name, sql] of [['start_run', "select public.start_run('s6c5', '11111111111111111111111111111111', 'fp')"],
  ['submit_best', "select public.submit_best('s6c5', 20000, '', 2::smallint, null::uuid)"], ['hide_run', "select public.hide_run('s6c5', 1)"]]) {
  let e; try { e = JSON.stringify((await t.as('Ann', sql)).rows[0]); } catch (x) { e = 'ERR ' + x.message; }
  ok(/isn't open yet/.test(e), name + ' refuses a map that has not opened: ' + e.slice(0, 110));
}
ok((await rows("select 1 from public.runs where course_id = 's6c5'")).length === 0 && (await rows("select 1 from public.bests where course_id = 's6c5'")).length === 0,
  'nothing was started or saved on it');

// ------------------------------------------------ 4. Eye of the Storm is off
ok((await rows("select 1 from public.settings where key = 'eye'")).length === 0, 'the schema itself never switches Eye of the Storm on');
const eye = (await t.one('Ann', 'select public.eye_today() as j')).j;
ok(eye && eye.on === false && Object.keys(eye).every((k) => !/eyes|start|spots|seed/.test(k)), 'with the switch off eye_today says only that: ' + JSON.stringify(eye));
const se = await (async () => { try { return JSON.stringify((await t.one('Ann', "select public.start_eye(null, '11111111111111111111111111111111', 'fp') as j")).j); } catch (e) { return 'ERR ' + e.message; } })();
ok(/closed|ERR/.test(se) && !/ticket/.test(se), 'and no run can be started: ' + se.slice(0, 80));
ok((await rows('select 1 from public.eye_runs')).length === 0, 'no Eye run exists');

// --------------------------------------------------------- 5. the admin log
const tok = async (ip) => (await t.as(null, "select public.admin_login('testadmin', 'test only password 1') as j", [], { ip })).rows[0].j.token;
await t.admin('select 1');                                    // (makes the test admin login)
const T1 = await tok('203.0.113.7');
const adm = (sql, p, ip = '203.0.113.7') => t.as(null, sql, p, { token: T1, ip });
const last = async (action) => (await rows('select * from public.admin_log where action = $1 order by id desc limit 1', [action]))[0];
let L = await last('admin sign-in');
ok(L && L.ip === '203.0.113.7' && L.admin === 'testadmin', 'a sign-in is logged with its network and its login');
await adm('select public.admin_set_credits($1, 777)', [uid.Cat]);
L = await last('credits');
ok(L && L.ip === '203.0.113.7' && L.admin === 'testadmin' && L.target === 'Cat', 'a credit change says who did it and from where: ' + JSON.stringify(L));
await adm("select public.admin_set_password($1, 'a new password 1')", [uid.Cat], '198.51.100.9');
L = await last('password');
ok(L && L.ip === '198.51.100.9' && L.admin === 'testadmin', 'a password change too (from the network of that request)');
// the functions that used to leave no line
const n0 = (await rows('select count(*)::int n from public.admin_log'))[0].n;
const code = (await adm("select public.admin_make_access_code('audit', now() + interval '1 hour') as j")).rows[0].j.code;
L = await last('access code made');
ok(L && L.target === 'audit' && !JSON.stringify(L).includes(code), 'making an access code is logged, without the code');
await adm('select public.admin_delete_access_code($1)', [code]);
ok(await last('access code deleted'), 'deleting one is logged');
await adm('select public.admin_set_track_limit($1, 9)', [uid.Cat]);
L = await last('track limit'); ok(L && L.target === 'Cat' && /9/.test(L.detail), 'a track limit is logged');
await own("insert into public.best_flags (uid, course_id, time_ms, flags) values ($1, 's5c1', 20000, '{fast}')", [uid.Ben]);
await adm("select public.admin_clear_flags($1, 's5c1')", [uid.Ben]);
L = await last('time cleared'); ok(L && L.target === 'Ben', 'clearing a flagged time is logged');
await adm("select public.admin_set_notice('hello', '')");
ok(await last('notice'), 'a notice is logged');
await adm("select public.admin_set_captcha('')");
ok(await last('captcha'), 'the captcha switch is logged');
await adm("select public.admin_import('{\"profiles\": []}'::jsonb)");
L = await last('import'); ok(L && /profiles 0/.test(L.detail), 'an import is logged: ' + (L && L.detail));
await adm('select public.admin_delete_track(987654321)');
ok(await last('delete track'), 'deleting a track is logged');
ok((await rows('select count(*)::int n from public.admin_log'))[0].n === n0 + 8, 'one line each');
// every admin function that changes something writes a line: read from the source,
// so a new one without a line fails here
{
  const fs = await import('fs');
  const src = fs.readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const quiet = [];
  const viaOther = ['admin_set_shop'];                       // (calls admin_set_shop_links, which logs)
  const noChange = ['admin_activity', 'admin_stats'];        // (read; they roll the day's statistics up)
  for (const m of src.matchAll(/\ncreate or replace function public\.(admin_[a-z_]+)\([^]*?\n(?:end )?\$\$;/g)) {
    const body = m[0], name = m[1];
    if (/\nlanguage \w+ stable/.test(body) || viaOther.includes(name) || noChange.includes(name) || name === 'admin_set_login') continue;
    if (!/_log\(|insert into public\.admin_log/.test(body)) quiet.push(name);
  }
  ok(quiet.length === 0, 'every admin function that changes something writes to the log: ' + quiet.join());
}
// a line cannot be put in another name, back-dated, changed or removed, even with the token
await adm("insert into public.admin_log (action, target, detail, ip, admin, at) values ('forged', 'x', 'y', '1.1.1.1', 'somebody-else', now() - interval '30 days')");
L = await last('forged');
ok(L && L.ip === '203.0.113.7' && L.admin === 'testadmin' && Date.now() - new Date(L.at).getTime() < 3600e3, 'a line added by hand is still stamped with the real network, login and time');
const nLog = (await rows('select count(*)::int n from public.admin_log'))[0].n;
await t.err(null, "update public.admin_log set detail = 'changed' where true", [], { token: T1 });
await t.err(null, 'delete from public.admin_log where true', [], { token: T1 });
await t.err(null, 'truncate public.admin_log', [], { token: T1 });
ok((await rows("select count(*)::int n, count(*) filter (where detail = 'changed')::int c from public.admin_log"))[0].n === nLog
  && (await rows("select count(*)::int c from public.admin_log where detail = 'changed'"))[0].c === 0, 'the log cannot be changed or emptied with an admin token');
ok((await adm('select count(*)::int n from public.admin_log')).rows[0].n === nLog, '(the admin page still reads it)');
const acts = (await adm('select public.admin_actions(5) as j')).rows[0].j;
ok(acts[0].ip === '203.0.113.7' && acts[0].admin === 'testadmin' && 'action' in acts[0], 'admin_actions gives the network and login of each line');
// a row changed directly with the token (no function) leaves a line
await adm("insert into public.credit_events (uid, delta, kind, note) values ($1, 123456, 'admin', 'direct')", [uid.Cat]);
L = await last('direct insert: credit_events');
ok(L && L.target === uid.Cat && /123456/.test(L.detail) && L.ip === '203.0.113.7' && L.admin === 'testadmin', 'credits written straight into the table are logged: ' + JSON.stringify(L));
await adm("insert into public.inventory (uid, item, count) values ($1, 'car:gt', 1)", [uid.Cat]);
L = await last('direct insert: inventory'); ok(L && /car:gt/.test(L.detail), 'an item too');
await adm("delete from public.bests where uid = $1 and course_id = 's5c1'", [uid.Ben]);
L = await last('direct delete: bests'); ok(L && L.target === uid.Ben && /s5c1/.test(L.detail), 'and a time deleted from the Times page');
await adm("insert into public.settings (key, value) values ('invite', '{\"code\": \"SECRETCODE\"}') on conflict (key) do update set value = excluded.value");
L = await last('direct insert: settings'); ok(L && L.target === 'invite' && !/SECRETCODE/.test(JSON.stringify(L)), 'a setting, by its name only');
// the game's own writes are not lines: a player's colours, a function's credits
const nLog2 = (await rows('select count(*)::int n from public.admin_log'))[0].n;
await t.as('Ann', "insert into public.car_customization (uid, primary_color, secondary_color, unlocked) values ($1, '{\"h\":1,\"s\":1,\"l\":1}', '{\"h\":1,\"s\":1,\"l\":1}', '[]') on conflict (uid) do update set unlocked = '[]'", [uid.Ann]);
await own("insert into public.credit_events (uid, delta, kind, note) values ($1, 5, 'admin', 'owner')", [uid.Ann]);
ok((await rows('select count(*)::int n from public.admin_log'))[0].n === nLog2, 'a player\'s own colours and the owner\'s SQL add nothing to it');
// signing out is a line, and ends the token
await adm('select public.admin_logout()');
L = await last('admin sign-out'); ok(L && L.admin === 'testadmin', 'a sign-out is logged');
ok(/admins only/.test(await t.err(null, 'select public.admin_players()', [], { token: T1 }) || ''), 'and the token is dead');
// ten wrong passwords from one network: locked, and one line says so
for (let i = 0; i < 12; i++) await t.as(null, "select public.admin_login('testadmin', 'wrong')", [], { ip: '192.0.2.50' });
const lock = await rows("select * from public.admin_log where action = 'admin sign-in locked'");
ok(lock.length === 1 && lock[0].ip === '192.0.2.50' && /10 wrong/.test(lock[0].detail), 'a locked-out network is one line in the log');
ok((await t.as(null, "select public.admin_login('testadmin', 'test only password 1') as j", [], { ip: '192.0.2.50' })).rows[0].j.error, 'the right password does not work from it for 15 minutes');
ok((await t.as(null, "select public.admin_login('testadmin', 'test only password 1') as j", [], { ip: '192.0.2.51' })).rows[0].j.token, 'and does from another network');

// ------------------------------------- 6. auctions between a player's accounts
const feed = async () => rows("select name, detail from public.security_events where kind = 'auction transfer' order by id");
const sale = async (seller, buyer, item, price) => {
  await own('insert into public.inventory (uid, item, count) values ($1, $2, 1) on conflict (uid, item) do update set count = public.inventory.count + 1', [uid[seller], item]);
  const a = (await t.one(seller, 'select public.list_auction($1, $2, $2, 1) as j', [item, price])).j;
  await t.one(buyer, 'select public.bid_auction($1, $2) as j', [a.id, price]);
};
await give('Ben', 200000); await give('Cat', 200000);
await t.signIn('Cat');                                       // (the password change above ended Cat's sign-ins)
// two players, different computers, a fair price: nothing in the feed
await own("insert into public.signup_log (uid, device_id, fp, ip) values ($1, 'pc-ann', 'f', '1'), ($2, 'pc-ben', 'f', '1'), ($3, 'pc-ann', 'f', '1')", [uid.Ann, uid.Ben, uid.Cat]);
const annBefore = await bal('Ann');
await sale('Ann', 'Ben', 'car:wedge', 3000);
ok((await feed()).length === 0, 'an ordinary sale is not in the security feed');
ok((await bal('Ann')) === annBefore + 2850, '(and pays the seller the price less 5%)');
// far above the item's worth
await sale('Ann', 'Ben', 'title:slick', 60000);
let F = await feed();
ok(F.length === 1 && F[0].name === 'Ann' && /Ben/.test(F[0].detail) && /60000/.test(F[0].detail) && /worth/.test(F[0].detail), 'a sale far above the item\'s worth is: ' + JSON.stringify(F));
// two accounts of one computer
await sale('Ann', 'Cat', 'car:wedge', 3000);
F = await feed();
ok(F.length === 2 && /Cat/.test(F[1].detail) && /same computer/.test(F[1].detail), 'and a sale between two accounts of one computer');
ok((await rows("select 1 from public.auctions where status = 'sold'")).length === 3, 'all three sales went through: the feed stops nothing');
// no player or visitor holds TRUNCATE, REFERENCES or TRIGGER on any table
{
  const r = await t.owner(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and (has_table_privilege('anon', c.oid, 'truncate') or has_table_privilege('authenticated', c.oid, 'truncate')
      or has_table_privilege('anon', c.oid, 'trigger') or has_table_privilege('authenticated', c.oid, 'trigger')
      or has_table_privilege('anon', c.oid, 'references') or has_table_privilege('authenticated', c.oid, 'references'))`);
  ok(r.rows.length === 0, 'no table can be emptied or hooked by a player: ' + r.rows.map((x) => x.relname).join(', '));
}
done();
